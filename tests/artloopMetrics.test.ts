/**
 * The art loop's measurement on synthetic images (WP-2.110a, P-046, Section 3): the OKLab
 * basis, the depth bands, the five metric families, the comparisons, and the concept
 * alignment — each on frames built to know the answer.
 */
import { describe, expect, it } from 'vitest';
import { BYTE_LINEAR, byteToOklab, chromaOf, deltaE, hueOf } from '../tools/artloop/metrics/oklab';
import { bandIndex, bandOf, BANDS, type Band } from '../tools/artloop/metrics/bands';
import { compare, measure } from '../tools/artloop/metrics/metrics';
import { alignConcept, ALIGNMENT } from '../tools/artloop/metrics/alignment';
import { composeRegressionSheet, composeShotSheet, thumbnail } from '../tools/artloop/sheet';

/** A synthetic frame: bands of rows, one row spec per band of rows. */
interface RowSpec {
  rows: number;
  color: [number, number, number];
  depth: number;
  sky?: boolean;
}

function frame(
  spec: RowSpec[],
  width: number,
): { width: number; height: number; rgb: Uint8Array; depth: Float32Array; sky: Uint8Array } {
  const height = spec.reduce((n, r) => n + r.rows, 0);
  const rgb = new Uint8Array(width * height * 3);
  const depth = new Float32Array(width * height);
  const sky = new Uint8Array(width * height);
  let i = 0;
  for (const r of spec)
    for (let k = 0; k < r.rows * width; k++) {
      rgb[i * 3] = r.color[0];
      rgb[i * 3 + 1] = r.color[1];
      rgb[i * 3 + 2] = r.color[2];
      depth[i] = r.depth;
      sky[i] = r.sky ? 255 : 0;
      i++;
    }
  return { width, height, rgb, depth, sky };
}

describe('OKLab', () => {
  it('puts white at the top, gray on the axis and the primaries around it', () => {
    const white = byteToOklab(255, 255, 255);
    expect(white.L).toBeCloseTo(1, 3);
    expect(Math.abs(white.a)).toBeLessThan(0.005);
    expect(Math.abs(white.b)).toBeLessThan(0.005);
    const gray = byteToOklab(128, 128, 128);
    expect(Math.abs(gray.a)).toBeLessThan(0.005);
    expect(Math.abs(gray.b)).toBeLessThan(0.005);
    expect(gray.L).toBeCloseTo(BYTE_LINEAR[128]! ** (1 / 3), 2);
    const red = byteToOklab(255, 0, 0);
    expect(red.L).toBeGreaterThan(0.6);
    expect(red.L).toBeLessThan(0.66);
    expect(red.a).toBeGreaterThan(0.2);
    expect(red.b).toBeGreaterThan(0.1);
    const blue = byteToOklab(0, 0, 255);
    expect(blue.L).toBeGreaterThan(0.43);
    expect(blue.L).toBeLessThan(0.47);
    expect(blue.a).toBeLessThan(-0.02);
    expect(blue.b).toBeLessThan(-0.3);
    expect(chromaOf(red)).toBeGreaterThan(chromaOf(gray));
    expect(hueOf(red)).toBeGreaterThan(0);
    expect(hueOf(blue)).toBeLessThan(0);
    expect(deltaE(red, red)).toBe(0);
    expect(deltaE(white, byteToOklab(250, 250, 250))).toBeLessThan(0.05);
  });
});

describe('the depth bands', () => {
  it('cuts at 50 m, 1 km and 10 km, and the mask decides the sky first', () => {
    expect(bandOf(0, false)).toBe('near');
    expect(bandOf(49.9, false)).toBe('near');
    expect(bandOf(50, false)).toBe('middle');
    expect(bandOf(999, false)).toBe('middle');
    expect(bandOf(1000, false)).toBe('far');
    expect(bandOf(9999.9, false)).toBe('far');
    expect(bandOf(10_000, false)).toBe('horizon');
    expect(bandOf(10, true)).toBe('sky');
  });

  it('labels every pixel once', () => {
    const f = frame(
      [
        { rows: 1, color: [10, 20, 40], depth: 4_000_000, sky: true },
        { rows: 1, color: [1, 1, 1], depth: 3 },
        { rows: 1, color: [2, 2, 2], depth: 100 },
        { rows: 1, color: [3, 3, 3], depth: 2000 },
        { rows: 1, color: [4, 4, 4], depth: 20_000 },
      ],
      4,
    );
    const bands = bandIndex(f.depth, f.sky);
    const counts = new Map<Band, number>();
    for (const b of bands) {
      const band = BANDS[b]!;
      counts.set(band, (counts.get(band) ?? 0) + 1);
    }
    expect(counts.get('sky')).toBe(4);
    expect(counts.get('near')).toBe(4);
    expect(counts.get('middle')).toBe(4);
    expect(counts.get('far')).toBe(4);
    expect(counts.get('horizon')).toBe(4);
  });
});

