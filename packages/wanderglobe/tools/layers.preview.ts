/**
 * The profile's layers switched off (WP-2.138, D-814): the world view as the app draws it
 * (tools/benchScene.ts) at a bench path's pose, settled with every layer as the ground profile
 * has it, then with the named layers off through `settings.layers`, then on again. At each
 * stage: the GPU memory three counts (`renderer.info.memory`, by kind), the draw calls and
 * triangles of a frame, the scene's CPU time per frame and a still. Writes the stills and a JSON
 * of the measurements to OUT.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/layers.preview.ts
 *
 * Env: PATH (walk), AT (s into the path, 0), W and H (320 × 176), WEATHER (fair), HOUR (11),
 * PATH_FILE (a path's JSON elsewhere, for PATH_NAME's), LAYERS_OFF (the layers switched off: all, or a list; `settings.layers.off`), START_OFF=1
 * (the layers off from the scene's first frame instead: what never allocates), FRAMES (frames
 * timed per stage, 20), OUT (tools/out/wp2138), TAG (in the file names).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { testGpu } from '../tests/gpu/device';
import type { BenchPath } from '../src/dev/bench/path';
import { poseAt } from '../src/dev/bench/path';
import { LAYER_NAMES } from '../src/profiles';
import { benchScene, benchTime } from './benchScene';
import { encodePng } from './png';

const env = process.env;

it('switches the profile layers off and measures what they held', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const width = Number(env.W ?? 320);
  const height = Number(env.H ?? 176);
  const frames = Number(env.FRAMES ?? 20);
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp2138');
  mkdirSync(out, { recursive: true });
  const name = env.PATH_NAME ?? env.BENCH_PATH ?? 'walk';
  const path = JSON.parse(
    readFileSync(
      env.PATH_FILE ?? join(import.meta.dirname, 'bench', 'paths', `${name}.json`),
      'utf8',
    ),
  ) as BenchPath;
  let at = Number(env.AT ?? 0);
  const tag = env.TAG ? `-${env.TAG}` : '';
  const b = await benchScene(gpu, {
    seed: path.seed,
    width,
    height,
    globalResolution: path.globalResolution,
    weather: (env.WEATHER as never) ?? 'fair',
  });
  const s = b.scene;
  s.cameraMode = 'observer';
  s.volumetrics.skipWarmUp();
  const renderer = b.head.renderer;
  renderer.info.autoReset = false;
  const offList = env.LAYERS_OFF ?? 'all';
  if (env.START_OFF === '1') s.settings.layers.off(offList);
  const t0 = benchTime(b, path.keys[0]!.lon, Number(env.HOUR ?? path.hour ?? 11));
  const place = () => {
    const p = poseAt(path, at);
    s.observer.place(p.dir, p.heading, p.pitch, p.height);
    b.setTime(t0 + at);
  };
  /** Renders until the terrain and the layers have nothing pending (at most `most` frames). */
  const settle = async (most = 400) => {
    let stable = 0;
    let last = '';
    for (let f = 0; f < most && stable < 3; f++) {
      place();
      s.render(1 / 30);
      await gpu.finish();
      await new Promise((r) => setTimeout(r, 2));
      const st = s.terrain.stats;
      const pending =
        st.pending +
        s.forest.stats.pending +
        s.structures.stats.pending +
        s.cities.stats.pending +
        s.groundCover.stats.pending +
        s.forestFloor.stats.pending +
        (s.bridges.stats.pending ?? 0) +
        s.fieldBoundaries.stats.pending;
      const sig = `${st.drawn}/${st.deepest}/${st.meshes}`;
      stable = pending === 0 && sig === last ? stable + 1 : 0;
      last = sig;
    }
  };
  const measure = async (stage: string) => {
    // The frame's CPU time in scene.render, averaged, and one frame's draw statistics.
    let cpu = 0;
    for (let f = 0; f < frames; f++) {
      place();
      renderer.info.reset();
      const c0 = performance.now();
      s.render(1 / 30);
      cpu += performance.now() - c0;
      await gpu.finish();
    }
    const memory = { ...renderer.info.memory } as Record<string, number>;
    const render = {
      drawCalls: renderer.info.render.drawCalls,
      triangles: renderer.info.render.triangles,
    };
    const groups = {
      grass: s.grass.group.children.length,
      cover: s.groundCover.group.children.length,
      forestFloor: s.forestFloor.group.children.length,
      trees: s.forest.group.children.length,
      buildings: s.structures.group.children.length,
      settlements: s.cities.group.children.length,
      boundaries: s.fieldBoundaries.group.children.length,
      bridges: s.bridges.group.children.length,
      tunnels: s.tunnels.group.children.length,
      openings: s.openings.group.children.length,
    };
    const visible = Object.fromEntries(
      Object.entries({
        grass: s.grass.group,
        cover: s.groundCover.group,
        forestFloor: s.forestFloor.group,
        trees: s.forest.group,
        buildings: s.structures.group,
        settlements: s.cities.group,
        boundaries: s.fieldBoundaries.group,
        bridges: s.bridges.group,
        tunnels: s.tunnels.group,
        terrain: s.terrain.group,
        clouds: s.clouds.group,
      }).map(([k, g]) => [k, g.visible]),
    );
    const png = encodePng(width, height, await b.head.readRgb());
    const file = join(out, `layers-${path.seed}-${name}-${at}s${tag}-${stage}.png`);
    writeFileSync(file, png);
    const r = {
      stage,
      cpuMs: cpu / frames,
      memory,
      render,
      groups,
      visible,
      layersOn: LAYER_NAMES.filter((n) => s.settings.layers[n].enabled),
      file,
    };
    console.log(
      `${stage}: GPU memory ${(memory.total! / 2 ** 20).toFixed(1)} MiB ` +
        `(attributes ${((memory.attributesSize ?? 0) / 2 ** 20).toFixed(1)}, ` +
        `storage ${((memory.storageAttributesSize ?? 0) / 2 ** 20).toFixed(1)}, ` +
        `index ${((memory.indexAttributesSize ?? 0) / 2 ** 20).toFixed(1)}, ` +
        `textures ${((memory.texturesSize ?? 0) / 2 ** 20).toFixed(1)}), ` +
        `${render.drawCalls} draws, ${render.triangles} triangles, ${r.cpuMs.toFixed(1)} ms CPU; ` +
        `layers on: ${r.layersOn.join(',') || 'none'}`,
    );
    return r;
  };
  const stages = [];
  await settle();
  stages.push(await measure(env.START_OFF === '1' ? 'startoff' : 'on'));
  // Walking on from there, 8 m at a time: what filling the cover's meshes takes (WP-2.231a).
  const fills: Record<'cover' | 'forestFloor', number[]> = { cover: [], forestFloor: [] };
  const start = at;
  for (let f = 0; f < 16; f++) {
    at = start + (f * 8) / 5.5;
    place();
    s.render(1 / 30);
    await gpu.finish();
    fills.cover.push(s.groundCover.stats.fillMs);
    fills.forestFloor.push(s.forestFloor.stats.fillMs);
  }
  at = start;
  for (const [k, v] of Object.entries(fills)) {
    v.sort((a, b) => a - b);
    console.log(`filling ${k}: median ${v[8]!.toFixed(2)} ms, longest ${v[15]!.toFixed(2)} ms`);
  }
  if (env.START_OFF !== '1') {
    s.settings.layers.off(offList);
    await settle();
    stages.push(await measure('off'));
    s.settings.layers.apply(
      Object.fromEntries(
        LAYER_NAMES.map((n) => [n, { enabled: n === 'terraceFaces' ? false : true }]),
      ),
    );
    await settle();
    stages.push(await measure('again'));
  }
  writeFileSync(
    join(out, `layers-${path.seed}-${name}-${at}s${tag}.json`),
    JSON.stringify({ path: name, at, width, height, off: offList, stages }, null, 1),
  );
  b.dispose();
}, 3_600_000);
