/**
 * Where a settlement stands once the ground is known (P-068, WP-2.202). The coarse pass places
 * settlements at the middles of cells some 6 km wide, before the land is eroded and its coast drawn,
 * so some lie in the sea or a lake as the terrain draws them, and most ports a kilometer or more from
 * their water. This stage reads the drawn ground round every settlement near water and tells of each:
 *
 * - it **stays**, as nearly all do: at least half its ground is dry, and a port reaches its water;
 * - it stands on **piles**: a village or hamlet over calm water, shallow and with a small tide, near a
 *   shore: the one its road comes by, where a walkway reaches that. One whose shore is too far for a
 *   walkway comes nearer over the same shallows;
 * - it **moves** to the nearest dry land that suits it, or, a port, to the nearest shore that takes a
 *   harbor; a port on a river that boats use stays on it.
 *
 * Only the ground's facts decide, so there is no random draw. The larger choose first, and none comes
 * near another. The land is the settlement's own, never another landmass's. `moveOnGraph.ts` puts the
 * new places on the world graph.
 *
 * The ground is the tile kernel's own at level 6 (48 m between samples), before any river is laid,
 * from its exact kernel (`TileSynthesizer.freeboardParts`): the same places on every machine. A
 * settlement asks only for the squares of ground it lies on, each 1/256 of a tile.
 */
import * as exact from '../../core/exact';
import { directionToCubeFace } from '../../core/coords';
import type { CubeFace, CubeFaceUv } from '../../core/coords';
import { tileKey } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { globalMapSampler } from '../edits/samplers';
import { TILE_PART } from '../gpu/tilePart';
import { SETTLEMENT_PORT, TOWN_MIN_POPULATION } from '../graph/graph';
import type { SettlementList } from '../graph/graph';
import { PointIndex } from '../graph/pointIndex';
import { builtUpRadius } from '../graph/urban';
import type { Rivers } from '../rivers';
import { SettlementFrame } from './frame';
import { longestFor } from './grown/harbor/site';
import { pileScale } from './grown/piles/sites';
import { distances } from './grown/site';

export const ASHORE = {
  /** The level of the tiles read, and the step the ground round a settlement is read at (m). */
  level: 6,
  step: 48,
  /** How far round a settlement a place is looked for (m): the nearest first, then farther. */
  windows: [3000, 6000, 10_000],
  /** A settlement asks for the ground only with the global grid's water this near (cells). */
  near: 1.5,
  /**
   * More of the built-up ground than this under high water: it stands in the water. One with as
   * much dry ground as wet keeps to the dry, as its planner has it.
   */
  wet: 0.62,
  piles: {
    /** The deepest water at rest, the median under the built-up ground, and the widest tide (m). */
    deep: 5,
    range: 2,
    /** Calm: at most `open` of so many bearings reach `fetch` m over open water. */
    bearings: 24,
    open: 6,
    fetch: 10_000,
    /** Fewer people than a town's (P-068: a pile city costs too much). */
    people: TOWN_MIN_POPULATION,
    /** The shore a walkway starts from: how far at most (m), and the least land there (m²). */
    walk: 540,
    land: 60_000,
    /** How much farther one that has to move goes for a shore its ways on land come by (m). */
    detour: 600,
    /** Water round the middle: at least this share of it, within so many meters. */
    room: 0.85,
    round: 190,
    /** Water at rest this deep (m) is water to stand in, for `room`. */
    float: 0.4,
  },
  land: {
    /** The dry share of the built-up ground, for a town and for a smaller place. */
    dry: [0.7, 0.85] as const,
    /** The steepest ground at the middle, and on average over the built-up ground (rise over run). */
    slope: 0.2,
    mean: 0.16,
    /** The least height over high water at the middle (m), and how far it keeps from the water (m). */
    over: 1.5,
    inland: 60,
    /** The least land in one piece (m²), and in built-up areas. */
    piece: 1.5e6,
    areas: 5,
    /** A river's middle stays so far (m) beyond its half width. */
    river: 90,
    /** What a slope of 1 costs, in meters of way. */
    steep: 6000,
  },
  port: {
    /** The water lies this far from the middle, in built-up radii: no nearer, no farther. */
    from: 0.3,
    to: 0.75,
    /** One that has its water this near stays (`HARBOR.reach`), told less strictly: a jetty may be
     * this much longer, and its shore as much higher (m), as the lattice misses the shore between. */
    keeps: 1.35,
    slack: { length: 48, height: 5 },
    /** A port that moved is looked at again so often, on the ground as it is with the port there. */
    again: 2,
    /** How far round it looks for a shore with depth for boats (m), before it takes any shore. */
    search: 6000,
    /** How far past its reach it looks for that water to be broad (m). */
    sight: 800,
    /** The sea or lake it needs in the window (m²). */
    water: 600_000,
    /** The highest shore a quay is built on (m over high water). */
    shore: 5,
    dry: 0.5,
    /** The water at rest a jetty's head needs (m): a little over the least a harbor builds in. */
    deep: 0.4,
    /** A river this wide (m) carries boats: a port with one in its built-up ground stays there. */
    river: 30,
  },
  /** Ground two settlements leave between their built-up areas (m). */
  apart: 350,
} as const;

