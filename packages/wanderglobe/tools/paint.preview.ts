/**
 * The painted kit (WP-2.43a): swatches and a lit sample slope per material, on the CPU, so the
 * kit is judged without a world or a GPU.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/paint.preview.ts
 *
 * Env: OUT (tools/out/wp243), SIZE (texels, PAINT_SIZE).
 *
 * Output: OUT/paint-kit.png, a row per material: `tile` the albedo over the material's usual
 * ground color, the whole tile; `repeat` three by three tiles, to judge the repeat; `detail` a
 * quarter of the tile at one texel per pixel; `normal` the relief's gradient as a normal map;
 * `slope` a lit sample slope (flat in front, rising to about 60 degrees at the back, the sun low
 * from the left) with the texture projected from above and from the side, as the ground shader
 * does on steep ground. And OUT/paint-kit.txt: the time to paint and the memory.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  ALBEDO_MAX,
  PAINT_MATERIALS,
  PAINT_SIZE,
  paintKit,
  paintKitBytes,
  SLOPE_MAX,
} from '../src/workers/paintKit';
import type { PaintMaterial } from '../src/workers/paintKit';
import { encodePng } from './png';
import { composeSheet } from './sheet';

/** Each material's usual ground color (linear), as `landShading.ts` and the palette give it. */
const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hex = (h: number): [number, number, number] => [
  srgbToLinear(((h >> 16) & 255) / 255),
  srgbToLinear(((h >> 8) & 255) / 255),
  srgbToLinear((h & 255) / 255),
];
const BASE: Record<PaintMaterial, [number, number, number]> = {
  grass: hex(0x7f944f),
  dirt: [0.254, 0.175, 0.098],
  sand: hex(0xc9b48a),
  granite: [0.13, 0.12, 0.105],
  sandstone: hex(0xc4925c),
  snow: [0.82, 0.85, 0.9],
  ice: hex(0xcfe6f0),
  forest: hex(0x3b5a33),
  crop: hex(0x6e8b3d),
  stubble: hex(0xc8a85a),
  plowed: hex(0x8a6a45),
};

const toSrgb = (x: number) =>
  Math.round(
    255 * Math.min(1, Math.max(0, x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055)),
  );

/** A mip pyramid of one layer's floats (`ch` channels), box-filtered. */
function pyramid(level0: Float32Array, size: number, ch: number): Float32Array[] {
  const out = [level0];
  let s = size;
  while (s > 1) {
    const prev = out[out.length - 1]!;
    const h = s >> 1;
    const next = new Float32Array(h * h * ch);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < h; x++)
        for (let c = 0; c < ch; c++) {
          const at = (xx: number, yy: number) => prev[(yy * s + xx) * ch + c]!;
          next[(y * h + x) * ch + c] =
            (at(2 * x, 2 * y) +
              at(2 * x + 1, 2 * y) +
              at(2 * x, 2 * y + 1) +
              at(2 * x + 1, 2 * y + 1)) /
            4;
        }
    out.push(next);
    s = h;
  }
  return out;
}

/** Bilinear, wrapping, at level `lod` (rounded) of a pyramid: u, v in tiles. */
function sample(p: Float32Array[], size: number, ch: number, u: number, v: number, lod: number) {
  const l = Math.min(p.length - 1, Math.max(0, Math.round(lod)));
  const s = size >> l;
  const data = p[l]!;
  const x = u * s - 0.5;
  const y = v * s - 0.5;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const w = (i: number) => ((i % s) + s) % s;
  const out = new Array<number>(ch).fill(0);
  for (const [dx, dy, k] of [
    [0, 0, (1 - fx) * (1 - fy)],
    [1, 0, fx * (1 - fy)],
    [0, 1, (1 - fx) * fy],
    [1, 1, fx * fy],
  ] as const)
    for (let c = 0; c < ch; c++) out[c]! += data[(w(y0 + dy) * s + w(x0 + dx)) * ch + c]! * k;
  return out;
}

