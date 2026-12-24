/**
 * The tile kernel over a made-up global grid with great steps (WP-2.167): it reads the grid as the
 * CPU's twin does, and no straight cut stands on the lines through the cells' centers.
 */
import { describe, expect, it } from 'vitest';
import {
  tileKey,
  tileSampleDirection,
  tileSampleIndex,
  TILE_SAMPLES,
  TILE_TEXELS,
} from '../../src/core/tiles';
import { Biome } from '../../src/world/biomes';
import { GlobalGrid } from '../../src/world/gpu/globalGrid';
import { TileSynthesizer } from '../../src/world/gpu/tileSynth';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { RiverIndex } from '../../src/world/riverIndex';
import { splineMapSampler } from '../../src/world/water/ground';
import { ESCARPMENT, escarpmentGrid } from './escarpment';
import { testGpu } from './device';

const gpu = await testGpu();
const N = ESCARPMENT.n;

describe.skipIf(!gpu)('the tile kernel over great steps of the global grid (GPU)', () => {
  it('meets on the grid lines and agrees with the CPU', async () => {
    const { seed, radius, reliefScale } = DEFAULT_PLANET_PARAMS;
    const height = escarpmentGrid();
    const cells = height.length;
    const grid = new GlobalGrid(gpu!, N);
    grid.upload('height', height);
    grid.upload('uplift', new Float32Array(cells));
    const synth = new TileSynthesizer(grid, {
      seed,
      reliefScale,
      radius,
      biome: new Uint8Array(cells).fill(Biome.TemperateGrassland),
      lakeDepth: new Float32Array(cells),
      height,
      forest: new Uint8Array(cells),
      treeline: new Float32Array(cells).fill(9000),
      index: new RiverIndex({ count: 0 } as ConstructorParameters<typeof RiverIndex>[0], {
        height,
        radius,
        assembled: {
          segments: { count: 0, data: new Float64Array(0) },
          lines: new Uint32Array(1),
          oxbows: new Uint32Array(1),
          deltas: new Float64Array(0),
        },
      }),
      // The grid's ground alone.
      tuning: {
        layeredRemap: 0,
        landformStamps: 0,
        microRelief: 0,
        hillRelief: 0,
        gullies: 0,
        alpineRelief: [0, 0],
        detailPlains: 0,
        detailPerUplift: 0,
        butteHeight: 0,
      },
    });
    const twin = splineMapSampler(height, N);
    // Level 3: 32 samples a cell, the lines through the centers at every 16th of them.
    const per = (TILE_TEXELS << 3) / N;
    expect(per).toBe(32);
    const keys = [0, 1, 2, 3, 4, 5].map((f) => tileKey(f as 0, 3, 2 + (f % 3), 3 + (f % 2)));
    const tiles = await synth.generate(keys);
    expect(gpu!.errors).toEqual([]);
    let off = 0;
    // The greatest second difference of three samples, on the lines and beside them.
    const kink = { line: 0, beside: 0 };
    let relief = 0;
    for (const t of tiles) {
      relief = Math.max(relief, t.maxHeight - t.minHeight);
      const h = (x: number, y: number) => t.height[tileSampleIndex(x, y)]!;
      for (let y = 0; y < TILE_SAMPLES; y++)
        for (let x = 0; x < TILE_SAMPLES; x++) {
          off = Math.max(off, Math.abs(h(x, y) - twin(tileSampleDirection(t.key, x, y))));
          if (x < 1 || x > TILE_TEXELS - 2) continue;
          for (const v of [
            h(x + 2, y) - 3 * h(x + 1, y) + 3 * h(x, y) - h(x - 1, y),
            h(y, x + 2) - 3 * h(y, x + 1) + 3 * h(y, x) - h(y, x - 1),
          ]) {
            const phase = (x + 1) % per;
            const which = phase === 16 || phase === 17 ? 'line' : 'beside';
            kink[which] = Math.max(kink[which], Math.abs(v));
          }
        }
    }
    expect(relief).toBeGreaterThan(1500);
    expect(off).toBeLessThan(0.25);
    // A cut is a jump between two samples: hundreds of meters before, now the spline's own bend.
    expect(kink.line).toBeLessThan(0.02 * relief);
    synth.dispose();
    grid.dispose();
  });
});
