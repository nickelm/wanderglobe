/**
 * River segment tables for drawing rivers from vector data.
 *
 * The fragment shader computes the exact distance to river centerlines, so
 * banks stay crisp at any zoom. Each mesh loops over a short list:
 *
 * - `segments`: every smoothed river segment of the world (RiverIndex), as
 *   two vec4 per segment: (a.xyz, half-width at a), (b.xyz, half-width at b).
 *   Points are unit directions. Where the source carries per-segment `codes`
 *   (a road's surface), each w is ±(half-width + code × SEGMENT_CODE_STRIDE),
 *   the sign still the caller's mark (`decodeSegmentWidth`); with no codes, w is the
 *   half-width as before.
 * - Fine lists, per tile at each of FINE_LEVELS (6, 7 and 8: about 12, 6 and 3 km):
 *   every segment that can reach into the tile (half-width plus FINE_MARGIN).
 *   A mesh uses the list of its own level, or its level-8 ancestor's at level 9,
 *   so each pixel loops over the segments near its own tile, about the same
 *   screen area at every distance (WP-2.11b: one list per level-6 tile made
 *   the near tiles loop over 64 times their area, and roads and rivers took
 *   half the GPU's frame on the G14).
 * - Coarse lists, per tile at each of COARSE_LEVELS (3, 4 and 5: about 98, 49
 *   and 25 km): chords that merge up to COARSE_MERGE consecutive segments
 *   (about 3 km), only for rivers at least COARSE_MIN_WIDTH wide, widest
 *   first, capped at COARSE_CAP. Meshes at levels 3–5 use their own level's, so the
 *   cap drops far fewer rivers than one list per level-3 tile did.
 *   Where those levels are drawn a pixel spans hundreds of meters, so the
 *   chords' error does not show, and a long river needs about 30 chords per
 *   tile instead of 250 segments.
 * - Levels 0–2 draw no rivers.
 *
 * Lists are built by assigning each segment to the tiles of points along it, at most
 * half a tile apart, each displaced by its reach in eight directions: that covers
 * every tile the segment's reach overlaps, chords longer than a tile included.
 */
