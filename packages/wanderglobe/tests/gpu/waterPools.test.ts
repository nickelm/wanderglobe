import { describe, expect, it } from 'vitest';
import { projectToCubeFace } from '../../src/core/coords';
import { tileForDirection, tileSampleIndex, TILE_TEXELS } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import { TileCover } from '../../src/world/biomes';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { MAX_BAKED_LEVEL, NO_LAKE, TileSynthesizer } from '../../src/world/gpu/tileSynth';
import type { TileData } from '../../src/world/gpu/tileSynth';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { cellCenterDirection } from '../../src/world/rivers';
import { waterIndexOf } from '../../src/world/water/waterIndex';
import { testGpu } from './device';

const gpu = await testGpu();

/** The sample of a tile nearest `p`, as its column and row. */
function sampleAt(t: TileData, p: readonly [number, number, number]): [number, number] {
  const uv = projectToCubeFace(new Vec3d(...p), t.key.face);
  const n = TILE_TEXELS << t.key.level;
  return [
    Math.round(uv.u * n - t.key.x * TILE_TEXELS),
    Math.round(uv.v * n - t.key.y * TILE_TEXELS),
  ];
}

describe.skipIf(!gpu)('small waters in the tiles (GPU)', async () => {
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
        water: index!.tiles,
      })
    : null;

  it('holds a listed crater lake and hot spring at the listed level, inside their rims', async () => {
    const features = index!.pools!.features;
    const picked = [
      ...features.filter((f) => f.form === 'maar').slice(0, 2),
      ...features.filter((f) => f.form === 'cone').slice(0, 1),
      ...features.filter((f) => f.kind === 'hot-spring').slice(0, 2),
    ];
    expect(new Set(picked.map((f) => f.kind)).size).toBe(2);
    const waters = picked.flatMap((f) => f.pools ?? [f]);
    const tiles = await synth!.generate(
      waters.map((w) => tileForDirection(new Vec3d(...w.point), MAX_BAKED_LEVEL)),
    );
    expect(gpu!.errors).toEqual([]);
    waters.forEach((w, k) => {
      const t = tiles[k]!;
      const [x0, y0] = sampleAt(t, w.point);
      const start = tileSampleIndex(x0, y0);
      expect(t.lake[start]).toBeCloseTo(w.level, 1);
      expect(t.height[start]!).toBeLessThan(w.level);
      // The water's samples from the center out: one level, and a dry rim no lower all round.
      const seen = new Set([start]);
      const queue: [number, number][] = [[x0, y0]];
      while (queue.length > 0) {
        const [x, y] = queue.pop()!;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const [i, j] = [x + dx, y + dy];
            if (i < 0 || j < 0 || i > TILE_TEXELS || j > TILE_TEXELS) continue;
            const q = tileSampleIndex(i, j);
            if (seen.has(q)) continue;
            seen.add(q);
            const h = t.height[q]!;
            const lake = t.lake[q]!;
            if (lake > h && Math.abs(lake - w.level) < 0.01) {
              expect(t.material[q]! & 0xff).toBe(TileCover.Marsh);
              queue.push([i, j]);
            } else expect(h).toBeGreaterThanOrEqual(w.level - 0.01);
          }
      }
      expect(seen.size).toBeLessThan((2 * (2.2 * w.radius)) ** 2 / 300);
    });
  }, 120_000);

  it('keeps every wet sample of a pond under its level', async () => {
    // Glacial ground: the tile of the first kettles found over the world's glaciated lowlands.
    const found: Vec3d[] = [];
    for (let c = 0; c < g!.height.length && found.length < 2; c += 97) {
      if (g!.height[c]! <= 20) continue;
      const d = cellCenterDirection(g!.n, c);
      const near = index!.pools!.near(d, 2500).filter((f) => f.kind === 'kettle');
      if (near.length > 1) found.push(new Vec3d(...near[0]!.point));
    }
    for (const p of found) {
      const [t] = await synth!.generate([tileForDirection(p, MAX_BAKED_LEVEL)]);
      const [x, y] = sampleAt(t!, [p.x, p.y, p.z]);
      const q = tileSampleIndex(x, y);
      expect(t!.lake[q]!).toBeGreaterThan(NO_LAKE / 2);
      expect(t!.lake[q]!).toBeGreaterThan(t!.height[q]!);
    }
  }, 120_000);
});
