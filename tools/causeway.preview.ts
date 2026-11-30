/**
 * The causeway's stone facing (D-102) on a synthetic embankment: a road on a
 * 12 m fill with 1 : 1.5 banks across level grass, ray-cast on the CPU, its banks
 * colored by the terrain shader's own `masonry` (run on the GPU through Dawn)
 * and lit by a low sun. Two views → tools/out/causeway-masonry.png: near (the
 * courses and joints) and from 150 m (where they fade to their mean).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/causeway.preview.ts
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { Fn, instanceIndex, instancedArray, vec4 } from 'three/tsl';
import { hexToLinear } from '../src/render/common/models/palettes';
import { MASONRY, masonry } from '../src/render/world/infra/roadShading';
import { testGpu } from '../tests/gpu/device';
import { headlessRenderer } from '../tests/gpu/renderer';
import { toSrgb } from './modelRaster';
import { encodePng } from './png';

const W = 640;
const H = 400;
const FILL = 12;
const HALF = 4.5;
const RUN = 1.5;

/** The embankment's height (m) at z m from its centerline. */
const surface = (z: number) => Math.max(0, FILL - Math.max(0, Math.abs(z) - HALF) / RUN);

type V = [number, number, number];
const norm = (v: V): V => {
  const l = Math.hypot(...v);
  return [v[0] / l, v[1] / l, v[2] / l];
};

it('causeway masonry preview', async () => {
  const gpu = await testGpu();
  if (!gpu) return;
  const views: { eye: V; at: V; fov: number }[] = [
    { eye: [-26, 7, 34], at: [8, 5, 12], fov: 50 },
    { eye: [-120, 30, 130], at: [10, 4, 0], fov: 40 },
  ];
  const img = new Uint8Array(W * views.length * H * 3);
  const sun = norm([0.5, 0.55, 0.65]);
  for (const [vi, v] of views.entries()) {
    const f = norm([v.at[0] - v.eye[0], v.at[1] - v.eye[1], v.at[2] - v.eye[2]]);
    const r = norm([f[1] * 0 - f[2] * 1, f[2] * 0 - f[0] * 0, f[0] * 1 - f[1] * 0]);
    const u: V = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const k = Math.tan((v.fov * Math.PI) / 360);
    // Per pixel: bank hits (height, along in blocks, footprint) for the GPU, and the light.
    const kind = new Uint8Array(W * H);
    const light = new Float32Array(W * H);
    const query = new Float32Array(W * H * 4);
    for (let py = 0; py < H; py++)
      for (let px = 0; px < W; px++) {
        const sx = ((px + 0.5) / W - 0.5) * 2 * k * (W / H);
        const sy = (0.5 - (py + 0.5) / H) * 2 * k;
        const d = norm([
          f[0] + r[0] * sx + u[0] * sy,
          f[1] + r[1] * sx + u[1] * sy,
          f[2] + r[2] * sx + u[2] * sy,
        ]);
        let t = 0;
        let hit = false;
        for (; t < 600; t += Math.max(0.02, t * 0.002)) {
          const y = v.eye[1] + d[1] * t;
          if (y <= surface(v.eye[2] + d[2] * t)) {
            hit = true;
            break;
          }
        }
        const i = py * W + px;
        if (!hit) continue;
        const x = v.eye[0] + d[0] * t;
        const z = v.eye[2] + d[2] * t;
        const y = surface(z);
        const a = Math.abs(z);
        const bank = a > HALF && a < HALF + FILL * RUN;
        const n: V = bank ? norm([0, RUN, Math.sign(z)]) : [0, 1, 0];
        light[i] =
          0.55 + 0.25 * n[1] + 0.8 * Math.max(0, n[0] * sun[0] + n[1] * sun[1] + n[2] * sun[2]);
        kind[i] = a <= HALF ? 1 : bank ? 2 : 3;
        query.set([y, x / MASONRY.block, (t * 2 * k) / H, 0], i * 4);
      }
    const head = await headlessRenderer(gpu.device, 64, 64);
    const inBuf = instancedArray(query, 'vec4');
    const outBuf = instancedArray(W * H, 'vec4');
    const kernel = Fn(() => {
      const q = inBuf.element(instanceIndex);
      outBuf.element(instanceIndex).assign(vec4(masonry(q.x, q.y, q.z), 1));
    })().compute(W * H);
    await head.renderer.computeAsync(kernel);
    const stone = new Float32Array(await head.renderer.getArrayBufferAsync(outBuf.value));
    head.dispose();
    const road = hexToLinear('#B4AA96');
    const grass = hexToLinear('#7A8C4A');
    const sky = [0xc9, 0xd8, 0xe3];
    for (let py = 0; py < H; py++)
      for (let px = 0; px < W; px++) {
        const i = py * W + px;
        const o = (py * W * views.length + vi * W + px) * 3;
        if (!kind[i]) {
          img.set(sky, o);
          continue;
        }
        const c =
          kind[i] === 2
            ? [stone[i * 4]!, stone[i * 4 + 1]!, stone[i * 4 + 2]!]
            : kind[i] === 1
              ? road
              : grass;
        for (let ch = 0; ch < 3; ch++) img[o + ch] = toSrgb(c[ch]! * light[i]!);
      }
  }
  const out = join(import.meta.dirname, 'out');
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'causeway-masonry.png'), encodePng(W * views.length, H, img));
}, 600_000);
