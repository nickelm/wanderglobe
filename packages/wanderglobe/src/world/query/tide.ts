/**
 * The water's level under the tide, for the world queries (docs/water/water-surface.md, "Tides"):
 * the mean water of a column moved to a time. The sea and the water that stands within the tide's
 * reach up the rivers move by `tideMove`, as the drawn water does; lakes and the rivers above it
 * stay. Where the level comes to lie under the bed the column is dry ground, and dry ground
 * under the level is under water where the tide gets to it: within 1.5 km of the sea, beside a
 * channel that carries the tide, or beside other water at the sea's level, as the drawn sheet runs
 * on from the water it borders. A river whose bed is cut below the sea's level, which the ground
 * alone answers for as sea, stands at its own.
 *
 * A query asks many times a frame, so what a place's tide needs is kept: the range per tile, the
 * channels near it, whether the sea is near per point of a lattice 24 m wide, and whether such
 * water lies beside the dry ground per point of one 3 m wide. Ground and water over the highest
 * tide are told by their height alone.
 */
import type { OrbitParams, WorldCalendar } from '../../core/calendar';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFaceUv } from '../../core/coords';
import * as exact from '../../core/exact';
import { MAX_TILE_LEVEL } from '../../core/tiles';
import type { WorldTime } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import { CHANNEL_SECTION } from '../water/channelSection';
import type { SectionSource } from '../water/channelSection';
import { segmentDistance } from '../water/segmentBins';
import { HIGHEST_TIDE, tideMove, tideShare, TideWave } from '../water/tides';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../water/types';
import { seaOverMarsh } from '../water/waterData';
import { newGroundRead } from './ground';
import type { GroundSource } from './ground';

/** The coast a tide is read from (`water/coast.ts`). */
export interface TideCoast {
  /** The tide's range, low water to high (m). */
  tidalRange(d: Readonly<Vec3d>): number;
  /** The ground's height over the mean sea (m), negative on the sea's floor. */
  heightAt(d: Readonly<Vec3d>): number;
}

/** The tide the queries follow. */
export interface QueryTide {
  /** The world's time now. */
  now(): WorldTime;
  orbit?: OrbitParams;
  calendar?: WorldCalendar;
  /** The coast; the water plan's of `rivers` where absent. */
  coast?: TideCoast;
}

/** The coast of the water plan behind a river index, or null for a world without one. */
export function plannedCoast(rivers: object | null | undefined): TideCoast | null {
  return (rivers as { plan?: { coast?: TideCoast } } | null | undefined)?.plan?.coast ?? null;
}

/** What the tide moves of a column. */
export interface TideColumn {
  surface: number;
  top: number | null;
  floor: number;
  kind: 'sea' | 'lake' | 'river' | null;
}

/** The tiles whose range and channels are kept: level 10, about 770 m a side. */
const LIST_LEVEL = 10;
const TILES = 1 << LIST_LEVEL;
/** The points per face edge at which the sea's nearness is known, and how near is near (m). */
const NODES = 1 << 15;
const SEA_NEAR = 1500;
const KEPT_NODES = 8192;
/** Dry ground this near a channel's edge or the sea's (m) takes its level, as the drawn water does. */
const BESIDE = 18;
/** The points per face edge at which water beside the dry ground is looked for: 3 m, a facet. */
const FINE = 1 << 18;
/**
 * Numbers per channel: its start, its run, 1 / length², the widths' half, their most, the levels,
 * and how deep under its level the sea may lie before it has drowned the channel.
 */
const F = 13;

interface TideTile {
  /** The range at the tile's corners (m). */
  range: Float64Array;
  /** The channels whose banks reach the tile, null until they are asked for. */
  lines: Float64Array | null;
}

export class TideWater {
  private readonly wave: TideWave;
  private readonly tiles = new Map<number, TideTile>();
  private readonly near = new Map<number, boolean>();
  private readonly shores = new Map<number, boolean>();
  private readonly read = newGroundRead();
  private readonly uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  private readonly p = new Vec3d();
  private readonly q = new Vec3d();
  private era: number | undefined;

  constructor(
    private readonly tide: QueryTide,
    private readonly coast: TideCoast,
    private readonly source: SectionSource | null,
    private readonly radius: number,
    /** Reads the drawn ground with its water at the mean level. */
    private readonly ground: GroundSource['read'],
  ) {
    this.wave = new TideWave(tide.orbit, tide.calendar);
  }

