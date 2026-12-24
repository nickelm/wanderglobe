/**
 * The water's segments in one growing pool: the global rivers first, then the small streams of the
 * regions asked for (`streams.ts`). Two parallel records per segment, `RiverSegments`' twelve
 * fields and `EXTRA_FIELDS`, so every reader of the river index reads a stream the same way.
 */
import { RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { RiverSegments } from '../riverIndex';
import { EXTRA_FIELDS } from './types';

/** The room a plan's pool leaves for the streams a walk meets (14 MiB; a 20 km walk met 48,000). */
export const STREAM_ROOM = 65_536;

export class SegmentPool {
  /** Every segment written so far. `data` is replaced when the pool grows: read it afresh. */
  readonly all: RiverSegments = {
    count: 0,
    data: new Float64Array(0),
    fields: RIVER_SEGMENT_FIELDS,
  };
  extra = new Float32Array(0);
  /** Views of the first segments that must follow the pool's growth. */
  private readonly views: RiverSegments[] = [];

  /** `held`: the records of `held.count` segments written before, taken over without a copy. */
  constructor(
    capacity = 4096,
    held?: { count: number; data: Float64Array<ArrayBuffer>; extra: Float32Array<ArrayBuffer> },
  ) {
    if (!held) {
      this.reserve(capacity);
      return;
    }
    this.all.count = held.count;
    this.all.data = held.data;
    this.extra = held.extra;
  }

  private reserve(count: number): void {
    const data = new Float64Array(count * RIVER_SEGMENT_FIELDS);
    data.set(this.all.data.subarray(0, this.all.count * RIVER_SEGMENT_FIELDS));
    this.all.data = data;
    const extra = new Float32Array(count * EXTRA_FIELDS);
    extra.set(this.extra.subarray(0, this.all.count * EXTRA_FIELDS));
    this.extra = extra;
    for (const v of this.views) v.data = data;
  }

  /** Room for one more segment: its id. The caller writes both records. */
  push(): number {
    const id = this.all.count;
    if ((id + 1) * RIVER_SEGMENT_FIELDS > this.all.data.length) this.reserve(id + grown(id));
    this.all.count = id + 1;
    return id;
  }

  /**
   * Lets every segment from `count` on go. The storage keeps its room for the next ones, or, with
   * `room`, is made anew with room for that many where it has more.
   */
  cut(count: number, room = Infinity): void {
    this.all.count = Math.min(this.all.count, count);
    const wanted = this.all.count + room;
    if (this.all.data.length > wanted * RIVER_SEGMENT_FIELDS) this.reserve(wanted);
  }

  /** The segments written so far as a `RiverSegments` of fixed count over the same storage. */
  view(): RiverSegments {
    const v: RiverSegments = {
      count: this.all.count,
      data: this.all.data,
      fields: RIVER_SEGMENT_FIELDS,
    };
    this.views.push(v);
    return v;
  }
}

/**
 * The room a full pool of `count` segments gets: 40% while it is small, then STREAM_ROOM, so that a
 * world's rivers (460,000) do not bring 40 MiB more for a walk's first stream; 10% once that is more.
 */
function grown(count: number): number {
  return Math.min(
    Math.max(1024, Math.ceil(count * 0.4)),
    Math.max(STREAM_ROOM, Math.ceil(count * 0.1)),
  );
}
