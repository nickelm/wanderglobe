/**
 * The art loop's comparison sheets (WP-2.110a, P-046, Section 3): one sheet per shot —
 * before, after and concept side by side, the band metrics under them with the change
 * marked, in the contact sheets' pixel font (tools/sheet.ts) — and the regression grid of
 * before and after thumbnails with each shot's worst band ΔE. The runner writes them as
 * WebP (tools/artloop/webp.ts) under docs/art-loop/review/T-nnn/.
 *
 * Distances print in OKLab units times 100 (D-605's convention: the gates read 2 and 1).
 */
import { drawText, textWidth } from '../sheet';
import { BANDS, BAND_LABEL, type Band } from './metrics/bands';
import type { BandComparison, ShotMetrics } from './metrics/metrics';
import { linearToSrgbByte } from './srgb';

const LINE_H = 21;

/** An image as the sheets hold it. */
export interface SheetImage {
  width: number;
  height: number;
  rgb: Uint8Array;
}

/** Everything one shot's sheet shows. */
export interface ShotSheetSpec {
  task: string;
  shot: string;
  before: SheetImage;
  after: SheetImage | null;
  concept: SheetImage | null;
  /** The concept's index entry, as its label. */
  conceptLabel?: string | null;
  /** The alignment's verdict and reason, when a concept was checked. */
  alignment?: { aligned: boolean; reason: string | null } | null;
  beforeMetrics: ShotMetrics;
  afterMetrics: ShotMetrics | null;
  /** Before against after, and after (or before, without an after) against the concept. */
  comparisonBeforeAfter?: Record<Band, BandComparison> | null;
  comparisonConcept?: Record<Band, BandComparison> | null;
  /** The bands the gate failed on, drawn with the marker. */
  failedBands?: readonly Band[];
  /** D-605's shadow figure, whole frame. */
  shadow?: {
    before: number;
    after: number | null;
    concept: number | null;
    fail: boolean;
  } | null;
}

/** A block average of an image by an integer `factor`: the sheet's thumbnails. */
export function thumbnail(rgb: Uint8Array, width: number, height: number, factor: number): SheetImage {
  const w = Math.floor(width / factor);
  const h = Math.floor(height / factor);
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0;
      let g = 0;
      let u = 0;
      let n = 0;
      for (let by = y * factor; by < (y + 1) * factor; by++)
        for (let bx = x * factor; bx < (x + 1) * factor; bx++) {
          const i = (by * width + bx) * 3;
          r += rgb[i]!;
          g += rgb[i + 1]!;
          u += rgb[i + 2]!;
          n++;
        }
      const o = (y * w + x) * 3;
      out[o] = Math.round(r / n);
      out[o + 1] = Math.round(g / n);
      out[o + 2] = Math.round(u / n);
    }
  return { width: w, height: h, rgb: out };
}

/** A chip of a linear color, `size` pixels square. */
function chip(rgb: Uint8Array, width: number, height: number, x: number, y: number, size: number, color: readonly number[]): void {
  const [r, g, b] = [
    linearToSrgbByte(color[0]!),
    linearToSrgbByte(color[1]!),
    linearToSrgbByte(color[2]!),
  ];
  for (let dy = 0; dy < size; dy++)
    for (let dx = 0; dx < size; dx++) {
      const px = x + dx;
      const py = y + dy;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const i = (py * width + px) * 3;
      rgb[i] = r;
      rgb[i + 1] = g;
      rgb[i + 2] = b;
    }
}

/** A block of the sheet's ground color, for the failed lines' marker. */
function marker(rgb: Uint8Array, width: number, height: number, x: number, y: number, w: number, h: number): void {
  for (let dy = 0; dy < h; dy++)
    for (let dx = 0; dx < w; dx++) {
      const px = x + dx;
      const py = y + dy;
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const i = (py * width + px) * 3;
      rgb[i] = rgb[i + 1] = rgb[i + 2] = 255;
    }
}