describe('the band metrics', () => {
  const RED: [number, number, number] = [200, 40, 30];
  const BLUE: [number, number, number] = [40, 60, 180];
  const SKY: [number, number, number] = [150, 180, 230];

  it('counts the pixels, means the colors and depths, and holds value and contrast', () => {
    const f = frame(
      [
        { rows: 2, color: SKY, depth: 4_000_000, sky: true },
        { rows: 2, color: RED, depth: 10 },
        { rows: 2, color: BLUE, depth: 200 },
      ],
      8,
    );
    const m = measure(f.rgb, f.depth, f.sky, f.width, f.height).metrics;
    expect(m.bands.sky!.pixels).toBe(16);
    expect(m.bands.near!.pixels).toBe(16);
    expect(m.bands.middle!.pixels).toBe(16);
    expect(m.bands.far!.pixels).toBe(0);
    expect(m.bands.near!.meanDepth).toBeCloseTo(10, 5);
    expect(m.bands.middle!.meanDepth).toBeCloseTo(200, 5);
    expect(m.bands.sky!.meanDepth).toBeNull();
    const red = byteToOklab(...RED);
    expect(m.bands.near!.mean.L).toBeCloseTo(red.L, 4);
    expect(m.bands.near!.mean.a).toBeCloseTo(red.a, 4);
    expect(m.bands.near!.mean.b).toBeCloseTo(red.b, 4);
    expect(m.bands.near!.meanLinear[0]).toBeCloseTo(BYTE_LINEAR[200]!, 5);
    expect(m.bands.near!.meanLinear[1]).toBeCloseTo(BYTE_LINEAR[40]!, 5);
    expect(m.bands.near!.meanLinear[2]).toBeCloseTo(BYTE_LINEAR[30]!, 5);
    // A uniform band: the percentiles all its one lightness, no contrast.
    expect(m.bands.near!.value.p5).toBeCloseTo(red.L, 4);
    expect(m.bands.near!.value.p95).toBeCloseTo(red.L, 4);
    expect(m.bands.near!.rmsContrast).toBeCloseTo(0, 5);
    expect(m.nearColor![0]).toBeCloseTo(BYTE_LINEAR[200]!, 5);
    // Without a horizon or far band, the fog's target falls back to the near band.
    expect(m.horizonColor[1]).toBeCloseTo(BYTE_LINEAR[40]!, 5);
    expect(m.darkestDecile).toBeGreaterThan(0);
  });

  it('finds edges where lightness steps inside a band', () => {
    // One near band, its left half dark and its right half light: the seam gives the
    // gradient and the Laplacian something to see.
    const width = 8;
    const height = 4;
    const rgb = new Uint8Array(width * height * 3);
    const depth = new Float32Array(width * height).fill(5);
    const sky = new Uint8Array(width * height);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 3;
        const v = x < width / 2 ? 20 : 220;
        rgb[i] = rgb[i + 1] = rgb[i + 2] = v;
      }
    const flat = measure(
      new Uint8Array(rgb.length).fill(20),
      depth,
      sky,
      width,
      height,
    ).metrics.bands.near!;
    const seam = measure(rgb, depth, sky, width, height).metrics.bands.near!;
    expect(flat.edge.gradientEnergy).toBeCloseTo(0, 5);
    expect(flat.edge.laplacianVariance).toBeCloseTo(0, 5);
    expect(seam.edge.gradientEnergy).toBeGreaterThan(flat.edge.gradientEnergy);
    expect(seam.edge.laplacianVariance).toBeGreaterThan(flat.edge.laplacianVariance);
  });

  it('fits the fog extinction of a color that fades toward the horizon', () => {
    // White near, black at the horizon, and a middle band of the exact gray an exponential
    // extinction leaves at its depth: the fit must return that extinction.
    const gray = 128;
    const t = BYTE_LINEAR[gray]!;
    const middleDepth = 500;
    const sigma = -Math.log(t) / middleDepth;
    const f = frame(
      [
        { rows: 1, color: [255, 255, 255], depth: 10 },
        { rows: 2, color: [gray, gray, gray], depth: middleDepth },
        { rows: 1, color: [0, 0, 0], depth: 20_000 },
      ],
      8,
    );
    const fog = measure(f.rgb, f.depth, f.sky, f.width, f.height).metrics.bands.middle!.fog;
    expect(fog).not.toBeNull();
    expect(fog!.extinction).toBeCloseTo(sigma, 6);
    expect(fog!.samples).toBe(16);
  });

  it('fits the fog from the nearest ground band when the near band is empty', () => {
    // A vista: the nearest ground sits past 50 m, so the middle band is the clear reference
    // and only what lies beyond it is fitted.
    const gray = 128;
    const farDepth = 5000;
    const sigma = -Math.log(BYTE_LINEAR[gray]!) / farDepth;
    const f = frame(
      [
        { rows: 1, color: [255, 255, 255], depth: 500 },
        { rows: 2, color: [gray, gray, gray], depth: farDepth },
        { rows: 1, color: [0, 0, 0], depth: 20_000 },
      ],
      8,
    );
    const m = measure(f.rgb, f.depth, f.sky, f.width, f.height).metrics;
    expect(m.bands.near!.pixels).toBe(0);
    expect(m.bands.middle!.fog).toBeNull();
    expect(m.bands.far!.fog).not.toBeNull();
    expect(m.bands.far!.fog!.extinction).toBeCloseTo(sigma, 6);
    expect(m.nearColor![0]).toBeCloseTo(1, 5);
  });

  it('slopes the chroma across the ground bands and wraps the hue shifts', () => {
    const rows: [number, [number, number, number]][] = [
      [10, [200, 40, 30]],
      [300, [140, 90, 80]],
      [4000, [110, 105, 100]],
      [30_000, [100, 100, 105]],
    ];
    const f = frame(
      rows.map(([depth, color]) => ({ rows: 1, color, depth })),
      8,
    );
    const m = measure(f.rgb, f.depth, f.sky, f.width, f.height).metrics;
    // The expected figures from the same arithmetic in float64.
    const pts = rows.map(([depth, color]) => [
      Math.log10(depth),
      chromaOf(byteToOklab(color[0], color[1], color[2])),
    ]);
    const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    const slope =
      pts.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) /
      pts.reduce((s, p) => s + (p[0] - mx) ** 2, 0);
    expect(m.chromaSlope).toBeCloseTo(slope, 4);
    expect(slope).toBeLessThan(0);
    const wrap = (d: number) =>
      ((d + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
    const hue = (c: [number, number, number]) => hueOf(byteToOklab(...c));
    expect(m.hueShift['near-middle']).toBeCloseTo(wrap(hue(rows[1]![1]) - hue(rows[0]![1])), 3);
    expect(m.hueShift['middle-far']).toBeCloseTo(wrap(hue(rows[2]![1]) - hue(rows[1]![1])), 3);
    expect(m.hueShift['far-horizon']).toBeCloseTo(wrap(hue(rows[3]![1]) - hue(rows[2]![1])), 3);
  });
});

