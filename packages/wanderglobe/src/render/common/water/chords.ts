/**
 * Runs of a river's segments that one straight chord may stand for in a tile's drawing list. The
 * water plan's rivers bend within their own width, so a chord replaces as many segments as keep
 * within a tolerance of it, not a fixed number.
 */

/** Two directions closer than this (radians) are one point: consecutive segments share it. */
const JOINED = 1e-9;

/** Whether segment `s + 1` runs on from segment `s` (`fields` values each, ends first). */
export function joined(d: ArrayLike<number>, fields: number, s: number): boolean {
  const o = s * fields;
  const q = o + fields;
  return Math.hypot(d[o + 3]! - d[q]!, d[o + 4]! - d[q + 1]!, d[o + 5]! - d[q + 2]!) <= JOINED;
}

/** What a run may leave out. */
export interface ChordLimits {
  /** Farthest an inner point may lie from the chord (m). */
  tolerance: number;
  /** Longest chord (m). */
  length: number;
}

/**
 * The last segment of the longest run from `from`, before `to`, that a chord may stand for:
 * joined segments whose inner points keep within the tolerance of the chord and whose widths keep
 * within it (or a tenth of the width) of the chord's. `same(s)` says whether segment `s` may join
 * a run that holds `s − 1`.
 */
export function chordEnd(
  d: ArrayLike<number>,
  fields: number,
  from: number,
  to: number,
  radius: number,
  limits: ChordLimits,
  same: (s: number) => boolean = () => true,
): number {
  const F = fields;
  const a = from * F;
  const fits = (end: number): boolean => {
    const b = end * F;
    const bx = d[b + 3]! - d[a]!;
    const by = d[b + 4]! - d[a + 1]!;
    const bz = d[b + 5]! - d[a + 2]!;
    const bb = Math.max(1e-30, bx * bx + by * by + bz * bz);
    if (Math.sqrt(bb) * radius > limits.length) return false;
    const wa = d[a + 6]!;
    const wb = d[b + 7]!;
    const slack = Math.max(limits.tolerance, 0.1 * Math.max(Math.abs(wa), Math.abs(wb)));
    for (let s = from; s < end; s++) {
      const o = s * F;
      const dx = d[o + 3]! - d[a]!;
      const dy = d[o + 4]! - d[a + 1]!;
      const dz = d[o + 5]! - d[a + 2]!;
      const t = Math.min(1, Math.max(0, (dx * bx + dy * by + dz * bz) / bb));
      if (Math.hypot(dx - t * bx, dy - t * by, dz - t * bz) * radius > limits.tolerance)
        return false;
      if (Math.abs(d[o + 7]! - (wa + (wb - wa) * t)) > slack) return false;
    }
    return true;
  };
  let end = from;
  while (end + 1 < to && joined(d, F, end) && same(end + 1) && fits(end + 1)) end++;
  return end;
}
