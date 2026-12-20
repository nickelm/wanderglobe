/**
 * The painterly style study's contact sheets (WP-2.49, P-037): reads the renders that
 * tools/render.preview.ts wrote with VIEWS=painterly and TREATMENTS (render-<seed>-<view>[-low]-
 * <treatment>.png, and the wind's frames -f<k>) from IN and lays them out side by side, labeled,
 * in OUT with an index (index.md: which sheet shows what).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/painterly.preview.ts
 *
 * Env: IN (tools/out/wp249/renders), OUT (tools/out/wp249), SEEDS (1983,7), SCALE (1: tiles at
 * the renders' size; 2 halves them).
 *
 * Sheets: `objects-<view>.png`, a row per seed and sun, a column per treatment of the objects
 * (A, B, C, and B with the grass mix where rendered); `grass-<view>.png`, a column per
 * treatment of the grass (none, G1, G1 dense, G2, mix); `wind-<view>-<treatment>.png`, the
 * wind's frames in a row, and a crop of the near grass at full size under them.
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

function load(file: string): Image | null {
  return existsSync(file) ? decodePng(readFileSync(file)) : null;
}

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

/** A crop of `img`: `w × h` at (x, y). */
function crop(img: Image, x: number, y: number, w: number, h: number): Image {
  const rgb = new Uint8Array(w * h * 3);
  for (let r = 0; r < h; r++)
    rgb.set(
      img.rgb.subarray(((y + r) * img.width + x) * 3, ((y + r) * img.width + x + w) * 3),
      r * w * 3,
    );
  return { width: w, height: h, rgb };
}

const OBJECT_VIEWS = ['pw-green', 'pw-farm', 'pw-walltown', 'pw-mountain', 'pw-walker'];
const GRASS_VIEWS = ['pw-green', 'pw-meadow'];
const OBJECTS: [string, string][] = [
  ['a', 'A TODAY'],
  ['b', 'B SOFT, BRUSHED, TINTED LINE'],
  ['c', 'C SOFT, BRUSHED, DARK EDGES'],
  ['b+mix', 'B WITH GRASS MIX'],
];
const GRASS: [string, string][] = [
  ['a', 'NO GRASS'],
  ['g1', 'G1 CLUMPS 3.3 PER M2'],
  ['g1d', 'G1 CLUMPS 7 PER M2'],
  ['g2', 'G2 SHELLS'],
  ['mix', 'G1 NEAR, G2 BEYOND'],
];

