/**
 * The trail to a peak that the quick search did not climb (WP-2.124), by the walkability field: to
 * the top at a goat path's grade, then as steep as a walker climbs, then to a shoulder near it, and
 * else the way that came highest. What `findWalk` answers is laid by the same finish as the quick
 * search's lines and read the same way.
 */
import * as exact from '../../core/exact';
import { DEG } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import { buildWalkField } from './build';
import type { WalkHost } from './build';
import { SLOPE_CLASS, WalkField, WATER_CLASS } from './field';
import type { WalkFieldData } from './field';
import { plainGround } from './ground';
import type { WalkRunner } from './jobs';
import { LAY, PATH_LIMITS } from './lay';
import type { Laid, LayAsk } from './lay';
import { planeDistance } from './layNear';
import { findWalk } from './route';
import type { WalkAnswer } from './route';
import { tilesOf } from './trailPair';
import type { NearLines, Pair } from './trailPair';
import type { WalkGait, WayBlock } from './way';

export const PEAK_TRAIL = {
  /** Room round the pair's box for the quick search: a share of their distance, and at least (m). */
  room: 0.5,
  leastRoom: 1500,
  /** The field's side over the distance, and past it at least (m). */
  side: 1.7,
  leastSide: 4000,
  /** A trail that ends at most this far under the highest ground near the peak is at its top (m). */
  top: 5,
  /** A shoulder: at most this far under the top, and within the last ring of it (m). */
  shoulder: 100,
  rings: [250, 500, 1000],
  /** Where a walker comes no higher this far from the village, the trail goes toward the peak (m). */
  away: 500,
  /** The shoulders asked for, highest first, and the tries of each. */
  asked: 8,
  tries: 16,
} as const;

/** A walker on foot; only the ratio of its paces matters. */
const GAIT: WalkGait = { speed: 1.4, swim: 0, least: 0.4 };

/** Where a trail ends, which search gave it, and why it ends short of the top. */
export interface TrailEnd {
  end: 'top' | 'shoulder' | 'short';
  by: 'guide' | 'field45' | 'field';
  reason: WayBlock | null;
}

interface ByField extends TrailEnd {
  line: Laid;
  ms: number;
  jobMs: number;
  gpuMs: number;
  reads: number;
}

/** The trail of a pair that the quick search did not climb. */
export async function byField(
  pair: Pair,
  quick: Laid,
  o: { host: WalkHost; runner: WalkRunner; cancelled?: () => boolean },
  near: NearLines,
  check: () => void,
): Promise<ByField> {
  const t0 = performance.now();
  const { runner, cancelled } = o;
  // Without the roads' record the field has no links: a trail through a tunnel is not on the ground.
  const host: WalkHost = { ...o.host, alignments: null };
  const { frame, from } = pair;
  const { field, stats } = await buildWalkField(host, {
    center: new Vec3d(frame.cx, frame.cy, frame.cz),
    limits: PATH_LIMITS,
    side: Math.max(PEAK_TRAIL.side * pair.distance, pair.distance + PEAK_TRAIL.leastSide),
    runner,
    cancelled,
  });
  const out = { jobMs: stats.jobMs, gpuMs: stats.gpuMs, reads: 0 };
  const seek = async (f: WalkFieldData, to: Vec3d, tries?: number): Promise<WalkAnswer> => {
    const got = await findWalk(f, { from, to, gait: GAIT, runner, host, tries, cancelled });
    out.jobMs += got.jobMs;
    out.gpuMs += got.gpuMs;
    out.reads += got.reads;
    return got;
  };
  const finish = async (line: WalkAnswer['line']): Promise<Laid> => {
    const way = new Float64Array(line.heights.length * 2);
    line.heights.forEach((_, i) => {
      const at = line.points.subarray(i * 3, i * 3 + 3);
      way.set(frame.toPlane(at[0]!, at[1]!, at[2]!), i * 2);
    });
    const { result, ms } = await finishWay(pair, way, host, runner, near, check);
    out.jobMs += ms;
    out.reads += result.reads;
    return result;
  };
  const answer = (line: Laid, how: TrailEnd): ByField => ({
    ...how,
    ...out,
    line,
    ms: performance.now() - t0,
  });
  const at = ([x, y]: readonly [number, number]) => new Vec3d(...frame.toSphere(x, y));
  const goal = quick.end ? at(quick.end) : pair.to;

  // To the top, at a goat path's grade and then as steep as a walker climbs.
  let best: { answer: WalkAnswer; by: 'field45' | 'field'; high: number; at: number } | null = null;
  const even: WalkFieldData = { ...field, limits: { ...field.limits, climb: LAY.grade } };
  for (const [f, by] of [
    [even, 'field45'],
    [field, 'field'],
  ] as const) {
    const got = await seek(f, goal);
    if (got.found) {
      const line = await finish(got.line);
      const top = line.under <= PEAK_TRAIL.top;
      const [end, reason] = top ? (['top', null] as const) : (['shoulder', 'slope'] as const);
      return answer(line, { end, by, reason });
    }
    const { high, at } = highest(got.line.heights);
    if (!best || high > best.high) best = { answer: got, by, high, at };
  }

  // To a shoulder higher than what the ways to the top came to.
  const reason = best!.answer.reason;
  const top = Number.isFinite(quick.top) ? quick.top : -Infinity;
  for (const place of shouldersOf(field, pair.b, top)) {
    if (place.height <= best!.high) break;
    const got = await seek(field, at([place.x, place.y]), PEAK_TRAIL.tries);
    if (got.found) return answer(await finish(got.line), { end: 'shoulder', by: 'field', reason });
    const { high, at: most } = highest(got.line.heights);
    if (high > best!.high) best = { answer: got, by: 'field', high, at: most };
  }

  // The way that came highest, cut there.
  const { line } = best!.answer;
  const cutAt = (n: number) =>
    finish({ ...line, points: line.points.slice(0, n * 3), heights: line.heights.slice(0, n) });
  const placeAt = (P: Float64Array, i: number) =>
    frame.toPlane(P[i * 3]!, P[i * 3 + 1]!, P[i * 3 + 2]!);
  const offAt = (i: number) => planeDistance(...placeAt(line.points, i), ...pair.a);
  const rises = offAt(best!.at) >= PEAK_TRAIL.away;
  let count = rises ? best!.at + 1 : line.heights.length;
  let cut = await cutAt(count);
  // One that comes no higher than its village goes toward the peak, as far as a walker also comes
  // back: down a steep slope the way was found, and up it there is none.
  while (!rises && cut.fails.length > 0) {
    const bad = frame.toPlane(...cut.fails[0]!.at);
    let n = 0;
    let least = Infinity;
    for (let i = 0; i < count; i++) {
      const near = planeDistance(...placeAt(line.points, i), ...bad);
      if (near < least) [n, least] = [i, near];
    }
    if (n < 2 || offAt(n - 1) < PEAK_TRAIL.away) break;
    count = n;
    cut = await cutAt(count);
  }
  const shoulder =
    cut.under <= PEAK_TRAIL.shoulder && cut.short <= PEAK_TRAIL.rings[PEAK_TRAIL.rings.length - 1]!;
  return answer(cut, { end: shoulder ? 'shoulder' : 'short', by: best!.by, reason });
}

