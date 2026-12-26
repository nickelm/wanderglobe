/**
 * The drawn ground before the edits, as one function the world and the renderer share
 * (WP-2.93a): the finest baked data tile's heights through Catmull-Rom (`dataHeight`), plus
 * the render detail's octaves, whose amplitude follows the data's local relief
 * (`renderDetail`). The renderer's surface sampler (`tileMesh.ts`) and the alignment's ground
 * (`networks/fineGround.ts`) both read these, so the profile balances cut and fill on the
 * ground the meshes draw.
 */
import { directionToCubeFace } from '../core/coords';
import type { CubeFaceUv } from '../core/coords';
import type { Noise3 } from '../core/noise';
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../core/tiles';
import type { TileKey } from '../core/tiles';
import type { Vec3d } from '../core/vec3d';
import { highBandWeight } from './edits/stack';
import { formsKeep, withForms } from './forms/formShape';

/** A data tile's heights: TILE_STRIDE² physical heights (m), border included. */
export interface TileHeights {
  key: TileKey;
  height: Float32Array;
  /** The big forms that reach the tile (WP-2.155), which the ground below stands on. */
  forms?: Float32Array;
}

/**
 * Catmull-Rom weights of the four samples round a fraction t (WP-2.40c): the curve passes
 * through the samples and its slope is continuous across them.
 */
function catmullRom(t: number, w: number[]): void {
  const t2 = t * t;
  const t3 = t2 * t;
  w[0] = 0.5 * (-t3 + 2 * t2 - t);
  w[1] = 0.5 * (3 * t3 - 5 * t2 + 2);
  w[2] = 0.5 * (-3 * t3 + 4 * t2 + t);
  w[3] = 0.5 * (t3 - t2);
}
const WX = [0, 0, 0, 0];
const WY = [0, 0, 0, 0];

/**
 * The data's height at fractional sample coordinates (clamped into the border): Catmull-Rom
 * through the 4 × 4 samples round the point, which meets the samples where they lie and keeps
 * the slope continuous between them (WP-2.40c). Bilinear before, whose slope broke at every
 * sample line, so the levels from 9 on drew each 48 m cell as an almost flat patch with a crease
 * round it, which the flat facets shaded as a square. Its outer samples stay on the data's cube
 * face: along a face's edge both faces then read the same samples, also by a cube corner,
 * where the borders beyond the corner differ; at a sample it reads that sample alone.
 *
 * Where a big form stands (`TileHeights.forms`, WP-2.155) the samples hold its coarse surface,
 * and the height is the form's own, over it.
 */
export function dataHeight(data: TileHeights, fx: number, fy: number): number {
  const h = sampledHeight(data, fx, fy);
  return data.forms ? withForms(data.forms, h, fx, fy) : h;
}

/**
 * The share of the ground's own small relief (the render detail, the fine relief, its stamps) at
 * fractional sample coordinates: 1 but on a big form, whose shape has its own.
 */
export function smallRelief(data: TileHeights, fx: number, fy: number): number {
  return data.forms ? formsKeep(data.forms, dataHeight(data, fx, fy), fx, fy) : 1;
}

/** `dataHeight` through the samples alone. */
function sampledHeight(data: TileHeights, fx: number, fy: number): number {
  const lo = -TILE_BORDER;
  const hi = TILE_TEXELS + TILE_BORDER;
  const x = Math.min(hi, Math.max(lo, fx));
  const y = Math.min(hi, Math.max(lo, fy));
  const x0 = Math.min(hi - 1, Math.floor(x));
  const y0 = Math.min(hi - 1, Math.floor(y));
  catmullRom(x - x0, WX);
  catmullRom(y - y0, WY);
  // The outer samples of the stencil stay on the face (in the data's coordinates, within its
  // border); the two round the point are read wherever they lie, as bilinear read them.
  const n = TILE_TEXELS << data.key.level;
  const ox = data.key.x * TILE_TEXELS;
  const oy = data.key.y * TILE_TEXELS;
  const xLo = Math.min(x0, Math.max(lo, -ox));
  const xHi = Math.max(x0 + 1, Math.min(hi, n - ox));
  const yLo = Math.min(y0, Math.max(lo, -oy));
  const yHi = Math.max(y0 + 1, Math.min(hi, n - oy));
  const h = data.height;
  // Relative to the sample at (x0, y0), so float32 on the GPU keeps millimeters.
  const base = h[(y0 + TILE_BORDER) * TILE_STRIDE + x0 + TILE_BORDER]!;
  const i0 = Math.min(xHi, Math.max(xLo, x0 - 1)) + TILE_BORDER;
  const i1 = Math.min(xHi, Math.max(xLo, x0)) + TILE_BORDER;
  const i2 = Math.min(xHi, Math.max(xLo, x0 + 1)) + TILE_BORDER;
  const i3 = Math.min(xHi, Math.max(xLo, x0 + 2)) + TILE_BORDER;
  const w0 = WX[0]!;
  const w1 = WX[1]!;
  const w2 = WX[2]!;
  const w3 = WX[3]!;
  let sum = 0;
  for (let b = 0; b < 4; b++) {
    const o = (Math.min(yHi, Math.max(yLo, y0 + b - 1)) + TILE_BORDER) * TILE_STRIDE;
    sum +=
      WY[b]! *
      (w0 * (h[o + i0]! - base) +
        w1 * (h[o + i1]! - base) +
        w2 * (h[o + i2]! - base) +
        w3 * (h[o + i3]! - base));
  }
  return base + sum;
}

