/**
 * A site's stones as placed parts of the building kit (P-079): one model each, turned, leaned and
 * stretched to its size. A body, a ray and a sight line meet a wall's and a gable's courses as they
 * are drawn, of the rest the whole block the model stands in.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { partSolid, partSolids } from '../obstacles/solids';
import type { PutSolid } from '../obstacles/solids';
import type { Placement } from '../structures/bridges';
import type { SiteShape, SiteStone } from './site';

/** The block every shape fills: x across its middle, y from −1 at its foot to 0 at its top, z from 0 to 1. */
const SITE_BLOCK = 'tunnel-retaining';
/** How much of a stone's height goes under the ground, so that a slope never shows its foot. */
export const SITE_FOOT = 1 / 3;

const WALLS = ['site-wall-a', 'site-wall-b', 'site-wall-c'] as const;

/** The model of a stone; which of the walls follows from its heading. */
const modelOf = (s: SiteStone): string =>
  s.shape === 'wall'
    ? WALLS[Math.floor(Math.abs(s.heading) * 1000) % WALLS.length]!
    : s.shape === 'standing' || s.shape === 'boulder'
      ? `site-stone-${s.shape}`
      : `site-${s.shape}`;

/** Shapes that step down along their length: what stops a body is as high as it looks there. */
const STEPPED: readonly SiteStone['shape'][] = ['wall', 'gable'];

/** How thick a tower's walls are, as a share of its sides. */
const TOWER_WALL = 0.25;
/** Shapes whose models lie on both sides of their middle line; the others' begin at their near side. */
const CENTERED: readonly SiteShape[] = ['arch', 'arch-broken', 'conduit', 'block'];
/** Of a bay, the share of its length that half a pier takes, and of its height over the arch's crown. */
const BAY = { pier: 0.133, crown: 0.29 };

/**
 * The blocks that stop a body: all of a stone, but of a tower's corner its two walls, and of a bay
 * its piers and what lies over the arch.
 */
function blocksOf(s: SiteStone, whole: Placement): Placement[] {
  const part = CENTERED.includes(s.shape)
    ? { ...whole, at: whole.at.clone().addScaled(whole.z, -0.5) }
    : whole;
  if (s.shape === 'arch' || s.shape === 'arch-broken') {
    const pier = (end: number): Placement => ({
      ...part,
      at: part.at.clone().addScaled(part.x, (end * (1 - BAY.pier)) / 2),
      x: part.x.clone().scale(BAY.pier),
    });
    if (s.shape === 'arch-broken') return [pier(-1)];
    return [pier(-1), pier(1), { ...part, y: part.y.clone().scale(BAY.crown) }];
  }
  if (s.shape !== 'tower') return [part];
  const near = { ...part, z: part.z.clone().scale(TOWER_WALL) };
  const side = {
    ...part,
    at: part.at.clone().addScaled(part.x, -(1 - TOWER_WALL) / 2),
    x: part.x.clone().scale(TOWER_WALL),
  };
  return [near, side];
}

/** The part of a stone that stands on `ground` (m over the sea), or where it `stands` of its own. */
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
  const whole = s.stands ? high : high * (1 + SITE_FOOT);
  const at = up.clone().scale(R + (s.stands?.top ?? ground));
  if (!s.stands) at.addScaled(upward, high);
  if (!CENTERED.includes(s.shape)) at.addScaled(across, -thick / 2);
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
    const part = placeStone(s, s.stands ? 0 : ground(new Vec3d(...s.dir)), R);
    if (STEPPED.includes(s.shape)) partSolids(part, s.what, R, put);
    else
      for (const block of blocksOf(s, part))
        partSolid({ ...block, model: SITE_BLOCK }, s.what, R, put);
  }
}
