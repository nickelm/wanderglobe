/**
 * The coasts' and the forest's response to erosion settings (WP-2.70 follow-up): builds a
 * seed's global world with erosion overrides (not cached) and prints the global grid's coastal
 * cells' heights (land cells beside the sea), the forest's share of land and the cell under the
 * benchmark walk's first key.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/coastExperiment.preview.ts
 *
 * Env: SEED (1983), GRES (the app's default), ERO (JSON of `GlobalOptions.erosion`, e.g.
 * '{"rockTuning":{"contactRatio":0}}' or '{"landform":{"gain":1}}'; default none).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace, latLonToDirection } from '../src/core/coords';
import type { CubeFaceUv } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { finishWorld } from '../src/world/finishWorld';
import { buildGlobalWorld } from '../src/world/globalPipeline';
import type { GlobalOptions } from '../src/world/globalPipeline';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { zoneSettlements } from '../src/world/zones';
import { testGpu } from '../tests/gpu/device';

it('coasts and forest under erosion overrides', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const env = process.env;
  const built = buildWorld(
    { ...DEFAULT_PLANET_PARAMS, seed: env.SEED ?? '1983' },
    { resolution: COARSE_RESOLUTION },
  );
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const erosion = env.ERO ? (JSON.parse(env.ERO) as GlobalOptions['erosion']) : undefined;
  const global = await buildGlobalWorld(gpu, params, built.world, {
    n: Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    erosion,
    finish: async (input) => finishWorld({ ...input, settlements: zoneSettlements(built.graph) }),
  });
  const n = global.n;
  const h = global.height;
  const f = global.finish;
  const lake = f.drainage.lakeDepth;
  const grid = new CubeGrid(n);
  const coast: number[] = [];
  let land = 0;
  let forested = 0;
  for (let c = 0; c < grid.cellCount; c++) {
    if (h[c]! <= 0) continue;
    const w = grid.areas[c]!;
    land += w;
    const t = Math.max(0, Math.min(1, (f.treeline[c]! + 30 - h[c]!) / 60));
    if (!(lake[c]! > 0) && (f.forest[c]! / 255) * t * t * (3 - 2 * t) >= 0.42) forested += w;
    if (lake[c]! > 0) continue;
    for (let k = 0; k < 4; k++) {
      const nb = grid.neighbors4[c * 4 + k]!;
      if (h[nb]! <= 0 && !(lake[nb]! > 0)) {
        coast.push(h[c]!);
        break;
      }
    }
  }
  const s = Float64Array.from(coast).sort();
  const q = (p: number) => s[Math.floor(p * (s.length - 1))]!.toFixed(0);
  const walk = JSON.parse(
    readFileSync(join(import.meta.dirname, 'bench', 'paths', 'walk.json'), 'utf8'),
  ) as {
    keys: { lat: number; lon: number }[];
  };
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  directionToCubeFace(latLonToDirection(walk.keys[0]!.lat, walk.keys[0]!.lon), uv);
  const wc =
    (uv.face * n + Math.min(n - 1, Math.floor(uv.v * n))) * n +
    Math.min(n - 1, Math.floor(uv.u * n));
  console.log(
    `ERO ${env.ERO ?? 'none'}: coastal cells ${coast.length}, height q10/50/90 ${q(0.1)} / ${q(0.5)} / ${q(0.9)} m, ` +
      `under 10 m ${((100 * s.filter((x) => x < 10).length) / s.length).toFixed(2)}%, under 30 m ${((100 * s.filter((x) => x < 30).length) / s.length).toFixed(1)}%; ` +
      `forested ${((100 * forested) / land).toFixed(1)}% of land; walk cell: height ${h[wc]!.toFixed(0)} m, tree line ${f.treeline[wc]!.toFixed(0)} m, biome ${f.biome[wc]}, base ${f.forest[wc]}`,
  );
});
