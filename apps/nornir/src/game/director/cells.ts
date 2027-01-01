import { cubeFaceUvToDirection, Vec3d } from '@nickelm/wanderglobe/core';
import type { CubeFace } from '@nickelm/wanderglobe/core';

const scratch = new Vec3d();

/** The middle of a cell on a cube grid of `n` cells an edge. */
export function cellCenter(n: number, cell: number): [number, number, number] {
  const face = Math.floor(cell / (n * n)) as CubeFace;
  const j = Math.floor(cell / n) % n;
  const d = cubeFaceUvToDirection(face, ((cell % n) + 0.5) / n, (j + 0.5) / n, scratch);
  return [d.x, d.y, d.z];
}
