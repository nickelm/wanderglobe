/**
 * The orientation HUD (WP-2.100, from Niklas's WP-2.60 review, 2026-12-12): a togglable
 * overlay in the walk and the free camera — a compass strip with the camera's heading,
 * latitude, longitude and altitude readouts, the view copied to the clipboard for reports
 * (P in both modes), and a moving map: a small north-up inset of the map scene's own
 * renderer, re-aimed at the camera whenever it is due, drawn into the canvas' corner
 * below the readouts.
 *
 * The readouts and the compass come from the active camera's eye and forward vector; the
 * heading is clockwise from north (0 = N, 90° = E), the pitch up from the horizon, both
 * pure functions of the two vectors so a test can check them against `core/coords`' known
 * directions. The inset shares the map view's own camera and scene: re-aimed at the
 * camera's ground position, altitude pinned to the map's floor band (the lowest the map
 * draws, D-526), so the map view and `M` always agree with where the player stands.
 */
import { DEG, Vec3d } from '@nickelm/wanderglobe/core';
import type { Meters, Radians } from '@nickelm/wanderglobe/core';
import { MAP_FLOOR } from '@nickelm/wanderglobe/render';
import { MapInset } from '@nickelm/wanderglobe/render';
import type { WorldMapScene } from '@nickelm/wanderglobe/render';
import type { WebGPURenderer } from 'three/webgpu';

/** The HUD's tuning (WP-2.60's review asked for look and feel; these are the feel). */
export const HUD = {
  /** The text readouts refresh at this interval (ms); the compass redraws every frame. */
  textEvery: 100,
  /** The map re-renders into its own texture at most this often (s); the texture blits
   * into the canvas every frame — the map scene is too costly per frame at its floor band. */
  mapEvery: 0.5,
  /** The inset's square side and its margin from the canvas' corner, in CSS pixels. */
  insetSize: 224,
  margin: 14,
  /** The inset's altitude: the map's floor band, the closest it draws. */
  insetAltitude: MAP_FLOOR,
} as const;

/** One frame of what the HUD shows: the active camera's state, plain numbers. */
export interface HudSnapshot {
  mode: 'walk' | 'fly' | 'map';
  lat: Radians;
  lon: Radians;
  /** The eye's height above sea level (m). */
  altitude: Meters;
  /** The ground under the eye (m above sea), when the walk knows it. */
  groundHeight: Meters | null;
  /** The camera's eye and look direction, planet-centered meters, world frame. */
  eye: Vec3d;
  forward: Vec3d;
  seed: string;
  /** The view as URL parameters (`viewQuery`), the end of the copied line. */
  url: string;
}

/**
 * The camera's heading, clockwise from north (0 = N, 90° = E), from its eye and where it
 * looks. North is the meridian toward the pole, projected onto the ground at the eye; at
 * the pole itself every way is south, and the heading falls to the eye's own longitude.
 */
export function headingOf(eye: Readonly<Vec3d>, forward: Readonly<Vec3d>): Radians {
  const up = eye.clone().normalize();
  const north = new Vec3d(0, 1, 0).addScaled(up, -up.y);
  if (north.lengthSq() < 1e-12) return Math.atan2(up.x, up.z);
  north.normalize();
  const east = north.clone().cross(up);
  const f = forward.clone().addScaled(up, -up.dot(forward));
  return Math.atan2(f.dot(east), f.dot(north));
}

/** The camera's pitch (rad, up from the horizon, ±π/2 straight up or down). */
export function pitchOf(eye: Readonly<Vec3d>, forward: Readonly<Vec3d>): Radians {
  const up = eye.clone().normalize();
  const f = forward.clone().normalize();
  return Math.asin(Math.max(-1, Math.min(1, f.dot(up))));
}

/** The heading in degrees, 0 to 360 — the one normalization every readout shares. */
export function headingDegrees(rad: Radians): number {
  return (((rad / DEG) % 360) + 360) % 360;
}

/** "57.3123° S, 14.2042° E": the hemisphere spelled, four decimals, for reading aloud. */
export function formatLatLon(lat: Radians, lon: Radians): string {
  const phi = lat / DEG;
  const lambda = lon / DEG;
  return `${Math.abs(phi).toFixed(4)}° ${phi < 0 ? 'S' : 'N'}, ${Math.abs(lambda).toFixed(4)}° ${
    lambda < 0 ? 'W' : 'E'
  }`;
}

/**
 * What P copies in both modes: one line, short enough to paste into a report. The address holds the
 * seed, the place and the camera; before it stand the heights, which it does not tell.
 */
