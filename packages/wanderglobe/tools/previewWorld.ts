/**
 * A generated world for offline tools, cached on disk between runs.
 *
 * The cache lives in the OS temp directory (not tools/out, which is inside
 * Dropbox): a world at 1024² is about 150 MB. Keys come from `worldKey`, so a
 * GENERATOR_VERSION bump or a parameter change regenerates.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import type { GpuContext } from '../src/world/gpu/gpuContext';
import { finishWorld } from '../src/world/finishWorld';
import { buildGlobalWorld, restoreGlobalWorld } from '../src/world/globalPipeline';
import type { GlobalWorld } from '../src/world/globalPipeline';
import type { PlanetParams } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { zoneSettlements } from '../src/world/zones';
import type { World } from '../src/world/pipeline';
import { GENERATOR_VERSION, worldKey } from '../src/world/worldStore';
import type { StoredWorld } from '../src/world/worldStore';

const CACHE_DIR = join(tmpdir(), 'wanderglobe-tools-worlds');

export interface PreviewWorld {
  world: World;
  global: GlobalWorld;
}

export async function previewWorld(
  gpu: GpuContext,
  params: PlanetParams,
  tectonicN: number,
  globalN: number,
): Promise<PreviewWorld> {
  const key = worldKey(params, tectonicN, globalN);
  const file = join(CACHE_DIR, `${key}.v8`);
  if (existsSync(file)) {
    const stored = deserialize(readFileSync(file)) as StoredWorld;
    if (stored.version === GENERATOR_VERSION) {
      console.log(`world ${key}: from cache`);
      return {
        world: stored.tectonic,
        global: await restoreGlobalWorld(gpu, stored.global, stored.tectonic.info.geology),
      };
    }
  }
  const t0 = performance.now();
  // The coarse pass with its graph, as the app runs it: the zones read its settlements.
  const built = buildWorld(params, { resolution: tectonicN });
  const world = built.world;
  const global = await buildGlobalWorld(gpu, params, world, {
    n: globalN,
    finish: async (input) => finishWorld({ ...input, settlements: zoneSettlements(built.graph) }),
  });
  console.log(`world ${key}: generated in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  const stored: StoredWorld = {
    key,
    version: GENERATOR_VERSION,
    savedAt: Date.now(),
    tectonic: world,
    global: { n: global.n, height: global.height, uplift: global.uplift, finish: global.finish },
  };
  mkdirSync(CACHE_DIR, { recursive: true });
  writeFileSync(file, serialize(stored));
  return { world, global };
}
