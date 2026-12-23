/**
 * The generation's memory by step (WP-2.153): the coarse pass, the global pass, the terrain's
 * services and the first LINKS roads and paths of a world, as `openWorld` runs them, with what
 * each step asks of WebGPU at most (`meterGpuMemory`), the parts at that moment, and the typed
 * arrays alive. Writes tools/out/wp2153/build-<TAG>.json and prints tables.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/memoryBuild.preview.ts --disable-console-intercept
 *
 * Env: SEED (1983), GRES (512, the app's), TECT (the app's coarse grid), EROSION (0.02: the
 * erosion's strength, which sets its iterations and none of its buffers; 1 is the app's, hours on
 * a software driver), LINKS (24; 0 skips the roads), WORKERS (8: how many links are under way at
 * once, as the app's pool has them), TAG.
 *
 * What it can and cannot say: the bytes asked for are the app's. Here everything runs in one
 * process; in the app the coarse pass and the finish run in a worker, whose own heap comes on top,
 * and each alignment worker holds a copy of its link's tiles. "Arrays" is Node's count of typed
 * arrays after a collection where Node runs with --expose-gc, else with garbage in it. The driver's
 * compiled kernels are not counted.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import type { MemoryPart } from '../src/dev/memoryInventory';
import { meterGpuMemory, typedArrayParts } from '../src/dev/memoryInventory';
import { finishWorld } from '../src/world/finishWorld';
import { buildGlobalWorld } from '../src/world/globalPipeline';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { buildAlignments } from '../src/world/networks/build';
import { groundField, NETWORK, planLink, profileLink } from '../src/world/networks/link';
import {
  drawnGroundSampler,
  drawnLakeSampler,
  drawnRouterGround,
  drawnTileOf,
  regroundPlan,
  renderDetailNoise,
} from '../src/world/networks/fineGround';
import { taskRivers } from '../src/world/networks/riverCrossings';
import { linkTasks } from '../src/world/networks/tasks';
import { groundCover, tileHeightSampler } from '../src/world/networks/tileHeights';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';

const env = process.env;
const MIB = 2 ** 20;
const mib = (b: number) => (b / MIB).toFixed(1).padStart(8);

it('lists the memory of a world being made, by step', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const meter = meterGpuMemory(gpu.device);
  const gc = (globalThis as { gc?: () => void }).gc;
  const params = {
    ...DEFAULT_PLANET_PARAMS,
    seed: env.SEED ?? '1983',
    erosionStrength: Number(env.EROSION ?? 0.02),
  };
  const R = params.radius;
  const steps: { step: string; gpuMost: number; arraysMost: number; parts: MemoryPart[] }[] = [];
  let now: (typeof steps)[number] | null = null;
  const look = () => {
    if (!now) return;
    if (meter.bytes > now.gpuMost) {
      now.gpuMost = meter.bytes;
      now.parts = meter.parts();
    }
    now.arraysMost = Math.max(now.arraysMost, process.memoryUsage().arrayBuffers);
  };
  // Every resource made looks: the meter's own peak has no parts.
  const add = meter.add.bind(meter);
  meter.add = (kind, name, bytes, count) => {
    add(kind, name, bytes, count);
    if (count > 0) look();
  };
  const begin = (step: string) => {
    look();
    gc?.();
    now = { step, gpuMost: 0, arraysMost: 0, parts: [] };
    steps.push(now);
    look();
  };
  begin('planet and its graph');
  const built = buildWorld(params, { resolution: Number(env.TECT ?? COARSE_RESOLUTION) });
  const global = await buildGlobalWorld(gpu, params, built.world, {
    n: Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    finish: async (input) => {
      look();
      const out = finishWorld(input);
      look();
      return out;
    },
    onProgress: (stage) => {
      if (`terrain: ${stage}` !== now?.step) begin(`terrain: ${stage}`);
      look();
    },
  });
  begin('the river index and the tile kernel');
  const index = new RiverIndex(global.finish.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: global.finish.drainage.lakeDepth,
    channels: global.finish.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: global.finish.biome,
    lakeDepth: global.finish.drainage.lakeDepth,
    height: global.height,
    forest: global.finish.forest,
    treeline: global.finish.treeline,
    windEast: built.world.maps.windEast,
    windNorth: built.world.maps.windNorth,
    lithology: global.finish.lithology,
    geology: global.geology,
    province: global.finish.province,
    basinCell: global.finish.drainage.basinCell,
    basinLevel: global.finish.drainage.basinLevel,
    index,
    settlements: tileSettlements(built.graph.settlements),
  });
  look();
  const links = Number(env.LINKS ?? 24);
  if (links > 0) {
    begin('roads');
    const field = groundField(params.seed, R);
    const detail = renderDetailNoise(params.seed);
    let handed = 0;
    let most = 0;
    let largest = 0;
    /** What a worker holds a copy of, by link under way. */
    const hold = <T>(tiles: readonly unknown[], f: () => T): T => {
      const bytes = typedArrayParts({ tiles }).reduce((s, p) => s + p.bytes, 0);
      handed += bytes;
      most = Math.max(most, handed);
      largest = Math.max(largest, bytes);
      look();
      const out = f();
      handed -= bytes;
      return out;
    };
    // Roads and paths as the app takes them, a run of each.
    const all = linkTasks(built.graph, R, { paths: true });
    const roads = all.filter((t) => t.network === NETWORK.Road);
    const paths = all.filter((t) => t.network !== NETWORK.Road);
    const al = await buildAlignments({
      tasks: [...roads.slice(0, links), ...paths.slice(0, links)],
      radius: R,
      workers: Number(env.WORKERS ?? 8),
      synthesize: async (keys) =>
        (await synth.generate(keys)).map((t) => ({
          height: t.height,
          cover: groundCover(t.material),
        })),
      synthesizeGround: async (keys) => (await synth.generate(keys)).map(drawnTileOf),
      rivers: (keys) => taskRivers(index, keys, R),
      plan: async (task, tiles, rivers) =>
        hold(tiles, () => {
          const ground =
            task.network === NETWORK.Road
              ? drawnRouterGround(new Map(tiles), R, detail)
              : tileHeightSampler(new Map(tiles));
          return planLink(
            task,
            {
              height: ground.height,
              cover: ground.cover,
              rivers: rivers ?? undefined,
              field,
              seed: params.seed,
            },
            R,
          );
        }),
      profile: async (plan, tiles) =>
        hold(tiles, () => {
          const ground = drawnGroundSampler(
            new Map(tiles.map(([k, t]) => [k, t.height])),
            R,
            detail,
          );
          return profileLink(
            regroundPlan(plan, ground.height, drawnLakeSampler(new Map(tiles))),
            R,
          );
        }),
    });
    look();
    console.log(
      `roads: ${roads.length} roads and ${paths.length} paths in all, ${(al.ms / 1000).toFixed(0)} s for ${links} of each here; ` +
        `the largest link's tiles, which its worker holds a copy of: ${mib(largest)} MiB`,
    );
  }
  begin('ready');
  for (const s of steps) {
    console.log(`${s.step.padEnd(42)} GPU ${mib(s.gpuMost)} MiB, arrays ${mib(s.arraysMost)} MiB`);
  }
  const worst = steps.reduce((a, b) => (b.gpuMost > a.gpuMost ? b : a));
  console.log(`the most, at "${worst.step}":`);
  for (const p of worst.parts.slice(0, 40)) console.log(`  ${mib(p.bytes)}  ${p.count}  ${p.name}`);
  const arrays = typedArrayParts({ coarse: built.world, graph: built.graph, global, index });
  for (const p of arrays.slice(0, 20)) console.log(`  ${mib(p.bytes)}  arrays ${p.name}`);
  const out = join(import.meta.dirname, 'out', 'wp2153');
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, `build-${env.TAG ?? 'node'}.json`),
    JSON.stringify({ steps, arrays }, null, 1),
  );
  synth.dispose();
  global.grid.dispose();
}, 7_200_000);
