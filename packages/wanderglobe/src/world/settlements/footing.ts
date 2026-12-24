/**
 * The ground under a settlement's structures: a footprint's corners and the lowest and highest
 * drawn ground under it (WP-2.98a), which the city's meshes stand their plinths on and the
 * obstacle records their floors (WP-2.119).
 */

import * as exact from '../../core/exact';

/** Heights (m) of the drawn ground: lowest and highest under a footprint, or null if unknown. */
export type GroundAt = (x: number, y: number) => number | null;

/**
 * Spacing (m) of the ground's samples along a foot's edges (WP-2.98a, D-640): the finest level's
 * vertex spacing, so a hollow between two corners (a stream's channel, a cut's toe) is found.
 */
export const FOOT_STEP = 3;

/**
 * The lowest and highest ground under a closed outline (local x, y pairs), sampled at its
 * corners and every FOOT_STEP m along its edges; null until loaded.
 */
export function outlineGround(g: GroundAt, cs: readonly number[]): [number, number] | null {
  let lo = Infinity;
  let hi = -Infinity;
  const n = cs.length / 2;
  for (let i = 0; i < n; i++) {
    const ax = cs[i * 2]!;
    const ay = cs[i * 2 + 1]!;
    const bx = cs[((i + 1) % n) * 2]!;
    const by = cs[((i + 1) % n) * 2 + 1]!;
    const k = Math.max(1, Math.ceil(exact.hypot(bx - ax, by - ay) / FOOT_STEP));
    for (let j = 0; j < k; j++) {
      const h = g(ax + ((bx - ax) * j) / k, ay + ((by - ay) * j) / k);
      if (h === null) return null;
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
  }
  return [lo, hi];
}

/** Corners of an oriented box (counterclockwise) in local coordinates. */
export function corners(x: number, y: number, a: number, hl: number, hw: number): number[] {
  const c = exact.cos(a);
  const s = exact.sin(a);
  return [
    x - hl * c + hw * s,
    y - hl * s - hw * c,
    x + hl * c + hw * s,
    y + hl * s - hw * c,
    x + hl * c - hw * s,
    y + hl * s + hw * c,
    x - hl * c - hw * s,
    y - hl * s + hw * c,
  ];
}

export function footprintGround(
  g: GroundAt,
  cs: number[],
  x: number,
  y: number,
): [number, number] | null {
  // The corners, every FOOT_STEP m along the walls (WP-2.98a), and the center.
  const edge = outlineGround(g, cs);
  if (edge === null) return null;
  const [lo, hi] = edge;
  const hc = g(x, y);
  if (hc === null) return null;
  return [Math.min(lo, hc), Math.max(hi, hc)];
}
