/**
 * The generation's stage timings for a seed on this machine (WP-1.5): the coarse pass and the
 * global pass on Dawn, printed as the report the build screen shows behind `?dev`
 * (src/world/timingReport.ts) under a line naming the machine, and written to
 * tools/out/timings-<seed>-<gres>.md. With ALIGN=1 the whole opening of the world as the app runs
 * it (`openWorld`, WP-2.174a): its workers on threads of Node, a world cache in memory, and the
 * scenes of the view and the map, so the report is the app's own.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/timings.preview.ts --disable-console-intercept
 *
 * Env: SEED (1983), TECT (128, the coarse grid), GRES (512, the global grid: the app's
 * default), RUNS (1; with more, each stage's median). With ALIGN=1: KEPT=1 begins with the world
 * the tools keep (`previewWorld`), as a visit does that finds the physical world in the cache and
 * no roads, which spares a software GPU the erosion; RECORD=path (with KEPT=1) puts a record of SAVE
 * beside it, its roads and paths or all, as a world stored before has them (WP-2.191a); WORKERS (the app's number for this machine),
 * STOP=0.4 ends a first visit with that share of the roads and paths laid and times the next,
 * LATE=1 opens with the roads alone and measures the paths laid after it (`latePaths.ts`; EAGER=path a
 * record of SAVE to compare with, COSTS=path each path's time, as JSON),
 * AGAIN=1 the visit after the last, which finds all in the cache, SCENES=0 leaves the scenes out, SAVE=path (the record of the last run, v8, for the other tools).
 *
 * Differences from the app: without ALIGN=1 the coarse pass and the finish stage run on Node's
 * main thread; the GPU is Dawn's adapter, not the browser's; the world cache is in memory, so its
 * rows stand for no disk. Nothing else is cached: every run generates.
 */
import { IDBFactory } from 'fake-indexeddb';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { WorldMapScene } from '../src/render/map/mapScene';
import { showWorld } from '../src/render/showWorld';
import { WorldScene } from '../src/render/world/worldScene';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { finishWorld } from '../src/world/finishWorld';
import { finalReliefOf } from '../src/world/geography/finalRelief';
import { buildGlobalWorld } from '../src/world/globalPipeline';
import { buildCancelled, openWorld } from '../src/world/open/openWorld';
import type { OpenWorldOptions } from '../src/world/open/openWorld';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { StageTiming } from '../src/world/pipeline';
import {
  coarsePhase,
  COARSE_TOTAL_STAGE,
  formatTimingReport,
  globalPhase,
  timingReport,
} from '../src/world/timingReport';
import type { TimingPhase } from '../src/world/timingReport';
import { WeatherGrid } from '../src/world/weather/grid';
import { buildWorld, graphWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION, WorldStore, worldKey } from '../src/world/worldStore';
import type { StoredWorld } from '../src/world/worldStore';
import { WorldgenClient } from '../src/workers/worldgenClient';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { timeLatePaths } from './latePaths';
import { nodeWorkers } from './nodeWorkers';
import { previewWorld } from './previewWorld';

const env = process.env;
type Gpu = NonNullable<Awaited<ReturnType<typeof testGpu>>>;

/** One build's phases: the coarse and the global pass. */
async function timeBuild(
  gpu: Gpu,
  seed: string,
  tectonicN: number,
  globalN: number,
): Promise<TimingPhase[]> {
  const params = { ...DEFAULT_PLANET_PARAMS, seed };
  const t0 = performance.now();
  const built = buildWorld(params, { resolution: tectonicN });
  const coarse = [...built.timings, { stage: COARSE_TOTAL_STAGE, ms: performance.now() - t0 }];
  const global = await buildGlobalWorld(gpu, params, built.world, {
    n: globalN,
    finish: async (input) => finishWorld(input),
  });
  global.grid.dispose();
  return [coarsePhase(coarse), globalPhase(global.timings, global.finish.timings, global.n)];
}

/** The world the tools keep, in a cache as a visit leaves it that ended before the roads. */
async function keptWorld(
  gpu: Gpu,
  store: WorldStore,
  seed: string,
  tectonicN: number,
  globalN: number,
): Promise<void> {
  const params = { ...DEFAULT_PLANET_PARAMS, seed };
  const built = buildWorld(params, { resolution: tectonicN });
  const { world, global } = await previewWorld(gpu, params, tectonicN, globalN, built.graph);
  finalReliefOf(built.graph, global, params);
  await store.save({
    key: worldKey(params, tectonicN, globalN),
    version: GENERATOR_VERSION,
    savedAt: 0,
    tectonic: world,
    map: graphWorld(built),
    global: { n: global.n, height: global.height, uplift: global.uplift, finish: global.finish },
    ...(env.RECORD
      ? { alignments: deserialize(readFileSync(env.RECORD)) as StoredWorld['alignments'] }
      : {}),
  });
  global.grid.dispose();
}