  /** The open sea's level at `d` now (m). */
  sea(d: Readonly<Vec3d>): number {
    return 0.5 * this.range(this.tile(d)) * this.wave.phase(d, this.tide.now());
  }

  /** Moves the mean water of the column at `d` to its level now. */
  move(d: Readonly<Vec3d>, c: TideColumn): void {
    if (c.kind === 'lake') {
      // A salt marsh's level that runs out over the sea's floor. The drawn water moves there as the
      // sea does, from the height the terrain shows, which is the marsh's.
      const level = seaOverMarsh(c.top!, c.floor);
      if (level === null) return;
      const over = c.top! - level;
      c.kind = 'sea';
      c.surface = c.top = level;
      this.moveSea(d, c);
      if (c.top !== null) c.surface = c.top += over;
      return;
    }
    this.moveSea(d, c);
  }

  private moveSea(d: Readonly<Vec3d>, c: TideColumn): void {
    if ((c.top ?? c.floor) >= HIGHEST_TIDE) return;
    const phase = this.wave.phase(d, this.tide.now());
    if (c.top === null) {
      if (phase > 0) this.flood(d, c, phase);
      return;
    }
    const tile = this.tile(d);
    const range = this.range(tile);
    if (c.kind === 'sea') {
      // A river's bed cut below the sea's level: the ground says sea, the river stands higher.
      const run = this.channel(d, this.linesOf(tile, d), 0, c.floor);
      if (run > c.top) {
        c.kind = 'river';
        c.surface = c.top = run;
      }
    }
    const depth = c.top - c.floor;
    let moved = tideMove(c.top, depth, range, phase, 0);
    // Where the whole ebb leaves less than a channel keeps, the shore tells which it is.
    if (moved < 0 && moved > tideMove(c.top, depth, range, phase, 1))
      moved = tideMove(c.top, depth, range, phase, this.open(d, this.linesOf(tile, d)));
    if (moved === 0) return;
    const top = c.top + moved;
    if (top > c.floor) c.surface = c.top = top;
    else {
      c.kind = c.top = null;
      c.surface = c.floor;
    }
  }

  /** Dry ground at high tide: under the sea, or under the water beside it. */
  private flood(d: Readonly<Vec3d>, c: TideColumn, phase: number): void {
    const g = c.floor;
    const tile = this.tile(d);
    const range = this.range(tile);
    const high = 0.5 * range;
    if (g >= high) return;
    const sea = high * phase;
    let level = -Infinity;
    let kind: TideColumn['kind'] = null;
    if (sea > g && this.seaNear(d)) {
      level = sea;
      kind = 'sea';
    }
    const beside = this.channel(d, this.linesOf(tile, d), BESIDE);
    if (beside > -Infinity && beside <= g) {
      const l = beside + high * tideShare(beside, range) * phase;
      if (l > g && l > level) {
        level = l;
        kind = beside > 0 ? 'river' : 'sea';
      }
    }
    // Far up a river lie wide flats under the sea's level, past its channel's edge.
    if (kind === null && beside < high && sea > g && this.shore(d)) {
      level = sea;
      kind = 'sea';
    }
    if (kind === null) return;
    c.kind = kind;
    c.surface = c.top = level;
  }

  private tile(d: Readonly<Vec3d>): TideTile {
    const { face, u, v } = directionToCubeFace(d, this.uv);
    const x = Math.min(TILES - 1, Math.max(0, Math.floor(u * TILES)));
    const y = Math.min(TILES - 1, Math.max(0, Math.floor(v * TILES)));
    if (this.source && this.source.era !== this.era) {
      this.tiles.clear();
      this.era = this.source.era;
    }
    const key = (face * TILES + x) * TILES + y;
    let t = this.tiles.get(key);
    if (!t) {
      if (this.tiles.size >= 64) this.tiles.delete(this.tiles.keys().next().value!);
      t = { range: new Float64Array(4), lines: null };
      for (let k = 0; k < 4; k++)
        t.range[k] = this.coast.tidalRange(
          cubeFaceUvToDirection(face, (x + (k & 1)) / TILES, (y + (k >> 1)) / TILES, this.p),
        );
      this.tiles.set(key, t);
    }
    return t;
  }