import { tileForDirection, tileKey, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { RiverSegments } from '../../../world/riverIndex';
import { chordEnd } from './chords';
import type { ChordLimits } from './chords';

export const FINE_LEVEL = 6;
export const COARSE_LEVEL = 3;
/** Levels with fine lists; meshes deeper than the last use its lists. */
export const FINE_LEVELS: readonly number[] = [6, 7, 8];
/**
 * The levels the tables are built with: FINE_LEVELS and COARSE_LEVELS, or the single levels
 * of before WP-2.11b ([6] and [3]) while the browser's gaps of 2026-11-29 are bisected
 * (`?lists=old` in the app sets them before the world loads).
 */
export const SEGMENT_LIST_LEVELS: { fine: readonly number[]; coarse: readonly number[] } = {
  fine: [6, 7, 8],
  coarse: [3, 4, 5],
};
/** Levels with coarse lists, unless the caller names one (`coarseLevel`). */
export const COARSE_LEVELS: readonly number[] = [3, 4, 5];
/** Extra reach of a segment beyond its half-width in fine lists (m): antialiasing. */
export const FINE_MARGIN = 150;
export const COARSE_MIN_WIDTH = 25;
export const COARSE_CAP = 160;
/** Fine segments merged into one coarse chord. */
export const COARSE_MERGE = 8;
/** Extra reach in coarse lists (m): pixels are large where coarse tiles are drawn. */
const COARSE_MARGIN = 2000;
/**
 * A segment's code rides in its w in steps of this (m): half-widths stay below it, and
 * float32 keeps the half-width to under a millimeter for codes up to 3 and under 4 mm up
 * to 63 (roads' codes carry a causeway's fill above their surface, `roadCode`).
 */
export const SEGMENT_CODE_STRIDE = 1024;

/** A w as packed in `RiverTables.segments`, split into (signed half-width, code). */
export function decodeSegmentWidth(w: number): { halfWidth: number; code: number } {
  const m = Math.abs(w);
  const code = Math.floor(m / SEGMENT_CODE_STRIDE);
  return { halfWidth: Math.sign(w) * (m - code * SEGMENT_CODE_STRIDE), code };
}

/**
 * Options for other vector features drawn the same way (roads).
 * A negative width marks a segment for the caller's shader (e.g. concrete);
 * reach and coarse thresholds use its magnitude.
 */
export interface SegmentTableOptions {
  /** Narrowest feature kept in coarse lists (m); default COARSE_MIN_WIDTH. */
  coarseMinWidth?: number;
  /** Most chords per coarse list; default COARSE_CAP. */
  coarseCap?: number;
  /**
   * Coarse-list tile level (default COARSE_LEVEL), segments merged per chord (default
   * COARSE_MERGE) and extra reach (m, default 2,000). The world map builds a
   * major-river table on level-0 tiles with long chords.
   */
  coarseLevel?: number;
  coarseMerge?: number;
  /**
   * Rivers in the world view: each endpoint's direction is
   * scaled by 1 + the reach's gradient (m/m, from the river index's water surface,
   * at most 0.5), so the shader can find fast water without another buffer; it
   * normalizes the endpoints. Off for roads and the world map.
   */
  encodeGradient?: boolean;
  coarseMargin?: number;
  /**
   * Merges a chord's segments by how far it leaves them, not by `coarseMerge`: the water plan's
   * segments are short and bend within a river's own width (`chords.ts`).
   */
  chord?: ChordLimits;
  /** Build the fine lists (default true); the world map draws no level-6 tiles. */
  fineLists?: boolean;
}

export interface RiverRange {
  start: number;
  count: number;
}

/**
 * Adds the keys of the level-`level` tiles that the reach of the segment from `a` to `b` (unit
 * directions) overlaps: points along it no further apart than half a tile (chords at levels 4 and
 * 5 can be longer than the tile) nor than half the reach, each with its reach in eight
 * directions. Spaced by the tile alone, a long segment that crossed a tile's corner between two
 * points, farther than its reach from both, missed that tile's list, and the tile's mesh drew no
 * road there (WP-2.30: a 1.1 km dirt road on seed 1983 vanished from the walker's level-9 mesh).
 */
export function tilesAround(
  a: Readonly<Vec3d>,
  b: Readonly<Vec3d>,
  level: number,
  reach: number,
  radius: number,
  out: Set<string>,
): void {
  const p = new Vec3d();
  const east = new Vec3d();
  const north = new Vec3d();
  const q = new Vec3d();
  const tile = ((Math.PI / 2) * radius) / 2 ** level;
  const spacing = Math.min(tile / 2, reach / 2);
  const steps = Math.max(1, Math.ceil((a.distanceTo(b) * radius) / spacing));
  for (let i = 0; i <= steps; i++) {
    p.copy(a)
      .scale(1 - i / steps)
      .addScaled(b, i / steps)
      .normalize();
    east.set(0, 1, 0).cross(p);
    if (east.length() < 1e-9) east.set(1, 0, 0);
    east.normalize();
    north.copy(p).cross(east);
    const r = reach / radius;
    for (let k = -1; k < 8; k++) {
      q.copy(p);
      if (k >= 0) {
        const ang = (k / 8) * 2 * Math.PI;
        q.addScaled(east, r * Math.cos(ang))
          .addScaled(north, r * Math.sin(ang))
          .normalize();
      }
      out.add(tileKeyString(tileForDirection(q, level)));
    }
  }
}

export class RiverTables {
  /** Two vec4 per segment (see module doc). */
  readonly segments: Float32Array;
  /** Concatenated per-tile lists of segment indices. */
  readonly lists: Uint32Array;
  private readonly fine = new Map<string, RiverRange>();
  private readonly coarse = new Map<string, RiverRange>();
  private readonly fineLevels: readonly number[];
  private readonly coarseLevels: readonly number[];

  constructor(
    index: { readonly segments: RiverSegments },
    radius: number,
    options: SegmentTableOptions = {},
  ) {
    const coarseMinWidth = options.coarseMinWidth ?? COARSE_MIN_WIDTH;
    const coarseCap = options.coarseCap ?? COARSE_CAP;
    const coarseLevels = (this.coarseLevels =
      options.coarseLevel === undefined ? SEGMENT_LIST_LEVELS.coarse : [options.coarseLevel]);
    const coarseMerge = options.coarseMerge ?? COARSE_MERGE;
    const coarseMargin = options.coarseMargin ?? COARSE_MARGIN;
    const fineLists = options.fineLists ?? true;
    this.fineLevels = fineLists ? SEGMENT_LIST_LEVELS.fine : [];
    const { chord } = options;
    const n = index.segments.count;
    const fineSrc = index.segments.data;
    const F = index.segments.fields ?? 8;
    const codes = index.segments.codes;
    const code = (s: number) => codes?.[s] ?? 0;

    // Coarse chords: runs of up to COARSE_MERGE consecutive, connected segments.
    const chords: number[] = [];
    const chordGradient: number[] = [];
    const chordCodes: number[] = [];
    const segGradient = (k: number) => {
      if (F < 12) return 0;
      const o = k * F;
      const dot =
        fineSrc[o]! * fineSrc[o + 3]! +
        fineSrc[o + 1]! * fineSrc[o + 4]! +
        fineSrc[o + 2]! * fineSrc[o + 5]!;
      const len = Math.acos(Math.min(1, dot)) * radius;
      const drop = fineSrc[o + 8]! - fineSrc[o + 9]!;
      return drop < 1e8 && len > 1 ? Math.min(0.5, Math.max(0, drop) / len) : 0;
    };
    for (let s = 0; s < n;) {
      let e = s;
      let width = Math.max(fineSrc[s * F + 6]!, fineSrc[s * F + 7]!);
      const sign = Math.sign(fineSrc[s * F + 6]!) || 1;
      // Too narrow for the coarse lists, and no fine list asks for it: most of a plan's segments.
      if (chord && !fineLists && Math.abs(width) < coarseMinWidth) {
        s++;
        continue;
      }
      if (chord) {
        e = chordEnd(fineSrc, F, s, n, radius, chord);
        for (let k = s + 1; k <= e; k++)
          width = Math.max(width, fineSrc[k * F + 6]!, fineSrc[k * F + 7]!);
      }
      while (!chord && e + 1 < n && e + 1 - s < coarseMerge) {
        const o = e * F;
        const q = (e + 1) * F;
        const gap = Math.hypot(
          fineSrc[o + 3]! - fineSrc[q]!,
          fineSrc[o + 4]! - fineSrc[q + 1]!,
          fineSrc[o + 5]! - fineSrc[q + 2]!,
        );
        if (gap > 1e-9 || (Math.sign(fineSrc[(e + 1) * F + 6]!) || 1) !== sign) break;
        if (code(e + 1) !== code(s)) break;
        e++;
        width = Math.max(width, fineSrc[e * F + 6]!, fineSrc[e * F + 7]!);
      }
      chords.push(
        fineSrc[s * F]!,
        fineSrc[s * F + 1]!,
        fineSrc[s * F + 2]!,
        fineSrc[e * F + 3]!,
        fineSrc[e * F + 4]!,
        fineSrc[e * F + 5]!,
        width,
        width,
      );
      let g = 0;
      for (let k = s; k <= e; k++) g = Math.max(g, segGradient(k));
      chordGradient.push(g);
      chordCodes.push(code(s));
      s = e + 1;
    }
    const chordCount = chords.length / 8;
    // Fine segments first, then chords, in one table (the first 8 fields of RiverIndex's layout).
    // The plan's segments are many: a table of its chords alone leaves them out.
    const kept = chord && !fineLists ? 0 : n;
    const src = new Float64Array((kept + chordCount) * 8);
    for (let s = 0; s < kept; s++) src.set(fineSrc.subarray(s * F, s * F + 8), s * 8);
    src.set(chords, kept * 8);
    const total = kept + chordCount;
    this.segments = new Float32Array(Math.max(1, total) * 8);
    // Gradient per fine segment from its water surface (12-field river segments only),
    // and per chord the steepest of the segments it merges.
    const gradient = new Float64Array(total);
    if (options.encodeGradient) {
      for (let k = 0; k < kept; k++) gradient[k] = segGradient(k);
      for (let c = 0; c < chordCount; c++) gradient[kept + c] = chordGradient[c]!;
    }
    // Half-widths, with the segment's code packed above SEGMENT_CODE_STRIDE.
    const packed = (w: number, c: number) =>
      c ? Math.sign(w) * (Math.abs(w) / 2 + c * SEGMENT_CODE_STRIDE) : w / 2;
    for (let s = 0; s < total; s++) {
      const o = s * 8;
      const k = 1 + gradient[s]!;
      const c = s < kept ? code(s) : chordCodes[s - kept]!;
      this.segments.set([src[o]! * k, src[o + 1]! * k, src[o + 2]! * k, packed(src[o + 6]!, c)], o);
      this.segments.set(
        [src[o + 3]! * k, src[o + 4]! * k, src[o + 5]! * k, packed(src[o + 7]!, c)],
        o + 4,
      );
    }

    const fine = new Map<string, number[]>();
    const coarse = new Map<string, { ids: number[]; widths: number[] }>();
    const a0 = new Vec3d();
    const a1 = new Vec3d();
    const keysAround = (level: number, reach: number, s: number, out: Set<string>) => {
      a0.set(src[s * 8]!, src[s * 8 + 1]!, src[s * 8 + 2]!);
      a1.set(src[s * 8 + 3]!, src[s * 8 + 4]!, src[s * 8 + 5]!);
      tilesAround(a0, a1, level, reach, radius, out);
    };
    const keys = new Set<string>();
    for (let s = 0; fineLists && s < kept; s++) {
      const w = Math.max(Math.abs(src[s * 8 + 6]!), Math.abs(src[s * 8 + 7]!));
      for (const level of this.fineLevels) {
        keys.clear();
        keysAround(level, w / 2 + FINE_MARGIN, s, keys);
        for (const key of keys) {
          let list = fine.get(key);
          if (!list) fine.set(key, (list = []));
          list.push(s);
        }
      }
    }
    for (let s = kept; s < total; s++) {
      const w = src[s * 8 + 6]!;
      if (w >= coarseMinWidth) {
        for (const level of coarseLevels) {
          keys.clear();
          keysAround(level, w / 2 + coarseMargin, s, keys);
          for (const key of keys) {
            let c = coarse.get(key);
            if (!c) coarse.set(key, (c = { ids: [], widths: [] }));
            c.ids.push(s);
            c.widths.push(w);
          }
        }
      }
    }

    const all: number[] = [];
    for (const [key, ids] of fine) {
      this.fine.set(key, { start: all.length, count: ids.length });
      for (const id of ids) all.push(id);
    }
    for (const [key, c] of coarse) {
      const order = c.ids.map((_, i) => i).sort((x, y) => c.widths[y]! - c.widths[x]! || x - y);
      const ids = order.slice(0, coarseCap).map((i) => c.ids[i]!);
      this.coarse.set(key, { start: all.length, count: ids.length });
      for (const id of ids) all.push(id);
    }
    this.lists = Uint32Array.from(all.length ? all : [0]);
  }

  /** The list of segments a mesh of tile `t` draws. */
  rangeFor(t: TileKey): RiverRange {
    const fineAt = deepestAtMost(this.fineLevels, t.level);
    if (fineAt !== null) return this.lookup(this.fine, t, fineAt);
    // Meshes at FINE_LEVEL and deeper draw from fine lists only (none without them).
    if (t.level >= FINE_LEVEL) return NONE;
    const coarseAt = deepestAtMost(this.coarseLevels, t.level);
    if (coarseAt !== null) return this.lookup(this.coarse, t, coarseAt);
    return NONE;
  }

  private lookup(lists: Map<string, RiverRange>, t: TileKey, level: number): RiverRange {
    const s = t.level - level;
    return lists.get(tileKeyString(tileKey(t.face, level, t.x >> s, t.y >> s))) ?? NONE;
  }

  get segmentCount(): number {
    return this.segments.length / 8;
  }
}

const NONE: RiverRange = { start: 0, count: 0 };

/** The deepest of `levels` (ascending) at or above-in-the-tree `level`, or null. */
function deepestAtMost(levels: readonly number[], level: number): number | null {
  let out: number | null = null;
  for (const l of levels) if (l <= level) out = l;
  return out;
}
