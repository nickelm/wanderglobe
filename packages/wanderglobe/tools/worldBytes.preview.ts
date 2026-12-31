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
 * world opens with its roads. URL (the app's switches, `bigForms=0&terraces=0`), OPENS (2: the world is
 * opened that often, from the browser's cache after the first time, and each must be the first's in
 * every part), CACHE (a file: the browser's cache is read from it where it is there, and written to
 * it at the end).
 */
import { IDBFactory } from 'fake-indexeddb';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { expect, it } from 'vitest';
import { tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { encodeSeams } from '../src/world/edits/seams';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { openWorld, worldSwitches } from '../src/world/open/openWorld';
import type { OpenedWorld } from '../src/world/open/openWorld';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import type { WorldGiven } from '../src/world/graph/given';
import type { TimingPhase } from '../src/world/timingReport';
import { fingerprintOf, riverFingerprint } from '../src/world/water/fingerprint';
import { DB_NAME, WorldStore } from '../src/world/worldStore';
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
  const forms = w.synth.bigForms;
  if (forms) out.forms = fingerprintOf(plain([forms.countries, forms.forms]));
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

const asked = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/** The records of the browser's cache by store, and back into a new one. */
async function cacheOf(factory: IDBFactory): Promise<Record<string, unknown[]>> {
  const db = await asked(factory.open(DB_NAME));
  const out: Record<string, unknown[]> = {};
  for (const name of [...db.objectStoreNames])
    out[name] = (await asked(db.transaction(name).objectStore(name).getAll())) as unknown[];
  db.close();
  return out;
}

async function cacheWith(records: Record<string, unknown[]>): Promise<IDBFactory> {
  const factory = new IDBFactory();
  const opening = factory.open(DB_NAME, 9);
  opening.onupgradeneeded = () => {
    for (const name of Object.keys(records))
      opening.result.createObjectStore(name, { keyPath: 'key' });
  };
  const db = await asked(opening);
  for (const [name, all] of Object.entries(records))
    for (const v of all) await asked(db.transaction(name, 'readwrite').objectStore(name).put(v));
  db.close();
  return factory;
}

/** The bytes of a record's arrays and buffers. */
function bytesOf(v: unknown): number {
  if (ArrayBuffer.isView(v) || v instanceof ArrayBuffer) return v.byteLength;
  if (typeof v !== 'object' || v === null) return 8;
  return Object.values(v).reduce<number>((s, x) => s + bytesOf(x), 0);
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
  const factory =
    env.CACHE && existsSync(env.CACHE)
      ? await cacheWith(deserialize(readFileSync(env.CACHE)) as Record<string, unknown[]>)
      : new IDBFactory();
  const url = new URLSearchParams(env.URL ?? '');
  const switches = {
    ...worldSwitches((k) => url.get(k)),
    alignWorkers: env.WORKERS ? Number(env.WORKERS) : null,
  };
  const open = (): ReturnType<typeof openWorld> =>
    openWorld({
      params: { ...DEFAULT_PLANET_PARAMS, seed },
      resolution: Number(env.TECT ?? 128),
      globalResolution: Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
      gpu,
      store: new WorldStore(factory),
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
      switches,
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
  const world = await open();
  mark('end');
  const status = readFileSync('/proc/self/status', 'utf8');
  const peakMiB = Number(/VmHWM:\s+(\d+)/.exec(status)?.[1] ?? 0) / 1024;
  const parts = partsOf(world!);
  /** Later openings of the same world from the cache: what differs from the first. */
  const again: {
    differ: string[];
    fromCache: boolean;
    kernels: typeof watched.kernels;
    text: string;
  }[] = [];
  const first = { gpu: { ...watched.gpu }, tiles: structuredClone(watched.tiles) };
  const built = { phases, text, steps: [...steps], kernels: [...watched.kernels] };
  for (let k = 1; k < Number(env.OPENS ?? 1); k++) {
    // The ground is packed and written beside the build.
    for (let i = 0; i < 60 && !(await cacheOf(factory)).grounds?.length; i++)
      await new Promise((r) => setTimeout(r, 5000));
    await new Promise((r) => setTimeout(r, Number(env.WAIT_MS ?? 5000)));
    const from = watched.kernels.length;
    const w = await open();
    const now = partsOf(w!);
    again.push({
      differ: [...new Set([...Object.keys(parts), ...Object.keys(now)])].filter(
        (p) => parts[p] !== now[p] && !p.startsWith('coarse.'),
      ),
      fromCache: w!.fromCache,
      kernels: watched.kernels.slice(from).filter((q) => q.chars > 5000),
      text,
    });
    console.log(`opened again:\n${text}`);
  }
  worldgen.dispose();
  const cache = await cacheOf(factory);
  if (env.CACHE) writeFileSync(env.CACHE, serialize(cache));
  const stored = Object.fromEntries(
    Object.entries(cache).map(([name, all]) => [name, all.map((v) => bytesOf(v) / 1e6)]),
  );
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'bytes');
  mkdirSync(out, { recursive: true });
  const file = join(out, `${seed}${env.TAG ? `-${env.TAG}` : ''}.json`);
  const report = {
    seed,
    parts,
    ...first,
    kernels: built.kernels,
    steps: built.steps,
    peakMiB,
    phases: built.phases,
    stored,
    again,
  };
  writeFileSync(file, JSON.stringify(report, null, 1));
  console.log(built.text);
  console.log(JSON.stringify({ ...first, peakMiB, stored }, null, 1));
  console.log(`${Object.keys(parts).length} parts, all: ${fingerprintOf(parts)}; ${file}`);
  for (const { differ, kernels } of again)
    console.log(`again: ${JSON.stringify({ differ, kernels })}`);
  expect(again.map((a) => [a.fromCache, a.differ])).toEqual(again.map(() => [true, []]));
  if (env.AGAINST) {
    const { parts: was } = JSON.parse(readFileSync(env.AGAINST, 'utf8')) as typeof report;
    const differ = [...new Set([...Object.keys(was), ...Object.keys(parts)])].filter(
      (k) => was[k] !== parts[k] && !COUNTS.has(k),
    );
    console.log(differ.length ? `differ: ${differ.join(', ')}` : 'every part is the same');
    expect(differ).toEqual([]);
  }
}, 7_200_000);
