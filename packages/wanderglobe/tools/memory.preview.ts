/**
 * The world view's memory by part, standing and walking, with the real tile kernels (WP-2.153):
 *
 *   npx vitest run --config vitest.tools.config.ts tools/memory.preview.ts
 *
 * Env: PROFILE (ground, device), PATH_NAME (walk), AT (seconds along it, 0), WALK (seconds
 * walked, 20), STEP (seconds a frame, 0.5), W, H (384 × 832: a phone's CSS pixels), POOLS
 * (`slots=256,pages=96,samples=12`: other pools than the profile's), SCALE (0.34: drawn pixels per
 * CSS pixel, for a software driver; the terrain's selection counts CSS pixels), CLOUDS=1, SHOTS=0,
 * TAG, OUT (tools/out/wp2153). The last row draws one frame at the device's own pixels: FULL_W,
 * FULL_H (402 × 874) and RATIO (3, up to the profile's most); FULL=0 leaves it out.
 * tools/browser.memory.mjs counts the whole page; its tile kernel is a stand-in on a software
 * driver, so what the pools hold is read here.
 *
 * Standing, a pool too small shows as tiles still made once nothing is pending (`remade`);
 * walking, as leaves that wait. Both are printed beside what each pool holds.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { poseAt } from '../src/dev/bench/path';
import type { BenchPath } from '../src/dev/bench/path';
import { meterGpuMemory, typedArrayParts } from '../src/dev/memoryInventory';
import { DEVICE_PROFILE, GROUND_PROFILE, defineProfile } from '../src/profiles';
import { testGpu } from '../tests/gpu/device';
import { benchScene, benchTime } from './benchScene';
import { encodePng } from './png';

const env = process.env;
const MIB = 2 ** 20;
const mib = (b: number) => (b / MIB).toFixed(1).padStart(8);

it('lists the memory of a standing view and of a walk', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const base = env.PROFILE === 'device' ? DEVICE_PROFILE : GROUND_PROFILE;
  const pools = new Map((env.POOLS ?? '').split(',').map((p) => p.split('=') as [string, string]));
  const pool = (name: string, of: number) => Number(pools.get(name) ?? of);
  const m = base.budgets.memory;
  const profile = defineProfile(base, base.id, {
    budgets: {
      memory: {
        terrainSlots: pool('slots', m.terrainSlots),
        terrainPages: pool('pages', m.terrainPages),
        terrainSamples: pool('samples', m.terrainSamples),
      },
    },
  });
  const width = Number(env.W ?? 384);
  const height = Number(env.H ?? 832);
  const scale = Number(env.SCALE ?? 0.34);
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp2153');
  const tag = env.TAG ?? profile.id;
  mkdirSync(out, { recursive: true });
  const path = JSON.parse(
    readFileSync(
      join(import.meta.dirname, 'bench', 'paths', `${env.PATH_NAME ?? 'walk'}.json`),
      'utf8',
    ),
  ) as BenchPath;
  const meter = meterGpuMemory(gpu.device);
  // Rows of a readback are 256-byte aligned: a width of 64 pixels at least.
  const drawnW = Math.max(64, Math.round((width * scale) / 64) * 64);
  const drawnH = Math.round((height * drawnW) / width);
  const b = await benchScene(gpu, {
    seed: path.seed,
    width: drawnW,
    height: drawnH,
    globalResolution: path.globalResolution,
    profile,
  });
  const s = b.scene;
  b.head.renderer.setPixelRatio(drawnW / width);
  s.resize(width, height);
  if (env.CLOUDS !== '1') s.volumetrics.cloudsEnabled = false;
  // A slow machine builds as many tiles a frame as a fast one.
  s.builds.budgetMs = 10_000;
  s.cameraMode = 'observer';
  s.volumetrics.skipWarmUp();
  const t0 = benchTime(b, path.keys[0]!.lon, path.hour ?? 11);
  const at0 = Number(env.AT ?? 0);
  const frame = async (at: number, dt: number) => {
    const p = poseAt(path, at);
    s.observer.place(p.dir, p.heading, p.pitch, p.height);
    b.setTime(t0 + at);
    s.render(dt);
    await gpu.finish();
    await new Promise((r) => setTimeout(r, 2));
  };
  const settle = async (at: number, most = Number(env.FRAMES ?? 160)) => {
    let f = 0;
    for (let still = 0; f < most && still < 4; f++) {
      // Long steps: the cut splits a level only once the last one's morph is through.
      await frame(at, 0.5);
      const pending =
        s.terrain.stats.pending +
        s.terrain.stats.settling +
        s.terrain.stats.waiting +
        s.forest.stats.pending +
        s.structures.stats.pending +
        s.cities.stats.pending +
        s.groundCover.stats.pending +
        s.forestFloor.stats.pending +
        s.fieldBoundaries.stats.pending;
      still = pending === 0 ? still + 1 : 0;
    }
    return f;
  };
  const made = () => {
    const t = s.terrain.stats;
    return t.generated + t.gpuMeshes + t.detailMeshes + t.cpuMeshes;
  };
  const shot = async (name: string) => {
    if (env.SHOTS === '0') return;
    writeFileSync(
      join(out, `memory-node-${tag}-${name}.png`),
      encodePng(drawnW, drawnH, await b.head.readRgb()),
    );
  };
  /** The nodes the cut keeps, leaves and split nodes: the slots this frame cannot do without. */
  const cutNodes = () => {
    const leaves = s.terrain.lodCut.leaves().length;
    return leaves + (leaves - 6) / 3;
  };
  const results: Record<string, unknown>[] = [];
  const report = async (name: string, extra: Record<string, number>) => {
    const t = s.terrain.stats;
    const arrays = typedArrayParts({ scene: s });
    const r = {
      name,
      gpu: meter.bytes,
      gpuPeak: meter.peak,
      arrays: arrays.reduce((a, p) => a + p.bytes, 0),
      drawn: t.drawn,
      cut: cutNodes(),
      slots: t.meshes,
      pages: t.pages,
      samples: t.samples,
      dataTiles: t.dataTiles,
      deepest: t.deepest,
      ...extra,
      parts: meter.parts().slice(0, 40),
      arrayParts: arrays.slice(0, 40),
    };
    results.push(r);
    console.log(
      `${tag} ${name}: GPU ${mib(r.gpu)} MiB (most ${mib(r.gpuPeak)}), arrays ${mib(r.arrays)}; ` +
        `${t.drawn} leaves drawn to level ${t.deepest}, a cut of ${cutNodes()} in ${t.meshes} slots, ${t.pages} pages, ` +
        `${t.samples} samples, ${t.dataTiles} data tiles; ` +
        Object.entries(extra)
          .map(([k, v]) => `${k} ${v}`)
          .join(', '),
    );
    await shot(name);
  };
  const frames = await settle(at0);
  const before = made();
  for (let f = 0; f < 10; f++) await frame(at0, 1 / 30);
  await report('standing', { settled: frames, remade: made() - before });
  const walk = Number(env.WALK ?? 20);
  if (walk > 0) {
    const step = Number(env.STEP ?? 0.5);
    let waiting = 0;
    let worst = 0;
    let largest = 0;
    let least = Infinity;
    const start = made();
    let n = 0;
    for (let at = at0 + step; at <= at0 + walk + 1e-6; at += step, n++) {
      await frame(at, step);
      const t = s.terrain.stats;
      waiting += t.waiting;
      worst = Math.max(worst, t.waiting);
      largest = Math.max(largest, cutNodes());
      least = Math.min(least, t.deepest);
    }
    await report('walking', {
      frames: n,
      made: made() - start,
      waitingMean: Number((waiting / Math.max(1, n)).toFixed(2)),
      waitingMost: worst,
      largestCut: largest,
      shallowest: least,
    });
  }
  // The frame's targets at the device's own pixels, one frame of them.
  const ratio = Math.min(Number(env.RATIO ?? 3), profile.budgets.memory.pixelRatioMax);
  if (env.FULL !== '0') {
    b.head.renderer.setPixelRatio(ratio);
    s.resize(Number(env.FULL_W ?? 402), Number(env.FULL_H ?? 874));
    await frame(at0 + walk, 1 / 30);
    env.SHOTS = '0';
    await report(`at ${ratio} pixels a CSS pixel`, { ratio });
  }
  for (const p of meter.parts().slice(0, 24))
    console.log(`  ${mib(p.bytes)}  ${String(p.count).padStart(5)}  ${p.name}`);
  for (const p of typedArrayParts({ scene: s }).slice(0, 14))
    console.log(`  ${mib(p.bytes)}  arrays ${p.name}`);
  writeFileSync(join(out, `memory-node-${tag}.json`), JSON.stringify(results, null, 1));
  if (gpu.errors.length > 0) throw new Error(gpu.errors.join('\n'));
  b.dispose();
}, 3_600_000);
