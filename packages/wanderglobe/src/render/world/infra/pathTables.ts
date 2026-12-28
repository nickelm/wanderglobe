/**
 * The paths' paint segments (WP-2.6) in the road tables' two fragment buffers. The
 * terrain's fragment stage is at WebGPU's limit of eight storage buffers, so the marks
 * ride where the roads' segments and the tunnels' mouths already do: after them, in
 * the same segments and the same lists. A mesh gets its own range into those lists
 * (`rangeFor`); the roads' loops never reach the paths, and the paths' own coverage —
 * ungated by dryness, so a ford's streak shows through the water — reads its own
 * range of the same lists through the same shading.
 */
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { RiverSegments } from '../../../world/riverIndex';
import {
  FINE_MARGIN,
  forTilesAround,
  SEGMENT_CODE_STRIDE,
  SEGMENT_LIST_LEVELS,
} from '../../common/water/riverTables';
import type { RiverRange, RiverTables } from '../../common/water/riverTables';
import type { SegmentBuffers } from './tunnelTables';

/**
 * Room behind the paths for lines walked after the world was shown (WP-2.124a): segments, and
 * entries of the per-tile lists, 0.9 MB. A trail up a peak takes 220 to 280 segments
 * and 720 to 950 entries, so there is room for some 60; where it runs out, the world is set again.
 */
export const WALK_ROOM: PathRoom = { segments: 16_384, lists: 98_304 };

export interface PathRoom {
  segments: number;
  lists: number;
}

/**
 * Room for the footpaths and game trails the view takes as they are laid (WP-2.174b): `length` m of
 * them and of the tracks (WP-2.191a), measured straight. A path has some 40 segments a kilometer of
 * its chord and four entries a segment (seed 1983). A visit takes those near the places it goes to,
 * so there is room for a quarter of a world's, 16 MB at most: 600 km on foot take 5 to 10 MB
 * (`tools/pathRoom.preview.ts`). Where it runs out the world is set again.
 */
export function roomForPaths(length: number): PathRoom {
  const segments = Math.min(
    PATH_ROOM.most,
    Math.ceil(PATH_ROOM.share * length * PATH_ROOM.segments),
  );
  return {
    segments: WALK_ROOM.segments + segments,
    lists: WALK_ROOM.lists + segments * PATH_ROOM.lists,
  };
}
const PATH_ROOM = { share: 0.25, segments: 0.04, lists: 4.5, most: 320_000 };

export class PathTables implements SegmentBuffers {
  /** The base's segments (roads, then any openings), then the paths' (two vec4 each). */
  readonly segments: Float32Array;
  /** The base's per-tile lists, then the paths', their segment ids past the base's. */
  readonly lists: Uint32Array;
  /** How far into the merged lists the paths' own ranges lie. */
  private readonly listOffset: number;
  /** Where the next line's segments (by index) and lists go. */
  private nextSegment: number;
  private nextList: number;

  constructor(
    private readonly paths: RiverTables,
    base: SegmentBuffers,
    room: PathRoom = { segments: 0, lists: 0 },
  ) {
    const n = base.segments.length;
    this.segments = new Float32Array(n + paths.segments.length + room.segments * 8);
    this.segments.set(base.segments);
    this.segments.set(paths.segments, n);
    const ids = n / 8;
    this.listOffset = base.lists.length;
    this.lists = new Uint32Array(base.lists.length + paths.lists.length + room.lists);
    this.lists.set(base.lists);
    for (let i = 0; i < paths.lists.length; i++)
      this.lists[this.listOffset + i] = paths.lists[i]! + ids;
    this.nextSegment = ids + paths.segments.length / 8;
    this.nextList = this.listOffset + paths.lists.length;
    // The paths' own segments are read here from now on, and their lists under the ids above.
    const own = paths as { segments: Float32Array; lists: Uint32Array };
    own.segments = this.segments.subarray(n, n + paths.segments.length);
    own.lists = new Uint32Array(0);
  }

  /**
   * Puts the segments of `lines` from `first` on into the room, as `RiverTables` packs them, and
   * under each tile they reach a new list: the tile's own, then theirs. Gives the spans to upload,
   * or null, with nothing changed, where the room is too small.
   */
  append(
    lines: RiverSegments,
    first: number,
    radius: number,
  ): { segments: RiverRange; lists: RiverRange } | null {
    const n = lines.count - first;
    const { data, codes, fields = 8 } = lines;
    if ((this.nextSegment + n) * 8 > this.segments.length) return null;
    const added = new Map<number, number[]>();
    const a = new Vec3d();
    const b = new Vec3d();
    for (let s = 0; s < n; s++) {
      const o = (first + s) * fields;
      const id = this.nextSegment + s;
      a.set(data[o]!, data[o + 1]!, data[o + 2]!);
      b.set(data[o + 3]!, data[o + 4]!, data[o + 5]!);
      const reach = Math.max(data[o + 6]!, data[o + 7]!) / 2 + FINE_MARGIN;
      for (const level of SEGMENT_LIST_LEVELS.fine)
        forTilesAround(a, b, level, reach, radius, (tile) => {
          const list = added.get(tile);
          if (!list) added.set(tile, [id]);
          else if (list[list.length - 1] !== id) list.push(id);
        });
    }
    let need = 0;
    for (const [tile, ids] of added) need += this.paths.fineRange(tile).count + ids.length;
    if (this.nextList + need > this.lists.length) return null;
    const from = { segment: this.nextSegment, list: this.nextList };
    for (let s = 0; s < n; s++) {
      const o = (first + s) * fields;
      const w = this.nextSegment++ * 8;
      const code = (codes?.[first + s] ?? 0) * SEGMENT_CODE_STRIDE;
      this.segments.set([data[o]!, data[o + 1]!, data[o + 2]!, data[o + 6]! / 2 + code], w);
      this.segments.set([data[o + 3]!, data[o + 4]!, data[o + 5]!, data[o + 7]! / 2 + code], w + 4);
    }
    for (const [tile, ids] of added) {
      const old = this.paths.fineRange(tile);
      const start = this.nextList;
      this.lists.copyWithin(
        start,
        this.listOffset + old.start,
        this.listOffset + old.start + old.count,
      );
      this.lists.set(ids, start + old.count);
      this.nextList += old.count + ids.length;
      this.paths.setFineRange(tile, {
        start: start - this.listOffset,
        count: old.count + ids.length,
      });
    }
    return {
      segments: { start: from.segment * 8, count: n * 8 },
      lists: { start: from.list, count: need },
    };
  }

  /** The paths' segments a mesh of tile `t` draws, in the merged lists. */
  rangeFor(t: TileKey): RiverRange {
    const r = this.paths.rangeFor(t);
    return { start: r.start + this.listOffset, count: r.count };
  }
}
