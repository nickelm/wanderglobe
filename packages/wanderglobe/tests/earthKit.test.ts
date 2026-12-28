import { describe, expect, it } from 'vitest';
import { DEVICE_PROFILE, GROUND_PROFILE } from '../src/profiles';
import { rng } from '../src/core/rng';
import { EARTH_KIT, EARTH_LAYER, earthKit, earthKitBytes } from '../src/workers/earthKit';
import { neglectOf } from '../src/world/settlements/grown/weathering';

const N = 128;
const kit = earthKit(N);
const at = (layer: number, i: number, j: number, c: number) =>
  kit.data[(layer * N * N + (((j % N) + N) % N) * N + (((i % N) + N) % N)) * 4 + c]!;

describe('the earthen surfaces (WP-2.209)', () => {
  it('bakes the same bytes every time', () => {
    expect(Buffer.from(earthKit(N).data).equals(Buffer.from(kit.data))).toBe(true);
    expect(kit.data.length).toBe(N * N * 4 * EARTH_KIT.layers);
  });

  it('keeps each tone at a mean of 1 and its slopes level, so that distance leaves the clay', () => {
    for (const [name, layer] of Object.entries(EARTH_LAYER)) {
      if (name === 'macro') continue;
      const mean = [0, 0, 0];
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++)
          for (let c = 0; c < 3; c++) mean[c]! += at(layer, i, j, c) / 255 / (N * N);
      expect(Math.abs(mean[0]! * 2 - 1), name).toBeLessThan(0.03);
      expect(Math.abs(mean[1]! - 0.5), name).toBeLessThan(0.02);
      expect(Math.abs(mean[2]! - 0.5), name).toBeLessThan(0.02);
    }
  });

  it('wraps every layer without a seam', () => {
    for (const [name, layer] of Object.entries(EARTH_LAYER)) {
      const step = (k: number, across: boolean) => {
        let sum = 0;
        for (let q = 0; q < N; q++)
          sum += across
            ? Math.abs(at(layer, k, q, 0) - at(layer, k - 1, q, 0))
            : Math.abs(at(layer, q, k, 0) - at(layer, q, k - 1, 0));
        return sum / N;
      };
      for (const across of [true, false]) {
        const inside = Math.max(...Array.from({ length: N - 1 }, (_, k) => step(k + 1, across)));
        expect(step(0, across), name).toBeLessThanOrEqual(inside);
      }
    }
  });

  it('takes a quarter of the memory on a phone', () => {
    const [full, small] = [GROUND_PROFILE, DEVICE_PROFILE].map((p) =>
      earthKitBytes(p.budgets.memory.earthTexels),
    );
    expect(full! / 2 ** 20).toBeLessThan(7);
    expect(small! * 4).toBeCloseTo(full!, -2);
  });

  it('wears poor houses more than rich ones, and each by its own seed', () => {
    const r = rng(1, 'neglect');
    const seeds = Array.from({ length: 200 }, () => Math.floor(r.nextFloat() * 2 ** 32));
    const all = (wealth: number) =>
      seeds.map((seed) => neglectOf({ state: 'sound', wealth, seed }));
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    expect(mean(all(0.1))).toBeGreaterThan(mean(all(0.9)) + 0.3);
    expect(new Set(all(0.5)).size).toBeGreaterThan(100);
    for (const w of [0, 0.5, 1]) for (const n of all(w)) expect(n >= 0 && n <= 1).toBe(true);
  });
});