/**
 * What the terrain draws on one square of ground, a part of a level-6 tile: at the
 * `TILE_PART.samples`² of the tile's samples there, edges included (m).
 */
export interface AshorePart {
  /** The tile of `PART_LEVEL` that is the same ground. */
  key: TileKey;
  /**
   * The ground over the mean sea, or over a lake's or a marsh pool's water where that is less:
   * 0 and less is under water at rest (`TileSynthesizer.freeboardParts` with no tide).
   */
  over: Float32Array;
}

export interface AshoreWorld {
  radius: number;
  /** The eroded global grid, `n` cells a face: height (m) and the lakes' depth (m). */
  n: number;
  height: Float32Array;
  lakeDepth: Float32Array;
  rivers: Pick<Rivers, 'count' | 'offsets' | 'points' | 'width'>;
  /**
   * Where a great river will build land into the sea (unit direction x, y, z, and how far, m): the
   * water is planned after the settlements, so the ground read here has none of it.
   */
  deltas?: Float64Array;
  /** The tidal range (m), as `Coast.tidalRange`. */
  tidalRange(d: Readonly<Vec3d>): number;
  /** The landmass at a direction as the coarse pass has it; −1 at sea. */
  landmass(d: Readonly<Vec3d>): number;
  /**
   * The drawn ground, on which every settlement holds its shore (`SHORE_HOLD`) but those `afloat`:
   * a village on piles holds none, since it would lift the water under it to dry land.
   */
  parts(keys: readonly TileKey[], afloat?: ReadonlySet<number>): Promise<AshorePart[]>;
}

/** The last points before a settlement of the ways on land that end there (unit directions). */
export type WaysTo = (settlement: number) => readonly (readonly [number, number, number])[];

export type AshoreKind = 'piles' | 'land' | 'port';

/** What a settlement does that does not simply stay. */
export interface AshoreMove {
  /** Its index in the graph's settlements. */
  settlement: number;
  kind: AshoreKind;
  /** Where it stands from now on (unit direction); its old place where a pile village stays. */
  to: [number, number, number];
  /** How far that is from its old place (m). */
  distance: number;
  /** Of a pile village: the shore its walkway starts from, a little inland, where its ways end. */
  foot?: [number, number, number];
  /** The old place: the median depth of its water at rest (m; under 0 it is dry), and the wet share. */
  depth: number;
  wet: number;
  lake: boolean;
}

export interface AshoreReport {
  moves: AshoreMove[];
  /** Those in the water that found no place, and ports that found no shore: they stay. */
  stuck: number[];
  /** How many settlements were looked at, and squares of ground read (`AshorePart`). */
  asked: number;
  parts: number;
}

/** The ground round a settlement on a square lattice in its plane. */
interface Around {
  n: number;
  x0: number;
  /** Over high water, a lake's or a pool's (m). */
  over: Float32Array;
  /** High water over the water at rest (m). */
  high: number;
}

/** The ground one sample of the lattice stands for (m²). */
const CELL = ASHORE.step * ASHORE.step;

const DIRS = [1, 0, -1, 0, 0, 1, 0, -1] as const;

/** The level whose tiles are the parts of the level-6 ones. */
const PART_LEVEL = ASHORE.level + TILE_PART.deeper;
/** Parts kept at once (1 KB each). */
const HELD = 16_000;
/** How far apart a place's points lie that name its parts (m): well under a part's 550 or more. */
const PART_STEP = 300;
/** How far inland of the water's edge a pile village's road ends (m): room for the walkway's ramp. */
const FOOT = 12;
/** Settlements whose ground is asked for together. */
const ASK = 128;
/** The same where each asks for a wide window (`Ground.ahead`), some 300 parts. */
const ASK_WIDE = 32;

/** Reads the ground, and holds what was read last. */
class Ground {
  private readonly held = new Map<number, AshorePart>();
  private readonly uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  read = 0;
  constructor(
    private readonly world: AshoreWorld,
    private readonly afloat?: ReadonlySet<number>,
  ) {}

  /** The parts round a place, by their number. */
  private name(frame: SettlementFrame, reach: number, out: Set<number>): void {
    const m = Math.ceil(reach / PART_STEP);
    const d = new Vec3d();
    const t: [number, number, number] = [0, 0, 0];
    for (let j = -m; j <= m; j++)
      for (let i = -m; i <= m; i++) {
        frame.toSphere((i / m) * reach, (j / m) * reach, t);
        const { face, u, v } = directionToCubeFace(d.set(t[0], t[1], t[2]), this.uv);
        out.add(partId(face, u, v));
      }
  }

  /** The part under the lattice's first point (`readAround`): the net of `name` may miss its corner. */
  private first(frame: SettlementFrame, half: number): number {
    const at = -Math.ceil(half / ASHORE.step) * ASHORE.step;
    const [x, y, z] = frame.toSphere(at, at);
    const { face, u, v } = directionToCubeFace(new Vec3d(x, y, z), this.uv);
    return partId(face, u, v);
  }

