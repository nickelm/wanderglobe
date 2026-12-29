/**
 * The water as the tile kernel reads it: per tile, the reaches that shape its ground, in records
 * simplified to the tile's texel, with a table that names for each part of the tile the reaches in
 * range. The kernel (`tileWaterWgsl`) carves the valleys at the scale a tile resolves (48 m at the
 * finest); the channel itself, its bed and its banks are the edit stack's (`channelSection.ts`).
 *
 * A record is made once per line and level, not per tile, and has no effect beyond its own
 * `reach`: two tiles that share samples compute them from equal records, to the last bit.
 */
import * as exact from '../../core/exact';
import {
  texelSizeAtLevel,
  tileKeyString,
  tileSampleDirection,
  TILE_STRIDE,
} from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { Coast } from './coast';
import { FORM_FAN, FORM_STRIP } from './forms';
import type { Fan, WaterForm } from './forms';
import type { SegmentPool } from './pool';
import type { WaterPlan } from './plan';
import type { WaterPools } from './pools';
import { segmentDistance, SegmentBins, tileCap } from './segmentBins';
import { STREAM_TUNING } from './streams';
import { ChannelType, EX, EX_FLAGS, EXTRA_FIELDS } from './types';

/** Words of a record. The first six are the ends' directions, as in `RiverSegments`. */
export const WR = {
  halfA: 6,
  halfB: 7,
  surfA: 8,
  surfB: 9,
  bankA: 10,
  bankB: 11,
  leftA: 12,
  leftB: 13,
  rightA: 14,
  rightB: 15,
  wallA: 16,
  wallB: 17,
  trough: 18,
  canyon: 19,
  terrace: 20,
  /** A river's levee (m); 1 where a stream begins; how fertile a strip is. */
  levee: 21,
  cut: 22,
  reach: 23,
  /** 0 a river, 1 a stream, 2 a still oxbow; from 3 on a form (`forms.ts`). */
  kind: 24,
  phase: 25,
  braid: 26,
  /** 1 a dry bed. */
  dry: 27,
} as const;
export const WATER_RECORD = 28;

export const TILE_WATER = {
  /** The most a valley reaches past its river (m): the river index's reach. */
  reach: 2400,
  streamReach: 640,
  /** Chord, width and surface tolerances of the simplification, in texels. */
  chord: 0.2,
  width: 0.3,
  surface: 0.02,
  /** Bins per tile side, and the longest run of segments one record may replace. */
  bins: 16,
  run: 24,
  /** Rise of the valley's wall (m) its reach allows for, plus three times its cut. */
  wallRise: 110,
  streamWallRise: 26,
};

/** What records are appended to: a list, or `Words`. */
interface WordSink {
  push(...words: number[]): unknown;
}

/**
 * Words appended in blocks of single floats. A level's records are some millions of words, for which
 * a growing list of doubles held up to five times the memory of the array made from it.
 */
class Words implements WordSink {
  length = 0;
  private readonly blocks: Float32Array[] = [];
  private at = 0;

  push(...words: number[]): void {
    let block = this.blocks[this.blocks.length - 1];
    if (!block || this.at + words.length > block.length) {
      if (block) this.blocks[this.blocks.length - 1] = block.subarray(0, this.at);
      this.blocks.push((block = new Float32Array(Math.max(1 << 16, words.length))));
      this.at = 0;
    }
    block.set(words, this.at);
    this.at += words.length;
    this.length += words.length;
  }

  toArray(): Float32Array {
    const out = new Float32Array(this.length);
    let o = 0;
    this.blocks.forEach((b, i) => {
      const part = i === this.blocks.length - 1 ? b.subarray(0, this.at) : b;
      out.set(part, o);
      o += part.length;
    });
    return out;
  }
}

