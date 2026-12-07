/**
 * The painted saga's contact sheets and checks (WP-2.49, P-037): reads the renders that
 * tools/render.preview.ts wrote with VIEWS=saga and TREATMENTS=today,air,glow,saga
 * (render-<seed>-<view>-<shot>.png) from IN, lays each view out as a sheet (a row per seed, a
 * column per shot), and writes the checks that a picture can carry to checks.md in OUT.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/sagaSheets.preview.ts
 *
 * WP-2.51 lays out the painted light's the same way: SHOTS=lambert,painted, with the stills
 * rendered with SAGA_SUN=noon,low; the views are those with a render of the first shot.
 *
 * Env: IN (tools/out/wp249c/renders), OUT (tools/out/wp249c), SEEDS (1983,7), SHOTS
 * (today,air,glow,saga), TITLE (the checks' heading), SCALE (1; 2 halves the tiles), BEFORE and AFTER (folders of
 * renders without any switch, render-<seed>-<view>.png, from before the prototypes and after:
 * the default scene's pixel diff).
 *
 * The checks, from the encoded images (P-037, The benchmark scene; proxies where a check needs
 * the depth the PNGs do not carry):
 * - **Default scene**: each view before and after, byte for byte; the count of bytes that differ
 *   and the largest difference.
 * - **Glow**: against `today`, the largest rise of a pixel's luma (of white) and the rise of the
 *   darkest decile's mean (P-037: at most 12% and under 2%).
 * - **Play field** (proxy): the mean saturation of the frame's lower 40% (the near ground) with
 *   the air against `today` (P-037: at least 90%).
 * - **Planes** (proxy, the range): the luma's mean and spread in four bands of rows from the
 *   horizon's band down, `today` against the air: each band's spread against the one below.
 * - **Relief** (WP-2.51, with `lambert` and `painted` among the shots; proxies): over the
 *   frame's lower 60% (the ground), the mean luma, the mean of the luma's gradient (|∂x| + |∂y|
 *   between neighbors, of white: how much the relief's light and shade still tell apart), and
 *   the darkest quarter's mean luma and its blue over red (the shadow side's tint).
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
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

/** A box filter by `k`. */
function shrink(img: Image, k: number): Image {
  if (k === 1) return img;
  const width = Math.floor(img.width / k);
  const height = Math.floor(img.height / k);
  const rgb = new Uint8Array(width * height * 3);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++)
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let dy = 0; dy < k; dy++)
          for (let dx = 0; dx < k; dx++)
            s += img.rgb[((y * k + dy) * img.width + x * k + dx) * 3 + c]!;
        rgb[(y * width + x) * 3 + c] = Math.round(s / (k * k));
      }
  return { width, height, rgb };
}

/** Luma of the encoded pixel at byte `i`, 0..1. */
const luma = (p: Uint8Array, i: number) =>
  (0.2126 * p[i]! + 0.7152 * p[i + 1]! + 0.0722 * p[i + 2]!) / 255;

/** HSV saturation of the encoded pixel at byte `i`. */
function saturation(p: Uint8Array, i: number): number {
  const mx = Math.max(p[i]!, p[i + 1]!, p[i + 2]!);
  const mn = Math.min(p[i]!, p[i + 1]!, p[i + 2]!);
  return mx > 0 ? (mx - mn) / mx : 0;
}

