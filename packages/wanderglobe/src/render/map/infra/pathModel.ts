/**
 * The paths on the world map (WP-2.6 part E, visual-style Part II,
 * Settlements and Infrastructure): footpaths, game trails and the tracks over them
 * (WP-2.191a), in the Region band alone.
 *
 * - **Data.** The eager alignment record (D-582): the same routed lines the
 *   world view draws — a path on the map goes where the path on the ground
 *   goes, fords and all, not the two-point chord the graph keeps.
 * - **Generalization.** Each line is simplified (Ramer–Douglas–Peucker over
 *   the unit sphere) to `PATH_SIMPLIFY` of error, half a pixel at the floor on
 *   a full screen, so the layer draws tens of thousands of segments — the
 *   tracks' own count — where the record holds hundreds of thousands of
 *   points.
 * - **Style.** Part II's smallest routes, under the tracks: a footpath a fine
 *   dash in walked-earth brown, a game trail a fainter, sparser dash in the
 *   track's khaki. A track is a fine unbroken line. None carries a casing or a name.
 * - **Not laid yet** (WP-2.174b, D-1120): a path still to be laid is a straight dash between its
 *   anchors, sparser than its class's own, until its line is there (`buildDashOverlays`).
 */
import { CLASS_KEYS, NETWORK, onGround } from '../../../world/networks/link';
import type { LinkTask, Network } from '../../../world/networks/link';
import type { Alignments } from '../../../world/networks/alignments';
import { PathClass } from '../../../world/graph/graph';
import { densify } from '../overlays/mapOverlayModel';
import type { LineStyle, MapOverlays, OverlayLine } from '../overlays/mapOverlayModel';
import type { ZoomBand } from '../zoomBands';

/** The map's path layer, under the roads and the tracks. */
export type PathLayer = 'paths';
export const PATH_LAYERS: readonly PathLayer[] = ['paths'];
export type PathOverlays = MapOverlays<PathLayer>;

/** The paths draw in the Region band alone (P-016: the closest band). */
const REGION: readonly ZoomBand[] = ['region'];

/**
 * Simplification error (m). The map's finest view is the floor, about 185 m to
 * the pixel on a full screen, so 100 m is half a pixel there and a quarter at
 * the Region band's ceiling.
 */
export const PATH_SIMPLIFY = 100;

/** What the layer draws: a path's class, or a track. */
type MapPath = PathClass | typeof TRACK;
const TRACK = 2;

/** Ink and dash (CSS px) by PathClass: the footpath, then the game trail; then the track. */
export const PATH_STYLES: readonly LineStyle[] = [
  {
    color: 0x8c7860,
    width: 0.85,
    casing: 0,
    casingOpacity: 0,
    dash: 6,
    duty: 0.6,
    roundEnds: false,
    teeth: null,
  },
  {
    color: 0x9c8a6a,
    width: 0.65,
    casing: 0,
    casingOpacity: 0,
    dash: 5,
    duty: 0.4,
    roundEnds: false,
    teeth: null,
  },
  {
    color: 0x9c8a6a,
    width: 0.9,
    casing: 0,
    casingOpacity: 0,
    dash: 0,
    duty: 1,
    roundEnds: false,
    teeth: null,
  },
];
export const TRACK_STYLE: LineStyle = PATH_STYLES[TRACK]!;

type Dir = [number, number, number];

