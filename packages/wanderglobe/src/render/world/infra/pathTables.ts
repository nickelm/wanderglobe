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
import type { RiverRange, RiverTables } from '../../common/water/riverTables';
import type { SegmentBuffers } from './tunnelTables';

export class PathTables implements SegmentBuffers {
  /** The base's segments (roads, then any openings), then the paths' (two vec4 each). */
  readonly segments: Float32Array;
  /** The base's per-tile lists, then the paths', their segment ids past the base's. */
  readonly lists: Uint32Array;
  /** How far into the merged lists the paths' own ranges lie. */
  private readonly listOffset: number;

  constructor(
    private readonly paths: RiverTables,
    base: SegmentBuffers,
  ) {
    const n = base.segments.length;
    this.segments = new Float32Array(n + paths.segments.length);
    this.segments.set(base.segments);
    this.segments.set(paths.segments, n);
    const ids = n / 8;
    this.listOffset = base.lists.length;
    this.lists = new Uint32Array(base.lists.length + paths.lists.length);
    this.lists.set(base.lists);
    for (let i = 0; i < paths.lists.length; i++)
      this.lists[this.listOffset + i] = paths.lists[i]! + ids;
    // The paths' own segments are read here from now on, and their lists under the ids above.
    const own = paths as { segments: Float32Array; lists: Uint32Array };
    own.segments = this.segments.subarray(n);
    own.lists = new Uint32Array(0);
  }

  /** The paths' segments a mesh of tile `t` draws, in the merged lists. */
  rangeFor(t: TileKey): RiverRange {
    const r = this.paths.rangeFor(t);
    return { start: r.start + this.listOffset, count: r.count };
  }
}