export function hudCopyBlock(s: Readonly<HudSnapshot>): string {
  const ground = s.groundHeight !== null ? `, ground ${s.groundHeight.toFixed(0)} m` : '';
  return `${s.mode}, eye ${s.altitude.toFixed(0)} m${ground}: ?${s.url}`;
}

/** Which parts of the HUD `?hud=` asks for; `off` under the benchmark unless it says so. */
export function hudModes(value: string | null, bench: boolean): { data: boolean; map: boolean } {
  const v = value ?? (bench ? 'off' : 'on');
  return { data: v !== 'off', map: v === 'on' || v === 'map' };
}

/** The compass strip's cardinal names, every 45° from north. */
const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

/**
 * The overlay: a DOM column in the canvas' bottom-right corner (the compass strip and
 * the readouts) with the inset drawn into the canvas just below it, `update()` called once
 * a frame with the active camera's state. The compass redraws every frame it shows and
 * the text refreshes at `HUD.textEvery`; the inset's map re-renders into its own small
 * texture at `HUD.mapEvery` and that texture blits into the canvas every frame — the
 * world's post pipeline clears the canvas each frame, so anything less would flicker.
 */
export class OrientationHud {
  /** Whether the HUD shows at all (H toggles; `?hud=` sets the start). */
  visible: boolean;
  /** Hidden for now, whatever `visible` says: a card or touch controls need its place. */
  resting = false;
  /** Whether the moving map inset draws (`?hud=data` starts without it). */
  mapOn: boolean;

  private readonly box: HTMLElement;
  private readonly compass: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly text: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly renderer: WebGPURenderer;
  private readonly map: WorldMapScene;
  private readonly inset: MapInset;
  private readonly ratio: number;
  private lastMapAt = -Infinity;
  private lastTextAt = -Infinity;
  private readonly state: HudSnapshot;

