/**
 * A site's stones as placed parts of the building kit (P-079): one model each, turned, leaned and
 * stretched to its size, but for walls, gables and towers, which are masonry (`masonry.ts`). A body,
 * a ray and a sight line meet the masonry where it stands, of the rest the whole block of the model.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { partSolid } from '../obstacles/solids';
import type { PutSolid } from '../obstacles/solids';
import type { Placement } from '../structures/bridges';
import { cellBoxes, isMasonry, MASONRY, slabsOf } from './masonry';
import type { SiteShape, SiteStone } from './site';

/** The block every shape fills: x across its middle, y from −1 at its foot to 0 at its top, z from 0 to 1. */
const SITE_BLOCK = 'tunnel-retaining';
/** How much of a stone's height goes under the ground, so that a slope never shows its foot. */
export const SITE_FOOT = 1 / 3;

/** The model of a stone that is drawn from one: walls, gables and towers are built (`masonry.ts`). */
const modelOf = (s: SiteStone): string =>
  s.shape === 'standing' || s.shape === 'boulder' ? `site-stone-${s.shape}` : `site-${s.shape}`;

/** Shapes whose models lie on both sides of their middle line; the others' begin at their near side. */
const CENTERED: readonly SiteShape[] = ['arch', 'arch-broken', 'conduit', 'block'];
/** Of a bay, the share of its length that half a pier takes, and of its height over the arch's crown. */
const BAY = { pier: 0.133, crown: 0.29 };

/** The blocks that stop a body: all of a stone, but of a bay its piers and what lies over the arch. */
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
  return [part];
}

/**
 * The stone's own frame on `ground` (m over the sea): unit vectors along it, up it and to its far
 * side, and the point at its middle on the ground, or `top` m over the sea.
 */
export function frameOf(
  s: Pick<SiteStone, 'dir' | 'heading' | 'lean'>,
  ground: number,
  R: number,
): { at: Vec3d; x: Vec3d; y: Vec3d; z: Vec3d } {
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
  return { at: up.scale(R + ground), x: along, y: upward, z: across };
}

/** The part of a stone that stands on `ground` (m over the sea), or where it `stands` of its own. */
export function placeStone(s: SiteStone, ground: number, R: number): Placement {
  const { at, x: along, y: upward, z: across } = frameOf(s, s.stands?.top ?? ground, R);
  const [long, thick, high] = s.size;
  const whole = s.stands ? high : high * (1 + SITE_FOOT);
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

/** The masonry that stands, as boxes over its cells. */
function masonrySolids(s: SiteStone, ground: number, R: number, put: PutSolid): void {
  const f = frameOf(s, ground, R);
  const near = f.at.clone().addScaled(f.z, -s.size[1] / 2);
  for (const b of slabsOf(s))
    for (const { u0, u1, y0, y1 } of cellBoxes(b)) {
      const [mid, half] = [(u0 + u1) / 2, b.thick / 2];
      const [x, z] = b.turned ? [b.x + half, b.z + mid] : [b.x + mid, b.z + half];
      const [wide, deep] = b.turned ? [b.thick, u1 - u0] : [u1 - u0, b.thick];
      partSolid(
        {
          model: SITE_BLOCK,
          // Its block hangs from its top and begins at its near side.
          at: near.clone().addScaled(f.x, x).addScaled(f.y, y1).addScaled(f.z, z - deep / 2), // prettier-ignore
          x: f.x.clone().scale(wide),
          y: f.y.clone().scale(y1 - y0),
          z: f.z.clone().scale(deep),
        },
        s.what,
        R,
        put,
      );
    }
}

/** The kerb round a pool, one box a side, and its bottom. */
function kerbSolids(s: SiteStone, ground: number, R: number, put: PutSolid): void {
  const f = frameOf(s, ground, R);
  const { kerb, sides } = MASONRY;
  const [far, high] = [s.size[0] / 2, s.size[2]];
  for (let k = 0; k < sides; k++) {
    const a = ((k + 0.5) * 2 * Math.PI) / sides;
    const [c, d] = [exact.cos(a), exact.sin(a)];
    const out = f.x.clone().scale(c).addScaled(f.z, d);
    const along = f.z.clone().scale(c).addScaled(f.x, -d);
    const at = f.at.clone().addScaled(out, far - kerb).addScaled(f.y, high); // prettier-ignore
    const long = 2 * far * exact.sin(Math.PI / sides);
    const part = { x: along.scale(long), y: f.y.clone().scale(high + 0.5), z: out.scale(kerb) };
    partSolid({ model: SITE_BLOCK, at, ...part }, s.what, R, put);
  }
  const wide = 2 * (far - kerb);
  const at = f.at.clone().addScaled(f.y, MASONRY.bed);
  const bed = { x: f.x.scale(wide), y: f.y.scale(0.5), z: f.z.scale(wide) };
  at.addScaled(new Vec3d(bed.z.x, bed.z.y, bed.z.z), -0.5);
  partSolid({ model: SITE_BLOCK, at, ...bed }, s.what, R, put);
}

/** The stones as solids: a body steps onto the low ones and is stopped by the rest. */
export function stoneSolids(
  stones: readonly SiteStone[],
  ground: (d: Readonly<Vec3d>) => number,
  R: number,
  put: PutSolid,
): void {
  for (const s of stones) {
    if (s.shape === 'floor') continue;
    const at = s.stands ? 0 : ground(new Vec3d(...s.dir));
    if (isMasonry(s)) masonrySolids(s, at, R, put);
    else if (s.shape === 'basin') kerbSolids(s, at, R, put);
    else
      for (const block of blocksOf(s, placeStone(s, at, R)))
        partSolid({ ...block, model: SITE_BLOCK }, s.what, R, put);
  }
}