describe('the comparisons', () => {
  it('separates a moved mean from a widened palette', () => {
    // X alternates two grays; Y sits at one gray between them. On the gray axis OKLab is
    // one-dimensional — a gray's lab is L = cbrt(linear) on the axis — so the expected
    // figures are exact: the means nearly meet while the distributions stay apart.
    const width = 16;
    const height = 4;
    const depth = new Float32Array(width * height).fill(20);
    const sky = new Uint8Array(width * height);
    const gray = (v: number): Uint8Array => {
      const rgb = new Uint8Array(width * height * 3);
      for (let i = 0; i < width * height; i++) {
        rgb[i * 3] = v;
        rgb[i * 3 + 1] = v;
        rgb[i * 3 + 2] = v;
      }
      return rgb;
    };
    const rgbX = new Uint8Array(width * height * 3);
    for (let i = 0; i < width * height; i++) {
      const v = i % 2 ? 60 : 200;
      rgbX[i * 3] = v;
      rgbX[i * 3 + 1] = v;
      rgbX[i * 3 + 2] = v;
    }
    const x = measure(rgbX, depth, sky, width, height);
    const y = measure(gray(128), depth, sky, width, height);
    const meanL = (Math.cbrt(BYTE_LINEAR[200]!) + Math.cbrt(BYTE_LINEAR[60]!)) / 2;
    expect(x.metrics.bands.near.mean.L).toBeCloseTo(meanL, 4);
    const near = compare(x, y).near!;
    expect(near.deltaE).toBeCloseTo(Math.abs(Math.cbrt(BYTE_LINEAR[128]!) - meanL), 3);
    // The means meet within a byte's bend of the gray axis...
    expect(near.deltaE!).toBeLessThan(0.02);
    // ...but X spreads over two grays and Y is one: the distributions stay apart.
    expect(near.wasserstein!).toBeGreaterThan(0.05);
    const same = compare(x, x);
    expect(same.near!.deltaE).toBe(0);
    expect(same.near!.wasserstein).toBe(0);
    expect(same.sky!.deltaE).toBeNull();
  });
});

