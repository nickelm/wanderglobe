/**
 * The vertical profile before WP-2.93 (`designProfile`'s moving averages, D-104's steep
 * tunnels and D-457's short bores), kept so the tools can lay a stored plan out the old way
 * (`tools/profile.preview.ts`, LEGACY=1) and measure the new profile against it.
 */
import { STRUCTURE, structureAt } from '../../src/world/networks/alignment';
import type { EarthworkLimits, Structure } from '../../src/world/networks/alignment';

export const TUNNEL_GRADE = 0.25;

/**
 * The design elevation along arc lengths `s` over `ground` (see the module
 * comment): grade at most `maxGrade` (one bound, or one per point, where a link
 * changes class), ends at `startZ` and `endZ` when given.
 */
export function designProfile(
  ground: readonly number[],
  s: readonly number[],
  maxGrade: number | ArrayLike<number>,
  opts: { smooth?: number; verticalCurve?: number; startZ?: number; endZ?: number } = {},
): number[] {
  const n = ground.length;
  // The grade bound between points i − 1 and i: per point, the stricter of the two.
  const G =
    typeof maxGrade === 'number'
      ? () => maxGrade
      : (i: number) => Math.min(maxGrade[i]!, maxGrade[i - 1]!);
  // The ground smoothed over `smooth` m: the line follows the terrain's trend, not its texture.
  const target = movingAverage(ground, s, opts.smooth ?? 200);
  if (opts.startZ !== undefined) target[0] = opts.startZ;
  if (opts.endZ !== undefined) target[n - 1] = opts.endZ;
  // The mean of the largest grade-bounded curve below `v` and the smallest above it.
  const bounded = (v: readonly number[]) => {
    const below = v.slice();
    const above = v.slice();
    for (let i = 1; i < n; i++) {
      const d = G(i) * (s[i]! - s[i - 1]!);
      below[i] = Math.min(below[i]!, below[i - 1]! + d);
      above[i] = Math.max(above[i]!, above[i - 1]! - d);
    }
    for (let i = n - 2; i >= 0; i--) {
      const d = G(i + 1) * (s[i + 1]! - s[i]!);
      below[i] = Math.min(below[i]!, below[i + 1]! + d);
      above[i] = Math.max(above[i]!, above[i + 1]! - d);
    }
    return below.map((b, i) => 0.5 * (b + above[i]!));
  };
  // Vertical curves: a moving average keeps a uniform grade bound, but not exactly where
  // the bound changes along the line or its window gains or loses a sample unevenly
  // (unevenly spaced samples, steep forced stretches), so the curve is projected back
  // onto the bounded curves the same way.
  const z = bounded(movingAverage(bounded(target), s, opts.verticalCurve ?? 150));
  // Pin the ends, easing the change back under the grade.
  const pin = (i: number, value: number, dir: 1 | -1) => {
    z[i] = value;
    for (let k = i + dir; k >= 0 && k < n; k += dir) {
      const d = G(Math.max(k, k - dir)) * Math.abs(s[k]! - s[k - dir]!);
      const lo = z[k - dir]! - d;
      const hi = z[k - dir]! + d;
      if (z[k]! >= lo && z[k]! <= hi) break;
      z[k] = Math.min(hi, Math.max(lo, z[k]!));
    }
  };
  if (opts.startZ !== undefined) pin(0, opts.startZ, 1);
  if (opts.endZ !== undefined) pin(n - 1, opts.endZ, -1);
  return z;
}

/** A centered moving average over `window` m of arc length. */
function movingAverage(v: readonly number[], s: readonly number[], window: number): number[] {
  const n = v.length;
  if (window <= 0 || n < 3) return v.slice();
  const out = new Array<number>(n);
  let lo = 0;
  let hi = 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    while (hi < n && s[hi]! <= s[i]! + window / 2) sum += v[hi++]!;
    while (s[lo]! < s[i]! - window / 2) sum -= v[lo++]!;
    out[i] = sum / (hi - lo);
  }
  return out;
}

/** Most passes of the steep-tunnel profile (D-104); it settles in two or three. */
export const TUNNEL_PASSES = 6;

/**
 * The design profile with steep tunnels (D-104): designed with each point's class grade
 * `classGrade`, then the points it tunnels (by their `limits`; null for none, an unrouted
 * point) take a bound of TUNNEL_GRADE and the profile is designed again; points no longer
 * tunneled go back to their class's grade and it is designed once more, until no point
 * leaves (the set only shrinks; at most TUNNEL_PASSES passes). Inside a tunnel the road may
 * climb at TUNNEL_GRADE, as the dwarven roads do; on the ground it keeps its class's grade.
 * Returns the profile and the grade bound it kept per point.
 */
export function steepTunnelProfile(
  ground: readonly number[],
  s: readonly number[],
  classGrade: readonly number[],
  limits: (i: number) => EarthworkLimits | null,
  opts: { startZ?: number; endZ?: number } = {},
): { design: number[]; grade: number[] } {
  const tunnelAt = (z: readonly number[], i: number) => {
    const l = limits(i);
    return l !== null && structureAt(z[i]!, ground[i]!, l) === STRUCTURE.Tunnel;
  };
  let grade = classGrade.slice();
  let design = designProfile(ground, s, grade, opts);
  let steep = design.map((_, i) => tunnelAt(design, i));
  for (let pass = 0; pass < TUNNEL_PASSES && steep.some(Boolean); pass++) {
    grade = classGrade.map((g, i) => (steep[i] ? Math.max(g, TUNNEL_GRADE) : g));
    design = designProfile(ground, s, grade, opts);
    const still = steep.map((on, i) => on && tunnelAt(design, i));
    if (still.every((on, i) => on === steep[i])) break;
    steep = still;
  }
  return { design, grade };
}

/** A bore shorter than this (m) opens as a cutting instead (WP-2.83a, D-457). */
export const TUNNEL_MIN_RUN = 25;

/**
 * Opens bores shorter than `TUNNEL_MIN_RUN` as cuttings (WP-2.83a, D-457): a bore is born
 * wherever the profile would cut more than `tunnelCut` (30 m) into the ground, however
 * briefly, and a bore of a few meters is two portals and their linings round a vestigial
 * arch (seed 1983's shortest is 7.5 m). The points keep the profile they were designed
 * with, so the cut the road then holds open may run deeper than `tunnelCut` — a blasted
 * pass — and `joinTunnels` runs after this, so a short bore against a longer one across a
 * deep cleft joins it rather than opening twice. In place.
 */
export function openShortBores(structure: Structure[], s: readonly number[]): void {
  let i = 0;
  while (i < structure.length) {
    if (structure[i] !== STRUCTURE.Tunnel) {
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < structure.length && structure[j + 1] === STRUCTURE.Tunnel) j++;
    if (s[j]! - s[i]! < TUNNEL_MIN_RUN)
      for (let k = i; k <= j; k++) structure[k] = STRUCTURE.Corridor;
    i = j + 1;
  }
}
