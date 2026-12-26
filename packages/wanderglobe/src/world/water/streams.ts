/**
 * Small streams, built region by region on demand.
 *
 * The global rivers start where a catchment is large; everything smaller runs in the same global
 * drainage, whose cells each name one receiver. A **link** is the stretch from a cell to its
 * receiver. It belongs to its upstream cell and is a pure function of the global fields there and
 * of the world's seed, so two regions that share a link build the same one and meet with no seam.
 * A region asks for the links that can reach it; each is built once and kept in the pool until
 * `forget` lets them all go (`WaterIndex.trimStreams`).
 *
 * What starts a stream follows the climate: with the runoff routed as discharge, a wet region
 * reaches the threshold in every cell and a dry one in few. Dry country has washes instead, from
 * the catchment's area: sandy beds that carry water only after storms.
 *
 * The network's nodes are the cells, moved a little toward the line between their neighbors along
 * the stream so the eight-way staircase does not show. Node levels are set once per world: upstream
 * cells first, so a stream never rises, then back from the rivers and lakes it runs into.
 */
import * as exact from '../../core/exact';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFace } from '../../core/coords';
import { tileForDirection } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { Biome } from '../biomes';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { WaterPlanInput } from './plan';
import { beaverDams, DAM_TUNING, placeDam } from './dams';
import type { DamMark } from './dams';
import { FAN_TUNING } from './fans';
import { fanFall, formOf } from './forms';
import type { Fan } from './forms';
import { LP, LP_FIELDS } from './lines';
import { bends, pushLine } from './plan';
import { keptFields } from './fields';
import type { KeptFields, WaterFields } from './fields';
import { planGround } from './drawnGround';
import { catmullRom } from './ground';
import { hash3, noise1 } from './hash';
import { bankfullDepth, bankfullDischarge, bankHeight, flowSpeed, smoothstep } from './hydraulics';
import { NEIGHBOR_OFFSETS } from '../../core/cubeGrid';
import { BasinCell, neighbors8 } from '../drainage';
import type { SegmentPool } from './pool';
import { channelForm, formWidth, typeOfForm } from './reaches';
import type { SegmentBins } from './segmentBins';
import { segmentDistance, tileCap } from './segmentBins';
import { channelTypeOf, ChannelType, EX, EX_FLAGS, EXTRA_FIELDS } from './types';
import { valleyOf } from './valley';
import type { Valley } from './valley';

export const STREAM_TUNING = {
  /** The coarsest tiles that hold streams: at 48 m a sample a brook's valley still shows, at 96 not. */
  level: 6,
  /** A stream from its spring to the river's bank is at least this long (m), or is none. */
  leastSpring: 520,
  /** Mean discharge (m³/s) at which a cell holds a stream, and how much it varies by place. */
  perennial: 0.055,
  perennialSpread: 0.5,
  /** Dryness from which a catchment's washes count, and the catchment (km²) that starts one. */
  washArid: 0.5,
  washArea: 11,
  /** A wash's bankfull flood = a · km²^b (m³/s). */
  washFlood: 0.55,
  washFloodExponent: 0.62,
  /** A desert stream above this mean discharge keeps its water all year. */
  washPerennial: 2.5,
  /** How far a stream's node looks for lower ground (m), and what going so far costs (m of rise). */
  dell: 430,
  dellCost: 3,
  /** Places along a link at which its way over the ground is chosen, and the offsets' spacing (m). */
  stations: 9,
  sideways: 100,
  /** Points along a link. */
  points: 64,
  /** The farthest a stream's valley reaches past its channel (m). */
  reach: 640,
  /** How far from a river its valley still tells where a stream runs (m). */
  valley: 1400,
  /** How far a stream looks for the river it joins (cells), and what a meter of climb costs (m of way). */
  join: 4,
  climbCost: 40,
  /** Banks this near (m) run together. */
  touch: 5,
  /** The depth of a lake or the sea (m) past which a stream has no channel in it. */
  drowned: 1,
  /** The least fall of a stream (m/m). */
  fall: 1e-5,
};

export interface StreamStats {
  links: number;
  segments: number;
  ms: number;
  /** Links that end where they met a river or a greater stream before their receiver. */
  cutShort: number;
}

const NEAR8 = new Int32Array(8);

/** Where a node looks for lower ground: two rings of six places round it (m), by their share of the reach. */
const DELL = Array.from({ length: 12 }, (_, k) => {
  const far = k < 6 ? 0.45 : 1;
  const a = (Math.PI / 3) * (k < 6 ? k : k + 0.5);
  const reach = far * STREAM_TUNING.dell;
  return { far, x: reach * exact.cos(a), y: reach * exact.sin(a) };
});

/** Words of a stream's meeting with its river in `StreamState.joins`. */
const JOIN = 6;

/** What a `StreamNetwork` knows before it builds a link (its own fields' names). */
export interface StreamState {
  holds: Uint8Array;
  level: Float32Array;
  donor: Int32Array;
  receiver: Int32Array;
  flow: Float32Array;
  area: Float32Array;
  /** Per stream that ends on a river: its cell, the point, the water's level and width there. */
  joins: Float64Array;
  /** Their points may have lost their class on the way (`formOf`). */
  fans: readonly Fan[];
  fanCells: Int32Array;
}

/** How far (m) past its floor a valley changes the ground: up its side the ground as it was comes back. */
const valleyReach = (canyon: number, trough: number): number =>
  430 + 1270 * Math.max(trough, 0.6 * canyon);

export class StreamNetwork {
  readonly stats: StreamStats = { links: 0, segments: 0, ms: 0, cutShort: 0 };
  /** 1 where a cell starts a link. */
  readonly holds: Uint8Array;
  /** The water's level at each stream cell's node (m). */
  private readonly level: Float32Array;
  /** The donor with the most water, or −1. */
  private readonly donor: Int32Array;
  private readonly ground: (d: Readonly<Vec3d>) => number;
  /** Where the streams that end on rivers meet them. */
  private readonly joins = new Map<number, RiverPoint>();
  /** Where each cell's stream runs, its mean discharge (m³/s) and its catchment (km²). */
  private readonly receiver: Int32Array;
  private readonly flow: Float32Array;
  private readonly area: Float32Array;
  /** Per built link: its first segment and the one after its last. */
  private readonly built = new Map<number, [number, number]>();
  /** The links' ranges in the order they were built, so by id. */
  private readonly ranges: [number, number][] = [];
  /** The pool's segments before the first link: the rivers'. */
  private first = -1;
  /** The fans streams have built at the foot of steep ground, and the links that run on them. */
  readonly fans: Fan[] = [];
  private readonly fanCells = new Set<number>();
  /** The nodes placed so far, while the world's plan asks for the same ones again and again. */
  private nodes: Map<number, Vec3d> | null = new Map();
  /** The beaver dams of the links built so far. */
  readonly dams = new Map<number, DamMark[]>();
  private readonly fields: KeptFields;
  private readonly n: number;
  private readonly radius: number;
  private readonly cell: number;

