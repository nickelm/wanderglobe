/**
 * The generation's stage timings for a seed on this machine (WP-1.5): the coarse pass, the
 * global pass on Dawn and, with ALIGN=1, the alignment of roads, printed as the report the
 * build screen shows behind `?dev` (src/world/timingReport.ts) under a line naming the
 * machine, and written to tools/out/timings-<seed>-<gres>.md.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/timings.preview.ts
 *
 * Env: SEED (1983), TECT (128, the coarse grid), GRES (512, the global grid: the app's
 * default), ALIGN=1 (also align the roads: inline on one core, where the app runs a pool of
 * workers, so its time is an upper bound; then, as the app's last steps, the edits' assembly,
 * the portals' seams traced inline and the build's cheap checks, WP-2.99), RUNS (1; with more,
 * each stage's median), SAVE=path (the record of the last run, v8, for the other tools).
 *
 * Differences from the app: the coarse pass and the worker's finish stage run on Node's
 * main thread, not in a browser worker, and the GPU is Dawn's adapter, not the browser's.
 * Nothing is cached: every run generates.
 */
import { linkSides, softHeight } from '../src/world/networks/sides';
import { mkdirSync, writeFileSync } from 'node:fs';
import { serialize } from 'node:v8';
import { tileKeyString } from '../src/core/tiles';
import { terrainEditsFor } from '../src/world/edits';
import { globalMapSampler } from '../src/world/edits/samplers';
import { encodeSeams } from '../src/world/edits/seams';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import { bakeSeams, traceSeamTask } from '../src/world/networks/seamBake';
import { boreHolds, tunnelInteriors, tunnelRecords } from '../src/world/networks/tunnels';
import { checkLines, editsChecks, recordChecks } from '../src/world/networks/worldChecks';
import { cpus, platform, release, totalmem } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';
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
  ROUTER_GROUND,
} from '../src/world/networks/fineGround';
import { TaskRiverLookup } from '../src/world/networks/riverCrossings';
import { linkTasks } from '../src/world/networks/tasks';
import { groundCover, tileHeightSampler } from '../src/world/networks/tileHeights';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { StageTiming } from '../src/world/pipeline';
import { RiverIndex } from '../src/world/riverIndex';
import {
  coarsePhase,
  COARSE_TOTAL_STAGE,
  formatTimingReport,
  globalPhase,
  timingReport,
} from '../src/world/timingReport';
import type { TimingPhase } from '../src/world/timingReport';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { DEFAULT_GLOBAL_RESOLUTION } from '../src/world/params';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { riverTerrain } from '../src/world/water/worldRivers';

const env = process.env;