const f = (v: number | null | undefined, digits: number): string =>
  v === null || v === undefined || !Number.isFinite(v) ? '-' : v.toFixed(digits);

/** Lays one shot's sheet out. */
export function composeShotSheet(s: ShotSheetSpec): SheetImage {
  const factor = 3;
  const gap = 4;
  const columns = (['BEFORE', s.after ? 'AFTER' : null, s.concept ? 'CONCEPT' : null] as (string | null)[]).filter(
    (x): x is string => x !== null,
  );
  const images = [s.before, s.after, s.concept].filter((x): x is SheetImage => x !== null);
  const tileW = Math.max(...images.map((i) => Math.floor(i.width / factor)));
  const tileH = Math.max(...images.map((i) => Math.floor(i.height / factor)));
  const left = 2 * gap;
  const width = Math.max(
    left + columns.length * (tileW + gap) + gap,
    90 + textWidth('HORIZON 10KM+ PX 9999K DE-AB 999.9 DE-AC 999.9 W-AB 9.99 GATE'),
  );
  const lines = 2 + BANDS.length * 2 + 2 + (s.shadow ? 1 : 0);
  const height =
    gap + LINE_H + gap + LINE_H + tileH + gap + lines * (LINE_H + 2) + gap;
  const rgb = new Uint8Array(width * height * 3).fill(24);
  let y = gap;
  drawText(rgb, width, height, left, y, `${s.task} ${s.shot} DE AND W X100`);
  y += LINE_H + gap;
  columns.forEach((label, c) => {
    drawText(rgb, width, height, left + c * (tileW + gap), y, label);
    const img = images[c]!;
    const thumb = thumbnail(img.rgb, img.width, img.height, factor);
    for (let ty = 0; ty < thumb.height; ty++)
      rgb.set(
        thumb.rgb.subarray(ty * thumb.width * 3, (ty + 1) * thumb.width * 3),
        ((y + LINE_H + ty) * width + left + c * (tileW + gap)) * 3,
      );
  });
  y += LINE_H + tileH + 2 * gap;
  const failed = new Set(s.failedBands ?? []);
  for (const band of BANDS) {
    const before = s.beforeMetrics.bands[band];
    const after = s.afterMetrics?.bands[band];
    const concept = s.comparisonConcept?.[band];
    const change = s.comparisonBeforeAfter?.[band];
    if (failed.has(band))
      marker(rgb, width, height, 0, y + 2, 4, 2 * LINE_H + 2);
    // The band's mean colors as chips: before, after, and the concept's distance in text.
    chip(rgb, width, height, left, y + 2, LINE_H - 4, before.meanLinear);
    if (after) chip(rgb, width, height, left + LINE_H, y + 2, LINE_H - 4, after.meanLinear);
    const text = `${BAND_LABEL[band]} PX ${Math.round(before.pixels / 1000)}K`
      + ` DE-AB ${f((change?.deltaE ?? null) === null ? null : change!.deltaE! * 100, 1)}`
      + ` DE-AC ${f(concept ? (concept.deltaE ?? null) === null ? null : concept.deltaE! * 100 : null, 1)}`
      + ` W-AB ${f(change ? (change.wasserstein ?? null) === null ? null : change!.wasserstein! * 100 : null, 2)}`
      + (failed.has(band) ? ' GATE' : '');
    drawText(rgb, width, height, left + 2 * LINE_H + gap, y, text);
    y += LINE_H + 2;
    drawText(
      rgb,
      width,
      height,
      left + 2 * LINE_H + gap,
      y,
      `L5 ${f(before.value.p5, 2)} L50 ${f(before.value.p50, 2)} L95 ${f(before.value.p95, 2)}`
        + ` RMS ${f(before.rmsContrast, 3)} C ${f(before.chroma, 3)}`
        + ` FOG ${f(before.fog?.extinction ?? null, 5)}`
        + ` EDG ${f(before.edge.gradientEnergy, 3)} ${f(before.edge.laplacianVariance, 3)}`
        + (after ? ` | AFTER L50 ${f(after.value.p50, 2)} C ${f(after.chroma, 3)}` : ''),
    );
    y += LINE_H + 2;
  }
  const slope = s.beforeMetrics.chromaSlope;
  const hue = s.beforeMetrics.hueShift;
  drawText(
    rgb,
    width,
    height,
    left,
    y,
    `SLOPE C ${f(slope, 4)} PER DEC  HUE`
      + ` N-M ${f(hue['near-middle'] ?? null, 2)} M-F ${f(hue['middle-far'] ?? null, 2)}`
      + ` F-H ${f(hue['far-horizon'] ?? null, 2)}`,
  );
  y += LINE_H + 2;
  if (s.shadow) {
    const line = `SHADOW DARKEST ${f(s.shadow.before, 2)}`
      + (s.shadow.after === null ? '' : ` TO ${f(s.shadow.after, 2)}`)
      + (s.shadow.concept === null ? '' : ` CONCEPT ${f(s.shadow.concept, 2)}`);
    if (s.shadow.fail) marker(rgb, width, height, 0, y + 2, 4, LINE_H);
    drawText(rgb, width, height, left, y, line + (s.shadow.fail ? ' GATE' : ''));
    y += LINE_H + 2;
  }
  if (s.alignment) {
    const label = s.conceptLabel ? `CONCEPT ${s.conceptLabel.toUpperCase()}` : 'CONCEPT';
    drawText(
      rgb,
      width,
      height,
      left,
      y,
      s.alignment.aligned
        ? `${label} ALIGNED`
        : `${label} NOT ALIGNED: ${(s.alignment.reason ?? 'unknown').toUpperCase()}`,
    );
  }
  return { width, height, rgb };
}