  constructor(
    input: WaterPlanInput,
    fields: WaterFields,
    pool: SegmentPool,
    rivers: SegmentBins,
    salt: number,
  );
  /** The network whose `state()` was taken before its first link was built. */
  constructor(
    input: WaterPlanInput,
    fields: KeptFields,
    pool: SegmentPool,
    rivers: SegmentBins,
    salt: number,
    state: StreamState,
  );
  constructor(
    private readonly input: WaterPlanInput,
    fields: WaterFields | KeptFields,
    private readonly pool: SegmentPool,
    private readonly rivers: SegmentBins,
    private readonly salt: number,
    state?: StreamState,
  ) {
    const { height, drainage } = input;
    const { lakeDepth } = drainage;
    this.fields = keptFields(fields);
    this.n = input.n;
    this.radius = input.radius;
    this.cell = ((Math.PI / 2) * input.radius) / input.n;
    this.ground = planGround(height, input.n, input.drawn);
    if (state) {
      this.holds = state.holds;
      this.level = state.level;
      this.donor = state.donor;
      this.receiver = state.receiver;
      this.flow = state.flow;
      this.area = state.area;
      const { joins, fans, fanCells } = state;
      for (let i = 0; i < joins.length; i += JOIN)
        this.joins.set(joins[i]!, {
          p: new Vec3d(joins[i + 1], joins[i + 2], joins[i + 3]),
          level: joins[i + 4]!,
          width: joins[i + 5]!,
        });
      for (const f of fans) this.fans.push(formOf(f));
      for (const c of fanCells) this.fanCells.add(c);
      return;
    }
    const { order, arid, area: ownArea } = fields as WaterFields;
    const t = STREAM_TUNING;
    const count = height.length;
    this.holds = new Uint8Array(count);
    this.level = new Float32Array(count);
    this.donor = new Int32Array(count).fill(-1);
    /** 1 where a river runs through a cell. */
    const rivered = new Uint8Array(count);
    const rv = input.rivers;
    for (let k = 0; k < rv.count; k++)
      for (let p = rv.offsets[k]!; p < rv.offsets[k + 1]! - 1; p++) rivered[rv.cells[p]!] = 1;
    const { receiver, flow: discharge, area } = this.capture(order, ownArea, rivered);
    this.receiver = receiver;
    this.flow = discharge;
    this.area = area;
    for (let i = 0; i < order.length; i++) {
      const c = order[i]!;
      const r = receiver[c]!;
      if (r < 0) continue;
      const q = discharge[c]!;
      const b = this.donor[r]!;
      if (b < 0 || q > discharge[b]!) this.donor[r] = c;
      if (rivered[c] || lakeDepth[c]! > 0 || height[c]! <= 0.5) continue;
      const limit =
        t.perennial * (1 - t.perennialSpread + 2 * t.perennialSpread * hash3(c, 11, salt));
      const wash =
        arid[c]! >= t.washArid && area[c]! >= t.washArea * (0.6 + 0.8 * hash3(c, 12, salt));
      // Ice holds its water; a stream starts at its snout.
      const ice = input.biome[c] === Biome.IceSheet;
      if (!ice && ((q >= limit && arid[c]! < t.washArid) || wash || q >= t.washPerennial))
        this.holds[c] = 1;
    }
    // A stream that has begun runs on until it meets a river, a lake or the sea: past cells that
    // would not start one, over the lowest ground at a coast and onto the ice. In a closed basin it
    // ends at the playa's edge.
    for (let i = 0; i < order.length; i++) {
      const c = order[i]!;
      const r = this.holds[c] ? receiver[c]! : -1;
      if (r < 0 || receiver[r]! < 0 || height[r]! <= 0 || rivered[r]) continue;
      if (Number.isNaN(this.stillLevel(r))) this.holds[r] = 1;
    }
    // Levels: each node under its ground by its banks and its valley, never above a donor's. Near
    // a river the ground is its valley's.
    const node = new Vec3d();
    const L = this.level;
    L.fill(Infinity);
    const beside = this.besideRivers(rivered);
    for (let i = 0; i < order.length; i++) {
      const c = order[i]!;
      if (!this.holds[c]) continue;
      this.nodeOf(c, node);
      let g = Math.max(0, this.ground(node));
      if (beside[c])
        g = this.inValleys(node, g, this.ballsOf(this.rivers.nearPoint(node, t.valley), true));
      const own = g - this.cutAt(c);
      L[c] = Math.max(0, Math.min(L[c]!, own));
      const r = receiver[c]!;
      if (r >= 0 && this.holds[r]) L[r] = Math.min(L[r]!, L[c]! - t.fall * this.cell);
    }
    // Back from what it runs into: a river's or lake's level under it.
    for (let i = order.length - 1; i >= 0; i--) {
      const c = order[i]!;
      if (!this.holds[c]) continue;
      const r = receiver[c]!;
      if (r < 0) continue;
      const still = this.stillLevel(r);
      let floor = 0;
      if (this.holds[r]) floor = L[r]!;
      else if (still > 0) floor = still;
      else if (height[r]! > 0) floor = this.join(c, this.nodeOf(c, node), L[c]!)?.level ?? 0;
      L[c] = Math.max(L[c]!, floor + t.fall * this.cell);
    }
    this.findFans(order);
  }

  /** The world's plan is made: from here on each link is built once, and asks for its own nodes. */
  settle(): void {
    this.nodes = null;
  }

  /** What the constructor worked out, as plain data; to be taken before the first link is built. */
  state(): StreamState {
    if (this.built.size > 0) throw new Error("The streams' state is taken before the first link");
    const { holds, level, donor, receiver, flow, area, fans, joins } = this;
    const at = new Float64Array(joins.size * JOIN);
    let i = 0;
    for (const [c, { p, level: z, width }] of joins) {
      at.set([c, p.x, p.y, p.z, z, width], i);
      i += JOIN;
    }
    const fanCells = Int32Array.from(this.fanCells);
    return { holds, level, donor, receiver, flow, area, joins: at, fans, fanCells };
  }

