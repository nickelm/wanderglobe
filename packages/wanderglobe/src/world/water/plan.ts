/**
 * The water plan: the global river network with every reach's form, computed once per world from
 * the stored fields (no GPU, no tiles, no random state beyond the world's seed). The steps:
 *
 * 1. `waterFields`: catchment, sediment, gravel, ice and dryness routed down the drainage.
 * 2. `planReaches`: type, bankfull discharge, width, depth and banks per point of the network.
 * 3. The planform of each river (`planform.ts`, `meanders.ts`).
 * 4. The surfaces: from the ground a river runs over, less its banks and its valley's cut, never
 *    rising downstream and never under a lake it still has to cross.
 * 5. The segments, with as many points as each bend needs.
 *
 * The network's cells and discharges are fixed inputs: the plan shapes rivers and moves no water.
 */
import * as exact from '../../core/exact';
import type { WorldSeed } from '../../core/rng';
import type { Channels } from '../channels/channels';
import { neighbors8 } from '../drainage';
import type { GeologyRecord } from '../geology/record';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { Rivers } from '../rivers';
import type { WaterFieldsInput } from './fields';
import { waterFields } from './fields';
import type { KeptFields, WaterFields } from './fields';
import { planGround } from './drawnGround';
import type { DrawnGround } from './drawnGround';
import { waterSalt } from './hash';
import { flowSpeed, smoothstep } from './hydraulics';
import { hypot as hypot3 } from '../../core/exact';
import { meanderRate, migrateRiver, riverRooms } from './meanders';
import { RockFunction } from '../geology/rockAt';
import {
  chooseFalls,
  FALL_TUNING,
  fallRoom,
  hangingFall,
  placeFalls,
  rockFalls,
  stepRapids,
} from './falls';
import type { FallMark, FallSite, RapidMark } from './falls';
import type { WaterFeature } from './features';
import { Coast } from './coast';
import { Vec3d } from '../../core/vec3d';
import { DAM_TUNING, landslides, moraine, placeDam } from './dams';
import type { BuiltDam, DamKind } from './dams';
import { hash3 } from './hash';
import { placeFans } from './fans';
import type { Fan, WaterForm } from './forms';
import { shapeMouth, toSea } from './mouths';
import { fitAxis } from './axis';
import type { ValleyAxis } from './axis';
import { networkSpacing, resampleCurve, riverPhase, smoothLine, stationsOf } from './planform';
import type { PlanPoint } from './planform';
import { SegmentPool, STREAM_ROOM } from './pool';
import { cellSurface, planReaches } from './reaches';
import type { Reaches } from './reaches';
import { LP, LP_FIELDS } from './lines';
import { ChannelType, EX, EX_FLAGS, EXTRA_FIELDS, PATTERN_PERIOD } from './types';
import { valleyOf } from './valley';
import type { Valley } from './valley';

export interface WaterPlanInput extends WaterFieldsInput {
  seed: WorldSeed;
  rivers: Rivers;
  geology?: GeologyRecord;
  channels?: Channels;
  /** The ground the terrain draws (`drawnGround.ts`), which the rivers' levels and ways follow. */
  drawn?: DrawnGround | null;
  /** Dams the history has built (`dams.ts`): the plan makes the water behind them. */
  dams?: readonly BuiltDam[];
}

export interface WaterPlan {
  pool: SegmentPool;
  /** Segment range of each polyline of `Rivers`, in its order. */
  lines: Uint32Array;
  /** Segment ranges of the oxbow lakes, after the rivers'. */
  oxbows: Uint32Array;
  fields: KeptFields;
  reaches: Reaches;
  /** A number per river that varies its patterns. */
  phases: Float32Array;
  salt: number;
  /** Segment ranges of the deltas' arms, after the oxbows'. */
  arms: Uint32Array;
  /** The land the water built (`forms.ts`). */
  forms: WaterForm[];
  /** The sea at the coasts. */
  coast: Coast;
  /** The falls, rapids and other places worth finding (`features.ts`). */
  features: WaterFeature[];
  timings: { stage: string; ms: number }[];
}

/** A plan just made: its fields are whole, for the streams and the ponds made from them next. */
export interface FreshPlan extends WaterPlan {
  fields: WaterFields;
}

/** The share of an index's work done after each of its stages, about, for a progress bar. */
export const PLAN_SHARE = {
  axes: 0.1,
  planform: 0.45,
  surfaces: 0.7,
  segments: 0.78,
  nodes: 0.96,
};

export const PLAN_TUNING = {
  /** A point is kept where the line strays this share of the width from its chord, and at most (m). */
  chord: 0.03,
  chordRange: [0.8, 5] as [number, number],
  /** ...or its surface strays this far (m), or its other lengths this share. */
  surface: 0.12,
  share: 0.12,
  /** The share of meandering of a river with many stable threads. */
  threadsWind: 0.5,
  /** Longest segment (m). */
  longest: 400,
  /** How far a river without meanders winds between spurs (m): in a gorge, and with room. */
  wander: [55, 130] as [number, number],
  /** The share of a dip a river fills on its way, and the most (m). */
  fill: [0.35, 7] as [number, number],
  /** Distances (m) over which a river evens out its fall. */
  relax: [200, 500, 1200, 2600],
  /** The most it cuts into a hump doing so: base + perFlood · √Qbf (m). */
  cut: [5, 1.4] as [number, number],
  /** How fast a valley's cut may deepen upstream, as a share of the ground's rise. */
  cutGrowth: 0.6,
  /** A tributary's steepest fall to the river it joins (m/m). */
  ramp: 0.02,
  /** The steepest a river runs but over its falls (m/m): above that it cuts a gorge upstream. */
  steepest: 0.35,
  /** In a lake's cells, how far the drawn ground lies under its level where the lake is (m)... */
  drowned: 0.5,
  /** ...and the lowest bank of a river between two lakes, on land and in the shallows (m). */
  sill: [0.6, 0.1] as [number, number],
  /** A moraine dams a lake only where the river runs on this far without another (m). */
  moraine: 4000,
};

