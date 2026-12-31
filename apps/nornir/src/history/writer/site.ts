/**
 * Where exactly a trace goes. The history knows a place to within a cell of its map, a few
 * kilometers; the drawn ground has a river, a bank and a knoll there that the map had not. The
 * writer looks at that ground and picks the spot the text asks for: dry, even enough, by the water
 * or on a height where the place was called so.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { asin } from '../maths';
import type { PlaceKind } from '../snapshot/format';

/** The drawn ground, as the writer asks for it. */
export interface Ground {
  /** The planet's radius (m). */
  radius: number;
  /** Readies the ground within `size` meters, in steps; what is ready takes none. */
  prepare?(dir: Readonly<Vec3d>, size: number): Generator<void>;
  /** Height above the sea (m) at a unit direction. */
  height(dir: Readonly<Vec3d>): number;
  /** Whether water stands or flows there. */
  wet(dir: Readonly<Vec3d>): boolean;
  /** How densely trees stand there, 0 to 1 (`SurfaceAnswer.forest` of the world's queries); none where absent. */
  forest?(dir: Readonly<Vec3d>): number;
  /** Whether something else has the land within `size` meters: a town, a road, a tunnel's mouth, another trace. */
  taken?(dir: Readonly<Vec3d>, size: number): boolean;
  /** The land without its small relief, roads and rivers: cheap, for a search over kilometers. */
  land?(dir: Readonly<Vec3d>): { height: number; wet: boolean };
  /** Whether a road or a tunnel's mouth itself comes within `size` meters. */
  way?(dir: Readonly<Vec3d>, size: number): boolean;
}

/** The ground of a site near the eye: what ruins, roads and the small remains ask of it besides. */
export type SiteLand = Ground & Required<Pick<Ground, 'prepare' | 'forest' | 'taken'>>;

export interface Site {
  dir: Vec3d;
  /** How far from the place the history named (m). */
  moved: number;
  /** Lowest to highest ground under the footprint (m). */
  uneven: number;
}

export const SITE_TUNING = {
  /** How far the search goes, half a cell of the history's map, and its step (m). */
  reach: 3000,
  step: 150,
  /** The narrowest water that a chosen spot is searched for (m). */
  stream: 10,
  /** The steepest mean fall over a footprint that a town or a mound is put on (m per m). */
  steep: 0.22,
  /** What the wishes are worth: evenness, nearness, water at hand, a rise over the land around, open land. */
  even: 8,
  near: 1,
  water: 2,
  rise: 1.5,
  open: 2,
} as const;

const turn = 2 * Math.PI;

/** The tangent directions east and north at `dir`. */
function frame(dir: Readonly<Vec3d>): [Vec3d, Vec3d] {
  const pole = Math.abs(dir.y) > 0.999 ? new Vec3d(1, 0, 0) : new Vec3d(0, 1, 0);
  const east = pole.cross(dir).normalize();
  return [east, dir.clone().cross(east).normalize()];
}

/** The direction `east` and `north` meters from `dir`. */
export function offsetBy(dir: Readonly<Vec3d>, east: number, north: number, radius: number): Vec3d {
  const [e, n] = frame(dir);
  return dir
    .clone()
    .addScaled(e, east / radius)
    .addScaled(n, north / radius)
    .normalize();
}

/** The heading (rad, clockwise from north) in which `to` lies from `from`. */
export function headingTo(from: Readonly<Vec3d>, to: Readonly<Vec3d>): number {
  const [e, n] = frame(from);
  const x = to.dot(e);
  const y = to.dot(n);
  const far = Math.sqrt(x * x + y * y);
  if (far < 1e-12) return 0;
  const a = asin(x / far);
  return y >= 0 ? a : Math.PI - a;
}

