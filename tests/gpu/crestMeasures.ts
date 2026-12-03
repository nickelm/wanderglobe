/**
 * Measures of a height field's crests on its own samples (WP-2.40): how sharply a crest bends
 * and how many samples stand alone above their neighbors, which a mesh draws as a row of teeth
 * along a crest that crosses the grid aslant and as summits of one vertex.
 *
 * - Crest sharpness: at each sample higher than both neighbors along an axis or a diagonal, the
 *   second difference 2h − h₋ − h₊ across it, a diagonal's halved so all four read as the
 *   curvature times the sample spacing squared; its 99th percentile and maximum, in meters.
 * - Spikes: samples higher than all eight neighbors and more than `spike` m over their mean.
 *
 * Shared by tools/ridges.preview.ts and tests/gpu/tileSynth.test.ts.
 */

/** A window's crest measures. */
export interface CrestMeasures {
  sharpP99: number;
  sharpMax: number;
  spikes: number;
  spikeMax: number;
  peak: number;
  /** The window's lowest and mean heights (m). */
  low: number;
  mean: number;
  /** The mean rise between neighboring samples along the axes (m per sample): how rugged the window is. */
  rise: number;
  /** Where the sharpest crest sample lies in the window (x, y). */
  sharpAt: [number, number];
}

export function measureCrests(h: Float32Array, w: number, spike = 20): CrestMeasures {
  const sharp: number[] = [];
  let spikes = 0;
  let spikeMax = 0;
  let peak = -Infinity;
  let low = Infinity;
  let total = 0;
  for (const v of h) {
    low = Math.min(low, v);
    total += v;
  }
  let rise = 0;
  for (let y = 0; y < w - 1; y++)
    for (let x = 0; x < w - 1; x++)
      rise +=
        Math.abs(h[y * w + x + 1]! - h[y * w + x]!) + Math.abs(h[(y + 1) * w + x]! - h[y * w + x]!);
  rise /= 2 * (w - 1) * (w - 1);
  let sharpAt: [number, number] = [0, 0];
  let sharpBest = 0;
  const at = (x: number, y: number) => h[y * w + x]!;
  const lines = [
    [1, 0, 1],
    [0, 1, 1],
    [1, 1, 0.5],
    [1, -1, 0.5],
  ] as const;
  for (let y = 1; y < w - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const c = at(x, y);
      peak = Math.max(peak, c);
      let best = 0;
      for (const [dx, dy, k] of lines) {
        const a = at(x - dx, y - dy);
        const b = at(x + dx, y + dy);
        if (c > a && c > b) best = Math.max(best, (2 * c - a - b) * k);
      }
      if (best > 0) sharp.push(best);
      if (best > sharpBest) {
        sharpBest = best;
        sharpAt = [x, y];
      }
      let higher = true;
      let sum = 0;
      for (let j = -1; j <= 1; j++)
        for (let i = -1; i <= 1; i++) {
          if (!i && !j) continue;
          const n = at(x + i, y + j);
          sum += n;
          if (n >= c) higher = false;
        }
      const rise = c - sum / 8;
      if (higher && rise > spike && c > 0) {
        spikes++;
        spikeMax = Math.max(spikeMax, rise);
      }
    }
  sharp.sort((a, b) => a - b);
  return {
    sharpP99: sharp.length ? sharp[Math.floor(0.99 * (sharp.length - 1))]! : 0,
    sharpMax: sharp.length ? sharp[sharp.length - 1]! : 0,
    spikes,
    spikeMax,
    peak,
    low,
    mean: total / h.length,
    rise,
    sharpAt,
  };
}