/** Appends the records of the segments [from, to), a connected line, to `out`. */
export function lineRecords(
  pool: SegmentPool,
  from: number,
  to: number,
  texel: number,
  radius: number,
  out: WordSink,
): void {
  const d = pool.all.data;
  const e = pool.extra;
  const F = RIVER_SEGMENT_FIELDS;
  const t = TILE_WATER;
  let i = from;
  while (i < to) {
    const drowned = (e[i * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned) !== 0;
    let j = i;
    // The longest run whose inner points keep within the tolerances of its chord.
    const fits = (end: number): boolean => {
      const a = i * F;
      const b = end * F;
      const bx = d[b + 3]! - d[a]!;
      const by = d[b + 4]! - d[a + 1]!;
      const bz = d[b + 5]! - d[a + 2]!;
      const bb = Math.max(1e-30, bx * bx + by * by + bz * bz);
      for (let s = i; s < end; s++) {
        const o = s * F;
        const dx = d[o + 3]! - d[a]!;
        const dy = d[o + 4]! - d[a + 1]!;
        const dz = d[o + 5]! - d[a + 2]!;
        const f = Math.min(1, Math.max(0, (dx * bx + dy * by + dz * bz) / bb));
        if (exact.hypot(dx - f * bx, dy - f * by, dz - f * bz) * radius > t.chord * texel)
          return false;
        if (Math.abs(d[o + 7]! - d[a + 6]! - (d[b + 7]! - d[a + 6]!) * f) > t.width * texel)
          return false;
        if (Math.abs(d[o + 9]! - d[a + 8]! - (d[b + 9]! - d[a + 8]!) * f) > t.surface * texel)
          return false;
      }
      return true;
    };
    while (
      j + 1 < to &&
      j + 1 - i < t.run &&
      ((e[(j + 1) * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned) !== 0) === drowned &&
      fits(j + 1)
    )
      j++;
    if (!drowned) pushRecord(d, e, i, j, out);
    i = j + 1;
  }
}

function pushRecord(d: Float64Array, e: Float32Array, i: number, j: number, out: WordSink): void {
  const F = RIVER_SEGMENT_FIELDS;
  const a = i * F;
  const b = j * F;
  const x = i * EXTRA_FIELDS;
  const y = j * EXTRA_FIELDS;
  const mean = (k: number) => 0.5 * (e[x + k]! + e[y + k]!);
  const type = e[x + EX.type]!;
  const stream = (type & EX_FLAGS.stream) !== 0;
  const oxbow = (type & 15) === ChannelType.Oxbow;
  const t = TILE_WATER;
  const cut = mean(EX.cut);
  const wall = Math.min(e[x + EX.wallA]!, e[y + EX.wallB]!);
  const floor = Math.max(
    e[x + EX.floorA]!,
    e[y + EX.floorB]!,
    e[x + EX.rightFloorA]!,
    e[y + EX.rightFloorB]!,
  );
  const half = 0.5 * Math.max(d[a + 6]!, d[b + 7]!);
  const rise = (stream ? t.streamWallRise : t.wallRise) + 3 * cut;
  // The floor's edge wanders by up to a third (tileWaterWgsl).
  // A stream's hollow draws the ground's own relief down over its whole reach.
  const reach = Math.min(
    stream ? t.streamReach : t.reach,
    (stream ? 0.4 * t.streamReach : 0) +
      half +
      1.34 * floor +
      80 +
      (oxbow ? 60 : rise / Math.max(wall, 0.04)),
  );
  out.push(
    d[a]!,
    d[a + 1]!,
    d[a + 2]!,
    d[b + 3]!,
    d[b + 4]!,
    d[b + 5]!,
    0.5 * d[a + 6]!,
    0.5 * d[b + 7]!,
    d[a + 8]!,
    d[b + 9]!,
    0.5 * (e[x + EX.leftA]! + e[x + EX.rightA]!),
    0.5 * (e[y + EX.leftB]! + e[y + EX.rightB]!),
    e[x + EX.floorA]!,
    e[y + EX.floorB]!,
    e[x + EX.rightFloorA]!,
    e[y + EX.rightFloorB]!,
    e[x + EX.wallA]!,
    e[y + EX.wallB]!,
    mean(EX.trough),
    mean(EX.canyon),
    mean(EX.terrace),
    mean(EX.levee),
    cut,
    reach,
    oxbow ? 2 : stream ? 1 : 0,
    e[x + EX.phase]!,
    mean(EX.braid),
    (type & EX_FLAGS.dry) !== 0 ? 1 : 0,
  );
}

/** Appends a form's record (`forms.ts`): the words it needs of a reach's. */
export function formRecord(f: WaterForm, phase: number, radius: number, out: WordSink): void {
  const r = new Array<number>(WATER_RECORD).fill(0);
  r.splice(0, 6, f.a.x, f.a.y, f.a.z, f.b.x, f.b.y, f.b.z);
  r[WR.surfA] = f.levelA;
  r[WR.surfB] = f.levelB;
  r[WR.phase] = phase;
  if (f.kind === 'strip') {
    r[WR.kind] = FORM_STRIP;
    r[WR.halfA] = f.halfA;
    r[WR.halfB] = f.halfB;
    r[WR.wallA] = f.slope;
    r[WR.levee] = f.fertile;
    r[WR.reach] = Math.min(
      TILE_WATER.reach,
      1.35 * Math.max(f.halfA, f.halfB) +
        40 +
        (Math.max(f.levelA, f.levelB, 0) + 45) / Math.max(0.01, f.slope),
    );
  } else {
    r[WR.kind] = FORM_FAN;
    const l = f.a.distanceTo(f.b) * radius;
    r[WR.halfA] = l;
    r[WR.reach] = Math.min(TILE_WATER.reach, 1.9 * l);
  }
  out.push(...r);
}

interface LevelRecords {
  data: Float32Array;
  bins: SegmentBins;
}

/** Links of streams near a tile: the segments of each, by the pool's ids. */
export interface StreamLinks {
  cellsNear(k: TileKey, margin: number): number[];
  link(c: number): [number, number];
  /** Whether the stream of cell `c` begins there. */
  springs(c: number): boolean;
  /** The fans of the streams. */
  readonly fans: readonly Fan[];
}

export class TileWater {
  private readonly levels = new Map<number, LevelRecords>();
  private readonly links = new Map<number, Float32Array>();
  /** Times of the parts, summed (ms), and the records given out. */
  readonly stats = { ms: 0, tiles: 0, records: 0 };
  /** The ponds, crater lakes and hot springs (`pools.ts`), or null for none. */
  pools: WaterPools | null = null;

  constructor(
    private readonly plan: WaterPlan,
    private readonly streams: StreamLinks | null,
    private readonly radius: number,
  ) {}

  /** The sea at the coasts, whose tide the kernel lays the foreshores by. */
  get coast(): Coast {
    return this.plan.coast;
  }

  private level(level: number): LevelRecords {
    const known = this.levels.get(level);
    if (known) return known;
    const { plan, radius } = this;
    const texel = texelSizeAtLevel(level, radius);
    const out = new Words();
    for (const starts of [plan.lines, plan.oxbows, plan.arms])
      for (let k = 0; k + 1 < starts.length; k++)
        lineRecords(plan.pool, starts[k]!, starts[k + 1]!, texel, radius, out);
    plan.forms.forEach((f, i) => formRecord(f, (i * 0.37) % 1, radius, out));
    this.streams?.fans.forEach((f, i) => formRecord(f, (i * 0.61) % 1, radius, out));
    const data = out.toArray();
    const made = {
      data,
      bins: new SegmentBins(
        {
          count: out.length / WATER_RECORD,
          data: data as unknown as Float64Array,
          fields: WATER_RECORD,
        },
        radius,
      ),
    };
    this.levels.set(level, made);
    return made;
  }

  /** The records of stream link `c`, built with the link on first need. */
  private linkRecords(streams: StreamLinks, c: number): Float32Array {
    let recs = this.links.get(c);
    if (!recs) {
      const [from, to] = streams.link(c);
      const out: number[] = [];
      lineRecords(this.plan.pool, from, to, texelSizeAtLevel(6, this.radius), this.radius, out);
      recs = Float32Array.from(out);
      if (recs.length > 0 && streams.springs(c)) recs[WR.levee] = 1;
      this.links.set(c, recs);
    }
    return recs;
  }

  /**
   * Lets the streams' records go, with the links they were made from (`StreamNetwork.forget`), but
   * for the latest `keep` bytes: a record names no segment, and the next tile over the same land
   * takes it as it is, where to build the link again costs 0.4 ms.
   */
  forget(keep = 0): void {
    let bytes = 0;
    for (const r of this.links.values()) bytes += r.byteLength;
    for (const [c, r] of this.links) {
      if (bytes <= keep) break;
      bytes -= r.byteLength;
      this.links.delete(c);
    }
    this.lacking.clear();
  }

  /** The stream links tiles asked for with `prepare` still lack. */
  private readonly lacking = new Map<string, number[]>();

  /**
   * Builds the streams tile `k` needs, at least one and then until the clock (`performance.now()`)
   * stands at `until`; true once none is missing. A tile over new land needs a hundred links, tens
   * of milliseconds: a renderer spreads them over its frames before it asks for the tile.
   */
  prepare(k: TileKey, until: number): boolean {
    const { streams } = this;
    if (!streams || k.level < STREAM_TUNING.level) return true;
    const key = tileKeyString(k);
    let left = this.lacking.get(key);
    if (!left) {
      left = streams.cellsNear(k, TILE_WATER.streamReach).filter((c) => !this.links.has(c));
      if (left.length === 0) return true;
      // Tiles the camera left before their streams were made.
      if (this.lacking.size > 64) this.lacking.clear();
      this.lacking.set(key, left);
    }
    do this.linkRecords(streams, left.pop()!);
    while (left.length > 0 && performance.now() < until);
    if (left.length > 0) return false;
    this.lacking.delete(key);
    return true;
  }

  /** The records that reach tile `k`, one after another; `streams` false leaves the streams out. */
  records(k: TileKey, streams = true): Float32Array {
    const R = this.radius;
    const { data, bins } = this.level(k.level);
    const cap = tileCap(k);
    const span = exact.sin(Math.min(1.5, cap.angle)) * R;
    const parts: Float32Array[] = [];
    const take = (src: Float32Array, i: number) => {
      const reach = src[i * WATER_RECORD + WR.reach]!;
      if (segmentDistance(src, i, cap.center, R, WATER_RECORD) <= span + reach + 5)
        parts.push(src.subarray(i * WATER_RECORD, (i + 1) * WATER_RECORD));
    };
    for (const i of bins.nearCap(cap, TILE_WATER.reach, k)) take(data, i);
    if (streams && this.streams && k.level >= STREAM_TUNING.level) {
      for (const c of this.streams.cellsNear(k, TILE_WATER.streamReach)) {
        const recs = this.linkRecords(this.streams, c);
        for (let i = 0; i < recs.length / WATER_RECORD; i++) take(recs, i);
      }
    }
    const out = new Float32Array(parts.length * WATER_RECORD);
    parts.forEach((p, i) => out.set(p, i * WATER_RECORD));
    return out;
  }

  /**
   * A tile's block for the kernel's storage buffer, to stand at word `at` of it: the records' first
   * word, the bins' first entries (one more than there are bins), the entries, the records.
   */
  block(k: TileKey, at: number, streams = true): Float32Array {
    const t0 = performance.now();
    const recs = this.records(k, streams);
    const n = recs.length / WATER_RECORD;
    const B = TILE_WATER.bins;
    const lists: number[][] = Array.from({ length: B * B }, () => []);
    if (n > 0) {
      const R = this.radius;
      const side = TILE_STRIDE / B;
      const centers: Vec3d[] = [];
      let half = 0;
      const corner = new Vec3d();
      for (let j = 0; j < B; j++)
        for (let i = 0; i < B; i++) {
          const c = tileSampleDirection(k, -2 + (i + 0.5) * side, -2 + (j + 0.5) * side);
          centers.push(c);
          for (const [dx, dy] of [
            [0, 0],
            [1, 0],
            [0, 1],
            [1, 1],
          ] as const) {
            tileSampleDirection(k, -2 + (i + dx) * side, -2 + (j + dy) * side, corner);
            half = Math.max(half, corner.distanceTo(c) * R);
          }
        }
      // Four by four bins first, then the bins inside those in range.
      const Q = 4;
      for (let r = 0; r < n; r++) {
        const reach = recs[r * WATER_RECORD + WR.reach]! + half + 2;
        for (let qj = 0; qj < B; qj += Q)
          for (let qi = 0; qi < B; qi += Q) {
            const mid = centers[(qj + Q / 2) * B + qi + Q / 2]!;
            if (segmentDistance(recs, r, mid, R, WATER_RECORD) > reach + 3.2 * Q * half * 0.5)
              continue;
            for (let j = qj; j < qj + Q; j++)
              for (let i = qi; i < qi + Q; i++)
                if (segmentDistance(recs, r, centers[j * B + i]!, R, WATER_RECORD) <= reach)
                  lists[j * B + i]!.push(r);
          }
      }
    }
    const entries = lists.reduce((a, l) => a + l.length, 0);
    const head = 2 + B * B;
    const out = new Float32Array(head + entries + recs.length);
    out[0] = at + head + entries;
    let e = at + head;
    lists.forEach((l, b) => {
      out[1 + b] = e;
      out.set(l, e - at);
      e += l.length;
    });
    out[1 + B * B] = e;
    out.set(recs, head + entries);
    this.stats.tiles++;
    this.stats.records += n;
    this.stats.ms += performance.now() - t0;
    return out;
  }
}

/** The block of a tile no reach comes near, to stand at word `at`. */
export function emptyWaterBlock(at: number): Float32Array {
  const head = 2 + TILE_WATER.bins * TILE_WATER.bins;
  return new Float32Array(head).fill(at + head);
}