describe('the concept alignment', () => {
  const width = 320;
  const height = 135;
  const half = Math.floor(height / 2);

  /** A sky above a ground, the seam at the middle row, the ground moved by `shift` rows. */
  function stillFrame(shift: number): { rgb: Uint8Array; sky: Uint8Array } {
    const rgb = new Uint8Array(width * height * 3);
    const sky = new Uint8Array(width * height);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 3;
        const ground = y >= half - shift;
        const v = ground ? 90 : 200;
        rgb[i] = v - 30;
        rgb[i + 1] = v;
        rgb[i + 2] = v + 40;
        sky[y * width + x] = ground ? 0 : 255;
      }
    return { rgb, sky };
  }

  it('accepts a concept painted over the same frame, a small shift apart', () => {
    const still = stillFrame(0);
    // The ground three rows lower than the still's: a shift the alignment should find and
    // apply, leaving the horizons matched.
    const shifted = stillFrame(-3);
    const report = alignConcept({ width, height, sky: still.sky, rgb: still.rgb }, shifted.rgb);
    expect(report.aligned).toBe(true);
    expect(report.edgeShift.y).toBe(3);
    // The two horizon detectors disagree by a row on a knife edge: the mask takes the
    // first ground row, the edge energy peaks one above it. Within a pixel is agreement.
    expect(Math.abs(report.horizonOffset!)).toBeLessThanOrEqual(1);
    expect(report.edgeCorrelation).toBeGreaterThan(ALIGNMENT.minEdgeCorrelation);
  });

  it('rejects a concept whose horizon sits far off', () => {
    const still = stillFrame(0);
    const moved = stillFrame(-40);
    const report = alignConcept({ width, height, sky: still.sky, rgb: still.rgb }, moved.rgb);
    expect(report.aligned).toBe(false);
    expect(report.reason).toContain('horizon');
  });

  it('rejects a concept with no structure to match', () => {
    const still = stillFrame(0);
    const flat = new Uint8Array(width * height * 3).fill(120);
    const report = alignConcept({ width, height, sky: still.sky, rgb: still.rgb }, flat);
    expect(report.aligned).toBe(false);
    expect(report.reason).not.toBeNull();
  });
});

describe('the sheets', () => {
  it('thumbnails by block means', () => {
    const t = thumbnail(new Uint8Array(12 * 3).fill(90), 4, 3, 2);
    expect(t.width).toBe(2);
    expect(t.height).toBe(1);
    expect([...t.rgb]).toEqual([90, 90, 90, 90, 90, 90]);
  });

  it('lays a shot sheet and a regression grid out', () => {
    const f = frame(
      [
        { rows: 2, color: [150, 180, 230], depth: 4_000_000, sky: true },
        { rows: 2, color: [90, 120, 60], depth: 10 },
        { rows: 2, color: [70, 90, 50], depth: 400 },
      ],
      32,
    );
    const before = measure(f.rgb, f.depth, f.sky, f.width, f.height);
    const after = measure(f.rgb, f.depth, f.sky, f.width, f.height);
    const shot = composeShotSheet({
      task: 'T-000',
      shot: 'test-vista',
      before: f,
      after: f,
      concept: null,
      beforeMetrics: before.metrics,
      afterMetrics: after.metrics,
      comparisonBeforeAfter: compare(before, after),
      failedBands: [],
      shadow: { before: 0.4, after: 0.4, concept: null, fail: false },
    });
    expect(shot.width).toBeGreaterThan(0);
    expect(shot.height).toBeGreaterThan(0);
    const grid = composeRegressionSheet('T-000', [
      { shot: 'test-vista', before: f, after: f, deltaEMax100: 0.5, fail: false },
    ]);
    expect(grid.width).toBeGreaterThan(0);
    expect(grid.height).toBeGreaterThan(0);
  });
});