/** One build's phases. */
async function timeBuild(
  gpu: NonNullable<Awaited<ReturnType<typeof testGpu>>>,
  seed: string,
  tectonicN: number,
  globalN: number,
  align: boolean,
): Promise<TimingPhase[]> {
  const params = { ...DEFAULT_PLANET_PARAMS, seed };
  let t0 = performance.now();
  const built = buildWorld(params, { resolution: tectonicN });
  const coarse = [...built.timings, { stage: COARSE_TOTAL_STAGE, ms: performance.now() - t0 }];
  const global = await buildGlobalWorld(gpu, params, built.world, {
    n: globalN,
    finish: async (input) => finishWorld(input),
  });
  const phases = [
    coarsePhase(coarse),
    globalPhase(global.timings, global.finish.timings, global.n),
  ];
  if (align) {
    const R = params.radius;
    const make = (index: RiverIndex, water: 'planned' | undefined) =>
      new TileSynthesizer(global.grid, {
        water,
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: R,
        biome: global.finish.biome,
        lakeDepth: global.finish.drainage.lakeDepth,
        height: global.height,
        forest: global.finish.forest,
        treeline: global.finish.treeline,
        // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
        windEast: built.world.maps.windEast,
        windNorth: built.world.maps.windNorth,
        lithology: global.finish.lithology,
        geology: global.geology,
        province: global.finish.province,
        basinCell: global.finish.drainage.basinCell,
        basinLevel: global.finish.drainage.basinLevel,
        index,
        settlements,
      });
    // The rivers the app aligns its roads over; WATER=0 those of before the water plan.
    const settlements = tileSettlements(built.graph.settlements);
    t0 = performance.now();
    const { index, synth } = await riverTerrain(global, params, make, {
      planned: process.env.WATER !== '0',
      settlements,
    });
    const lookup = new TaskRiverLookup(index, R);
    const waterMs = performance.now() - t0;
    const field = groundField(params.seed, R);
    let synthMs = 0;
    let groundSynthMs = 0;
    const detail = renderDetailNoise(params.seed);
    t0 = performance.now();
    const al = await buildAlignments({
      tasks: linkTasks(built.graph, R),
      radius: R,
      workers: 1,
      synthesize: async (keys) => {
        const s0 = performance.now();
        const out = (await synth.generate(keys)).map((t) => ({
          height: t.height,
          cover: groundCover(t.material),
        }));
        synthMs += performance.now() - s0;
        return out;
      },
      rivers: (keys) => lookup.of(keys),
      plan: (task, tiles, rivers) => {
        // A road routes over the drawn ground of its bands' data tiles (WP-2.112).
        const ground =
          ROUTER_GROUND.drawn && task.network === NETWORK.Road
            ? drawnRouterGround(new Map(tiles), R, detail)
            : tileHeightSampler(new Map(tiles));
        return Promise.resolve(
          planLink(
            task,
            {
              height: ground.height,
              cover: ground.cover,
              rivers: rivers ?? undefined,
              field,
              seed: params.seed,
            },
            R,
          ),
        );
      },
      // The roads' ground: the data tiles under the bands (WP-2.112) and the plan's points (WP-2.93a).
      synthesizeGround: async (keys) => {
        const s0 = performance.now();
        const out = (await synth.generate(keys)).map(drawnTileOf);
        groundSynthMs += performance.now() - s0;
        return out;
      },
      profile: (plan, tiles) => {
        const ground = drawnGroundSampler(new Map(tiles.map(([k, t]) => [k, t.height])), R, detail);
        const lake = drawnLakeSampler(new Map(tiles));
        const link = profileLink(regroundPlan(plan, ground.height, lake), R);
        // The ground beside the road (WP-2.103), as the workers read it.
        const beside = drawnGroundSampler(new Map(tiles.map(([k, t]) => [k, t.height])), R, detail);
        return Promise.resolve({ ...link, sides: linkSides(link, softHeight(beside), R) });
      },
    });
    const total = performance.now() - t0;
    phases.push({
      phase: 'Roads',
      stages: [
        { stage: 'water plan and its drawn ground', ms: waterMs },
        { stage: 'level-5 tiles', ms: synthMs },
        { stage: 'data tiles: routing and profile', ms: groundSynthMs },
        { stage: 'routing (one core)', ms: total - synthMs - groundSynthMs },
      ],
      totalMs: total + waterMs,
      note: 'inline on one core; the app runs a pool of workers',
    });
    if (env.SAVE) writeFileSync(env.SAVE, serialize(al));
    // The app's steps after the roads (src/app/main.ts): the edits, the seams, the checks.
    const lap = () => {
      const t = performance.now() - t0;
      t0 = performance.now();
      return t;
    };
    t0 = performance.now();
    const records = tunnelRecords(al);
    const corridors = alignmentCorridors(al, params.seed, global.geology ?? null);
    const edits = terrainEditsFor({
      radius: R,
      channels: index,
      corridors,
      mouths: mouthTerraform(al),
      bores: boreHolds(records),
      interiors: tunnelInteriors(records, R),
    });
    const editsMs = lap();
    let seamSynthMs = 0;
    const { seams } = await bakeSeams({
      records,
      radius: R,
      seed: params.seed,
      edits,
      mouths: mouthTerraform(al),
      bores: boreHolds(records),
      channels: index,
      synthesize: async (keys) => {
        const s0 = performance.now();
        const byKey = new Map(
          (await synth.generate(keys)).map((t) => [tileKeyString(t.key), t.height]),
        );
        seamSynthMs += performance.now() - s0;
        return keys.map((k) => byKey.get(tileKeyString(k))!);
      },
      trace: (task) => Promise.resolve(traceSeamTask(task)),
      workers: 1,
    });
    const seamsMs = lap();
    const recordRows = recordChecks({ alignments: al, seams: encodeSeams(seams) });
    const recordMs = lap();
    const editRows = editsChecks({
      alignments: al,
      edits,
      channels: index.segments,
      base: globalMapSampler(global.height, global.n),
      deform: edits.deform,
    });
    const editChecksMs = lap();
    console.log(checkLines([...recordRows, ...editRows]).join('\n'));
    phases.push(
      {
        phase: 'Edits',
        stages: [
          { stage: "corridors, mouths, holds, channels: the stack's assembly", ms: editsMs },
        ],
      },
      {
        phase: 'Tunnel seams',
        stages: [
          { stage: 'data tiles round the portals (GPU)', ms: seamSynthMs },
          { stage: 'tracing (one core)', ms: seamsMs - seamSynthMs },
        ],
        note: 'inline on one core; the app runs a pool of workers',
      },
      {
        phase: 'Checks',
        stages: [
          { stage: "the record's: grades, seams (a worker in the app)", ms: recordMs },
          { stage: "the edits': channels, cover, layer 0 (main thread)", ms: editChecksMs },
        ],
      },
    );
    synth.dispose();
  }
  global.grid.dispose();
  return phases;
}

/** Each stage's median over the runs (stages matched by phase and name). */
function medianPhases(runs: TimingPhase[][]): TimingPhase[] {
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
  for (let r = 0; r < runs; r++) {
    results.push(await timeBuild(gpu, seed, tectonicN, globalN, align));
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
}, 3_600_000);