it('paints the kit and draws its swatches and sample slopes', () => {
  const out = process.env.OUT ?? join(import.meta.dirname, 'out', 'wp243');
  mkdirSync(out, { recursive: true });
  const size = Number(process.env.SIZE ?? PAINT_SIZE);
  const kit = paintKit(size);
  const again = paintKit(size);
  const n = size * size;
  const T = 384;
  const rows: string[] = [];
  const tiles: Uint8Array[][] = [];
  const report: string[] = [
    `painted kit: ${PAINT_MATERIALS.length} materials of ${size} x ${size} texels`,
    `paint time: ${kit.ms.toFixed(0)} ms (second run ${again.ms.toFixed(0)} ms), on this machine's CPU, one thread`,
    `GPU memory with mipmaps: ${(paintKitBytes(size) / 2 ** 20).toFixed(1)} MiB (RGBA8 albedo and relief, RG8 gradient)`,
  ];
  PAINT_MATERIALS.forEach((m, layer) => {
    const base = BASE[m.name];
    // The layer's albedo (linear multipliers) and gradient (m per m) as floats.
    const alb = new Float32Array(n * 3);
    const grad = new Float32Array(n * 2);
    const mean = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < 3; c++) {
        alb[i * 3 + c] = (kit.albedo[(layer * n + i) * 4 + c]! / 255) * ALBEDO_MAX;
        mean[c]! += alb[i * 3 + c]! / n;
      }
      for (let c = 0; c < 2; c++)
        grad[i * 2 + c] = (kit.slope[(layer * n + i) * 2 + c]! / 127.5 - 1) * SLOPE_MAX;
    }
    report.push(
      `${m.name}: period ${m.period} m, texel ${((m.period / size) * 100).toFixed(2)} cm, mean albedo ${mean.map((x) => x.toFixed(3)).join(' ')}`,
    );
    const albP = pyramid(alb, size, 3);
    const gradP = pyramid(grad, size, 2);
    const img = () => new Uint8Array(T * T * 3);
    const put = (im: Uint8Array, x: number, y: number, rgb: number[]) => {
      const o = (y * T + x) * 3;
      for (let c = 0; c < 3; c++) im[o + c] = toSrgb(rgb[c]!);
    };
    // The tile, the repeat and the detail.
    const tile = img();
    const repeat = img();
    const detail = img();
    const normal = img();
    for (let y = 0; y < T; y++)
      for (let x = 0; x < T; x++) {
        const a = sample(albP, size, 3, (x + 0.5) / T, (y + 0.5) / T, Math.log2(size / T));
        put(tile, x, y, [a[0]! * base[0], a[1]! * base[1], a[2]! * base[2]]);
        const r = sample(
          albP,
          size,
          3,
          ((x + 0.5) * 3) / T,
          ((y + 0.5) * 3) / T,
          Math.log2((3 * size) / T),
        );
        put(repeat, x, y, [r[0]! * base[0], r[1]! * base[1], r[2]! * base[2]]);
        const d = sample(albP, size, 3, (x + 0.5) / size, (y + 0.5) / size, 0);
        put(detail, x, y, [d[0]! * base[0], d[1]! * base[1], d[2]! * base[2]]);
        const g = sample(gradP, size, 2, (x + 0.5) / size, (y + 0.5) / size, 0);
        const len = Math.hypot(g[0]!, g[1]!, 1);
        const o = (y * T + x) * 3;
        normal[o] = Math.round((-g[0]! / len / 2 + 0.5) * 255);
        normal[o + 1] = Math.round((-g[1]! / len / 2 + 0.5) * 255);
        normal[o + 2] = Math.round((1 / len / 2 + 0.5) * 255);
      }
    // The lit sample slope: a camera 1.7 m over flat ground looking at ground that rises in
    // front of it (height 0 to y = 6 m, then (y − 6)² / 6), lit by a low sun from the left.
    const slope = img();
    const sun = (() => {
      const v = [-0.75, -0.35, 0.55];
      const l = Math.hypot(...v);
      return v.map((x) => x / l);
    })();
    const ground = (y: number) => (y < 6 ? 0 : ((y - 6) * (y - 6)) / 6);
    const dground = (y: number) => (y < 6 ? 0 : (2 * (y - 6)) / 6);
    const fov = 1.0;
    for (let py = 0; py < T; py++)
      for (let px = 0; px < T; px++) {
        // Camera at (0, 0, 1.7), looking along +y, pitched down 8°.
        const sx = ((px + 0.5) / T - 0.5) * fov;
        const sy = (0.5 - (py + 0.5) / T) * fov;
        const pitch = -8 * (Math.PI / 180);
        let dx = sx;
        let dy = Math.cos(pitch) - sy * Math.sin(pitch);
        let dz = Math.sin(pitch) + sy * Math.cos(pitch);
        const dl = Math.hypot(dx, dy, dz);
        dx /= dl;
        dy /= dl;
        dz /= dl;
        let t = 0.05;
        let hit = false;
        for (let k = 0; k < 600 && t < 60; k++) {
          const z = 1.7 + dz * t;
          if (z <= ground(dy * t)) {
            hit = true;
            break;
          }
          t += Math.max(0.01, t * 0.01);
        }
        if (!hit) {
          put(slope, px, py, [0.45, 0.6, 0.85]);
          continue;
        }
        const X = dx * t;
        const Y = dy * t;
        const Z = ground(Y);
        // The surface's normal (y–z plane) and the projection weights, top against side.
        const s = dground(Y);
        const nl = Math.hypot(s, 1);
        const N = [0, -s / nl, 1 / nl];
        const wTop = N[2]! ** 4 / (N[2]! ** 4 + N[1]! ** 4);
        // Level of detail by the pixel's footprint on the ground (meters per texel).
        const footprint =
          ((t * fov) / T / Math.max(0.15, Math.abs(dx * N[0]! + dy * N[1]! + dz * N[2]!))) * 0.6;
        const lod = Math.log2(Math.max(1, footprint / (m.period / size)));
        const top = {
          a: sample(albP, size, 3, X / m.period, Y / m.period, lod),
          g: sample(gradP, size, 2, X / m.period, Y / m.period, lod),
        };
        const side = {
          a: sample(albP, size, 3, X / m.period, -Z / m.period, lod),
          g: sample(gradP, size, 2, X / m.period, -Z / m.period, lod),
        };
        const a = [0, 1, 2].map((c) => top.a[c]! * wTop + side.a[c]! * (1 - wTop));
        // The gradient into the world: from above along x and y, from the side along x and z.
        const gw = [
          top.g[0]! * wTop + side.g[0]! * (1 - wTop),
          top.g[1]! * wTop,
          -side.g[1]! * (1 - wTop),
        ];
        const along = gw[0]! * N[0]! + gw[1]! * N[1]! + gw[2]! * N[2]!;
        const bn = [
          N[0]! - (gw[0]! - N[0]! * along),
          N[1]! - (gw[1]! - N[1]! * along),
          N[2]! - (gw[2]! - N[2]! * along),
        ];
        const bl = Math.hypot(...bn);
        const lambert = Math.max(0, (bn[0]! * sun[0]! + bn[1]! * sun[1]! + bn[2]! * sun[2]!) / bl);
        const light = 0.3 + 1.1 * lambert;
        const haze = Math.min(1, t / 80);
        put(
          slope,
          px,
          py,
          [0, 1, 2].map((c) => a[c]! * base[c]! * light * (1 - haze) + 0.5 * haze),
        );
      }
    rows.push(m.name);
    tiles.push([tile, repeat, detail, normal, slope]);
  });
  const same =
    kit.albedo.every((b, i) => b === again.albedo[i]) &&
    kit.slope.every((b, i) => b === again.slope[i]);
  report.push(`deterministic: ${same ? 'yes' : 'NO'}`);
  const sheet = composeSheet({
    tileW: T,
    tileH: T,
    title: 'WP-2.43A PAINTED KIT',
    columns: ['TILE', 'REPEAT 3X3', 'DETAIL 1:1', 'NORMAL', 'LIT SLOPE'],
    rows: rows.map((r) => r.toUpperCase()),
    tiles,
  });
  writeFileSync(join(out, 'paint-kit.png'), encodePng(sheet.width, sheet.height, sheet.rgb));
  writeFileSync(join(out, 'paint-kit.txt'), report.join('\n') + '\n');
  console.log(report.join('\n'));
}, 600_000);
