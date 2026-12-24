/**
 * Which segments come near a tile: the segments of a pool binned by the level-6 tiles they pass
 * through, and a tile's bounding cap to test them against.
 */
import * as exact from '../../core/exact';
import { directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import {
  neighborTile,
  tileForDirection,
  tileKey,
  tileSampleDirection,
  TILE_TEXELS,
} from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';
import { hypot as hypot3 } from '../../core/exact';

export const BIN_LEVEL = 6;

const UV: CubeFaceUv = { face: 0, u: 0, v: 0 };

/** A tile's center and its bounding cap's angle, its border samples included. */
export interface TileCap {
  center: Vec3d;
  angle: number;
}

export function tileCap(k: TileKey): TileCap {
  const c = tileSampleDirection(k, TILE_TEXELS / 2, TILE_TEXELS / 2);
  let capCos = 1;
  const corner = new Vec3d();
  for (const sx of [-2, TILE_TEXELS + 2])
    for (const sy of [-2, TILE_TEXELS + 2]) {
      tileSampleDirection(k, sx, sy, corner);
      capCos = Math.min(capCos, c.dot(corner));
    }
  return { center: c, angle: exact.acos(Math.min(1, capCos)) };
}

/** Distance (m) from segment `s` to the cap's center. */
export function segmentDistance(
  d: ArrayLike<number>,
  s: number,
  c: Readonly<Vec3d>,
  radius: number,
  fields: number = RIVER_SEGMENT_FIELDS,
): number {
  const o = s * fields;
  const ax = d[o]!;
  const ay = d[o + 1]!;
  const az = d[o + 2]!;
  const bx = d[o + 3]! - ax;
  const by = d[o + 4]! - ay;
  const bz = d[o + 5]! - az;
  const px = c.x - ax;
  const py = c.y - ay;
  const pz = c.z - az;
  const bb = bx * bx + by * by + bz * bz;
  const t = bb > 0 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / bb)) : 0;
  const x = px - t * bx;
  const y = py - t * by;
  const z = pz - t * bz;
  return Math.sqrt(x * x + y * y + z * z) * radius;
}

/** Bins per face side, and entries of the bins' lists that share a ball. */
const BINS = 1 << BIN_LEVEL;
const RUN = 16;

/**
 * The bins as plain arrays, which a worker hands over whole. A bin's list is a stretch of `ids`,
 * ascending; every `RUN` entries of `ids`, over the bins' ends, have a ball that holds them, so a
 * search passes over the rivers that only cross the same bin.
 */
export interface BinTables {
  /** Per bin (face, row, column) where its list starts in `ids`, and one more. */
  starts: Uint32Array<ArrayBuffer>;
  ids: Uint32Array<ArrayBuffer>;
  /** Center and radius per ball, in the segments' own unit. */
  balls: Float64Array<ArrayBuffer>;
}

const binOf = (k: TileKey): number => (k.face * BINS + k.y) * BINS + k.x;

/** What a ball's test allows for rounding (radii: 0.5 mm on the ground). */
const SLACK = 1e-9;

export class SegmentBins {
  readonly tables: BinTables;

  /** `tables`: the bins of these segments, made before. */
  constructor(
    private readonly segments: RiverSegments,
    private readonly radius: number,
    tables?: BinTables,
  ) {
    this.tables = tables ?? this.bin();
  }

  private bin(): BinTables {
    const { segments, radius } = this;
    const step = ((Math.PI / 2) * radius) / BINS / 3;
    const p = new Vec3d();
    const F = segments.fields ?? RIVER_SEGMENT_FIELDS;
    const d = segments.data;
    // Each pass of a segment through a bin once: the bin and the segment, in the segments' order.
    let bins = new Uint32Array(2 * segments.count + 64);
    let owners = new Uint32Array(bins.length);
    let count = 0;
    const starts = new Uint32Array(6 * BINS * BINS + 1);
    const last = new Int32Array(6 * BINS * BINS).fill(-1);
    // A segment mostly starts where the one before it ended.
    let px = NaN;
    let py = NaN;
    let pz = NaN;
    let bin = 0;
    for (let s = 0; s < segments.count; s++) {
      const o = s * F;
      const ax = d[o]!;
      const ay = d[o + 1]!;
      const az = d[o + 2]!;
      const bx = d[o + 3]! - ax;
      const by = d[o + 4]! - ay;
      const bz = d[o + 5]! - az;
      const len = hypot3(bx, by, bz) * radius;
      const cuts = Math.max(1, Math.ceil(len / step));
      for (let i = 0; i <= cuts; i++) {
        const t = i / cuts;
        const x = ax + bx * t;
        const y = ay + by * t;
        const z = az + bz * t;
        if (x !== px || y !== py || z !== pz) {
          px = x;
          py = y;
          pz = z;
          bin = binOf(tileForDirection(p.set(x, y, z), BIN_LEVEL));
        }
        if (last[bin] === s) continue;
        last[bin] = s;
        if (count === bins.length) {
          bins = grown(bins);
          owners = grown(owners);
        }
        bins[count] = bin;
        owners[count++] = s;
        starts[bin + 1]!++;
      }
    }
    for (let b = 1; b < starts.length; b++) starts[b]! += starts[b - 1]!;
    const ids = new Uint32Array(count);
    const next = starts.slice();
    for (let e = 0; e < count; e++) ids[next[bins[e]!]!++] = owners[e]!;
    return { starts, ids, balls: this.ballsOf(ids) };
  }

