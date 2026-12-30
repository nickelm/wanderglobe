/**
 * Causeways in the terrain (D-102): road stretches filled deeper than their class's
 * deepest fill (6 m on a great road, 4 m on a cart road since WP-2.93, D-503; `causeways`
 * in alignments.ts) whose fill banks the terrain
 * shader faces as dressed stone, courses and joints drawn from the bank's own
 * position (`RoadShading.coverage` finds the bank, `masonry` draws it). The
 * banks stay the one height function's (Rule 12): nothing here changes a height.
 *
 * Each road segment's code in the road tables (RiverTables' `codes`, packed with
 * its width) carries its surface and, on a causeway, its fill in FILL_STEP m
 * steps, rounded up: code = surface + SURFACE_CODES × steps. The shader bounds a
 * bank by it, out to the fill times the bank's run from the formation's edge.
 */
import { RoadSurface } from '../../../world/graph/graph';
import { causeways } from '../../../world/networks/alignments';
import type { Alignments } from '../../../world/networks/alignments';

/**
 * Road surfaces (`RoadSurface`) a code holds below the fill: the roads' three, and the
 * paths' two marks (WP-2.6), which never carry a fill — a path edits no ground (D-066).
 */
export const SURFACE_CODES = 5;
/**
 * A track's code (WP-2.191a): a footpath's with a step of fill, which no path carries, so the
 * tables and the roads' shading are as they were and a fragment knows its two ruts by it.
 */
export const TRACK_CODE = RoadSurface.Footpath + SURFACE_CODES;
/** An old road's code (WP-3.8b): a game trail's with a step of fill, told from a track's by its surface. */
export const OLD_CODE = RoadSurface.Trail + SURFACE_CODES;
/** Meters of fill per step of a code. */
export const FILL_STEP = 2;
/** Most fill steps a code holds (30 m, beyond ARCH_FILL). */
export const MAX_FILL_STEPS = 15;

/** The segment code of a road of `surface` whose banks are faced over `fill` m (0: earth banks). */
export function roadCode(surface: number, fill = 0): number {
  const steps = fill > 0 ? Math.min(MAX_FILL_STEPS, Math.ceil(fill / FILL_STEP)) : 0;
  return surface + SURFACE_CODES * steps;
}

/** A segment code's surface and faced fill (m, a multiple of FILL_STEP; 0 for earth banks). */
export function decodeRoadCode(code: number): { surface: number; fill: number } {
  const steps = Math.floor(code / SURFACE_CODES);
  return { surface: code - steps * SURFACE_CODES, fill: steps * FILL_STEP };
}

/**
 * Per point of `al`: its fill (m, design less ground) where it lies on a causeway, else 0.
 * A segment is faced where either end is, with the larger fill (`segmentFill`).
 */
export function causewayFill(al: Alignments): Float32Array {
  const out = new Float32Array(al.design.length);
  for (const [, i0, i1] of causeways(al))
    for (let i = i0; i <= i1; i++) out[i] = al.design[i]! - al.ground[i]!;
  return out;
}

/** The faced fill (m) of the segment from point `i` to `i + 1`: the larger of its ends'. */
export function segmentFill(fill: Float32Array, i: number): number {
  return Math.max(fill[i] ?? 0, fill[i + 1] ?? 0);
}
