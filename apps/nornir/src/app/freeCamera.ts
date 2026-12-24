/**
 * The free camera (P-019, WP-2.22): a debug camera on the input layer that detaches from the
 * character, which stays where it stands. It drives the world view's observer camera:
 *
 * - **Entering** starts at the chase camera's eye, direction and field of view, so the view
 *   does not jump. **Leaving** glides back to the chase camera's place behind the character
 *   (a cut beyond GLIDE_RANGE), and the character has not moved.
 * - **Moving.** W A S D along the view, Space and X straight up and down, Q E turn; the mouse
 *   looks while the right button is held, which takes the pointer until it is released (D-097).
 * - **Speed.** The wheel scales it by SPEED_STEP a notch, from MIN_SPEED to MAX_SPEED; Shift
 *   held gives FAST times as much. It carries over to the next time the camera detaches.
 * - **Tools.** T brings the character to the ground under the camera; G toggles collision with
 *   the ground; P copies the view as a link that opens it again (`cam=` in the URL); 1–9
 *   recall a bookmark and Shift with the number stores one, kept per world in the browser.
 *
 * Speeds and steps are tuning values for feel.
 */
import { DEG, Vec3d } from '@nickelm/wanderglobe/core';
import type { ObserverCamera, ObserverPose } from '@nickelm/wanderglobe/render';
import { OBSERVER_MIN_HEIGHT } from '@nickelm/wanderglobe/render';
import { BOOST } from '@nickelm/wanderglobe/render';
import { BOOKMARK_SLOTS } from './input/actions';
import type { Intent } from './input/inputManager';
import type { StickInput } from './touchControls';

export const MIN_SPEED = 1;
export const MAX_SPEED = 5000;
/** Speed factor per wheel notch: four notches double it. */
export const SPEED_STEP = 2 ** 0.25;
/** Shift's factor. */
export const FAST = 10;
export const START_SPEED = 10;
/** Nearest the free camera comes to the ground with collision on (m): under the chase eye. */
export const FREE_CLEARANCE = 0.2;
/** Farther than this from the chase camera's place, leaving cuts rather than glides (m). */
export const GLIDE_RANGE = 3000;
export const GLIDE_SECONDS = 0.6;

/** What a frame of the free camera asks of the app. */
export interface FreeCameraEvents {
  teleport: boolean;
  /** A view link to copy, or null. */
  copy: string | null;
}

/** Where a chase camera is: the free camera's way back. */
export interface CameraPlace {
  eye: Readonly<Vec3d>;
  forward: Readonly<Vec3d>;
  fov: number;
}

/** A Storage the bookmarks live in (localStorage in the app; it may throw). */
export type BookmarkStorage = Pick<Storage, 'getItem' | 'setItem'>;

export class FreeCamera {
  speed = START_SPEED;
  private glide: {
    from: { eye: Vec3d; forward: Vec3d; fov: number };
    t: number;
    to: () => CameraPlace;
  } | null = null;
  private noteText = '';
  private noteUntil = 0;
  private clock = 0;

  constructor(
    readonly observer: ObserverCamera,
    private readonly storage: () => BookmarkStorage | null,
    private readonly seed: () => string,
  ) {}

  /** Takes over the observer at another camera's place, or where the observer is (null). */
  enter(from: CameraPlace | null): void {
    const ob = this.observer;
    ob.manualSpeed = this.speed;
    ob.boostFactor = FAST;
    ob.clearance = FREE_CLEARANCE;
    ob.collide = true;
    ob.input.forward = ob.input.right = ob.input.turn = ob.input.climb = 0;
    ob.input.boost = 0;
    if (from) ob.placeAt(from.eye, from.forward, from.fov);
    this.glide = null;
  }

  /** Gives the observer back its own pace and floor (the stations, the benchmark). */
  leave(): void {
    const ob = this.observer;
    ob.manualSpeed = null;
    ob.boostFactor = BOOST;
    ob.clearance = OBSERVER_MIN_HEIGHT;
    ob.collide = true;
    ob.input.forward = ob.input.right = ob.input.turn = ob.input.climb = 0;
    ob.input.boost = 0;
    this.glide = null;
  }