  /** Reads the ground of several places at once, and the parts `also` named. */
  async want(
    places: readonly (readonly [SettlementFrame, number])[],
    also: readonly number[] = [],
  ): Promise<void> {
    const ids = new Set<number>(also);
    for (const [frame, reach] of places) this.name(frame, reach, ids);
    const lacks = [...ids].filter((id) => !this.held.has(id));
    if (lacks.length === 0) return;
    this.read += lacks.length;
    const parts = await this.world.parts(lacks.map(partKey), this.afloat);
    parts.forEach((t, k) => this.held.set(lacks[k]!, t));
    for (const id of this.held.keys()) {
      if (this.held.size <= Math.max(HELD, ids.size)) break;
      if (!ids.has(id)) this.held.delete(id);
    }
  }

  /**
   * Hands over the places in turn, the ground of many read at once ahead of them. What is read hangs
   * on nothing found meanwhile, so it only saves the wait for each.
   */
  async *ahead<T extends Seeker>(places: readonly T[], reach: (a: T) => number): AsyncGenerator<T> {
    for (let q = 0; q < places.length; q += ASK_WIDE) {
      const some = places.slice(q, q + ASK_WIDE);
      await this.want(some.map((a) => [a.frame, reach(a) + ASHORE.step]));
      yield* some;
    }
  }

  /**
   * The part of a number, for the lattice `half` m round a place; the last one's edge will do for a
   * sliver that was not read, so the first point's part always is.
   */
  async around(frame: SettlementFrame, half: number): Promise<(id: number) => AshorePart> {
    await this.want([[frame, half + ASHORE.step]], [this.first(frame, half)]);
    let last: AshorePart | null = null;
    let lastId = -1;
    return (id) => {
      if (id === lastId) return last!;
      const t = this.held.get(id);
      if (!t && !last) throw new Error('Ground that was not read');
      if (t) last = t;
      lastId = id;
      return last!;
    };
  }
}

/** Parts a cube face's edge. */
const PER = 1 << PART_LEVEL;

function partId(face: number, u: number, v: number): number {
  const x = Math.min(PER - 1, Math.floor(u * PER));
  const y = Math.min(PER - 1, Math.floor(v * PER));
  return (face * PER + y) * PER + x;
}

function partKey(id: number): TileKey {
  const row = Math.floor(id / PER);
  return tileKey(Math.floor(row / PER) as CubeFace, PART_LEVEL, id % PER, row % PER);
}

function readAround(
  frame: SettlementFrame,
  half: number,
  high: number,
  partAt: (id: number) => AshorePart,
): Around {
  const m = Math.ceil(half / ASHORE.step);
  const n = 2 * m + 1;
  const x0 = -m * ASHORE.step;
  const over = new Float32Array(n * n);
  const d = new Vec3d();
  const out: [number, number, number] = [0, 0, 0];
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const { texels, samples } = TILE_PART;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      frame.toSphere(x0 + i * ASHORE.step, x0 + j * ASHORE.step, out);
      directionToCubeFace(d.set(out[0], out[1], out[2]), uv);
      const { key, over: v } = partAt(partId(uv.face, uv.u, uv.v));
      const fx = (uv.u * PER - key.x) * texels;
      const fy = (uv.v * PER - key.y) * texels;
      const a = Math.min(texels - 1, Math.max(0, Math.floor(fx)));
      const b = Math.min(texels - 1, Math.max(0, Math.floor(fy)));
      const [p, q] = [Math.min(1, Math.max(0, fx - a)), Math.min(1, Math.max(0, fy - b))];
      const k = b * samples + a;
      const h =
        (v[k]! * (1 - p) + v[k + 1]! * p) * (1 - q) +
        (v[k + samples]! * (1 - p) + v[k + samples + 1]! * p) * q;
      over[j * n + i] = h - high;
    }
  return { n, x0, over, high };
}

/** Sums over a square about each point, from one table. */
class Boxes {
  private readonly sum: Float64Array;
  constructor(
    v: ArrayLike<number>,
    private readonly n: number,
  ) {
    const s = (this.sum = new Float64Array((n + 1) * (n + 1)));
    for (let j = 0; j < n; j++)
      for (let i = 0, row = 0; i < n; i++) {
        row += v[j * n + i]!;
        s[(j + 1) * (n + 1) + i + 1] = s[j * (n + 1) + i + 1]! + row;
      }
  }
  /** The mean within `r` steps of (i, j), over what the lattice holds. */
  mean(i: number, j: number, r: number): number {
    const { n, sum } = this;
    const [i0, j0] = [Math.max(0, i - r), Math.max(0, j - r)];
    const [i1, j1] = [Math.min(n, i + r + 1), Math.min(n, j + r + 1)];
    const w = n + 1;
    const s = sum[j1 * w + i1]! - sum[j0 * w + i1]! - sum[j1 * w + i0]! + sum[j0 * w + i0]!;
    return s / ((i1 - i0) * (j1 - j0));
  }
}

