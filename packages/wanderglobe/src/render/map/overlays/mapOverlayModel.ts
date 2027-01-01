/**
 * The map's overlay model: lines and marks for the overlay layer (mapOverlayLayer.ts),
 * which draws the map's roads, bridges and site symbols with it. Pure
 * TypeScript: tests run it on generated worlds without a GPU.
 *
 * Widths, dashes and mark sizes are CSS pixels; the layer converts them per frame.
 * Lines are densified to great-circle steps of at most `MAX_STEP`, so they can be
 * draped on the relief.
 */
import { localFrame } from '../../../core/greatCircle';
import { polylinePoint } from '../../../world/graph/graph';
import type { Point } from '../../../world/graph/graph';
import type { ZoomBand } from '../zoomBands';

/** The map's own overlay layers; the infrastructure model has its own (infra/infraModel.ts). */
export type OverlayLayer = 'marks';
export const OVERLAY_LAYERS: readonly OverlayLayer[] = ['marks'];

/** Dark lines and neutral marks. */
export const LINE_COLOR = 0x2a2a2a;
export const NEUTRAL_COLOR = 0x8c8c8c;
/** Pale casing under lines and marks, the label halo color. */
export const CASING_COLOR = 0xf4efe4;

/**
 * Icon badges: sites are pale tiles with a rim and symbol in their color. Sizes are CSS
 * px; the symbol fills SYMBOL_SHARE of the badge.
 */
export const SYMBOL_SHARE = { site: 0.64 } as const;

export function siteBadge(color: number, size: number): MarkBadge {
  return { shape: 'square', size, fill: CASING_COLOR, rim: color, rimWidth: 2 };
}

/** Teeth along a line: triangles on one side (an escarpment's ticks), spaced along the line. */
export interface TeethStyle {
  /** +1: on the line's left (looking from point 0 toward the end), −1: on its right. */
  side: 1 | -1;
  color: number;
  /** Base width, height and spacing (px). */
  base: number;
  height: number;
  period: number;
}

export interface LineStyle {
  color: number;
  /** Line width (px). */
  width: number;
  /** Pale casing width on each side (px) and its opacity; 0 for none. */
  casing: number;
  casingOpacity: number;
  /** Dash period (px) and the share of it drawn; period 0 for a solid line. */
  dash: number;
  duty: number;
  /** Round ends (true) or flat ends cut at the end point. */
  roundEnds: boolean;
  teeth: TeethStyle | null;
  /** Casing color (sRGB hex); the pale `CASING_COLOR` when absent. */
  casingColor?: number;
}

export interface OverlayLine<L extends string = OverlayLayer> {
  layer: L;
  /** Unit directions, xyz interleaved, at most MAX_STEP apart. */
  points: Float64Array;
  /** The ground's height at each point (m), where the line knows it closer than the layer. */
  heights?: Float32Array;
  style: LineStyle;
  bands: readonly ZoomBand[];
  /** A named line, for its label. */
  name?: string;
}

/**
 * Mark shapes. Arrowheads and diamonds are sized by `length` × `width`; the symbols
 * after them fit a square `length` px wide, drawn upright on screen unless `axis`
 * orients them (a bridge's road).
 */
export type MarkShape =
  | 'arrowhead'
  | 'diamond'
  | 'port'
  | 'factory'
  | 'refinery'
  | 'power-plant'
  | 'depot'
  | 'fuel-depot'
  | 'bridge'
  | 'star'
  | 'figure'
  | 'pointer'
  | 'dot'
  | PlaceShield;
/** The shields a game marks its places with: round, long and oval, or pointed at the foot. */
export type PlaceShield = 'shield-round' | 'shield-oval' | 'shield-pointed';
/** In code order: a shape's index is its code in the layer's shader, so new shapes go last. */
export const MARK_SHAPES: readonly MarkShape[] = [
  'arrowhead',
  'diamond',
  'port',
  'factory',
  'refinery',
  'power-plant',
  'depot',
  'fuel-depot',
  'bridge',
  'star',
  'figure',
  'pointer',
  'dot',
  'shield-round',
  'shield-oval',
  'shield-pointed',
];