/** What shows the world as `Engine.openWorld` does, but for the trails and what is the game's. */
async function scenes(
  gpu: Gpu,
  tectonicN: number,
): Promise<{ view: WorldScene; show: NonNullable<OpenWorldOptions['show']> }> {
  const { renderer } = await headlessRenderer(gpu.device, 640, 384);
  const { radius } = DEFAULT_PLANET_PARAMS;
  const grid = new CubeGrid(tectonicN);
  const view = new WorldScene(renderer, { radius, grid, input: false });
  const map = new WorldMapScene(renderer, { radius, grid, input: false, weather: view.clouds });
  const weather = new WeatherGrid();
  return {
    view,
    show: (world, part) => {
      view.climate.setWorld(world.tectonic);
      showWorld(view, map, world, weather, part);
    },
  };
}

/** The app's opening, as the app reports it. */
async function timeOpening(
  gpu: Gpu,
  seed: string,
  tectonicN: number,
  globalN: number,
): Promise<TimingPhase[]> {
  const store = new WorldStore(new IDBFactory());
  if (env.KEPT === '1') await keptWorld(gpu, store, seed, tectonicN, globalN);
  const worldgen = new WorldgenClient();
  let phases: readonly TimingPhase[] = [];
  let told = 0;
  let laid = 0;
  const drawn = env.SCENES === '0' ? null : await scenes(gpu, tectonicN);
  const options: OpenWorldOptions = {
    params: { ...DEFAULT_PLANET_PARAMS, seed },
    resolution: tectonicN,
    globalResolution: globalN,
    gpu,
    store,
    worldgen,
    switches: { alignWorkers: env.WORKERS ? Number(env.WORKERS) : null },
    show: drawn?.show,
    latePaths: env.LATE === '1',
    onProgress: (stage, share) => {
      if (stage.startsWith('aligning')) laid = share;
      if (performance.now() - told < 30_000) return;
      told = performance.now();
      console.log(stage);
    },
    onTimings: (t) => (phases = t.phases),
  };
  if (env.LATE === '1') {
    let first: TimingPhase[] | null = null;
    await timeLatePaths({
      open: async () => {
        const world = await openWorld(options);
        first ??= [...phases];
        return world;
      },
      view: drawn?.view ?? null,
      eager: env.EAGER,
      costs: env.COSTS,
      save: env.SAVE,
    });
    worldgen.dispose();
    return first!;
  }
  if (env.STOP) {
    const cancelled = () => laid >= Number(env.STOP);
    await openWorld({ ...options, cancelled }).catch((err: unknown) => {
      if (!buildCancelled(err)) throw err;
    });
    console.log(`stopped with ${(100 * laid).toFixed(0)}% laid`);
  }
  let world = await openWorld(options);
  if (env.AGAIN === '1') world = await openWorld(options);
  worldgen.dispose();
  if (env.SAVE) writeFileSync(env.SAVE, serialize(world!.alignments));
  return [...phases];
}

/** Each stage's median over the runs (stages matched by phase and name). */
function medianPhases(runs: TimingPhase[][]): TimingPhase[] {
  if (runs.length === 1) return runs[0]!;
  const median = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    return s[Math.floor((s.length - 1) / 2)]!;
  };
  return runs[0]!.map((p, i) => ({
    ...p,
    totalMs: p.totalMs === undefined ? undefined : median(runs.map((r) => r[i]!.totalMs ?? 0)),
    stages: p.stages.map((s): StageTiming => ({
      stage: s.stage,
      ms: median(runs.map((r) => r[i]!.stages.find((x) => x.stage === s.stage)?.ms ?? 0)),
    })),
  }));
}

it('times the generation of a world', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const seed = env.SEED ?? '1983';
  const tectonicN = Number(env.TECT ?? COARSE_RESOLUTION);
  const globalN = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const runs = Math.max(1, Number(env.RUNS ?? 1));
  const align = env.ALIGN === '1';
  const results: TimingPhase[][] = [];
  if (align) await nodeWorkers();
  for (let r = 0; r < runs; r++) {
    results.push(await (align ? timeOpening : timeBuild)(gpu, seed, tectonicN, globalN));
    console.log(`run ${r + 1} of ${runs} done`);
  }
  const info = (gpu.device as GPUDevice & { adapterInfo?: GPUAdapterInfo }).adapterInfo;
  const gpuName = info
    ? [info.vendor, info.architecture, info.description].filter(Boolean).join(' ') || 'unknown'
    : 'unknown';
  const cpu = cpus();
  const machine =
    `${cpu[0]?.model.trim() ?? 'unknown CPU'} (${cpu.length} threads), ` +
    `${(totalmem() / 2 ** 30).toFixed(0)} GiB, ${platform()} ${release()}, Node ${process.version}; ` +
    `GPU (Dawn): ${gpuName}`;
  const title =
    `Seed ${seed}, coarse ${tectonicN}², global ${globalN}²` +
    (runs > 1 ? `, median of ${runs} runs` : '');
  const text = formatTimingReport(timingReport(medianPhases(results)), 12);
  console.log(`\n${machine}\n${title}\n\n${text}\n`);
  const out = join(import.meta.dirname, 'out');
  mkdirSync(out, { recursive: true });
  const file = join(out, `timings-${seed}-${globalN}.md`);
  writeFileSync(
    file,
    `# Generation timings\n\n${machine}\n\n${title}\n\n\`\`\`\n${text}\n\`\`\`\n`,
  );
  console.log(`written to ${file}`);
}, 7_200_000);
