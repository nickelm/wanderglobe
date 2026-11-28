/**
 * The terrain benchmark's headless runner (P-017, WP-1.11a): flies each camera path of
 * tools/bench/paths/ through the world view as the app draws it (tools/benchScene.ts) and
 * records, per frame, the CPU time of the scene's sections, the GPU wait, the draw calls and
 * triangles, the terrain's tile streaming and the memory. Writes the frames and a summary to
 * tools/out/bench-<path>-<date>.json and prints a table.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/terrainBench.preview.ts
 *
 * Env: PATHS (walk,summit,gorge,glide), STEP (the simulated frame, s; 1/30), W and H
 * (1280×704; W a multiple of 64), WEATHER (fair), HOUR (local hour at the path's start, 11),
 * WARMUP (most frames to settle before the path, 900), OUT (tools/out), TAG (added to the
 * file names), SHOTS (n: also saves n frames spread over each path, the first and the last
 * among them, as bench-<path>-<date>-<t>s.png, read back after the frame's measurement),
 * CHECKS (1: the image checks of tools/bench/imageChecks.ts, coplanarity, cracks and pops, on
 * every CHECK_EVERY-th frame (1), outside the measured time; each check's worst frame is saved
 * as bench-<path>-<date>-<check>.png), CHECK_CONTROL (1: on the first checked frame, controls
 * each check must fail: the tiles against themselves, and the nearest tile hidden), CANOPY_RANGE
 * and CANOPY_FADE (m: the canopy shell's range and fade, 12,000 and 3,000 in the app; a short
 * range brings the shell's fade band into view for the coplanarity check).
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
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { GENERATOR_VERSION } from '../src/world/worldStore';
import { testGpu } from '../tests/gpu/device';
import type { BenchPath } from './bench/path';
import { pathDuration, poseAt } from './bench/path';
import { benchScene, benchTime } from './benchScene';
import type { CheckFrame } from './bench/imageChecks';
import { ImageChecks } from './bench/imageChecks';
import { encodePng } from './png';
import type { BenchScene } from './benchScene';

const env = process.env;

/** One measured frame. Times are milliseconds of wall clock. */
interface BenchFrame {
  t: number;
  /** `scene.render`, all of it (CPU: the work is recorded and submitted, not waited for). */
  cpu: number;
  /** Waiting for the GPU to finish the frame after submitting it. */
  gpuWait: number;
  sections: Record<string, number>;
  calls: number;
  triangles: number;
  terrain: {
    drawn: number;
    visited: number;
    meshes: number;
    dataTiles: number;
    pending: number;
    waiting: number;
    deepest: number;
    /** Tiles synthesized during this frame (between the previous frame and this one). */
    generated: number;
  };
  trees: number;
  coverPending: number;
  cityPending: number;
  /** GPU memory three.js accounts for (bytes). */
  gpuBytes: number;
  /** Node's heap (bytes). */
  heapBytes: number;
  /** The image checks, on the frames they ran on. */
  checks?: CheckFrame;
}

const SECTIONS: [string, (s: BenchScene['scene']) => object, string][] = [
  ['terrain', (s) => s.terrain, 'update'],
  ['forest', (s) => s.forest, 'update'],
  ['cover', (s) => s.groundCover, 'update'],
  ['structures', (s) => s.structures, 'update'],
  ['cities', (s) => s.cities, 'update'],
  ['props', (s) => s.props, 'update'],
  ['bridges', (s) => s.bridges, 'update'],
  ['shadows', (s) => s.shadows, 'update'],
  ['volumetrics', (s) => s.volumetrics, 'update'],
  ['draw', (s) => s, 'draw'],
];

/** Wraps `obj[name]` so each call adds its wall time to `acc[label]`. */
function timeMethod(obj: object, name: string, label: string, acc: Record<string, number>) {
  const o = obj as Record<string, (...args: unknown[]) => unknown>;
  const f = o[name]!.bind(obj);
  o[name] = (...args: unknown[]) => {
    const t0 = performance.now();
    try {
      return f(...args);
    } finally {
      acc[label] = (acc[label] ?? 0) + performance.now() - t0;
    }
  };
}

const quantile = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!;
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d;
const stat = (xs: number[]) => ({
  mean: round(mean(xs)),
  p50: round(quantile(xs, 0.5)),
  p95: round(quantile(xs, 0.95)),
  p99: round(quantile(xs, 0.99)),
  max: round(Math.max(0, ...xs)),
});