function acc(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * A valley can be cut only as deep as the river below it lets the water drain: going upstream, the
 * cut grows by at most `cutGrowth` of the ground's own rise, from nothing at the sea and at lakes.
 */
function gradeCuts(input: WaterPlanInput, cut: Float32Array): void {
  const { rivers, height, drainage } = input;
  const { lakeDepth } = drainage;
  const done = new Uint8Array(rivers.count);
  const surf = (i: number) => cellSurface(height, lakeDepth, rivers.cells[i]!);
  const run = (k: number) => {
    const a = rivers.offsets[k]!;
    const b = rivers.offsets[k + 1]!;
    const d = rivers.downstream[k]!;
    let below = d >= 0 ? cut[rivers.offsets[d]!]! : 0;
    for (let i = b - 1; i >= a; i--) {
      const rise = i < b - 1 ? Math.max(0, surf(i) - surf(i + 1)) : 0;
      if (lakeDepth[rivers.cells[i]!]! > 0.5) below = 0;
      else below = Math.min(cut[i]!, below + 0.4 + PLAN_TUNING.cutGrowth * rise);
      cut[i] = below;
    }
    done[k] = 1;
  };
  for (let k = 0; k < rivers.count; k++) {
    // Down to the first river whose receiver is done, then back up.
    const chain: number[] = [];
    for (let j = k; j >= 0 && !done[j]; j = rivers.downstream[j]!) chain.push(j);
    while (chain.length > 0) run(chain.pop()!);
  }
}

/** The range of heights within two cells of each river point (m). */
function reliefAt(input: WaterPlanInput, cells: Int32Array): Float32Array {
  const { n, height } = input;
  const out = new Float32Array(cells.length);
  const nb = new Int32Array(8);
  const nb2 = new Int32Array(8);
  for (let i = 0; i < cells.length; i++) {
    let lo = Infinity;
    let hi = -Infinity;
    const see = (c: number) => {
      const h = Math.max(0, height[c]!);
      if (h < lo) lo = h;
      if (h > hi) hi = h;
    };
    see(cells[i]!);
    neighbors8(n, cells[i]!, nb);
    for (let k = 0; k < 8; k++) {
      if (nb[k]! < 0) continue;
      see(nb[k]!);
      if (k < 4) {
        neighbors8(n, nb[k]!, nb2);
        for (let j = 0; j < 8; j++) if (nb2[j]! >= 0) see(nb2[j]!);
      }
    }
    out[i] = hi - lo;
  }
  return out;
}

/** `onStage` hears of the longer stages as they end, with the share of the work done. */
export function planWater(
  input: WaterPlanInput,
  onStage?: (stage: string, share: number) => void,
): FreshPlan {
  const timings: { stage: string; ms: number }[] = [];
  let t0 = performance.now();
  const lap = (stage: string) => {
    const now = performance.now();
    timings.push({ stage, ms: now - t0 });
    t0 = now;
    const share = (PLAN_SHARE as Record<string, number>)[stage];
    if (share !== undefined) onStage?.(stage, share);
  };
  const { n, radius, height, rivers, drainage } = input;
  const { receiver, lakeDepth } = drainage;
  const cell = ((Math.PI / 2) * radius) / n;
  const salt = waterSalt(input.seed);
  const fields = waterFields(input);
  lap('fields');
  const reaches = planReaches(rivers, height, drainage, input.biome, fields, cell);
  const relief = reliefAt(input, rivers.cells);
  lap('reaches');

  const points = rivers.cells.length;
  const valley: Valley = {
    incision: 0,
    floor: 0,
    wall: 0,
    trough: 0,
    canyon: 0,
    levee: 0,
    terrace: 0,
  };
  const V = ['incision', 'floor', 'wall', 'trough', 'canyon', 'levee', 'terrace'] as const;
  const valleys = V.map(() => new Float32Array(points));
  for (let i = 0; i < points; i++) {
    const c = rivers.cells[i]!;
    valleyOf(
      {
        qbf: reaches.qbf[i]!,
        width: reaches.width[i]!,
        slope: reaches.slope[i]!,
        relief: relief[i]!,
        lith: input.lithology?.[c] ?? 0,
        ice: reaches.ice[i]!,
        arid: reaches.arid[i]!,
        meander: reaches.meander[i]!,
        braid: reaches.braid[i]!,
      },
      valley,
    );
    V.forEach((k, j) => (valleys[j]![i] = valley[k]));
  }
  // Forms fade along a river over a few cells.
  for (let k = 0; k < rivers.count; k++) {
    const a = rivers.offsets[k]!;
    const b = rivers.offsets[k + 1]!;
    for (const v of valleys)
      for (let pass = 0; pass < 2; pass++) {
        let prev = v[a]!;
        for (let i = a; i < b; i++) {
          const here = v[i]!;
          v[i] = 0.25 * prev + 0.5 * here + 0.25 * v[Math.min(b - 1, i + 1)]!;
          prev = here;
        }
      }
  }
  gradeCuts(input, valleys[0]!);
  lap('valleys');

  // The lowest level a river may have at each of its cells: the lakes it still has to cross.
  const under = new Float32Array(points);
  {
    const lakeBelow = new Map<number, number>();
    const riverCell = new Set<number>();
    for (let i = 0; i < points; i++) riverCell.add(rivers.cells[i]!);
    for (let o = fields.order.length - 1; o >= 0; o--) {
      const c = fields.order[o]!;
      if (!riverCell.has(c)) continue;
      const r = receiver[c]!;
      const below = r >= 0 ? (lakeBelow.get(r) ?? 0) : 0;
      lakeBelow.set(c, lakeDepth[c]! > 0.5 ? Math.max(below, height[c]! + lakeDepth[c]!) : below);
    }
    for (let i = 0; i < points; i++) under[i] = lakeBelow.get(rivers.cells[i]!) ?? 0;
  }

  // Planform.
  const spacing = networkSpacing(rivers, radius);
  const ground = planGround(height, n, input.drawn);
  const oxbowLines: { river: number; line: PlanPoint[] }[] = [];
  const at = (v: Float32Array, u: number) => {
    const i = Math.floor(u);
    const j = Math.min(v.length - 1, i + 1);
    return acc(v[i]!, v[j]!, u - i);
  };
  const planforms: PlanPoint[][] = new Array(rivers.count);
  const axes: ValleyAxis[] = new Array(rivers.count);
  const phases = new Float32Array(rivers.count);
  for (let k = 0; k < rivers.count; k++) {
    phases[k] = riverPhase(k, salt);
    const axis = fitAxis(smoothLine(rivers, reaches.width, k, radius, spacing), radius, ground);
    axes[k] = axis;
    axis.points.forEach((p, i) => (p[5] = i));
  }
  lap('axes');
  // A belt of many threads winds as well, if less.
  const winding = (u: number) =>
    Math.max(at(reaches.meander, u), PLAN_TUNING.threadsWind * at(reaches.multi, u));
  const rooms = riverRooms(axes, radius, (u) => meanderRate(winding(u), at(reaches.slope, u)));
  for (let k = 0; k < rivers.count; k++) {
    const axis = axes[k]!;
    const m = migrateRiver(axis.points, k, {
      radius,
      salt,
      meander: winding,
      slope: (u) => at(reaches.slope, u),
      wet: (u) => lakeDepth[rivers.cells[Math.round(u)]!]! > 0.5,
      left: rooms[k]!.left,
      right: rooms[k]!.right,
      floorLeft: axis.left,
      floorRight: axis.right,
    });
    for (const line of m.oxbows) oxbowLines.push({ river: k, line });
    planforms[k] = resampleCurve(
      m.line,
      k,
      radius,
      (w) => Math.min(120, Math.max(12, 0.45 * w)),
      (p) => {
        const u = p[4]!;
        const a = Math.round(p[5]!);
        const room = Math.min(axis.left[a]!, axis.right[a]!);
        const free = 0.9 * p[3]! * (1 - 0.6 * smoothstep(0.01, 0.05, at(reaches.slope, u)));
        // Migration bends a meandering reach on its own, and its necks have no room for more.
        const still = Math.max(0, 1 - 2 * winding(u));
        return Math.min(free, 0.5 * room + 0.2 * p[3]!) * still;
      },
      salt,
      (p) => {
        const a = Math.round(p[5]!);
        const room = Math.min(axis.left[a]!, axis.right[a]!);
        const [least, most] = PLAN_TUNING.wander;
        return Math.min(most, least + 0.5 * room) * Math.max(0, 1 - 2 * winding(p[4]!));
      },
    );
  }
  lap('planform');

  // Surfaces, upstream rivers first.
  const here = new Vec3d();
  const lines: Float64Array[] = new Array(rivers.count);
  const donors: number[][] = Array.from({ length: rivers.count }, () => []);
  for (let k = 0; k < rivers.count; k++) {
    const d = rivers.downstream[k]!;
    if (d >= 0) donors[d]!.push(k);
  }
  const queue: number[] = [];
  const pending = donors.map((d) => d.length);
  for (let k = 0; k < rivers.count; k++) if (pending[k] === 0) queue.push(k);
  for (let head = 0; head < queue.length; head++) {
    const k = queue[head]!;
    const pts = planforms[k]!;
    const m = pts.length;
    const L = new Float64Array(m * LP_FIELDS);
    const s = stationsOf(pts, radius);
    let start = 0;
    let top = Infinity;
    let widest = -1;
    for (const j of donors[k]!) {
      const e = lines[j]!;
      const o = e.length - LP_FIELDS;
      top = Math.min(top, e[o + LP.surf]!);
      if (e[o + LP.width]! > widest) {
        widest = e[o + LP.width]!;
        start = e[o + LP.station]!;
      }
    }
    const raw = new Float64Array(m);
    const grounds = evened(pts.map((p) => at(axes[k]!.ground, p[5]!)));
    let prev = top;
    for (let i = 0; i < m; i++) {
      const p = pts[i]!;
      const u = p[4]!;
      const o = i * LP_FIELDS;
      const c = rivers.cells[Math.round(u)]!;
      const lake = lakeDepth[c]! > 0.5;
      const g = grounds[i]!;
      let bank = Math.min(at(reaches.bank, u), Math.max(0.15, 0.6 * g));
      const cut = at(valleys[0]!, u);
      const floor = at(under, u);
      // The lakes the terrain draws are smaller than their cells: between two of them the river
      // runs in a channel of its own, down the land as elsewhere and no lower than the next lake.
      let level = g - bank - cut;
      let land = Infinity;
      let sill = 0;
      let drowned = false;
      if (lake) {
        here.x = p[0]!;
        here.y = p[1]!;
        here.z = p[2]!;
        land = ground(here);
        const surface = cellSurface(height, lakeDepth, c);
        drowned = land < surface - PLAN_TUNING.drowned;
        if (drowned) level = surface;
        // A bank in the shallows would stand in the lake like a jetty.
        sill = PLAN_TUNING.sill[land < surface ? 1 : 0]!;
      }
      const w = Math.max(Math.min(level, prev), Math.min(floor, prev), 0);
      if (lake) bank = Math.min(bank, Math.max(sill, land - w));
      raw[i] = w;
      prev = w;
      L[o] = p[0]!;
      L[o + 1] = p[1]!;
      L[o + 2] = p[2]!;
      L[o + LP.width] = at(reaches.width, u);
      L[o + LP.u] = u;
      L[o + LP.station] = start + s[i]!;
      L[o + LP.left] = L[o + LP.right] = bank;
      L[o + LP.depth] = at(reaches.depth, u);
      const floorWidth = at(valleys[1]!, u);
      const off = axisOffset(p, axes[k]!, radius);
      L[o + LP.floor] = Math.min(floorWidth, roomFor(at(axes[k]!.left, p[5]!) - off, L[o + 3]!));
      L[o + LP.floorRight] = Math.min(
        floorWidth,
        roomFor(at(axes[k]!.right, p[5]!) + off, L[o + 3]!),
      );
      L[o + LP.cut] = cut;
      L[o + LP.wall] = at(valleys[2]!, u);
      L[o + LP.trough] = at(valleys[3]!, u);
      L[o + LP.canyon] = at(valleys[4]!, u);
      L[o + LP.levee] = at(valleys[5]!, u);
      L[o + LP.terrace] = at(valleys[6]!, u);
      const braid = at(reaches.braid, u);
      const multi = at(reaches.multi, u);
      L[o + LP.braid] = Math.min(1, braid + multi);
      L[o + LP.bar] = braid >= multi ? 0.25 + 0.3 * bank : bank;
      L[o + LP.silt] = at(reaches.silt, u);
      L[o + LP.qbf] = at(reaches.qbf, u);
      const steep = at(reaches.steep, u);
      const type =
        braid > 0.5
          ? ChannelType.Braided
          : multi > 0.5
            ? ChannelType.Anastomosing
            : steep > 0.5
              ? ChannelType.Cascade
              : at(reaches.meander, u) > 0.5
                ? ChannelType.Meandering
                : ChannelType.Straight;
      L[o + LP.type] = type + (drowned ? EX_FLAGS.drowned : 0);
    }
    relaxProfile(raw, L, s);
    smoothColumn(L, LP.floor, 3);
    smoothColumn(L, LP.floorRight, 3);
    lines[k] = L;
    const d = rivers.downstream[k]!;
    if (d >= 0 && --pending[d]! === 0) queue.push(d);
  }
  /** A river's load at its last cell over the sea (t/yr). */
  const loadOf = (k: number): number => {
    for (let i = rivers.offsets[k + 1]! - 1; i >= rivers.offsets[k]!; i--) {
      const c = rivers.cells[i]!;
      if (height[c]! > 0) return fields.sediment[c]!;
    }
    return 0;
  };
  // Back upstream: each river falls to the one it joins on a ramp, or over a fall where its valley
  // hangs over a deeper one; then the falls its own rock makes, and its rapids.
  const features: WaterFeature[] = [];
  const forms: WaterForm[] = [];
  const armLines: { river: number; line: Float64Array }[] = [];
  const built = assignDams(input.dams ?? [], lines, radius);
  const coast = new Coast(height, n, radius, input.seed, planGround(height, n, input.drawn));
  const coarse = (u: number) => Math.max(at(reaches.arid, u), at(reaches.gravel, u));
  const rock = input.geology ? new RockFunction(input.geology) : null;
  for (let head = queue.length - 1; head >= 0; head--) {
    const k = queue[head]!;
    let L = lines[k]!;
    const d = rivers.downstream[k]!;
    const sites: FallSite[] = [];
    if (d >= 0) {
      const main = lines[d]!;
      const end = main[LP.surf]!;
      const hang = overhang(L, main);
      if (hang) sites.push(hang);
      let m = L.length / LP_FIELDS;
      const last = L[(m - 1) * LP_FIELDS + LP.station]!;
      for (let i = m - 1; i >= 0; i--) {
        const o = i * LP_FIELDS;
        const ramp = end + PLAN_TUNING.ramp * (last - L[o + LP.station]!);
        if (hang && L[o + LP.station]! < hang.s) break;
        if (L[o + LP.surf]! <= ramp) {
          if (i < m - 1) break;
          continue;
        }
        if (!hang) L[o + LP.surf] = ramp;
      }
      m = L.length / LP_FIELDS;
      L[(m - 1) * LP_FIELDS + LP.surf] = Math.min(L[(m - 1) * LP_FIELDS + LP.surf]!, end);
    }
    if (d < 0) {
      if (height[rivers.cells[rivers.offsets[k + 1]! - 1]!]! <= 0.5) L = toSea(L, coast, radius);
      const mouth = shapeMouth(L, { radius, salt, coast, load: loadOf(k) / 1e6, river: k });
      L = mouth.line;
      for (const line of mouth.arms) armLines.push({ river: k, line });
      forms.push(...mouth.forms);
      if (mouth.feature) features.push(mouth.feature);
    }
    placeFans(L, coarse, salt, k, forms as Fan[], features);
    if (rock) sites.push(...rockFalls(L, rock, salt, k));
    const placed = placeFalls(L, chooseFalls(L, sites));
    L = lines[k] = placed.line;
    const rapids = stepRapids(L, salt, k);
    noteFalls(features, k, L, placed.marks, rapids);
    L = lines[k] = dammed(L, k, built[k] ?? [], salt, features);
    glacialLakes(L, k, reaches, input, salt, forms, features);
    const m = L.length / LP_FIELDS;
    for (let i = 0; i < m; i++) L[i * LP_FIELDS + LP.step] = L[i * LP_FIELDS + LP.surf]!;
    for (let i = 0; i < m; i++) {
      const o = i * LP_FIELDS;
      const a = Math.max(0, i - 2) * LP_FIELDS;
      const b = Math.min(m - 1, i + 2) * LP_FIELDS;
      const g =
        (L[a + LP.surf]! - L[b + LP.surf]!) / Math.max(1, L[b + LP.station]! - L[a + LP.station]!);
      L[o + LP.speed] = flowSpeed(L[o + LP.depth]!, g);
      L[o + LP.white] = smoothstep(0.012, 0.045, g);
      if ((L[o + LP.type]! & (EX_FLAGS.fall | EX_FLAGS.foot)) !== 0) {
        L[o + LP.white] = 1;
        L[o + LP.speed] = Math.max(L[o + LP.speed]!, 4);
      }
    }
    bends(L, radius);
  }
  lap('surfaces');

  // The points each line needs first, so that the pool is made once and at its size.
  const cut: Cut[] = [];
  let count = 0;
  const add = (L: Float64Array, phase: number) => {
    const keep = neededPoints(L, radius);
    for (let q = 1; q < keep.length; q++) count += keep[q]!;
    cut.push({ L, keep, phase });
  };
  const starts = new Uint32Array(rivers.count + 1);
  for (let k = 0; k < rivers.count; k++) {
    starts[k] = count;
    if (lines[k]) add(lines[k]!, phases[k]!);
  }
  starts[rivers.count] = count;
  // Oxbow lakes: level water at the river's own surface where the loop was cut off.
  const oxStarts: number[] = [];
  for (const { river, line } of oxbowLines) {
    if (line.length < 3) continue;
    oxStarts.push(count);
    const lake = oxbowLine(line, lines[river]!, radius);
    if (lake) add(lake, riverPhase(oxStarts.length + 5000, salt));
  }
  oxStarts.push(count);
  const armStarts: number[] = [];
  armLines.forEach(({ line }, i) => {
    armStarts.push(count);
    bends(line, radius);
    add(line, riverPhase(i + 9000, salt));
  });
  armStarts.push(count);
  const pool = new SegmentPool(count + STREAM_ROOM);
  for (const c of cut) pushPoints(pool, c);
  lap('segments');
  return {
    pool,
    lines: starts,
    oxbows: Uint32Array.from(oxStarts),
    arms: Uint32Array.from(armStarts),
    forms,
    coast,
    fields,
    reaches,
    phases,
    salt,
    features,
    timings,
  };
}

/** Each built dam to the nearest point of the rivers, as `[station, dam]` per river. */
function assignDams(
  dams: readonly BuiltDam[],
  lines: readonly Float64Array[],
  radius: number,
): Record<number, [number, BuiltDam][]> {
  const out: Record<number, [number, BuiltDam][]> = {};
  for (const dam of dams) {
    let best = 3000 / radius;
    let river = -1;
    let s = 0;
    lines.forEach((L, k) => {
      for (let o = 0; o < L.length; o += LP_FIELDS) {
        const d = hypot3(L[o]! - dam.at.x, L[o + 1]! - dam.at.y, L[o + 2]! - dam.at.z);
        if (d < best) {
          best = d;
          river = k;
          s = L[o + LP.station]!;
        }
      }
    });
    if (river >= 0) (out[river] ??= []).push([s, dam]);
  }
  return out;
}

/** A line with its landslides' and builders' dams, each noted among the features. */
function dammed(
  L: Float64Array,
  river: number,
  built: readonly [number, BuiltDam][],
  salt: number,
  features: WaterFeature[],
): Float64Array {
  const put = (s: number, height: number, kind: DamKind, face: number, tag?: string) => {
    const made = placeDam(L, s, height, kind, face, tag);
    if (!made) return;
    L = made.line;
    let i = 0;
    while (i < L.length / LP_FIELDS - 1 && L[i * LP_FIELDS + LP.station]! < s) i++;
    const o = i * LP_FIELDS;
    features.push({
      kind: 'dam',
      x: L[o]!,
      y: L[o + 1]!,
      z: L[o + 2]!,
      height: L[o + LP.surf]!,
      river,
      size: height,
      width: made.mark.width,
      flood: L[o + LP.qbf]!,
      length: made.mark.length,
      flow: flowAt(L, i),
      sill: L[o + LP.width]!,
      form: kind,
      ...(tag === undefined ? {} : { tag }),
    });
  };
  for (const [s, dam] of built)
    put(s, Math.min(dam.height, DAM_TUNING.tallest), 'built', 0.25 * dam.height + 2, dam.tag);
  for (const f of landslides(L, salt, river))
    put(f.s, f.height, 'landslide', DAM_TUNING.landslide.face * f.height);
  return L;
}

/** Whether the line comes to a lake within `reach` m past its point `i`. */
function lakeAhead(L: Float64Array, i: number, reach: number): boolean {
  const end = L[i * LP_FIELDS + LP.station]! + reach;
  for (let o = (i + 1) * LP_FIELDS; o < L.length && L[o + LP.station]! < end; o += LP_FIELDS)
    if ((L[o + LP.type]! & EX_FLAGS.drowned) !== 0) return true;
  return false;
}

/** The moraines at the lower ends of the lakes ice has dug, where river `river` leaves them. */
function glacialLakes(
  L: Float64Array,
  river: number,
  reaches: Reaches,
  input: WaterPlanInput,
  salt: number,
  forms: WaterForm[],
  features: WaterFeature[],
): void {
  const m = L.length / LP_FIELDS;
  for (let i = 1; i < m - 2; i++) {
    const o = i * LP_FIELDS;
    const was = (L[o - LP_FIELDS + LP.type]! & EX_FLAGS.drowned) !== 0;
    if (!was || (L[o + LP.type]! & EX_FLAGS.drowned) !== 0) continue;
    const u = Math.floor(L[o + LP.u]!);
    if (reaches.ice[u]! < 0.55 || L[o + LP.surf]! < 5) continue;
    if (hash3(river, i, salt ^ 0x71c) > 0.7) continue;
    if (lakeAhead(L, i, PLAN_TUNING.moraine)) continue;
    const at = new Vec3d(L[o]!, L[o + 1]!, L[o + 2]!);
    const e = Math.min(m - 1, i + 2) * LP_FIELDS;
    const along = new Vec3d(L[e]! - at.x, L[e + 1]! - at.y, L[e + 2]! - at.z);
    along.addScaled(at, -along.dot(at)).normalize();
    const height = 5 + 10 * hash3(river, i, salt ^ 0x72d);
    const half = 380 + 420 * hash3(river, i, salt ^ 0x73e);
    forms.push(...moraine(at, along, L[o + LP.surf]!, height, half, input.radius, river + i, salt));
    features.push({
      kind: 'dam',
      x: at.x,
      y: at.y,
      z: at.z,
      height: L[o + LP.surf]!,
      river,
      size: height,
      width: 2 * half,
      flood: L[o + LP.qbf]!,
      form: 'moraine',
    });
  }
}

/** The fall by which a river's valley drops onto the floor of the deeper one it joins. */
function overhang(L: Float64Array, main: Float64Array): FallSite | null {
  const m = L.length / LP_FIELDS;
  const o = (m - 1) * LP_FIELDS;
  const deep = main[LP.trough]! > 0.35 || main[LP.canyon]! > 0.5;
  const small = L[o + LP.qbf]! < 0.45 * main[LP.qbf]!;
  const end = main[LP.surf]!;
  if (small && deep) {
    // The lip stands on the main valley's wall, past its floor.
    const reach = 0.5 * main[LP.width]! + Math.min(420, main[LP.floor]!) + 25;
    const site = hangingAt(L, reach, end);
    if (site) return site;
  }
  const gap = L[o + LP.surf]! - end;
  if (gap < 5) return null;
  return hangingAt(L, Math.max(40, main[LP.width]!), end);
}

/**
 * The hanging fall `least` m before the line's end, or as far as its plunge pool needs; the line
 * comes down to the tallest there is.
 */
function hangingAt(L: Float64Array, least: number, end: number): FallSite | null {
  const m = L.length / LP_FIELDS;
  const last = (m - 1) * LP_FIELDS;
  const drop = Math.min(FALL_TUNING.tallest, L[last + LP.surf]! - end);
  const reach = Math.max(least, fallRoom(L[last + LP.width]!, drop) + 10);
  if (!hangingFall(L, reach, end, 0)) return null;
  const lip = L[last + LP.station]! - reach;
  let i = m - 1;
  while (i > 0 && L[i * LP_FIELDS + LP.station]! > lip) i--;
  gorge(L, end + FALL_TUNING.tallest + FALL_TUNING.grade * reach, i);
  for (let q = i + 1; q < m; q++) {
    const o = q * LP_FIELDS + LP.surf;
    L[o] = Math.min(L[o]!, L[i * LP_FIELDS + LP.surf]!);
  }
  return hangingFall(L, reach, end, 0);
}

function noteFalls(
  out: WaterFeature[],
  river: number,
  L: Float64Array,
  falls: readonly FallMark[],
  rapids: readonly RapidMark[],
): void {
  const place = (i: number) => {
    const o = i * LP_FIELDS;
    return { x: L[o]!, y: L[o + 1]!, z: L[o + 2]!, height: L[o + LP.surf]! };
  };
  for (const f of falls)
    out.push({
      kind: 'waterfall',
      ...place(f.point),
      river,
      size: f.drop,
      width: f.width,
      flood: f.qbf,
      cause: f.cause,
      rock: f.rock,
      depth: f.pool,
      flow: flowAt(L, f.point),
    });
  for (const r of rapids)
    out.push({
      kind: 'rapid',
      ...place(r.point),
      river,
      size: r.drop,
      width: r.width,
      flood: r.qbf,
      length: r.length,
      depth: r.highest,
    });
}

/** The unit direction of the flow at row `i` of a line. */
function flowAt(L: Float64Array, i: number): [number, number, number] {
  const m = L.length / LP_FIELDS;
  const a = Math.max(0, i - 1) * LP_FIELDS;
  const b = Math.min(m - 1, i + 1) * LP_FIELDS;
  const o = i * LP_FIELDS;
  const t = new Vec3d(L[b]! - L[a]!, L[b + 1]! - L[a + 1]!, L[b + 2]! - L[a + 2]!);
  const up = new Vec3d(L[o]!, L[o + 1]!, L[o + 2]!);
  t.addScaled(up, -t.dot(up)).normalize();
  return [t.x, t.y, t.z];
}

/** How far left of its axis a line's point lies (m). */
function axisOffset(p: PlanPoint, axis: ValleyAxis, radius: number): number {
  const i = Math.min(axis.points.length - 2, Math.max(0, Math.floor(p[5]!)));
  const a = axis.points[i]!;
  const b = axis.points[i + 1]!;
  const tx = b[0]! - a[0]!;
  const ty = b[1]! - a[1]!;
  const tz = b[2]! - a[2]!;
  const nx = a[1]! * tz - a[2]! * ty;
  const ny = a[2]! * tx - a[0]! * tz;
  const nz = a[0]! * ty - a[1]! * tx;
  const l = hypot3(nx, ny, nz);
  if (!(l > 0)) return 0;
  return (((p[0]! - a[0]!) * nx + (p[1]! - a[1]!) * ny + (p[2]! - a[2]!) * nz) / l) * radius;
}

/** The floor (m) past a bank with `room` m to the valley's side. */
function roomFor(room: number, width: number): number {
  return Math.max(0.35 * width + 6, 0.9 * room - 0.5 * width);
}

function smoothColumn(L: Float64Array, f: number, passes: number): void {
  const m = L.length / LP_FIELDS;
  for (let pass = 0; pass < passes; pass++) {
    let prev = L[f]!;
    for (let i = 0; i < m; i++) {
      const o = i * LP_FIELDS + f;
      const here = L[o]!;
      L[o] = 0.25 * prev + 0.5 * here + 0.25 * L[Math.min(m - 1, i + 1) * LP_FIELDS + f]!;
      prev = here;
    }
  }
}

/**
 * Ground heights along a river, evened to fall all the way: mostly cut through the rises, and the
 * dips before them partly filled, as a river does with its own gravel.
 */
function evened(g: Float64Array | number[]): Float64Array {
  const m = g.length;
  const t = PLAN_TUNING;
  const high = new Float64Array(m);
  let top = -Infinity;
  for (let i = m - 1; i >= 0; i--) high[i] = top = Math.max(top, g[i]!);
  const out = new Float64Array(m);
  let low = Infinity;
  let prev = Infinity;
  for (let i = 0; i < m; i++) {
    low = Math.min(low, g[i]!);
    out[i] = prev = Math.min(prev, low + Math.min(t.fill[1], t.fill[0] * (high[i]! - low)));
  }
  return out;
}

/**
 * A river's surface from the level its ground allows, `raw`, which falls in steps: flat where the
 * ground rises again and steep where it falls away. A river evens such steps out by cutting back
 * into the humps, so the level at a point is brought down to the mean of the levels a distance
 * before and after it, over growing distances, as deep as the hump's rock and the river's power
 * let it. Every operation is a mean or a minimum of falling lines: the result falls too.
 */
function relaxProfile(raw: Float64Array, L: Float64Array, s: Float64Array): void {
  const m = raw.length;
  const total = s[m - 1]!;
  let v = Float64Array.from(raw);
  for (const reach of PLAN_TUNING.relax) {
    const w = Float64Array.from(v);
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < m; i++) {
      const o = i * LP_FIELDS;
      const r = Math.min(reach, s[i]!, total - s[i]!);
      if (r < 1 || (L[o + LP.type]! & EX_FLAGS.drowned) !== 0) continue;
      lo = spanAt(s, s[i]! - r, lo);
      hi = spanAt(s, s[i]! + r, hi);
      const before = between(v, s, lo, s[i]! - r);
      const after = between(v, s, hi, s[i]! + r);
      const q = L[o + LP.qbf]!;
      const cap = PLAN_TUNING.cut[0] + PLAN_TUNING.cut[1] * Math.sqrt(q);
      w[i] = Math.max(raw[i]! - cap, Math.min(v[i]!, 0.5 * (before + after)));
    }
    v = w;
  }
  let prev = Infinity;
  for (let i = 0; i < m; i++) {
    prev = Math.min(prev, v[i]!);
    L[i * LP_FIELDS + LP.surf] = prev;
  }
  gorge(L, Infinity, m - 1);
}