/** The Catmull-Rom weights' derivatives at a fraction t. */
function catmullRomSlope(t: number, w: number[]): void {
  const t2 = t * t;
  w[0] = 0.5 * (-3 * t2 + 4 * t - 1);
  w[1] = 0.5 * (9 * t2 - 10 * t);
  w[2] = 0.5 * (-9 * t2 + 8 * t + 1);
  w[3] = 0.5 * (3 * t2 - 2 * t);
}
const SX = [0, 0, 0, 0];
const SY = [0, 0, 0, 0];

/** The step (samples) of the differences the rise of a big form is taken by. */
export const FORM_RISE_STEP = 1 / 16;

/**
 * The data's rise per sample along x and y at fractional sample coordinates: `dataHeight`'s
 * gradient in closed form, from the same stencil (the fine relief's slope, fineRelief.ts; the
 * detail kernel's `bilGrad`); with big forms, by differences of them over the samples' own rise.
 */
export function dataGradient(
  data: TileHeights,
  fx: number,
  fy: number,
  out: { x: number; y: number },
): { x: number; y: number } {
  sampledGradient(data, fx, fy, out);
  const w = data.forms;
  if (!w) return out;
  const h = sampledHeight(data, fx, fy);
  const e = FORM_RISE_STEP;
  const { x, y } = out;
  out.x = (withForms(w, h + x * e, fx + e, fy) - withForms(w, h - x * e, fx - e, fy)) / (2 * e);
  out.y = (withForms(w, h + y * e, fx, fy + e) - withForms(w, h - y * e, fx, fy - e)) / (2 * e);
  return out;
}

function sampledGradient(
  data: TileHeights,
  fx: number,
  fy: number,
  out: { x: number; y: number },
): { x: number; y: number } {
  const lo = -TILE_BORDER;
  const hi = TILE_TEXELS + TILE_BORDER;
  const x = Math.min(hi, Math.max(lo, fx));
  const y = Math.min(hi, Math.max(lo, fy));
  const x0 = Math.min(hi - 1, Math.floor(x));
  const y0 = Math.min(hi - 1, Math.floor(y));
  catmullRom(x - x0, WX);
  catmullRom(y - y0, WY);
  catmullRomSlope(x - x0, SX);
  catmullRomSlope(y - y0, SY);
  const n = TILE_TEXELS << data.key.level;
  const ox = data.key.x * TILE_TEXELS;
  const oy = data.key.y * TILE_TEXELS;
  const xLo = Math.min(x0, Math.max(lo, -ox));
  const xHi = Math.max(x0 + 1, Math.min(hi, n - ox));
  const yLo = Math.min(y0, Math.max(lo, -oy));
  const yHi = Math.max(y0 + 1, Math.min(hi, n - oy));
  const h = data.height;
  const base = h[(y0 + TILE_BORDER) * TILE_STRIDE + x0 + TILE_BORDER]!;
  let gx = 0;
  let gy = 0;
  for (let b = 0; b < 4; b++) {
    const j = Math.min(yHi, Math.max(yLo, y0 + b - 1));
    let row = 0;
    let slope = 0;
    for (let a = 0; a < 4; a++) {
      const i = Math.min(xHi, Math.max(xLo, x0 + a - 1));
      const d = h[(j + TILE_BORDER) * TILE_STRIDE + i + TILE_BORDER]! - base;
      row += WX[a]! * d;
      slope += SX[a]! * d;
    }
    gx += WY[b]! * slope;
    gy += SY[b]! * row;
  }
  out.x = gx;
  out.y = gy;
  return out;
}

/** The render detail's wavelengths (m): from 100 m, halving, down to `floor`. */
export function detailOctaves(floor: number): number[] {
  const out: number[] = [];
  for (let lambda = 100; lambda >= floor; lambda /= 2) out.push(lambda);
  return out;
}

