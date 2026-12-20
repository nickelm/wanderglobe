/**
 * The grass carpet's flicker (WP-2.79): flies a stretch of a benchmark path (the walk by
 * default) through the world view as the app draws it, frame by frame on the simulated clock,
 * and records per frame the carpet's sync with the GPU (`GrassLayer.stats`: `lag`, the meters
 * between the anchor the meshes are placed at and the anchor of the nodes on the GPU, and
 * `bare`, 1 while the shells' mesh has no positions), the field's pending nodes, and the
 * texture of the near ground in the frame (the mean absolute difference of neighboring pixels'
 * luminance in the frame's lower third, where the carpet is: it drops when blades vanish).
 * Writes tools/out/<OUT_DIR>/flicker-<tag>.csv and a plot, flicker-<tag>.svg.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/grassFlicker.preview.ts
 *
 * Env: PATH_NAME (walk), FROM (s into the path, 0), SECONDS (30), STEP (1/30), W and H
 * (320 × 176; W a multiple of 64), PIXELS (0: no readback, the sync counters alone, fast),
 * WARMUP (most frames to settle, 600), TAG (before), OUT_DIR (wp279).
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { sceneIdle } from '../src/app/bench/benchStats';
import { pathDuration, poseAt } from '../src/app/bench/path';
import type { BenchPath } from '../src/app/bench/path';
import { testGpu } from '../tests/gpu/device';
import { benchScene, benchTime } from './benchScene';

const env = process.env;

interface FlickerFrame {
  t: number;
  lag: number;
  bare: number;
  pending: number;
  texture: number;
}

/** The mean absolute luminance step between neighbors in rows [y0, height). */
function texture(rgb: Uint8Array, width: number, height: number, y0: number): number {
  const lum = (k: number) => 0.2126 * rgb[k]! + 0.7152 * rgb[k + 1]! + 0.0722 * rgb[k + 2]!;
  let sum = 0;
  let n = 0;
  for (let y = y0; y < height - 1; y++)
    for (let x = 0; x < width - 1; x++) {
      const k = (y * width + x) * 3;
      const l = lum(k);
      sum += Math.abs(l - lum(k + 3)) + Math.abs(l - lum(k + width * 3));
      n += 2;
    }
  return n ? sum / n : 0;
}

/** A plot of the frames: texture (line), lag (bars, right axis), bare frames (marks). */
function plot(frames: FlickerFrame[], title: string): string {
  const W = 900;
  const H = 300;
  const m = { l: 50, r: 50, t: 30, b: 40 };
  const t0 = frames[0]?.t ?? 0;
  const t1 = frames.at(-1)?.t ?? 1;
  const tmax = Math.max(...frames.map((f) => f.texture), 1);
  const lmax = Math.max(...frames.map((f) => f.lag), 4);
  const x = (t: number) => m.l + ((t - t0) / Math.max(t1 - t0, 1e-6)) * (W - m.l - m.r);
  const yT = (v: number) => H - m.b - (v / tmax) * (H - m.t - m.b);
  const yL = (v: number) => H - m.b - (v / lmax) * (H - m.t - m.b);
  const line = frames.map(
    (f, i) => `${i ? 'L' : 'M'}${x(f.t).toFixed(1)},${yT(f.texture).toFixed(1)}`,
  );
  const bars = frames
    .filter((f) => f.lag > 0)
    .map(
      (f) =>
        `<rect x="${(x(f.t) - 1).toFixed(1)}" y="${yL(f.lag).toFixed(1)}" width="2" height="${(H - m.b - yL(f.lag)).toFixed(1)}" fill="#d9534f" opacity="0.6"/>`,
    );
  const bare = frames
    .filter((f) => f.bare > 0)
    .map((f) => `<circle cx="${x(f.t).toFixed(1)}" cy="${m.t - 8}" r="3" fill="#d9534f"/>`);
  const ticks: string[] = [];
  for (let t = Math.ceil(t0); t <= t1; t += 5)
    ticks.push(
      `<text x="${x(t).toFixed(1)}" y="${H - m.b + 16}" font-size="11" text-anchor="middle">${t} s</text>`,
    );
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="sans-serif">
<rect width="${W}" height="${H}" fill="#fff"/>
<text x="${m.l}" y="16" font-size="13">${title}</text>
<line x1="${m.l}" y1="${H - m.b}" x2="${W - m.r}" y2="${H - m.b}" stroke="#999"/>
${ticks.join('\n')}
${bars.join('\n')}
${bare.join('\n')}
<path d="${line.join('')}" fill="none" stroke="#2c6e49" stroke-width="1.2"/>
<text x="${m.l - 6}" y="${m.t + 10}" font-size="11" text-anchor="end">${tmax.toFixed(1)}</text>
<text x="${W - m.r + 6}" y="${m.t + 10}" font-size="11" fill="#d9534f">${lmax.toFixed(1)} m</text>
<text x="${W - m.r}" y="${H - 6}" font-size="11" text-anchor="end">green: near-ground texture; red bars: lag (m); red dots: shells bare</text>
</svg>
`;
}

it(
  'records the grass carpet per frame along a path',
  async () => {
    const gpu = await testGpu();
    if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
    const name = env.PATH_NAME ?? 'walk';
    const path = JSON.parse(
      readFileSync(join(import.meta.dirname, 'bench', 'paths', `${name}.json`), 'utf8'),
    ) as BenchPath;
    const step = Number(env.STEP ?? 1 / 30);
    const width = Number(env.W ?? 320);
    const height = Number(env.H ?? 176);
    const from = Number(env.FROM ?? 0);
    const seconds = Math.min(Number(env.SECONDS ?? 30), pathDuration(path) - from);
    const pixels = env.PIXELS !== '0';
    const tag = env.TAG ?? 'before';
    const out = join(import.meta.dirname, 'out', env.OUT_DIR ?? 'wp279');
    mkdirSync(out, { recursive: true });
    const b = await benchScene(gpu, {
      seed: path.seed,
      width,
      height,
      globalResolution: path.globalResolution,
      weather: 'fair',
    });
    const s = b.scene;
    s.cameraMode = 'observer';
    s.volumetrics.skipWarmUp();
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
    const frames: FlickerFrame[] = [];
    const count = Math.floor(seconds / step);
    for (let i = 0; i <= count; i++) {
      const t = from + i * step;
      await frame(t);
      const g = s.grass.stats;
      frames.push({
        t: Math.round(t * 1000) / 1000,
        lag: Math.round(g.lag * 100) / 100,
        bare: g.bare,
        pending: g.pending,
        texture: pixels
          ? Math.round(
              texture(await b.head.readRgb(), width, height, Math.floor((height * 2) / 3)) * 100,
            ) / 100
          : 0,
      });
      if (i % 30 === 29) console.log(`${(i * step).toFixed(1)} / ${seconds} s`);
    }
    const csv = ['t,lag,bare,pending,texture', ...frames.map((f) => Object.values(f).join(','))];
    writeFileSync(join(out, `flicker-${tag}.csv`), csv.join('\n') + '\n');
    const lagged = frames.filter((f) => f.lag > 0 || f.bare > 0);
    const title = `${name} ${from}–${from + seconds} s, ${tag}: ${lagged.length} of ${frames.length} frames out of sync`;
    writeFileSync(join(out, `flicker-${tag}.svg`), plot(frames, title));
    console.log(title);
    for (const f of lagged)
      console.log(`  ${f.t.toFixed(2)} s: lag ${f.lag} m, bare ${f.bare}, pending ${f.pending}`);
    b.dispose();
  },
  4 * 3600_000,
);
