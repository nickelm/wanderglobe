/**
 * The grass carpet's fixes after review (WP-2.49): contact sheets before and after, and the
 * color check. Reads renders that tools/render.preview.ts wrote with VIEWS=grassfix,painterly
 * and TREATMENTS=off,mix (render-<seed>-<view>-<treatment>.png, the wind's frames -f<k>) from
 * BEFORE and AFTER, and writes to OUT the sheets and an index (index.md).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/grassfix.preview.ts
 *
 * Env: BEFORE (tools/out/wp249b/before), AFTER (tools/out/wp249b/after2), CHECK_BEFORE and
 * CHECK_AFTER (tools/out/wp249b/check-before, check-after: the same views rendered with COVER=0),
 * OUT (tools/out/wp249b).
 *
 * **The color check**, on the renders without the ground cover (the carpet hides the cover's
 * tufts, which would count as a change of color). In each view, the carpet is where the render with the mix differs from
 * the one without by more than 6 levels in any channel. Two numbers: the carpet's mean color
 * against the ground's under it (the same pixels without grass), and the ground's mean color in
 * the band of rows just beyond the carpet's far end against the carpet's just inside it (both
 * from the render with the mix). Means are linear, reported as sRGB with the difference in
 * luma (%) and in chroma (the distance of the normalized rgb, ×1000).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { decodePng, encodePng } from './png';
import { composeSheet } from './sheet';

const env = (k: string, d: string) => process.env[k] ?? d;

interface Image {
  width: number;
  height: number;
  rgb: Uint8Array;
}

const load = (file: string): Image | null =>
  existsSync(file) ? decodePng(readFileSync(file)) : null;

const VIEWS: { seed: string; view: string; label: string; look: string }[] = [
  {
    seed: '1983',
    view: 'gf-alpine',
    label: 'ALPINE MOOR',
    look: 'the moor at 1.7 m toward the peaks: low heather in the ground’s own purple, no rows, no line where it ends',
  },
  {
    seed: '1983',
    view: 'gf-rock',
    label: 'ROCK FROM 30 M',
    look: 'the rock pavement from 30 m: bare but for a few tufts, the grass slope beside it grassed, no lines or dots where the carpet fades in',
  },
  {
    seed: '1983',
    view: 'gf-dry',
    label: 'DRY GROUND FROM 30 M',
    look: 'dry ground: sparse scrub in the ground’s color, no green carpet',
  },
  {
    seed: '1983',
    view: 'gf-snow',
    label: 'SNOW PATCHES',
    look: 'no grass through the snow, grass between the patches',
  },
  {
    seed: '1983',
    view: 'gf-farm',
    label: 'FARMLAND',
    look: 'no grass on the crop fields, pasture grassed in its own color',
  },
  {
    seed: '1983',
    view: 'pw-green',
    label: 'VILLAGE GREEN',
    look: 'the green at 1.7 m: the carpet in the green the ground draws there',
  },
  {
    seed: '1983',
    view: 'pw-meadow',
    label: 'MEADOW',
    look: 'the meadow at 1.7 m: the carpet ends in the ground without a line',
  },
  {
    seed: '7',
    view: 'pw-meadow',
    label: 'SEED 7 RED GROUND',
    look: 'dry red ground: no green carpet; sparse scrub in the ground’s color',
  },
];

/** sRGB 8-bit to linear. */
const lin = (c: number) => {
  const x = c / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
const srgb = (x: number) =>
  Math.round(255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));

type RGB = [number, number, number];

function mean(img: Image, pick: (x: number, y: number) => boolean): RGB | null {
  const s: RGB = [0, 0, 0];
  let n = 0;
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      if (!pick(x, y)) continue;
      const o = (y * img.width + x) * 3;
      for (let c = 0; c < 3; c++) s[c] += lin(img.rgb[o + c]!);
      n++;
    }
  return n > 50 ? (s.map((v) => v / n) as RGB) : null;
}

function compare(a: RGB, b: RGB): string {
  const luma = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const norm = (c: RGB) => {
    const t = c[0] + c[1] + c[2];
    return c.map((v) => v / t);
  };
  const na = norm(a);
  const nb = norm(b);
  const chroma = Math.hypot(na[0]! - nb[0]!, na[1]! - nb[1]!, na[2]! - nb[2]!) * 1000;
  const dl = (100 * (luma(a) - luma(b))) / luma(b);
  const hex = (c: RGB) => c.map((v) => srgb(v).toString(16).padStart(2, '0')).join('');
  return `#${hex(a)} vs #${hex(b)}: luma ${dl >= 0 ? '+' : ''}${dl.toFixed(1)}%, chroma ${chroma.toFixed(1)}`;
}

/** The color check of one view (see the module comment). */
function colorCheck(off: Image, mix: Image): string[] {
  const w = off.width;
  const mask = new Uint8Array(w * off.height);
  for (let k = 0; k < mask.length; k++)
    for (let c = 0; c < 3; c++)
      if (Math.abs(off.rgb[k * 3 + c]! - mix.rgb[k * 3 + c]!) > 6) mask[k] = 1;
  const carpet = mean(mix, (x, y) => mask[y * w + x] === 1);
  const under = mean(off, (x, y) => mask[y * w + x] === 1);
  const out: string[] = [];
  if (!carpet || !under) return ['no carpet in view'];
  out.push(`carpet vs the ground under it: ${compare(carpet, under)}`);
  // The carpet's far end: the highest row with a fifth of its pixels in the carpet.
  let top = -1;
  for (let y = 0; y < off.height; y++) {
    let n = 0;
    for (let x = 0; x < w; x++) n += mask[y * w + x]!;
    if (n > w / 5) {
      top = y;
      break;
    }
  }
  if (top > 12) {
    const band = 10;
    const beyond = mean(mix, (x, y) => y >= top - band && y < top && mask[y * w + x] === 0);
    const inside = mean(mix, (x, y) => y >= top && y < top + band && mask[y * w + x] === 1);
    if (beyond && inside)
      out.push(`carpet just inside its end vs the ground just beyond: ${compare(inside, beyond)}`);
  }
  return out;
}

