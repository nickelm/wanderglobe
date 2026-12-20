import { describe, expect, it } from 'vitest';
import { TILE_BORDER, TILE_STRIDE } from '../src/core/tiles';
import type { TileData } from '../src/world/gpu/tileSynth';
import { decodeStrata, encodeStrata, STRATA_INTRUSION } from '../src/world/gpu/tileSynth';
import { strataAt, strataCodeAt } from '../src/render/common/terrain/tileMesh';
import {
  bandFactorCpu,
  columnColors,
  packageAt,
  packageKey,
  DOMAIN_MEANS_AT,
  DOMAINS_AT,
  MAX_COLUMN_UNITS,
  regionTexels,
  rockPalette,
  ROCK_PAINT,
  rockShades,
  rockTable,
  striking,
  UNIT_ENTRIES,
  UNITS_AT,
} from '../src/render/world/terrain/rockPaint';
import { RockFunction } from '../src/world/geology/rockAt';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { BASEMENT } from '../src/world/geology/record';
import { ROCK_KIND_COUNT } from '../src/world/geology/rocks';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { generateWorld } from '../src/world/pipeline';

describe('the strata word (WP-2.74)', () => {
  it('round-trips s to 1/32 m and the rock code', () => {
    for (const s of [0, 0.5, -0.5, 1234.567, -8000.25, 31_000, -31_000]) {
      for (const code of [0, 1, 37, 1500, 2015, STRATA_INTRUSION + 1, STRATA_INTRUSION + 20]) {
        const d = decodeStrata(encodeStrata(s, code));
        expect(Math.abs(d.s - s)).toBeLessThanOrEqual(1 / 64 + 1e-9);
        expect(d.code).toBe(code);
      }
    }
    expect(decodeStrata(encodeStrata(10, 0)).domain).toBe(-1);
    expect(decodeStrata(encodeStrata(10, 5)).domain).toBe(4);
    const intr = decodeStrata(encodeStrata(10, STRATA_INTRUSION + 1));
    expect(intr.domain).toBe(-2);
    expect(intr.rock).toBe(1);
  });

  it('reads s by the height over the beds, so a riser between samples keeps its bands level', () => {
    // Level beds (no record): s a monotone function G of the height alone, as the remap makes it
    // where a hard cap steepens into a riser (s runs 40 m faster than the ground over it). The
    // drawn ground anywhere between the samples gets G of its own height, within the samples'
    // spacing in s, whatever its place; the old reading (s − h bilinear by place) does not.
    const n = TILE_STRIDE * TILE_STRIDE;
    const height = new Float32Array(n);
    const strata = new Uint32Array(n);
    const G = (h: number) => h + 40 * Math.tanh((h - 500) / 25) + 100;
    for (let j = 0; j < TILE_STRIDE; j++)
      for (let i = 0; i < TILE_STRIDE; i++) {
        const x = i - TILE_BORDER;
        const y = j - TILE_BORDER;
        const k = j * TILE_STRIDE + i;
        height[k] = 300 + 12 * x + 3 * y + 20 * Math.sin(x * 0.7 + y * 0.4);
        strata[k] = encodeStrata(G(height[k]!), 7);
      }
    const data = { height, strata } as unknown as TileData;
    let worst = 0;
    for (let q = 0; q < 200; q++) {
      const fx = 5 + ((q * 7.31) % 30);
      const fy = 3 + ((q * 3.17) % 20);
      // The drawn ground between the samples' heights round the point.
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const hs = [0, 1].flatMap((b) =>
        [0, 1].map((a) => height[(y0 + b + TILE_BORDER) * TILE_STRIDE + x0 + a + TILE_BORDER]!),
      );
      const h = Math.min(...hs) + ((q % 5) / 4) * (Math.max(...hs) - Math.min(...hs));
      worst = Math.max(worst, Math.abs(decodeStrata(strataAt(data, fx, fy, h)).s - G(h)));
    }
    // G's slope is at most 2.6 over these heights: s within a few meters of G at any place.
    expect(worst).toBeLessThan(6);
    // At a sample's own height and place, its own s.
    const k = (10 + TILE_BORDER) * TILE_STRIDE + 12 + TILE_BORDER;
    expect(decodeStrata(strataAt(data, 12, 10, height[k]!)).s).toBeCloseTo(G(height[k]!), 1);
  });
});

