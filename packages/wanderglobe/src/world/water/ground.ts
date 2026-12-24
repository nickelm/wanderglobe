/**
 * The global grid's ground at a direction, as the tile kernel reads it (`splineSamplerWgsl`): a
 * smooth spline through the cells' heights that does not swing past them. The water plan sets its
 * surfaces by it, so a river's level fits the ground its tile will be carved into.
 */
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFace, CubeFaceUv } from '../../core/coords';
import { Vec3d } from '../../core/vec3d';

export function catmullRom(a: number, b: number, c: number, d: number, t: number): number {
  return (
    0.5 *
    (2 * b +
      (c - a) * t +
      (2 * a - 5 * b + 4 * c - d) * t * t +
      (3 * b - a - 3 * c + d) * t * t * t)
  );
}

/** How much of the mean rise across b, from a to b to c, its slope keeps (`splineHold`). */
function hold(a: number, b: number, c: number): number {
  const l = b - a;
  const r = c - b;
  return l * r > 0 ? Math.min(1, (6 * Math.min(Math.abs(l), Math.abs(r))) / Math.abs(l + r)) : 0;
}

/**
 * The spline between the middle four of 4 × 4 cells `g` (rows of x), at (x, y) in 0..1: the
 * kernel's `splinePatch`. Continuous with its slope from one patch to the next (WP-2.167).
 */
export function gridSpline(g: ArrayLike<number>, x: number, y: number): number {
  let sum = 0;
  for (let j = 0; j < 2; j++) {
    const t = j ? 1 - y : y;
    const hy = (1 - t) * (1 - t) * (1 + 2 * t);
    const sy = (j ? -1 : 1) * t * (1 - t) * (1 - t);
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 - x : x;
      const hx = (1 - s) * (1 - s) * (1 + 2 * s);
      const sx = (i ? -1 : 1) * s * (1 - s) * (1 - s);
      const c = (j + 1) * 4 + i + 1;
      const kx = hold(g[c - 1]!, g[c]!, g[c + 1]!);
      const ky = hold(g[c - 4]!, g[c]!, g[c + 4]!);
      sum +=
        hx * hy * g[c]! +
        sx * hy * 0.5 * kx * (g[c + 1]! - g[c - 1]!) +
        hx * sy * 0.5 * ky * (g[c + 4]! - g[c - 4]!) +
        sx * sy * 0.25 * kx * ky * (g[c + 5]! - g[c + 3]! - g[c - 3]! + g[c - 5]!);
    }
  }
  return sum;
}

export function splineMapSampler(map: Float32Array, n: number): (d: Readonly<Vec3d>) => number {
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const uw: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const w = new Vec3d();
  const nn = n * n;
  /** The cell at (i, j) of a face, or of the face beyond its edge. */
  const at = (face: number, i: number, j: number): number => {
    if (i >= 0 && j >= 0 && i < n && j < n) return map[face * nn + j * n + i]!;
    cubeFaceUvToDirection(face as CubeFace, (i + 0.5) / n, (j + 0.5) / n, w);
    directionToCubeFace(w, uw);
    const ci = Math.min(n - 1, Math.max(0, Math.floor(uw.u * n)));
    const cj = Math.min(n - 1, Math.max(0, Math.floor(uw.v * n)));
    return map[uw.face * nn + cj * n + ci]!;
  };
  const g = new Float64Array(16);
  return (d) => {
    directionToCubeFace(d, uv);
    const fi = uv.u * n - 0.5;
    const fj = uv.v * n - 0.5;
    const i0 = Math.floor(fi);
    const j0 = Math.floor(fj);
    const tx = fi - i0;
    const ty = fj - j0;
    const face = uv.face;
    for (let b = 0; b < 4; b++)
      for (let a = 0; a < 4; a++) g[b * 4 + a] = at(face, i0 - 1 + a, j0 - 1 + b);
    return gridSpline(g, tx, ty);
  };
}