/** The pieces a mask falls into: each point's piece (−1 outside), their sizes (points), the edge's. */
function pieces(set: ArrayLike<number>, n: number): { of: Int32Array; size: number[] } {
  const of = new Int32Array(n * n).fill(-1);
  const size: number[] = [];
  const queue = new Int32Array(n * n);
  for (let s = 0; s < of.length; s++) {
    if (of[s]! >= 0 || !set[s]) continue;
    let tail = 0;
    queue[tail++] = s;
    of[s] = size.length;
    for (let q = 0; q < tail; q++) {
      const k = queue[q]!;
      const i = k % n;
      const j = (k - i) / n;
      for (let e = 0; e < 8; e += 2) {
        const [a, b] = [i + DIRS[e]!, j + DIRS[e + 1]!];
        const m = b * n + a;
        if (a < 0 || b < 0 || a >= n || b >= n || of[m]! >= 0 || !set[m]) continue;
        of[m] = size.length;
        queue[tail++] = m;
      }
    }
    size.push(tail);
  }
  return { of, size };
}

/** A place a settlement could have: its plane's coordinates and what it costs (m). */
interface Place {
  x: number;
  y: number;
  cost: number;
  foot?: [number, number];
}

/**
 * The shore a port looks for: one that a harbor is sure of, one where the lattice may only have
 * missed it, or any.
 */
type PortShore = 'harbor' | 'likely' | 'shore';

/** Everything about one settlement that the search asks for. */
interface Seeker {
  frame: SettlementFrame;
  radius: number;
  people: number;
  high: number;
  own: number;
}

/** A coarser grid than the worlds' own (cells of 1,534 m) looks no farther for water than this (m). */
const WIDEST_CELL = 1600;

export class Ashore {
  private readonly cell: number;
  private readonly wetCell: (d: Readonly<Vec3d>) => boolean;
  private readonly sea: (d: Readonly<Vec3d>) => number;
  private readonly lake: (d: Readonly<Vec3d>) => number;
  private readonly rivers: PointIndex;
  private readonly riverHalf: number[] = [];

  constructor(private readonly w: AshoreWorld) {
    const { n, radius } = w;
    this.cell = ((Math.PI / 2) * radius) / n;
    this.sea = globalMapSampler(w.height, n);
    this.lake = globalMapSampler(w.lakeDepth, n);
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    this.wetCell = (d) => {
      directionToCubeFace(d, uv);
      const i = Math.min(n - 1, Math.floor(uv.u * n));
      const j = Math.min(n - 1, Math.floor(uv.v * n));
      const c = (uv.face * n + j) * n + i;
      return w.height[c]! <= 0 || w.lakeDepth[c]! > 0;
    };
    // The rivers of the global grid, a point every 100 m or so.
    this.rivers = new PointIndex(Math.max(1e-3, 3000 / radius));
    const { rivers } = w;
    for (let k = 0; k < rivers.count; k++)
      for (let p = rivers.offsets[k]!; p + 1 < rivers.offsets[k + 1]!; p++) {
        const a = rivers.points.subarray(3 * p, 3 * p + 6);
        const l = exact.hypot(a[3]! - a[0]!, a[4]! - a[1]!, a[5]! - a[2]!) * radius;
        const m = Math.max(1, Math.ceil(l / 100));
        for (let q = 0; q < m; q++) {
          const t = q / m;
          this.rivers.add(
            a[0]! + (a[3]! - a[0]!) * t,
            a[1]! + (a[4]! - a[1]!) * t,
            a[2]! + (a[5]! - a[2]!) * t,
          );
          this.riverHalf.push((rivers.width[p]! * (1 - t) + rivers.width[p + 1]! * t) / 2);
        }
      }
  }

  /** Whether the global grid has water near enough a settlement for the drawn ground to matter. */
  private nearWater(frame: SettlementFrame, r: number): boolean {
    const reach = r + ASHORE.near * Math.min(this.cell, WIDEST_CELL);
    const m = Math.ceil(reach / (0.6 * this.cell));
    const d = new Vec3d();
    for (let j = -m; j <= m; j++)
      for (let i = -m; i <= m; i++) {
        d.set(...frame.toSphere((i / m) * reach, (j / m) * reach));
        if (this.wetCell(d)) return true;
      }
    return false;
  }

  /** Whether the water round a place is a lake's rather than the sea's. */
  private byLake(frame: SettlementFrame, reach: number): boolean {
    const m = Math.ceil(reach / (0.5 * this.cell));
    const d = new Vec3d();
    let more = 0;
    for (let j = -m; j <= m; j++)
      for (let i = -m; i <= m; i++) {
        d.set(...frame.toSphere((i / m) * reach, (j / m) * reach));
        if (this.lake(d) > 0) more++;
        else if (this.sea(d) <= 0) more--;
      }
    return more > 0;
  }

  /** The way to the nearest river's edge from a direction (m), those narrower than `least` m left out. */
  private toRiver(d: Readonly<Vec3d>, within: number, least = 0): number {
    let best = Infinity;
    this.rivers.near(d.x, d.y, d.z, within / this.w.radius, (id, c2) => {
      const half = this.riverHalf[id]!;
      if (2 * half < least) return;
      best = Math.min(best, Math.sqrt(c2) * this.w.radius - half);
    });
    return best;
  }

