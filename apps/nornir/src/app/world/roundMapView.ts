/**
 * The world's own map as the picture of the interface's round map (P-084, WP-2.275): the map scene drawn
 * north up over the player into a target of its own and read back. The map draws the whole globe's tiles
 * at once, so it is drawn anew only once the player has gone a way, or while its tiles are still coming;
 * between two pictures the round map slides over the last one. Farther out it is drawn from higher up.
 */
import { DEG, Vec3d } from '@nickelm/wanderglobe/core';
import { MAP_FLOOR } from '@nickelm/wanderglobe/render';
import type { WorldMapScene } from '@nickelm/wanderglobe/render';
import { RenderTarget, SRGBColorSpace } from 'three/webgpu';
import type { WebGPURenderer } from 'three/webgpu';
import type { MapView } from '../interface/view';

/** The picture's side (px; a row of it is a multiple of 256 bytes). */
const SIDE = 1024;
/** What the round map shows of it from edge to edge at its zoom 0 (m). */
const SHOWS = 24_000;
/** How far one goes until it is drawn anew, as a share of what is shown, and no less than that at zoom 0. */
const GONE = 0.1;
/** How often it is drawn while tiles are missing, and how often that is worth it (ms, times). */
const EVERY = 1500;
const TRIES = 12;

/**
 * Whether a picture shows the map all over: its middle and corners are drawn. While the graphics card
 * still compiles what draws the map, a picture comes back empty, though no tile is missing.
 */
export function drawnAll(px: ArrayLike<number>, side: number): boolean {
  const last = side - 1;
  const mid = side >> 1;
  return [0, last, last * side, last * side + last, mid * side + mid].every(
    (i) => px[4 * i + 3] > 0,
  );
}

/** Draws the map into a target (px to its side), north up and straight down from so high (m). */
export function drawFromAbove(
  renderer: WebGPURenderer,
  map: WorldMapScene,
  target: RenderTarget,
  side: number,
  spot: Readonly<Vec3d>,
  high: number,
): void {
  const { orbit } = map;
  const kept = pick(orbit);
  const before = renderer.getRenderTarget();
  // The map itself leans the more the lower it is.
  const { limits } = orbit;
  const { maxTilt } = limits;
  try {
    orbit.lat = Math.asin(Math.max(-1, Math.min(1, spot.y)));
    orbit.lon = Math.atan2(spot.x, spot.z);
    orbit.heading = 0;
    orbit.altitude = orbit.targetAltitude = high;
    limits.maxTilt = 0;
    renderer.setRenderTarget(target);
    map.renderInset(0, side);
  } finally {
    renderer.setRenderTarget(before);
    limits.maxTilt = maxTilt;
    Object.assign(orbit, kept);
  }
}

export class RoundMapView {
  private target: RenderTarget | null = null;
  private readonly canvas = document.createElement('canvas');
  private readonly ctx = this.canvas.getContext('2d');
  private image: ImageData | null = null;
  /** Where the picture was drawn, null before the first, and from how high (m). */
  private at: Vec3d | null = null;
  private high = MAP_FLOOR;
  /** From how high it was asked for last. */
  private wanted = MAP_FLOOR;
  private asked = false;
  private tries = 0;
  private last = -Infinity;

  constructor(
    private readonly renderer: WebGPURenderer,
    private readonly map: WorldMapScene,
    private readonly radius: number,
  ) {
    this.canvas.width = this.canvas.height = SIDE;
  }

  /** What a picture from so high shows from edge to edge, as a share of the height. */
  private get wide(): number {
    return 2 * Math.tan((this.map.camera.fov * DEG) / 2);
  }

  /** Another world: the picture is of the old one. */
  forget(): void {
    this.at = null;
    this.tries = 0;
    this.last = -Infinity;
  }

  /**
   * The map for where one stands, `zoom` doublings farther out than at first; null until there is a
   * picture. Call it before the frame is drawn.
   */
  view(spot: Readonly<Vec3d>, zoom: number, now: number): MapView | null {
    const { at, radius } = this;
    const way = GONE * SHOWS * 2 ** Math.max(0, zoom);
    const gone = at ? at.distanceTo(spot) * radius : Infinity;
    // All that is shown until it is drawn anew lies within the picture.
    const high = Math.max(MAP_FLOOR, (SHOWS * 2 ** zoom + 2 * way) / this.wide);
    if (high !== this.wanted) {
      this.wanted = high;
      this.tries = 0;
      this.last = -Infinity;
    }
    if (gone > way) this.tries = 0;
    if (!this.asked && this.tries < TRIES && now - this.last > EVERY) void this.draw(spot, now);
    if (!at) return null;
    const north = new Vec3d(0, 1, 0).addScaled(at, -at.y).normalize();
    const east = north.clone().cross(at);
    const across = this.high * this.wide;
    return {
      picture: this.canvas,
      across,
      shows: SHOWS,
      x: 0.5 + (spot.dot(east) * radius) / across,
      y: 0.5 - (spot.dot(north) * radius) / across,
    };
  }

  private async draw(spot: Readonly<Vec3d>, now: number): Promise<void> {
    const { renderer, map, ctx } = this;
    if (!ctx) return;
    this.asked = true;
    this.last = now;
    if (!this.target) {
      this.target = new RenderTarget(SIDE, SIDE, { samples: renderer.samples });
      this.target.texture.name = 'round map';
      this.target.texture.colorSpace = SRGBColorSpace;
    }
    const { target } = this;
    const there = spot.clone();
    const high = this.wanted;
    drawFromAbove(renderer, map, target, SIDE, spot, high);
    const whole = map.relief.stats.pending === 0;
    try {
      const px = await renderer.readRenderTargetPixelsAsync(target, 0, 0, SIDE, SIDE);
      const bytes = new Uint8Array(px.buffer, px.byteOffset, px.byteLength);
      if (!drawnAll(bytes, SIDE)) return;
      // Two whole pictures: the first may still have the coarse tiles of the asking frame.
      this.tries += whole ? TRIES / 2 : 1;
      this.image ??= ctx.createImageData(SIDE, SIDE);
      this.image.data.set(bytes);
      ctx.putImageData(this.image, 0, 0);
      this.at = there;
      this.high = high;
    } catch (e) {
      console.warn('The round map could not be read', e);
      this.tries = TRIES;
    } finally {
      this.asked = false;
    }
  }
}

const pick = ({ lat, lon, heading, altitude, targetAltitude }: WorldMapScene['orbit']) => ({
  lat,
  lon,
  heading,
  altitude,
  targetAltitude,
});