  /** The level (m) of the lake or the playa on cell `c`, NaN without one. */
  private stillLevel(c: number): number {
    const { height, drainage } = this.input;
    if (drainage.lakeDepth[c]! > 0) return height[c]! + drainage.lakeDepth[c]!;
    return drainage.basinCell?.[c] === BasinCell.Playa ? drainage.basinLevel![c]! : NaN;
  }

  /** The cells within two of a river's. */
  private besideRivers(rivered: Uint8Array): Uint8Array {
    const out = new Uint8Array(this.holds.length);
    const nb = new Int32Array(8);
    const nb2 = new Int32Array(8);
    for (let c = 0; c < out.length; c++) {
      if (!rivered[c]) continue;
      out[c] ||= 1;
      neighbors8(this.n, c, nb);
      for (const a of nb) {
        if (a < 0 || out[a] === 2) continue;
        out[a] = 2;
        neighbors8(this.n, a, nb2);
        for (const b of nb2) if (b >= 0) out[b] ||= 1;
      }
    }
    return out;
  }

  /**
   * The ground (m) at `p`, `g` before any water, once the reaches `ids` have cut their valleys: the
   * lowest of their sides there, as the tile kernel carves them (`tileWaterWgsl.ts`), as far as it
   * is under `need`.
   */
  private inValleys(p: Readonly<Vec3d>, g: number, { ids, ball }: Balls, need = Infinity): number {
    const d = this.pool.all.data;
    const e = this.pool.extra;
    const R = this.radius;
    let least = Math.min(g, need);
    for (let i = 0; i < ids.length; i++) {
      if (outside(ball, i, p, 0)) continue;
      const s = ids[i]!;
      const o = s * RIVER_SEGMENT_FIELDS;
      const x = s * EXTRA_FIELDS;
      if (d[o + 9]! >= least) continue;
      const type = e[x + EX.type]!;
      if ((type & EX_FLAGS.drowned) !== 0 || channelTypeOf(type) === ChannelType.Oxbow) continue;
      const bx = d[o + 3]! - d[o]!;
      const by = d[o + 4]! - d[o + 1]!;
      const bz = d[o + 5]! - d[o + 2]!;
      const px = p.x - d[o]!;
      const py = p.y - d[o + 1]!;
      const pz = p.z - d[o + 2]!;
      const bb = Math.max(1e-30, bx * bx + by * by + bz * bz);
      const along = (px * bx + py * by + pz * bz) / bb;
      const t = Math.min(1, Math.max(0, along));
      const ox = px - t * bx;
      const oy = py - t * by;
      const oz = pz - t * bz;
      const off = Math.sqrt(ox * ox + oy * oy + oz * oz) * R;
      const canyon = e[x + EX.canyon]!;
      const trough = e[x + EX.trough]!;
      const reach = valleyReach(canyon, trough);
      const left =
        p.x * (by * pz - bz * py) + p.y * (bz * px - bx * pz) + p.z * (bx * py - by * px) > 0;
      const floor = left ? e[x + EX.floorA]! : e[x + EX.rightFloorA]!;
      const past = Math.max(0, off - 0.5 * d[o + 6]! - floor);
      if (past >= reach) continue;
      const foot0 = (type & EX_FLAGS.stream) !== 0 ? 60 : 34;
      const foot = (foot0 + (9 - foot0) * canyon) * (1 - trough) + 320 * trough;
      const bank = 0.5 * (e[x + EX.leftA]! + e[x + EX.rightA]!);
      const fall = d[o + 8]! - d[o + 9]!;
      const side =
        d[o + 8]! -
        // Before its upper end the reach runs on as it falls.
        (along < 0 ? Math.min(fall, 8 * Math.sqrt(bb) * R) * along : fall * t) +
        bank +
        (e[x + EX.wallA]! * past * past) / (past + foot);
      if (side < g) least = Math.min(least, side + smoothstep(0, reach, past) * (g - side));
    }
    return least;
  }

  /** The reaches among `ids` whose valleys come within `margin` m of `p`. */
  private reaching(p: Readonly<Vec3d>, margin: number, ids: readonly number[]): number[] {
    const d = this.pool.all.data;
    const e = this.pool.extra;
    return ids.filter((s) => {
      const x = s * EXTRA_FIELDS;
      const most =
        valleyReach(e[x + EX.canyon]!, e[x + EX.trough]!) +
        0.5 * d[s * RIVER_SEGMENT_FIELDS + 6]! +
        Math.max(e[x + EX.floorA]!, e[x + EX.rightFloorA]!);
      return segmentDistance(d, s, p, this.radius) < margin + most;
    });
  }

  /** A ball round each of the segments `ids` with its channel, or as far as its valley reaches. */
  private ballsOf(ids: readonly number[], valleys: boolean): Balls {
    const d = this.pool.all.data;
    const e = this.pool.extra;
    const ball = new Float64Array(ids.length * 4);
    ids.forEach((s, i) => {
      const o = s * RIVER_SEGMENT_FIELDS;
      const x = s * EXTRA_FIELDS;
      let reach = 0.5 * Math.max(d[o + 6]!, d[o + 7]!) + 1;
      if (valleys)
        reach +=
          Math.max(e[x + EX.floorA]!, e[x + EX.rightFloorA]!) +
          valleyReach(e[x + EX.canyon]!, e[x + EX.trough]!);
      let half = 0;
      for (let k = 0; k < 3; k++) {
        ball[i * 4 + k] = 0.5 * (d[o + k]! + d[o + 3 + k]!);
        half += exact.pow(0.5 * (d[o + 3 + k]! - d[o + k]!), 2);
      }
      ball[i * 4 + 3] = Math.sqrt(half) + reach / this.radius;
    });
    return { ids, ball };
  }

  /** A fan stands where a stream's link runs on from steep ground over a hollow to flatter ground. */
  private findFans(order: Int32Array): void {
    const t = FAN_TUNING;
    const L = this.level;
    const { receiver } = this;
    const { arid, gravel, ice } = this.fields;
    const mid = new Vec3d();
    for (let i = 0; i < order.length; i++) {
      const c = order[i]!;
      const d = this.donor[c]!;
      const r = receiver[c]!;
      if (!this.holds[c] || r < 0 || d < 0 || !this.holds[r] || !this.holds[d]) continue;
      if (Math.max(arid[c]!, gravel[c]!) < t.coarse || ice[c]! > 0.8) continue;
      const above = (L[d]! - L[c]!) / this.cell;
      const own = (L[c]! - L[r]!) / this.cell;
      if (above < 2 * t.steep || own > t.ease * above || own < 0.01 || own > t.slope[1]) continue;
      const a = this.nodeOf(c, new Vec3d());
      const b = this.nodeOf(r, new Vec3d());
      mid.copy(a).add(b).normalize();
      const drop = L[c]! - L[r]!;
      if (L[c]! - drop * fanFall(0.5) - this.ground(mid) < t.lift) continue;
      const bank = bankHeight(this.floodOf(c));
      this.fanCells.add(c);
      this.fans.push({ kind: 'fan', a, b, levelA: L[c]! + bank, levelB: L[r]! + 0.5 * bank });
    }
  }

