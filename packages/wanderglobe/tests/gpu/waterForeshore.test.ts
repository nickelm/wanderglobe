import { describe, expect, it } from 'vitest';
import { Vec3d } from '../../src/core/vec3d';
import { tileForDirection, tileSampleIndex, TILE_TEXELS } from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { MAX_BAKED_LEVEL, TileSynthesizer } from '../../src/world/gpu/tileSynth';
import type { TileData } from '../../src/world/gpu/tileSynth';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { cellCenterDirection } from '../../src/world/rivers';
import { waterIndexOf } from '../../src/world/water/waterIndex';
import { testGpu } from './device';

const gpu = await testGpu();

describe.skipIf(!gpu)('the foreshore in the tiles (GPU)', async () => {
  const params = { ...DEFAULT_PLANET_PARAMS, erosionStrength: 0.3 };
  const world = generateWorld(params, { resolution: 64 });
  const g = gpu
    ? await buildGlobalWorld(gpu, params, world, {
        n: 256,
        finish: async (input) => finishWorld(input),
      })
    : null;
  const index = g ? waterIndexOf(g, params) : null;
  const synth = g
    ? new TileSynthesizer(g.grid, {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: params.radius,
        biome: g.finish.biome,
        lakeDepth: g.finish.drainage.lakeDepth,
        height: g.height,
        forest: g.finish.forest,
        treeline: g.finish.treeline,
        lithology: g.finish.lithology,
        geology: g.geology,
        province: g.finish.province,
        basinCell: g.finish.drainage.basinCell,
        basinLevel: g.finish.drainage.basinLevel,
        index: index!,
        water: 'planned',
      })
    : null;

  /** Low, warm coasts with the largest tides. */
  const coasts = (count: number): Vec3d[] => {
    const { height, n } = g!;
    const found: { d: Vec3d; range: number }[] = [];
    for (let c = 0; c < height.length; c += 3) {
      const i = c % n;
      const j = Math.floor(c / n) % n;
      if (i < 1 || j < 1 || i > n - 2 || j > n - 2) continue;
      if (height[c]! > 0 === height[c + 1]! > 0) continue;
      const rise = Math.hypot(height[c + 1]! - height[c - 1]!, height[c + n]! - height[c - n]!);
      const d = cellCenterDirection(n, c);
      if (rise < 60 || rise > 160 || Math.abs(d.y) > 0.6) continue;
      found.push({ d, range: index!.plan.coast.tidalRange(d) });
    }
    found.sort((a, b) => b.range - a.range);
    const out: Vec3d[] = [];
    for (const f of found)
      if (out.length < count && out.every((o) => o.distanceTo(f.d) > 0.05)) out.push(f.d);
    return out;
  };

  it('flattens the ground between the tides, leaves the shoreline, and leaves the bare ground', async () => {
    const at = coasts(4);
    const keys = at.map((d) => tileForDirection(d, MAX_BAKED_LEVEL));
    const bare = await synth!.bare(keys);
    synth!.plan(index!, index!.tiles);
    const flat = await synth!.generate(keys);
    // The same kernel without the tide.
    (synth!.tuning as { foreshore: number }).foreshore = 0;
    const raw = await synth!.generate(keys);
    (synth!.tuning as { foreshore: number }).foreshore = 1;
    expect(gpu!.errors).toEqual([]);
    const again = await synth!.bare(keys);
    again.forEach((t, k) => expect(t.height).toEqual(bare[k]!.height));
    let moved = 0;
    let crossed = 0;
    let wider = 0;
    flat.forEach((t, k) => {
      const range = index!.plan.coast.tidalRange(at[k]!);
      for (let q = 0; q < t.height.length; q++) {
        const h = t.height[q]!;
        const was = raw[k]!.height[q]!;
        if (Math.abs(h - was) > 0.01) moved++;
        if (h > 0 !== was > 0) crossed++;
        wider += Number(Math.abs(h) < range / 2) - Number(Math.abs(was) < range / 2);
        // Never away from the sea's level, but for what a marsh or a valley holds.
        expect(Math.abs(h)).toBeLessThan(Math.abs(was) + 1.5);
      }
    });
    expect(moved).toBeGreaterThan(100);
    expect(wider).toBeGreaterThan(20);
    expect(crossed).toBeLessThan(moved / 50);
  }, 200_000);

  it('gives neighbors and levels one ground', async () => {
    const [d] = coasts(1);
    const k = tileForDirection(d!, MAX_BAKED_LEVEL);
    const right: TileKey = { ...k, x: k.x + 1 };
    const up: TileKey = { face: k.face, level: k.level - 1, x: k.x >> 1, y: k.y >> 1 };
    const [a, b, c] = (await synth!.generate([k, right, up])) as [TileData, TileData, TileData];
    const ox = (k.x & 1) * (TILE_TEXELS / 2);
    const oy = (k.y & 1) * (TILE_TEXELS / 2);
    const off: number[] = [];
    for (let y = 0; y <= TILE_TEXELS; y++) {
      if (right.x < 2 ** k.level)
        expect(a.height[tileSampleIndex(TILE_TEXELS, y)]).toBe(b.height[tileSampleIndex(0, y)]);
      if (y % 2 === 0)
        for (let x = 0; x <= TILE_TEXELS; x += 2) {
          const h = a.height[tileSampleIndex(x, y)]!;
          if (Math.abs(h) < 1.5)
            off.push(Math.abs(h - c.height[tileSampleIndex(ox + x / 2, oy + y / 2)]!));
        }
    }
    off.sort((p, q) => p - q);
    expect(off.length).toBeGreaterThan(10);
    expect(off[off.length >> 1]!).toBeLessThan(1);
  }, 200_000);
});