/** One row of the regression grid. */
export interface RegressionRow {
  shot: string;
  before: SheetImage;
  after: SheetImage;
  /** The worst band ΔE of the change, in D-605's units (OKLab × 100). */
  deltaEMax100: number | null;
  /** Whether the shot failed its gate. */
  fail: boolean;
}

/** Lays the regression grid: before and after per shot, the worst ΔE beside each. */
export function composeRegressionSheet(task: string, rows: readonly RegressionRow[]): SheetImage {
  const factor = 6;
  const gap = 4;
  const labelW = Math.max(...rows.map((r) => textWidth(r.shot.toUpperCase())), 120) + 2 * gap;
  const tileW = Math.max(...rows.map((r) => Math.floor(r.before.width / factor)));
  const tileH = Math.max(...rows.map((r) => Math.floor(r.before.height / factor)));
  const width = labelW + 2 * (tileW + gap) + gap;
  const height = gap + LINE_H + rows.length * (LINE_H + tileH + 3 * gap) + gap;
  const rgb = new Uint8Array(width * height * 3).fill(24);
  drawText(rgb, width, height, labelW, gap, `${task} REGRESSION DE X100`);
  let y = 2 * gap + LINE_H;
  for (const row of rows) {
    const [before, after] = [row.before, row.after].map((img) =>
      thumbnail(img.rgb, img.width, img.height, factor),
    );
    if (row.fail) marker(rgb, width, height, 0, y, 4, LINE_H + tileH + 2 * gap);
    drawText(
      rgb,
      width,
      height,
      gap,
      y,
      `${row.shot.toUpperCase()} DE ${f(row.deltaEMax100, 1)}${row.fail ? ' GATE' : ''}`,
    );
    [before, after].forEach((thumb, c) => {
      for (let ty = 0; ty < thumb.height; ty++)
        rgb.set(
          thumb.rgb.subarray(ty * thumb.width * 3, (ty + 1) * thumb.width * 3),
          ((y + LINE_H + ty) * width + labelW + c * (tileW + gap)) * 3,
        );
    });
    y += LINE_H + tileH + 3 * gap;
  }
  return { width, height, rgb };
}
