/**
 * The terrain benchmark in the browser (P-017, WP-1.11c): `?bench=walk,summit,gorge,glide`
 * (or `?bench=all`) flies the camera paths of tools/bench/paths/ through the app's world view
 * on the machine's own GPU, one after the other, and records per frame the time between
 * animation frames, the main thread's time by section, the GPU's time by pass where the
 * adapter has timestamp queries, the draws, triangles, tile streaming and memory. The same
 * paths run headless in tools/terrainBench.preview.ts; the counters and statistics are shared
 * (benchStats.ts).
 *
 * The browser's clock is real: the camera stands where the path is at the time since the
 * path started, whatever the frames took, so a slow machine draws fewer frames of the same
 * path. Before each path the view settles at the first pose until nothing has loaded for a
 * second (at most `benchSettle` seconds, 120). The quality is pinned for the run: render scale
 * 100 % and no quality governor, the app's other defaults as they are.
 *
 * `?benchOff=cover,trees` switches layers off for the run (BENCH_LAYERS in benchStats.ts) and
 * `?benchTry=prepass` switches trials on (BENCH_TRIALS), to
 * split the frame's cost by layer (WP-2.11a).
 *
 * After each path, outside its frames, the interest metric (P-039, WP-2.61; interestBench.ts)
 * along the path's route on the ground the run left resident: beats, gaps, quiet share and
 * coverage, in the result's `interest` and a second table (`?benchInterest=0` skips it).
 *
 * Results go to `window.wanderglobeBench` (for tools/browser.bench.mjs) and to a panel with a
 * table and a button that saves them as JSON.
 */
import type { WebGPURenderer } from 'three/webgpu';
import type { AdapterFacts } from './adapter';
import { adapterFacts, adapterLine } from './adapter';
import type { Vec3d } from '../../core/vec3d';
import type { WorldScene } from '../../render/world/worldScene';
import {
  BENCH_LAYERS,
  BENCH_TRIALS,
  addWriteSizes,
  countQueueWrites,
  PARTS,
  round,
  sceneBusy,
  sceneCounters,
  sceneIdle,
  SECTIONS,
  stat,
  summarizeTerrain,
  switchOff,
  switchOn,
  timeParts,
  timeSections,
  writeSizes,
} from './benchStats';
import type { QueueWrites, TerrainCounters } from './benchStats';
import type { WorldGraph } from '../../world/graph/graph';
import { benchInterest, INTEREST_TABLE_HEAD, interestRow } from './interestBench';
import type { BenchInterest } from './interestBench';
import { BENCH_PATH_FILES } from './paths.generated';
import { pathDuration, poseAt } from './path';
import type { BenchPath } from './path';

export const BENCH_PATHS = ['walk', 'summit', 'gorge', 'glide'] as const;

/** The paths a `bench` URL parameter names (`all` or a comma-separated list). */
export async function loadBenchPaths(param: string): Promise<BenchPath[]> {
  const names = param === '' || param === 'all' ? [...BENCH_PATHS] : param.split(',');
  return Promise.all(
    names.map(async (name) => {
      const key = name.trim();
      const load = Object.hasOwn(BENCH_PATH_FILES, key) ? BENCH_PATH_FILES[key] : undefined;
      if (!load) throw new Error(`No benchmark path "${name}" in tools/bench/paths/`);
      return (await load()) as BenchPath;
    }),
  );
}

/** What the benchmark needs of the app. */
export interface BenchHost {
  renderer: WebGPURenderer;
  globe: WorldScene;
  /**
   * Enters the free camera at `dir` facing `heading`, with the clock at `hours` local time
   * there, the walker's figure hidden and the camera's input off; returns the world time.
   */
  enter(dir: Readonly<Vec3d>, heading: number, hours: number): number;
  /** Sets the world time (s). */
  setTime(t: number): void;
  /** Pins the quality for the run: render scale 100 %, no governor. */
  pin(): void;
  generatorVersion: number;
  weather: string;
  adapter: string;
  /** The adapter check (D-120): the renderer's adapter, its class and every field it gives. */
  adapterFacts?: AdapterFacts;
  /** What the browser offers for the low-power preference, for comparison; null if nothing. */
  lowPowerAdapter?: () => Promise<AdapterFacts | null>;
  /** The world graph and the planet's radius, for the interest metric; null before a world. */
  interestWorld?: () => {
    graph: WorldGraph;
    radius: number;
    /** Heights where no tile is resident (the height service). */
    height?: (dir: Readonly<Vec3d>) => number;
  } | null;
}