/** Perpendicular distance of `p` from the chord `a`–`b`, in meters on `radius`. */
function chordError(p: Dir, a: Dir, b: Dir, radius: number): number {
  const ab: Dir = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(ab[0], ab[1], ab[2]) || 1;
  const ap: Dir = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
  const along = (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / len;
  const d: Dir = [
    ap[0] - (along / len) * ab[0],
    ap[1] - (along / len) * ab[1],
    ap[2] - (along / len) * ab[2],
  ];
  return Math.hypot(d[0], d[1], d[2]) * radius;
}

/**
 * Ramer–Douglas–Peucker over unit directions, keeping the ends: the indices
 * that stay, in order. A path link holds at most a few hundred points, so the
 * recursion is shallow.
 */
function simplifyRange(pts: Dir[], radius: number, tol: number, lo: number, hi: number): number[] {
  if (hi - lo < 2) return hi === lo ? [lo] : [lo, hi];
  let worst = -1;
  let err = -1;
  for (let i = lo + 1; i < hi; i++) {
    const e = chordError(pts[i]!, pts[lo]!, pts[hi]!, radius);
    if (e > err) {
      err = e;
      worst = i;
    }
  }
  if (err <= tol) return [lo, hi];
  const left = simplifyRange(pts, radius, tol, lo, worst);
  const right = simplifyRange(pts, radius, tol, worst, hi);
  return [...left, ...right.slice(1)];
}

/**
 * The map line of a path of class `cls` through `pts`, simplified; null under two points. With
 * `step`, its points lie so far apart (m) at most.
 */
function overlayLine(
  pts: Dir[],
  radius: number,
  cls: MapPath,
  step?: number,
): OverlayLine<PathLayer> | null {
  if (pts.length < 2) return null;
  const kept = simplifyRange(pts, radius, PATH_SIMPLIFY, 0, pts.length - 1);
  return {
    layer: 'paths',
    points: densify(Float64Array.from(kept.flatMap((i) => pts[i]!)), step && step / radius),
    style: PATH_STYLES[cls]!,
    bands: REGION,
  };
}

/**
 * A trail up a peak as the map needs it (`LaidTrail`): unit directions, x, y, z after another, and
 * the ground's height at each (m).
 */
export interface TrailLine {
  readonly points: Float64Array;
  readonly heights: Float32Array;
}

/**
 * The ink of a trail up a peak (WP-2.124a). It climbs over dark rock and over snow, where the
 * footpaths' thin brown is lost on the one or the other: a darker brown in a soft pale casing reads
 * on both.
 */
export const PEAK_TRAIL_STYLE: LineStyle = {
  color: 0x6b3f28,
  width: 1.1,
  casing: 0.9,
  casingOpacity: 0.6,
  dash: 6,
  duty: 0.65,
  roundEnds: false,
  teeth: null,
};

/** A trail's points on the map lie no farther apart (m): as near as the relief's vertices. */
const TRAIL_STEP = 380;

/**
 * The trails up the peaks as map lines (`PEAK_TRAIL_STYLE`). Each lies at its own heights: the
 * heights of the coarse cells, on which the other lines lie, run far under a mountain's slopes.
 */
export function buildTrailOverlays(trails: readonly TrailLine[], radius: number): PathOverlays {
  const lines = trails.flatMap(({ points, heights }) => {
    const pts = Array.from({ length: points.length / 3 }, (_, i): Dir => [
      points[i * 3]!,
      points[i * 3 + 1]!,
      points[i * 3 + 2]!,
    ]);
    const line = overlayLine(pts, radius, PathClass.Footpath, TRAIL_STEP);
    if (!line) return [];
    const near = (i: number): number => {
      const [x, y, z] = line.points.subarray(i * 3, i * 3 + 3);
      let best = 0;
      let least = Infinity;
      pts.forEach((p, k) => {
        const d = (p[0] - x!) ** 2 + (p[1] - y!) ** 2 + (p[2] - z!) ** 2;
        if (d < least) [least, best] = [d, k];
      });
      return heights[best]!;
    };
    return {
      ...line,
      style: PEAK_TRAIL_STYLE,
      heights: Float32Array.from({ length: line.points.length / 3 }, (_, i) => near(i)),
    };
  });
  return { lines, marks: [] };
}

/** The order they are drawn in, the last over the others. */
const DRAWN: readonly MapPath[] = [PathClass.Trail, PathClass.Footpath, TRACK];

/** The dash of a path not laid yet, by its class's ink. */
const UNLAID: readonly LineStyle[] = PATH_STYLES.map((s) => ({ ...s, dash: 9, duty: 0.35 }));

/** Paths not laid yet as straight dashes, trails under footpaths under tracks. */
export function buildDashOverlays(
  tasks: readonly Pick<LinkTask, 'anchors' | 'cls'>[],
): PathOverlays {
  const classOf = (t: Pick<LinkTask, 'cls'>): MapPath =>
    t.cls === 'track' ? TRACK : t.cls === 'trail' ? PathClass.Trail : PathClass.Footpath;
  const lines = (cls: MapPath) =>
    tasks
      .filter((t) => classOf(t) === cls)
      .map((t): OverlayLine<PathLayer> => ({
        layer: 'paths',
        points: densify(t.anchors),
        style: UNLAID[cls]!,
        bands: REGION,
      }));
  return { lines: DRAWN.flatMap(lines), marks: [] };
}

/** The record's class keys of the two path classes (CLASS_KEYS indices). */
const FOOT = CLASS_KEYS.indexOf('footpath');
const TRAIL = CLASS_KEYS.indexOf('trail');

/** The paths and tracks of an alignment record as map lines, in their order. */
export function buildPathOverlays(al: Alignments): PathOverlays {
  const byClass: OverlayLine<PathLayer>[][] = [[], [], []];
  for (let k = 0; k < al.count; k++) {
    if (!onGround(al.network[k] as Network)) continue;
    const key = al.cls[al.offsets[k]!]!;
    const path = key === TRAIL ? PathClass.Trail : key === FOOT ? PathClass.Footpath : null;
    const cls: MapPath | null = al.network[k] === NETWORK.Track ? TRACK : path;
    if (cls === null) continue;
    const from = al.offsets[k]!;
    const to = al.offsets[k + 1]!;
    if (to - from < 2) continue;
    const pts: Dir[] = [];
    for (let i = from; i < to; i++) {
      const x = al.origin[k * 3]! + al.offset[i * 3]!;
      const y = al.origin[k * 3 + 1]! + al.offset[i * 3 + 1]!;
      const z = al.origin[k * 3 + 2]! + al.offset[i * 3 + 2]!;
      const l = Math.hypot(x, y, z) || 1;
      pts.push([x / l, y / l, z / l]);
    }
    const line = overlayLine(pts, al.radius, cls);
    if (line) byClass[cls]!.push(line);
  }
  return { lines: DRAWN.flatMap((cls) => byClass[cls]!), marks: [] };
}
