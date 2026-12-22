/**
 * How far a point of the ground lies in a hollow (1) or on a rib (−1): what the snow keeps to
 * (WP-2.15a, D-248). Snow fills gullies and hollows and leaves convex ribs bare.
 *
 * The value is of the place, not of the mesh that draws it: the level-6 data's curvature over
 * 96 m each way (the ground round the point less the ground there, on the data's own lattice and
 * smoothly between its samples), drawn to a whole hollow by the depth of a gully the point lies in,
 * out to a lip past its walls (fineStamps.ts), whatever slope the gully cuts.
 * So every level's vertex at a place holds the same value, and a tile's border shows no seam. The
 * first level that carries it (`minLevel`, vertices 96 m apart) morphs it in from none, as a level
 * morphs its heights; the levels above have too few vertices to draw a gully's snow.
 *
 * A slot carries a vertex's own value and its parent's in five bits each beside the farmable bit
 * (`packHollow`): whole numbers below 2048, which a half float holds exactly.
 */
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../core/tiles';
import type { FineData } from './fineRelief';

export const GROUND_HOLLOW = {
  /** The coarsest level whose vertices carry it. */
  minLevel: 7,
  /** The curvature's reach in data samples (48 m), and the rise (m) that makes 0.7 of a hollow. */
  reach: 2,
  rise: 9,
  /**
   * The gully's depth (m) that makes half of its share, and its share: slow enough at the rim that
   * the snow's edge runs over several vertices of a flank, not along the teeth of one.
   */
  dug: 4,
  share: 2.4,
  /** Steps from none to a whole hollow or rib. */
  steps: 15,
} as const;

/**
 * The hollow at data place (fx, fy) of a level-6 tile, `edge` samples from its cube face's edge
 * (whose far samples the next face does not share: none there), in a gully `dug` m deep.
 */
export function hollowAt(
  data: FineData,
  fx: number,
  fy: number,
  dug: number,
  edge: number,
): number {
  const G = GROUND_HOLLOW;
  const x0 = Math.min(TILE_TEXELS - 1, Math.max(0, Math.floor(fx)));
  const y0 = Math.min(TILE_TEXELS - 1, Math.max(0, Math.floor(fy)));
  const s = (t: number) => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  };
  const tx = s(fx - x0);
  const ty = s(fy - y0);
  const h = (i: number, j: number) =>
    data.height[(j + TILE_BORDER) * TILE_STRIDE + i + TILE_BORDER]!;
  const curve = (i: number, j: number) =>
    (h(i - G.reach, j) - h(i, j)) / 4 +
    (h(i + G.reach, j) - h(i, j)) / 4 +
    (h(i, j - G.reach) - h(i, j)) / 4 +
    (h(i, j + G.reach) - h(i, j)) / 4;
  const a = curve(x0, y0) * (1 - tx) + curve(x0 + 1, y0) * tx;
  const b = curve(x0, y0 + 1) * (1 - tx) + curve(x0 + 1, y0 + 1) * tx;
  const c = (a * (1 - ty) + b * ty) * Math.min(1, edge / 4);
  const base = c / Math.sqrt(c * c + G.rise * G.rise);
  // A gully is a hollow on a rib too: it takes the place of what the slope round it is.
  const g = Math.min(1, (G.share * dug) / (dug + G.dug));
  return base + (1 - base) * g;
}

/** The hollow in whole steps, as a slot keeps it. */
export const hollowSteps = (h: number) => Math.floor(h * GROUND_HOLLOW.steps + 0.5);

/** A slot's farmable bit with the vertex's hollow and its parent's (whole steps). */
export const packHollow = (farm: number, own: number, parent: number): number =>
  (farm > 0.5 ? 1 : 0) + ((own & 31) << 1) + ((parent & 31) << 6);

/** What `packHollow` put together: the farmable bit, the hollow and the parent's (−1..1). */
export function unpackHollow(x: number): { farm: number; own: number; parent: number } {
  const w = Math.round(x);
  const signed = (q: number) => (q > 15 ? q - 32 : q) / GROUND_HOLLOW.steps;
  return { farm: w & 1, own: signed((w >> 1) & 31), parent: signed((w >> 6) & 31) };
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/**
 * `hollowAt`, `hollowSteps` and `packHollow` in WGSL, for the detail kernel (its `sampleAt`,
 * TEXELS).
 */
export const GROUND_HOLLOW_WGSL = /* wgsl */ `
fn hollowCurve(i: i32, j: i32) -> f32 {
  let h = bitcast<f32>(sampleAt(i, j).x);
  return (bitcast<f32>(sampleAt(i - ${GROUND_HOLLOW.reach}, j).x) - h) / 4.0
    + (bitcast<f32>(sampleAt(i + ${GROUND_HOLLOW.reach}, j).x) - h) / 4.0
    + (bitcast<f32>(sampleAt(i, j - ${GROUND_HOLLOW.reach}).x) - h) / 4.0
    + (bitcast<f32>(sampleAt(i, j + ${GROUND_HOLLOW.reach}).x) - h) / 4.0;
}
/** The data's part of the hollow at data place q, m the samples to the face's edge. */
fn hollowBase(q: vec2f, edge: f32) -> f32 {
  let p0 = clamp(floor(q), vec2f(0.0), vec2f(f32(TEXELS - 1)));
  let t0 = clamp(q - p0, vec2f(0.0), vec2f(1.0));
  let t = t0 * t0 * (3.0 - 2.0 * t0);
  let i = vec2i(p0);
  let a = hollowCurve(i.x, i.y) * (1.0 - t.x) + hollowCurve(i.x + 1, i.y) * t.x;
  let b = hollowCurve(i.x, i.y + 1) * (1.0 - t.x) + hollowCurve(i.x + 1, i.y + 1) * t.x;
  let c = (a * (1.0 - t.y) + b * t.y) * min(1.0, edge / 4.0);
  return c / sqrt(c * c + ${f(GROUND_HOLLOW.rise ** 2)});
}
fn hollowSteps(base: f32, dug: f32) -> u32 {
  let g = min(1.0, ${f(GROUND_HOLLOW.share)} * dug / (dug + ${f(GROUND_HOLLOW.dug)}));
  let h = base + (1.0 - base) * g;
  return bitcast<u32>(i32(floor(h * ${f(GROUND_HOLLOW.steps)} + 0.5))) & 31u;
}
fn packHollow(farm: f32, own: u32, parent: u32) -> f32 {
  return f32(select(0u, 1u, farm > 0.5) + (own << 1u) + (parent << 6u));
}
`;