/**
 * Lowers a line so that it comes to point `last` at `level` at most, and falls nowhere above that
 * point by more than `steepest`: into a deep lake or valley it goes through a gorge, not off a wall.
 */
function gorge(L: Float64Array, level: number, last: number): void {
  let most = level;
  for (let i = last; i >= 0; i--) {
    const o = i * LP_FIELDS;
    if (i < last)
      most += PLAN_TUNING.steepest * (L[o + LP_FIELDS + LP.station]! - L[o + LP.station]!);
    // A lake keeps its level: what runs into it comes from above.
    if (L[o + LP.surf]! > most && (L[o + LP.type]! & EX_FLAGS.drowned) === 0) L[o + LP.surf] = most;
    most = L[o + LP.surf]!;
  }
}

/** The span of stations `s` that holds station `x`, looked for from span `j` on. */
function spanAt(s: Float64Array, x: number, j: number): number {
  while (j > 0 && s[j]! > x) j--;
  while (j + 2 < s.length && s[j + 1]! < x) j++;
  return j;
}

/** The value of `v` at station `x` of span `j`. */
function between(v: Float64Array, s: Float64Array, j: number, x: number): number {
  const f = Math.min(1, Math.max(0, (x - s[j]!) / Math.max(1e-9, s[j + 1]! - s[j]!)));
  return v[j]! + (v[j + 1]! - v[j]!) * f;
}