  /** Whether the camera is gliding back to the character. */
  get returning(): boolean {
    return this.glide !== null;
  }

  /**
   * Starts the way back to `to` (read each frame, as the character's camera settles); false
   * if it is too far for a glide and the app should cut.
   */
  returnTo(to: () => CameraPlace): boolean {
    const ob = this.observer;
    const target = to();
    if (ob.eye.distanceTo(target.eye) > GLIDE_RANGE) return false;
    this.glide = {
      from: { eye: ob.eye.clone(), forward: ob.forward.clone(), fov: ob.fov },
      t: 0,
      to,
    };
    return true;
  }

  /** Advances the glide; true once it has arrived. */
  updateGlide(dt: number): boolean {
    const g = this.glide;
    if (!g) return true;
    g.t = Math.min(1, g.t + dt / GLIDE_SECONDS);
    const s = g.t * g.t * (3 - 2 * g.t);
    const to = g.to();
    const eye = new Vec3d()
      .copy(g.from.eye)
      .scale(1 - s)
      .addScaled(to.eye, s);
    const fwd = new Vec3d()
      .copy(g.from.forward)
      .scale(1 - s)
      .addScaled(to.forward, s);
    if (fwd.length() < 1e-6) fwd.copy(to.forward);
    fwd.normalize();
    const ob = this.observer;
    ob.collide = false;
    ob.placeAt(eye, fwd, g.from.fov + (to.fov - g.from.fov) * s);
    if (g.t < 1) return false;
    this.glide = null;
    return true;
  }

  /** One frame's intent, and a touch screen's stick: movement, look, speed, and the tools. */
  apply(
    intent: Intent,
    radPerPixel: number,
    dt: number,
    stick: Readonly<StickInput> | null = null,
  ): FreeCameraEvents {
    this.clock += dt;
    const ob = this.observer;
    const events: FreeCameraEvents = { teleport: false, copy: null };
    if (this.glide) return events;
    const inp = ob.input;
    inp.forward = intent.forward;
    inp.right = intent.sidestep;
    inp.turn = intent.turn;
    inp.climb = (intent.ascend ? 1 : 0) - (intent.descend ? 1 : 0);
    inp.boost = intent.fast ? 1 : 0;
    if (stick) {
      inp.forward = clamp(inp.forward + stick.forward, -1, 1);
      inp.right = clamp(inp.right + stick.right, -1, 1);
      inp.climb = clamp(inp.climb + stick.climb, -1, 1);
      if (stick.boost) inp.boost = 1;
    }
    const dx = intent.look.dx + intent.orbit.dx;
    const dy = intent.look.dy + intent.orbit.dy;
    // Mouse up looks up (the observer's drag has down looking down).
    if (dx || dy) ob.drag(dx, dy, radPerPixel);
    if (intent.zoom) {
      // Wheel up (negative) is faster.
      this.speed = clamp(this.speed * SPEED_STEP ** -intent.zoom, MIN_SPEED, MAX_SPEED);
      ob.manualSpeed = this.speed;
    }
    const p = intent.pressed;
    if (p.has('teleport')) {
      events.teleport = true;
      this.note('character brought here');
    }
    if (p.has('collision')) {
      ob.collide = !ob.collide;
      this.note(ob.collide ? 'collision on' : 'collision off');
    }
    if (p.has('copyView')) {
      events.copy = viewQuery(this.seed(), ob.pose);
      this.note('view copied');
    }
    for (const n of BOOKMARK_SLOTS) {
      if (!p.has(`bookmark${n}`)) continue;
      if (intent.fast) {
        this.store(n, ob.pose);
        this.note(`bookmark ${n} stored`);
      } else {
        const pose = this.recall(n);
        if (pose) {
          ob.setPose(pose);
          this.note(`bookmark ${n}`);
        } else this.note(`no bookmark ${n} (Shift ${n} stores one)`);
      }
    }
    return events;
  }

