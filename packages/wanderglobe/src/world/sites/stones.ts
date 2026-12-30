/**
 * A site's stones as placed parts of the building kit (P-079): one model each, turned, leaned and
 * stretched to its size. A body is stopped by the whole block the model stands in.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { partSolid } from '../obstacles/solids';
import type { PutSolid } from '../obstacles/solids';
import type { Placement } from '../structures/bridges';
import type { SiteStone } from './site';

/** The block every shape fills: x across its middle, y from −1 at its foot to 0 at its top, z from 0 to 1. */
const SITE_BLOCK = 'tunnel-retaining';
/** How much of a stone's height goes under the ground, so that a slope never shows its foot. */
export const SITE_FOOT = 1 / 3;

const WALLS = ['site-wall-a', 'site-wall-b', 'site-wall-c'] as const;

/** The model of a stone; which of the walls follows from its heading. */
const modelOf = (s: SiteStone): string =>
  s.shape === 'wall'
    ? WALLS[Math.floor(Math.abs(s.heading) * 1000) % WALLS.length]!
    : `site-stone-${s.shape}`;

/** The part of a stone that stands on `ground` (m over the sea). */
export function placeStone(s: SiteStone, ground: number, R: number): Placement {
  const up = new Vec3d(...s.dir).normalize();
  const pole = Math.abs(up.y) > 0.999 ? new Vec3d(1, 0, 0) : new Vec3d(0, 1, 0);
  const east = pole.cross(up).normalize();
  const north = up.clone().cross(east).normalize();
  const [sin, cos] = [exact.sin(s.heading), exact.cos(s.heading)];
  const along = east.clone().scale(sin).addScaled(north, cos);
  // To the right of its length, and from there leaned over.
  const flat = along.clone().cross(up).normalize();
  const [tilt, stand] = [exact.sin(s.lean), exact.cos(s.lean)];
  const across = flat.clone().scale(stand).addScaled(up, -tilt);
  const upward = up.clone().scale(stand).addScaled(flat, tilt);
  const [long, thick, high] = s.size;
  const whole = high * (1 + SITE_FOOT);
  const at = up
    .clone()
    .scale(R + ground)
    .addScaled(upward, high)
    .addScaled(across, -thick / 2);
  return {
    model: modelOf(s),
    at,
    x: along.scale(long),
    y: upward.scale(whole),
    z: across.scale(thick),
  };
}

/** The stones as solids: a body steps onto the low ones and is stopped by the rest. */
export function stoneSolids(
  stones: readonly SiteStone[],
  ground: (d: Readonly<Vec3d>) => number,
  R: number,
  put: PutSolid,
): void {
  for (const s of stones) {
    const part = placeStone(s, ground(new Vec3d(...s.dir)), R);
    partSolid({ ...part, model: SITE_BLOCK }, s.what, R, put);
  }
}
