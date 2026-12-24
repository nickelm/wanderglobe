/**
 * A made-up global grid with great steps in it (WP-2.167): a high country with a winding edge,
 * rough on both sides, so its cliffs cross the grid's lines at every angle and over the faces'
 * edges.
 */
import { cubeFaceUvToDirection } from '../../src/core/coords';
import type { CubeFace } from '../../src/core/coords';
import { rng } from '../../src/core/rng';

export const ESCARPMENT = { n: 64, low: 150, high: 2100, rough: 120 };

export function escarpmentGrid(): Float32Array {
  const { n, low, high, rough } = ESCARPMENT;
  const r = rng('escarpment', 'cells');
  const h = new Float32Array(6 * n * n);
  for (let face = 0; face < 6; face++)
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const d = cubeFaceUvToDirection(face as CubeFace, (i + 0.5) / n, (j + 0.5) / n);
        const edge = Math.sin(5 * d.x + 1) + Math.sin(4 * d.y + 3 * d.z) + 0.4 * Math.sin(17 * d.z);
        h[(face * n + j) * n + i] = (edge > 0 ? high : low) + rough * r.nextFloat();
      }
  return h;
}
