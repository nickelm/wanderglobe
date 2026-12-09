import { describe, expect, it } from 'vitest';
import { RIVER_SEGMENT_FIELDS, simplifyTileSegments } from '../src/world/riverIndex';

const R = 500_000;
const F = RIVER_SEGMENT_FIELDS;

/** A winding river of `n` segments about 40 m long (a migrated channel), then a separate line. */
function winding(n: number): { data: Float64Array; ids: number[] } {
  const pts: number[][] = [];
  for (let i = 0; i <= n; i++) {
    const x = (i * 40) / R;
    const y = (300 * Math.sin(i / 6)) / R;
    const l = Math.hypot(x, y, 1);
    pts.push([x / l, y / l, 1 / l, 30 + i * 0.01, 100 - i * 0.05, 100 - Math.floor(i / 50)]);
  }
  const data: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    data.push(a[0]!, a[1]!, a[2]!, b[0]!, b[1]!, b[2]!, a[3]!, b[3]!, a[4]!, b[4]!, a[5]!, b[5]!);
  }
  // Another polyline that does not join the first.
  data.push(0, 1, 0, 0, 0.99, 0.01, 10, 10, 5, 4, 5, 4);
  return { data: Float64Array.from(data), ids: Array.from({ length: n + 1 }, (_, i) => i) };
}

describe('the river segments a tile draws (WP-2.70 review)', () => {
  /** The largest distance (m) of an input point from the output's segments. */
  const check = (data: Float64Array, n: number, out: Float64Array): number => {
    const m = out.length / F;
    let worst = 0;
    for (let s = 0; s < n; s++) {
      const p = [data[s * F]!, data[s * F + 1]!, data[s * F + 2]!];
      let best = Infinity;
      for (let q = 0; q < m; q++) {
        const a = [out[q * F]!, out[q * F + 1]!, out[q * F + 2]!];
        const b = [out[q * F + 3]!, out[q * F + 4]!, out[q * F + 5]!];
        const ab = b.map((v, i) => v - a[i]!);
        const ap = p.map((v, i) => v - a[i]!);
        const bb = ab.reduce((x, v) => x + v * v, 0);
        const t = Math.min(1, Math.max(0, ap.reduce((x, v, i) => x + v * ab[i]!, 0) / bb));
        best = Math.min(best, Math.hypot(...ap.map((v, i) => v - t * ab[i]!)) * R);
      }
      worst = Math.max(worst, best);
    }
    return worst;
  };

  it('keeps the river to within a fraction of a meter at walking height', () => {
    const { data, ids } = winding(400);
    const out = simplifyTileSegments(data, ids, 0.75, R);
    expect(check(data, 400, out)).toBeLessThanOrEqual(0.375 + 1e-6);
    // Only the straight reaches merge; the bends keep their points.
    expect(out.length / F).toBeGreaterThan(200);
  });

  it('bounds a coarse tile, within its tolerance of every point', () => {
    const { data, ids } = winding(1200);
    const texel = 48;
    const out = simplifyTileSegments(data, ids, texel, R);
    expect(out.length / F).toBeLessThan(1201 / 4);
    expect(check(data, 1200, out)).toBeLessThanOrEqual(0.5 * texel + 1e-6);
    // The separate line stays as it was, and the run's ends are kept.
    expect(Array.from(out.subarray(out.length - F))).toEqual(Array.from(data.subarray(1200 * F)));
    expect(out[0]).toBe(data[0]);
  });
});