/** One frame of a path. Times are milliseconds. */
export interface BrowserBenchFrame {
  t: number;
  /** Time since the previous animation frame: the frame time the player sees. */
  interval: number;
  /** The main thread's time for the frame, from the clock to the scene's submit. */
  cpu: number;
  sections: Record<string, number>;
  /**
   * The scene's other calls and the sections' parts (`PARTS` in benchStats.ts): never summed
   * with the sections, since `render` holds them all and a dotted label lies in a section.
   */
  parts?: Record<string, number>;
  /** Writes to the GPU's queue in the frame: buffer writes, their bytes, texture writes. */
  writes?: { buffers: number; bufferBytes: number; textures: number };
  /** GPU time of the frame's render and compute passes, where timestamps exist. */
  gpu?: { render: number; compute: number; passes: Record<string, number> };
  calls: number;
  triangles: number;
  terrain: TerrainCounters;
  trees: number;
  /** The trees' triangles (WP-2.46; absent from earlier runs). */
  treeTriangles?: number;
  coverPending: number;
  cityPending: number;
  /** Main-thread time of the layers' builds in the frame (ms), and by layer where any spent. */
  builds?: number;
  buildsBy?: Record<string, number>;
  /** What else was still to build: tree parts, building tiles, grass nodes (2027-01-01). */
  forestPending?: number;
  structuresPending?: number;
  grassPending?: number;
  grassFieldMs?: number;
  /** The draws of the objects' shadow pass, which `calls` holds beside the scene's. */
  shadowDraws?: number;
  gpuBytes: number;
  heapBytes: number;
  /** three's frame number, to match the timestamps that resolve later. */
  frameId: number;
  /** The observer's eye as drawn (planet-centered m, to 0.1 m), so a run shows the camera moved. */
  eye?: [number, number, number];
}

type Phase =
  | { kind: 'waiting' }
  | {
      kind: 'settle';
      path: number;
      since: number;
      idleSince: number | null;
      frames: number;
      t0: number;
    }
  | { kind: 'fly'; path: number; start: number; t0: number }
  | { kind: 'done' };

interface TimestampPool {
  timestamps: Map<string, number>;
}

export class BrowserBench {
  readonly results: Record<string, unknown>[] = [];
  status = 'waiting for the world';
  done = false;
  private phase: Phase = { kind: 'waiting' };
  private frames: BrowserBenchFrame[] = [];
  private readonly acc: Record<string, number> = {};
  private frameStart = 0;
  private generated = 0;
  private readonly parts: Record<string, number> = {};
  private readonly writes: QueueWrites | null;
  /** `busy`: what was still loading at the warm-up's last frame that was not idle. */
  private warmup: { seconds: number; frames: number; settled: boolean; busy?: string[] } = {
    seconds: 0,
    frames: 0,
    settled: false,
  };
  private lastBusy: string[] = [];
  /** The path's buffer writes by size, over its frames. */
  private readonly writeSizes = new Map<number, number>();
  /** GPU time per three frame number, filled as timestamp queries resolve. */
  private readonly gpuByFrame = new Map<
    number,
    { render: number; compute: number; passes: Record<string, number> }
  >();
  /** What each render call of a frame draws, by its index in the frame. */
  private readonly passLabels = new Map<number, string>();
  private readonly timestamps: boolean;
  private readonly panel: HTMLDivElement;
  private readonly settleMax: number;
  /** The hour asked for, over each path's own (`BenchPath.hour`, else 11). */
  private readonly hour: number | undefined;
  /** The frame under way: its path time and the interval before it. */
  private pending: { t: number; interval: number } | null = null;
  private resolving = false;
  private started = false;
  private shownStatus = '';
  /** Layers switched off for the run (`?benchOff=`, BENCH_LAYERS). */
  private readonly off: string;
  /** Trials switched on for the run (`?benchTry=`, BENCH_TRIALS). */
  private readonly trials: string;
  /** The adapter of the run (D-120), and what the low-power preference offers. */
  readonly adapter: AdapterFacts;
  private lowPower: AdapterFacts | null = null;
  private readonly interest: boolean;