  /** The range (m) at the place `tile` was last asked for. */
  private range(t: TideTile): number {
    const x = this.uv.u * TILES;
    const y = this.uv.v * TILES;
    const a = Math.min(1, Math.max(0, x - Math.floor(x)));
    const b = Math.min(1, Math.max(0, y - Math.floor(y)));
    const r = t.range;
    return (r[0]! * (1 - a) + r[1]! * a) * (1 - b) + (r[2]! * (1 - a) + r[3]! * a) * b;
  }

  /** The channels, under the sea too, whose banks reach the tile `tile` was last asked for. */
  private linesOf(t: TideTile, d: Readonly<Vec3d>): Float64Array {
    if (t.lines) return t.lines;
    const { source, radius } = this;
    if (!source) return (t.lines = new Float64Array(0));
    const { face, u, v } = directionToCubeFace(d, this.uv);
    const x = Math.min(TILES - 1, Math.max(0, Math.floor(u * TILES)));
    const y = Math.min(TILES - 1, Math.max(0, Math.floor(v * TILES)));
    const ids = source.forTile({ face, level: LIST_LEVEL, x, y }, CHANNEL_SECTION.widest + BESIDE);
    // Read after the listing, which may build streams.
    const { data } = source.segments;
    const { extra } = source;
    const middle = cubeFaceUvToDirection(face, (x + 0.5) / TILES, (y + 0.5) / TILES, this.p);
    let around = 0;
    for (let k = 0; k < 4; k++)
      around = Math.max(
        around,
        cubeFaceUvToDirection(
          face,
          (x + (k & 1)) / TILES,
          (y + (k >> 1)) / TILES,
          this.q,
        ).distanceTo(middle) * radius,
      );
    const out: number[] = [];
    for (const s of ids) {
      const o = s * RIVER_SEGMENT_FIELDS;
      const a = 0.5 * data[o + 6]!;
      const b = 0.5 * data[o + 7]!;
      const most = Math.max(a, b);
      if (segmentDistance(data, s, middle, radius) > around + BESIDE + 2.2 * most) continue;
      const type = extra[s * EXTRA_FIELDS + EX.type]!;
      let long = 0;
      for (let k = 0; k < 3; k++) out.push(data[o + k]! * radius);
      for (let k = 0; k < 3; k++) {
        const run = (data[o + 3 + k]! - data[o + k]!) * radius;
        long += run * run;
        out.push(run);
      }
      const water = (type & (EX_FLAGS.dry | EX_FLAGS.drowned)) === 0;
      out.push(1 / Math.max(long, 1e-9), a, b, most);
      out.push(water ? data[o + 10]! : NaN, water ? data[o + 11]! : NaN);
      const e = s * EXTRA_FIELDS;
      const deepest = 1.7 * Math.max(extra[e + EX.depthA]!, extra[e + EX.depthB]!) + 0.5;
      // A stream drowns wherever the sea is deeper, a river once it stands over the sea.
      out.push((type & EX_FLAGS.stream) !== 0 ? -deepest : deepest);
    }
    return (t.lines = Float64Array.from(out));
  }

  /** The distance (m) from the point `d` · radius to channel `l`, and how far along it lies. */
  private along = 0;
  private away(d: Readonly<Vec3d>, n: Float64Array, l: number): number {
    const R = this.radius;
    const x = d.x * R - n[l]!;
    const y = d.y * R - n[l + 1]!;
    const z = d.z * R - n[l + 2]!;
    const ex = n[l + 3]!;
    const ey = n[l + 4]!;
    const ez = n[l + 5]!;
    const t = Math.min(1, Math.max(0, (x * ex + y * ey + z * ez) * n[l + 6]!));
    this.along = t;
    const px = x - t * ex;
    const py = y - t * ey;
    const pz = z - t * ez;
    return Math.sqrt(px * px + py * py + pz * pz);
  }

  /** How much of the shore at `d` is the sea's own: none along a channel (`sheetReach.ts`). */
  private open(d: Readonly<Vec3d>, n: Float64Array): number {
    let least = 1;
    for (let l = 0; l < n.length && least > 0; l += F) {
      const half = n[l + 9]!;
      least = Math.min(least, (this.away(d, n, l) - 1.4 * half - 8) / (10 + 0.8 * half));
    }
    least = Math.max(0, least);
    return least * least * (3 - 2 * least);
  }