  constructor(opts: {
    root: HTMLElement;
    renderer: WebGPURenderer;
    map: WorldMapScene;
    seed: string;
    modes: { data: boolean; map: boolean };
    /** The key that copies the view, P unless it says so, and what its button does. */
    copyKey?: string;
    copy?: () => void;
  }) {
    this.visible = opts.modes.data;
    this.mapOn = opts.modes.map;
    this.renderer = opts.renderer;
    this.map = opts.map;
    this.inset = new MapInset(opts.map);
    this.ratio = Math.min(2, window.devicePixelRatio || 1);
    this.state = {
      mode: 'walk',
      lat: 0,
      lon: 0,
      altitude: 0,
      groundHeight: null,
      eye: new Vec3d(),
      forward: new Vec3d(0, 0, 1),
      seed: opts.seed,
      url: '',
    };
    this.box = document.createElement('div');
    this.box.className = `wg-hud${opts.modes.map ? '' : ' wg-hud-no-map'}`;
    this.box.style.display = 'none';
    this.compass = document.createElement('canvas');
    this.compass.className = 'wg-hud-compass';
    this.compass.width = HUD.insetSize * this.ratio;
    this.compass.height = 44 * this.ratio;
    this.ctx = this.compass.getContext('2d');
    this.text = document.createElement('div');
    this.text.className = 'wg-hud-text';
    this.hint = document.createElement('div');
    this.hint.className = 'wg-hud-hint';
    this.hint.textContent = `H hides · ${opts.copyKey ?? 'P'} copies the view`;
    this.box.append(this.compass, this.text, this.hint);
    const { copy } = opts;
    if (copy) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'wg-hud-copy';
      button.textContent = 'Copy the view';
      // The keys stay with the walk.
      button.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.button === 0) copy();
      });
      this.hint.before(button);
    }
    opts.root.append(this.box);
  }

  /** H toggles the whole HUD (the readouts and the inset together). */
  toggle(): void {
    this.visible = !this.visible;
    if (!this.visible) this.box.style.display = 'none';
  }

  /** One frame: the compass every frame, the text at `HUD.textEvery`, the inset's map
   * re-rendered at `HUD.mapEvery` and its texture blitted into the canvas every frame. */
  update(nowMs: number, dt: number, s: Readonly<HudSnapshot>): void {
    const st = this.state;
    st.mode = s.mode;
    st.lat = s.lat;
    st.lon = s.lon;
    st.altitude = s.altitude;
    st.groundHeight = s.groundHeight;
    st.eye.copy(s.eye);
    st.forward.copy(s.forward);
    st.url = s.url;
    if (!this.visible || this.resting || s.mode === 'map') {
      if (this.box.style.display !== 'none') this.box.style.display = 'none';
      return;
    }
    this.box.style.display = '';
    const heading = headingOf(st.eye, st.forward);
    const pitch = pitchOf(st.eye, st.forward);
    this.drawCompass(heading);
    if (nowMs - this.lastTextAt >= HUD.textEvery) {
      this.lastTextAt = nowMs;
      const degrees = headingDegrees(heading);
      this.text.innerHTML = [
        `<b>${formatLatLon(st.lat, st.lon)}</b>`,
        `alt ${st.altitude.toFixed(0)} m${
          st.groundHeight !== null ? ` · ground ${st.groundHeight.toFixed(0)} m` : ''
        }`,
        `${Math.round(degrees) % 360}°${Math.abs(pitch / DEG) >= 0.05 ? ` · pitch ${(pitch / DEG).toFixed(1)}°` : ''}`,
      ].join('<br>');
    }
    if (this.mapOn) this.renderInset(nowMs, dt, st);
  }

  /**
   * The moving map: the map scene re-aimed at the camera, north-up at its floor band,
   * re-rendered into its own small texture at `HUD.mapEvery` (the map draws the whole
   * globe's tiles at once — too costly per frame), and that texture blitted into the
   * canvas' lower-right corner below the readouts every frame, because the world's own
   * final pass clears the canvas each frame. The map's own camera is shared, so `M`
   * opens where the player stands — as it already did — and the inset never fights the
   * bands' fades, which settle at the fixed altitude.
   */
  private renderInset(nowMs: number, dt: number, s: Readonly<HudSnapshot>): void {
    const canvas = this.renderer.domElement;
    const size = HUD.insetSize;
    const x = canvas.clientWidth - size - HUD.margin;
    // Three r187's WebGPU backend hands the rect to `setScissorRect` unflipped, and
    // WebGPU counts y from the canvas' TOP (verified by tools/scissor.preview.ts), so
    // the square's y here is its top edge, not the bottom's as setScissor's doc says.
    const y = canvas.clientHeight - size - HUD.margin;
    if ((nowMs - this.lastMapAt) / 1000 >= HUD.mapEvery) {
      this.lastMapAt = nowMs;
      const orbit = this.map.orbit;
      orbit.lat = s.lat;
      orbit.lon = s.lon;
      orbit.heading = 0;
      orbit.altitude = orbit.targetAltitude = HUD.insetAltitude;
      this.inset.render(this.renderer, size, dt);
    }
    this.inset.blit(this.renderer, x, y, size);
  }

  /** The compass strip: a ±45° tape of ticks and cardinals under a center caret. */
  private drawCompass(heading: Radians): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const w = HUD.insetSize;
    const h = 44;
    const half = w / 2;
    ctx.setTransform(this.ratio, 0, 0, this.ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const degrees = headingDegrees(heading);
    const pxPerDeg = w / 90;
    ctx.font = '10px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Every 15° mark within the ±45° window, at its own place on the tape.
    for (let m = Math.ceil((degrees - 45) / 15) * 15; m <= degrees + 45; m += 15) {
      const x = half + (m - degrees) * pxPerDeg;
      const at = ((m % 360) + 360) % 360;
      if (at % 45 === 0) {
        const name = CARDINALS[at / 45]!;
        ctx.fillStyle = name.length === 1 ? '#ffb347' : '#b9c0c8';
        ctx.fillRect(x - 0.5, name.length === 1 ? 6 : 9, 1, name.length === 1 ? 12 : 9);
        ctx.fillText(name, x, 27);
      } else {
        ctx.fillStyle = '#8a929a';
        ctx.fillRect(x - 0.5, 11, 1, 7);
        ctx.fillText(at.toString(), x, 27);
      }
    }
    // The caret at the top edge, and the exact heading under it (359.7 reads 0, not 360).
    ctx.fillStyle = '#ffb347';
    ctx.beginPath();
    ctx.moveTo(half - 4, 0);
    ctx.lineTo(half + 4, 0);
    ctx.lineTo(half, 6);
    ctx.fill();
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillStyle = '#f2f2f2';
    ctx.fillText(`${Math.round(degrees) % 360}°`, half, 38);
  }

  /**
   * Copies the view block (`hudCopyBlock`) — of `snap`, or of the last frame's state —
   * and tells the caller how it went, for a toast.
   */
  async copy(snap?: Readonly<HudSnapshot>): Promise<'copied' | 'refused'> {
    try {
      await navigator.clipboard.writeText(hudCopyBlock(snap ?? this.state));
      return 'copied';
    } catch {
      return 'refused';
    }
  }

  dispose(): void {
    this.box.remove();
  }
}
