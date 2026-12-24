/**
 * The global grid's ground at a direction, as the tile kernel reads it (`bicubicSamplerWgsl`):
 * Catmull–Rom through the cells' heights, held between the four nearest. The water plan sets its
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

export function bicubicMapSampler(map: Float32Array, n: number): (d: Readonly<Vec3d>) => number {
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
  const row = [0, 0, 0, 0];
  return (d) => {
    directionToCubeFace(d, uv);
    const fi = uv.u * n - 0.5;
    const fj = uv.v * n - 0.5;
    const i0 = Math.floor(fi);
    const j0 = Math.floor(fj);
    const tx = fi - i0;
    const ty = fj - j0;
    const face = uv.face;
    let lo = Infinity;
    let hi = -Infinity;
    for (let b = 0; b < 4; b++) {
      const r0 = at(face, i0 - 1, j0 - 1 + b);
      const r1 = at(face, i0, j0 - 1 + b);
      const r2 = at(face, i0 + 1, j0 - 1 + b);
      const r3 = at(face, i0 + 2, j0 - 1 + b);
      if (b === 1 || b === 2) {
        lo = Math.min(lo, r1, r2);
        hi = Math.max(hi, r1, r2);
      }
      row[b] = catmullRom(r0, r1, r2, r3, tx);
    }
    return Math.min(hi, Math.max(lo, catmullRom(row[0]!, row[1]!, row[2]!, row[3]!, ty)));
  };
}