  constructor(
    private readonly host: BenchHost,
    private readonly paths: BenchPath[],
    options: {
      settleSeconds?: number;
      hour?: number;
      off?: string | null;
      trials?: string | null;
      /** False: no interest metric after each path. */
      interest?: boolean;
    } = {},
  ) {
    this.interest = options.interest ?? true;
    this.settleMax = (options.settleSeconds ?? 120) * 1000;
    this.off = options.off ?? '';
    this.trials = options.trials ?? '';
    for (const n of this.trials.split(',').filter(Boolean))
      if (!(n.trim() in BENCH_TRIALS)) throw new Error(`benchTry: unknown trial "${n}"`);
    for (const n of this.off.split(',').filter(Boolean))
      if (!(n.trim() in BENCH_LAYERS)) throw new Error(`benchOff: unknown layer "${n}"`);
    this.hour = options.hour;
    this.adapter = host.adapterFacts ?? adapterFacts({ description: host.adapter });
    void host
      .lowPowerAdapter?.()
      .then((f) => (this.lowPower = f))
      .catch(() => undefined);
    const backend = host.renderer.backend as unknown as { trackTimestamp?: boolean };
    this.timestamps = backend.trackTimestamp === true;
    timeSections(host.globe, this.acc);
    timeParts(host.globe, this.parts);
    this.writes = countQueueWrites(host.renderer);
    this.labelPasses();
    this.panel = document.createElement('div');
    this.panel.className = 'wg-bench';
    Object.assign(this.panel.style, {
      position: 'fixed',
      left: '8px',
      bottom: '8px',
      zIndex: '50',
      padding: '6px 10px',
      font: '12px/1.4 ui-monospace, monospace',
      color: '#f4f1e8',
      background: 'rgba(20, 22, 28, 0.82)',
      borderRadius: '4px',
      maxWidth: 'calc(100vw - 16px)',
      overflowX: 'auto',
    });
    document.body.appendChild(this.panel);
    (window as unknown as { wanderglobeBench: BrowserBench }).wanderglobeBench = this;
    this.show();
  }

  /** Whether the benchmark has the camera (the app leaves the view alone then). */
  get active(): boolean {
    return this.phase.kind === 'settle' || this.phase.kind === 'fly';
  }

  /** Starts the first path once the world's terrain is ready. */
  start(now: number): void {
    if (this.started) return;
    this.started = true;
    this.host.pin();
    switchOff(this.host.globe, this.off);
    switchOn(this.host.globe, this.trials);
    this.beginPath(0, now);
  }

  /** Before the scene renders: places the camera and sets the clock. */
  beforeFrame(now: number, interval: number): void {
    const p = this.phase;
    if (p.kind === 'settle') {
      this.place(this.paths[p.path]!, 0);
      this.host.setTime(p.t0);
    } else if (p.kind === 'fly') {
      const path = this.paths[p.path]!;
      const t = Math.min((now - p.start) / 1000, pathDuration(path));
      this.place(path, t);
      this.host.setTime(p.t0 + t);
      this.pending = { t, interval };
    } else return;
    for (const k of Object.keys(this.acc)) this.acc[k] = 0;
    for (const k of Object.keys(this.parts)) this.parts[k] = 0;
    this.writes?.reset();
    this.host.renderer.info.reset();
    this.generated = this.host.globe.terrain.stats.generated;
    this.frameStart = performance.now();
  }

