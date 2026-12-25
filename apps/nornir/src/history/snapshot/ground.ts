/** What the snapshot's finders share: the coarse grid of a world with its rock, heights and water. */
import type { PhysicalWorld } from '@nickelm/wanderglobe/contract';
import type { CubeGrid } from '@nickelm/wanderglobe/core';
import { arc, clamp01, sine } from '../maths';
import { BIOMES, FIRST_COVER, ROCK_OF_LITHOLOGY, ROCKS } from './tables';
import type { BiomeName, RockName } from './tables';

/**
 * How much higher the finished ground stands over the sea than the coarse pass has it, by province
 * (`PROVINCES`). The coarse heights are those before erosion; the engine then multiplies the relief
 * over the valley floors on the GPU, which this builder never sees. The medians per cell of seed 1983
 * at generator 41 (seed 4 has much the same); one factor for all of the land (6.1) explains four fifths of the spread of its
 * cell means, so a height made with these is an estimate, and the engine has the last word on a site.
 */
export const GAIN: readonly number[] = [6, 5.8, 6, 7.4, 7.3, 7.4, 8.6, 2.6, 3.5, 4.1, 8.7, 4, 5.7];
/** On the shore, where a cell is part beach and the sea holds the valley floors down, about half of it. */
const SHORE = 0.5;
/** Intrusions the record lists at a cell, at most (`INTRUSION_SLOTS`). */
const SLOTS = 2;
/** The least water that is a sea, in cells. */
const SEA = 400;
/** How far under the ground its building stone and the rock of a hall are taken from (m). */
const UNDER_SOIL = 20;

/** Rock down from the surface, the top first: what it is and how thick (m). */
export type Layers = { rock: RockName; thickness: number }[];