/** A mark lying on the map at a point: its own frame is `axis` (along) and the left of it. */
export interface OverlayMark<L extends string = OverlayLayer> {
  layer: L;
  shape: MarkShape;
  point: Point;
  /** Unit tangent at the point: an arrowhead points along it. [0, 0, 0]: upright on screen. */
  axis: Point;
  /** Length along the axis and width across it (px). */
  length: number;
  width: number;
  color: number;
  /** Outline width (px) for hollow marks; 0 for filled. */
  outline: number;
  casing: number;
  bands: readonly ZoomBand[];
  /** Casing color (sRGB hex); the pale `CASING_COLOR` when absent. */
  casingColor?: number;
  /**
   * A badge behind a symbol: the mark faces the screen, the badge
   * fills a disc or rounded square of `size` px with a rim, and the symbol (`length`
   * px, in `color`) turns to `axis` as seen on screen. The casing rings the badge.
   */
  badge?: MarkBadge;
  /** Identifies a pickable mark, e.g. "site:12". */
  key?: string;
}

export interface MarkBadge {
  shape: 'disc' | 'square';
  size: number;
  fill: number;
  rim: number;
  rimWidth: number;
}

export interface MapOverlays<L extends string = OverlayLayer> {
  lines: OverlayLine<L>[];
  marks: OverlayMark<L>[];
}

/**
 * The mark of the view on the map (WP-2.88): where the free camera, the walker or the chase
 * camera is, as a pointer lying flat on the map and turned to the view's heading, in the
 * Part II figure mark's color (`#FFB347`) with a dark casing so it reads on the pale fills, the
 * snow and the night side alike. Sizes in CSS px; every band.
 */
export const HERE_MARK = {
  color: 0xffb347,
  casingColor: 0x2a2a2a,
  /** The pointer's length along the heading and its width across it (px). */
  length: 22,
  width: 22,
  casing: 1.6,
} as const;

/** The view's mark at unit direction `point`, facing `heading` (rad clockwise from north). */
export function hereMark<L extends string>(
  layer: L,
  point: Readonly<Point>,
  heading: number,
): OverlayMark<L> {
  const p = normalize(point);
  const { east, north } = localFrame(p);
  const s = Math.sin(heading);
  const c = Math.cos(heading);
  return {
    layer,
    shape: 'pointer',
    point: p,
    axis: normalize([
      east[0] * s + north[0] * c,
      east[1] * s + north[1] * c,
      east[2] * s + north[2] * c,
    ]),
    length: HERE_MARK.length,
    width: HERE_MARK.width,
    color: HERE_MARK.color,
    outline: 0,
    casing: HERE_MARK.casing,
    casingColor: HERE_MARK.casingColor,
    bands: ['globe', 'continent', 'region'],
  };
}

/** Longest great-circle step of a drawn line (radians on the unit sphere, about 10 km on Earth). */
export const MAX_STEP = 0.0016;

/** The polyline split so no great-circle step exceeds MAX_STEP. */
export function densify(points: Float64Array, maxStep = MAX_STEP): Float64Array {
  const n = points.length / 3;
  if (n < 2) return Float64Array.from(points);
  const out: number[] = [];
  for (let i = 0; i + 1 < n; i++) {
    const seg = greatCircle(polylinePoint(points, i), polylinePoint(points, i + 1), maxStep);
    // Every segment but the first starts where the last one ended.
    for (let k = i === 0 ? 0 : 3; k < seg.length; k++) out.push(seg[k]!);
  }
  return Float64Array.from(out);
}

/** Points along the great circle from a to b, at most `maxStep` apart, both ends included. */
export function greatCircle(
  a: Readonly<Point>,
  b: Readonly<Point>,
  maxStep = MAX_STEP,
): Float64Array {
  const angle = Math.acos(Math.max(-1, Math.min(1, dot3(a, b))));
  const steps = Math.max(1, Math.ceil(angle / maxStep));
  const s = Math.sin(angle);
  const out = new Float64Array((steps + 1) * 3);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const wa = s < 1e-12 ? 1 - t : Math.sin((1 - t) * angle) / s;
    const wb = s < 1e-12 ? t : Math.sin(t * angle) / s;
    const p = normalize([a[0] * wa + b[0] * wb, a[1] * wa + b[1] * wb, a[2] * wa + b[2] * wb]);
    out.set(p, i * 3);
  }
  return out;
}

function dot3(a: Readonly<Point>, b: Readonly<Point>): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function normalize(a: Readonly<Point>): Point {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
