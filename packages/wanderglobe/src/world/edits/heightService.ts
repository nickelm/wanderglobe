/**
 * The height service: the ground's height from the global eroded grid plus the
 * terrain edits, through the one edit function. What a game asks when it cannot
 * wait for tiles: line of sight, placement, a character's ground before the
 * tiles around it have loaded. The tiles' detail (48 m samples) is left out, so
 * it is the ground at the grid's resolution (about 1.5 km at 1024 cells per face
 * on the default planet) with the corridors and channels graded in.
 */
import type { Vec3d } from '../../core/vec3d';
import { globalMapSampler } from './samplers';
import type { TerrainEdits } from './terrainEdits';

export class HeightService {
  private readonly sample: (d: Readonly<Vec3d>) => number;

  constructor(
    readonly radius: number,
    height: Float32Array,
    readonly n: number,
    readonly edits: TerrainEdits,
  ) {
    this.sample = globalMapSampler(height, n);
  }

  /**
   * Height (m above the sea; below zero on the sea floor) at a unit direction: the grid read
   * where layer 0's deformation moved the ground from (`TerrainEdits.source`), then the edits.
   */
  height(dir: Readonly<Vec3d>): number {
    return this.edits.apply(dir, this.sample(this.edits.deform ? this.edits.source(dir) : dir));
  }
}
