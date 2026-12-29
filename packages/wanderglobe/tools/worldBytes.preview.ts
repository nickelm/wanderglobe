/**
 * A new world built by the app's own `openWorld`, with the fingerprint of every part of it and what
 * each stage asked of the GPU (WP-2.175): to tell that a faster generation makes the same world, and
 * to count its round trips where the time of a software GPU says little about a real one.
 *
 *   SEED=1983 OUT=tools/out/bytes npx vitest run --config vitest.tools.config.ts tools/worldBytes.preview.ts
 *
 * Env: SEED (1983), TECT (128), GRES (512), WORKERS (the app's number for this machine), OUT (the
 * folder, `tools/out/bytes`), TAG (part of the file's name), AGAINST (a file of an earlier run: the
 * parts that differ are listed and the tool fails), KERNELS (a folder for the longer kernels'
 * texts), GIVEN (what a history left, by Nornir's `tools/history/given.preview.ts`: it is handed
 * over GIVEN_MS, 15,000, after the land is there). The paths laid after the opening are left out: a
 * world opens with its roads.
 */
import { IDBFactory } from 'fake-indexeddb';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { expect, it } from 'vitest';
import { tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { encodeSeams } from '../src/world/edits/seams';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { openWorld } from '../src/world/open/openWorld';
import type { OpenedWorld } from '../src/world/open/openWorld';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { WorldGiven } from '../src/world/graph/given';
import type { TimingPhase } from '../src/world/timingReport';
import { fingerprintOf, riverFingerprint } from '../src/world/water/fingerprint';
import { WorldStore } from '../src/world/worldStore';
import { WorldgenClient } from '../src/workers/worldgenClient';
import { testGpu } from '../tests/gpu/device';
import { nodeWorkers } from './nodeWorkers';

const env = process.env;

/** Plain data out of a record that also holds functions, maps or a GPU's things. */
function plain(v: unknown, seen = new Set<object>()): unknown {
  if (typeof v === 'function' || typeof v === 'symbol') return undefined;
  if (typeof v !== 'object' || v === null || ArrayBuffer.isView(v)) return v;
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (seen.has(v)) return 'seen';
  seen.add(v);
  if (v instanceof Map) return [...v].map((e) => plain(e, seen));
  if (v instanceof Set) return [...v].map((e) => plain(e, seen));
  if (Array.isArray(v)) return v.map((e) => plain(e, seen));
  return Object.fromEntries(Object.entries(v).map(([k, e]) => [k, plain(e, seen)]));
}

/** What a build counted on its way: which lane came first, not what was made. */
const COUNTS = new Set([
  'alignments.ms',
  'alignments.tiles',
  'alignments.groundTiles',
  'global.timings',
]);

/** The fingerprint of each part of a world: what the cache stores, the plan and the terraces. */
function partsOf(w: OpenedWorld): Record<string, string> {
  const out: Record<string, string> = {};
  const each = (name: string, v: object): void => {
    for (const [k, part] of Object.entries(v)) out[`${name}.${k}`] = fingerprintOf(plain(part));
  };
  each('coarse', w.tectonic.maps);
  each('graph', w.graphWorld.graph);
  each('graph.features', w.graphWorld.graph.features);
  out['global.height'] = fingerprintOf(w.global.height);
  out['global.uplift'] = fingerprintOf(w.global.uplift);
  each('global', w.global.finish);
  out.water = w.water ? riverFingerprint(w.water) : 'none';
  out.wonders = fingerprintOf(plain(w.wonders));
  each('alignments', w.alignments ?? {});
  out.terraces = fingerprintOf(plain(w.edits.terraces));
  out.seams = fingerprintOf(new Uint8Array(encodeSeams(w.seams)));
  for (const k of COUNTS) delete out[k];
  return out;
}

/** What a kind of tile was asked for, and what it took. */
interface Asked {
  calls: number;
  tiles: number;
  /** Tiles of that kind asked for before. */
  again: number;
  ms: number;
}

/** Counts what the synthesizers and the device do. */
function watch(device: GPUDevice) {
  const gpu = { submits: 0, dispatches: 0, reads: 0, bytes: 0, kernels: 0, compileMs: 0 };
  const queue = device.queue;
  const submit = queue.submit.bind(queue);
  queue.submit = (l) => {
    gpu.submits++;
    submit(l);
  };
  const buffer = device.createBuffer.bind(device);
  device.createBuffer = (d) => {
    const b = buffer(d);
    if (d.usage & GPUBufferUsage.MAP_READ) {
      gpu.reads++;
      gpu.bytes += d.size;
    }
    return b;
  };
  const group = device.createBindGroup.bind(device);
  device.createBindGroup = (d) => {
    gpu.dispatches++;
    return group(d);
  };
  const texts = new WeakMap<object, string>();
  const module = device.createShaderModule.bind(device);
  device.createShaderModule = (d) => {
    const m = module(d);
    texts.set(m, d.code);
    return m;
  };
  /** The kernels, by what they took to compile. */
  const kernels: { ms: number; chars: number; at: number }[] = [];
  const compiled = (d: GPUComputePipelineDescriptor, t: number): void => {
    const code = texts.get(d.compute.module) ?? '';
    const ms = performance.now() - t;
    gpu.kernels++;
    gpu.compileMs += ms;
    if (env.KERNELS && code.length > 20_000)
      writeFileSync(join(env.KERNELS, `${env.SEED ?? 1983}-${kernels.length}.wgsl`), code);
    kernels.push({ ms, chars: code.length, at: t });
  };
  const compile = device.createComputePipeline.bind(device);
  device.createComputePipeline = (d) => {
    const t = performance.now();
    const p = compile(d);
    compiled(d, t);
    return p;
  };
  const later = device.createComputePipelineAsync.bind(device);
  device.createComputePipelineAsync = async (d) => {
    const t = performance.now();
    const p = await later(d);
    compiled(d, t);
    return p;
  };
  const tiles: Record<string, Asked> = {};
  const seen = new Set<string>();
  const proto = TileSynthesizer.prototype;
  const ids = new WeakMap<object, number>();
  let next = 0;
  const count = <K extends 'bare' | 'bareParts' | 'freeboardParts' | 'generate'>(name: K): void => {
    const was = proto[name] as (...a: unknown[]) => Promise<unknown>;
    proto[name] = async function (this: TileSynthesizer, ...a: unknown[]) {
      const keys = a[0] as readonly TileKey[];
      if (!ids.has(this)) ids.set(this, next++);
      const t = (tiles[name] ??= { calls: 0, tiles: 0, again: 0, ms: 0 });
      t.calls++;
      for (const k of keys) {
        const id = `${name} ${ids.get(this)} ${tileKeyString(k)}`;
        t.tiles++;
        if (seen.has(id)) t.again++;
        seen.add(id);
      }
      const t0 = performance.now();
      try {
        return await was.apply(this, a);
      } finally {
        t.ms += performance.now() - t0;
      }
    } as never;
  };
  count('bare');
  count('bareParts');
  count('freeboardParts');
  count('generate');
  return { gpu, tiles, kernels };
}

it('builds a world and fingerprints it', async (ctx) => {
  const gpu = await testGpu();
  if (!gpu) return ctx.skip();
  await nodeWorkers();
  const watched = watch(gpu.device);
  const seed = env.SEED ?? '1983';
  const worldgen = new WorldgenClient();
  let phases: readonly TimingPhase[] = [];
  let text = '';
  let told = 0;
  /** `heap`: the process, its workers and drivers (MiB); `held`: what this thread's JavaScript holds. */
  const steps: {
    step: string;
    at: number;
    gpu: typeof watched.gpu;
    heap: number;
    held: number;
  }[] = [];
  const t0 = performance.now();
  const mark = (step: string): void => {
    (globalThis as { gc?: () => void }).gc?.();
    const { rss, heapUsed, external } = process.memoryUsage();
    steps.push({
      step,
      at: performance.now() - t0,
      gpu: { ...watched.gpu },
      heap: rss / 2 ** 20,
      held: (heapUsed + external) / 2 ** 20,
    });
  };
  const world = await openWorld({
    params: { ...DEFAULT_PLANET_PARAMS, seed },
    resolution: Number(env.TECT ?? 128),
    globalResolution: Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    gpu,
    store: new WorldStore(new IDBFactory()),
    worldgen,
    // As the game opens a world: its history tells while the land lies there (P-059).
    history: env.GIVEN
      ? {
          key: 'given',
          settle: async () => {
            await new Promise((r) => setTimeout(r, Number(env.GIVEN_MS ?? 15_000)));
            return deserialize(readFileSync(env.GIVEN!)) as WorldGiven;
          },
        }
      : undefined,
    switches: { alignWorkers: env.WORKERS ? Number(env.WORKERS) : null },
    latePaths: true,
    onStep: mark,
    onProgress: (stage) => {
      if (performance.now() - told < 20_000) return;
      told = performance.now();
      console.log(`${((told - t0) / 1000).toFixed(0)} s: ${stage}`);
    },
    onTimings: (t) => {
      phases = t.phases;
      text = t.text;
    },
  });
  mark('end');
  worldgen.dispose();
  const status = readFileSync('/proc/self/status', 'utf8');
  const peakMiB = Number(/VmHWM:\s+(\d+)/.exec(status)?.[1] ?? 0) / 1024;
  const parts = partsOf(world!);
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'bytes');
  mkdirSync(out, { recursive: true });
  const file = join(out, `${seed}${env.TAG ? `-${env.TAG}` : ''}.json`);
  const report = {
    seed,
    parts,
    gpu: watched.gpu,
    tiles: watched.tiles,
    kernels: watched.kernels,
    steps,
    peakMiB,
    phases,
  };
  writeFileSync(file, JSON.stringify(report, null, 1));
  console.log(text);
  console.log(JSON.stringify({ gpu: watched.gpu, tiles: watched.tiles, peakMiB }, null, 1));
  console.log(`${Object.keys(parts).length} parts, all: ${fingerprintOf(parts)}; ${file}`);
  if (env.AGAINST) {
    const { parts: was } = JSON.parse(readFileSync(env.AGAINST, 'utf8')) as typeof report;
    const differ = [...new Set([...Object.keys(was), ...Object.keys(parts)])].filter(
      (k) => was[k] !== parts[k] && !COUNTS.has(k),
    );
    console.log(differ.length ? `differ: ${differ.join(', ')}` : 'every part is the same');
    expect(differ).toEqual([]);
  }
}, 7_200_000);