type Vec = readonly [number, number, number];
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export class CoarseGround {
  /** What each cell's ground is made of, loose covers included, and the bedrock beneath, by `ROCKS`. */
  readonly surface: Uint8Array;
  readonly bedrock: Uint8Array;
  readonly landCells: readonly number[];
  readonly cellSize: number;
  readonly m: PhysicalWorld['world']['maps'];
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
    this.readRock();
  }

  /** What the finished ground is made of; without a record of the geology, what the lithology byte says. */
  private readRock(): void {
    const { lithology } = this.m;
    const g = this.world.world.info.geology;
    const { surface, bedrock } = this;
    for (const c of this.landCells) {
      const byte = ROCK_OF_LITHOLOGY[lithology[c] & 0x7f];
      bedrock[c] = g
        ? this.rockAt(c, this.finished(c) - UNDER_SOIL)[0]
        : byte < FIRST_COVER
          ? byte
          : ROCKS.indexOf('gneiss');
      surface[c] = g?.cover[c] || (byte >= FIRST_COVER ? byte : bedrock[c]);
    }
  }

  /**
   * The rock at a height (m) under the middle of a cell, and the height it goes down to: the engine's
   * rock function (`RockFunction.sample`), which the contract does not offer, without its small warp
   * of the borders. An intrusion holds what lies in its plan below its roof; the rest is the domain's
   * column of beds, hung from a plane that dips and folds.
   */
  private rockAt(c: number, h: number): [rock: number, until: number] {
    const g = this.world.world.info.geology!;
    let until = -Infinity;
    for (let s = 0; s < SLOTS; s++) {
      const i = g.cellIntrusion[c * SLOTS + s] - 1;
      if (i < 0) break;
      if (!this.holds(i, c)) continue;
      if (h < g.intrusionRoof[i]) return [g.intrusionRock[i], until];
      until = Math.max(until, g.intrusionRoof[i]);
    }
    const k = g.domain[c];
    const column = g.domainColumn[k];
    const last = g.columnStart[column] + g.columnLength[column] - 1;
    let floor = this.plane(k, c);
    for (let u = g.columnStart[column]; ; u++) {
      floor -= g.unitThickness[u];
      if (u === last) return [g.unitRock[u], until];
      if (h > floor) return [g.unitRock[u], Math.max(until, floor)];
    }
  }

  /** Whether an intrusion's plan holds the middle of a cell: an ellipse, a band or a disc. */
  private holds(i: number, c: number): boolean {
    const g = this.world.world.info.geology!;
    const R = this.world.graph.radius;
    const at = (v: ArrayLike<number>): [number, number, number] => [
      v[i * 3],
      v[i * 3 + 1],
      v[i * 3 + 2],
    ];
    const a = at(g.intrusionA);
    const b = at(g.intrusionB);
    const d = minus(this.dir(c), a);
    const radius = g.intrusionRadius[i] / R;
    switch (g.intrusionKind[i]) {
      case 0: {
        const u = dot(d, b) / radius;
        const v = dot(d, cross(a, b)) / (g.intrusionMinor[i] / R);
        return u * u + v * v <= 1;
      }
      case 1: {
        const e = minus(b, a);
        const long = dot(e, e);
        const t = long > 0 ? clamp01(dot(d, e) / long) : 0;
        const p = minus(d, [t * e[0], t * e[1], t * e[2]]);
        return dot(p, p) <= radius * radius;
      }
      default:
        return dot(d, d) <= radius * radius;
    }
  }

  /** The height (m) of the top of a domain's beds under a cell. */
  private plane(k: number, c: number): number {
    const g = this.world.world.info.geology!;
    const R = this.world.graph.radius;
    const at = (v: ArrayLike<number>): [number, number, number] => [
      v[k * 3],
      v[k * 3 + 1],
      v[k * 3 + 2],
    ];
    const d = minus(this.dir(c), at(g.domainAnchor));
    const flat = g.domainDatum[k] + g.structure[c] - R * dot(d, at(g.domainDip));
    if (!(g.domainFoldAmp[k] > 0)) return flat;
    const along = (R * dot(d, at(g.domainFoldAxis))) / g.domainFoldWave[k];
    return flat + g.domainFoldAmp[k] * sine(2 * Math.PI * along + g.domainFoldPhase[k]);
  }

  /** The rock below a cell down to a depth (m), from the finished ground's height. */
  layers(c: number, depth: number): Layers {
    if (!this.world.world.info.geology) return [{ rock: ROCKS[this.bedrock[c]], thickness: depth }];
    const out: Layers = [];
    const top = this.finished(c);
    for (let h = top; h > top - depth;) {
      // A point on a border belongs to what lies under it.
      const [rock, until] = this.rockAt(c, h - 0.01);
      const to = Math.max(until, top - depth);
      out.push({ rock: ROCKS[rock], thickness: h - to });
      h = to;
    }
    return out;
  }

  /** Loose cover over the rock of a cell (m). */
  cover(c: number): number {
    const g = this.world.world.info.geology;
    return g?.cover[c] ? Math.max(0, g.coverDepth[c]) : 0;
  }

  /** How many times the coarse relief round a cell the finished one is, about. */
  gain(c: number): number {
    return GAIN[this.m.province[c]] ?? GAIN[0];
  }

  /** The height of the finished ground at a cell (m), estimated. */
  finished(c: number): number {
    return this.m.height[c] * this.gain(c) * (this.isCoast(c) ? SHORE : 1);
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

  /** The direction halfway between two cells. */
  midway(a: number, b: number): [number, number, number] {
    const [p, q] = [this.dir(a), this.dir(b)];
    const sum: Vec = [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
    const long = Math.sqrt(dot(sum, sum));
    return [sum[0] / long, sum[1] / long, sum[2] / long];
  }

  /**
   * On which bank of a river's cell a neighbor lies, 0 or 1, for one that comes from `up` (−1 where it
   * rises) and goes to `down`; −1 on its course.
   */
  bank(at: number, c: number, up: number, down: number): number {
    if (at === up || at === down) return -1;
    const here = this.dir(c);
    const to = (x: number): Vec => minus(this.dir(x), here);
    const d = to(down);
    const u: Vec = up >= 0 ? to(up) : [-d[0], -d[1], -d[2]];
    const a = to(at);
    /** Whether `y` lies left of `x`, seen from above. */
    const left = (x: Vec, y: Vec): boolean => dot(cross(x, y), here) > 0;
    // Bank 0 is what one meets who turns left from the way down until he looks up the river.
    const inside = left(d, u) ? left(d, a) && left(a, u) : !(left(u, a) && left(a, d));
    return inside ? 0 : 1;
  }

  isCoast(c: number): boolean {
    return this.neighbors(c).some((nb) => !this.isLand(nb));
  }

  private bodies: { of: Int32Array; size: number[] } | undefined;
  /** The body of water each sea cell belongs to, and how large each is, in cells. */
  get seas(): { of: Int32Array; size: number[] } {
    if (this.bodies) return this.bodies;
    const n = this.grid.cellCount;
    const of = new Int32Array(n).fill(-1);
    const size: number[] = [];
    for (let c = 0; c < n; c++) {
      if (this.isLand(c) || of[c] >= 0) continue;
      const queue = [c];
      of[c] = size.length;
      for (let i = 0; i < queue.length; i++)
        for (const nb of this.neighbors(queue[i]))
          if (!this.isLand(nb) && of[nb] < 0) {
            of[nb] = size.length;
            queue.push(nb);
          }
      size.push(queue.length);
    }
    return (this.bodies = { of, size });
  }

  /** The cells of a real sea beside a cell; a pond of a few cells is none. */
  seaBeside(c: number): number[] {
    const { of, size } = this.seas;
    return this.neighbors(c).filter((nb) => !this.isLand(nb) && size[of[nb]] >= SEA);
  }

  /** How far the finished ground rises within so many cells of one (m), estimated: what stands over it. */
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
    return (top - this.m.height[c]) * this.gain(c);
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
