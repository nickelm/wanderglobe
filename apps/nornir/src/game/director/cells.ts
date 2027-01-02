import { cubeFaceUvToDirection, Vec3d } from '@nickelm/wanderglobe/core';
import type { CubeFace } from '@nickelm/wanderglobe/core';
import { cellAt } from './way';

const scratch = new Vec3d();

/** The middle of a cell on a cube grid of `n` cells an edge. */
export function cellCenter(n: number, cell: number): [number, number, number] {
  const face = Math.floor(cell / (n * n)) as CubeFace;
  const j = Math.floor(cell / n) % n;
  const d = cubeFaceUvToDirection(face, ((cell % n) + 0.5) / n, (j + 0.5) / n, scratch);
  return [d.x, d.y, d.z];
}

/** The cells of a grid of `n` an edge, each about `every` (m) wide, within `reach` (m) of a place, each once, across the cube's seams. */
export function cellsNear(
  n: number,
  x: number,
  y: number,
  z: number,
  reach: number,
  every: number,
  radius: number,
): number[] {
  const found = new Set<number>();
  const step = every / 2;
  const k = Math.ceil((reach + every) / step);
  // Two directions along the ground: the axis the place is farthest from gives the first.
  const u = new Vec3d(0, 0, 0);
  const up = new Vec3d(x, y, z).normalize();
  if (Math.abs(up.x) <= Math.abs(up.y) && Math.abs(up.x) <= Math.abs(up.z)) u.x = 1;
  else if (Math.abs(up.y) <= Math.abs(up.z)) u.y = 1;
  else u.z = 1;
  u.cross(up).normalize();
  const v = new Vec3d().copy(up).cross(u);
  for (let i = -k; i <= k; i++)
    for (let j = -k; j <= k; j++) {
      const d = scratch
        .copy(up)
        .addScaled(u, (i * step) / radius)
        .addScaled(v, (j * step) / radius);
      found.add(cellAt(n, d.x, d.y, d.z));
    }
  return [...found].sort((a, b) => a - b);
}
