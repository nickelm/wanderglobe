/**
 * The terrain benchmark's headless runner (P-017, WP-1.11a): flies each camera path of
 * tools/bench/paths/ through the world view as the app draws it (tools/benchScene.ts) and
 * records, per frame, the CPU time of the scene's sections, the GPU wait, the draw calls and
 * triangles, the terrain's tile streaming and the memory. Writes the frames and a summary to
 * tools/out/bench-<path>-<date>.json and prints a table.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts
 *
 * Env: PATHS (walk,summit,gorge,glide; tunnel, through seed 1983's longest tunnel, needs
 * ALIGNMENTS), ALIGNMENTS (a record of tools/alignment.preview.ts, SAVE: the roads' corridors,
 * bridges and tunnels, as the app has them once aligned), STEP (the simulated frame, s; 1/30), W and H
 * (1280×704; W a multiple of 64), WEATHER (fair), HOUR (local hour at the path's start: the path's own `hour`, else 11),
 * FROM and TO (s: a stretch of the path alone, settled at its first pose),
 * SPLIT (n: three's path for each drawn object is timed by part in one frame of n, `watchDraws`;
 * 7 by default, 0 for none; the timed frames are slower by their timers, and the summary's
 * `untimed` has the times over the others, to set beside a run from before the watch),
 * WARMUP (most frames to settle before the path, 900), SITE_MS (ms a frame for laying the host's
 * sites while it settles, until none waits), OUT (tools/out), TAG (added to the
 * file names), SHOTS (n: also saves n frames spread over each path, the first and the last
 * among them, as bench-<path>-<date>-<t>s.png, read back after the frame's measurement),
 * CHECKS (1: the image checks of tools/bench/imageChecks.ts, coplanarity, cracks and pops, on
 * every CHECK_EVERY-th frame (1), outside the measured time; each check's worst frame is saved
 * as bench-<path>-<date>-<check>.png; CHECK_SCALE=k draws them k times the frame's size, CHECK_FROM
 * and CHECK_TO (s) bound the path's time they run in), CHECK_CONTROL (1: on the first checked frame, controls
 * each check must fail: the tiles against themselves, and the nearest tile hidden), CANOPY_RANGE
 * and CANOPY_FADE (m: the canopy shell's range and fade, 12,000 and 3,000 in the app; a short
 * range brings the shell's fade band into view for the coplanarity check), OFF (layers switched
 * off, e.g. cover,trees: BENCH_LAYERS in src/app/bench/benchStats.ts), TRY (trials switched
 * on, e.g. prepass or micro: BENCH_TRIALS there), CDLOD (0: a mesh per tile, with skirts, as
 * before WP-2.13c), DETAIL (0: the finest levels and the tiles with edits built on the CPU, as
 * before WP-2.14b), DETAIL_LEVEL (12: the render detail's octaves down to the finest level's,
 * D-175), MAX_LEVEL (the selection's deepest level, 12), NODE_ERROR (the share of a node's error from its data the selection counts,
 * D-144), MICRO (the micro-facets' strength, 0 by
 * default; TRY=micro is 1), GROUND (0: no ground metrics), GROUND_EVERY (the flat pane on
 * every n-th frame, 10), INTEREST (0: no interest metric), APPEAR_EVERY (the drawn levels ahead on
 * every n-th frame near the ground, 10; 0: none), SITES (a module of a host's sites, `hostSites.ts`).
 *
 * The interest metric (P-039, WP-2.61, src/app/bench/interestBench.ts): after a path's last
 * frame, outside the measured time, its beats, gaps, quiet share and coverage along the path's
 * route on the ground the run left resident; in the result's `interest` and a table. The CDLOD
 * appearance factor (src/app/bench/appearance.ts): from the drawn levels ahead of the eye, the
 * distance at which the selection draws a form of each wavelength, in the result's
 * `summary.appearance`.
 *
 * The adapter (D-120): every result names the GPU it ran on (`machine.adapter`, and
 * `machine.adapterFacts` with its class and every field Dawn gives) and what Dawn offers for each
 * power preference (`machine.adapters`). On a machine with two GPUs, GPU_POWER=low-power runs
 * on the low-power one and GPU_ADAPTER=<part of a name> on the one so named (tests/gpu/device.ts).
 *
 * The ground metrics (P-022, src/app/bench/groundMetrics.ts), on frames whose eye is under
 * 10 m above the ground and outside the measured time: the largest flat pane within 20 m of the
 * walker's feet and the passing rate of objects within 5 m, split by the ground under the feet
 * (open, forest, road, field; roads and fields are exempt from the pane, D-135). The `ground`
 * path is the walk's route at the 1.7 m eye. `OFF=profile` draws roads without WP-2.30's road
 * profile, to time it.
 *
 * The clock is simulated: each frame advances the camera by STEP whatever the frame took, so
 * a run flies the same poses on every machine. Tile synthesis runs at the machine's own pace,
 * between frames, so how far detail lags the camera (`waiting`, `pending`) depends on the
 * machine as in the app. Before the path starts, the view settles at the first pose until no
 * tile, tree chunk or settlement plan is pending: the shaders compile and the cache fills
 * there, outside the measured frames. On a software driver (lavapipe) the counts mean what
 * they mean on a GPU; the times do not.
 */
