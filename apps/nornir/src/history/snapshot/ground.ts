/** What the snapshot's finders share: the coarse grid of a world with its rock, heights and water. */
import type { PhysicalWorld } from '@nickelm/wanderglobe/contract';
import type { CubeGrid } from '@nickelm/wanderglobe/core';
import { arc } from '../maths';
import { BIOMES, FIRST_COVER, LITHOLOGY_OF_ROCK, ROCK_OF_LITHOLOGY, ROCKS } from './tables';
import type { BiomeName, RockName } from './tables';

/** Rock down from the surface, the top first: what it is and how thick (m). */
export type Layers = { rock: RockName; thickness: number }[];

export class CoarseGround {
  /** What each cell's ground is made of, loose covers included, and the bedrock beneath, by `ROCKS`. */
  readonly surface: Uint8Array;
  readonly bedrock: Uint8Array;
  readonly landCells: readonly number[];
  readonly cellSize: number;
  readonly m: PhysicalWorld['world']['maps'];
  /** The unit of the column that is the bedrock of each cell, −1 without a record. */
  private readonly unit: Int32Array;
  private readonly stream: Float32Array;

  constructor(
    readonly world: PhysicalWorld,
    readonly grid: CubeGrid,
    /** The region of each cell, −1 at sea. */
    readonly region: Int16Array,
  ) {
    this.m = world.world.maps;
    this.stream = this.m.discharge;
    this.cellSize = Math.sqrt(
      (4 * Math.PI * world.graph.radius * world.graph.radius) / grid.cellCount,
    );
    const cells: number[] = [];
    for (let c = 0; c < grid.cellCount; c++) if (this.isLand(c)) cells.push(c);
    this.landCells = cells;
    const n = grid.cellCount;
    this.surface = new Uint8Array(n);
    this.bedrock = new Uint8Array(n);
    this.unit = new Int32Array(n).fill(-1);
    this.readRock();
  }

  /** The highest unit of a cell's column whose rock the lithology byte names; under a cover, the highest at all. */
  private readRock(): void {
    const { lithology } = this.m;
    const g = this.world.world.info.geology;
    const { surface, bedrock } = this;
    for (const c of this.landCells) {
      const byte = lithology[c] & 0x7f;
      surface[c] = ROCK_OF_LITHOLOGY[byte];
      bedrock[c] = surface[c] >= FIRST_COVER ? 0 : surface[c];
      if (!g) continue;
      if (g.cover[c]) surface[c] = g.cover[c];
      const column = g.domainColumn[g.domain[c]];
      const first = g.columnStart[column];
      for (let u = first; u < first + g.columnLength[column]; u++) {
        const kind = g.unitRock[u];
        if (bedrock[c] !== 0 && LITHOLOGY_OF_ROCK[kind] !== byte) continue;
        bedrock[c] = kind;
        this.unit[c] = u;
        break;
      }
      if (bedrock[c] === 0) bedrock[c] = ROCKS.indexOf('gneiss');
      if (surface[c] < FIRST_COVER) surface[c] = bedrock[c];
    }
  }

  /** The rock below a cell down to a depth (m), from the geology's column. */
  layers(c: number, depth: number): Layers {
    const g = this.world.world.info.geology;
    const first = this.unit[c];
    if (!g || first < 0) return [{ rock: ROCKS[this.bedrock[c]], thickness: depth }];
    const column = g.domainColumn[g.domain[c]];
    const end = g.columnStart[column] + g.columnLength[column];
    const out: Layers = [];
    for (let u = first, left = depth; u < end && left > 0; u++) {
      const thickness = Math.min(left, g.unitThickness[u]);
      out.push({ rock: ROCKS[g.unitRock[u]], thickness });
      left -= thickness;
    }
    return out;
  }

  isLand(c: number): boolean {
    return this.m.height[c] > 0;
  }

  biome(c: number): BiomeName {
    return BIOMES[this.m.biome[c]];
  }

  neighbors(c: number): number[] {
    const out: number[] = [];
    for (let k = 0; k < 8; k++) {
      const nb = this.grid.neighbors8[c * 8 + k];
      if (nb >= 0) out.push(nb);
    }
    return out;
  }

  between(a: number, b: number): number {
    const P = this.grid.centers;
    const R = this.world.graph.radius;
    return arc(P[a * 3], P[a * 3 + 1], P[a * 3 + 2], P[b * 3], P[b * 3 + 1], P[b * 3 + 2], R);
  }

  dir(c: number): [number, number, number] {
    const P = this.grid.centers;
    return [P[c * 3], P[c * 3 + 1], P[c * 3 + 2]];
  }

  isCoast(c: number): boolean {
    return this.neighbors(c).some((nb) => !this.isLand(nb));
  }

  /** How far the ground rises within so many cells of one (m): what stands over it. */
  rise(c: number, rings: number): number {
    const seen = new Set([c]);
    let ring = [c];
    let top = this.m.height[c];
    for (let k = 0; k < rings; k++) {
      const next: number[] = [];
      for (const x of ring)
        for (const nb of this.neighbors(x)) {
          if (seen.has(nb)) continue;
          seen.add(nb);
          next.push(nb);
          top = Math.max(top, this.m.height[nb]);
        }
      ring = next;
    }
    return top - this.m.height[c];
  }

  /** Marsh, a lake, a glacier, or ground a river of this size (m³/s) floods. */
  isWet(c: number, stream: number): boolean {
    const biome = this.biome(c);
    return (
      biome === 'wetland' ||
      biome === 'mangrove' ||
      biome === 'ice sheet' ||
      this.m.lakeDepth[c] > 0 ||
      this.m.discharge[c] > stream ||
      ROCKS[this.surface[c]] === 'alluvium'
    );
  }

  /** The cell a river cell flows into, −1 at the sea: the lowest neighbor that carries as much. */
  downstream(c: number): number {
    const { height } = this.m;
    let best = -1;
    for (const nb of this.neighbors(c))
      if (
        this.isLand(nb) &&
        this.stream[nb] >= this.stream[c] &&
        nb !== c &&
        (best < 0 || height[nb] < height[best])
      )
        best = nb;
    return best >= 0 && height[best] <= height[c] ? best : -1;
  }
}
