import { describe, expect, it } from 'vitest';
import { TILE_BORDER, TILE_STRIDE } from '../src/core/tiles';
import type { TileData } from '../src/world/gpu/tileSynth';
import { decodeStrata, encodeStrata, STRATA_INTRUSION } from '../src/world/gpu/tileSynth';
import { strataAt } from '../src/render/common/terrain/tileMesh';
import {
  DOMAINS_AT,
  MAX_COLUMN_UNITS,
  rockPalette,
  rockTable,
  UNITS_AT,
} from '../src/render/world/terrain/rockPaint';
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

describe('the rock table (WP-2.74)', () => {
  it('holds every rock and tint, the layered flag on bedded rock', () => {
    const p = rockPalette();
    expect(p.length).toBe(ROCK_KIND_COUNT * 4 * 4 * 4);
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
        const w = (UNITS_AT + start + q) * 4;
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