  /**
   * The streams' own network. On an even slope the grid drains every row of cells to the next, and
   * its streams would run down side by side. Streams capture each other instead: a cell drains to a
   * lower neighbor that draws it more, by the neighbor's water and its luck, unless the two paths
   * would cross. The rivers and lakes keep their cells' receivers.
   */
  private capture(
    order: Int32Array,
    ownArea: Float32Array,
    rivered: Uint8Array,
  ): Pick<StreamState, 'receiver' | 'flow' | 'area'> {
    const { height, drainage } = this.input;
    const { discharge, lakeDepth } = drainage;
    const count = height.length;
    const receiver = drainage.receiver.slice();
    const place = new Int32Array(count).fill(-1);
    for (let i = 0; i < order.length; i++) place[order[i]!] = i;
    const free = (c: number) => lakeDepth[c]! <= 0 && height[c]! > 0.5;
    const draw = (c: number) => discharge[c]! * (0.55 + 0.9 * hash3(c, 17, this.salt));
    const nb = new Int32Array(8);
    const diagonal: [number, number, number][] = [];
    NEIGHBOR_OFFSETS.forEach(([di, dj], k) => {
      if (di === 0 || dj === 0) return;
      const at = (x: number, y: number) =>
        NEIGHBOR_OFFSETS.findIndex(([a, b]) => a === x && b === y);
      diagonal.push([k, at(di, 0), at(0, dj)]);
    });
    for (let i = 0; i < order.length; i++) {
      const c = order[i]!;
      const r = receiver[c]!;
      if (r < 0 || !free(c) || rivered[c] || rivered[r] || !free(r)) continue;
      neighbors8(this.n, c, nb);
      let best = r;
      let most = 1.15 * draw(r);
      for (let k = 0; k < 8; k++) {
        const o = nb[k]!;
        if (o < 0 || o === r || place[o]! <= i || height[o]! > height[c]! - 0.5 || !free(o))
          continue;
        const v = draw(o);
        if (v <= most) continue;
        const corner = diagonal.find((e) => e[0] === k);
        if (corner) {
          const a = nb[corner[1]]!;
          const b = nb[corner[2]]!;
          if (a < 0 || b < 0 || receiver[a] === b || receiver[b] === a) continue;
        }
        most = v;
        best = o;
      }
      receiver[c] = best;
    }
    // Each cell's own runoff, summed again down the new paths.
    const flow = discharge.slice();
    const area = ownArea.slice();
    for (let i = 0; i < order.length; i++) {
      const c = order[i]!;
      const r = drainage.receiver[c]!;
      if (r < 0 || place[r]! < 0) continue;
      flow[r]! -= discharge[c]!;
      area[r]! -= ownArea[c]!;
    }
    for (let i = 0; i < order.length; i++) {
      const c = order[i]!;
      flow[c] = Math.max(flow[c]!, 0);
      area[c] = Math.max(area[c]!, 0);
      const r = receiver[c]!;
      if (r < 0 || place[r]! < 0) continue;
      flow[r]! += flow[c]!;
      area[r]! += area[c]!;
    }
    return { receiver, flow, area };
  }

  /** The dry flag's test: a desert bed without water of its own. */
  isWash(c: number): boolean {
    return (
      this.fields.arid[c]! >= STREAM_TUNING.washArid && this.flow[c]! < STREAM_TUNING.washPerennial
    );
  }

  private floodOf(c: number): number {
    const t = STREAM_TUNING;
    return this.isWash(c)
      ? t.washFlood * exact.pow(this.area[c]!, t.washFloodExponent)
      : bankfullDischarge(this.flow[c]!, this.fields.arid[c]!);
  }

  /** The valley at a cell, and its cut below the ground with the banks. */
  private readonly valley: Valley = {
    incision: 0,
    floor: 0,
    wall: 0,
    trough: 0,
    canyon: 0,
    levee: 0,
    terrace: 0,
  };

  private valleyAt(c: number): Valley {
    const { arid, ice, slope } = this.fields;
    const qbf = this.floodOf(c);
    const v = valleyOf(
      {
        qbf,
        width: 5 * Math.sqrt(qbf),
        slope: slope[c]!,
        relief: slope[c]! * 3 * this.cell,
        lith: this.input.lithology?.[c] ?? 0,
        ice: ice[c]!,
        arid: arid[c]!,
        meander: 0,
        braid: 0,
      },
      this.valley,
    );
    // A stream's hollow is small: it carves no canyon and no trough of its own.
    v.incision =
      Math.min(v.incision, 2 + 3.6 * exact.pow(qbf, 0.35)) *
      (0.5 + 0.8 * hash3(c, 19, this.salt)) *
      (this.springs(c) ? 0.15 : 1);
    v.canyon *= 0.5;
    v.trough = 0;
    v.wall = Math.min(v.wall, 0.11 + 0.17 * v.wall);
    return v;
  }

  private cutAt(c: number): number {
    return bankHeight(this.floodOf(c)) + this.valleyAt(c).incision;
  }

  /** Whether no other stream runs into cell `c`: its hollow only begins there. */
  springs(c: number): boolean {
    const d = this.donor[c]!;
    return d < 0 || !this.holds[d];
  }

  /** The cell the stream of cell `c` runs into, another stream's or not; −1 for none. */
  into(c: number): number {
    return this.receiver[c]!;
  }

  /** The node of cell `c`: its center drawn toward its neighbors along the stream, and jittered. */
  private nodeOf(c: number, out: Vec3d): Vec3d {
    if (!this.holds[c]) return this.center(c, out);
    const known = this.nodes?.get(c);
    if (known) return out.copy(known);
    this.placeNode(c, out);
    this.nodes?.set(c, out.clone());
    return out;
  }