/** The line kept of a way that `findWalk` found, by a job over the tiles beside it. */
async function finishWay(
  pair: Pair,
  way: Float64Array,
  host: WalkHost,
  runner: WalkRunner,
  near: NearLines,
  check: () => void,
): Promise<{ result: Laid; ms: number }> {
  const { frame, a, b } = pair;
  const box: LayAsk['box'] = [b[0], b[1], b[0], b[1]];
  for (let k = 0; k < way.length; k += 2) {
    box[0] = Math.min(box[0], way[k]!);
    box[1] = Math.min(box[1], way[k + 1]!);
    box[2] = Math.max(box[2], way[k]!);
    box[3] = Math.max(box[3], way[k + 1]!);
  }
  const room = 2 * LAY.corridor;
  const wide: LayAsk['box'] = [box[0] - room, box[1] - room, box[2] + room, box[3] + room];
  const ground = plainGround(host, await tilesOf(pair, wide, host, check));
  const center: LayAsk['center'] = [frame.cx, frame.cy, frame.cz];
  const lines = near.of(frame, wide);
  return runner.run({
    kind: 'lay',
    ask: { ground, center, box: wide, from: a, to: b, way, ...lines },
  });
}

/** The highest place of a line and its point, the first of equal ones. */
function highest(heights: Float32Array): { high: number; at: number } {
  let at = 0;
  heights.forEach((h, i) => {
    if (h > heights[at]!) at = i;
  });
  return { high: heights[at]!, at };
}

/** The highest cell to stand on in each of 24 parts round the peak, the highest first. */
function shouldersOf(
  data: WalkFieldData,
  peak: readonly [number, number],
  top: number,
): { x: number; y: number; height: number }[] {
  const field = new WalkField(data);
  const { rings, shoulder, asked } = PEAK_TRAIL;
  const reach = rings[rings.length - 1]!;
  const parts = new Map<number, { x: number; y: number; height: number }>();
  for (let y = peak[1] - reach; y <= peak[1] + reach; y += data.cell)
    for (let x = peak[0] - reach; x <= peak[0] + reach; x += data.cell) {
      const c = field.cellOf(x, y);
      if (c < 0 || field.slope(c) > SLOPE_CLASS.slant || field.water(c) >= WATER_CLASS.deep)
        continue;
      const [cx, cy] = [field.x(c), field.y(c)];
      const off = planeDistance(cx, cy, ...peak);
      const ring = rings.findIndex((r) => off <= r);
      const height = field.height(c);
      if (ring < 0 || height < top - shoulder) continue;
      const turn = (exact.atan2(cy - peak[1], cx - peak[0]) + Math.PI) / (45 * DEG);
      const part = ring * 8 + Math.min(7, Math.floor(turn));
      const had = parts.get(part);
      if (!had || height > had.height) parts.set(part, { x: cx, y: cy, height });
    }
  return [...parts]
    .sort(([p, a], [q, b]) => b.height - a.height || p - q)
    .slice(0, asked)
    .map(([, s]) => s);
}