  /** After the scene has rendered: records the frame and moves the run along. */
  afterFrame(now: number): void {
    const p = this.phase;
    if (p.kind === 'settle') {
      p.frames++;
      const idle = sceneIdle(this.host.globe);
      if (!idle) this.lastBusy = sceneBusy(this.host.globe);
      p.idleSince = idle ? (p.idleSince ?? now) : null;
      // A path through a tunnel waits for the roads' alignment, which brings the tunnels.
      const bore = this.paths[p.path]!.keys.some((k) => k.floor !== undefined);
      const aligned = !bore || this.host.globe.tunnels.tunnels.length > 0;
      const quiet = aligned && p.idleSince !== null && now - p.idleSince > 1000;
      const late = aligned && now - p.since > this.settleMax;
      this.status = `${this.paths[p.path]!.name}: ${aligned ? 'settling' : 'waiting for the tunnels'}, ${((now - p.since) / 1000).toFixed(0)} s`;
      if (quiet || late) {
        this.warmup = {
          seconds: round((now - p.since) / 1000, 1),
          frames: p.frames,
          settled: quiet,
          ...(quiet ? {} : { busy: this.lastBusy }),
        };
        this.frames = [];
        this.writeSizes.clear();
        this.phase = { kind: 'fly', path: p.path, start: now, t0: p.t0 };
      }
      this.show();
      return;
    }
    if (p.kind !== 'fly' || !this.pending) return;
    const s = this.host.globe;
    const r = this.host.renderer;
    const info = r.info;
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    this.frames.push({
      t: round(this.pending.t, 3),
      interval: round(this.pending.interval, 3),
      cpu: round(performance.now() - this.frameStart, 3),
      sections: Object.fromEntries(Object.entries(this.acc).map(([k, v]) => [k, round(v, 3)])),
      parts: Object.fromEntries(Object.entries(this.parts).map(([k, v]) => [k, round(v, 3)])),
      ...(this.writes
        ? {
            writes: {
              buffers: this.writes.buffers,
              bufferBytes: this.writes.bufferBytes,
              textures: this.writes.textures,
            },
          }
        : {}),
      calls: info.render.drawCalls,
      triangles: info.render.triangles,
      ...sceneCounters(s, this.generated),
      gpuBytes: info.memory.total ?? 0,
      heapBytes: mem?.usedJSHeapSize ?? 0,
      frameId: info.frame,
      eye: [round(s.observer.eye.x, 1), round(s.observer.eye.y, 1), round(s.observer.eye.z, 1)],
    });
    addWriteSizes(this.writeSizes, this.writes);
    if (this.timestamps) this.resolveTimestamps();
    const path = this.paths[p.path]!;
    const done = this.pending.t >= pathDuration(path);
    this.pending = null;
    this.status = `${path.name}: ${this.frames.at(-1)!.t.toFixed(0)} / ${pathDuration(path)} s`;
    if (done) void this.finishPath(p.path, now);
    this.show();
  }

  private place(path: BenchPath, t: number): void {
    const pose = poseAt(path, t);
    // A key's floor (a tunnel's bore, WP-2.36b): the height counts from it, not the ground.
    const floor = pose.floor;
    this.host.globe.observerGround = floor === null ? null : () => floor;
    this.host.globe.observer.place(pose.dir, pose.heading, pose.pitch, pose.height);
  }

  /** The local hour a path starts at: the one asked for, else the path's own, else 11. */
  private hourOf(path: BenchPath): number {
    return this.hour ?? path.hour ?? 11;
  }

  private beginPath(index: number, now: number): void {
    const path = this.paths[index]!;
    const start = poseAt(path, 0);
    const t0 = this.host.enter(start.dir, start.heading, this.hourOf(path));
    this.place(path, 0);
    this.phase = { kind: 'settle', path: index, since: now, idleSince: null, frames: 0, t0 };
  }

  private async finishPath(index: number, now: number): Promise<void> {
    const path = this.paths[index]!;
    this.host.globe.observerGround = null;
    const frames = this.frames;
    // Wait for the last timestamps.
    this.phase = { kind: 'waiting' };
    if (this.timestamps) {
      await new Promise((r) => setTimeout(r, 500));
      await this.resolveTimestamps();
    }
    for (const f of frames) {
      const g = this.gpuByFrame.get(f.frameId);
      if (g) f.gpu = g;
    }
    this.gpuByFrame.clear();
    const canvas = this.host.renderer.domElement;
    // The interest metric (WP-2.61), on the ground the run left resident.
    const iw = this.interest ? (this.host.interestWorld?.() ?? null) : null;
    let interest: BenchInterest | null = null;
    try {
      interest = iw
        ? benchInterest(path, this.host.globe.terrain, iw.graph, iw.radius, iw.height)
        : null;
    } catch (err) {
      console.warn('benchmark: the interest metric failed', err);
    }
    this.results.push({
      path: path.name,
      description: path.description,
      date: new Date().toISOString().slice(0, 10),
      runner: 'browser',
      seed: path.seed,
      generatorVersion: this.host.generatorVersion,
      pathGeneratorVersion: path.generatorVersion,
      globalResolution: path.globalResolution,
      size: [canvas.width, canvas.height],
      devicePixelRatio: window.devicePixelRatio,
      weather: this.host.weather,
      hour: this.hourOf(path),
      off: this.off.split(',').filter(Boolean),
      trials: this.trials.split(',').filter(Boolean),
      machine: {
        adapter: this.host.adapter,
        adapterFacts: this.adapter,
        lowPowerAdapter: this.lowPower,
        timestamps: this.timestamps,
        userAgent: navigator.userAgent,
        cores: navigator.hardwareConcurrency,
      },
      warmup: this.warmup,
      summary: this.summarize(frames),
      interest,
      frames,
    });
    if (index + 1 < this.paths.length) this.beginPath(index + 1, now);
    else {
      this.phase = { kind: 'done' };
      this.status = 'done';
      this.done = true;
    }
    this.show();
  }

