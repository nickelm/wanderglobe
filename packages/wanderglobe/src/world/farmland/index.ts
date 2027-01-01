/**
 * Farmland (WP-2.64a): the field systems and boundary styles of the settlements (systems.ts) and
 * the open field's furlongs with their ridge-and-furrow (furlongs.ts), over one world.
 * `FarmlandWorld` gathers what a furlong is decided from — the settlements' systems, the lines
 * that split the fields (footpaths, roads, rivers; D-761 (b)), the habitability and the biome —
 * behind the plain `FarmlandContext` the record reads, with the drawn ground's height handed in by
 * the caller (the renderer's resident data, or a test's function).
 */
import { Vec3d } from '../../core/vec3d';
import type { WorldSeed } from '../../core/rng';
import type { WorldGraph } from '../graph/graph';
import type { RiverSegments } from '../riverIndex';
import { coarseCellOf, settlementFields } from './systems';
import type { FieldMaps, SettlementFields } from './systems';
import type { LineSource } from './furlongs';
import type { BoundaryContext } from './boundaries';

export * from './systems';
export * from './furlongs';

/** A spatial hash of points on the sphere in cubes of `size` m, queried 3 × 3 × 3 round a point. */
class SphereBuckets {
  private readonly map = new Map<string, number[]>();
  constructor(
    private readonly size: number,
    private readonly radius: number,
  ) {}
  private key(x: number, y: number, z: number): string {
    const k = this.radius / this.size;
    return `${Math.floor(x * k)},${Math.floor(y * k)},${Math.floor(z * k)}`;
  }
  add(x: number, y: number, z: number, id: number): void {
    const key = this.key(x, y, z);
    let l = this.map.get(key);
    if (!l) this.map.set(key, (l = []));
    if (l[l.length - 1] !== id) l.push(id);
  }
  /** Ids in the cubes round unit direction d (each once). */
  near(d: Readonly<Vec3d>): number[] {
    const k = this.radius / this.size;
    const ix = Math.floor(d.x * k);
    const iy = Math.floor(d.y * k);
    const iz = Math.floor(d.z * k);
    const seen = new Set<number>();
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++)
        for (let c = -1; c <= 1; c++) {
          const l = this.map.get(`${ix + a},${iy + b},${iz + c}`);
          if (l) for (const id of l) seen.add(id);
        }
    return [...seen];
  }
}

/** The lines the fields split along: polylines chained from segment tables. */
function chainSegments(
  s: RiverSegments,
  kind: LineSource['kind'],
  out: LineSource[],
  stride: number,
): void {
  let pts: number[] = [];
  let half = 0;
  const flush = () => {
    if (pts.length >= 6) out.push({ points: Float64Array.from(pts), halfWidth: half, kind });
    pts = [];
    half = 0;
  };
  const d = s.data;
  for (let k = 0; k < s.count; k++) {
    const o = k * stride;
    const ax = d[o]!;
    const ay = d[o + 1]!;
    const az = d[o + 2]!;
    const n = pts.length;
    if (n === 0 || pts[n - 3] !== ax || pts[n - 2] !== ay || pts[n - 1] !== az) {
      flush();
      pts.push(ax, ay, az);
    }
    pts.push(d[o + 3]!, d[o + 4]!, d[o + 5]!);
    half = Math.max(half, 0.5 * Math.max(d[o + 6]!, d[o + 7]!));
  }
  flush();
}

/** What a world's farmland is built from. */
export interface FarmlandInputs {
  graph: WorldGraph;
  /** The coarse maps at the graph's resolution. */
  maps: FieldMaps;
  radius: number;
  seed: WorldSeed;
  /** The canopy's seed (`canopySeed(seed)`): the fields' lattice. */
  fieldSeed: number;
  /** The drawn footpaths, roads and rivers (the renderer's segment tables). */
  paths?: RiverSegments | null;
  roads?: RiverSegments | null;
  rivers?: RiverSegments | null;
  /** Habitability 0..1 at a direction. */
  habitability: (d: Readonly<Vec3d>) => number;
}