/**
 * Each point's bend from the line's curvature, smoothed over a width and a half and lagging half
 * a width, and its patterns' clock.
 */
export function bends(L: Float64Array, radius: number): void {
  const m = L.length / LP_FIELDS;
  // The patterns' clock runs in widths, modulo their common period.
  let turns = L[LP.station]! / Math.max(1, L[LP.width]!);
  turns -= Math.floor(turns / PATTERN_PERIOD) * PATTERN_PERIOD;
  for (let i = 0; i < m; i++) {
    const o = i * LP_FIELDS;
    if (i > 0)
      turns +=
        (L[o + LP.station]! - L[o - LP_FIELDS + LP.station]!) /
        (0.5 * (L[o + LP.width]! + L[o - LP_FIELDS + LP.width]!));
    L[o + LP.turns] = turns;
  }
  if (m < 3) return;
  const raw = new Float64Array(m);
  // The stations by themselves: the smoothing below reads each a dozen times.
  const s = new Float64Array(m);
  for (let i = 0; i < m; i++) s[i] = L[i * LP_FIELDS + LP.station]!;
  const st = (i: number) => s[i]!;
  const F = LP_FIELDS;
  let lu = hypot3(L[F]! - L[0]!, L[F + 1]! - L[1]!, L[F + 2]! - L[2]!);
  for (let i = 1; i + 1 < m; i++) {
    const a = (i - 1) * LP_FIELDS;
    const o = i * LP_FIELDS;
    const b = (i + 1) * LP_FIELDS;
    const ux = L[o]! - L[a]!;
    const uy = L[o + 1]! - L[a + 1]!;
    const uz = L[o + 2]! - L[a + 2]!;
    const vx = L[b]! - L[o]!;
    const vy = L[b + 1]! - L[o + 1]!;
    const vz = L[b + 2]! - L[o + 2]!;
    // Turning to the left is positive about the outward normal.
    const turn =
      (uy * vz - uz * vy) * L[o]! +
      (uz * vx - ux * vz) * L[o + 1]! +
      (ux * vy - uy * vx) * L[o + 2]!;
    const lv = hypot3(vx, vy, vz);
    const k = (2 * turn) / Math.max(1e-30, lu * lv * (lu + lv)) / radius;
    // The outer bank is the right one where the river turns left.
    raw[i] = -k * L[o + LP.width]! * 2.2;
    lu = lv;
  }
  for (let i = 0; i < m; i++) {
    const w = L[i * LP_FIELDS + LP.width]!;
    const c = st(i) - 0.5 * w;
    let sum = 0;
    let wt = 0;
    for (let j = i; j >= 0 && st(j) > c - 1.5 * w; j--) {
      const q = 1 - Math.abs(st(j) - c) / (1.5 * w);
      if (q > 0) {
        sum += q * raw[j]!;
        wt += q;
      }
    }
    for (let j = i + 1; j < m && st(j) < c + 1.5 * w; j++) {
      const q = 1 - Math.abs(st(j) - c) / (1.5 * w);
      if (q > 0) {
        sum += q * raw[j]!;
        wt += q;
      }
    }
    L[i * LP_FIELDS + LP.skew] = wt > 0 ? Math.max(-1, Math.min(1, sum / wt)) : 0;
  }
}

