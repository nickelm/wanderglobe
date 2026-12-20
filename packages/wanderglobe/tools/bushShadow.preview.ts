/**
 * The bushes' shadow jump (WP-2.80, D-369): flies a stretch of a benchmark path (the walk by
 * default) through the world view as the app draws it, frame by frame on the simulated clock,
 * and records per frame how far the objects' shadow pass drew each kind of caster from where
 * it stands this frame (`ObjectShadow.stats.stale`, m: the caster's world matrix against its
 * position and its parents'), and whether the ground cover re-anchored its instances that frame
 * (its refill, every 6 m or on a turn) and by how far. Writes
 * tools/out/<OUT_DIR>/shadow-<tag>.csv and prints the frames with a caster more than 0.5 m off.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/bushShadow.preview.ts
 *
 * Env: PATH_NAME (walk), FROM (s into the path, 0), SECONDS (20), STEP (1/30), W and H
 * (256 × 144), WARMUP (most frames to settle, 600), TAG (after), OFF (layers off, as the
 * benchmarks: `shadowSync` the pass as before WP-2.80; `bushLook,tuftSway` WP-2.79's bushes and
 * sway as before it), OUT_DIR (wp280).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { sceneIdle, switchOff } from '../src/app/bench/benchStats';
import { pathDuration, poseAt } from '../src/app/bench/path';
import type { BenchPath } from '../src/app/bench/path';
import { Vec3d } from '../src/core/vec3d';
import { SHADOW_CASTERS } from '../src/render/world/lighting/objectShadow';
import { testGpu } from '../tests/gpu/device';
import { benchScene, benchTime } from './benchScene';

const env = process.env;

it(
  'records how far the shadow pass draws each caster from its place, per frame',
  async () => {
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
    const name = env.PATH_NAME ?? 'walk';
    const path = JSON.parse(
      readFileSync(join(import.meta.dirname, 'bench', 'paths', `${name}.json`), 'utf8'),
    ) as BenchPath;
    const step = Number(env.STEP ?? 1 / 30);
    const from = Number(env.FROM ?? 0);
    const seconds = Math.min(Number(env.SECONDS ?? 20), pathDuration(path) - from);
    const tag = env.TAG ?? 'after';
    const out = join(import.meta.dirname, 'out', env.OUT_DIR ?? 'wp280');
    mkdirSync(out, { recursive: true });
    const b = await benchScene(gpu, {
      seed: path.seed,
      width: Number(env.W ?? 256),
      height: Number(env.H ?? 144),
      globalResolution: path.globalResolution,
      weather: 'fair',
    });
    const s = b.scene;
    s.cameraMode = 'observer';
    s.volumetrics.skipWarmUp();
    const off = switchOff(s, env.OFF);
    s.objectShadows.measure = true;
    const t0 = benchTime(b, path.keys[0]!.lon, Number(path.hour ?? 11));
    const place = (t: number) => {
      const p = poseAt(path, t);
      const floor = p.floor;
      s.observerGround = floor === null ? null : () => floor;
      s.observer.place(p.dir, p.heading, p.pitch, p.height);
      b.setTime(t0 + t);
    };
    const yieldToTasks = () => new Promise<void>((r) => setImmediate(r));
    const frame = async (t: number) => {
      place(t);
      s.render(step);
      await gpu.finish();
      await yieldToTasks();
    };
    let settled = 0;
    const warmup = Number(env.WARMUP ?? 600);
    for (let k = 0; k < warmup && settled < 3; k++) {
      await frame(from);
      settled = sceneIdle(s) ? settled + 1 : 0;
    }
    // The cover's anchor (private): where its instances are relative to.
    const anchor = (s.groundCover as unknown as { anchor: Vec3d }).anchor;
    const last = anchor.clone();
    const rows: string[] = [['t', 'refill', ...SHADOW_CASTERS, 'passes'].join(',')];
    const jumps: string[] = [];
    let refills = 0;
    let off05 = 0;
    const count = Math.floor(seconds / step);
    for (let i = 0; i <= count; i++) {
      const t = from + i * step;
      await frame(t);
      const refill = anchor.distanceTo(last);
      last.copy(anchor);
      if (refill > 0) refills++;
      const st = s.objectShadows.stats;
      const stale = SHADOW_CASTERS.map((k) => Math.round(st.stale[k] * 1000) / 1000);
      rows.push([t.toFixed(3), refill.toFixed(3), ...stale, st.passes].join(','));
      if (st.stale.cover > 0.5 || st.stale.trees > 0.5) {
        off05++;
        jumps.push(
          `  ${t.toFixed(2)} s: cover ${st.stale.cover.toFixed(2)} m, trees ${st.stale.trees.toFixed(2)} m, refill ${refill.toFixed(2)} m`,
        );
      }
    }
    writeFileSync(join(out, `shadow-${tag}.csv`), rows.join('\n') + '\n');
    const max = (k: number) =>
      Math.max(...rows.slice(1).map((r) => Number(r.split(',')[k]))).toFixed(2);
    const title = `${name} ${from}–${from + seconds} s, ${tag}${off.length ? ` (off: ${off.join(', ')})` : ''}: ${off05} of ${count + 1} frames with a caster drawn over 0.5 m off; ${refills} refills of the cover; largest offset cover ${max(5)} m, trees ${max(2)} m`;
    console.log(title);
    for (const j of jumps) console.log(j);
    writeFileSync(join(out, `shadow-${tag}.txt`), [title, ...jumps].join('\n') + '\n');
    b.dispose();
  },
  4 * 3600_000,
);