  /** The deltas that reach within `reach` m of a settlement, in its plane. */
  private deltasNear(frame: SettlementFrame, reach: number): { x: number; y: number; r: number }[] {
    const out: { x: number; y: number; r: number }[] = [];
    const { deltas = new Float64Array(0), radius } = this.w;
    const [cx, cy, cz] = frame.toSphere(0, 0);
    for (let k = 0; k < deltas.length; k += 4) {
      const [dx, dy, dz, r] = [deltas[k]!, deltas[k + 1]!, deltas[k + 2]!, deltas[k + 3]!];
      const chord = exact.hypot(dx - cx, dy - cy, dz - cz) * radius;
      if (chord > reach + r) continue;
      const [x, y] = frame.toPlane(dx, dy, dz);
      out.push({ x, y, r });
    }
    return out;
  }

  /** How many bearings lie open to a long fetch. */
  private openBearings(frame: SettlementFrame): number {
    const { bearings, fetch } = ASHORE.piles;
    const d = new Vec3d();
    let open = 0;
    for (let b = 0; b < bearings; b++) {
      const a = (2 * Math.PI * b) / bearings;
      let clear = true;
      for (let s = 500; s <= fetch && clear; s += 500) {
        d.set(...frame.toSphere(s * exact.cos(a), s * exact.sin(a)));
        clear = this.sea(d) <= 0 || this.lake(d) > 0.5;
      }
      if (clear) open++;
    }
    return open;
  }

  /**
   * The settlements that move or stand on piles, by the graph's order; of `only` those, if given.
   * With `ways`, a village on piles has its walkway from the land they come by.
   */
  async find(
    s: SettlementList,
    only?: ReadonlySet<number>,
    ways: WaysTo = () => [],
  ): Promise<AshoreReport> {
    const { radius } = this.w;
    const ground = new Ground(this.w);
    const count = s.population.length;
    const centers = Array.from({ length: count }, (_, i): [number, number, number] => [
      s.points[3 * i]!,
      s.points[3 * i + 1]!,
      s.points[3 * i + 2]!,
    ]);
    const radii = Array.from(s.population, (p) => builtUpRadius(p));
    const widest = radii.reduce((a, b) => Math.max(a, b), 0);

    // ---- Which of them have to do something ----
    interface Asked extends Seeker {
      i: number;
      kind: AshoreKind;
      depth: number;
      wet: number;
      lake: boolean;
      place?: Place | null;
      /** A port on dry ground: it stays where no shore in reach can take a harbor. */
      ashore?: boolean;
    }
    const asked: Asked[] = [];
    /** Those over calm shallows, which may stand on piles. */
    const calm: Asked[] = [];
    /** Ports on dry ground, whose water has to be looked for. */
    const inland: Asked[] = [];
    let looked = 0;
    const near: number[] = [];
    for (let i = 0; i < count; i++) {
      if (only && !only.has(i)) continue;
      const frame = new SettlementFrame(centers[i]!, radius);
      const port = (s.flags[i]! & SETTLEMENT_PORT) !== 0;
      if (port || this.nearWater(frame, radii[i]!)) near.push(i);
    }
    for (const [q, i] of near.entries()) {
      looked++;
      const center = centers[i]!;
      const frame = new SettlementFrame(center, radius);
      const at = new Vec3d(...center);
      const lake = this.byLake(frame, radii[i]! + this.cell);
      const range = lake ? 0 : this.w.tidalRange(at);
      const r = radii[i]!;
      // Many settlements' ground at once.
      if (q % ASK === 0)
        await ground.want(
          near
            .slice(q, q + ASK)
            .map((k) => [new SettlementFrame(centers[k]!, radius), radii[k]! + ASHORE.step]),
        );
      const around = readAround(frame, r, range / 2, await ground.around(frame, r));
      const depths: number[] = [];
      let wet = 0;
      for (let k = 0; k < around.over.length; k++) {
        const x = around.x0 + (k % around.n) * ASHORE.step;
        const y = around.x0 + Math.floor(k / around.n) * ASHORE.step;
        if (x * x + y * y > r * r) continue;
        depths.push(-around.over[k]! - around.high);
        if (around.over[k]! <= 0) wet++;
      }
      depths.sort((a, b) => a - b);
      const depth = depths[depths.length >> 1]!;
      const share = wet / depths.length;
      const port = (s.flags[i]! & SETTLEMENT_PORT) !== 0;
      const one = {
        i,
        frame,
        radius: r,
        people: s.population[i]!,
        high: range / 2,
        own: this.w.landmass(at),
        depth,
        wet: share,
        lake,
      };
      if (share > ASHORE.wet) {
        const P = ASHORE.piles;
        const a: Asked = { ...one, kind: port ? 'port' : 'land' };
        asked.push(a);
        if (
          one.people < P.people &&
          depth < P.deep &&
          range <= P.range &&
          this.openBearings(frame) <= P.open
        )
          calm.push(a);
      } else if (port && this.toRiver(at, r, ASHORE.port.river) > r) {
        inland.push({ ...one, kind: 'port', ashore: true });
      }
    }
    for await (const a of ground.ahead(inland, (a) => this.harborSight(a)))
      if (!(await this.hasWater(a, ground))) asked.push(a);

    // On the ground as it is once none of them holds a shore.
    const bare = new Ground(this.w, new Set(calm.map((a) => a.i)));
    for await (const a of bare.ahead(calm, () => ASHORE.windows[0])) {
      a.place = await this.pilePlace(a, bare, ways(a.i));
      if (a.place) a.kind = 'piles';
    }

    // ---- The larger choose first; whoever has a place keeps it ----
    asked.sort((a, b) => a.i - b.i);
    const leaving = new Set(asked.filter((a) => a.kind !== 'piles').map((a) => a.i));
    const taken = new PointIndex(Math.max(1e-3, (2 * widest + 2 * ASHORE.apart) / radius));
    const size: number[] = [];
    const settle = (p: readonly [number, number, number], r: number): void => {
      taken.add(p[0], p[1], p[2]);
      size.push(r);
    };
    const placed = new Map(asked.flatMap((a) => (a.kind === 'piles' ? [[a.i, a] as const] : [])));
    for (let i = 0; i < count; i++) {
      if (leaving.has(i)) continue;
      const p = placed.get(i);
      settle(p ? p.frame.toSphere(p.place!.x, p.place!.y) : centers[i]!, radii[i]!);
    }
    const free = (p: readonly [number, number, number], r: number): boolean =>
      !taken.near(p[0], p[1], p[2], (r + widest + ASHORE.apart) / radius, (id, c2) => {
        const least = (r + size[id]! + ASHORE.apart) / radius;
        return c2 < least * least;
      });
    const moves: AshoreMove[] = [];
    const stuck: number[] = [];
    // Who stands on piles has its place; the rest look round the nearest window first.
    const looking = asked.filter((a) => a.kind !== 'piles');
    const windows = ground.ahead(looking, () => ASHORE.windows[0]);
    for (const a of asked) {
      if (a.kind !== 'piles') await windows.next();
      let place: Place | null = a.place ?? null;
      if (a.kind === 'land') place = await this.dryPlace(a, null, ground, free);
      if (a.kind === 'port') {
        place = await this.dryPlace(a, 'harbor', ground, free);
        place ??= await this.dryPlace(a, 'likely', ground, free);
        if (!place && !a.ashore) place = await this.dryPlace(a, 'shore', ground, free);
        if (!place && !a.ashore) place = await this.dryPlace(a, null, ground, free);
      }
      if (!place) {
        stuck.push(a.i);
        settle(centers[a.i]!, a.radius);
        continue;
      }
      const here = place.x === 0 && place.y === 0;
      // It has what it asks for where it is.
      if (here && a.kind !== 'piles') {
        settle(centers[a.i]!, a.radius);
        continue;
      }
      const to = here ? centers[a.i]! : a.frame.toSphere(place.x, place.y);
      if (a.kind !== 'piles') settle(to, a.radius);
      moves.push({
        settlement: a.i,
        kind: a.kind,
        to,
        distance: exact.hypot(place.x, place.y),
        ...(place.foot ? { foot: a.frame.toSphere(...place.foot) } : {}),
        depth: a.depth,
        wet: a.wet,
        lake: a.lake,
      });
    }
    return { moves, stuck, asked: looked, parts: ground.read + bare.read };
  }

