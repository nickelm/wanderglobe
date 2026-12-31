/**
 * The trails up the peaks as the browser's cache keeps them (WP-2.124a): one record per pair of
 * village and peak, written as its trail is laid. The world's own record never holds a trail: a
 * world is opened from it as whole, and a part of the trails there would be taken for all of them.
 */
import type { PeakTrails, WorldGraph } from '../graph/graph';
import type { LaidTrail } from './trails';

/** Bump when the search, its record or the ground under trails changes, so that stored trails are laid anew. */
export const TRAIL_VERSION = 3;

/** What a trail is laid on, beside its pair: another of these, and it is another trail. */
export interface TrailGroundKey {
  /** The world's key (`worldKey`). */
  world: string;
  /** The roads' record: `ALIGNMENT_VERSION`, whether its roads wander, and the rivers' version. */
  alignment: number;
  wobble: boolean;
  water: number;
}

export interface StoredTrail {
  key: string;
  /** The two points of the pair's link, unit directions: another place, and the record is stale. */
  ends: Float64Array;
  /** Null where there is no place to stand at one of its ends. */
  trail: LaidTrail | null;
}

/** The key of pair `k`. Its first part is the world's key, by which a deleted world's trails go. */
export function trailKey(on: TrailGroundKey, pairs: PeakTrails, k: number): string {
  const ground = [TRAIL_VERSION, on.alignment, on.wobble ? 1 : 0, on.water].join('.');
  return `${on.world}/${ground}/${pairs.settlement[k]!}-${pairs.peak[k]!}`;
}

/** The two points of pair `k`'s link. */
export function trailEnds({ paths }: WorldGraph, pairs: PeakTrails, k: number): Float64Array {
  const link = pairs.path[k]!;
  const [first, last] = [paths.offsets[link]!, paths.offsets[link + 1]! - 1];
  return Float64Array.of(
    ...paths.points.subarray(first * 3, first * 3 + 3),
    ...paths.points.subarray(last * 3, last * 3 + 3),
  );
}

/**
 * The trail of a stored record for pair `k`; undefined where it is of other ends. The link's number
 * is the pair's own now.
 */
export function storedTrail(
  record: StoredTrail | null,
  graph: WorldGraph,
  pairs: PeakTrails,
  k: number,
): LaidTrail | null | undefined {
  if (!record) return undefined;
  const ends = trailEnds(graph, pairs, k);
  if (!ends.every((v, i) => v === record.ends[i])) return undefined;
  return record.trail && { ...record.trail, path: pairs.path[k]! };
}