it('lays out the grass fixes', () => {
  const before = env('BEFORE', join(import.meta.dirname, 'out', 'wp249b', 'before'));
  const after = env('AFTER', join(import.meta.dirname, 'out', 'wp249b', 'after2'));
  const checkBefore = env(
    'CHECK_BEFORE',
    join(import.meta.dirname, 'out', 'wp249b', 'check-before'),
  );
  const checkAfter = env('CHECK_AFTER', join(import.meta.dirname, 'out', 'wp249b', 'check-after'));
  const out = env('OUT', join(import.meta.dirname, 'out', 'wp249b'));
  mkdirSync(out, { recursive: true });
  const index: string[] = [
    '# WP-2.49 grass carpet: fixes after review',
    '',
    'Made by `tools/grassfix.preview.ts` from the renders in `before/` (the study as handed over, `675f5aa` with the review’s views) and `after2/` (the fixes): each view without grass and with the mix (G1 near, G2 beyond), at 640 × 360, noon, clear air.',
    '',
    '## Sheets',
    '',
  ];
  const cols: [string, string, string][] = [
    [before, 'off', 'BEFORE, NO GRASS'],
    [before, 'mix', 'BEFORE, MIX'],
    [after, 'off', 'AFTER, NO GRASS'],
    [after, 'mix', 'AFTER, MIX'],
  ];
  const checks: string[] = [
    '',
    '## Color check',
    '',
    'On the renders without the ground cover (`check-before/`, `check-after/`): the carpet is where the mix differs from no grass by more than 6 levels; its mean color against the ground’s under it, and just inside its far end against the ground just beyond. Luma in percent, chroma as the distance of the normalized rgb × 1000.',
    '',
  ];
  const rows = VIEWS.map((v) =>
    cols.map(([dir, t]) => load(join(dir, `render-${v.seed}-${v.view}-${t}.png`))),
  );
  const first = rows.flat().find((t) => t);
  if (!first) throw new Error(`no renders in ${before} or ${after}`);
  const sheet = composeSheet({
    tileW: first.width,
    tileH: first.height,
    title: 'grass carpet before and after review',
    columns: cols.map(([, , l]) => l),
    rows: VIEWS.map((v) => v.label),
    tiles: rows.map((r) => r.map((t) => t?.rgb ?? null)),
  });
  writeFileSync(
    join(out, 'grass-before-after.png'),
    encodePng(sheet.width, sheet.height, sheet.rgb),
  );
  index.push(
    '- `grass-before-after.png`: a row per view, before and after, without and with the carpet. Look at:',
  );
  for (const v of VIEWS)
    index.push(`  - ${v.label.toLowerCase()} (${v.view}, seed ${v.seed}): ${v.look}.`);
  VIEWS.forEach((v) => {
    const pick = (dir: string, t: string) => load(join(dir, `render-${v.seed}-${v.view}-${t}.png`));
    for (const [name, a, b] of [
      ['before', pick(checkBefore, 'off'), pick(checkBefore, 'mix')],
      ['after', pick(checkAfter, 'off'), pick(checkAfter, 'mix')],
    ] as const) {
      if (!a || !b) continue;
      for (const line of colorCheck(a, b))
        checks.push(`- ${v.view} (seed ${v.seed}), ${name}: ${line}`);
    }
  });
  // The wind: a row of frames before and after, and the near grass at full size.
  const wind = (dir: string) => {
    const frames: Image[] = [];
    for (let f = 0; f <= 12; f++) {
      const img = load(join(dir, `render-1983-pw-meadow-mix${f === 0 ? '' : `-f${f}`}.png`));
      if (img) frames.push(img);
    }
    return frames;
  };
  const wb = wind(join(import.meta.dirname, 'out', 'wp249', 'renders'));
  const wa = wind(join(after, 'wind'));
  if (wb.length > 1 && wa.length > 1) {
    const n = Math.min(wb.length, wa.length);
    const cw = Math.floor(wb[0]!.width / 2);
    const ch = Math.floor(wb[0]!.height / 3);
    const crop = (img: Image) => {
      const rgb = new Uint8Array(cw * ch * 3);
      const x0 = Math.floor((img.width - cw) / 2);
      const y0 = img.height - ch;
      for (let y = 0; y < ch; y++)
        rgb.set(
          img.rgb.subarray(((y0 + y) * img.width + x0) * 3, ((y0 + y) * img.width + x0 + cw) * 3),
          y * cw * 3,
        );
      return rgb;
    };
    const s = composeSheet({
      tileW: cw,
      tileH: ch,
      title: 'meadow wind, near grass at full size, frames 0.25 s apart',
      columns: Array.from({ length: n }, (_, i) => `${(i * 0.25).toFixed(2)} S`),
      rows: ['BEFORE', 'AFTER'],
      tiles: [wb.slice(0, n).map(crop), wa.slice(0, n).map(crop)],
    });
    writeFileSync(join(out, 'wind-meadow.png'), encodePng(s.width, s.height, s.rgb));
    index.push(
      '- `wind-meadow.png`: the meadow’s near grass in the wind, frames 0.25 s apart, before (the study’s frames in `../wp249/renders/`) and after: the clumps move less from frame to frame and the gusts travel as slow waves.',
    );
  }
  writeFileSync(join(out, 'index.md'), [...index, ...checks].join('\n') + '\n');
  console.log([...index, ...checks].join('\n'));
});