  private placeNode(c: number, out: Vec3d): Vec3d {
    const { receiver } = this;
    const { lakeDepth } = this.input.drainage;
    this.center(c, out);
    const r = receiver[c]!;
    const d = this.donor[c]!;
    const e = new Vec3d();
    let w = 2;
    out.scale(2);
    if (r >= 0 && lakeDepth[r]! === 0) {
      out.add(this.center(r, e));
      w++;
    }
    if (d >= 0) {
      out.add(this.center(d, e));
      w++;
    }
    out.scale(1 / w);
    // Up to a sixth of a cell either way.
    const j = (0.33 * this.cell) / this.radius;
    const jx = hash3(c, 21, this.salt) - 0.5;
    const jy = hash3(c, 22, this.salt) - 0.5;
    e.set(0, 1, 0).cross(out);
    if (e.length() < 1e-9) e.set(1, 0, 0);
    e.normalize();
    const north = out.clone().normalize().cross(e);
    out
      .addScaled(e, j * jx)
      .addScaled(north, j * jy)
      .normalize();
    return this.input.drawn ? this.dell(out, e, north) : out;
  }

  /** Moves a node to the lowest ground near it: into the dell or gully that is there. */
  private dell(p: Vec3d, e: Readonly<Vec3d>, north: Readonly<Vec3d>): Vec3d {
    const t = STREAM_TUNING;
    let least = this.ground(p);
    let bx = 0;
    let by = 0;
    const q = new Vec3d();
    for (const { far, x, y } of DELL) {
      q.copy(p)
        .addScaled(e, x / this.radius)
        .addScaled(north, y / this.radius)
        .normalize();
      const z = this.ground(q) + far * far * t.dellCost;
      if (z >= least) continue;
      least = z;
      bx = x;
      by = y;
    }
    return p
      .addScaled(e, bx / this.radius)
      .addScaled(north, by / this.radius)
      .normalize();
  }

  /**
   * The sideways way (m) of a link along the lowest ground, at `STREAM_TUNING.stations` even places
   * from its start to its end: the cheapest over a few offsets either side, as `fitAxis` lays a river.
   */
  private lowWay(
    curve: (s: number, out: Vec3d) => Vec3d,
    side: Readonly<Vec3d>,
    len: number,
  ): Float64Array {
    const n = STREAM_TUNING.stations;
    const J = 3;
    const m = 2 * J + 1;
    const gap = Math.min(STREAM_TUNING.sideways, 0.075 * len);
    const y = new Float64Array(n + 1);
    const cost = new Float64Array((n + 1) * m).fill(Infinity);
    const from = new Int8Array((n + 1) * m);
    const p = new Vec3d();
    const h = new Float64Array(m);
    cost[J] = 0;
    for (let k = 1; k <= n; k++) {
      let low = Infinity;
      for (let j = 0; j < m; j++) {
        curve(k / n, p)
          .addScaled(side, ((j - J) * gap) / this.radius)
          .normalize();
        h[j] = this.ground(p);
        low = Math.min(low, h[j]!);
      }
      for (let j = 0; j < m; j++) {
        if (k === n && j !== J) continue;
        for (let q = Math.max(0, j - 2); q <= Math.min(m - 1, j + 2); q++) {
          const c =
            cost[(k - 1) * m + q]! +
            exact.pow(j - q, 2) +
            (h[j]! - low) / 2.5 +
            0.06 * exact.pow(j - J, 2);
          if (c < cost[k * m + j]!) {
            cost[k * m + j] = c;
            from[k * m + j] = q;
          }
        }
      }
    }
    let j = J;
    if (!Number.isFinite(cost[n * m + j]!)) return y;
    for (let k = n; k >= 0; k--) {
      y[k] = (j - J) * gap;
      j = from[k * m + j]!;
    }
    return y;
  }

  private center(c: number, out: Vec3d): Vec3d {
    const n = this.n;
    const nn = n * n;
    const face = Math.floor(c / nn);
    const r = c - face * nn;
    return cubeFaceUvToDirection(
      face as CubeFace,
      ((r % n) + 0.5) / n,
      (Math.floor(r / n) + 0.5) / n,
      out,
    );
  }

  /**
   * Where the stream of cell `c`, from its node `a` at `level`, runs into a river: the nearest
   * point whose water is no higher, since a river near on the far side of a ridge may run a
   * hundred meters above it; null where none runs within `STREAM_TUNING.join` cells.
   */
  private join(c: number, a: Readonly<Vec3d>, level: number): RiverPoint | null {
    const known = this.joins.get(c);
    if (known) return known;
    const d = this.pool.all.data;
    let best = Infinity;
    let at = -1;
    // The near ones first: a cost under the distance looked over is the least of all.
    for (const reach of [0.4 * STREAM_TUNING.join, STREAM_TUNING.join]) {
      this.rivers.around(a, reach * this.cell, (s, x) => {
        if (x >= best) return;
        const over = d[s * RIVER_SEGMENT_FIELDS + 11]! - level;
        const cost = over > 0 ? x + STREAM_TUNING.climbCost * over : x;
        if (cost >= best) return;
        best = cost;
        at = s;
      });
      if (best <= reach * this.cell) break;
    }
    if (at < 0) return null;
    const found = this.abreast(at, a);
    this.joins.set(c, found);
    return found;
  }

  /** Builds the link of cell `c` if it is not built yet: its range of segments. */
  link(c: number): [number, number] {
    const known = this.built.get(c);
    if (known) return known;
    // The greater streams that end where this one does: it runs into the one it meets first.
    const beside = this.greater(c).map((q) => this.link(q));
    const t0 = performance.now();
    const from = this.pool.all.count;
    if (this.first < 0) this.first = from;
    this.build(c, beside);
    const range: [number, number] = [from, this.pool.all.count];
    this.built.set(c, range);
    if (range[1] > range[0]) this.ranges.push(range);
    this.stats.links++;
    this.stats.segments += range[1] - range[0];
    this.stats.ms += performance.now() - t0;
    return range;
  }

  /** The segments of the links built and held. */
  get held(): number {
    return this.first < 0 ? 0 : this.pool.all.count - this.first;
  }

  /**
   * Lets every link go. One asked for again is built again, equal in every value but its
   * segments' ids, so nobody may keep an id over this call. `room` as in `SegmentPool.cut`.
   */
  forget(room?: number): void {
    if (this.first < 0) return;
    this.pool.cut(this.first, room);
    this.built.clear();
    this.ranges.length = 0;
    this.dams.clear();
  }

  /** The segments of the link that holds segment `id`; null for a river's. */
  run(id: number): readonly [number, number] | null {
    const { ranges } = this;
    let a = 0;
    let b = ranges.length;
    while (a < b) {
      const m = (a + b) >> 1;
      if (ranges[m]![1] <= id) a = m + 1;
      else b = m;
    }
    return a < ranges.length && ranges[a]![0] <= id ? ranges[a]! : null;
  }