  /**
   * The middle of a pile village: where the settlement is, or, where that is no place for one, its
   * shore too far for a walkway or land in the midst of it, the nearest place over the same shallows
   * that suits. Null without either. Its shore is that of the land its `ways` come by where that
   * gives a place, so that no road has to cross the water; else any. None moves for its ways alone.
   */
  private async pilePlace(
    a: Seeker,
    ground: Ground,
    ways: ReturnType<WaysTo>,
  ): Promise<Place | null> {
    const P = ASHORE.piles;
    const half = ASHORE.windows[0];
    const g = readAround(a.frame, half, a.high, await ground.around(a.frame, half));
    const { n } = g;
    const dry = g.over.map((o) => (o > 0 ? 1 : 0));
    const land = pieces(dry, n);
    const least = P.land / CELL;
    const any = dry.map((v, k) => (v && land.size[land.of[k]!]! >= least ? 1 : 0));
    const by = landOf(g, land.of, any, a.frame, ways);
    const shores = [
      ...(by
        ? [
            this.pilePlaces(
              a,
              g,
              dry.map((_, k) => (by.has(land.of[k]!) ? 1 : 0)),
            ),
          ]
        : []),
      this.pilePlaces(a, g, any),
    ];
    for (const s of shores) if (s.here) return s.here;
    const near = shores.at(-1)!.near;
    const byLand = shores[0]!.near;
    return byLand && byLand.cost <= (near?.cost ?? Infinity) + P.detour ? byLand : near;
  }