/**
 * The render detail at a unit direction (m): its octaves `lambdas` on the planet of `radius`
 * m, their amplitude following `relief`, the data's rise over two samples across and along.
 */
export function renderDetail(
  dir: Readonly<Vec3d>,
  relief: number,
  lambdas: readonly number[],
  radius: number,
  noise: Noise3,
): number {
  let detail = 0;
  for (const lambda of lambdas) {
    const f = radius / lambda;
    detail += 0.12 * (0.5 + relief) * (lambda / 100) * noise.noise(dir.x * f, dir.y * f, dir.z * f);
  }
  return detail;
}

/** The render detail at a point and its high band (`renderDetailBands`). */
export interface DetailBands {
  /** The render detail (m), as `renderDetail` gives it. */
  detail: number;
  /** Its share above the edits' cutoff (m): what a strict edit keeps `κ` of (WP-2.102). */
  high: number;
}

/**
 * The render detail and its high band at `DETAIL.cutoff` (the edit stack's, D-546, WP-2.102):
 * each octave weighted by `highBandWeight`, as the detail kernel's `detailed` sums them.
 */
export function renderDetailBands(
  dir: Readonly<Vec3d>,
  relief: number,
  lambdas: readonly number[],
  radius: number,
  noise: Noise3,
  out: DetailBands = { detail: 0, high: 0 },
): DetailBands {
  let detail = 0;
  let high = 0;
  for (const lambda of lambdas) {
    const f = radius / lambda;
    const term =
      0.12 * (0.5 + relief) * (lambda / 100) * noise.noise(dir.x * f, dir.y * f, dir.z * f);
    detail += term;
    high += highBandWeight(lambda) * term;
  }
  out.detail = detail;
  out.high = high;
  return out;
}

/**
 * The level whose vertex spacing ends the render detail's octaves by default (D-175's
 * `RENDER_DETAIL.finestLevel`, 24 m on the 500 km planet), and the segments per tile edge of
 * the renderer's meshes: the drawn ground's octaves are those of 2 × that spacing and longer.
 */
export const DRAWN_DETAIL_LEVEL = 9;
const DRAWN_TILE_SEGMENTS = 64;

/**
 * The render detail's octaves the drawn ground carries at the finest levels by default
 * (100 and 50 m on the 500 km planet): the profile's ground reads these whatever the app's
 * `?detailLevel` switch draws, so the record stays a function of the seed.
 */
export function drawnDetailOctaves(radius: number): number[] {
  const spacing = ((Math.PI / 2) * radius) / ((1 << DRAWN_DETAIL_LEVEL) * DRAWN_TILE_SEGMENTS);
  return detailOctaves(2 * spacing);
}

/**
 * The drawn ground before the edits at a unit direction (physical m): data tile `data`
 * (the finest baked level's tile holding `dir`) through `dataHeight`, plus the render detail
 * `lambdas` on land, its relief taken at the point as the renderer's surface sampler takes it
 * (along a cube face's edge, from the samples along the edge alone).
 */
export function drawnBaseHeight(
  data: TileHeights,
  dir: Readonly<Vec3d>,
  radius: number,
  lambdas: readonly number[],
  noise: Noise3,
  uv: CubeFaceUv = { face: 0, u: 0, v: 0 },
): number {
  return drawnBaseHeightAt(data, directionToCubeFace(dir, uv), dir, radius, lambdas, noise);
}

/** `drawnBaseHeight` with the direction's cube-face coordinates `uv` given. */
export function drawnBaseHeightAt(
  data: TileHeights,
  uv: Readonly<CubeFaceUv>,
  dir: Readonly<Vec3d>,
  radius: number,
  lambdas: readonly number[],
  noise: Noise3,
): number {
  const n = TILE_TEXELS << data.key.level;
  const gx = uv.u * n;
  const gy = uv.v * n;
  const fx = gx - data.key.x * TILE_TEXELS;
  const fy = gy - data.key.y * TILE_TEXELS;
  const h = dataHeight(data, fx, fy);
  if (lambdas.length === 0 || h <= 0) return h;
  const across = Math.abs(dataHeight(data, fx + 1, fy) - dataHeight(data, fx - 1, fy));
  const along = Math.abs(dataHeight(data, fx, fy + 1) - dataHeight(data, fx, fy - 1));
  const onU = gx === 0 || gx === n;
  const onV = gy === 0 || gy === n;
  const rise = onU && onV ? 0 : onU ? 2 * along : onV ? 2 * across : across + along;
  const relief = rise * smallRelief(data, fx, fy);
  return h + renderDetail(dir, relief, lambdas, radius, noise);
}