/** A ring of `n` points at `r` meters round `dir`, clockwise from north. */
export function ringAt(
  dir: Readonly<Vec3d>,
  r: number | ((k: number) => number),
  n: number,
  radius: number,
  sin: (x: number) => number,
): Vec3d[] {
  return Array.from({ length: n }, (_, k) => {
    const a = (k / n) * turn;
    const far = typeof r === 'number' ? r : r(k);
    return offsetBy(dir, far * sin(a), far * sin(a + turn / 4), radius);
  });
}

let around: { i: number; j: number; moved: number }[] | null = null;
/** The spots of a search, in steps east and north, the nearest first. */
function spotsAround(): { i: number; j: number; moved: number }[] {
  if (around) return around;
  const T = SITE_TUNING;
  const n = Math.floor(T.reach / T.step);
  around = [];
  for (let j = -n; j <= n; j++)
    for (let i = -n; i <= n; i++) {
      const moved = T.step * Math.sqrt(i * i + j * j);
      if (moved <= T.reach) around.push({ i, j, moved });
    }
  // Equals stay in the order of the rows: sorting is stable.
  return around.sort((a, b) => a.moved - b.moved);
}

/**
 * The best spot for a footprint of `size` meters round `dir`, or null where none is dry, even and
 * free. It yields after every spot it has weighed.
 */
export function* findSite(
  ground: Ground,
  dir: Readonly<Vec3d>,
  size: number,
  kind: PlaceKind | 'height' | 'any',
  sin: (x: number) => number,
): Generator<void, Site | null> {
  const T = SITE_TUNING;
  const { radius } = ground;
  const wet = (d: Readonly<Vec3d>): boolean => ground.wet(d) || ground.height(d) < 0.5;
  // The spots above find slopes and lakes; a stream slips between them.
  const allDry = function* (at: Readonly<Vec3d>): Generator<void, boolean> {
    const n = Math.ceil((size * 1.15) / T.stream);
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++)
        if (i * i + j * j <= n * n && ground.wet(offsetBy(at, i * T.stream, j * T.stream, radius)))
          return false;
      yield;
    }
    return true;
  };
  const wantsWater =
    kind === 'river bank' || kind === 'ford' || kind === 'cove' || kind === 'harbor';
  const wantsHeight = kind === 'hilltop' || kind === 'height';
  let best: Site | null = null;
  let least = Infinity;
  for (const { i, j, moved } of spotsAround()) {
    // The nearest first: once nearness alone costs more than the best spot, no other can win.
    const far = (T.near * moved) / T.reach;
    if (far - (wantsHeight ? T.rise : 0) >= least) break;
    const at = offsetBy(dir, i * T.step, j * T.step, radius);
    if (ground.taken?.(at, size * 1.15)) continue;
    if (ground.prepare) yield* ground.prepare(at, size + 210);
    yield;
    if (wet(at)) continue;
    const spots = [
      at,
      ...ringAt(at, size * 0.5, 6, radius, sin),
      ...ringAt(at, size * 1.15, 12, radius, sin),
    ];
    if (spots.some(wet)) continue;
    const heights = spots.map((d) => ground.height(d));
    const uneven = Math.max(...heights) - Math.min(...heights);
    if (uneven > 2 * size * T.steep) continue;
    let cost = far + (T.even * uneven) / (2 * size);
    if (wantsWater && !ringAt(at, size + 90, 12, radius, sin).some(wet)) cost += T.water;
    if (ground.forest) {
      // People built in the open, and what they built is seen only there.
      const trees = spots.reduce((sum, d) => sum + Math.min(1, ground.forest!(d) / 0.3), 0);
      cost += (T.open * trees) / spots.length;
    }
    if (wantsHeight) {
      const round = ringAt(at, size + 200, 8, radius, sin).map((d) => ground.height(d));
      const mean = round.reduce((a, b) => a + b, 0) / round.length;
      cost -= T.rise * Math.max(0, Math.min(1, (heights[0] - mean) / 15));
    }
    if (cost < least && (yield* allDry(at))) [best, least] = [{ dir: at, moved, uneven }, cost];
  }
  return best;
}