  /** Of a pile village whose walkway starts on `shore`: its old middle, or null, and the nearest. */
  private pilePlaces(
    a: Seeker,
    g: Around,
    shore: ArrayLike<number>,
  ): { here: Place | null; near: Place | null } {
    const P = ASHORE.piles;
    const { n } = g;
    const half = ASHORE.windows[0];
    const to = distances(shore, n, n, ASHORE.step, 2 * half);
    const suits = new Boxes(
      g.over.map((o) => (o <= -P.float && o > -(1.4 * P.deep + g.high) ? 1 : 0)),
      n,
    );
    // A hamlet's walkways are short, and so is its way to the shore where it has the choice.
    const scale = pileScale(a.people);
    const round = P.round * Math.min(1, scale);
    const r = Math.round(round / ASHORE.step);
    const nearest = round * 0.75;
    const withFoot = (p: Place): Place => ({ ...p, foot: footOf(g, shore, p) });
    const mid = (n * n - 1) / 2;
    const m = (n - 1) / 2;
    const built = this.deltasNear(a.frame, half);
    /** Water a river will fill is none to build over. */
    const filled = (x: number, y: number): boolean =>
      built.some((q) => exact.hypot(x - q.x, y - q.y) < q.r + round);
    if (!filled(0, 0) && to[mid]! <= P.walk && to[mid]! >= nearest && suits.mean(m, m, r) >= P.room)
      return { here: withFoot({ x: 0, y: 0, cost: 0 }), near: null };
    const short = Math.max(240, P.walk * Math.min(1, scale));
    let best: Place | null = null;
    for (let k = 0; k < n * n; k++) {
      const i = k % n;
      const j = (k - i) / n;
      if (to[k]! > P.walk || to[k]! < nearest || suits.mean(i, j, r) < P.room) continue;
      const [x, y] = [g.x0 + i * ASHORE.step, g.x0 + j * ASHORE.step];
      const away = exact.hypot(x, y);
      const cost = away + Math.max(0, to[k]! - short);
      if (away > half - 2 * P.walk || (best && cost >= best.cost) || filled(x, y)) continue;
      best = { x, y, cost };
    }
    return { here: null, near: best && withFoot(best) };
  }

  /**
   * The shore points a port could build its quay at: low land at broad water, `deep` enough for boats
   * within a jetty's length, or of any depth.
   */
  private quays(a: Seeker, g: Around, deep: boolean, keeps = false): Uint8Array {
    const { n } = g;
    const wet = g.over.map((o) => (o <= 0 ? 1 : 0));
    const body = pieces(wet, n);
    const least = ASHORE.port.water / CELL;
    // Deep enough for what a harbor is content with: some water at the jetty's head at mid-tide.
    const top = deep ? -(a.high + ASHORE.port.deep) : 0;
    const afloat = wet.map((v, k) =>
      v && body.size[body.of[k]!]! >= least && g.over[k]! <= top ? 1 : 0,
    );
    const to = distances(afloat, n, n, ASHORE.step, 4 * ASHORE.step);
    const longest = deep
      ? Math.max(ASHORE.step, longestFor(a.people) + 10 + (keeps ? ASHORE.port.slack.length : 0))
      : 1.5 * ASHORE.step;
    const built = this.deltasNear(a.frame, exact.hypot(g.x0, g.x0));
    const highest = ASHORE.port.shore + (keeps ? ASHORE.port.slack.height : 0);
    const out = new Uint8Array(n * n);
    for (let k = 0; k < out.length; k++) {
      const i = k % n;
      const j = (k - i) / n;
      if (wet[k] || g.over[k]! > highest || to[k]! > longest) continue;
      if (i < 1 || j < 1 || i > n - 2 || j > n - 2) continue;
      const [x, y] = [g.x0 + i * ASHORE.step, g.x0 + j * ASHORE.step];
      if (built.some((q) => exact.hypot(x - q.x, y - q.y) < q.r)) continue;
      out[k] = 1;
    }
    return out;
  }

  /** How far round (m) a port's water is looked at: wide enough to see that it is broad. */
  private harborSight(a: Seeker): number {
    return ASHORE.port.keeps * a.radius + ASHORE.port.sight;
  }

  /** Whether a port has water for a harbor within reach. */
  private async hasWater(a: Seeker, ground: Ground): Promise<boolean> {
    const half = this.harborSight(a);
    const g = readAround(a.frame, half, a.high, await ground.around(a.frame, half));
    const mid = (g.n * g.n - 1) / 2;
    if (g.over[mid]! <= 0) return false;
    const to = distances(this.quays(a, g, true, true), g.n, g.n, ASHORE.step, 2 * half)[mid]!;
    return to <= ASHORE.port.keeps * a.radius;
  }