  /** The streams with the same receiver as `c` that carry more water, or as much by a lower cell. */
  private greater(c: number): number[] {
    const r = this.receiver[c]!;
    if (r < 0) return [];
    neighbors8(this.n, r, NEAR8);
    const q = this.flow[c]!;
    return [...NEAR8].filter(
      (b) =>
        b >= 0 &&
        b !== c &&
        this.holds[b] === 1 &&
        this.receiver[b] === r &&
        (this.flow[b]! > q || (this.flow[b] === q && b < c)),
    );
  }

  private build(c: number, beside: readonly [number, number][]): void {
    const { height } = this.input;
    const { receiver, flow: discharge } = this;
    const { arid, gravel, slope: fall, sediment } = this.fields;
    const t = STREAM_TUNING;
    const R = this.radius;
    const r = receiver[c]!;
    if (r < 0) return;
    const a = this.nodeOf(c, new Vec3d());
    let b = this.nodeOf(r, new Vec3d());
    let endLevel: number;
    let joins: RiverPoint | null = null;
    const still = this.stillLevel(r);
    if (this.holds[r]) endLevel = this.level[r]!;
    else if (!Number.isNaN(still)) endLevel = still;
    else if (height[r]! <= 0) endLevel = 0;
    else {
      joins = this.join(c, a, this.level[c]!);
      if (!joins) return;
      b = joins.p;
      endLevel = joins.level;
    }
    const wash = this.isWash(c);
    const qa = this.floodOf(c);
    const qb = this.holds[r] ? Math.max(qa, Math.min(4 * qa, this.floodOf(r))) : qa;
    // Tangents: along the stream through both nodes, so links join without a kink.
    const d = this.donor[c]!;
    const before = d >= 0 && this.holds[d] ? this.nodeOf(d, new Vec3d()) : null;
    const next = this.holds[r] ? receiver[r]! : -1;
    const after = next >= 0 ? this.nodeOf(next, new Vec3d()) : null;
    const chord = b.clone().addScaled(a, -1);
    const len = chord.length() * R;
    if (len < 4) return;
    // A spring beside a river feeds it unseen: its stream would be a short cut in the bank.
    if (!before && joins && len - 0.5 * joins.width < t.leastSpring) return;
    const ta = before ? b.clone().addScaled(before, -1).scale(0.5) : chord.clone();
    const tb = after ? after.clone().addScaled(a, -1).scale(0.5) : chord.clone();
    const cap = (v: Vec3d) => {
      const l = v.length() * R;
      if (l > len) v.scale(len / l);
      return v;
    };
    cap(ta);
    cap(tb);
    const side = a.clone().cross(chord).normalize();
    const n = Math.max(6, Math.ceil((len / (1.05 * this.cell)) * t.points));
    const bed = Math.max(0, this.level[c]! - endLevel) / len;
    const form = channelForm(Math.sqrt(qa * qb), bed, gravel[c]!, 0);
    // Streams swing by their slope: a hundred meters on flats, half that between spurs.
    const lazy = 1 - smoothstep(0.004, 0.03, bed);
    const swing = Math.min(0.14 * len, 75 + 60 * lazy);
    const L = new Float64Array((n + 1) * LP_FIELDS);
    const p = new Vec3d();
    const v = this.valleyAt(c);
    const valley = { ...v };
    // On its fan a stream runs over the ground it built, in threads.
    const fan = this.fanCells.has(c);
    if (fan) Object.assign(valley, { wall: 0.05, canyon: 0, floor: 60 });
    const headwater = !before;
    // The hollow deepens or shallows toward the next cell's.
    const cutTo = this.holds[r] ? this.valleyAt(r).incision : valley.incision;
    const first = this.level[c]!;
    let level = first;
    let m = 0;
    const type = wash ? ChannelType.Wash : typeOfForm(form);
    const silt = Math.min(3000, sediment[c]! / (31.5 * Math.max(discharge[c]!, 0.02)));
    const near = this.rivers.nearPoint(a, len + 300);
    const cutBy =
      near.length > 0 ? this.reaching(a, 1.2 * len, this.rivers.nearPoint(a, len + t.valley)) : [];
    for (const [from, to] of beside)
      for (let q = from; q < to; q++) {
        near.push(q);
        cutBy.push(q);
      }
    const nearBy = this.ballsOf(near, false);
    const cutters = this.ballsOf(cutBy, true);
    // What the link ends in, if that is a lake, a playa or the sea.
    const rest = !this.holds[r] && height[r]! <= 0 ? 0 : still;
    let was: Vec3d | null = null;
    let met = false;
    const curve = (s: number, out: Vec3d): Vec3d => {
      const s2 = s * s;
      const s3 = s2 * s;
      return out
        .copy(a)
        .scale(2 * s3 - 3 * s2 + 1)
        .addScaled(ta, s3 - 2 * s2 + s)
        .addScaled(b, -2 * s3 + 3 * s2)
        .addScaled(tb, s3 - s2);
    };
    const way = this.input.drawn ? this.lowWay(curve, side, len) : null;
    for (let i = 0; i <= n; i++) {
      const s = i / n;
      curve(s, p);
      const taper = Math.min(1, exact.pow(4 * Math.min(s, 1 - s), 1.0));
      const x = s * len;
      let low = 0;
      if (way) {
        const k = Math.min(way.length - 2, Math.floor(s * (way.length - 1)));
        const f = s * (way.length - 1) - k;
        low = catmullRom(
          way[Math.max(0, k - 1)]!,
          way[k]!,
          way[k + 1]!,
          way[Math.min(way.length - 1, k + 2)]!,
          f,
        );
      }
      const y =
        low +
        (way ? 0.6 : 1) *
          swing *
          taper *
          (noise1(x / 420, c, this.salt) +
            0.55 * noise1(x / 190, c, this.salt ^ 0x3a7) * (0.75 + lazy) +
            0.22 * noise1(x / 90, c, this.salt ^ 0x77b) * lazy);
      p.addScaled(side, y / R).normalize();
      const q = qa * exact.pow(qb / qa, s);
      const o = m * LP_FIELDS;
      const grown = headwater ? 0.35 + 0.65 * smoothstep(0, 0.5, s) : 1;
      let width = wash
        ? 2.2 * 5 * Math.sqrt(q) * 0.75
        : Math.max(1.1, formWidth(q, bed, form) * grown);
      if (fan) width *= 1 + 0.8 * Math.min(1, 5 * s);
      const bank = Math.max(0.2, bankHeight(q) * (wash ? 0.8 : 1));
      // The water keeps under the ground it crosses, falls all the way, and ends on its receiver.
      const cut = fan ? 0 : valley.incision + (cutTo - valley.incision) * s;
      let land = this.ground(p);
      const under = land < rest - t.drowned;
      const chordLevel = first + (endLevel - first) * s;
      const most = Math.min(level, chordLevel + 0.5 * cut);
      if (cutBy.length > 0) land = this.inValleys(p, land, cutters, most + bank + cut + 1);
      const g = Math.max(0, land) - bank - cut;
      let w = Math.min(level, Math.max(endLevel, Math.min(g, chordLevel + 0.5 * cut)));
      if (fan) w = Math.min(level, first + (endLevel - first) * fanFall(s));
      if (i === 0) w = first;
      if (i === n) w = Math.min(level, endLevel);
      // A river or a greater stream met on the way is where the stream ends.
      let hit: RiverPoint | null = null;
      if (was && near.length > 0 && (i < n || !this.holds[r]))
        hit = this.crossing(was, p, nearBy) ?? this.touching(p, 0.5 * width, first, nearBy);
      if (hit) {
        p.copy(hit.p);
        w = Math.min(level, hit.level);
        // The way fell under the river's water before it came there: held at its level instead.
        if (w < hit.level)
          for (let q = 0; q < m; q++) {
            const k = q * LP_FIELDS + LP.surf;
            L[k] = L[k + 1] = Math.min(first, Math.max(L[k]!, hit.level));
          }
        w = Math.min(first, Math.max(w, hit.level));
      }
      level = w;
      was = p.clone();
      L[o] = p.x;
      L[o + 1] = p.y;
      L[o + 2] = p.z;
      L[o + LP.width] = width;
      L[o + LP.surf] = L[o + LP.step] = w;
      L[o + LP.depth] = Math.max(0.12, bankfullDepth(q)) * (wash ? 0.5 : 1);
      L[o + LP.left] = L[o + LP.right] = bank;
      L[o + LP.floor] = L[o + LP.floorRight] = Math.min(valley.floor, 4 * width + 6);
      L[o + LP.cut] = cut;
      L[o + LP.wall] = valley.wall;
      L[o + LP.canyon] = valley.canyon;
      L[o + LP.braid] = wash ? 0.55 : fan ? 0.7 : form.braid;
      L[o + LP.bar] = 0.25 + 0.2 * bank;
      L[o + LP.station] = x;
      L[o + LP.silt] = silt;
      // Past the shore of what it ends in, no channel is cut and no bank stands in the water.
      L[o + LP.type] = under ? type | EX_FLAGS.drowned : type;
      L[o + LP.qbf] = q;
      m++;
      if (hit) {
        met = true;
        if (i < n) this.stats.cutShort++;
        break;
      }
    }
    if (m < 2) return;
    let line: Float64Array = L.subarray(0, m * LP_FIELDS);
    if (!wash && !fan && Math.abs(line[1]!) > exact.sin(DAM_TUNING.beaver.latitude))
      for (const f of beaverDams(line, this.input.biome[c]!, bed, this.salt, c)) {
        const made = placeDam(line, f.s, f.height, 'beaver', 2);
        if (!made) continue;
        line = made.line;
        this.dams.set(c, [...(this.dams.get(c) ?? []), made.mark]);
      }
    m = line.length / LP_FIELDS;
    for (let i = 0; i < m; i++) {
      const o = i * LP_FIELDS;
      const i0 = Math.max(0, i - 1) * LP_FIELDS;
      const i1 = Math.min(m - 1, i + 1) * LP_FIELDS;
      const g =
        (line[i0 + LP.surf]! - line[i1 + LP.surf]!) /
        Math.max(1, line[i1 + LP.station]! - line[i0 + LP.station]!);
      line[o + LP.speed] = wash ? 0 : flowSpeed(line[o + LP.depth]!, g);
      line[o + LP.white] = wash ? 0 : smoothstep(0.03, 0.12, g);
    }
    bends(line, R);
    void fall;
    void arid;
    pushLine(
      this.pool,
      line,
      R,
      hash3(c, 31, this.salt),
      EX_FLAGS.stream | (wash ? EX_FLAGS.dry : 0),
      [
        this.slopePast(line, 1, 0),
        met || !this.holds[r] ? NaN : this.slopePast(line, m - 2, m - 1),
      ],
    );
  }