  /** The overlay's line: speed, altitude, ground clearance, coordinates and collision. */
  status(): string {
    const ob = this.observer;
    const boost = ob.input.boost ? FAST : 1;
    const lat = ob.lat / DEG;
    const lon = ob.lon / DEG;
    const parts = [
      `${formatSpeed(this.speed * boost)}`,
      `alt ${formatLength(ob.altitude)}`,
      `ground ${formatLength(ob.height)}`,
      `${Math.abs(lat).toFixed(4)}° ${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(4)}° ${lon < 0 ? 'W' : 'E'}`,
      `heading ${((ob.heading / DEG + 360) % 360).toFixed(0)}°`,
      ob.collide ? 'collision on' : 'collision off',
    ];
    const note = this.clock < this.noteUntil ? ` · ${this.noteText}` : '';
    return parts.join(' · ') + note;
  }

  /** The line on a touch screen, which has room for one thing: the note, else speed and height. */
  briefStatus(): string {
    if (this.clock < this.noteUntil) return this.noteText;
    const ob = this.observer;
    const speed = this.speed * (ob.input.boost ? FAST : 1);
    return `${formatSpeed(speed)} · ground ${formatLength(ob.height)}`;
  }

  private note(text: string, seconds = 2): void {
    this.noteText = text;
    this.noteUntil = this.clock + seconds;
  }

  /** Shows a line after the status for a while (a place jumped to, by its name). */
  announce(text: string, seconds = 8): void {
    this.note(text, seconds);
  }

  private key(): string {
    return `wanderglobe.bookmarks.${this.seed()}`;
  }

  private all(): Record<string, ObserverPose> {
    try {
      const raw = this.storage()?.getItem(this.key());
      return raw ? (JSON.parse(raw) as Record<string, ObserverPose>) : {};
    } catch {
      return {};
    }
  }

  store(n: number, pose: ObserverPose): void {
    const all = this.all();
    all[n] = pose;
    try {
      this.storage()?.setItem(this.key(), JSON.stringify(all));
    } catch {
      // Storage refused (a private window): the bookmark lasts only as long as nothing.
    }
  }

  recall(n: number): ObserverPose | null {
    return this.all()[n] ?? null;
  }
}

/** The view as URL parameters: the world, the walk's spot and the camera (`cam=`). */
export function viewQuery(seed: string, p: ObserverPose): string {
  const lat = (p.lat / DEG).toFixed(6);
  const lon = (p.lon / DEG).toFixed(6);
  const cam = [
    lat,
    lon,
    p.altitude.toFixed(2),
    (p.heading / DEG).toFixed(2),
    (p.pitch / DEG).toFixed(2),
    (p.fov / DEG).toFixed(1),
  ].join(',');
  return `seed=${encodeURIComponent(seed)}&mode=fly&lat=${lat}&lon=${lon}&cam=${cam}`;
}

/** Reads `cam=` back; null if it is not six numbers. */
export function parseCam(text: string | null): ObserverPose | null {
  if (!text) return null;
  const v = text.split(',').map(Number);
  if (v.length !== 6 || v.some((x) => !Number.isFinite(x))) return null;
  return {
    lat: v[0]! * DEG,
    lon: v[1]! * DEG,
    altitude: v[2]!,
    heading: v[3]! * DEG,
    pitch: v[4]! * DEG,
    fov: v[5]! * DEG,
  };
}

function formatSpeed(v: number): string {
  return v >= 1000 ? `${(v / 1000).toFixed(1)} km/s` : `${v.toFixed(v < 10 ? 1 : 0)} m/s`;
}

function formatLength(m: number): string {
  return Math.abs(m) >= 10_000 ? `${(m / 1000).toFixed(1)} km` : `${m.toFixed(1)} m`;
}

function clamp(x: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, x));
}
