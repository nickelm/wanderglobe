/**
 * Writes what `compare.mjs` feeds to every engine: a world's maps as this machine's GPU makes them
 * and Node's results of the stages between (`EngineDump`). `compare.mjs` runs it where a dump is
 * missing.
 *
 * Env: `SEED` (1983), `TRES` the coarse grid (128), `GRES` the global one (512), `OUT` the folder
 * (`tools/out/engines/<seed>-<tres>-<gres>`).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { COARSE_RESOLUTION } from '../../src/world/coarsePass';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { drawnGround } from '../../src/world/water/drawnGround';
import { buildWorld } from '../../src/world/worldBuild';
import { GENERATOR_VERSION } from '../../src/world/worldStore';
import { zoneSettlements } from '../../src/world/zones';
import { testGpu } from '../../tests/gpu/device';
import { pack } from './pack';
import { bareSynthesizer } from './stages';
import type { EngineDump } from './stages';

const { SEED, TRES, GRES, OUT } = process.env;
const seed = Number(SEED ?? DEFAULT_PLANET_PARAMS.seed);
const tectonicN = Number(TRES ?? COARSE_RESOLUTION);
const globalN = Number(GRES ?? DEFAULT_GLOBAL_RESOLUTION);
const out = OUT ?? join('tools/out/engines', `${seed}-${tectonicN}-${globalN}`);

it('writes the dump', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const params = { ...DEFAULT_PLANET_PARAMS, seed };
  const { world, graph } = buildWorld(params, { resolution: tectonicN });
  let maps: EngineDump['maps'] | undefined;
  const global = await buildGlobalWorld(gpu, params, world, {
    n: globalN,
    finish: (input) => {
      const { valleyFloor, spring, runoff, precipitation } = input;
      const { seaLevelTemperature, temperatureRange } = input;
      maps = {
        height: input.height.slice(),
        uplift: new Float32Array(0),
        runoff,
        precipitation,
        seaLevelTemperature,
        temperatureRange,
        valleyFloor: valleyFloor!,
        spring: spring!,
      };
      return Promise.resolve(finishWorld({ ...input, settlements: zoneSettlements(graph) }));
    },
  });
  const drawn = await drawnGround(
    bareSynthesizer({ world, graph, params }, global),
    global.height,
    globalN,
  );
  if (gpu.errors.length > 0) throw new Error(gpu.errors.join('\n'));
  const dump: EngineDump = {
    version: GENERATOR_VERSION,
    params,
    tectonicN,
    globalN,
    maps: { ...maps!, uplift: global.uplift },
    drawn: [...drawn.tiles],
    world,
    graph,
    finish: global.finish,
    height: global.height,
  };
  const { text, bytes } = pack(dump);
  mkdirSync(out, { recursive: true });
  // ASCII only: some shells read a text as Latin-1, some as UTF-8.
  const escaped = text.replace(
    /[^ -~]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`,
  );
  writeFileSync(join(out, 'dump.bin'), bytes);
  writeFileSync(join(out, 'dump.json'), escaped);
}, 3_600_000);