/** Writes a line's segments, with only the points its shape needs. */
export function pushLine(
  pool: SegmentPool,
  L: Float64Array,
  radius: number,
  phase: number,
  flags = 0,
  beyond: LineEnds = [NaN, NaN],
): void {
  pushPoints(pool, { L, keep: neededPoints(L, radius), phase }, flags, beyond, radius);
}

/** The columns of a line that decide which of its points it needs. */
const SHAPE = [LP.x, LP.y, LP.z, LP.width, LP.surf, LP.step, LP.skew, LP.white, LP.type] as const;

/** 1 for each point of a line that its shape needs, both ends among them. */
function neededPoints(L: Float64Array, radius: number): Uint8Array {
  const m = L.length / LP_FIELDS;
  const t = PLAN_TUNING;
  const keep = new Uint8Array(m);
  keep[0] = keep[m - 1] = 1;
  // Every point is read many times over: the nine columns alone lie closer in memory.
  const S = SHAPE.length;
  const P = new Float64Array(m * S);
  for (let q = 0; q < m; q++)
    for (let k = 0; k < S; k++) P[q * S + k] = L[q * LP_FIELDS + SHAPE[k]!]!;
  const { surface, share, longest } = t;
  const [least, most] = t.chordRange;
  const stack = [0, m - 1];
  while (stack.length > 0) {
    const j = stack.pop()!;
    const i = stack.pop()!;
    if (j - i < 2) continue;
    const a = i * S;
    const b = j * S;
    const ax = P[a]!;
    const ay = P[a + 1]!;
    const az = P[a + 2]!;
    const bx = P[b]! - ax;
    const by = P[b + 1]! - ay;
    const bz = P[b + 2]! - az;
    const bb = Math.max(bx * bx + by * by + bz * bz, 1e-30);
    const width = P[a + 3]!;
    const surf = P[a + 4]!;
    const step = P[a + 5]!;
    const skew = P[a + 6]!;
    const white = P[a + 7]!;
    const type = P[a + 8]!;
    const dWidth = P[b + 3]! - width;
    const dSurf = P[b + 4]! - surf;
    const dStep = P[b + 5]! - step;
    const dSkew = P[b + 6]! - skew;
    const dWhite = P[b + 7]! - white;
    let far = -1;
    let worst = 1;
    for (let q = i + 1; q < j; q++) {
      const o = q * S;
      const dx = P[o]! - ax;
      const dy = P[o + 1]! - ay;
      const dz = P[o + 2]! - az;
      const f = Math.min(1, Math.max(0, (dx * bx + dy * by + dz * bz) / bb));
      const w = P[o + 3]!;
      const tol = Math.min(most, Math.max(least, t.chord * w));
      const x = dx - f * bx;
      const y = dy - f * by;
      const z = dz - f * bz;
      let e = Math.max(
        Math.abs(P[o + 4]! - (surf + dSurf * f)) / surface,
        Math.abs(P[o + 5]! - (step + dStep * f)) / surface,
        Math.abs(w - (width + dWidth * f)) / (share * w),
        Math.abs(P[o + 6]! - (skew + dSkew * f)) / 0.3,
        Math.abs(P[o + 7]! - (white + dWhite * f)) / 0.3,
        P[o + 8] !== type ? 2 - Math.abs(f - 0.5) : 0,
      );
      // The exact length only for a point that may be the farthest.
      if (Math.sqrt(x * x + y * y + z * z) * radius > 0.999999 * tol * worst)
        e = Math.max(e, (hypot3(x, y, z) * radius) / tol);
      if (e > worst) {
        worst = e;
        far = q;
      }
    }
    if (far < 0 && Math.sqrt(bb) * radius > longest) far = (i + j) >> 1;
    if (far < 0) continue;
    keep[far] = 1;
    stack.push(i, far, far, j);
  }
  return keep;
}