  /** Wraps the renderer's `render` to name each render call of a frame by what it draws. */
  private labelPasses(): void {
    const r = this.host.renderer as unknown as {
      render: (scene: unknown, camera: unknown) => unknown;
      getRenderTarget(): { texture?: { name?: string }; width: number; height: number } | null;
      info: { render: { frameCalls: number } };
    };
    const render = r.render.bind(r);
    r.render = (scene, camera) => {
      const index = r.info.render.frameCalls + 1;
      const target = r.getRenderTarget();
      const what =
        (scene as { name?: string; type?: string }).name ||
        (scene as { type?: string }).type ||
        'scene';
      const into = target
        ? target.texture?.name || `target ${target.width}×${target.height}`
        : 'canvas';
      const by = (camera as { type?: string }).type === 'OrthographicCamera' ? ' (ortho)' : '';
      this.passLabels.set(index, `${what}${by} → ${into}`);
      return render(scene, camera);
    };
  }

  private async resolveTimestamps(): Promise<void> {
    if (this.resolving) return;
    this.resolving = true;
    try {
      const r = this.host.renderer;
      const pools = (r.backend as unknown as { timestampQueryPool: Record<string, TimestampPool> })
        .timestampQueryPool;
      for (const type of ['render', 'compute'] as const) {
        await r.resolveTimestampsAsync(type);
        const pool = pools[type];
        if (!pool) continue;
        for (const [uid, ms] of pool.timestamps) {
          // r:<call in frame>:<context>:f<frame>, c:<call>:<node>:f<frame>
          const m = /^([rc]):(\d+):.*:f(\d+)$/.exec(uid);
          if (!m) continue;
          const frame = Number(m[3]);
          let g = this.gpuByFrame.get(frame);
          if (!g) this.gpuByFrame.set(frame, (g = { render: 0, compute: 0, passes: {} }));
          if (m[1] === 'r') {
            g.render = round(g.render + ms, 4);
            const label = this.passLabels.get(Number(m[2])) ?? `pass ${m[2]}`;
            g.passes[label] = round((g.passes[label] ?? 0) + ms, 4);
          } else g.compute = round(g.compute + ms, 4);
        }
      }
    } finally {
      this.resolving = false;
    }
  }

  private summarize(frames: BrowserBenchFrame[]) {
    const interval = frames.map((f) => f.interval);
    const sections: Record<string, ReturnType<typeof stat>> = {};
    for (const [label] of SECTIONS)
      sections[label] = stat(frames.map((f) => f.sections[label] ?? 0));
    // The parts the run timed, and what of `render` neither a section nor a call names.
    const parts: Record<string, ReturnType<typeof stat>> = {};
    for (const [label] of PARTS)
      if (frames.some((f) => f.parts && label in f.parts))
        parts[label] = stat(frames.map((f) => f.parts?.[label] ?? 0));
    const sum = (r: Record<string, number>, keep: (k: string) => boolean) =>
      Object.entries(r).reduce((a, [k, v]) => (keep(k) ? a + v : a), 0);
    const unnamed = parts.render
      ? stat(
          frames.map(
            (f) =>
              (f.parts?.render ?? 0) -
              sum(f.sections, () => true) -
              sum(f.parts ?? {}, (k) => k !== 'render' && !k.includes('.')),
          ),
        )
      : null;
    const timed = frames.filter((f) => f.gpu);
    const passes: Record<string, number[]> = {};
    for (const f of timed)
      for (const [k, v] of Object.entries(f.gpu!.passes)) (passes[k] ??= []).push(v);
    return {
      frames: frames.length,
      interval: stat(interval),
      fps: round(frames.length / Math.max(1e-3, (frames.at(-1)?.t ?? 0) - (frames[0]?.t ?? 0)), 1),
      over33: interval.filter((x) => x > 1000 / 30).length,
      over50: interval.filter((x) => x > 50).length,
      cpu: stat(frames.map((f) => f.cpu)),
      sections,
      parts,
      unnamed,
      writes: frames.some((f) => f.writes)
        ? {
            buffers: stat(frames.map((f) => f.writes?.buffers ?? 0)),
            bufferBytes: stat(frames.map((f) => f.writes?.bufferBytes ?? 0)),
            textures: stat(frames.map((f) => f.writes?.textures ?? 0)),
            sizes: writeSizes(this.writeSizes, frames.length),
          }
        : null,
      builds: stat(frames.map((f) => f.builds ?? 0)),
      gpu: timed.length
        ? {
            frames: timed.length,
            render: stat(timed.map((f) => f.gpu!.render)),
            compute: stat(timed.map((f) => f.gpu!.compute)),
            passes: Object.fromEntries(
              Object.entries(passes)
                .map(([k, v]) => [k, stat(v)] as const)
                .sort((a, b) => b[1].mean - a[1].mean),
            ),
          }
        : null,
      calls: stat(frames.map((f) => f.calls)),
      triangles: stat(frames.map((f) => f.triangles)),
      terrain: summarizeTerrain(frames),
      treesMax: Math.max(0, ...frames.map((f) => f.trees)),
      treeTriangles: stat(frames.map((f) => f.treeTriangles ?? 0)),
      gpuBytesMax: Math.max(0, ...frames.map((f) => f.gpuBytes)),
      heapBytesMax: Math.max(0, ...frames.map((f) => f.heapBytes)),
      moved: moved(frames),
    };
  }