import { execSync } from 'node:child_process';
import { deserialize } from 'node:v8';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { testGpu, testGpuAdapters } from '../tests/gpu/device';
import { adapterFacts, adapterLine } from '../src/dev/bench/adapter';
import { appearance, APPEAR_DISTANCES } from '../src/dev/bench/appearance';
import { benchInterest, INTEREST_TABLE_HEAD, interestRow } from '../src/dev/bench/interestBench';
import { offsetPoint } from '../src/world/edits/frame';
import { globalMapSampler } from '../src/world/edits/samplers';
import {
  drawnLevelAt,
  drawnLevelsAt,
  groundClass,
  largestFlatPane,
  latticePatch,
  PassingCounter,
  passingObjectsNear,
} from '../src/dev/bench/groundMetrics';
import { FIELD_CELL_FIELD } from '../src/render/world/ground/groundCoverLayer';
import { MAX_TILE_LEVEL } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import type { TerrainCounters } from '../src/dev/bench/benchStats';
import {
  mean,
  quantile,
  round,
  addWriteSizes,
  cameraLook,
  countQueueWrites,
  DrawRun,
  PARTS,
  sceneBusy,
  sceneCounters,
  sceneIdle,
  SECTIONS,
  SPLIT_EVERY,
  stat,
  summarizeTerrain,
  switchOff,
  prepareTrials,
  switchOn,
  summarizeLayerDraws,
  summarizeUntimed,
  timeParts,
  timeSections,
  watchDraws,
  writeSizes,
} from '../src/dev/bench/benchStats';
import { previewGiven } from './previewWorld';
import type { BenchPath } from '../src/dev/bench/path';
import { DEVICE_PROFILE } from '../src/profiles';
import type { Alignments } from '../src/world/networks/alignments';
import { pathDuration, poseAt } from '../src/dev/bench/path';
import { benchScene, benchTime } from './benchScene';
import type { CheckFrame } from './bench/imageChecks';
import { ImageChecks } from './bench/imageChecks';
import { encodePng } from './png';

const env = process.env;

/** One measured frame. Times are milliseconds of wall clock. */
interface BenchFrame {
  t: number;
  /** `scene.render`, all of it (CPU: the work is recorded and submitted, not waited for). */
  cpu: number;
  /** Waiting for the GPU to finish the frame after submitting it. */
  gpuWait: number;
  sections: Record<string, number>;
  /** The scene's other calls and the sections' parts (`PARTS`), never summed with the sections. */
  parts?: Record<string, number>;
  /** Writes to the GPU's queue in the frame: buffer writes, their bytes, texture writes. */
  writes?: { buffers: number; bufferBytes: number; textures: number };
  calls: number;
  /** The frame's draw calls by pass and material: a number for each of the result's `drawKeys`. */
  draws?: number[];
  /** True in a frame whose draws went through the timers of three's path (SPLIT). */
  timed?: boolean;
  triangles: number;
  terrain: TerrainCounters;
  trees: number;
  /** The trees' triangles (WP-2.46; absent from earlier runs). */
  treeTriangles?: number;
  coverPending: number;
  cityPending: number;
  /** GPU memory three.js accounts for (bytes). */
  gpuBytes: number;
  /** Node's heap (bytes). */
  heapBytes: number;
  /** The image checks, on the frames they ran on. */
  checks?: CheckFrame;
  /** The ground metrics, on frames near the ground (P-022). */
  ground?: GroundFrame;
  /**
   * The finest drawn level at `APPEAR_DISTANCES` ahead along the heading, on every
   * APPEAR_EVERY-th frame near the ground (the CDLOD appearance factor, WP-2.61).
   */
  appear?: (number | null)[];
}