/** A line with the points it needs marked. */
interface Cut {
  L: Float64Array;
  keep: Uint8Array;
  phase: number;
}

/** The share of a stream reach's slope its neighbor must have for the banks' level to run on past their node. */
const RUN_LIKE = 0.6;

/**
 * How steeply (m/m) a stream falls before its line's first point and past its last, NaN where it
 * runs no farther.
 */
export type LineEnds = readonly [number, number];

/** Writes the segments between the points a line needs. */
function pushPoints(
  pool: SegmentPool,
  { L, keep, phase }: Cut,
  flags = 0,
  beyond: LineEnds = [NaN, NaN],
  radius = 1,
): void {
  const from = pool.all.count;
  let last = 0;
  for (let q = 1; q < keep.length; q++) {
    if (!keep[q]) continue;
    pushSegment(pool, L, last * LP_FIELDS, q * LP_FIELDS, phase, flags);
    last = q;
  }
  if ((flags & EX_FLAGS.stream) !== 0) markRuns(pool, from, beyond, radius);
}

/**
 * Marks the segments of a stream's line, from `from` to the pool's end, whose neighbor falls at
 * least `RUN_LIKE` times as steeply (`EX_FLAGS.runsUp`, `runsDown`). The face of a dam's step, or
 * of a fall, never runs on.
 */