  /** How steeply (m/m) the ground falls along a line past its end `b`, straight on from point `a`. */
  private slopePast(line: Float64Array, a: number, b: number): number {
    const at = (i: number) => {
      const o = i * LP_FIELDS;
      return new Vec3d(line[o], line[o + 1], line[o + 2]);
    };
    const p = at(b);
    const way = p.clone().addScaled(at(a), -1).normalize();
    const reach = 40;
    const q = p
      .clone()
      .addScaled(way, reach / this.radius)
      .normalize();
    const fall = (this.ground(p) - this.ground(q)) / reach;
    return b === 0 ? -fall : fall;
  }

  /** Where the step from `a` to `b` meets a river's bank among `ids`, or null. */
  private crossing(
    a: Readonly<Vec3d>,
    b: Readonly<Vec3d>,
    { ids, ball }: Balls,
  ): RiverPoint | null {
    const d = this.pool.all.data;
    // In the plane at a: the river's segments against the step.
    const e = new Vec3d(0, 1, 0).cross(a);
    if (e.length() < 1e-9) e.set(1, 0, 0);
    e.normalize();
    const nn = new Vec3d(a.x, a.y, a.z).cross(e);
    const px = (x: number, y: number, z: number) =>
      (x - a.x) * e.x + (y - a.y) * e.y + (z - a.z) * e.z;
    const py = (x: number, y: number, z: number) =>
      (x - a.x) * nn.x + (y - a.y) * nn.y + (z - a.z) * nn.z;
    const bx = px(b.x, b.y, b.z);
    const by = py(b.x, b.y, b.z);
    let best = 2;
    let out: RiverPoint | null = null;
    const step = b.distanceTo(a);
    for (let i = 0; i < ids.length; i++) {
      if (outside(ball, i, a, step)) continue;
      const s = ids[i]!;
      const o = s * RIVER_SEGMENT_FIELDS;
      const cx = px(d[o]!, d[o + 1]!, d[o + 2]!);
      const cy = py(d[o]!, d[o + 1]!, d[o + 2]!);
      const dx = px(d[o + 3]!, d[o + 4]!, d[o + 5]!) - cx;
      const dy = py(d[o + 3]!, d[o + 4]!, d[o + 5]!) - cy;
      const den = bx * dy - by * dx;
      if (Math.abs(den) < 1e-30) continue;
      const t = (cx * dy - cy * dx) / den;
      const u = (cx * by - cy * bx) / den;
      if (t < 0 || t > 1 || u < 0 || u > 1 || t >= best) continue;
      best = t;
      out = {
        p: new Vec3d(
          a.x + (b.x - a.x) * t,
          a.y + (b.y - a.y) * t,
          a.z + (b.z - a.z) * t,
        ).normalize(),
        level: d[o + 10]! + (d[o + 11]! - d[o + 10]!) * u,
        width: d[o + 6]!,
      };
    }
    return out;
  }