  /** The results as a Markdown table, one row per path. */
  table(): string {
    const rows = this.results.map((r) => {
      const s = r.summary as ReturnType<BrowserBench['summarize']>;
      const g = s.gpu;
      return (
        `| ${String(r.path)} | ${s.frames} | ${s.interval.p50} | ${s.interval.p95} | ${s.interval.p99} | ${s.interval.max} | ` +
        `${s.over33} | ${s.cpu.p50} / ${s.cpu.p95} | ${g ? `${g.render.p50} / ${g.render.p95}` : '—'} | ` +
        `${s.calls.p50} / ${s.calls.max} | ${(s.triangles.p50 / 1e6).toFixed(2)} M | ${s.terrain.generated} | ` +
        `${s.terrain.waitingFrames} | ${(s.gpuBytesMax / 2 ** 20).toFixed(0)} MiB | ${s.moved.toFixed(0)} m |`
      );
    });
    return [
      '| path | frames | p50 ms | p95 | p99 | max | > 33 ms | CPU p50 / p95 | GPU p50 / p95 | calls p50 / max | triangles p50 | tiles made | frames waiting | GPU memory | eye moved |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
      ...rows,
      // The interest metric's table, when a path has it (WP-2.61).
      ...(this.results.some((r) => r.interest)
        ? [
            '',
            ...INTEREST_TABLE_HEAD,
            ...this.results.map((r) =>
              interestRow(String(r.path), (r.interest as BenchInterest | null) ?? null),
            ),
          ]
        : []),
    ].join('\n');
  }

  private show(): void {
    if (this.status === this.shownStatus && !this.done) return;
    this.shownStatus = this.status;
    const head = `Benchmark on ${adapterLine(this.adapter)} (${this.timestamps ? 'GPU timestamps' : 'no GPU timestamps'}${this.off ? `, off: ${this.off}` : ''}${this.trials ? `, try: ${this.trials}` : ''}): ${this.status}`;
    if (!this.done) {
      this.panel.textContent = head;
      return;
    }
    this.panel.textContent = '';
    const title = document.createElement('div');
    title.textContent = head;
    const pre = document.createElement('pre');
    pre.style.margin = '6px 0';
    pre.textContent = this.table();
    const save = document.createElement('button');
    save.textContent = 'Save results (JSON)';
    save.onclick = () => {
      const blob = new Blob([JSON.stringify(this.results) + '\n'], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      // Date and time, so a second run's file does not take the first one's name.
      a.download = `bench-browser-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    this.panel.append(title, pre, save);
  }
}

/** How far the eye went over a run (m): the sum of its steps between recorded frames. */
export function moved(frames: readonly Pick<BrowserBenchFrame, 'eye'>[]): number {
  let sum = 0;
  for (let k = 1; k < frames.length; k++) {
    const a = frames[k - 1]!.eye;
    const b = frames[k]!.eye;
    if (a && b) sum += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return round(sum, 1);
}