function markRuns(pool: SegmentPool, from: number, beyond: LineEnds, radius: number): void {
  const { count, data: d } = pool.all;
  const falls = [beyond[0]];
  for (let s = from; s < count; s++) {
    const o = s * RIVER_SEGMENT_FIELDS;
    const run = hypot3(d[o + 3]! - d[o]!, d[o + 4]! - d[o + 1]!, d[o + 5]! - d[o + 2]!);
    falls.push((d[o + 10]! - d[o + 11]!) / Math.max(run * radius, 1e-6));
  }
  falls.push(beyond[1]);
  for (let s = from; s < count; s++) {
    const i = s - from + 1;
    const x = s * EXTRA_FIELDS + EX.type;
    const type = pool.extra[x]!;
    if ((type & EX_FLAGS.fall) !== 0) continue;
    const least = RUN_LIKE * falls[i]!;
    const up = falls[i - 1]! >= least ? EX_FLAGS.runsUp : 0;
    const down = falls[i + 1]! >= least ? EX_FLAGS.runsDown : 0;
    pool.extra[x] = type | up | down;
  }
}

function pushSegment(
  pool: SegmentPool,
  L: Float64Array,
  a: number,
  b: number,
  phase: number,
  flags: number,
): void {
  const id = pool.push();
  const d = pool.all.data;
  const o = id * RIVER_SEGMENT_FIELDS;
  for (let k = 0; k < 3; k++) {
    d[o + k] = L[a + k]!;
    d[o + 3 + k] = L[b + k]!;
  }
  d[o + 6] = L[a + LP.width]!;
  d[o + 7] = L[b + LP.width]!;
  d[o + 8] = L[a + LP.surf]!;
  d[o + 9] = L[b + LP.surf]!;
  d[o + 10] = L[a + LP.step]!;
  d[o + 11] = L[b + LP.step]!;
  const e = pool.extra;
  const x = id * EXTRA_FIELDS;
  const mean = (k: number) => 0.5 * (L[a + k]! + L[b + k]!);
  e[x + EX.depthA] = L[a + LP.depth]!;
  e[x + EX.depthB] = L[b + LP.depth]!;
  e[x + EX.leftA] = L[a + LP.left]!;
  e[x + EX.leftB] = L[b + LP.left]!;
  e[x + EX.rightA] = L[a + LP.right]!;
  e[x + EX.rightB] = L[b + LP.right]!;
  e[x + EX.skewA] = L[a + LP.skew]!;
  e[x + EX.skewB] = L[b + LP.skew]!;
  e[x + EX.floorA] = L[a + LP.floor]!;
  e[x + EX.floorB] = L[b + LP.floor]!;
  e[x + EX.wallA] = L[a + LP.wall]!;
  e[x + EX.wallB] = L[b + LP.wall]!;
  e[x + EX.trough] = mean(LP.trough);
  e[x + EX.canyon] = mean(LP.canyon);
  e[x + EX.levee] = mean(LP.levee);
  e[x + EX.braid] = mean(LP.braid);
  e[x + EX.bar] = mean(LP.bar);
  e[x + EX.stationA] = L[a + LP.station]!;
  e[x + EX.stationB] = L[b + LP.station]!;
  e[x + EX.type] = L[a + LP.type]! | flags;
  e[x + EX.whiteA] = L[a + LP.white]!;
  e[x + EX.whiteB] = L[b + LP.white]!;
  e[x + EX.silt] = mean(LP.silt);
  e[x + EX.speed] = mean(LP.speed);
  e[x + EX.terrace] = mean(LP.terrace);
  e[x + EX.phase] = phase;
  e[x + EX.rightFloorA] = L[a + LP.floorRight]!;
  e[x + EX.rightFloorB] = L[b + LP.floorRight]!;
  e[x + EX.flood] = mean(LP.qbf);
  e[x + EX.cut] = mean(LP.cut);
  const lap = Math.floor(L[a + LP.turns]! / PATTERN_PERIOD) * PATTERN_PERIOD;
  e[x + EX.turnsA] = L[a + LP.turns]! - lap;
  e[x + EX.turnsB] = L[b + LP.turns]! - lap;
}