/** One world's farmland: the settlements' field systems and the furlongs' context. */
export class FarmlandWorld implements BoundaryContext {
  readonly radius: number;
  readonly fieldSeed: number;
  readonly fields: SettlementFields;
  readonly settlements: { points: Float64Array; population: Float32Array; system: Uint8Array };
  readonly outlines?: Float64Array;
  /** The drawn ground's height (m) at a direction, or null; the caller sets it. */
  ground: (d: Readonly<Vec3d>) => number | null = () => null;
  private readonly maps: FieldMaps;
  private readonly hab: (d: Readonly<Vec3d>) => number;
  private readonly towns: SphereBuckets;
  private readonly lineBuckets: SphereBuckets;
  private readonly lines: LineSource[] = [];

  constructor(i: FarmlandInputs) {
    this.radius = i.radius;
    this.fieldSeed = i.fieldSeed;
    this.maps = i.maps;
    this.hab = i.habitability;
    const s = i.graph.settlements;
    this.fields = settlementFields(i.graph, i.maps, i.radius, i.seed);
    this.settlements = { points: s.points, population: s.population, system: this.fields.system };
    if (i.graph.urban) this.outlines = i.graph.urban.points;
    this.towns = new SphereBuckets(16_000, i.radius);
    for (let k = 0; k < s.cells.length; k++)
      this.towns.add(s.points[k * 3]!, s.points[k * 3 + 1]!, s.points[k * 3 + 2]!, k);
    // The roads' and paths' tables keep the first 8 values of a river's 12 (riverIndex.ts).
    if (i.paths) chainSegments(i.paths, 'path', this.lines, i.paths.fields ?? 8);
    if (i.roads) chainSegments(i.roads, 'road', this.lines, i.roads.fields ?? 8);
    if (i.rivers) chainSegments(i.rivers, 'river', this.lines, i.rivers.fields ?? 12);
    this.lineBuckets = new SphereBuckets(1000, i.radius);
    this.indexLines(0);
  }

  /** Adds the lines of `paths` from its segment `first` on (WP-2.124a); records made before stand. */
  addPaths(paths: RiverSegments, first: number): void {
    const from = this.lines.length;
    const stride = paths.fields ?? 8;
    const data = paths.data.subarray(first * stride);
    chainSegments({ count: paths.count - first, data }, 'path', this.lines, stride);
    this.indexLines(from);
  }

  /** Lists the lines from `from` on in the buckets along them. */
  private indexLines(from: number): void {
    const a = new Vec3d();
    const b = new Vec3d();
    const p = new Vec3d();
    for (let id = from; id < this.lines.length; id++) {
      const l = this.lines[id]!;
      const n = l.points.length / 3;
      for (let k = 0; k < n; k++) {
        a.set(l.points[k * 3]!, l.points[k * 3 + 1]!, l.points[k * 3 + 2]!);
        this.lineBuckets.add(a.x, a.y, a.z, id);
        if (k + 1 >= n) break;
        b.set(l.points[k * 3 + 3]!, l.points[k * 3 + 4]!, l.points[k * 3 + 5]!);
        const steps = Math.ceil((a.distanceTo(b) * this.radius) / 500);
        for (let s2 = 1; s2 < steps; s2++) {
          p.copy(a)
            .scale(1 - s2 / steps)
            .addScaled(b, s2 / steps)
            .normalize();
          this.lineBuckets.add(p.x, p.y, p.z, id);
        }
      }
    }
  }

  /** Each settlement's boundary style (the boundaries' context, WP-2.64c). */
  get boundary(): Uint8Array {
    return this.fields.boundary;
  }

  habitability(d: Readonly<Vec3d>): number {
    return this.hab(d);
  }

  biome(d: Readonly<Vec3d>): number {
    return this.maps.biome[coarseCellOf(d, this.maps.resolution)] ?? 0;
  }

  settlementsNear(d: Readonly<Vec3d>, _reach: number): readonly number[] {
    return this.towns.near(d);
  }

  linesNear(d: Readonly<Vec3d>, _reach: number): readonly LineSource[] {
    return this.lineBuckets.near(d).map((id) => this.lines[id]!);
  }
}
export * from './terraces';
export * from './boundaries';