it('lays out the painted saga sheets and checks', () => {
  const inDir = env('IN', join(import.meta.dirname, 'out', 'wp249c', 'renders'));
  const outDir = env('OUT', join(import.meta.dirname, 'out', 'wp249c'));
  const seeds = env('SEEDS', '1983,7').split(',');
  const shots = env('SHOTS', 'today,air,glow,saga').split(',');
  const key = shots[0]!;
  const scale = Number(env('SCALE', '1'));
  mkdirSync(outDir, { recursive: true });
  const names = readdirSync(inDir);
  // The views: every render-<seed>-<view>-<first shot>.png.
  const views = [
    ...new Set(
      names
        .map((n) => new RegExp(`^render-\\d+-(saga[\\w-]*?)-${key}\\.png$`).exec(n)?.[1])
        .filter((v): v is string => Boolean(v)),
    ),
  ].sort();
  const lines: string[] = [`# ${env('TITLE', 'The painted saga: checks (WP-2.49)')}`, ''];

  // ---- Sheets.
  for (const view of views) {
    const tiles = seeds.map((seed) =>
      shots.map((shot) => {
        const img = load(join(inDir, `render-${seed}-${view}-${shot}.png`));
        return img ? shrink(img, scale) : null;
      }),
    );
    const first = tiles.flat().find((t) => t);
    if (!first) continue;
    const sheet = composeSheet({
      title: view,
      columns: shots,
      rows: seeds.map((s) => `SEED ${s}`),
      tileW: first.width,
      tileH: first.height,
      tiles: tiles.map((row) => row.map((t) => t?.rgb ?? null)),
    });
    writeFileSync(
      join(outDir, `sheet-${view}.png`),
      encodePng(sheet.width, sheet.height, sheet.rgb),
    );
  }

  // ---- The default scene, before and after.
  const before = process.env.BEFORE;
  const after = process.env.AFTER;
  if (before && after) {
    lines.push('## The default scene, before and after', '');
    lines.push('| Render | Bytes that differ | Largest difference |', '| --- | ---: | ---: |');
    for (const n of readdirSync(before)
      .filter((x) => /^render-.*\.png$/.test(x))
      .sort()) {
      const a = load(join(before, n));
      const b = load(join(after, n));
      if (!a || !b) {
        lines.push(`| ${n} | missing after | |`);
        continue;
      }
      let diff = 0;
      let worst = 0;
      for (let i = 0; i < a.rgb.length; i++) {
        const d = Math.abs(a.rgb[i]! - b.rgb[i]!);
        if (d) diff++;
        worst = Math.max(worst, d);
      }
      lines.push(`| ${n} | ${diff} | ${worst} |`);
    }
    lines.push('');
  }

  // ---- Glow, play field, planes.
  lines.push('## Glow (against today)', '');
  lines.push(
    '| Seed | View | Largest rise of a pixel (of white) | Darkest decile, rise of its mean |',
    '| --- | --- | ---: | ---: |',
  );
  const play: string[] = [];
  const planes: string[] = [];
  for (const seed of seeds)
    for (const view of views) {
      const today = load(join(inDir, `render-${seed}-${view}-today.png`));
      if (!today) continue;
      const n = today.width * today.height;
      const glow = load(join(inDir, `render-${seed}-${view}-glow.png`));
      if (glow) {
        let rise = 0;
        const order = Array.from({ length: n }, (_, k) => k).sort(
          (x, y) => luma(today.rgb, 3 * x) - luma(today.rgb, 3 * y),
        );
        const decile = order.slice(0, Math.max(1, Math.floor(n / 10)));
        for (let k = 0; k < n; k++)
          rise = Math.max(rise, luma(glow.rgb, 3 * k) - luma(today.rgb, 3 * k));
        let d = 0;
        for (const k of decile) d += luma(glow.rgb, 3 * k) - luma(today.rgb, 3 * k);
        lines.push(
          `| ${seed} | ${view} | ${(100 * rise).toFixed(1)}% | ${((100 * d) / decile.length).toFixed(2)}% |`,
        );
      }
      const air = load(join(inDir, `render-${seed}-${view}-air.png`));
      if (air) {
        const sat = (img: Image) => {
          let s = 0;
          let c = 0;
          for (let y = Math.floor(img.height * 0.6); y < img.height; y++)
            for (let x = 0; x < img.width; x++) {
              s += saturation(img.rgb, 3 * (y * img.width + x));
              c++;
            }
          return s / c;
        };
        play.push(
          `| ${seed} | ${view} | ${sat(today).toFixed(3)} | ${sat(air).toFixed(3)} | ${((100 * sat(air)) / Math.max(sat(today), 1e-6)).toFixed(0)}% |`,
        );
        if (view.startsWith('saga5') || view.startsWith('saga4')) {
          // Bands of rows from 30% of the frame's height (about the far ranges) down to 70%.
          const bands = (img: Image) =>
            [0.3, 0.4, 0.5, 0.6].map((y0) => {
              const vals: number[] = [];
              for (
                let y = Math.floor(img.height * y0);
                y < Math.floor(img.height * (y0 + 0.1));
                y++
              )
                for (let x = 0; x < img.width; x++)
                  vals.push(luma(img.rgb, 3 * (y * img.width + x)));
              const m = vals.reduce((a, b) => a + b, 0) / vals.length;
              const sd = Math.sqrt(vals.reduce((a, b) => a + (b - m) ** 2, 0) / vals.length);
              return `${m.toFixed(2)} ± ${sd.toFixed(3)}`;
            });
          planes.push(`| ${seed} | ${view} | today | ${bands(today).join(' | ')} |`);
          planes.push(`| ${seed} | ${view} | air | ${bands(air).join(' | ')} |`);
        }
      }
    }
  lines.push(
    '',
    '## Play field (proxy: the frame’s lower 40%, mean saturation)',
    '',
    '| Seed | View | Today | Air | Air / today |',
    '| --- | --- | ---: | ---: | ---: |',
    ...play,
    '',
    '## Planes (proxy: luma mean ± spread in bands of rows, 30–40%, 40–50%, 50–60%, 60–70% of the height)',
    '',
    '| Seed | View | Shot | 30–40% | 40–50% | 50–60% | 60–70% |',
    '| --- | --- | --- | ---: | ---: | ---: | ---: |',
    ...planes,
    '',
  );
  // ---- Relief (WP-2.51).
  if (shots.includes('lambert') && shots.includes('painted')) {
    const ground = (img: Image) => {
      const y0 = Math.floor(img.height * 0.4);
      const all: number[] = [];
      let grad = 0;
      let n = 0;
      for (let y = y0; y < img.height - 1; y++)
        for (let x = 0; x < img.width - 1; x++) {
          const i = 3 * (y * img.width + x);
          const l = luma(img.rgb, i);
          all.push(i);
          grad +=
            Math.abs(luma(img.rgb, i + 3) - l) + Math.abs(luma(img.rgb, i + 3 * img.width) - l);
          n++;
        }
      const mean = all.reduce((a, i) => a + luma(img.rgb, i), 0) / n;
      const dark = all
        .sort((a, b) => luma(img.rgb, a) - luma(img.rgb, b))
        .slice(0, Math.max(1, Math.floor(n / 4)));
      const darkLuma = dark.reduce((a, i) => a + luma(img.rgb, i), 0) / dark.length;
      const blue =
        dark.reduce((a, i) => a + img.rgb[i + 2]!, 0) /
        Math.max(
          1,
          dark.reduce((a, i) => a + img.rgb[i]!, 0),
        );
      return { mean, grad: grad / n, darkLuma, blue };
    };
    lines.push(
      '## Relief (the frame’s lower 60%: luma, its gradient, the darkest quarter’s luma and blue/red)',
      '',
      '| Seed | View | Luma, lambert → painted | Gradient ×1000, lambert → painted | Ratio | Darkest quarter | Blue/red there |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const seed of seeds)
      for (const view of views) {
        const a = load(join(inDir, `render-${seed}-${view}-lambert.png`));
        const b = load(join(inDir, `render-${seed}-${view}-painted.png`));
        if (!a || !b) continue;
        const ga = ground(a);
        const gb = ground(b);
        lines.push(
          `| ${seed} | ${view} | ${ga.mean.toFixed(3)} → ${gb.mean.toFixed(3)} | ${(1000 * ga.grad).toFixed(1)} → ${(1000 * gb.grad).toFixed(1)} | ${(gb.grad / Math.max(ga.grad, 1e-9)).toFixed(2)} | ${ga.darkLuma.toFixed(3)} → ${gb.darkLuma.toFixed(3)} | ${ga.blue.toFixed(2)} → ${gb.blue.toFixed(2)} |`,
        );
      }
    lines.push('');
  }
  writeFileSync(join(outDir, 'checks.md'), lines.join('\n'));
  console.log(`${views.length} views; sheets and checks.md in ${outDir}`);
});
