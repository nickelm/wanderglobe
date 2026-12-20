/**
 * The art loop's per-band image metrics (WP-2.110a, P-046, Section 3): the five families —
 * palette distance (ΔE of the means and the sliced Wasserstein between the distributions),
 * value range and contrast, saturation and hue with distance, fog extinction toward the
 * horizon color, and edge softness — over the depth bands of bands.ts, with D-605's
 * whole-frame shadow figure. A concept is measured through the still's own depth and mask,
 * so its metrics compare within the same band structure.
 *
 * Locked code (P-046, Section 3): the loop's iterations never edit this file. The gate
 * figures these are judged against live in docs/art-loop/gates.json, which the loop cannot
 * edit either (D-605).
 */
import { BANDS, GROUND_BANDS, type Band } from './bands';
import { bandIndex } from './bands';
import { oklabImage, type OklabImage } from './oklab';

/** Per band, the pixel count the distributions and the fog fit sample to at most. */
const SAMPLES = 8192;
/** The sliced Wasserstein's fixed projections: directions of a Fibonacci sphere. */
const DIRECTIONS: readonly (readonly [number, number, number])[] = fibonacci(16);
/** Quantile levels the sliced Wasserstein compares the projections at. */
const LEVELS = 256;

/** `count` directions evenly spread over the sphere, deterministically (no seed to vary). */
function fibonacci(count: number): [number, number, number][] {
  const out: [number, number, number][] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    const z = 1 - (2 * i + 1) / count;
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    const phi = i * golden;
    out.push([r * Math.cos(phi), r * Math.sin(phi), z]);
  }
  return out;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  return s[s.length >> 1]!;
}

function percentile(sorted: number[] | Float32Array, f: number): number {
  return sorted[Math.round(f * (sorted.length - 1))]!;
}

/** One band's metrics. A band with no pixels carries zeros and null fog. */
export interface BandStats {
  pixels: number;
  /** The band's mean depth (m); null for sky. */
  meanDepth: number | null;
  /** The band's mean color in OKLab. */
  mean: { L: number; a: number; b: number };
  /** The band's mean linear color (chips and the fog's references). */
  meanLinear: [number, number, number];
  /** The chroma of the mean. */
  chroma: number;
  /** The hue of the mean, radians. */
  hue: number;
  /** The 5th, 50th and 95th percentiles of lightness. */
  value: { p5: number; p50: number; p95: number };
  /** The standard deviation of lightness (RMS contrast). */
  rmsContrast: number;
  /**
   * The fitted extinction of the band's pixels' colors toward the horizon color against
   * depth (1/m), against the near band's mean as the clear reference; null without a near
   * band, a horizon reference or eight usable samples.
   */
  fog: { extinction: number; samples: number } | null;
  /** The mean energy of the lightness gradient, and the variance of its Laplacian. */
  edge: { gradientEnergy: number; laplacianVariance: number };
}

/** A whole shot's metrics: its bands, and the figures that cross them. */
export interface ShotMetrics {
  bands: Record<Band, BandStats>;
  /**
   * Chroma's least-squares slope across the ground bands per decade of their mean depth
   * (negative: the air desaturates with distance); null with fewer than two ground bands.
   */
  chromaSlope: number | null;
  /** Hue's wrapped change (rad) between consecutive ground bands that both hold pixels. */
  hueShift: Record<string, number>;
  /** The fog's clear reference: the nearest ground band's mean linear color, or null without ground. */
  nearColor: [number, number, number] | null;
  /** The fog's target: the horizon band's mean linear color, else the far band's. */
  horizonColor: [number, number, number];
  /** The whole frame's darkest decile of pixels, its mean lightness (D-605's shadow figure). */
  darkestDecile: number;
}

/** A measured image: its metrics and, per band, the sampled lab triples the distances use. */
export interface Measurement {
  width: number;
  height: number;
  /** Each pixel's band ordinal, as `bandIndex` writes it. */
  bands: Uint8Array;
  metrics: ShotMetrics;
  /** Per band, `[L, a, b, …]` for the sliced Wasserstein; empty bands hold nothing. */
  samples: Partial<Record<Band, Float32Array>>;
}

/**
 * Measures one frame: `rgb` its bytes, `depth` its view depths in meters, `sky` its mask
 * (255 sky), all at `width` by `height`.
 */
