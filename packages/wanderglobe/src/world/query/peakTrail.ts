/**
 * What a game asks about the trail up a named peak (WP-2.124a): where it starts and ends, how long
 * it is and what it climbs, how it ends and why, and its line. Trails are laid on demand
 * (`OpenedWorld.trails`), so one may not be laid yet: `trails.trail(peak)` asks for it and tells
 * when it is there.
 */
import { Vec3d } from '../../core/vec3d';
import type { WorldGraph } from '../graph/graph';
import { trailDrawn } from '../walk/trails';
import type { LaidTrail } from '../walk/trails';
import type { PeakTrailLayer } from '../walk/trailLayer';

export interface PeakTrailRecord {
  state: 'laid';
  /** The peak in `WorldGraph.features`, and the village in `settlements` it starts from. */
  peak: number;
  settlement: number;
  /** Its two ends, unit directions. */
  start: Vec3d;
  end: Vec3d;
  /** Along the line, and the rises summed (m). */
  length: number;
  climb: number;
  /** At the top, on a shoulder at most 100 m under it, or short of both. */
  ends: LaidTrail['end'];
  /** What stopped it before the top: `slope`, `water`, or `effort` where the search gave up; null at the top. */
  reason: LaidTrail['reason'];
  /** Its end under the peak (m), and whether it is drawn (`TRAIL_DRAWN_UNDER`). */
  under: number;
  drawn: boolean;
  /** The line: unit directions, the ground there (m), and whether the way on from each point is a
   * footpath (1) or a goat path (0). */
  points: Float64Array;
  heights: Float32Array;
  soft: Uint8Array;
}

export type PeakTrailAnswer =
  | PeakTrailRecord
  /** It has a trail that is not laid yet, or was not asked for since the world opened. */
  | { state: 'not laid'; peak: number; settlement: number }
  /** No village is near enough, there is no place to stand at an end, or the trails are off. */
  | { state: 'none'; peak: number };

/** The trail up peak `peak` (`WorldGraph.features`) of an opened world. */
export function peakTrailOf(
  world: { graphWorld: { graph: WorldGraph }; trails: PeakTrailLayer | null },
  peak: number,
): PeakTrailAnswer {
  const t = world.trails ? world.trails.peek(peak) : null;
  if (t === null) return { state: 'none', peak };
  if (t === undefined) {
    const pairs = world.graphWorld.graph.peakTrails!;
    return { state: 'not laid', peak, settlement: pairs.settlement[pairs.peak.indexOf(peak)]! };
  }
  const { points, heights, soft, length, climb, reason, under } = t;
  const n = points.length;
  return {
    state: 'laid',
    peak,
    settlement: t.settlement,
    start: new Vec3d(points[0], points[1], points[2]),
    end: new Vec3d(points[n - 3], points[n - 2], points[n - 1]),
    ends: t.end,
    drawn: trailDrawn(t),
    ...{ length, climb, reason, under, points, heights, soft },
  };
}
