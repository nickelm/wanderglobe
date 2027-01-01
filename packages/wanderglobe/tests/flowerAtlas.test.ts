import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FLOWER_SORTS } from '../src/world/placement/flowerSorts';
import { FLOWER_TILE, paintFlowers } from '../src/workers/flowerPaint';

describe('the flowers’ pictures (WP-2.160b)', () => {
  const atlas = paintFlowers();
  const dir = process.env.FLOWER_ATLAS_OUT;
  it.runIf(dir)('are written for a look', () => {
    mkdirSync(dir!, { recursive: true });
    writeFileSync(`${dir}/atlas.json`, JSON.stringify({ ms: atlas.ms, means: atlas.means }));
    const l = atlas.levels[0]!;
    writeFileSync(`${dir}/atlas.rgba`, l.data);
  });
  it('have the color the meadow has from afar', () => {
    FLOWER_SORTS.forEach((s, k) => {
      const want = [16, 8, 0].map((b) => ((s.color >> b) & 255) / 255);
      const mean = atlas.means[k]!;
      want.forEach((w, c) =>
        expect(Math.abs(mean.color[c]! - w), `${s.name} ${c}`).toBeLessThan(0.06),
      );
      expect(mean.cover, s.name).toBeGreaterThan(0.25);
      expect(mean.cover, s.name).toBeLessThan(0.85);
    });
  });
  it('keep their tiles apart: no cover on an edge', () => {
    const { data, width, height } = atlas.levels[0]!;
    for (let j = 0; j < height; j++)
      for (let i = 0; i < width; i++) {
        const e = [i % FLOWER_TILE, j % FLOWER_TILE];
        if (e.every((v) => v > 1 && v < FLOWER_TILE - 2)) continue;
        expect(data[(j * width + i) * 4 + 3]!).toBeLessThan(60);
      }
  });
});
