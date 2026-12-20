/**
 * Samplers of global cube-grid maps (n × n cells per face, cell index
 * (face · n + j) · n + i) at a unit direction: bilinear, conservative maximum,
 * and a mask. The height service, the city planner and the renderer read the
 * eroded global grid through them.
 */
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import type { Vec3d } from '../../core/vec3d';

/**
 * Bilinear sampler of a global cube-grid map (n × n cells per face, cell
 * index (face · n + j) · n + i) at a unit direction, clamped at face edges.
 */
export function globalMapSampler(map: Float32Array, n: number): (d: Readonly<Vec3d>) => number {
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  return (d) => {
    directionToCubeFace(d, uv);
    const fi = Math.min(n - 1, Math.max(0, uv.u * n - 0.5));
    const fj = Math.min(n - 1, Math.max(0, uv.v * n - 0.5));
    const i0 = Math.min(n - 2, Math.floor(fi));
    const j0 = Math.min(n - 2, Math.floor(fj));
    const tx = fi - i0;
    const ty = fj - j0;
    const o = (uv.face * n + j0) * n + i0;
    const a = map[o]!;
    const b = map[o + 1]!;
    const c = map[o + n]!;
    const e = map[o + n + 1]!;
    return (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + e * tx) * ty;
  };
}

/**
 * The highest of the four cells a bilinear sample of a global cube-grid map
 * would blend (n per face): a conservative ground for floors over a coarse
 * grid, never below the surface the grid stands for.
 */
export function globalMaxSampler(map: Float32Array, n: number): (d: Readonly<Vec3d>) => number {
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  return (d) => {
    directionToCubeFace(d, uv);
    const fi = Math.min(n - 1, Math.max(0, uv.u * n - 0.5));
    const fj = Math.min(n - 1, Math.max(0, uv.v * n - 0.5));
    const i0 = Math.min(n - 2, Math.floor(fi));
    const j0 = Math.min(n - 2, Math.floor(fj));
    const o = (uv.face * n + j0) * n + i0;
    return Math.max(map[o]!, map[o + 1]!, map[o + n]!, map[o + n + 1]!);
  };
}

/** True where a global cube-grid map (n per face) is above zero in the cell under a unit direction. */
export function globalMaskSampler(map: Float32Array, n: number): (d: Readonly<Vec3d>) => boolean {
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  return (d) => {
    directionToCubeFace(d, uv);
    const i = Math.min(n - 1, Math.max(0, Math.floor(uv.u * n)));
    const j = Math.min(n - 1, Math.max(0, Math.floor(uv.v * n)));
    return map[(uv.face * n + j) * n + i]! > 0;
  };
}