  private ballsOf(ids: Uint32Array): Float64Array<ArrayBuffer> {
    const { data: d } = this.segments;
    const F = this.segments.fields ?? RIVER_SEGMENT_FIELDS;
    const balls = new Float64Array(4 * Math.ceil(ids.length / RUN));
    for (let b = 0; b < balls.length; b += 4) {
      const from = (b / 4) * RUN;
      const to = Math.min(ids.length, from + RUN);
      for (let e = from; e < to; e++)
        for (let q = 0; q < 6; q++) balls[b + (q % 3)]! += d[ids[e]! * F + q]! / (2 * (to - from));
      let far = 0;
      for (let e = from; e < to; e++)
        for (let q = 0; q < 6; q += 3) {
          const o = ids[e]! * F + q;
          const x = d[o]! - balls[b]!;
          const y = d[o + 1]! - balls[b + 1]!;
          const z = d[o + 2]! - balls[b + 2]!;
          far = Math.max(far, x * x + y * y + z * z);
        }
      balls[b + 3] = Math.sqrt(far) + SLACK;
    }
    return balls;
  }

  /** Segments within `margin` m of tile `k`'s bounding cap, sorted by id. */
  near(k: TileKey, margin: number): number[] {
    const cap = tileCap(k);
    return this.nearCap(cap, margin, k);
  }

  nearCap(cap: TileCap, margin: number, k: TileKey): number[] {
    const reach = exact.sin(Math.min(1.5, cap.angle)) * this.radius + margin;
    const found: number[] = [];
    for (const bin of this.binsAround(k, margin))
      this.search(bin, cap.center, reach, (s) => found.push(s));
    // A segment on two bins comes twice.
    found.sort((a, b) => a - b);
    let n = 0;
    for (const s of found) if (n === 0 || found[n - 1] !== s) found[n++] = s;
    found.length = n;
    return found;
  }

  /** Segments of the bins within `margin` m of a point: a superset, unsorted. */
  nearPoint(p: Readonly<Vec3d>, margin: number): number[] {
    const out = new Set<number>();
    this.around(p, margin, (s) => out.add(s));
    return [...out];
  }

  /** Visits the segments of a bin within `margin` m of `p`, by their ids. */
  private search(
    bin: number,
    p: Readonly<Vec3d>,
    margin: number,
    visit: (segment: number, distance: number) => void,
  ): void {
    const { starts, ids, balls } = this.tables;
    const d = this.segments.data;
    const F = this.segments.fields ?? RIVER_SEGMENT_FIELDS;
    const R = this.radius;
    const to = starts[bin + 1]!;
    const span = margin / R;
    for (let e = starts[bin]!; e < to;) {
      const b = 4 * Math.floor(e / RUN);
      const end = Math.min(to, (b / 4 + 1) * RUN);
      const x = p.x - balls[b]!;
      const y = p.y - balls[b + 1]!;
      const z = p.z - balls[b + 2]!;
      const reach = span + balls[b + 3]!;
      if (x * x + y * y + z * z <= reach * reach)
        for (; e < end; e++) {
          const s = ids[e]!;
          const off = segmentDistance(d, s, p, R, F);
          if (off <= margin) visit(s, off);
        }
      e = end;
    }
  }

  /** Visits the segments within `margin` m of a point with their distances; one may come again. */
  around(
    p: Readonly<Vec3d>,
    margin: number,
    visit: (segment: number, distance: number) => void,
  ): void {
    const tile = ((Math.PI / 2) * this.radius) / BINS;
    const home = tileForDirection(p, BIN_LEVEL);
    // Tiles the margin does not reach from where the point lies in its own: the least a tile
    // measures anywhere on a face is 0.7 of its mean side.
    const { u, v } = directionToCubeFace(p, UV);
    const far = margin / (0.7 * tile);
    const x = u * BINS - home.x;
    const y = v * BINS - home.y;
    for (let dy = Math.floor(y - far); dy <= Math.floor(y + far); dy++)
      for (let dx = Math.floor(x - far); dx <= Math.floor(x + far); dx++)
        this.search(binOf(neighborTile(home, dx, dy)), p, margin, visit);
  }

  /** The bins a tile's square plus `margin` may touch. */
  private binsAround(k: TileKey, margin: number): Iterable<number> {
    const tile = ((Math.PI / 2) * this.radius) / BINS;
    const out = new Set<number>();
    if (k.level < BIN_LEVEL) {
      // A coarse tile: its own bins and a ring as wide as the margin.
      const m = 1 << (BIN_LEVEL - k.level);
      const ring = Math.ceil(margin / (0.7 * tile));
      for (let y = 0; y < m; y++)
        for (let x = 0; x < m; x++) {
          const t = tileKey(k.face, BIN_LEVEL, k.x * m + x, k.y * m + y);
          out.add(binOf(t));
          if (x >= ring && y >= ring && x < m - ring && y < m - ring) continue;
          for (let dy = -ring; dy <= ring; dy++)
            for (let dx = -ring; dx <= ring; dx++) out.add(binOf(neighborTile(t, dx, dy)));
        }
      return out;
    }
    const s = k.level - BIN_LEVEL;
    const home = tileKey(k.face, BIN_LEVEL, k.x >> s, k.y >> s);
    const ring = Math.max(1, Math.ceil(margin / (0.7 * tile)));
    for (let dy = -ring; dy <= ring; dy++)
      for (let dx = -ring; dx <= ring; dx++) out.add(binOf(neighborTile(home, dx, dy)));
    return out;
  }
}

function grown(a: Uint32Array<ArrayBuffer>): Uint32Array<ArrayBuffer> {
  const out = new Uint32Array(2 * a.length);
  out.set(a);
  return out;
}