/**
 * An oxbow: the loop's middle part as level, still water, narrowing to its silted ends; null where
 * too little of it is left.
 */
function oxbowLine(
  line: readonly PlanPoint[],
  river: Float64Array,
  radius: number,
): Float64Array | null {
  // The river's surface at the points nearest the two ends of the loop.
  let level = NO_SURFACE;
  let bank = 1;
  for (const p of [line[0]!, line[line.length - 1]!]) {
    let best = Infinity;
    let surf = NO_SURFACE;
    for (let o = 0; o < river.length; o += LP_FIELDS) {
      const d =
        exact.pow(river[o]! - p[0]!, 2) +
        exact.pow(river[o + 1]! - p[1]!, 2) +
        exact.pow(river[o + 2]! - p[2]!, 2);
      if (d < best) {
        best = d;
        surf = river[o + LP.surf]!;
        bank = river[o + LP.left]!;
      }
    }
    level = Math.min(level, surf);
  }
  const s = stationsOf(line, radius);
  const total = s[s.length - 1]!;
  const w0 = line[line.length >> 1]![3]!;
  // The loop's ends silt up first: the lake keeps clear of the river by about two widths.
  const cut = Math.min(2.2 * w0, 0.25 * total);
  const pts: number[] = [];
  for (let i = 0; i < line.length; i++) {
    const e = Math.min(s[i]!, total - s[i]!) - cut;
    if (e < 0) continue;
    const p = line[i]!;
    const q = new Array<number>(LP_FIELDS).fill(0);
    q[0] = p[0]!;
    q[1] = p[1]!;
    q[2] = p[2]!;
    q[LP.width] = Math.max(0.12, exact.pow(Math.min(1, e / (3 * w0)), 0.6)) * 0.75 * p[3]!;
    q[LP.surf] = q[LP.step] = level - 0.15;
    q[LP.depth] = 1.2;
    q[LP.left] = q[LP.right] = Math.max(0.3, 0.7 * bank);
    q[LP.floor] = q[LP.floorRight] = 0.3 * w0;
    q[LP.wall] = 0.05;
    q[LP.station] = s[i]!;
    q[LP.type] = ChannelType.Oxbow;
    q[LP.silt] = 40;
    pts.push(...q);
  }
  return pts.length < 2 * LP_FIELDS ? null : Float64Array.from(pts);
}