/** The ground under the walker in a frame (P-022, WP-2.29). */
interface GroundFrame {
  /** What the feet stand on: open, forest, road, water. */
  class: string;
  /** The finest drawn terrain level under the feet. */
  level: number;
  /**
   * On every GROUND_EVERY-th frame: the largest flat pane within 20 m (m²), its triangles, the
   * triangles reaching into the disk and their mean area in it (m²).
   */
  pane?: number;
  paneFaces?: number;
  faces?: number;
  meanFace?: number;
}

/** The ground metrics over a run's frames. */
function summarizeGround(frames: BenchFrame[], passing: PassingCounter | null) {
  const g = frames.flatMap((f) => (f.ground ? [f.ground] : []));
  if (!g.length) return null;
  const panes = g.filter((x) => x.pane !== undefined);
  const byClass: Record<string, ReturnType<typeof stat> & { samples: number }> = {};
  for (const c of new Set(panes.map((x) => x.class))) {
    const v = panes.filter((x) => x.class === c).map((x) => x.pane!);
    byClass[c] = { samples: v.length, ...stat(v) };
  }
  const levels: Record<string, number> = {};
  for (const x of g) levels[x.level] = (levels[x.level] ?? 0) + 1;
  return {
    frames: g.length,
    levels,
    pane: { samples: panes.length, ...stat(panes.map((x) => x.pane!)), byClass },
    meanFace: round(mean(panes.map((x) => x.meanFace!))),
    passing: passing?.summary() ?? null,
  };
}

function summarize(frames: BenchFrame[]) {
  const total = frames.map((f) => f.cpu + f.gpuWait);
  const sections: Record<string, ReturnType<typeof stat>> = {};
  for (const [label] of SECTIONS) sections[label] = stat(frames.map((f) => f.sections[label] ?? 0));
  const parts: Record<string, ReturnType<typeof stat>> = {};
  for (const [label] of PARTS)
    if (frames.some((f) => f.parts && label in f.parts))
      parts[label] = stat(frames.map((f) => f.parts?.[label] ?? 0));
  return {
    frames: frames.length,
    cpu: stat(frames.map((f) => f.cpu)),
    gpuWait: stat(frames.map((f) => f.gpuWait)),
    frame: stat(total),
    over33: total.filter((x) => x > 1000 / 30).length,
    over50: total.filter((x) => x > 50).length,
    sections,
    parts,
    writes: frames.some((f) => f.writes)
      ? {
          buffers: stat(frames.map((f) => f.writes?.buffers ?? 0)),
          bufferBytes: stat(frames.map((f) => f.writes?.bufferBytes ?? 0)),
          textures: stat(frames.map((f) => f.writes?.textures ?? 0)),
        }
      : null,
    // The times over the frames in which three's path was not timed by part: the ones to set
    // beside a run from before the watch (null where no frame was timed or every frame was).
    untimed: summarizeUntimed(frames),
    calls: stat(frames.map((f) => f.calls)),
    // The draws outside the objects' shadow pass, and the layers' own counts.
    layerDraws: summarizeLayerDraws(frames),
    triangles: stat(frames.map((f) => f.triangles)),
    terrain: summarizeTerrain(frames),
    treesMax: Math.max(0, ...frames.map((f) => f.trees)),
    treeTriangles: stat(frames.map((f) => f.treeTriangles ?? 0)),
    gpuBytesMax: Math.max(0, ...frames.map((f) => f.gpuBytes)),
    heapBytesMax: Math.max(0, ...frames.map((f) => f.heapBytes)),
    checks: summarizeChecks(frames.flatMap((f) => (f.checks ? [f.checks] : []))),
  };
}