it('lays out the painterly study', () => {
  const dir = env('IN', join(import.meta.dirname, 'out', 'wp249', 'renders'));
  const out = env('OUT', join(import.meta.dirname, 'out', 'wp249'));
  const seeds = env('SEEDS', '1983,7').split(',');
  const k = Number(env('SCALE', '1'));
  mkdirSync(out, { recursive: true });
  const index: string[] = [
    '# WP-2.49 painterly style study: contact sheets',
    '',
    'Rows: seed and sun (noon, or `low`: 8° in the evening). Made by `tools/painterly.preview.ts` from the renders in `renders/`.',
    '',
  ];
  const rows = seeds.flatMap((s) => [
    { seed: s, sun: '', label: `${s} NOON` },
    { seed: s, sun: '-low', label: `${s} LOW SUN` },
  ]);
  const sheet = (name: string, view: string, cols: [string, string][], what: string) => {
    const tiles = rows.map((r) =>
      cols.map(([t]) => {
        const img = load(join(dir, `render-${r.seed}-${view}${r.sun}-${t}.png`));
        return img ? shrink(img, k) : null;
      }),
    );
    const first = tiles.flat().find((t) => t);
    if (!first) return;
    // Columns with no render at all are left out.
    const keep = cols.map((_, c) => tiles.some((row) => row[c]));
    const s = composeSheet({
      tileW: first.width,
      tileH: first.height,
      title: `${view.replace('pw-', '')} ${name}`,
      columns: cols.filter((_, c) => keep[c]).map(([, l]) => l),
      rows: rows.map((r) => r.label),
      tiles: tiles.map((row) => row.filter((_, c) => keep[c]).map((t) => t?.rgb ?? null)),
    });
    const file = `${name}-${view.replace('pw-', '')}.png`;
    writeFileSync(join(out, file), encodePng(s.width, s.height, s.rgb));
    index.push(`- \`${file}\`: ${what}`);
    console.log(`${file}: ${s.width} × ${s.height}`);
  };
  const look: Record<string, string> = {
    'pw-green': 'the houses round the green at 20 to 150 m: brushed walls, the shaded roof slopes',
    'pw-farm': 'a hamlet from 35 m up: the treatments from a little way off',
    'pw-walltown': 'the walled town from its road at 300 m: walls and roofs near, the gate far',
    'pw-mountain': 'a village under a mountain from 120 m up: the treatments from afar',
    'pw-walker': 'the walker through its chase camera: soft forms and the outline on a figure',
  };
  index.push('## Objects', '');
  for (const view of OBJECT_VIEWS)
    sheet('objects', view, OBJECTS, `A, B, C and B with the grass mix; look at ${look[view]}.`);
  index.push('', '## Grass', '');
  for (const view of GRASS_VIEWS)
    sheet(
      'grass',
      view,
      GRASS,
      `${view}: no grass, G1 at two densities, G2, G1 near with G2 beyond; look at how much ground shows, the edge where the carpet ends, and the shells' rows near the feet.`,
    );
  // The wind: the frames of each sequence in a row, the near grass cropped at full size below.
  index.push('', '## Wind', '');
  for (const view of GRASS_VIEWS)
    for (const t of ['g1d', 'mix', 'g2']) {
      const seed = seeds[0]!;
      const frames: Image[] = [];
      for (let f = 0; f <= 12; f++) {
        const img = load(join(dir, `render-${seed}-${view}-${t}${f === 0 ? '' : `-f${f}`}.png`));
        if (img) frames.push(img);
      }
      if (frames.length < 2) continue;
      const small = frames.map((f) => shrink(f, 2));
      const cw = Math.floor(frames[0]!.width / 2);
      const ch = Math.floor(frames[0]!.height / 3);
      const crops = frames.map((f) =>
        crop(f, Math.floor((f.width - cw) / 2), f.height - ch, cw, ch),
      );
      const s = composeSheet({
        tileW: small[0]!.width,
        tileH: small[0]!.height,
        title: `${view.replace('pw-', '')} wind ${t}, frames 0.25 s apart`,
        columns: small.map((_, i) => `${(i * 0.25).toFixed(2)} S`),
        rows: ['FRAME'],
        tiles: [small.map((f) => f.rgb)],
      });
      const c = composeSheet({
        tileW: cw,
        tileH: ch,
        title: 'near grass, full size',
        columns: crops.map((_, i) => `${(i * 0.25).toFixed(2)} S`),
        rows: ['CROP'],
        tiles: [crops.map((f) => f.rgb)],
      });
      const width = Math.max(s.width, c.width);
      const rgb = new Uint8Array(width * (s.height + c.height) * 3).fill(24);
      for (let y = 0; y < s.height; y++)
        rgb.set(s.rgb.subarray(y * s.width * 3, (y + 1) * s.width * 3), y * width * 3);
      for (let y = 0; y < c.height; y++)
        rgb.set(c.rgb.subarray(y * c.width * 3, (y + 1) * c.width * 3), (s.height + y) * width * 3);
      const file = `wind-${view.replace('pw-', '')}-${t}.png`;
      writeFileSync(join(out, file), encodePng(width, s.height + c.height, rgb));
      index.push(
        `- \`${file}\`: ${view}, ${t}, seed ${seed} at noon: ${frames.length} frames 0.25 s apart.`,
      );
      console.log(`${file}: ${frames.length} frames`);
    }
  writeFileSync(join(out, 'index.md'), index.join('\n') + '\n');
});