export function measure(
  rgb: Uint8Array,
  depth: Float32Array,
  sky: Uint8Array,
  width: number,
  height: number,
): Measurement {
  const image = oklabImage(rgb, width, height);
  const bands = bandIndex(depth, sky);
  const n = width * height;
  const skyBand = BANDS.indexOf('sky');
  const per = BANDS.map(() => ({
    n: 0,
    sL: 0,
    sLL: 0,
    sDepth: 0,
    sA: 0,
    sB: 0,
    sR: 0,
    sG: 0,
    sU: 0,
    nEdge: 0,
    sGrad: 0,
    sLap: 0,
    sLapLap: 0,
  }));
  const counts = new Int32Array(BANDS.length);
  for (let i = 0; i < n; i++) counts[bands[i]!]++;
  // One pixel in each stride of a band joins the samples, so every band of every shot draws
  // its samples the same deterministic way.
  const stride = [...counts].map((c) => Math.max(1, Math.ceil(c / SAMPLES)));
  const cursor = new Int32Array(BANDS.length);
  const picked: number[][] = BANDS.map(() => []);
  const L = image.L;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x;
      const bi = bands[i]!;
      const p = per[bi]!;
      p.n++;
      p.sL += L[i]!;
      p.sLL += L[i]! * L[i]!;
      p.sA += image.a[i]!;
      p.sB += image.b[i]!;
      if (bi !== skyBand) p.sDepth += depth[i]!;
      p.sR += image.linear[i * 3]!;
      p.sG += image.linear[i * 3 + 1]!;
      p.sU += image.linear[i * 3 + 2]!;
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        // Edge softness on lightness: the gradient's energy and the Laplacian's variance,
        // over the band's interior pixels alone.
        const gx = (L[i + 1]! - L[i - 1]!) / 2;
        const gy = (L[i + width]! - L[i - width]!) / 2;
        const lap = L[i + 1]! + L[i - 1]! + L[i + width]! + L[i - width]! - 4 * L[i]!;
        p.nEdge++;
        p.sGrad += gx * gx + gy * gy;
        p.sLap += lap;
        p.sLapLap += lap * lap;
      }
      if (cursor[bi]! % stride[bi]! === 0) picked[bi].push(i);
      cursor[bi]++;
    }
  }
  const stats: Record<Band, BandStats> = {} as Record<Band, BandStats>;
  const samples: Partial<Record<Band, Float32Array>> = {};
  BANDS.forEach((band, bi) => {
    const p = per[bi]!;
    const mean = { L: p.sL / p.n, a: p.sA / p.n, b: p.sB / p.n };
    const lightness = picked[bi]!.map((i) => L[i]!);
    lightness.sort((x, y) => x - y);
    const varLap = p.nEdge ? Math.max(0, p.sLapLap / p.nEdge - (p.sLap / p.nEdge) ** 2) : 0;
    stats[band] = {
      pixels: p.n,
      meanDepth: bi === skyBand || !p.n ? null : p.sDepth / p.n,
      mean,
      meanLinear: [p.sR / p.n, p.sG / p.n, p.sU / p.n],
      chroma: Math.hypot(mean.a, mean.b),
      hue: Math.atan2(mean.b, mean.a),
      value: {
        p5: percentile(lightness, 0.05),
        p50: percentile(lightness, 0.5),
        p95: percentile(lightness, 0.95),
      },
      rmsContrast: p.n ? Math.sqrt(Math.max(0, p.sLL / p.n - (p.sL / p.n) ** 2)) : 0,
      fog: null,
      edge: {
        gradientEnergy: p.nEdge ? p.sGrad / p.nEdge : 0,
        laplacianVariance: varLap,
      },
    };
    const s = new Float32Array(picked[bi]!.length * 3);
    picked[bi]!.forEach((i, k) => {
      s[k * 3] = L[i]!;
      s[k * 3 + 1] = image.a[i]!;
      s[k * 3 + 2] = image.b[i]!;
    });
    samples[band] = s;
  });
  // The fog's clear reference: the nearest ground band with pixels — the near band on a
  // walk shot; on a vista the nearest ground sits past 50 m and the middle band holds it.
  const reference = GROUND_BANDS.find((b) => stats[b]!.pixels > 0) ?? null;
  const nearColor = reference ? stats[reference]!.meanLinear : null;
  const horizonColor: [number, number, number] = stats.horizon.pixels
    ? stats.horizon.meanLinear
    : stats.far.pixels
      ? stats.far.meanLinear
      : (nearColor ?? [0, 0, 0]);
  // The fog fit: each sampled ground pixel's share of its clear reference against its
  // depth, through an exponential extinction toward the horizon color.
  GROUND_BANDS.forEach((band) => {
    // The reference band itself is the clear color, not a fade: fit only what lies beyond it.
    if (!reference || !nearColor || BANDS.indexOf(band) <= BANDS.indexOf(reference)) return;
    const clear = nearColor;
    const idx = picked[BANDS.indexOf(band)]!;
    const sigmas: number[] = [];
    for (const i of idx) {
      const d = Math.max(1, depth[i]!);
      let t = 0;
      let ch = 0;
      for (let c = 0; c < 3; c++) {
        const den = clear[c] - horizonColor[c];
        if (Math.abs(den) < 0.01) continue;
        const num = image.linear[i * 3 + c]! - horizonColor[c];
        t += Math.min(1, Math.max(0.02, num / den));
        ch++;
      }
      if (!ch) continue;
      sigmas.push(-Math.log(t / ch) / d);
    }
    if (sigmas.length >= 8) {
      stats[band]!.fog = { extinction: median(sigmas), samples: sigmas.length };
    }
  });
  // Saturation and hue with distance: the chroma slope per decade of mean depth, and hue's
  // wrapped change between consecutive ground bands.
  const points = GROUND_BANDS.filter((b) => stats[b]!.pixels > 0).map((b) => [
    Math.log10(Math.max(1, stats[b]!.meanDepth ?? 1)),
    stats[b]!.chroma,
  ]);
  let chromaSlope: number | null = null;
  if (points.length >= 2) {
    const mx = points.reduce((s, p) => s + p[0], 0) / points.length;
    const my = points.reduce((s, p) => s + p[1], 0) / points.length;
    let num = 0;
    let den = 0;
    for (const [x, y] of points) {
      num += (x - mx) * (y - my);
      den += (x - mx) ** 2;
    }
    chromaSlope = den ? num / den : null;
  }
  const hueShift: Record<string, number> = {};
  for (let k = 1; k < GROUND_BANDS.length; k++) {
    const from = stats[GROUND_BANDS[k - 1]!]!;
    const to = stats[GROUND_BANDS[k]!]!;
    if (!from.pixels || !to.pixels) continue;
    hueShift[`${GROUND_BANDS[k - 1]}-${GROUND_BANDS[k]}`] =
      ((to.hue - from.hue + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  }
  return {
    width,
    height,
    bands,
    metrics: {
      bands: stats,
      chromaSlope,
      hueShift,
      nearColor,
      horizonColor,
      darkestDecile: darkestDecile(image),
    },
    samples,
  };
}

/** The whole frame's darkest decile of pixels, as its mean lightness. */
function darkestDecile(image: OklabImage): number {
  const bins = 4096;
  const count = new Float64Array(bins);
  const sum = new Float64Array(bins);
  const n = image.L.length;
  for (let i = 0; i < n; i++) {
    const b = Math.min(bins - 1, Math.max(0, Math.floor(image.L[i]! * bins)));
    count[b]++;
    sum[b] += image.L[i]!;
  }
  let taken = 0;
  let total = 0;
  for (let b = 0; b < bins && taken < n / 10; b++) {
    taken += count[b]!;
    total += sum[b]!;
  }
  return taken ? total / taken : 0;
}

/** The comparison of one band between two measurements. */
export interface BandComparison {
  /** ΔE between the bands' mean colors; null with an empty band on either side. */
  deltaE: number | null;
  /** The sliced Wasserstein distance between the bands' color distributions; null likewise. */
  wasserstein: number | null;
}

/** The per-band comparison of two measurements of the same shot (before and after, or a
 * render and its concept). */
export function compare(x: Measurement, y: Measurement): Record<Band, BandComparison> {
  const out = {} as Record<Band, BandComparison>;
  for (const band of BANDS) {
    if (!x.metrics.bands[band].pixels || !y.metrics.bands[band].pixels) {
      out[band] = { deltaE: null, wasserstein: null };
      continue;
    }
    const mx = x.metrics.bands[band].mean;
    const my = y.metrics.bands[band].mean;
    out[band] = {
      deltaE: Math.hypot(mx.L - my.L, mx.a - my.a, mx.b - my.b),
      wasserstein: slicedWasserstein(x.samples[band]!, y.samples[band]!),
    };
  }
  return out;
}

/**
 * The sliced Wasserstein-1 distance between two sets of lab samples: the mean, over the
 * fixed projections, of the distance between the projections' quantile pairs.
 */
function slicedWasserstein(x: Float32Array, y: Float32Array): number {
  const nx = x.length / 3;
  const ny = y.length / 3;
  const px = new Float32Array(nx);
  const py = new Float32Array(ny);
  let total = 0;
  for (const [dx, dy, dz] of DIRECTIONS) {
    for (let i = 0; i < nx; i++)
      px[i] = x[i * 3]! * dx + x[i * 3 + 1]! * dy + x[i * 3 + 2]! * dz;
    for (let i = 0; i < ny; i++)
      py[i] = y[i * 3]! * dx + y[i * 3 + 1]! * dy + y[i * 3 + 2]! * dz;
    px.sort();
    py.sort();
    let sum = 0;
    for (let k = 0; k < LEVELS; k++) {
      const f = k / (LEVELS - 1);
      sum += Math.abs(
        px[Math.round(f * (nx - 1))]! - py[Math.round(f * (ny - 1))]!,
      );
    }
    total += sum / LEVELS;
  }
  return total / DIRECTIONS.length;
}