  /** The nearest dry land that suits the settlement; a port's lies by its water. */
  private async dryPlace(
    a: Seeker,
    port: PortShore | null,
    ground: Ground,
    free: (p: readonly [number, number, number], r: number) => boolean,
  ): Promise<Place | null> {
    const L = ASHORE.land;
    const town = a.people >= TOWN_MIN_POPULATION;
    for (const half of ASHORE.windows) {
      // A harbor is worth a middling way, not a long one.
      if (port === 'harbor' && half > ASHORE.port.search) break;
      const g = readAround(a.frame, half, a.high, await ground.around(a.frame, half));
      const { n } = g;
      const dry = Float32Array.from(g.over, (o) => (o > 0 ? 1 : 0));
      const land = pieces(dry, n);
      const least = Math.max(L.piece, L.areas * Math.PI * a.radius * a.radius) / CELL;
      const slope = new Float32Array(n * n);
      for (let j = 1; j < n - 1; j++)
        for (let i = 1; i < n - 1; i++) {
          const k = j * n + i;
          slope[k] =
            exact.hypot(g.over[k + 1]! - g.over[k - 1]!, g.over[k + n]! - g.over[k - n]!) /
            (2 * ASHORE.step);
        }
      const dryness = new Boxes(dry, n);
      const slopes = new Boxes(slope, n);
      const inland = distances(
        dry.map((v) => 1 - v),
        n,
        n,
        ASHORE.step,
        500,
      );
      const water = port
        ? distances(
            this.quays(a, g, port !== 'shore', port === 'likely'),
            n,
            n,
            ASHORE.step,
            4 * half,
          )
        : null;
      const r = Math.max(1, Math.round((0.85 * a.radius) / ASHORE.step));
      const share = port ? ASHORE.port.dry : L.dry[town ? 0 : 1];
      // The window's rim is not known well enough: a place's built-up ground lies within it.
      const most = half - a.radius;
      const found: Place[] = [];
      for (let k = 0; k < n * n; k++) {
        if (g.over[k]! < L.over || slope[k]! > L.slope || inland[k]! < L.inland) continue;
        if (land.size[land.of[k]!]! < least) continue;
        const i = k % n;
        const j = (k - i) / n;
        const [x, y] = [g.x0 + i * ASHORE.step, g.x0 + j * ASHORE.step];
        const away = exact.hypot(x, y);
        if (away > most) continue;
        let cost = away;
        if (water) {
          const w = water[k]! / a.radius;
          if (w < ASHORE.port.from || w > ASHORE.port.to) continue;
        }
        const wetness = 1 - dryness.mean(i, j, r);
        const mean = slopes.mean(i, j, r);
        if (1 - wetness < share || mean > L.mean) continue;
        cost += L.steep * mean + 4 * a.radius * wetness;
        found.push({ x, y, cost });
      }
      found.sort((p, q) => p.cost - q.cost || p.y - q.y || p.x - q.x);
      const d = new Vec3d();
      for (const p of found) {
        const to = a.frame.toSphere(p.x, p.y);
        if (!free(to, a.radius)) continue;
        d.set(...to);
        const l = this.w.landmass(d);
        if (l >= 0 && a.own >= 0 && l !== a.own) continue;
        if (this.toRiver(d, 1500) < L.river) continue;
        return p;
      }
    }
    return null;
  }
}

/**
 * The pieces of land round a place that its ways come by: of those `any` marks, the nearest to where
 * each way enters the lattice. Null without a way.
 */
function landOf(
  g: Around,
  of: Int32Array,
  any: ArrayLike<number>,
  frame: SettlementFrame,
  ways: ReturnType<WaysTo>,
): Set<number> | null {
  const out = new Set<number>();
  for (const way of ways) {
    const [wx, wy] = frame.toPlane(...way);
    // The way's last stretch, cut where it enters.
    const f = Math.min(1, -g.x0 / Math.max(1, Math.abs(wx), Math.abs(wy)));
    let best = Infinity;
    let piece = -1;
    for (let k = 0; k < of.length; k++) {
      if (!any[k]) continue;
      const x = g.x0 + (k % g.n) * ASHORE.step;
      const y = g.x0 + Math.floor(k / g.n) * ASHORE.step;
      const d = (x - f * wx) * (x - f * wx) + (y - f * wy) * (y - f * wy);
      if (d >= best) continue;
      best = d;
      piece = of[k]!;
    }
    if (piece >= 0) out.add(piece);
  }
  return out.size > 0 ? out : null;
}

/**
 * Where the way to a pile village's middle leaves the shore: on the line to the nearest dry sample
 * of `shore`, `FOOT` m inland of the water's edge, in the lattice's plane (m).
 */
function footOf(g: Around, shore: ArrayLike<number>, p: Place): [number, number] {
  let best = Infinity;
  let foot: [number, number] = [p.x, p.y];
  for (let k = 0; k < g.over.length; k++) {
    if (!shore[k]) continue;
    const x = g.x0 + (k % g.n) * ASHORE.step;
    const y = g.x0 + Math.floor(k / g.n) * ASHORE.step;
    const d = exact.hypot(x - p.x, y - p.y);
    if (d >= best) continue;
    best = d;
    foot = [x, y];
  }
  if (!(best > 0 && best < Infinity)) return foot;
  // Back from the dry sample to the edge, on the ground between the samples.
  const [ux, uy] = [(foot[0] - p.x) / best, (foot[1] - p.y) / best];
  const over = (d: number): number => {
    const fx = (p.x + ux * d - g.x0) / ASHORE.step;
    const fy = (p.y + uy * d - g.x0) / ASHORE.step;
    const i = Math.min(g.n - 2, Math.max(0, Math.floor(fx)));
    const j = Math.min(g.n - 2, Math.max(0, Math.floor(fy)));
    const [u, v] = [fx - i, fy - j];
    const at = (a: number, b: number): number => g.over[b * g.n + a]!;
    return (
      (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - v) +
      (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * v
    );
  };
  let d = best;
  while (d > 1 && best - d < 2 * ASHORE.step && over(d) > 0) d -= 1;
  d += FOOT;
  return [p.x + ux * d, p.y + uy * d];
}
