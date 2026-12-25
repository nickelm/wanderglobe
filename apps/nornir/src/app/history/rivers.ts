/**
 * The rivers of the coarse grid as strokes. The snapshot says how much water each cell carries but
 * not where it goes, so a cell is joined to its lower neighbor that carries the most, or to the sea.
 */
import type { CubeGrid } from '@nickelm/wanderglobe/core';
import type { SnapshotGrid } from '../../history/snapshot/format';

export interface Rivers {
  count: number;
  /** Per stroke nine numbers: from, bend and to, unit directions. */
  points: Float32Array;
  /** Discharge as the snapshot packs it, 0..255. */
  size: Uint8Array;
}

export function buildRivers(grid: CubeGrid, map: SnapshotGrid, least: number): Rivers {
  const { river, height, region } = map;
  const { neighbors8, centers } = grid;
  const down = new Int32Array(grid.cellCount).fill(-1);
  const up = new Int32Array(grid.cellCount).fill(-1);
  for (let c = 0; c < grid.cellCount; c++) {
    if (river[c] < least || region[c] < 0) continue;
    // Where the water stands broad over many cells, a marsh or a lake, there is no one bed to draw.
    let alike = 0;
    for (let k = 0; k < 8; k++) {
      const q = neighbors8[8 * c + k];
      if (q >= 0 && region[q] >= 0 && river[q] >= least && Math.abs(river[q] - river[c]) < 5)
        alike++;
    }
    if (alike > 4) continue;
    let best = -1;
    let most = -Infinity;
    for (let k = 0; k < 8; k++) {
      const q = neighbors8[8 * c + k];
      if (q < 0) continue;
      const sea = region[q] < 0;
      if (!sea && (river[q] < river[c] - 2 || (river[q] <= river[c] && height[q] >= height[c])))
        continue;
      // Straight neighbors before diagonal ones, the larger river before the smaller.
      const score = (sea ? river[c] : river[q]) - (k > 3 ? 1.5 : 0) - height[q] / 400;
      if (score > most) [best, most] = [q, score];
    }
    down[c] = best;
  }
  for (let c = 0; c < grid.cellCount; c++) {
    const d = down[c];
    if (d >= 0 && region[d] >= 0 && (up[d] < 0 || river[up[d]] < river[c])) up[d] = c;
  }
  const points: number[] = [];
  const size: number[] = [];
  for (let c = 0; c < grid.cellCount; c++) {
    const d = down[c];
    if (d < 0) continue;
    const at = (a: number, i: number): number => centers[3 * a + i];
    const u = up[c] >= 0 ? up[c] : c;
    for (let i = 0; i < 3; i++) points.push((at(u, i) + at(c, i)) / 2);
    for (let i = 0; i < 3; i++) points.push(at(c, i));
    for (let i = 0; i < 3; i++) points.push((at(d, i) + at(c, i)) / 2);
    size.push(river[c]);
    if (up[d] !== c && region[d] >= 0) {
      // A tributary runs on to the middle of the river it joins.
      for (let i = 0; i < 3; i++) points.push((at(d, i) + at(c, i)) / 2);
      for (let i = 0; i < 3; i++) points.push((at(d, i) * 3 + at(c, i)) / 4);
      for (let i = 0; i < 3; i++) points.push(at(d, i));
      size.push(river[c]);
    }
  }
  return { count: size.length, points: Float32Array.from(points), size: Uint8Array.from(size) };
}
