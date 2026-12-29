import { describe, expect, it } from 'vitest';
import { DAMP_KIT, DAMP_LAYER, dampKit } from '../src/workers/dampKit';
import { EARTH_KIT, EARTH_LAYER, earthKit } from '../src/workers/earthKit';

const N = 128;
const kit = dampKit(N);
const at = (layer: number, i: number, j: number, c: number) =>
  kit.data[(layer * N * N + (((j % N) + N) % N) * N + (((i % N) + N) % N)) * 4 + c]!;

describe('the surfaces of a wet land (WP-2.212)', () => {
  it('bakes the same bytes every time, its wood and weather those of the earthen kit', () => {
    expect(Buffer.from(dampKit(N).data).equals(Buffer.from(kit.data))).toBe(true);
    expect(DAMP_KIT.layers).toBe(EARTH_KIT.layers);
    const earth = earthKit(N);
    const layer = (data: Uint8Array, k: number) =>
      Buffer.from(data.slice(k * N * N * 4, (k + 1) * N * N * 4));
    for (const k of ['wood', 'macro'] as const)
      expect(layer(kit.data, DAMP_LAYER[k]).equals(layer(earth.data, EARTH_LAYER[k])), k).toBe(
        true,
      );
  });

  it('keeps each tone at a mean of 1 and its slopes level, so that distance leaves the color', () => {
    for (const name of ['mat', 'split', 'palm'] as const) {
      const mean = [0, 0, 0];
      for (let j = 0; j < N; j++)
        for (let i = 0; i < N; i++)
          for (let c = 0; c < 3; c++) mean[c]! += at(DAMP_LAYER[name], i, j, c) / 255 / (N * N);
      expect(Math.abs(mean[0]! * 2 - 1), name).toBeLessThan(0.03);
      expect(Math.abs(mean[1]! - 0.5), name).toBeLessThan(0.02);
      expect(Math.abs(mean[2]! - 0.5), name).toBeLessThan(0.02);
    }
  });

  it('wraps every layer without a seam', () => {
    for (const [name, layer] of Object.entries(DAMP_LAYER)) {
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
});
