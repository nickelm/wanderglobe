/** Synthetic rivers for tests. */
import { latLonToDirection } from '../../src/core/coords';
import { DEG } from '../../src/core/units';
import type { Rivers } from '../../src/world/rivers';

/**
 * One straight river along the equator from lon 10° to 10° + `spanDeg` (0.5°: about 4.4 km at
 * R = 500 km), through `pts` points.
 */
export function straightRiver(width: number, spanDeg = 0.5, pts = 8): Rivers {
  const points = new Float64Array(pts * 3);
  for (let i = 0; i < pts; i++) {
    const d = latLonToDirection(0, (10 + (spanDeg * i) / (pts - 1)) * DEG);
    points.set([d.x, d.y, d.z], i * 3);
  }
  return {
    count: 1,
    offsets: Uint32Array.from([0, pts]),
    cells: new Int32Array(pts),
    points,
    discharge: new Float32Array(pts).fill((width / 4) ** 2),
    width: new Float32Array(pts).fill(width),
    downstream: Int32Array.from([-1]),
  };
}
