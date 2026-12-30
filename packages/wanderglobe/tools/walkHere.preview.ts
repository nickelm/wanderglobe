/**
 * What "Walk here" costs until the ground stands still (the follow-up on WP-2.174b and WP-2.191a):
 * a world opened as the app opens it (`openWorld` with its roads alone, workers on threads, the view,
 * the map, `TrailFollower`, the places' checks), then for each place the click, the wait, and the
 * frames after it at the app's own budgets, with everything running that runs there. It tells when
 * the ground within `NEAR` m is final and what the time went on: who asked the tile synthesizer for
 * how many tiles, which slots near the walker were built, by whom, and which of them again.
 *
 * Frames are updated and not drawn (`DRAW=1` draws them), since a software GPU takes seconds over
 * one; the work a frame may do on the main thread is then what the app’s frame does. So frames (roughly) and
 * counts carry over to a real GPU, times do not. The waits of the walk and the cover (12 s, 20 s, 45 s)
 * run on a clock of the frames' main thread alone, which a slow GPU does not move (`CLOCK=wall`: by
 * the wall).
 *
 *   ALIGNMENTS=record.v8 npx vitest run --config vitest.tools.config.ts tools/walkHere.preview.ts
 *
 * Env: `SEED` (1983), `ALIGNMENTS` (a whole record of `timings.preview.ts` with SAVE; without it the
 * roads are laid first), `AT` (`name:lat,lon[,heading]` in degrees, more behind `;`), `MAP` (s the
 * map stays open on the place before the click, 0), `FRAMES` (the most a place gets, 6000), `STILL`
 * (frames without a change that end it, 300), `NEAR` (300 m), `FPS` (30, the most), `CHECKS=0` leaves the places' checks out,
 * `FLY=km` comes there in flight instead, from so far off at `SPEED` m/s (600) and 60 m up, with no cover,
 * and then stands still: what changes within `NEAR` m from then on, by its cause, and the parts of trees
 * and ground cover that were there and are not,
 * `WGSL=dir` keeps every shader's text there and counts what is in it (`pipelineLog.ts`),
 * `BESIDE=1` compiles as a page does (`DrawingPipelines`), the materials of every world while it opens,
 * `KERNELS=1` lists every pipeline the device was asked for, before the opening and at each place,
 * `BIG_FORMS=file` opens it with the big forms (`?bigForms=1`) and keeps the roads round them in that
 * file: the first run lays them, as a first visit does, and the next opens with them stored,
 * `STALLS=ms` profiles from the start and tells what each stop of the main thread longer than that was
 * spent on, up to the last place's end or `STALLS_FOR` seconds after the opening (120), whichever is later,
 * `HEAP=1` tells how long the engine stood still collecting garbage and who made what is still held:
 * from the opening on, with the heap's size at each full collection,
 * `OUT` a JSON of the counts, `PROFILE=1` the main thread's time by the engine's functions.
 */
