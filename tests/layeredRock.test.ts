import { describe, expect, it } from 'vitest';
import {
  columnLowering,
  LAYERED_ROCK,
  packLayeredRock,
  UNIT_WORDS,
  unitRemapTable,
} from '../src/world/geology/layeredRock';
import { BASEMENT } from '../src/world/geology/record';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { generateWorld } from '../src/world/pipeline';

const worlds = ['4', '9'].map(
  (seed) => generateWorld({ ...DEFAULT_PLANET_PARAMS, seed }, { resolution: 64 }).info.geology!,
);

describe('the layered rock remap (WP-2.71)', () => {
  it('finds caps and benches in the columns', () => {
    for (const r of worlds) {
      const t = unitRemapTable(r);
      let caps = 0;
      let feet = 0;
      let benches = 0;
      for (let u = 0; u < r.unitCount; u++) {
        if (t[UNIT_WORDS * u + 2]! > 0) caps++;
        if (t[UNIT_WORDS * u + 3]! > 0 && t[UNIT_WORDS * u + 4]! > 0) feet++;
        if (t[UNIT_WORDS * u + 3]! > 0 && t[UNIT_WORDS * u + 4]! < 0) benches++;
      }
      // Every cap is paid for by the unit under it.
      expect(feet).toBe(caps);
      expect(caps).toBeGreaterThan(r.columnCount / 4);
      expect(benches).toBeGreaterThan(0);
    }
  });

  it('only lowers, by a bounded amount, continuously and monotonically in height', () => {
    let checked = 0;
    for (const r of worlds) {
      const t = unitRemapTable(r);
      for (let c = 0; c < r.columnCount; c += 2) {
        const start = r.columnStart[c]!;
        const len = r.columnLength[c]!;
        let total = 0;
        for (let q = 0; q < len; q++)
          if (r.unitThickness[start + q]! < BASEMENT) total += r.unitThickness[start + q]!;
        for (const spacing of [6, 48, 200]) {
          const step = 0.5;
          let prevF = Infinity;
          let prevL = columnLowering(t, start, len, -step, 1, 1, spacing);
          let negative = 0;
          let tooLow = 0;
          let jumps = 0;
          let rises = 0;
          for (let z = 0; z < total + LAYERED_ROCK.basementFoot + 100; z += step) {
            const L = columnLowering(t, start, len, z, 1, 1, spacing);
            if (L < 0) negative++;
            if (L > 2 * LAYERED_ROCK.maxLower + 100) tooLow++;
            // Continuous: no jump beyond the steepest riser's rate (beds within it) over the step.
            if (Math.abs(L - prevL) > step * (LAYERED_ROCK.gainMax * LAYERED_ROCK.bedPower[1] + 2))
              jumps++;
            // h' = P − z − L(z) never rises as z grows (h falls): monotone in h.
            const f = -z - L;
            if (f > prevF + 1e-6) rises++;
            prevF = f;
            prevL = L;
            checked++;
          }
          expect([negative, tooLow, jumps, rises]).toEqual([0, 0, 0, 0]);
        }
      }
    }
    expect(checked).toBeGreaterThan(100_000);
  });

  it('is zero above the column, and with the strengths at zero', () => {
    const r = worlds[0]!;
    const t = unitRemapTable(r);
    for (let c = 0; c < r.columnCount; c++) {
      const start = r.columnStart[c]!;
      const len = r.columnLength[c]!;
      expect(columnLowering(t, start, len, -50, 1, 1, 48)).toBe(0);
      for (const z of [10, 100, 400, 1200])
        expect(columnLowering(t, start, len, z, 0, 0, 48)).toBe(0);
    }
  });

  it('packs the record for the kernel', () => {
    for (const r of worlds) {
      const { words, layout } = packLayeredRock(r);
      expect(words.length).toBe(layout.words);
      const f = new Float32Array(words.buffer);
      // A cell's domain and a domain's column survive the packing.
      for (let c = 0; c < 6 * r.n * r.n; c += 101)
        expect(words[layout.cells + 4 * c]! & 0xffff).toBe(r.domain[c]);
      for (let k = 0; k < r.domainCount; k++) {
        expect(words[layout.domains + 16 * k + 13]).toBe(r.domainColumn[k]);
        expect(f[layout.domains + 16 * k + 3]).toBe(r.domainDatum[k]);
      }
      // P-040's budget: the record within 4 MB on the GPU.
      expect(words.byteLength).toBeLessThan(4 * 1024 * 1024);
    }
  });
});