function summarizeChecks(c: CheckFrame[]) {
  if (!c.length) return null;
  const max = (k: keyof CheckFrame) => Math.max(0, ...c.map((f) => f[k]));
  const count = (k: keyof CheckFrame) => c.filter((f) => f[k] > 0).length;
  return {
    frames: c.length,
    coplanar: {
      framesFailing: count('coplanar'),
      max: max('coplanar'),
      mean: round(mean(c.map((f) => f.coplanar))),
      overlapMax: max('overlap'),
    },
    cracks: {
      framesFailing: count('cracks'),
      max: max('cracks'),
      mean: round(mean(c.map((f) => f.cracks))),
      mustHitMax: max('mustHit'),
    },
    pops: {
      framesFailing: count('popped'),
      max: max('popped'),
      p95: round(
        quantile(
          c.map((f) => f.popped),
          0.95,
        ),
      ),
      mean: round(mean(c.map((f) => f.popped))),
      largestChange: max('popMax'),
    },
    // The CDLOD terrain's (WP-2.13d): -1 on frames drawn with meshes.
    junctions: {
      framesFailing: count('junctions'),
      max: max('junctions'),
      measured: c.filter((f) => f.junctions >= 0).length,
    },
    selectionPops: {
      framesFailing: count('selectionPopped'),
      max: max('selectionPopped'),
      p95: round(
        quantile(
          c.map((f) => Math.max(0, f.selectionPopped)),
          0.95,
        ),
      ),
      largestChange: max('selectionPopMax'),
      measured: c.filter((f) => f.selectionPopped >= 0).length,
    },
  };
}

const shell = (cmd: string) => {
  try {
    return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return 'unknown';
  }
};

