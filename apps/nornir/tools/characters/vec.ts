/** Points and directions as threes, for the import tools (P-051). */
export type V3 = readonly [number, number, number];
type Three = [number, number, number];

export const add = (a: V3, b: V3, k = 1): Three => [
  a[0] + b[0] * k,
  a[1] + b[1] * k,
  a[2] + b[2] * k,
];
export const sub = (a: V3, b: V3): Three => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): Three => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** The box round points that lie one after the other. */
export function boxOf(p: ArrayLike<number>): { min: Three; max: Three } {
  const min: Three = [Infinity, Infinity, Infinity];
  const max: Three = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i++) {
    min[i % 3] = Math.min(min[i % 3], p[i]);
    max[i % 3] = Math.max(max[i % 3], p[i]);
  }
  return { min, max };
}