describe('the rock code between samples (WP-2.88)', () => {
  it('takes the code of the larger bilinear share, so the line runs through the squares', () => {
    // Code 3 on samples with x + y < 20, code 9 beyond: a diagonal edge between samples. The
    // nearest sample's code drew it as steps along the squares' edges; the shares draw it as a
    // curve through the squares.
    const n = TILE_STRIDE * TILE_STRIDE;
    const strata = new Uint32Array(n);
    for (let j = 0; j < TILE_STRIDE; j++)
      for (let i = 0; i < TILE_STRIDE; i++) {
        const x = i - TILE_BORDER;
        const y = j - TILE_BORDER;
        strata[j * TILE_STRIDE + i] = encodeStrata(0, x + y < 20 ? 3 : 9);
      }
    const at = (fx: number, fy: number) =>
      strataCodeAt(
        strata,
        Math.floor(fx),
        Math.floor(fy),
        fx - Math.floor(fx),
        fy - Math.floor(fy),
      );
    // Square (9, 9): three corners of 3, (10, 10) of 9. At (9.6, 9.6) the nearest sample is
    // (10, 10), but 9's share is 0.36: 3. Square (10, 9): one corner of 3. At (10.4, 9.3) the
    // nearest is (10, 9), but 3's share is 0.42: 9.
    expect(at(9.6, 9.6)).toBe(3);
    expect(at(9.8, 9.8)).toBe(9);
    expect(at(10.4, 9.3)).toBe(9);
    expect(at(10.2, 9.2)).toBe(3);
    // Far from the edge, the one code.
    expect(at(3.5, 2.5)).toBe(3);
    expect(at(25.5, 20.5)).toBe(9);
  });
});

describe('the rock table (WP-2.74)', () => {
  it('holds every rock and tint, the layered flag on bedded rock', () => {
    const p = rockPalette();
    expect(p.length).toBe(ROCK_KIND_COUNT * 4 * 5 * 4);
    for (let i = 0; i < p.length; i++) expect(Number.isFinite(p[i]!)).toBe(true);
  });

  it("lays each domain's column out top down, its last unit the basement", () => {
    const r = generateWorld({ ...DEFAULT_PLANET_PARAMS, seed: '9' }, { resolution: 64 }).info
      .geology!;
    const t = rockTable(r);
    let checked = 0;
    for (let k = 0; k < r.domainCount; k++) {
      const start = t[(DOMAINS_AT + k) * 4]!;
      const len = t[(DOMAINS_AT + k) * 4 + 1]!;
      if (len === 0) continue;
      expect(len).toBeLessThanOrEqual(MAX_COLUMN_UNITS);
      let z = 0;
      for (let q = 0; q < len; q++) {
        const w = (UNITS_AT + (start + q) * UNIT_ENTRIES) * 4;
        expect(t[w]).toBeCloseTo(z, 3);
        const last = q === len - 1 || r.unitThickness[start + q]! >= BASEMENT;
        if (last) expect(t[w + 1]).toBe(1e9);
        else z += t[w + 1]!;
        expect(Math.floor(t[w + 3]! / 4)).toBe(r.unitRock[start + q]);
      }
      checked++;
    }
    expect(checked).toBeGreaterThan(0.9 * r.domainCount);
  });
});