  /** Where a stream's banks at `p`, `half` m to a side, touch a water no higher than `level`. */
  private touching(
    p: Readonly<Vec3d>,
    half: number,
    level: number,
    { ids, ball }: Balls,
  ): RiverPoint | null {
    const d = this.pool.all.data;
    const e = this.pool.extra;
    let best = STREAM_TUNING.touch;
    let at = -1;
    for (let i = 0; i < ids.length; i++) {
      if (outside(ball, i, p, (half + best) / this.radius)) continue;
      const s = ids[i]!;
      const o = s * RIVER_SEGMENT_FIELDS;
      if (d[o + 10]! > level) continue;
      const x = segmentDistance(d, s, p, this.radius) - half - 0.5 * d[o + 6]!;
      if (x >= best || channelTypeOf(e[s * EXTRA_FIELDS + EX.type]!) === ChannelType.Oxbow)
        continue;
      best = x;
      at = s;
    }
    return at < 0 ? null : this.abreast(at, p);
  }

  /** The point of segment `s` nearest to `p`. */
  private abreast(s: number, p: Readonly<Vec3d>): RiverPoint {
    const d = this.pool.all.data;
    const o = s * RIVER_SEGMENT_FIELDS;
    const bx = d[o + 3]! - d[o]!;
    const by = d[o + 4]! - d[o + 1]!;
    const bz = d[o + 5]! - d[o + 2]!;
    const bb = Math.max(1e-30, bx * bx + by * by + bz * bz);
    const t = Math.min(
      1,
      Math.max(0, ((p.x - d[o]!) * bx + (p.y - d[o + 1]!) * by + (p.z - d[o + 2]!) * bz) / bb),
    );
    return {
      p: new Vec3d(d[o]! + t * bx, d[o + 1]! + t * by, d[o + 2]! + t * bz).normalize(),
      level: d[o + 10]! + (d[o + 11]! - d[o + 10]!) * t,
      width: d[o + 6]!,
    };
  }

  /** The stream cells whose links may come within `margin` m of tile `k`. */
  cellsNear(k: TileKey, margin: number): number[] {
    const cap = tileCap(k);
    const reach = exact.sin(cap.angle) * this.radius + margin + 2.2 * this.cell;
    const c = cap.center;
    const e = new Vec3d(0, 1, 0).cross(c);
    if (e.length() < 1e-9) e.set(1, 0, 0);
    e.normalize();
    const nn = c.clone().cross(e);
    const step = 0.6 * this.cell;
    const m = Math.ceil(reach / step);
    const found = new Set<number>();
    const p = new Vec3d();
    const n = this.n;
    for (let j = -m; j <= m; j++)
      for (let i = -m; i <= m; i++) {
        if (i * i + j * j > (m + 1) * (m + 1)) continue;
        p.copy(c)
          .addScaled(e, (i * step) / this.radius)
          .addScaled(nn, (j * step) / this.radius);
        const q = directionToCubeFace(p.normalize());
        const ci = Math.min(n - 1, Math.max(0, Math.floor(q.u * n)));
        const cj = Math.min(n - 1, Math.max(0, Math.floor(q.v * n)));
        const cell = (q.face * n + cj) * n + ci;
        if (this.holds[cell]) found.add(cell);
      }
    return [...found].sort((a, b) => a - b);
  }

  /**
   * The cells whose links pass within `reach` m of `p` as straight lines between their nodes, before
   * any of them is built: a crater picks its place by them (`poolSites.ts`).
   */
  linksAt(p: Readonly<Vec3d>, reach: number): { cell: number; distance: number }[] {
    const out: { cell: number; distance: number }[] = [];
    const { receiver } = this;
    const ends = new Float64Array(6);
    const a = new Vec3d();
    for (const cell of this.cellsNear(tileForDirection(p, 12), reach)) {
      this.nodeOf(cell, a);
      ends.set([a.x, a.y, a.z]);
      this.nodeOf(receiver[cell]!, a);
      ends.set([a.x, a.y, a.z], 3);
      const distance = segmentDistance(ends, 0, p, this.radius);
      if (distance <= reach) out.push({ cell, distance });
    }
    return out;
  }

  /** Stream cell `c` and all the stream cells that drain into it; null for more than `most`. */
  upstream(c: number, most: number): number[] | null {
    const { receiver } = this;
    const out = [c];
    const nb = new Int32Array(8);
    for (let i = 0; i < out.length; i++) {
      neighbors8(this.n, out[i]!, nb);
      for (const q of nb) if (q >= 0 && this.holds[q] && receiver[q] === out[i]) out.push(q);
      if (out.length > most) return null;
    }
    return out;
  }

  /** Leaves out the links of these cells. To be called before any link is built. */
  drop(cells: readonly number[]): void {
    if (this.built.size > 0) throw new Error('Streams are dropped before the first link is built');
    for (const c of cells) this.holds[c] = 0;
  }

  /** The segments of the links that come within `margin` m of tile `k`. */
  near(k: TileKey, margin: number): number[] {
    const m = Math.min(margin, STREAM_TUNING.reach + 60);
    const cap = tileCap(k);
    const reach = exact.sin(cap.angle) * this.radius + m;
    const out: number[] = [];
    for (const c of this.cellsNear(k, m)) {
      const [from, to] = this.link(c);
      const d = this.pool.all.data;
      for (let s = from; s < to; s++)
        if (segmentDistance(d, s, cap.center, this.radius) <= reach) out.push(s);
    }
    return out;
  }
}

/** Segments with a ball round each (its middle and radius, in planet radii), to pass most over. */
interface Balls {
  ids: readonly number[];
  ball: Float64Array;
}

/** Whether `p` lies over `more` (planet radii) outside ball `i`. */
function outside(ball: Float64Array, i: number, p: Readonly<Vec3d>, more: number): boolean {
  const x = p.x - ball[i * 4]!;
  const y = p.y - ball[i * 4 + 1]!;
  const z = p.z - ball[i * 4 + 2]!;
  const r = ball[i * 4 + 3]! + more;
  return x * x + y * y + z * z > r * r;
}

/** A point on a river and its water's level there (m). */
interface RiverPoint {
  p: Vec3d;
  level: number;
  /** The width of the water there (m). */
  width: number;
}