import { IDBFactory } from 'fake-indexeddb';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { Session } from 'node:inspector/promises';
import { constants, PerformanceObserver } from 'node:perf_hooks';
import { deserialize, getHeapStatistics, serialize } from 'node:v8';
import { it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { latLonToDirection } from '../src/core/coords';
import {
  MAX_TILE_LEVEL,
  tileForDirection,
  tileKeyString,
  tileSampleDirection,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { worldPlaces } from '../src/dev/worldPlaces';
import { Walker, WALKER_INSET, WALKER_RIG } from '../src/reference/walker';
import { WorldMapScene } from '../src/render/map/mapScene';
import { showWorld } from '../src/render/showWorld';
import { TrailFollower } from '../src/render/trailFollower';
import { DrawingPipelines } from '../src/render/common/drawingPipelines';
import { drawAhead, firstPicture } from '../src/render/firstPicture';
import { drawnGround } from '../src/render/world/terrain/drawnGround';
import { WorldScene } from '../src/render/world/worldScene';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { offsetPoint } from '../src/world/edits/frame';
import { finalReliefOf } from '../src/world/geography/finalRelief';
import { firstLinks } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { NETWORK } from '../src/world/networks/link';
import { openWorld } from '../src/world/open/openWorld';
import { formRoadsKey } from '../src/world/open/storedParts';
import type { StoredRoads } from '../src/world/open/storedParts';
import type { OpenedWorld } from '../src/world/open/openWorld';
import { GpuWatch } from '../src/world/gpu/gpuWatch';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { WorldQuery } from '../src/world/query';
import { waterVersion } from '../src/world/water/worldRivers';
import { WeatherGrid } from '../src/world/weather/grid';
import { buildWorld, graphWorld } from '../src/world/worldBuild';
import { GENERATOR_VERSION, WorldStore, worldKey } from '../src/world/worldStore';
import { WorldgenClient } from '../src/workers/worldgenClient';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { readKit } from './grownKit.scene';
import { nodeWorkers } from './nodeWorkers';
import { logBuilds, logPipelines, pipelineLines } from './pipelineLog';
import { previewWorld } from './previewWorld';

const env = process.env;
const SEED = env.SEED ?? '1983';
const NEAR = Number(env.NEAR ?? 300);
const FRAMES = Number(env.FRAMES ?? 6000);
const STILL = Number(env.STILL ?? 300);
const FLY = Number(env.FLY ?? 0) * 1000;
const SPEED = Number(env.SPEED ?? 600);
const WALL = env.CLOCK === 'wall';
const FRAME_MS = 1000 / Number(env.FPS ?? 30);
const PLACES = (env.AT ?? 'Stukost:27.646739,-50.249614,333;Weikberdby:-65.815008,-131.050195,262')
  .split(';')
  .map((p) => {
    const [name, at] = p.split(':') as [string, string];
    const [lat, lon, heading] = at.split(',').map((v) => Number(v) * DEG);
    return { name, dir: latLonToDirection(lat!, lon!), heading: heading ?? 0 };
  });

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tool looks into private parts
type Any = Record<string, any>;
type Tally = Record<string, number>;
const add = (t: Tally, key: string, n = 1) => (t[key] = (t[key] ?? 0) + n);
const secs = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
const lines = (t: Tally) =>
  Object.entries(t)
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n % 1 ? n.toFixed(0) : n}`)
    .join(', ') || 'none';

/** Whether two builds are of one tile. */
const same = (a: string, b: string) => a.split(' ')[0] === b.split(' ')[0];

/** How many frames, and the seconds after the flight they lie in. */
function spells(ms: readonly number[]): string {
  const at = [...new Set(ms.map((t) => (t / 1000).toFixed(1)))];
  return `${new Set(ms).size} frames${at.length ? ` (at ${at.slice(0, 30).join(', ')} s)` : ''}`;
}

/** The function of the engine that called, two or more frames up: who asked for the work. */
function caller(...skip: string[]): string {
  const stack = new Error().stack!.split('\n').slice(3);
  for (const l of stack) {
    const m = /at (?:async )?(?:new )?([\w.<>$[\] ]*).*?([\w.]+)\.ts/.exec(l);
    if (m && !skip.includes(m[2]!) && m[2] !== 'walkHere.preview') return m[2]!;
  }
  return 'other';
}

/** The main thread's time under each function of the engine, the callee's within the caller's (ms). */
function profiled(profile: Any): Tally {
  const nodes = new Map<number, Any>(profile.nodes.map((n: Any) => [n.id, n]));
  const parent = new Map<number, number>();
  for (const n of profile.nodes) for (const k of n.children ?? []) parent.set(k, n.id);
  const names = new Map<number, string | null>();
  const nameOf = (n: Any) => {
    const file = /([\w]+)\.ts/.exec(n.callFrame.url)?.[1];
    if (file && n.callFrame.functionName) return `${file}.${n.callFrame.functionName}`;
    // The engine's own time: `(garbage collector)`, `(program)` (native code) and the like.
    return n.callFrame.functionName.startsWith('(') && n.callFrame.functionName !== '(root)'
      ? n.callFrame.functionName
      : null;
  };
  for (const [id, n] of nodes) names.set(id, nameOf(n));
  const out: Tally = {};
  profile.samples.forEach((s: number, i: number) => {
    const seen = new Set<string>();
    for (let id: number | undefined = s; id !== undefined; id = parent.get(id)) {
      const name = names.get(id);
      if (name && !seen.has(name)) seen.add(name);
    }
    for (const name of seen) add(out, name, profile.timeDeltas[i] / 1000);
  });
  return out;
}

/** The main thread's stops, by a timer that comes late, and what the profile has in each. */
async function stalls(least: number): Promise<() => Promise<void>> {
  const session = new Session();
  session.connect();
  await session.post('Profiler.enable');
  await session.post('Profiler.setSamplingInterval', { interval: 5000 });
  await session.post('Profiler.start');
  // The profile's clock is the process's monotonic one (us).
  const now = () => Number(process.hrtime.bigint() / 1000n);
  const begun = now();
  const found: [number, number][] = [];
  let last = begun;
  const beat = setInterval(() => {
    const at = now();
    if ((at - last) / 1000 - 50 > least) found.push([last, at]);
    last = at;
  }, 50);
  return async () => {
    clearInterval(beat);
    const { profile } = (await session.post('Profiler.stop')) as Any;
    session.disconnect();
    const ends: number[] = [];
    let at = profile.startTime;
    for (const d of profile.timeDeltas) ends.push((at += d));
    console.log(`stops of the main thread over ${least} ms: ${found.length}`);
    for (const [from, to] of found) {
      const inside = ends.flatMap((e, i) => (e > from && e <= to ? [i] : []));
      const top = Object.entries(
        profiled({
          nodes: profile.nodes,
          samples: inside.map((i) => profile.samples[i]),
          timeDeltas: inside.map((i) => profile.timeDeltas[i]),
        }),
      )
        .sort((a, b) => b[1] - a[1])
        .slice(0, 14);
      console.log(
        `  at ${secs((from - begun) / 1000)}: ${((to - from) / 1000).toFixed(0)} ms: ` +
          top.map(([k, ms]) => `${k} ${ms.toFixed(0)}`).join(', '),
      );
    }
  };
}

/**
 * The full garbage collections, how long each held the main thread, and what the heap holds by the
 * function that made it. The first function of ours up the stack answers for what the platform made.
 */
async function heap(): Promise<() => Promise<void>> {
  const session = new Session();
  session.connect();
  await session.post('HeapProfiler.enable');
  await session.post('HeapProfiler.startSampling', { samplingInterval: 262144 });
  const mb = (b: number) => `${(b / 2 ** 20).toFixed(0)} MB`;
  const begun = performance.now();
  const seen = new PerformanceObserver((list) => {
    for (const e of list.getEntries()) {
      const d = (e as Any).detail;
      if (d.kind !== constants.NODE_PERFORMANCE_GC_MAJOR || e.duration < 50) continue;
      const h = getHeapStatistics();
      console.log(
        `[heap] at ${secs(e.startTime - begun)}: a full collection of ${e.duration.toFixed(0)} ms (flags ${d.flags}); objects ${mb(h.used_heap_size)}, buffers ${mb(h.external_memory)}`,
      );
    }
  });
  seen.observe({ entryTypes: ['gc'] });
  return async () => {
    seen.disconnect();
    const { profile } = (await session.post('HeapProfiler.stopSampling')) as Any;
    session.disconnect();
    const held: Tally = {};
    const visit = (n: Any, by: string) => {
      const file = /([\w]+)\.ts/.exec(n.callFrame.url)?.[1];
      const name = file ? `${file}.${n.callFrame.functionName || 'module'}` : by;
      if (n.selfSize) add(held, name, n.selfSize / 2 ** 20);
      for (const c of n.children) visit(c, name);
    };
    visit(profile.head, 'other');
    console.log('[heap] objects held (MB), by who made them:');
    for (const [k, v] of Object.entries(held)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 45))
      console.log(`  ${v.toFixed(1).padStart(8)} ${k}`);
  };
}

/** The world's cache as a visit leaves it that has its roads and none of its paths. */
async function cached(gpu: NonNullable<Awaited<ReturnType<typeof testGpu>>>, store: WorldStore) {
  const params = { ...DEFAULT_PLANET_PARAMS, seed: SEED };
  const built = buildWorld(params, { resolution: COARSE_RESOLUTION });
  const n = DEFAULT_GLOBAL_RESOLUTION;
  const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, n, built.graph);
  finalReliefOf(built.graph, global, params);
  const whole =
    env.ALIGNMENTS && (deserialize(readFileSync(env.ALIGNMENTS)) as Alignments | undefined);
  await store.save({
    key: worldKey(params, COARSE_RESOLUTION, n),
    version: GENERATOR_VERSION,
    savedAt: 0,
    tectonic: world,
    map: graphWorld(built),
    global: { n: global.n, height: global.height, uplift: global.uplift, finish: global.finish },
    ...(whole ? { alignments: firstLinks(whole, whole.network.indexOf(NETWORK.Path)) } : {}),
  });
  global.grid.dispose();
  return params;
}

it('walks here', async () => {
  const gpu = (await testGpu())!;
  const watch = new GpuWatch(gpu.device, { scoped: false });
  const rows = env.WGSL ? logPipelines(gpu.device, env.WGSL) : [];
  let listed = 0;
  const pipelines = (when: string): void => {
    if (env.KERNELS !== '1') return;
    const made = watch.made.slice(listed);
    listed = watch.made.length;
    const of = (sync: boolean) => made.filter((c) => c.sync === sync);
    console.log(
      [
        `pipelines ${when}: ${of(true).length} sync, ${of(false).length} async`,
        ...made.map(
          (c) => `  ${c.sync ? 'sync ' : 'async'} ${c.ms.toFixed(0).padStart(6)} ms ${c.name}`,
        ),
      ].join('\n'),
    );
    if (env.WGSL) console.log(pipelineLines(rows.splice(0)).join('\n'));
    if (builds.length > 0)
      console.log(
        `node builds (ms): ${builds
          .splice(0)
          .map((b) => `${b.name} ${b.ms.toFixed(0)}`)
          .join(', ')}`,
      );
  };
  let builds: ReturnType<typeof logBuilds> = [];
  await nodeWorkers();
  const store = new WorldStore(new IDBFactory());
  const params = await cached(gpu, store);
  listed = watch.made.length;
  const R = params.radius;
  const { renderer } = await headlessRenderer(gpu.device, 320, 192, Number(env.SAMPLES ?? 0));
  const beside = env.BESIDE === '1' ? DrawingPipelines.on(renderer) : null;
  if (beside) beside.first = ['ground', 'ground depth', 'canopy shell'];
  if (env.WGSL) builds = logBuilds(renderer);
  const grid = new CubeGrid(COARSE_RESOLUTION);
  const view = new WorldScene(renderer, { radius: R, grid, input: false });
  const map = new WorldMapScene(renderer, { radius: R, grid, input: false, weather: view.clouds });
  view.grown.readKit = async (id) => readKit(id)?.kit ?? null;
  // The tiles a full screen asks for.
  (view as Any).viewportHeight = 1080;
  view.camera.aspect = 1.78;
  if (env.DRAW !== '1') (view as Any).draw = () => {};
  view.volumetrics.skipWarmUp();
  // As the engine has them: compiled beside the page, the terrain's during the build.
  view.shadows.besides = true;
  (globalThis as Any).requestAnimationFrame ??= (f: () => void) => setTimeout(f, 0);
  let follower: TrailFollower | null = null;
  /** The time by the frames (ms). */
  let clock = 0;
  let cover: string | null = null;
  const worldgen = new WorldgenClient();
  const roadsFile = env.BIG_FORMS;
  const switches = {
    alignWorkers: env.WORKERS ? Number(env.WORKERS) : null,
    bigForms: roadsFile !== undefined,
  };
  if (roadsFile && existsSync(roadsFile))
    await store.saveRoads(deserialize(readFileSync(roadsFile)) as StoredRoads);
  const began = performance.now();
  const stalled = env.STALLS ? await stalls(Number(env.STALLS)) : null;
  const holds = env.HEAP === '1' ? await heap() : null;
  const ahead = drawAhead(view, { radius: R, forms: switches.bigForms });
  const opening = openWorld({
    params,
    resolution: COARSE_RESOLUTION,
    globalResolution: DEFAULT_GLOBAL_RESOLUTION,
    gpu,
    store,
    worldgen,
    switches,
    latePaths: true,
    onChecks: (r) => r && console.log(`${r.title}\n${r.text}`),
    show: (w, part) => {
      view.climate.setWorld(w.tectonic);
      // The settlements' planner is a worker, as in a page.
      const page = globalThis as Any;
      page.window = {};
      showWorld(view, map, w, new WeatherGrid(), part);
      delete page.window;
      follower = new TrailFollower(view, map, w.trails, {
        radius: R,
        behindWalk: view.profile.budgets.memory.trailWorkers,
        onMap: switches.alignWorkers ?? 3,
        paths: w.paths,
        now: () => clock,
        cover: (line) => (cover = line),
      });
    },
  });
  const { radius, reliefScale } = params;
  view.terrain.warm(gpu, {
    n: DEFAULT_GLOBAL_RESOLUTION,
    radius,
    reliefScale,
    forms: switches.bigForms,
  });
  const world = (await opening) as OpenedWorld;
  if (roadsFile && !existsSync(roadsFile)) {
    const key = worldKey(params, COARSE_RESOLUTION, DEFAULT_GLOBAL_RESOLUTION);
    let roads: StoredRoads | null = null;
    for (let i = 0; i < 120 && !roads; i++) {
      roads = await store.loadRoads(formRoadsKey(key, waterVersion(undefined)));
      if (!roads) await new Promise((r) => setTimeout(r, 500));
    }
    console.log(roads ? 'the roads round the forms are stored' : 'NO roads stored round the forms');
    if (roads) writeFileSync(roadsFile, serialize(roads));
  }
  pipelines('before the opening');
  if (beside) {
    await firstPicture(view, map);
    ahead.end();
    pipelines('before the first picture');
  }
  watch.opened();
  const openedAt = performance.now();
  if (stalled) console.log(`opened ${secs(openedAt - began)} after the start`);
  console.log(`opened; ${world.paths!.count - world.paths!.done} paths and tracks to lay`);

  // ---- Who asks for what
  const c = {
    tiles: {} as Tally,
    calls: {} as Tally,
    waitMs: {} as Tally,
    mainMs: {} as Tally,
    slots: {} as Tally,
    nearSlots: {} as Tally,
    nearAgain: {} as Tally,
    adopted: 0,
    cleared: 0,
    inputs: {} as Tally,
  };
  let start = 0;
  let eye = PLACES[0]!.dir;
  const offOf = (t: TileKey) => {
    const m = tileSampleDirection(t, TILE_TEXELS / 2, TILE_TEXELS / 2);
    const half = ((Math.PI / 2) * R) / 2 ** t.level;
    return m.distanceTo(eye) * R - 0.72 * half;
  };
  const synth = world.synth as unknown as Any;
  for (const f of ['generate', 'synthesize', 'exactHeights']) {
    const call = synth[f].bind(synth);
    synth[f] = async (keys: unknown[], ...rest: unknown[]) => {
      const who = caller('tileSynth', 'tileCache') + (f === 'exactHeights' ? ' (exact)' : '');
      add(c.tiles, who, keys.length);
      add(c.calls, who);
      const t = performance.now();
      const gone = call(keys, ...rest);
      add(c.mainMs, who, performance.now() - t);
      const out = await gone;
      add(c.waitMs, who, performance.now() - t);
      return out;
    };
  }
  const terrain = view.terrain as unknown as Any;
  const seen = new Set<string>();
  const buildSlot = terrain.buildSlot.bind(terrain);
  let why = 'missing';
  terrain.buildSlot = (t: TileKey, cut: unknown, wait = false) => {
    const done = buildSlot(t, cut, wait);
    if (!done) return done;
    add(c.slots, why);
    if (offOf(t) < NEAR) {
      add(c.nearSlots, why);
      const key = tileKeyString(t);
      if (seen.has(key)) add(c.nearAgain, why);
      seen.add(key);
    }
    return done;
  };
  for (const [f, name] of [
    ['refreshSlots', 'new ground of a settlement'],
    ['renew', 'a walk taken in'],
  ] as const) {
    const call = terrain[f].bind(terrain);
    terrain[f] = (...args: unknown[]) => {
      why = name;
      try {
        return call(...args);
      } finally {
        why = 'missing';
      }
    };
  }
  const adopt = world.edits.adoptSettlement.bind(world.edits);
  (world.edits as Any).adoptSettlement = (key: string, ops: never[]) => {
    const tiles = adopt(key, ops);
    if (tiles) c.adopted++;
    if (tiles && env.LOG)
      console.log(
        `  ${secs(performance.now() - start)}: the ground of ${key}, ${Math.min(...tiles.map(offOf)).toFixed(0)} m off, ${tiles.length} tiles`,
      );
    return tiles;
  };
  const clear = view.obstacles.clear.bind(view.obstacles);
  view.obstacles.clear = () => {
    c.cleared++;
    clear();
  };
  const { onNearPlan } = view.cities;
  view.cities.onNearPlan = (center, reach, since) => {
    const before = [view.forest, view.groundCover].map(
      (l) => (l as Any).tiles ?? (l as Any).chunks,
    );
    const had = before.map((m) => m.size);
    onNearPlan!(center, reach, since);
    if (env.LOG && center)
      console.log(
        `  ${secs(performance.now() - start)}: a plan ${(center.distanceTo(eye) * R).toFixed(0)} m off, ${reach.toFixed(0)} m wide: ${had[0]! - before[0].size} of ${had[0]} parts of trees, ${had[1]! - before[1].size} of ${had[1]} of cover go`,
      );
  };
  const input = (view.cities as unknown as Any).makeInput?.bind(view.cities);
  if (input)
    (view.cities as unknown as Any).makeInput = (i: number) => (add(c.inputs, 'made'), input(i));

  // ---- The app's walk
  const query = new WorldQuery({
    radius: R,
    ground: drawnGround(view.terrain),
    layers: world.edits.layers,
    rivers: world.riverIndex,
    roads: () => world.paths!.inView,
    obstacles: view.obstacles,
  });
  const ground = query.bodyGround(WALKER_INSET);
  const walker = new Walker(R);
  walker.groundAt = (d) => ground.height(d);
  view.obstacles.follow(walker.body);
  view.chase.rig = WALKER_RIG;
  view.cameraMode = FLY ? 'observer' : 'chase';
  const t0 = performance.now();
  if (env.CHECKS !== '0')
    void worldPlaces(world, () => view.quiet())
      .onTiles()
      .then((r) =>
        console.log(`${r.line}, done ${secs(performance.now() - t0)} after the opening`),
      );
  const reports: Any[] = [];
  const field = view.obstacles as unknown as Any;
  /** The sources the obstacles round `d` wait for. */
  const lacking = (d: Vec3d) => {
    const names = ['structures', 'towns', 'trees', 'cover'];
    const out: Tally = {};
    for (const b of field.follows.get(walker.body)?.blocks ?? [])
      b.parts.forEach((p: unknown, i: number) => {
        if (p === null)
          add(out, names[i]! + (field.sources[i].version(b.key) === null ? ' (unknown)' : ''));
      });
    void d;
    return lines(out);
  };
  for (const place of PLACES) {
    eye = place.dir;
    const { near, laid } = { near: [] as Vec3d[], laid: world.paths!.done };
    for (const r of [0, 10, 30, 80, 150, 220, NEAR])
      for (let k = 0; k < (r ? 12 : 1); k++)
        near.push(offsetPoint(place.dir, (k * Math.PI) / 6, r, 0, R));
    // The map, with the place picked.
    (map as Any).selection = null;
    (map.selection as unknown) = place.dir;
    for (
      const until = performance.now() + 1000 * Number(env.MAP ?? 0);
      performance.now() < until;
    ) {
      map.onFrame?.();
      await new Promise((r) => setTimeout(r, FRAME_MS));
    }
    map.onFrame?.();
    for (const t of Object.values(c)) if (typeof t === 'object') for (const k in t) delete t[k];
    c.adopted = c.cleared = 0;
    seen.clear();
    start = performance.now();
    const started = clock;
    follower!.cut();
    walker.setPlace(place.dir, place.heading);
    view.chase.reset?.();
    const session = env.PROFILE === '1' ? new Session() : null;
    if (session) {
      session.connect();
      await session.post('Profiler.enable');
      await session.post('Profiler.setSamplingInterval', { interval: 1000 });
      await session.post('Profiler.start');
    }
    const heights = near.map(() => NaN);
    let slots = '';
    const at = { down: null as number[] | null, uncovered: null as number[] | null };
    let final = [0, 0];
    let drawn = [0, 0];
    let ready = [0, 0];
    const moved = { points: 0, most: 0, leaves: 0, after: 0 };
    let cpu = 0;
    let worst = 0;
    let frame = 0;
    let told = 0;
    // What the flight's end sees: per cause, how often and in which seconds the ground there changed.
    const after = { finer: [] as number[], again: [] as number[], stepped: [] as number[] };
    const layers = { trees: view.forest as Any, cover: view.groundCover as Any };
    const gone = { trees: { parts: 0, frames: 0 }, cover: { parts: 0, frames: 0 } };
    const had = { trees: new Map<string, Vec3d>(), cover: new Map<string, Vec3d>() };
    let under: string[] = [];
    for (; frame < FRAMES; frame++) {
      const t = performance.now();
      const now = [frame, WALL ? t - start : clock - started];
      if (WALL) clock = t;
      const g = query.ground(place.dir);
      const known = g !== null && g.level >= MAX_TILE_LEVEL;
      const stands = known && view.obstacles.ready(place.dir);
      if (!known) query.request(place.dir);
      if (!stands) ready = [frame + 1, 0];
      else if (ready[0] === frame) ready[1] = now[1]!;
      if (FLY) {
        const off = Math.max(0, FLY - (SPEED * frame * FRAME_MS) / 1000);
        if (!at.uncovered) {
          const spot = offsetPoint(place.dir, place.heading + Math.PI, off, 0, R);
          view.observer.place(spot, place.heading, -0.25, 60);
        }
        if (off === 0) {
          at.down ??= now;
          at.uncovered ??= now;
        }
      } else if (!at.down && (stands || now[1]! > (known ? 12_000 : 60_000))) {
        at.down = now;
        if (!stands) console.log(`  put down as it is`);
        walker.setPlace(place.dir, place.heading);
      }
      if (!at.uncovered && at.down && !cover && frame > 0) at.uncovered = now;
      walker.pose(1, view.chase.target);
      view.render(FRAME_MS / 1000);
      const spent = performance.now() - t;
      cpu += spent;
      if (!WALL) clock += Math.max(FRAME_MS, spent);
      worst = Math.max(worst, spent);
      // What moved near the walker.
      near.forEach((d, i) => {
        const h = query.ground(d);
        const v = h && h.level >= MAX_TILE_LEVEL ? h.height : NaN;
        const off = Math.abs(v - heights[i]!);
        if (off <= 0.01 || (Number.isNaN(v) && Number.isNaN(heights[i]))) return;
        final = now;
        if (off > 0.01) {
          if (at.uncovered) after.stepped.push(now[1]! - at.uncovered[1]!);
          moved.points++;
          moved.most = Math.max(moved.most, off);
        }
        heights[i] = v;
      });
      const leaves = view.terrain
        .drawnLeaves()
        .filter((l) => offOf(l.tile) < NEAR)
        .map((l) => {
          const e = terrain.slots.peek(l.tile);
          return `${tileKeyString(l.tile)} ${e?.slot} ${l.morph.toFixed(2)}`;
        })
        .sort()
        .join();
      if (leaves !== slots) {
        drawn = now;
        moved.leaves++;
        if (at.uncovered) moved.after++;
        slots = leaves;
      }
      // The parts round the eye, all the way: those that were there and are not.
      if (FLY && frame > 0) {
        const eyeAt = view.observer.eye.clone().normalize();
        const close = (o: Vec3d) => o.clone().normalize().distanceTo(eyeAt) * R < NEAR;
        for (const k of ['trees', 'cover'] as const) {
          const parts = (layers[k].tiles ?? layers[k].chunks) as Map<string, { origin: Vec3d }>;
          for (const [key, { origin }] of parts) if (close(origin)) had[k].set(key, origin);
          const missing = [...had[k]].filter(([key, o]) => !parts.has(key) && close(o)).length;
          if (missing > 0) gone[k].frames++;
          gone[k].parts = Math.max(gone[k].parts, missing);
        }
      }
      if (FLY && at.uncovered) {
        const since = now[1]! - at.uncovered[1]!;
        // The tile drawn at each point, and which build of it.
        const cut = view.terrain.drawnLeaves();
        const is = near.map((d) => {
          const l = cut.find(({ tile }) => {
            const t = tileForDirection(d, tile.level);
            return t.face === tile.face && t.x === tile.x && t.y === tile.y;
          });
          return l ? `${tileKeyString(l.tile)} ${terrain.slots.peek(l.tile)?.slot}` : '';
        });
        const other = is.filter((v, i) => under[i] && v !== under[i]);
        const again = is.filter((v, i) => under[i] && v !== under[i] && same(v, under[i]!));
        if (again.length > 0) after.again.push(since);
        if (other.length > again.length) after.finer.push(since);
        under = is;
      }
      if (env.TRACE && frame % 10 === 0 && frame < Number(env.TRACE))
        console.log(
          `    ${frame}: ${spent.toFixed(0)} ms; missing ${view.terrain.nearMissing}, stands ${view.terrain.standsAt(place.dir)}, planned ${view.cities.plannedNear(place.dir, NEAR)}, obstacles ${lacking(place.dir)}; trees ready to ${view.forest.stats.ready.toFixed(0)} m of ${view.forest.stats.tiles} parts; ` +
            view.builds
              .stats()
              .map(
                (l) =>
                  `${l.layer} ${l.stats.items}/${l.stats.spent.toFixed(0)}~${l.stats.estimate.toFixed(1)}${l.stats.denied ? '!' : ''}`,
              )
              .join(' '),
        );
      if (env.LOG && now[1]! - told > 5000) {
        told = now[1]!;
        const s = view.terrain.stats;
        console.log(
          `  ${secs(told)} frame ${frame}: ${stands ? 'ready' : known ? 'no obstacles' : 'no ground'}${cover ? ', covered' : ''}; ` +
            `${s.waiting} tiles waited for, ${s.settling} settling, refreshing ${view.terrain.refreshing}, ` +
            `${view.cities.stats.pending} settlements pending, ${terrain.fresh.size} fresh; no obstacles from ${lacking(place.dir)}`,
        );
      }
      await gpu.finish();
      await new Promise((r) => setTimeout(r, Math.max(0, FRAME_MS - (performance.now() - t))));
      const busy = view.terrain.stats.waiting + view.cities.stats.pending;
      if (at.uncovered && frame - Math.max(final[0]!, drawn[0]!) > STILL && busy === 0) break;
    }
    if (session) {
      const { profile } = (await session.post('Profiler.stop')) as Any;
      session.disconnect();
      const top = Object.entries(profiled(profile)).sort((a, b) => b[1] - a[1]);
      console.log(
        top
          .slice(0, 90)
          .map(([k, ms]) => `    ${ms.toFixed(0).padStart(7)} ${k}`)
          .join('\n'),
      );
    }
    const f = (x: number[] | null) => (x ? `frame ${x[0]} (${secs(x[1]!)})` : 'never');
    const report = {
      place: place.name,
      down: at.down,
      uncovered: at.uncovered,
      ready,
      final,
      drawn,
      frames: frame,
      cpuMs: cpu / frame,
      worst,
      moved,
      laid: world.paths!.done - laid,
      ...structuredClone(c),
    };
    reports.push(report);
    console.log(
      [
        `${place.name}:`,
        `  put down ${f(at.down)}, the cover off ${f(at.uncovered)}, ready for good ${f(ready)}`,
        `  the walker's ground within ${NEAR} m final ${f(final)}; what is drawn there ${f(drawn)}; watched ${frame} frames of ${(cpu / frame).toFixed(0)} ms, ${worst.toFixed(0)} at most`,
        `  points moved ${moved.points} times, ${moved.most.toFixed(2)} m at most; the drawn tiles changed in ${moved.leaves} frames, ${moved.after} after the cover`,
        ...(FLY
          ? [
              `  after the flight: finer or coarser tiles in ${spells(after.finer)}; tiles built again in ${spells(after.again)}; the ground's height another in ${spells(after.stepped)}`,
              `  parts round the eye that were there and were not: trees ${gone.trees.parts} at once, in ${gone.trees.frames} frames; ground cover ${gone.cover.parts} of ${had.cover.size}, in ${gone.cover.frames} frames`,
            ]
          : []),
        `  by the wall ${secs(performance.now() - start)}; settlements' inputs made: ${lines(c.inputs)}`,
        `  tiles made: ${lines(c.tiles)}`,
        `  in calls: ${lines(c.calls)}`,
        `  main thread (ms): ${lines(c.mainMs)}`,
        `  waited for (ms): ${lines(c.waitMs)}`,
        `  slots built: ${lines(c.slots)}`,
        `  within ${NEAR} m: ${lines(c.nearSlots)}; of them again: ${lines(c.nearAgain)}`,
        `  settlements' ground taken in ${c.adopted}; obstacles forgotten ${c.cleared} times; paths and tracks laid ${report.laid}`,
      ].join('\n'),
    );
    pipelines(`at ${place.name}`);
    if (env.OUT) writeFileSync(env.OUT, JSON.stringify(reports, null, 1));
  }
  if (stalled) {
    while (performance.now() - openedAt < 1000 * Number(env.STALLS_FOR ?? 120)) {
      view.render(FRAME_MS / 1000);
      await gpu.finish();
      await new Promise((r) => setTimeout(r, FRAME_MS));
    }
    await stalled();
  }
  await holds?.();
  world.paths!.dispose();
  world.trails?.dispose();
  worldgen.dispose();
}, 7_200_000);