function summarize(frames: BenchFrame[]) {
  const total = frames.map((f) => f.cpu + f.gpuWait);
  const sections: Record<string, ReturnType<typeof stat>> = {};
  for (const [label] of SECTIONS) sections[label] = stat(frames.map((f) => f.sections[label] ?? 0));
  const terrainMax = (k: keyof BenchFrame['terrain']) =>
    Math.max(0, ...frames.map((f) => f.terrain[k]));
  return {
    frames: frames.length,
    cpu: stat(frames.map((f) => f.cpu)),
    gpuWait: stat(frames.map((f) => f.gpuWait)),
    frame: stat(total),
    over33: total.filter((x) => x > 1000 / 30).length,
    over50: total.filter((x) => x > 50).length,
    sections,
    calls: stat(frames.map((f) => f.calls)),
    triangles: stat(frames.map((f) => f.triangles)),
    terrain: {
      drawnMax: terrainMax('drawn'),
      visitedMax: terrainMax('visited'),
      meshesMax: terrainMax('meshes'),
      dataTilesMax: terrainMax('dataTiles'),
      pendingMax: terrainMax('pending'),
      deepestMax: terrainMax('deepest'),
      generated: frames.reduce((a, f) => a + f.terrain.generated, 0),
      /** Frames in which the view wanted tiles it had no data for: detail arriving late. */
      waitingFrames: frames.filter((f) => f.terrain.waiting > 0).length,
      waitingMax: terrainMax('waiting'),
    },
    treesMax: Math.max(0, ...frames.map((f) => f.trees)),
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
    const hour = Number(env.HOUR ?? 11);
    const out = env.OUT ?? join(import.meta.dirname, 'out');
    mkdirSync(out, { recursive: true });
    const info = (gpu.device as GPUDevice & { adapterInfo?: GPUAdapterInfo }).adapterInfo;
    const adapter = [info?.vendor, info?.architecture, info?.device, info?.description]
      .filter(Boolean)
      .join(' ');
    const machine = {
      adapter: adapter || 'unknown',
      software: /llvmpipe|lavapipe|swiftshader/i.test(adapter),
      node: process.version,
      platform: `${process.platform} ${process.arch}`,
      commit: shell('git rev-parse --short HEAD'),
      dirty: shell('git status --porcelain') !== '',
    };
    console.log(`adapter: ${machine.adapter}${machine.software ? ' (software)' : ''}`);
    const date = new Date().toISOString().slice(0, 10);
    const rows: string[] = [];

    for (const name of names) {
      const path = JSON.parse(
        readFileSync(join(import.meta.dirname, 'bench', 'paths', `${name}.json`), 'utf8'),
      ) as BenchPath;
      if (path.generatorVersion !== GENERATOR_VERSION)
        console.warn(
          `${name}: laid out on generator ${path.generatorVersion}, the world is ${GENERATOR_VERSION}; ` +
            'run tools/bench.paths.preview.ts again so the path still meets what it was aimed at',
        );
      const b = await benchScene(gpu, {
        seed: path.seed,
        width,
        height,
        globalResolution: path.globalResolution,
        weather: (env.WEATHER as never) ?? 'fair',
      });
      const s = b.scene;
      s.cameraMode = 'observer';
      // The canopy shell's range and fade (m): to bring its fade band, where it flattens onto
      // the ground (P-017), into the coplanarity check's view.
      if (env.CANOPY_RANGE) s.terrain.canopy.range.value = Number(env.CANOPY_RANGE);
      if (env.CANOPY_FADE) s.terrain.canopy.fade.value = Number(env.CANOPY_FADE);
      s.volumetrics.skipWarmUp();
      b.head.renderer.info.autoReset = false;
      const acc: Record<string, number> = {};
      for (const [label, of, method] of SECTIONS) timeMethod(of(s), method, label, acc);
      const t0 = benchTime(b, path.keys[0]!.lon, hour);
      const place = (t: number) => {
        const p = poseAt(path, t);
        s.observer.place(p.dir, p.heading, p.pitch, p.height);
        b.setTime(t0 + t);
      };
      const yieldToTasks = () => new Promise<void>((r) => setImmediate(r));
      const checks = env.CHECKS === '1' ? new ImageChecks(b.head.renderer, width, height) : null;
      const checkEvery = Math.max(1, Number(env.CHECK_EVERY ?? 1));
      let controlled = false;
      const frame = async (t: number, check = false) => {
        if (check && checks) {
          // The previous frame's tiles for this frame's camera (the pop check's first picture).
          place(t);
          await checks.before(s, s.observer.eye);
          await gpu.finish();
        }
        for (const k of Object.keys(acc)) acc[k] = 0;
        b.head.renderer.info.reset();
        const generated = s.terrain.stats.generated;
        place(t);
        const c0 = performance.now();
        s.render(step);
        const c1 = performance.now();
        await gpu.finish();
        const c2 = performance.now();
        const ts = s.terrain.stats;
        const r = b.head.renderer.info.render;
        const calls = r.drawCalls;
        const triangles = r.triangles;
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
        // Tile and plan results resolve in tasks of their own: let them land between frames.
        await yieldToTasks();
        return {
          t: round(t, 3),
          cpu: round(c1 - c0, 3),
          gpuWait: round(c2 - c1, 3),
          sections: Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, round(v, 3)])),
          calls,
          triangles,
          terrain: {
            drawn: ts.drawn,
            visited: ts.visited,
            meshes: ts.meshes,
            dataTiles: ts.dataTiles,
            pending: ts.pending,
            waiting: ts.waiting,
            deepest: ts.deepest,
            generated: ts.generated - generated,
          },
          trees: s.forest.stats.instances,
          coverPending: s.groundCover.stats.pending,
          cityPending: s.cities.stats.pending,
          gpuBytes: b.head.renderer.info.memory.total ?? 0,
          heapBytes: process.memoryUsage().heapUsed,
          checks: checked,
        } satisfies BenchFrame;
      };

      // Settle at the first pose: shaders compile, the cache fills.
      const w0 = performance.now();
      let settled = 0;
      let warm = 0;
      for (; warm < warmup && settled < 3; warm++) {
        const f = await frame(0);
        const idle =
          f.terrain.pending === 0 &&
          f.terrain.waiting === 0 &&
          s.forest.stats.pending === 0 &&
          f.coverPending === 0 &&
          f.cityPending === 0 &&
          s.structures.stats.pending === 0;
        settled = idle ? settled + 1 : 0;
      }
      const warmSeconds = (performance.now() - w0) / 1000;
      console.log(
        `${name}: settled in ${warm} frames, ${warmSeconds.toFixed(1)} s${settled < 3 ? ' (not idle: WARMUP reached)' : ''}`,
      );

      const frames: BenchFrame[] = [];
      const duration = pathDuration(path);
      const r0 = performance.now();
      const count = Math.floor(duration / step + 1e-9) + 1;
      const shots = Math.min(count, Number(env.SHOTS ?? 0));
      const shotAt = new Set(
        Array.from({ length: shots }, (_, k) =>
          shots > 1 ? Math.round((k * (count - 1)) / (shots - 1)) : 0,
        ),
      );
      const worst = { coplanar: 0, cracks: 0, popped: 0 };
      const tagged = `${date}${env.TAG ? `-${env.TAG}` : ''}`;
      for (let i = 0; i < count; i++) {
        const f = await frame(i * step, i % checkEvery === 0);
        frames.push(f);
        if (f.checks && checks) {
          for (const k of ['coplanar', 'cracks', 'popped'] as const) {
            if (f.checks[k] <= worst[k]) continue;
            worst[k] = f.checks[k];
            const img = checks.failureImage();
            if (img)
              writeFileSync(
                join(out, `bench-${name}-${tagged}-${k}.png`),
                encodePng(width, height, img),
              );
          }
        }
        if (shotAt.has(i)) {
          const png = encodePng(width, height, await b.head.readRgb());
          const at = (i * step).toFixed(1).padStart(5, '0');
          writeFileSync(
            join(out, `bench-${name}-${date}${env.TAG ? `-${env.TAG}` : ''}-${at}s.png`),
            png,
          );
        }
        if (i % 300 === 299)
          console.log(
            `${name}: ${(i * step).toFixed(1)} / ${duration} s, ${((performance.now() - r0) / 1000).toFixed(0)} s`,
          );
      }
      const summary = summarize(frames);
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
        weather: env.WEATHER ?? 'fair',
        hour,
        machine,
        warmup: { frames: warm, seconds: round(warmSeconds, 1), settled: settled >= 3 },
        runSeconds: round((performance.now() - r0) / 1000, 1),
        summary,
        frames,
      };
      const file = join(out, `bench-${name}-${date}${env.TAG ? `-${env.TAG}` : ''}.json`);
      writeFileSync(file, JSON.stringify(result) + '\n');
      const sm = summary;
      rows.push(
        `| ${name} | ${sm.frames} | ${sm.frame.p50} | ${sm.frame.p95} | ${sm.frame.p99} | ${sm.frame.max} | ${sm.over33} | ` +
          `${sm.calls.p50} / ${sm.calls.max} | ${(sm.triangles.p50 / 1e6).toFixed(2)} / ${(sm.triangles.max / 1e6).toFixed(2)} M | ` +
          `${sm.terrain.drawnMax} | ${sm.terrain.generated} | ${sm.terrain.waitingFrames} | ${(sm.gpuBytesMax / 2 ** 20).toFixed(0)} MiB |`,
      );
      const top = Object.entries(sm.sections)
        .sort((a, b) => b[1].mean - a[1].mean)
        .map(([k, v]) => `${k} ${v.mean}/${v.p95}`)
        .join(', ');
      console.log(`${name}: ${file}\n${name}: sections, mean/p95 ms: ${top}`);
      if (sm.checks) console.log(`${name}: checks ${JSON.stringify(sm.checks)}`);
      checks?.dispose();
      b.dispose();
    }
    console.log(
      [
        '',
        `| path | frames | p50 ms | p95 | p99 | max | > 33 ms | calls p50 / max | triangles p50 / max | tiles drawn max | tiles made | frames waiting | GPU memory |`,
        '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
        ...rows,
      ].join('\n'),
    );
  },
  24 * 3_600_000,
);
