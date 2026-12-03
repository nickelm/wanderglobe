import { describe, expect, it } from 'vitest';
import {
  ALBEDO_MAX,
  PAINT_MATERIALS,
  paintKit,
  paintKitBytes,
  paintMaterial,
} from '../src/workers/paintKit';

describe('the painted kit (WP-2.43a)', () => {
  const kit = paintKit();
  const n = kit.size * kit.size;

  it('paints the same kit every time, from its own seed', () => {
    const a = paintMaterial('grass', 128);
    const b = paintMaterial('grass', 128);
    expect(Array.from(a.r)).toEqual(Array.from(b.r));
    expect(Array.from(a.h)).toEqual(Array.from(b.h));
    expect(kit.layers).toBe(PAINT_MATERIALS.length);
    expect(kit.albedo.length).toBe(n * 4 * kit.layers);
    expect(kit.slope.length).toBe(n * 2 * kit.layers);
    expect(paintKitBytes()).toBeLessThan(32 * 2 ** 20);
  });

  it('gives every material an albedo of mean 1 in linear terms, per channel', () => {
    PAINT_MATERIALS.forEach((m, layer) => {
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let i = 0; i < n; i++) sum += kit.albedo[(layer * n + i) * 4 + c]!;
        const mean = (sum / n / 255) * ALBEDO_MAX;
        expect(Math.abs(mean - 1), `${m.name} channel ${c}`).toBeLessThan(0.01);
      }
    });
  });

  it('tiles without a seam: the edges meet as any two neighboring texels do', () => {
    const s = kit.size;
    PAINT_MATERIALS.forEach((m, layer) => {
      // Albedo and relief, and the gradient: the summed step across the wrap, between the last
      // column (row) and the first, against the largest such step between two columns (rows)
      // inside the tile. A seam would be a step well beyond any column inside (a straw ending
      // at the edge may set the largest step by itself).
      const across = (data: Uint8Array, ch: number, horizontal: boolean) => {
        const step = (j: number) => {
          let sum = 0;
          for (let k = 0; k < s; k++)
            for (let c = 0; c < ch; c++) {
              const at = (x: number, y: number) => data[(layer * n + y * s + x) * ch + c]!;
              sum += horizontal
                ? Math.abs(at(j, k) - at((j + 1) % s, k))
                : Math.abs(at(k, j) - at(k, (j + 1) % s));
            }
          return sum;
        };
        let inside = 0;
        for (let j = 0; j < s - 1; j++) inside = Math.max(inside, step(j));
        return { wrap: step(s - 1), inside };
      };
      for (const horizontal of [true, false])
        for (const [data, ch] of [
          [kit.albedo, 4],
          [kit.slope, 2],
        ] as const) {
          const { wrap, inside } = across(data, ch, horizontal);
          expect(wrap, `${m.name} ${horizontal ? 'x' : 'y'} ${ch}`).toBeLessThan(inside * 1.5);
        }
    });
  });
});
