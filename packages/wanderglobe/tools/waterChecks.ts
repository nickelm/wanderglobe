/**
 * The rules no water may break, measured on a real world (tools/waterChecks.preview.ts):
 *
 * - over the whole plan: surfaces along the rivers, the oxbow lakes and the deltas' arms, their
 *   junctions, and lines that cross;
 * - over links of streams spread over the world: their surfaces, and how they meet the next one;
 * - over regions (level-6 tiles) on the CPU twin: water that stands over the ground beside it,
 *   channels without water in them, and the seams between tiles.
 */
import { projectToCubeFace } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import {
  neighborTile,
  tileForDirection,
  tileKey,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { dataTileFor, surfaceSampler } from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import type { TileData } from '../src/world/gpu/tileSynth';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { CHANNEL_SECTION } from '../src/world/water/channelSection';
import { segmentDistance } from '../src/world/water/segmentBins';
import type { StreamNetwork } from '../src/world/water/streams';
import {
  CHANNEL_TYPE_NAMES,
  channelTypeOf,
  EX,
  EX_FLAGS,
  EXTRA_FIELDS,
} from '../src/world/water/types';
import type { WaterIndex } from '../src/world/water/waterIndex';
import type { WaterWorld } from './waterWorld';

const F = RIVER_SEGMENT_FIELDS;

/** A place to look at: where, how bad, what. */
export interface Fault {
  /** Latitude and longitude (degrees), for `waterMap.preview.ts`'s AT. */
  at: string;
  size: number;
  what: string;
}

export const placeOf = (d: Readonly<Vec3d>): string =>
  `${((Math.asin(d.y) * 180) / Math.PI).toFixed(4)},${((Math.atan2(d.x, d.z) * 180) / Math.PI).toFixed(4)}`;

/** The worst `most` of a list that grows. */
class Worst {
  readonly list: Fault[] = [];
  constructor(private readonly most = 12) {}
  add(size: number, at: () => string, what: () => string): void {
    const { list } = this;
    if (list.length >= this.most && list[list.length - 1]!.size >= size) return;
    list.push({ at: at(), size, what: what() });
    list.sort((a, b) => b.size - a.size);
    list.length = Math.min(list.length, this.most);
  }
}

const planOf = (w: WaterWorld): WaterIndex => {
  if (!w.water) throw new Error('The checks need a water plan (WATER=0 has none)');
  return w.water;
};
const streamsOf = (w: WaterWorld): StreamNetwork => {
  const s = planOf(w).source.streams;
  if (!s) throw new Error('The checks need the streams');
  return s;
};

export interface LineChecks {
  lines: number;
  segments: number;
  km: number;
  /** Values that are no number. */
  broken: number;
  /** Steps along a line where the water rises, and the highest (m). */
  climbs: number;
  highestClimb: number;
  /** Neighbors along a line that do not share their joint, in place or in level. */
  gaps: number;
  /**
   * Segments that are no fall and drop more than 4 m, steeper than 1 in 2; but between two stored
   * lakes that touch at different levels, whose water the terrain draws.
   */
  walls: number;
  junctions: number;
  /** Rivers that end lower than the one they join (more than a millimeter), and higher. */
  junctionClimbs: number;
  junctionSteps: number;
  /** Where lines cross: a river itself, two rivers, an arm and any river line or arm. */
  crossings: { itself: number; rivers: number; arms: number };
  faults: Fault[];
}

/** The whole plan's lines. */
export function lineChecks(w: WaterWorld): LineChecks {
  const { plan } = planOf(w);
  const d = plan.pool.all.data;
  const e = plan.pool.extra;
  const R = w.params.radius;
  const worst = new Worst();
  const start = (s: number) => new Vec3d(d[s * F]!, d[s * F + 1]!, d[s * F + 2]!);
  const end = plan.arms[plan.arms.length - 1]!;
  const out: LineChecks = {
    lines: 0,
    segments: end,
    km: 0,
    broken: 0,
    climbs: 0,
    highestClimb: 0,
    gaps: 0,
    walls: 0,
    junctions: 0,
    junctionClimbs: 0,
    junctionSteps: 0,
    crossings: { itself: 0, rivers: 0, arms: 0 },
    faults: worst.list,
  };
  for (let i = 0; i < end * F; i++) if (!Number.isFinite(d[i]!)) out.broken++;
  for (let i = 0; i < end * EXTRA_FIELDS; i++) if (!Number.isFinite(e[i]!)) out.broken++;
  for (const [name, starts] of [
    ['river', plan.lines],
    ['oxbow', plan.oxbows],
    ['arm', plan.arms],
  ] as const)
    for (let k = 0; k + 1 < starts.length; k++) {
      out.lines++;
      for (let s = starts[k]!; s < starts[k + 1]!; s++) {
        const o = s * F;
        const long =
          Math.hypot(d[o + 3]! - d[o]!, d[o + 4]! - d[o + 1]!, d[o + 5]! - d[o + 2]!) * R;
        out.km += long / 1000;
        const drop = d[o + 10]! - d[o + 11]!;
        const type = e[s * EXTRA_FIELDS + EX.type]!;
        if (drop > 4 && drop > 0.5 * long && (type & (EX_FLAGS.fall | EX_FLAGS.drowned)) === 0) {
          out.walls++;
          worst.add(
            drop,
            () => placeOf(start(s)),
            () => `${name} ${k} drops ${drop.toFixed(0)} m in ${long.toFixed(0)} m, segment ${s}`,
          );
        }
        for (const f of [8, 10]) {
          const rise = d[o + f + 1]! - d[o + f]!;
          if (rise > 1e-9) {
            out.climbs++;
            out.highestClimb = Math.max(out.highestClimb, rise);
            worst.add(
              rise,
              () => placeOf(start(s)),
              () => `${name} ${k} climbs`,
            );
          }
          if (s > starts[k]! && d[o + f] !== d[o - F + f + 1]) out.gaps++;
        }
        if (s > starts[k]!)
          for (let i = 0; i < 3; i++)
            if (d[o + i] !== d[o - F + 3 + i]) {
              out.gaps++;
              break;
            }
      }
    }
  w.global.finish.rivers.downstream.forEach((j, k) => {
    if (j < 0 || plan.lines[k + 1]! <= plan.lines[k]!) return;
    out.junctions++;
    const last = (plan.lines[k + 1]! - 1) * F;
    const first = plan.lines[j]! * F;
    const step = d[last + 9]! - d[first + 8]!;
    if (step < -1e-3) out.junctionClimbs++;
    if (step > 1e-3) out.junctionSteps++;
    if (Math.abs(step) > 1e-3)
      worst.add(
        Math.abs(step),
        () => placeOf(start(plan.lines[j]!)),
        () => `river ${k} into ${j}: ${step.toFixed(2)} m`,
      );
  });
  countCrossings(w, out, worst);
  return out;
}

/** Every pair of rivers' and arms' segments that cross, found in cells of the longest segment. */
function countCrossings(w: WaterWorld, out: LineChecks, worst: Worst): void {
  const { plan } = planOf(w);
  const d = plan.pool.all.data;
  const R = w.params.radius;
  const line = new Int32Array(plan.pool.all.count).fill(-1);
  const isArm = (k: number) => k >= plan.lines.length - 1;
  const spans: [number, number][] = [];
  for (const [starts, from] of [
    [plan.lines, 0],
    [plan.arms, plan.lines.length - 1],
  ] as const)
    for (let k = 0; k + 1 < starts.length; k++) {
      line.fill(k + from, starts[k]!, starts[k + 1]!);
      spans.push([starts[k]!, starts[k + 1]!]);
    }
  const size = 450 / R;
  const cells = new Map<number, number[]>();
  const M = 2 ** 17;
  const cellAt = (x: number) => Math.floor(x / size) + 4096;
  const turn = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
    (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const e = new Vec3d();
  const n = new Vec3d();
  for (const [from, to] of spans)
    for (let s = from; s < to; s++) {
      const o = s * F;
      // The cells of the segment's ends and middle hold it: it is shorter than one of them.
      const keys = new Set<number>();
      for (const t of [0, 0.5, 1])
        keys.add(
          (cellAt(d[o]! + (d[o + 3]! - d[o]!) * t) * M +
            cellAt(d[o + 1]! + (d[o + 4]! - d[o + 1]!) * t)) *
            M +
            cellAt(d[o + 2]! + (d[o + 5]! - d[o + 2]!) * t),
        );
      const near = new Set<number>();
      for (const key of keys) {
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        for (const q of list) near.add(q);
        list.push(s);
      }
      if (near.size === 0) continue;
      e.set(d[o + 3]! - d[o]!, d[o + 4]! - d[o + 1]!, d[o + 5]! - d[o + 2]!).normalize();
      n.set(d[o]!, d[o + 1]!, d[o + 2]!).cross(e);
      const x = (q: number) =>
        (d[q]! - d[o]!) * e.x + (d[q + 1]! - d[o + 1]!) * e.y + (d[q + 2]! - d[o + 2]!) * e.z;
      const y = (q: number) =>
        (d[q]! - d[o]!) * n.x + (d[q + 1]! - d[o + 1]!) * n.y + (d[q + 2]! - d[o + 2]!) * n.z;
      const bx = x(o + 3);
      const by = y(o + 3);
      for (const q of near) {
        if (q === s - 1) continue;
        const p = q * F;
        const [cx, cy, dx, dy] = [x(p), y(p), x(p + 3), y(p + 3)];
        const eps = 1e-22;
        if (
          turn(0, 0, bx, by, cx, cy) * turn(0, 0, bx, by, dx, dy) >= -eps * eps ||
          turn(cx, cy, dx, dy, 0, 0) * turn(cx, cy, dx, dy, bx, by) >= -eps * eps
        )
          continue;
        const [a, b] = [line[s]!, line[q]!];
        const kind = a === b ? 'itself' : isArm(a) || isArm(b) ? 'arms' : 'rivers';
        out.crossings[kind]++;
        worst.add(
          0.5 * d[o + 6]!,
          () => placeOf(new Vec3d(d[o]!, d[o + 1]!, d[o + 2]!)),
          () => `crossing (${kind}) of lines ${a} and ${b}`,
        );
      }
    }
}

export interface StreamChecks {
  /** Stream cells of the world, those that hold a dry bed, and the links looked at. */
  cells: number;
  links: number;
  segments: number;
  km: number;
  climbs: number;
  /** Links that do not begin where, and as high as, the ones above them end. */
  gaps: number;
  steps: number;
  /** Segments that drop more than 4 m, steeper than 1 in 1, and the deepest of them. */
  walls: number;
  deepest: number;
  /** Links that end below the water of the river, lake or sea they reach (over 0.05 m), and the deepest. */
  low: number;
  lowest: number;
  /** ...that end over it by more than half a meter: a small fall into the river. */
  high: number;
  /** Links that end nowhere: neither on a stream nor within a river's banks, a lake or the sea. */
  loose: number;
  /** Links that end on the floor of a closed basin, where the world's drainage itself ends. */
  sunk: number;
  faults: Fault[];
}

/** `count` links spread over the world's stream cells, and how each meets what it runs into. */
export function streamChecks(w: WaterWorld, count: number): StreamChecks {
  const water = planOf(w);
  const st = streamsOf(w);
  const R = w.params.radius;
  const { height, n } = w.global;
  const { lakeDepth, receiver } = w.global.finish.drainage;
  const cells: number[] = [];
  st.holds.forEach((h, c) => {
    if (h) cells.push(c);
  });
  const worst = new Worst();
  const out: StreamChecks = {
    cells: cells.length,
    links: 0,
    segments: 0,
    km: 0,
    climbs: 0,
    gaps: 0,
    steps: 0,
    walls: 0,
    deepest: 0,
    low: 0,
    lowest: 0,
    high: 0,
    loose: 0,
    sunk: 0,
    faults: worst.list,
  };
  const step = Math.max(1, cells.length / Math.max(1, count));
  const p = new Vec3d();
  const cell = ((Math.PI / 2) * R) / n;
  for (let i = 0; i < cells.length; i += step) {
    const c = cells[Math.floor(i)]!;
    const [from, to] = st.link(c);
    if (to <= from) continue;
    out.links++;
    out.segments += to - from;
    const r = st.into(c);
    const next = st.holds[r] ? st.link(r) : null;
    // The pool may have grown: read its storage after the last link is built.
    const d = water.plan.pool.all.data;
    for (let s = from; s < to; s++) {
      const o = s * F;
      const long = Math.hypot(d[o + 3]! - d[o]!, d[o + 4]! - d[o + 1]!, d[o + 5]! - d[o + 2]!) * R;
      out.km += long / 1000;
      if (d[o + 9]! > d[o + 8]! + 1e-9) out.climbs++;
      const drop = d[o + 8]! - d[o + 9]!;
      if (drop > 4 && drop > long) {
        out.walls++;
        out.deepest = Math.max(out.deepest, drop);
      }
    }
    const o = (to - 1) * F;
    p.set(d[o + 3]!, d[o + 4]!, d[o + 5]!);
    const own = d[o + 9]!;
    const at = () => placeOf(p);
    if (next && next[1] > next[0]) {
      const q = next[0] * F;
      const off = Math.hypot(d[q]! - p.x, d[q + 1]! - p.y, d[q + 2]! - p.z) * R;
      if (off < 0.02) {
        const rise = d[q + 8]! - own;
        if (Math.abs(rise) > 1e-3) out.steps++;
        if (rise > 0.05)
          worst.add(rise, at, () => `stream ${c} ends ${rise.toFixed(2)} m under the next`);
        continue;
      }
    }
    // Not on the next link: on a river or a stream it met, in a lake or in the sea.
    let river = NaN;
    let past = Infinity;
    const nearest = (ids: readonly number[]) => {
      const data = water.plan.pool.all.data;
      for (const s of ids) {
        if (s >= from && s < to) continue;
        const x =
          segmentDistance(data, s, p, R) - 0.5 * Math.max(data[s * F + 6]!, data[s * F + 7]!);
        if (x >= past) continue;
        past = x;
        river = levelOn(data, s, p);
      }
    };
    const tile = tileForDirection(p, 10);
    nearest(water.forTile(tile, 700, R));
    if (past > 0) nearest(st.near(tile, 60));
    const level =
      past < 2 ? river : lakeDepth[r]! > 0 ? height[r]! + lakeDepth[r]! : height[r]! <= 0 ? 0 : NaN;
    if (Number.isNaN(level) && receiver[r]! < 0) {
      out.sunk++;
      continue;
    }
    if (Number.isNaN(level)) {
      out.loose++;
      worst.add(
        past > cell ? 1000 : past,
        at,
        () => `stream ${c} ends ${past.toFixed(0)} m from any water`,
      );
      continue;
    }
    if (own < level - 0.05) {
      out.low++;
      out.lowest = Math.max(out.lowest, level - own);
      worst.add(
        level - own,
        at,
        () => `stream ${c} ends ${(level - own).toFixed(2)} m under its receiver`,
      );
    }
    if (own > level + 0.5) out.high++;
  }
  return out;
}

/** The surface of segment `s` abreast of `p` (m). */
function levelOn(d: Float64Array, s: number, p: Readonly<Vec3d>): number {
  const o = s * F;
  const bx = d[o + 3]! - d[o]!;
  const by = d[o + 4]! - d[o + 1]!;
  const bz = d[o + 5]! - d[o + 2]!;
  const t = Math.min(
    1,
    Math.max(
      0,
      ((p.x - d[o]!) * bx + (p.y - d[o + 1]!) * by + (p.z - d[o + 2]!) * bz) /
        Math.max(1e-30, bx * bx + by * by + bz * bz),
    ),
  );
  return d[o + 10]! + (d[o + 11]! - d[o + 10]!) * t;
}

export type Country = 'wet' | 'dry' | 'glacial' | 'delta' | 'lake' | 'steep';

export interface Region {
  key: TileKey;
  country: Country;
}

/** `count` level-6 tiles, in turn from each kind of country, drawn from the seed. */
export function chooseRegions(w: WaterWorld, count: number): Region[] {
  const { plan } = planOf(w);
  const { height, n } = w.global;
  const { lakeDepth } = w.global.finish.drainage;
  const { arid, ice, slope } = plan.fields;
  const side = 1 << 6;
  const per = n / side;
  const kinds = new Map<Country, TileKey[]>(
    (['wet', 'dry', 'glacial', 'delta', 'lake', 'steep'] as const).map((k) => [k, []]),
  );
  const deltas = new Set(
    plan.features
      .filter((f) => f.kind === 'delta')
      .map((f) => tileKeyString(tileForDirection(new Vec3d(f.x, f.y, f.z), 6))),
  );
  for (let face = 0; face < 6; face++)
    for (let y = 0; y < side; y++)
      for (let x = 0; x < side; x++) {
        const key = tileKey(face as TileKey['face'], 6, x, y);
        const sum = { land: 0, lake: 0, arid: 0, ice: 0, slope: 0 };
        for (let j = 0; j < per; j++)
          for (let i = 0; i < per; i++) {
            const c = (face * n + y * per + j) * n + x * per + i;
            if (height[c]! <= 0) continue;
            sum.land++;
            sum.lake += lakeDepth[c]! > 0 ? 1 : 0;
            sum.arid += arid[c]!;
            sum.ice += ice[c]!;
            sum.slope += slope[c]!;
          }
        const cells = per * per;
        if (deltas.has(tileKeyString(key))) kinds.get('delta')!.push(key);
        if (sum.land < 0.6 * cells) continue;
        const mean = (v: number) => v / sum.land;
        if (sum.lake > 0.15 * cells && sum.lake < 0.7 * cells) kinds.get('lake')!.push(key);
        if (mean(sum.arid) > 0.6) kinds.get('dry')!.push(key);
        else if (mean(sum.ice) > 0.5) kinds.get('glacial')!.push(key);
        else if (mean(sum.slope) > 0.06) kinds.get('steep')!.push(key);
        else if (mean(sum.arid) < 0.2) kinds.get('wet')!.push(key);
      }
  const random = rng(w.params.seed, 'water-checks');
  const out: Region[] = [];
  const lists = [...kinds].filter(([, l]) => l.length > 0);
  for (let i = 0; i < count; i++) {
    const [country, list] = lists[i % lists.length]!;
    const key = random.pick(list);
    if (!out.some((r) => tileKeyString(r.key) === tileKeyString(key))) out.push({ key, country });
  }
  return out;
}

/** Shares of the stations at fault, of rivers and of streams, and what the seams and times are. */
export interface RegionChecks {
  regions: number;
  stations: { rivers: number; streams: number };
  /** Stations with ground over the water all across the channel. */
  buried: { rivers: number; streams: number };
  /** Bank points a few meters past the edge that lie more than 0.3 m under the water, by station. */
  floating: { rivers: number; streams: number };
  /** Stations whose ground 40 m past a bank lies more than 0.3 m under the water. */
  perched: { rivers: number; streams: number };
  /**
   * Stations whose water stands more than 5 m over the kernel's ground before any water, on land
   * the kernel had to raise: the plan reads that ground at 384 m, the tiles draw it at 48 m.
   */
  embanked: { rivers: number; streams: number };
  seams: {
    /** Shared samples of neighboring data tiles, those that differ, and by how much at most (m). */
    data: { samples: number; apart: number; most: number; lake: number };
    /** Shared vertices of neighboring mesh tiles of levels 7 to 12, and their rivers' levels. */
    mesh: { samples: number; apart: number; most: number; water: number };
  };
  /** Per region (ms), median and greatest: time computed on the CPU; `tile` a tile's on the clock. */
  ms: Record<'streams' | 'block' | 'pools' | 'sections' | 'tile', [number, number]>;
  faults: Fault[];
}

const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? NaN;

export interface RegionOptions {
  /** Stations on rivers and on streams per region. */
  rivers?: number;
  streams?: number;
}

export async function regionChecks(
  w: WaterWorld,
  regions: readonly Region[],
  o: RegionOptions = {},
): Promise<RegionChecks> {
  const water = planOf(w);
  const R = w.params.radius;
  const buriedWorst = new Worst(6);
  const floatWorst = new Worst(6);
  const perchWorst = new Worst(6);
  const seamWorst = new Worst(6);
  const none = () => ({ rivers: 0, streams: 0 });
  const out: RegionChecks = {
    regions: regions.length,
    stations: none(),
    buried: none(),
    floating: none(),
    perched: none(),
    embanked: none(),
    seams: {
      data: { samples: 0, apart: 0, most: 0, lake: 0 },
      mesh: { samples: 0, apart: 0, most: 0, water: 0 },
    },
    ms: { streams: [0, 0], block: [0, 0], pools: [0, 0], sections: [0, 0], tile: [0, 0] },
    faults: [],
  };
  const times = { streams: [], block: [], pools: [], sections: [], tile: [] } as Record<
    keyof RegionChecks['ms'],
    number[]
  >;
  const detail = new Noise3(rng(w.params.seed, 'render-detail'));
  const opts = {
    radius: R,
    reliefScale: w.params.reliefScale,
    mode: 'height',
    detail,
    edits: w.edits,
  } as MeshOptions;
  water.tiles.records(tileKey(0, 6, 0, 0));
  for (const { key, country } of regions) {
    // The times, each part alone, before anything else asks for this region.
    const lap = <T>(name: keyof RegionChecks['ms'], f: () => T): T => {
      const t0 = cpuTime();
      const r = f();
      times[name].push(cpuTime() - t0);
      return r;
    };
    lap('streams', () => water.source.forTile(key, STREAM_REACH));
    lap('block', () => water.tiles.block(key, 0));
    lap('pools', () => water.pools?.block(key));
    lap('sections', () => {
      for (let y = 0; y < 8; y++)
        for (let x = 0; x < 8; x++)
          w.edits.tileLists(tileKey(key.face, 9, key.x * 8 + x, key.y * 8 + y));
    });
    const around = [key, neighborTile(key, 1, 0), neighborTile(key, 0, 1)];
    const t0 = performance.now();
    const tiles = await w.synth.generate(around);
    times.tile.push((performance.now() - t0) / around.length);
    for (const [side, other] of [
      ['x', tiles[1]!],
      ['y', tiles[2]!],
    ] as const)
      dataSeam(tiles[0]!, other, side, out.seams.data, seamWorst);
    // The twin over what the stations read.
    const list = stationsIn(w, key, o.rivers ?? 24, o.streams ?? 24);
    const [bare] = await w.synth.bare([key]);
    const place = (s: ChannelStation, x: number) =>
      s.c
        .clone()
        .addScaled(s.n, x / R)
        .normalize();
    await w.twin.load(list.flatMap((s) => [s.c, place(s, s.hw + 60), place(s, -s.hw - 60)]));
    for (const s of list) {
      const kind = s.stream ? 'streams' : 'rivers';
      out.stations[kind]++;
      if (tileHeight(bare!, s.c) < s.level - 5) out.embanked[kind]++;
      const at = () => placeOf(s.c);
      const what = (fault: string) => () =>
        `${fault}: ${country} ${s.stream ? 'stream' : 'river'} ${CHANNEL_TYPE_NAMES[s.type]}, ${(2 * s.hw).toFixed(1)} m wide, water ${s.level.toFixed(1)} m, segment ${s.seg}`;
      // Water somewhere across the channel?
      let over = Infinity;
      for (let i = -6; i <= 6; i++) {
        const g = w.twin.final(place(s, (i / 6) * 0.8 * s.hw));
        const level = w.twin.river > -1e20 ? w.twin.river : s.level;
        over = Math.min(over, g - level);
      }
      if (over > 0) {
        out.buried[kind]++;
        buriedWorst.add(over, at, what(`buried by ${over.toFixed(2)} m`));
      }
      let deep = 0;
      let far = 0;
      for (const side of [-1, 1])
        for (const past of [2, 5, 10, 40]) {
          const q = place(s, side * (1.16 * s.hw + past));
          const g = w.twin.final(q);
          // Other water, or the sea, lies there.
          if (g <= 0 || (w.twin.river > -1e20 && g < w.twin.river) || w.twin.lake(q) > g) continue;
          const under = s.level - g;
          if (past < 40) deep = Math.max(deep, under);
          else far = Math.max(far, under);
        }
      if (deep > 0.3) {
        out.floating[kind]++;
        floatWorst.add(deep, at, what(`floats by ${deep.toFixed(2)} m`));
      }
      if (far > 0.3) {
        out.perched[kind]++;
        perchWorst.add(far, at, what(`perched by ${far.toFixed(2)} m`));
      }
    }
    // The meshes' seams, under two stations of a river and two of streams.
    const byData = new Map(tiles.map((t) => [tileKeyString(t.key), t]));
    const picks = [
      ...list.filter((s) => !s.stream).slice(0, 2),
      ...list.filter((s) => s.stream).slice(0, 2),
    ];
    for (const s of picks)
      for (let level = CHANNEL_SECTION.minLevel; level <= 12; level++) {
        const a = tileForDirection(s.c, level);
        for (const [dx, dy] of [
          [1, 0],
          [0, 1],
        ] as const) {
          const b = neighborTile(a, dx, dy);
          const [da, db] = [a, b].map((t) => byData.get(tileKeyString(dataTileFor(t))));
          if (da && db) meshSeam(a, b, da, db, opts, out.seams.mesh, seamWorst);
        }
      }
  }
  for (const k of Object.keys(times) as (keyof typeof times)[])
    out.ms[k] = [median(times[k]), Math.max(...times[k])];
  out.faults = [...buriedWorst.list, ...floatWorst.list, ...perchWorst.list, ...seamWorst.list];
  return out;
}

export interface LakeChecks {
  tiles: number;
  /** River the plan leaves to a lake or the sea (km), and what of it lies on dry ground. */
  km: number;
  dry: number;
  faults: Fault[];
}

/**
 * Rivers that vanish: where the plan says a lake or the sea holds the water, it cuts no channel and
 * draws no river, so the ground there has to lie under that water.
 */
export async function lakeChecks(w: WaterWorld, count: number): Promise<LakeChecks> {
  const water = planOf(w);
  const R = w.params.radius;
  const d = water.segments.data;
  const { extra } = water.source;
  const byTile = new Map<string, number[]>();
  const middle = (s: number) =>
    new Vec3d(
      d[s * F]! + d[s * F + 3]!,
      d[s * F + 1]! + d[s * F + 4]!,
      d[s * F + 2]! + d[s * F + 5]!,
    ).normalize();
  for (let s = 0; s < water.segments.count; s++) {
    if ((extra[s * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned) === 0) continue;
    const k = tileKeyString(tileForDirection(middle(s), 6));
    const l = byTile.get(k);
    if (l) l.push(s);
    else byTile.set(k, [s]);
  }
  const random = rng(w.params.seed, 'lake-checks');
  const keys = [...byTile.keys()].sort();
  const worst = new Worst(6);
  const out: LakeChecks = { tiles: 0, km: 0, dry: 0, faults: worst.list };
  while (out.tiles < count && keys.length > 0) {
    const [k] = keys.splice(random.int(keys.length), 1);
    const list = byTile.get(k!)!;
    await w.twin.load(list.map(middle));
    out.tiles++;
    for (const s of list) {
      const p = middle(s);
      const km =
        (Math.hypot(
          d[s * F + 3]! - d[s * F]!,
          d[s * F + 4]! - d[s * F + 1]!,
          d[s * F + 5]! - d[s * F + 2]!,
        ) *
          R) /
        1000;
      out.km += km;
      const g = w.twin.final(p);
      const level = Math.max(0, w.twin.lake(p), w.twin.river);
      if (g <= level) continue;
      out.dry += km;
      worst.add(
        g - level,
        () => placeOf(p),
        () => `no river: the ground stands ${(g - level).toFixed(2)} m over the lake, segment ${s}`,
      );
    }
  }
  return out;
}

/** What this process has computed so far (ms): a machine that other work shares does not add to it. */
const cpuTime = (): number => {
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
};

/** How far the streams' valleys reach: what a tile asks round itself. */
const STREAM_REACH = 640;

export interface ChannelStation {
  seg: number;
  stream: boolean;
  type: number;
  c: Vec3d;
  /** Unit normal in the ground, to the left. */
  n: Vec3d;
  hw: number;
  level: number;
}

/** Stations in the middle of segments spread over a tile's rivers and streams with water in them. */
export function stationsIn(
  w: WaterWorld,
  key: TileKey,
  rivers: number,
  streams: number,
): ChannelStation[] {
  const { source } = planOf(w);
  const ids = source.forTile(key, 0);
  const d = source.segments.data;
  const e = source.extra;
  const own = { rivers: [] as ChannelStation[], streams: [] as ChannelStation[] };
  for (const s of ids) {
    const x = s * F;
    const word = e[s * EXTRA_FIELDS + EX.type]!;
    if ((word & (EX_FLAGS.drowned | EX_FLAGS.dry | EX_FLAGS.foot | EX_FLAGS.fall)) !== 0) continue;
    const a = new Vec3d(d[x]!, d[x + 1]!, d[x + 2]!);
    const ab = new Vec3d(d[x + 3]! - a.x, d[x + 4]! - a.y, d[x + 5]! - a.z);
    const c = a.clone().addScaled(ab, 0.5).normalize();
    if (tileKeyString(tileForDirection(c, 6)) !== tileKeyString(key)) continue;
    const level = 0.5 * (d[x + 10]! + d[x + 11]!);
    // At the sea's level the channel is the sea's.
    if (level < 0.3) continue;
    const stream = (word & EX_FLAGS.stream) !== 0;
    own[stream ? 'streams' : 'rivers'].push({
      seg: s,
      stream,
      type: channelTypeOf(word),
      c,
      n: c.clone().cross(ab).normalize(),
      hw: 0.25 * (d[x + 6]! + d[x + 7]!),
      level,
    });
  }
  const spread = (list: ChannelStation[], count: number) => {
    const step = Math.max(1, list.length / count);
    const out: ChannelStation[] = [];
    for (let i = 0.5 * step; i < list.length; i += step) out.push(list[Math.floor(i)]!);
    return out;
  };
  return [...spread(own.rivers, rivers), ...spread(own.streams, streams)];
}

/** A data tile's height at `d`, between its samples. */
function tileHeight(t: Pick<TileData, 'key' | 'height'>, d: Readonly<Vec3d>): number {
  const { u, v } = projectToCubeFace(d, t.key.face);
  const m = TILE_TEXELS * (1 << t.key.level);
  const x = u * m - t.key.x * TILE_TEXELS;
  const y = v * m - t.key.y * TILE_TEXELS;
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const h = (a: number, b: number) => t.height[tileSampleIndex(i + a, j + b)]!;
  const row = (b: number) => h(0, b) + (h(1, b) - h(0, b)) * (x - i);
  return row(0) + (row(1) - row(0)) * (y - j);
}

/** The shared samples of a data tile and its neighbor past its right (`x`) or lower (`y`) edge. */
function dataSeam(
  a: TileData,
  b: TileData,
  side: 'x' | 'y',
  out: RegionChecks['seams']['data'],
  worst: Worst,
): void {
  const n = TILE_TEXELS;
  const p = new Vec3d();
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const m = n * (1 << b.key.level);
  for (let i = 0; i <= n; i++) {
    const [sx, sy] = side === 'x' ? [n, i] : [i, n];
    tileSampleDirection(a.key, sx, sy, p);
    // Past a face's edge the neighbor names the sample otherwise: found by its place.
    let [tx, ty] = side === 'x' ? [0, i] : [i, 0];
    if (a.key.face !== b.key.face) {
      projectToCubeFace(p, b.key.face, uv);
      tx = Math.round(uv.u * m - b.key.x * n);
      ty = Math.round(uv.v * m - b.key.y * n);
      if (tx < 0 || ty < 0 || tx > n || ty > n) continue;
    }
    const [ia, ib] = [tileSampleIndex(sx, sy), tileSampleIndex(tx, ty)];
    const gap = Math.abs(a.height[ia]! - b.height[ib]!);
    out.samples++;
    if (gap > 0) out.apart++;
    if (gap > out.most) out.most = gap;
    if (gap > 1e-3)
      worst.add(
        gap,
        () => placeOf(p),
        () => `data seam ${tileKeyString(a.key)}: ${gap.toFixed(3)} m`,
      );
    if (a.lake[ia] !== b.lake[ib]) {
      const lake = Math.abs(a.lake[ia]! - b.lake[ib]!);
      if (lake < 1e4) out.lake = Math.max(out.lake, lake);
    }
  }
}

/** The shared vertices of two mesh tiles on one level: their heights and their rivers' levels. */
function meshSeam(
  a: TileKey,
  b: TileKey,
  da: TileData,
  db: TileData,
  opts: MeshOptions,
  out: RegionChecks['seams']['mesh'],
  worst: Worst,
): void {
  if (a.face !== b.face) return;
  const [sa, sb] = [surfaceSampler(a, a.level, da, opts), surfaceSampler(b, b.level, db, opts)];
  const n = TILE_TEXELS;
  const p = new Vec3d();
  const right = b.x !== a.x;
  for (let i = 0; i <= n; i += 4) {
    const [sx, sy] = right ? [n, i] : [i, n];
    const [tx, ty] = right ? [0, i] : [i, 0];
    tileSampleDirection(a, sx, sy, p);
    const ha = sa(sx, sy, p);
    const wa = sa.river();
    const hb = sb(tx, ty, p);
    const wb = sb.river();
    const gap = Math.abs(ha - hb);
    out.samples++;
    if (gap > 0) out.apart++;
    out.most = Math.max(out.most, gap);
    if (wa !== wb) {
      const water = wa < -1e20 || wb < -1e20 ? 1e3 : Math.abs(wa - wb);
      out.water = Math.max(out.water, water);
      worst.add(
        water,
        () => placeOf(p),
        () => `river levels on the seam of ${tileKeyString(a)}`,
      );
    }
    if (gap > 1e-3)
      worst.add(
        gap,
        () => placeOf(p),
        () => `mesh seam ${tileKeyString(a)}: ${gap.toFixed(3)} m`,
      );
  }
}

/**
 * What a region (a level-6 tile, 12 km across) may cost the CPU (ms, the median): the links of its
 * streams, its block for the kernel, its pools, and the lists of its 64 level-9 tiles' sections.
 */
export const REGION_BUDGET = { streams: 200, block: 15, pools: 5, sections: 25 };
