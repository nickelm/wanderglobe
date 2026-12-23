/**
 * The heights of a patch of ground (D-695): its unnamed peaks by prominence, its mean slope, and
 * the drawn top a cairn stands on.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { offsetPoint } from '@nickelm/wanderglobe/edits';
import { CHALLENGE } from './numbers';
import type { HeightAt } from './types';

/** The unit directions of a square grid of `step` m, `2 k + 1` a side, round `c`; row by row. */
export function patchOf(c: Readonly<Vec3d>, k: number, step: number, radius: number): Vec3d[] {
  const out: Vec3d[] = [];
  for (let y = -k; y <= k; y++)
    for (let x = -k; x <= k; x++) out.push(offsetPoint(c, 0, y * step, x * step, radius));
  return out;
}

/**
 * The tops of a square patch of heights, `n` a side, with at least `least` m of prominence, highest
 * first (ties by place). A top's prominence is how far one must go down from it to reach higher
 * ground; the patch's edge counts as higher ground, so a slope that rises out of it is no peak.
 */
export function prominentTops(
  h: ArrayLike<number>,
  n: number,
  least: number,
): { at: number; prominence: number }[] {
  const order = Array.from({ length: n * n }, (_, i) => i).sort((a, b) => h[b]! - h[a]! || a - b);
  // Islands join as the water falls; each knows its top, the highest place in it.
  const root = new Int32Array(n * n).fill(-1);
  const edge = n * n;
  const find = (i: number): number => {
    let r = i;
    while (r !== edge && root[r] !== r) r = root[r]!;
    while (i !== edge && root[i] !== r) [i, root[i]] = [root[i]!, r];
    return r;
  };
  const out: { at: number; prominence: number }[] = [];
  const done = (top: number, col: number) => {
    if (h[top]! - col >= least) out.push({ at: top, prominence: h[top]! - col });
  };
  for (const i of order) {
    root[i] = i;
    const x = i % n;
    const y = (i - x) / n;
    const join = (j: number) => {
      const a = find(i);
      const b = j === edge ? edge : find(j);
      if (a === b) return;
      // The higher top keeps the island; roots are tops, and the edge stands over all.
      const higher = b === edge || (a !== edge && (h[b]! > h[a]! || (h[b] === h[a] && b < a)));
      const [keep, lose] = higher ? [b, a] : [a, b];
      done(lose, h[i]!);
      root[lose] = keep;
    };
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const u = x + dx;
        const v = y + dy;
        if (u < 0 || v < 0 || u >= n || v >= n) join(edge);
        else if (root[v * n + u]! >= 0) join(v * n + u);
      }
  }
  return out.sort((a, b) => h[b.at]! - h[a.at]! || a.at - b.at);
}

/**
 * The top of the mountain a place is on: up from place to place of the fine ground until none about
 * it is higher, at most `reach` m away. A peak's place in the graph, and an unnamed height's on its
 * grid, lie beside the real top.
 */
export function summitBy(
  from: Readonly<Vec3d>,
  ground: HeightAt,
  reach: number,
  radius: number,
): Vec3d {
  let at = new Vec3d().copy(from);
  let height = ground(at);
  for (const step of [CHALLENGE.sight.step, CHALLENGE.sight.step / 3])
    for (;;) {
      let next = at;
      for (const p of patchOf(at, 1, step, radius)) {
        const h = ground(p);
        if (h <= height || p.distanceTo(from) * radius > reach) continue;
        height = h;
        next = p;
      }
      if (next === at) break;
      at = next;
    }
  return at;
}

/** The mean slope (rad) of the ground within `CHALLENGE.village.slopeReach` of `c`. */
export function meanSlope(c: Readonly<Vec3d>, ground: HeightAt, radius: number): number {
  const { slopeReach: reach, slopeStep: step } = CHALLENGE.village;
  const d = CHALLENGE.sight.step;
  let sum = 0;
  let count = 0;
  for (let y = -reach; y <= reach; y += step)
    for (let x = -reach; x <= reach; x += step) {
      if (Math.hypot(x, y) > reach) continue;
      const at = (dy: number, dx: number) => ground(offsetPoint(c, 0, y + dy, x + dx, radius));
      sum += Math.atan(Math.hypot(at(d, 0) - at(-d, 0), at(0, d) - at(0, -d)) / (2 * d));
      count++;
    }
  return sum / count;
}

/**
 * The drawn top at a peak's place: the highest ground within 30 m of it. Where that lies on the rim
 * of the search, the ground still rises, so the search moves there and looks again, a few times.
 */
export function drawnTop(
  peak: Readonly<Vec3d>,
  ground: HeightAt,
  radius: number,
): { at: Vec3d; height: number } {
  const T = CHALLENGE.top;
  const scan = (c: Readonly<Vec3d>, reach: number, step: number) => {
    let best = { at: new Vec3d().copy(c), height: ground(c), out: 0 };
    for (let y = -reach; y <= reach; y += step)
      for (let x = -reach; x <= reach; x += step) {
        const out = Math.hypot(x, y);
        if (out > reach) continue;
        const at = offsetPoint(c, 0, y, x, radius);
        const height = ground(at);
        if (height > best.height) best = { at, height, out };
      }
    return best;
  };
  let top = scan(peak, T.reach, T.step);
  for (let k = 1; k < T.moves && top.out > T.reach - 2 * T.step; k++)
    top = scan(top.at, T.reach, T.step);
  const { at, height } = scan(top.at, T.step, T.fine);
  return { at, height };
}

/** The places `drawnTop` may ask for: enough to make the ground ready. */
export function topPlaces(peak: Readonly<Vec3d>, radius: number): Vec3d[] {
  const T = CHALLENGE.top;
  return patchOf(peak, 1, T.reach * (T.moves + 1), radius);
}

/**
 * The steepest grade (rad) on the gentlest of the straight ways up the last 600 m to a top, over
 * the fine ground: whether a flank leads up at all. It is a hint and proves no route.
 */
export function gentlestApproach(top: Readonly<Vec3d>, ground: HeightAt, radius: number): number {
  const A = CHALLENGE.approach;
  let best = Math.PI / 2;
  for (let w = 0; w < A.ways; w++) {
    const heading = (w / A.ways) * 2 * Math.PI;
    let most = 0;
    for (let s = A.step; s <= A.reach; s += A.step) {
      const rise =
        ground(offsetPoint(top, heading, s - A.step, 0, radius)) -
        ground(offsetPoint(top, heading, s, 0, radius));
      most = Math.max(most, Math.atan(rise / A.step));
    }
    best = Math.min(best, most);
  }
  return best;
}