describe('the rock paint, subtle and natural (the WP-2.74 follow-up)', () => {
  const r = generateWorld({ ...DEFAULT_PLANET_PARAMS, seed: '9' }, { resolution: 64 }).info
    .geology!;

  it("pulls a column's units toward its mean, striking units less (D-445)", () => {
    const { columnMean, unitColor } = columnColors(r);
    let plain = 0;
    let strike = 0;
    for (let c = 0; c < r.columnCount; c++)
      for (let q = 0; q < r.columnLength[c]!; q++) {
        const u = r.columnStart[c]! + q;
        const own = rockShades(r.unitRock[u]!, r.unitTint[u]! & 3).mean;
        for (let ch = 0; ch < 3; ch++) {
          const mean = columnMean[c * 3 + ch]!;
          const toOwn = own[ch]! - mean;
          if (Math.abs(toOwn) < 1e-3) continue;
          const kept = (unitColor[u * 3 + ch]! - mean) / toOwn;
          if (striking(r.unitRock[u]!, r.unitTint[u]!)) {
            expect(kept).toBeCloseTo(ROCK_PAINT.unitKeep[1], 3);
            strike++;
          } else {
            expect(kept).toBeCloseTo(ROCK_PAINT.unitKeep[0], 3);
            plain++;
          }
        }
      }
    expect(plain).toBeGreaterThan(100);
    // The table carries each domain's column mean and each unit's color.
    const t = rockTable(r);
    const k = r.domainColumn.findIndex((c) => r.columnLength[c]! > 1);
    const c = r.domainColumn[k]!;
    expect(t[(DOMAIN_MEANS_AT + k) * 4]).toBeCloseTo(columnMean[c * 3]!, 5);
    const u = r.columnStart[c]!;
    expect(t[(UNITS_AT + u * UNIT_ENTRIES + 1) * 4 + 1]).toBeCloseTo(unitColor[u * 3 + 1]!, 5);
    expect(strike).toBeGreaterThanOrEqual(0);
  });

  it('bands are subtle and irregular, a few prominent, none without amplitude (D-446)', () => {
    const lime = rockShades(9, 0);
    const ratios = lime.shades.map((sh) => sh.map((v, ch) => v / lime.mean[ch]!));
    expect(ratios.length).toBe(3);
    // No amplitude (off a face): the unit's color.
    for (let z = 0; z < 200; z += 3.7)
      for (const v of bandFactorCpu(z, 4, 17, false, ratios, 0)) expect(v).toBeCloseTo(1, 6);
    // On a face: the value along s, its steps' places and sizes.
    const lum = (f: number[]) => 0.2126 * f[0]! + 0.7152 * f[1]! + 0.0722 * f[2]!;
    const steps: number[] = [];
    let strong = 0;
    for (let z = 0.25; z < 4000; z += 0.25) {
      const v = lum(bandFactorCpu(z, 8, 17, false, ratios, 1));
      steps.push(Math.abs(v - 1));
      if (Math.abs(v - 1) > 0.12) strong++;
    }
    const sorted = [...steps].sort((a, b) => a - b);
    // Most of a face within a few percent of the unit's color; a minority strong (prominent beds).
    expect(sorted[Math.floor(sorted.length * 0.5)]!).toBeLessThan(0.08);
    expect(strong / steps.length).toBeLessThan(0.15);
    expect(strong).toBeGreaterThan(0);
    // Irregular: the packages' thicknesses vary, some merged into thicker ones (a package that
    // takes the shade of the one above reads as one with it).
    const runs: number[] = [];
    let prev = packageKey(Math.floor(packageAt(0, 8, 17).xw), 17);
    let since = 0;
    for (let z = 0.25; z < 4000; z += 0.25) {
      since += 0.25;
      const k = packageKey(Math.floor(packageAt(z, 8, 17).xw), 17);
      if (k !== prev) {
        runs.push(since);
        since = 0;
        prev = k;
      }
    }
    const long = runs.slice(1);
    const mean = long.reduce((a, b) => a + b, 0) / long.length;
    const sd = Math.sqrt(long.reduce((a, b) => a + (b - mean) ** 2, 0) / long.length);
    expect(sd / mean).toBeGreaterThan(0.2);
    expect(Math.max(...long) / Math.min(...long)).toBeGreaterThan(4);
  });

  it("maps each domain's column mean by direction for the edges' blend (D-448)", () => {
    const n = 32;
    const t0 = performance.now();
    const texels = regionTexels(r, n);
    expect(performance.now() - t0).toBeLessThan(5000);
    expect(texels.length).toBe(6 * n * n * 4);
    const rocks = new RockFunction(r);
    const { columnMean } = columnColors(r);
    const d = new Vec3d();
    for (const [f, i, j] of [
      [0, 3, 5],
      [2, 17, 9],
      [5, 30, 30],
    ] as const) {
      cubeFaceUvToDirection(f, (i + 0.5) / n, (j + 0.5) / n, d);
      const c = r.domainColumn[rocks.domainAt(d)]!;
      const o = ((f * n + j) * n + i) * 4;
      expect(texels[o]).toBeCloseTo(columnMean[c * 3]!, 6);
      expect(texels[o + 3]).toBe(1);
    }
  });
});