it(
  'flies the benchmark paths',
  async () => {
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
    const names = (env.PATHS ?? 'walk,summit,gorge,glide').split(',').filter(Boolean);
    const step = Number(env.STEP ?? 1 / 30);
    const width = Number(env.W ?? 1280);
    const height = Number(env.H ?? 704);
    const warmup = Number(env.WARMUP ?? 900);
    const out = env.OUT ?? join(import.meta.dirname, 'out');
    mkdirSync(out, { recursive: true });
    const info = (gpu.device as GPUDevice & { adapterInfo?: GPUAdapterInfo }).adapterInfo;
    const adapter = [info?.vendor, info?.architecture, info?.device, info?.description]
      .filter(Boolean)
      .join(' ');
    // The adapter check (D-120): the GPU of this run, and what each power preference offers.
    const facts = adapterFacts(info);
    const offered = (await testGpuAdapters()).map((a) => ({
      preference: a.preference,
      ...adapterFacts(a.info),
    }));
    const machine = {
      adapter: adapter || 'unknown',
      adapterFacts: facts,
      adapters: offered,
      power: env.GPU_POWER ?? 'high-performance',
      adapterFilter: env.GPU_ADAPTER ?? null,
      software: facts.class === 'software',
      node: process.version,
      platform: `${process.platform} ${process.arch}`,
      commit: shell('git rev-parse --short HEAD'),
      dirty: shell('git status --porcelain') !== '',
    };
    console.log(`adapter: ${adapterLine(facts)} (asked for ${machine.power})`);
    for (const a of offered) console.log(`  ${a.preference} offers: ${adapterLine(a)}`);
    const date = new Date().toISOString().slice(0, 10);
    const rows: string[] = [];
    const groundRows: string[] = [];
    const interestRows: string[] = [];

    // ALIGNMENTS=path: the roads' alignments (tools/alignment.preview.ts, SAVE), with their
    // corridors, bridges and tunnels; the tunnel path needs them.
    const alignments = env.ALIGNMENTS
      ? (deserialize(readFileSync(env.ALIGNMENTS)) as Alignments)
      : null;
    for (const name of names) {
      const path = JSON.parse(
        readFileSync(join(import.meta.dirname, 'bench', 'paths', `${name}.json`), 'utf8'),
      ) as BenchPath;
      if (!alignments && path.keys.some((k) => k.floor !== undefined))
        throw new Error(`${name} runs through a tunnel: it needs ALIGNMENTS=<record>`);
      if (!!path.given !== !!previewGiven)
        console.warn(
          `${name}: laid out on a world ${path.given ? 'its history settled; GIVEN names none' : 'with its own towns; GIVEN names a history'}: ` +
            'the path may run elsewhere than its description says',
        );
      if (path.generatorVersion !== GENERATOR_VERSION)
        console.warn(
          `${name}: laid out on generator ${path.generatorVersion}, the world is ${GENERATOR_VERSION}; ` +
            'run tools/bench.paths.preview.ts again so the path still meets what it was aimed at',
        );
      // The painterly study's trials build their shaders with the scene (WP-2.49).
      prepareTrials(env.TRY);
      const b = await benchScene(gpu, {
        seed: path.seed,
        width,
        height,
        globalResolution: path.globalResolution,
        weather: (env.WEATHER as never) ?? 'fair',
        alignments,
        // PROFILE=device: under the device profile's pools (WP-2.153).
        profile: env.PROFILE === 'device' ? DEVICE_PROFILE : undefined,
      });
      const s = b.scene;
      s.cameraMode = 'observer';
      // BUILD_MS: the frame's build budget (ms), so a software driver loads as a GPU does.
      if (env.BUILD_MS) s.builds.budgetMs = Number(env.BUILD_MS);
      // The canopy shell's range and fade (m): to bring its fade band, where it flattens onto
      // the ground (P-017), into the coplanarity check's view.
      if (env.CANOPY_RANGE) s.terrain.canopy.range.value = Number(env.CANOPY_RANGE);
      if (env.CANOPY_FADE) s.terrain.canopy.fade.value = Number(env.CANOPY_FADE);
      // NODE_ERROR=k: the share of a node's error from its data the selection counts (D-144).
      if (env.NODE_ERROR) s.terrain.lod.dataErrorScale = Number(env.NODE_ERROR);
      const off = switchOff(s, env.OFF);
      const trials = switchOn(s, env.TRY);
      // MICRO=x: the micro-facets' strength (0, off, by default; TRY=micro is 1).
      if (env.MICRO) s.terrain.micro.strength.value = Number(env.MICRO);
      const micro = s.terrain.micro.strength.value;
      // The ground metrics (P-022): near the ground only, outside the measured time.
      const R = b.params.radius;
      const groundOn = env.GROUND !== '0';
      const groundEvery = Math.max(1, Number(env.GROUND_EVERY ?? 10));
      // Exempt (D-135): roads, the paved clearings (a planned town's extent clears no ground
      // here), and fields, the cover layer's field cells inside a field (none where its chunks
      // are not placed, or with the cover off).
      const isRoad = (d: Readonly<Vec3d>) => b.infra.isClear(d, true);
      const isField = (d: Readonly<Vec3d>) => s.groundCover.fieldAt(d) === FIELD_CELL_FIELD;
      const exempt = (d: Readonly<Vec3d>) => isRoad(d) || isField(d);
      let passing: PassingCounter | null = null;
      const lastSpot = new Vec3d();
      let groundFrames = 0;
      const appearEvery = Number(env.APPEAR_EVERY ?? 10);
      let appearFrames = 0;
      const measureGround = (): GroundFrame | undefined => {
        const ob = s.observer;
        if (!groundOn || ob.height > 10) return undefined;
        const spot = ob.spot.clone().normalize();
        const walked = passing ? Math.acos(Math.min(1, spot.dot(lastSpot))) * R : 0;
        passing ??= new PassingCounter(R);
        lastSpot.copy(spot);
        const cls = groundClass(s, spot, isRoad, undefined, isField);
        passing.sample(spot, walked, cls, passingObjectsNear(s, spot, 8, R));
        const level = drawnLevelAt(s, spot) ?? MAX_TILE_LEVEL;
        const out: GroundFrame = { class: cls, level };
        if (groundFrames++ % groundEvery === 0) {
          const patch = latticePatch(spot, {
            radius: R,
            level,
            height: (d) => s.terrain.displaySurfaceAt(d, false),
            exempt,
          });
          if (patch) {
            const p = largestFlatPane(patch);
            out.pane = round(p.area, 1);
            out.paneFaces = p.faces;
            out.faces = p.facesInDisk;
            out.meanFace = round(p.meanFace, 1);
          }
        }
        return out;
      };
      s.volumetrics.skipWarmUp();
      b.head.renderer.info.autoReset = false;
      const acc: Record<string, number> = {};
      timeSections(s, acc);
      const partsAcc: Record<string, number> = {};
      timeParts(s, partsAcc);
      // The draws by pass and material, and three's path for each drawn object by part in one
      // measured frame of SPLIT (0: in none); before the queue's count, which is not in their time.
      const splitEvery = Math.max(0, Math.round(Number(env.SPLIT ?? SPLIT_EVERY)) || 0);
      const draws = watchDraws(b.head.renderer, splitEvery > 0);
      if (draws) draws.timing = false;
      const drawRun = new DrawRun();
      let measured = 0;
      const writes = countQueueWrites(b.head.renderer);
      // HOUR overrides the path's own hour (the saga's evening, WP-2.49); else 11.
      const hour = Number(env.HOUR ?? path.hour ?? 11);
      const t0 = benchTime(b, path.keys[0]!.lon, hour);
      const place = (t: number) => {
        const p = poseAt(path, t);
        // A key's floor (a tunnel's bore, WP-2.36b): the height counts from it, not the ground.
        const floor = p.floor;
        s.observerGround = floor === null ? null : () => floor;
        s.observer.place(p.dir, p.heading, p.pitch, p.height);
        b.setTime(t0 + t);
      };
      const yieldToTasks = () => new Promise<void>((r) => setImmediate(r));
      // CHECK_SCALE=k draws the checks k times the frame's size (the frame and its selection
      // stay at W × H); CHECK_FROM=s checks only from s seconds into the path (WP-2.42).
      const checkScale = Math.max(1, Number(env.CHECK_SCALE ?? 1));
      const checkFrom = Number(env.CHECK_FROM ?? 0);
      const checkTo = Number(env.CHECK_TO ?? Infinity);
      const checks =
        env.CHECKS === '1'
          ? new ImageChecks(b.head.renderer, width * checkScale, height * checkScale)
          : null;
      const checkEvery = Math.max(1, Number(env.CHECK_EVERY ?? 1));
      let controlled = false;
      const frame = async (t: number, check = false, measuring = false) => {
        if (check && checks) {
          // The previous frame's tiles for this frame's camera (the pop check's first picture).
          place(t);
          await checks.before(s, s.observer.eye);
          await gpu.finish();
        }
        for (const k of Object.keys(acc)) acc[k] = 0;
        for (const k of Object.keys(partsAcc)) partsAcc[k] = 0;
        writes?.reset();
        draws?.reset();
        if (draws) draws.timing = measuring && draws.split && measured++ % splitEvery === 0;
        b.head.renderer.info.reset();
        const generated = s.terrain.stats.generated;
        place(t);
        const c0 = performance.now();
        s.render(step);
        const c1 = performance.now();
        await gpu.finish();
        const c2 = performance.now();
        const r = b.head.renderer.info.render;
        const wrote = writes
          ? { buffers: writes.buffers, bufferBytes: writes.bufferBytes, textures: writes.textures }
          : undefined;
        const calls = r.drawCalls;
        const triangles = r.triangles;
        // The frame's own draws: the checks below draw more.
        const drew = measuring ? drawRun.add(draws) : undefined;
        const timed = draws?.timing === true;
        if (draws) draws.timing = false;
        const checked =
          check && checks ? await checks.after(s, s.observer.eye, b.params.radius) : undefined;
        if (checked && checks && env.CHECK_CONTROL === '1' && !controlled) {
          controlled = true;
          const c = await checks.controls(s, s.observer.eye, b.params.radius);
          console.log(
            `${name}: controls: tiles against themselves ${c.selfCoplanar} of ${c.drawn} pixels coplanar; ` +
              `${c.hiddenCracks} crack pixels with the nearest tile hidden`,
          );
        }
        const ground = measuring ? measureGround() : undefined;
        let appear: (number | null)[] | undefined;
        if (
          measuring &&
          appearEvery > 0 &&
          s.observer.height <= 10 &&
          appearFrames++ % appearEvery === 0
        ) {
          const pose = poseAt(path, t);
          appear = drawnLevelsAt(
            s,
            APPEAR_DISTANCES.map((d) => offsetPoint(pose.dir, pose.heading, d, 0, R)),
          );
        }
        // Tile and plan results resolve in tasks of their own: let them land between frames.
        await yieldToTasks();
        return {
          t: round(t, 3),
          cpu: round(c1 - c0, 3),
          gpuWait: round(c2 - c1, 3),
          sections: Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, round(v, 3)])),
          parts: Object.fromEntries(Object.entries(partsAcc).map(([k, v]) => [k, round(v, 3)])),
          writes: wrote,
          calls,
          draws: drew,
          ...(timed ? { timed } : {}),
          triangles,
          ...sceneCounters(s, generated),
          ...cameraLook(s),
          gpuBytes: b.head.renderer.info.memory.total ?? 0,
          heapBytes: process.memoryUsage().heapUsed,
          checks: checked,
          ground,
          appear,
        } satisfies BenchFrame;
      };

      // FROM and TO (s): a stretch of the path alone, to measure one place of it.
      const duration = pathDuration(path);
      const from = Math.max(0, Number(env.FROM ?? 0));
      const to = Math.min(duration, Number(env.TO ?? duration));
      // Settle at the first pose: shaders compile, the cache fills.
      const w0 = performance.now();
      let settled = 0;
      let warm = 0;
      const siteMs = s.sites.budgetMs;
      if (process.env.SITE_MS) s.sites.budgetMs = Number(process.env.SITE_MS);
      for (; warm < warmup && settled < 3; warm++) {
        await frame(from);
        const laid = !process.env.SITE_MS || s.sites.stats.pending === 0;
        settled = laid && sceneIdle(s) ? settled + 1 : 0;
      }
      s.sites.budgetMs = siteMs;
      const warmSeconds = (performance.now() - w0) / 1000;
      console.log(
        `${name}: settled in ${warm} frames, ${warmSeconds.toFixed(1)} s${settled < 3 ? ` (not idle: WARMUP reached; still busy: ${sceneBusy(s).join(', ') || 'nothing now'})` : ''}`,
      );

      const frames: BenchFrame[] = [];
      const runSizes = new Map<number, number>();
      const r0 = performance.now();
      const count = Math.floor((to - from) / step + 1e-9) + 1;
      const shots = Math.min(count, Number(env.SHOTS ?? 0));
      const shotAt = new Set(
        Array.from({ length: shots }, (_, k) =>
          shots > 1 ? Math.round((k * (count - 1)) / (shots - 1)) : 0,
        ),
      );
      const worst = { coplanar: 0, cracks: 0, popped: 0 };
      const tagged = `${date}${off.length ? `-off-${off.join('-')}` : ''}${trials.length ? `-try-${trials.join('-')}` : ''}${env.MICRO ? `-micro${env.MICRO}` : ''}${env.TAG ? `-${env.TAG}` : ''}`;
      for (let i = 0; i < count; i++) {
        const f = await frame(
          from + i * step,
          i % checkEvery === 0 &&
            from + i * step >= checkFrom - 1e-9 &&
            from + i * step <= checkTo + 1e-9,
          true,
        );
        frames.push(f);
        addWriteSizes(runSizes, writes);
        if (f.checks && checks) {
          for (const k of ['coplanar', 'cracks', 'popped'] as const) {
            if (f.checks[k] <= worst[k]) continue;
            worst[k] = f.checks[k];
            const img = checks.failureImage();
            if (img)
              writeFileSync(
                join(out, `bench-${name}-${tagged}-${k}.png`),
                encodePng(width * checkScale, height * checkScale, img),
              );
          }
        }
        if (shotAt.has(i)) {
          const png = encodePng(width, height, await b.head.readRgb());
          const at = (from + i * step).toFixed(1).padStart(5, '0');
          writeFileSync(join(out, `bench-${name}-${tagged}-${at}s.png`), png);
        }
        if (i % 300 === 299)
          console.log(
            `${name}: ${(from + i * step).toFixed(1)} / ${duration} s, ${((performance.now() - r0) / 1000).toFixed(0)} s`,
          );
      }
      const appeared = frames.flatMap((f) => (f.appear ? [f.appear] : []));
      const summary = {
        ...summarize(frames),
        // The buffer writes by size, per frame: a table of uniforms shows as its own size.
        writeSizes: writes ? writeSizes(runSizes, frames.length) : null,
        // The draws by pass and material, and three's own path for each drawn object by part.
        draws: drawRun.summary(),
        ground: summarizeGround(frames, passing),
        appearance: appeared.length ? appearance(appeared, R) : null,
      };
      // The interest metric (WP-2.61), on the ground the run left resident.
      const interest =
        env.INTEREST === '0'
          ? null
          : benchInterest(
              path,
              s.terrain,
              b.built.graph,
              R,
              globalMapSampler(b.global.height, b.global.n),
            );
      interestRows.push(interestRow(name, interest));
      if (interest)
        console.log(
          `${name}: interest ${interest.summary.beats} beats, G50 ${interest.summary.g50.toFixed(1)} s, ` +
            `G90 ${interest.summary.g90.toFixed(1)} s, Q ${(100 * interest.summary.quietExcused).toFixed(0)}%, ` +
            `coverage ${(100 * interest.summary.coverage).toFixed(0)}%; ${interest.features.records} records, ` +
            `${interest.features.detected} detected, ${interest.missing} lookups off the resident tiles, ${interest.ms} ms`,
        );
      if (summary.appearance)
        console.log(
          `${name}: appearance (λ m: distance m, factor) ${summary.appearance.factors
            .map((f) => `${f.wavelength}: ${f.distance ?? '—'}, ${f.factor ?? '—'}`)
            .join('; ')}; levels by distance ${JSON.stringify(summary.appearance.levels)}`,
        );
      const result = {
        path: name,
        description: path.description,
        date,
        seed: path.seed,
        generatorVersion: GENERATOR_VERSION,
        pathGeneratorVersion: path.generatorVersion,
        globalResolution: path.globalResolution,
        size: [width, height],
        step,
        // In one measured frame of how many three's path was timed by part (0: in none).
        split: draws?.split ? splitEvery : 0,
        weather: env.WEATHER ?? 'fair',
        hour,
        off,
        trials,
        micro,
        machine,
        warmup: { frames: warm, seconds: round(warmSeconds, 1), settled: settled >= 3 },
        runSeconds: round((performance.now() - r0) / 1000, 1),
        summary,
        interest,
        // The pass and the material of each number of a frame's `draws`.
        drawKeys: [...drawRun.keys],
        frames,
      };
      const file = join(out, `bench-${name}-${tagged}.json`);
      writeFileSync(file, JSON.stringify(result) + '\n');
      const sm = summary;
      rows.push(
        `| ${name} | ${sm.frames} | ${sm.frame.p50} | ${sm.frame.p95} | ${sm.frame.p99} | ${sm.frame.max} | ${sm.over33} | ` +
          `${sm.calls.p50} / ${sm.calls.max} | ${(sm.triangles.p50 / 1e6).toFixed(2)} / ${(sm.triangles.max / 1e6).toFixed(2)} M | ` +
          `${sm.terrain.drawnMax} | ${sm.terrain.generated} | ${sm.terrain.readBack} | ${sm.terrain.waitingFrames} | ${(sm.gpuBytesMax / 2 ** 20).toFixed(0)} MiB |`,
      );
      const top = Object.entries(sm.sections)
        .sort((a, b) => b[1].mean - a[1].mean)
        .map(([k, v]) => `${k} ${v.mean}/${v.p95}`)
        .join(', ');
      console.log(`${name}: ${file}\n${name}: sections, mean/p95 ms: ${top}`);
      if (sm.checks) console.log(`${name}: checks ${JSON.stringify(sm.checks)}`);
      if (sm.ground?.passing)
        console.log(
          `${name}: passing by kind ${JSON.stringify(sm.ground.passing.byKind)}; ` +
            `not counted ${JSON.stringify(sm.ground.passing.notCounted)}`,
        );
      const gs = sm.ground;
      if (gs) {
        const ps = gs.passing;
        groundRows.push(
          `| ${name} | ${gs.pane.samples} | ${gs.pane.p50} | ${gs.pane.max} | ` +
            `${Object.entries(gs.pane.byClass)
              .map(([k, v]) => `${k} ${v.p50} (${v.samples})`)
              .join(', ')} | ${gs.meanFace} | ${JSON.stringify(gs.levels)} | ` +
            `${
              ps
                ? `${ps.objects} in ${ps.meters} m: ${ps.metersPerObject ?? '—'} m each; ${Object.entries(
                    ps.byGround,
                  )
                    .map(
                      ([k, v]) =>
                        `${k} ${v.metersPerObject ?? '—'} (${v.objects} in ${v.meters} m)`,
                    )
                    .join(', ')}`
                : '—'
            } |`,
        );
      }
      checks?.dispose();
      b.dispose();
    }
    console.log(
      [
        '',
        `| path | frames | p50 ms | p95 | p99 | max | > 33 ms | calls p50 / max | triangles p50 / max | tiles drawn max | tiles made | read back | frames waiting | GPU memory |`,
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
        ...rows,
      ].join('\n'),
    );
    if (interestRows.length) console.log(['', ...INTEREST_TABLE_HEAD, ...interestRows].join('\n'));
    if (groundRows.length)
      console.log(
        [
          '',
          `| path | pane samples | largest flat pane p50 m² | max | p50 by ground (samples) | mean triangle in disk m² | levels under the feet (frames) | passing: objects, m per object, by ground |`,
          '| --- | ---: | ---: | ---: | --- | ---: | --- | --- |',
          ...groundRows,
        ].join('\n'),
      );
  },
  24 * 3_600_000,
);