  /**
   * The mean level of the nearest channel within `most` m of `d`; −Infinity without. Over a `bed`
   * under the sea's level a channel ends with its last reach, and where the sea is deeper than its
   * own bed ever is, as `waterCells` has it.
   */
  private channel(d: Readonly<Vec3d>, n: Float64Array, most: number, bed = Infinity): number {
    let best = most;
    let level = -Infinity;
    let deepest = Infinity;
    for (let l = 0; l < n.length; l += F) {
      if (Number.isNaN(n[l + 10]!)) continue;
      const far = this.away(d, n, l);
      const t = this.along;
      const past = far - (n[l + 7]! + (n[l + 8]! - n[l + 7]!) * t);
      if (past >= best || (bed < 0 && t === 1)) continue;
      best = past;
      deepest = n[l + 12]!;
      level = n[l + 10]! + (n[l + 11]! - n[l + 10]!) * t;
    }
    if (bed < 0 && level - bed > Math.abs(deepest) && (deepest < 0 || level > 0.15))
      return -Infinity;
    return level;
  }

  /** Whether the sea lies within `SEA_NEAR` of a point of the lattice round `d` (`waterNodes`). */
  private seaNear(d: Readonly<Vec3d>): boolean {
    const { face, u, v } = directionToCubeFace(d, this.uv);
    const x = Math.min(NODES - 1, Math.max(0, Math.floor(u * NODES)));
    const y = Math.min(NODES - 1, Math.max(0, Math.floor(v * NODES)));
    for (let k = 0; k < 4; k++) if (this.node(face, x + (k & 1), y + (k >> 1))) return true;
    return false;
  }

  private node(face: CubeFaceUv['face'], x: number, y: number): boolean {
    const key = (face * (NODES + 1) + x) * (NODES + 1) + y;
    let near = this.near.get(key);
    if (near !== undefined) return near;
    near = false;
    const d = cubeFaceUvToDirection(face, x / NODES, y / NODES, this.p);
    const side = new Vec3d(d.y, d.z, d.x).cross(d).normalize();
    const up = side.clone().cross(d);
    const { q } = this;
    for (let k = 8; k >= 0 && !near; k--) {
      const r = k === 8 ? 0 : SEA_NEAR / this.radius;
      const a = (Math.PI / 4) * k;
      q.copy(d)
        .addScaled(side, r * exact.cos(a))
        .addScaled(up, r * exact.sin(a))
        .normalize();
      near = this.coast.heightAt(q) < 0;
    }
    if (this.near.size >= KEPT_NODES) this.near.clear();
    this.near.set(key, near);
    return near;
  }

  /** Whether water at the sea's level stands within `BESIDE` of the dry ground at `d`. */
  private shore(d: Readonly<Vec3d>): boolean {
    const { face, u, v } = directionToCubeFace(d, this.uv);
    const x = Math.min(FINE - 1, Math.floor(u * FINE));
    const y = Math.min(FINE - 1, Math.floor(v * FINE));
    const key = (face * FINE + x) * FINE + y;
    let wet = this.shores.get(key);
    if (wet !== undefined) return wet;
    wet = false;
    const c = cubeFaceUvToDirection(face, (x + 0.5) / FINE, (y + 0.5) / FINE, this.p);
    const side = new Vec3d(c.y, c.z, c.x).cross(c).normalize();
    const up = side.clone().cross(c);
    const { q, read } = this;
    // Coarser ground, or none yet, is asked again when the finest is in.
    let sure = true;
    for (let k = 0; k < 24 && !wet; k++) {
      const r = (BESIDE / 3) * (1 + (k >> 3));
      const a = (Math.PI / 4) * (k + 0.5 * (k >> 3));
      q.copy(c)
        .addScaled(side, (r * exact.cos(a)) / this.radius)
        .addScaled(up, (r * exact.sin(a)) / this.radius)
        .normalize();
      const known = this.ground(q, read);
      if (!known || read.level < MAX_TILE_LEVEL) sure = false;
      wet = known && read.water !== null && read.water <= 0;
    }
    if (sure) {
      if (this.shores.size >= KEPT_NODES) this.shores.clear();
      this.shores.set(key, wet);
    }
    return wet;
  }
}
