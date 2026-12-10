/**
 * Contact sheets of the places renders (WP-2.85): the frames `VIEWS=places` in
 * tools/render.preview.ts wrote, a row per kind and a column per place of that kind.
 *
 *   npx vitest run tools/placesSheet.preview.ts --config vitest.tools.config.ts
 *
 * Env: DIR (tools/out/wp285; reads DIR/render-<seed>-place-<kind><n>[-walk].png), SEEDS
 * (1983,4,9), SCALE (2: the frames shrink by it). Writes DIR/places-<seed>.png.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { decodePng, encodePng } from './png';
import { composeSheet } from './sheet';

const env = process.env;
const DIR = env.DIR ?? join(import.meta.dirname, 'out', 'wp285');
const SCALE = Number(env.SCALE ?? 2);

/** A box-filtered copy of an RGB image, `s` times smaller. */
function shrink(img: { width: number; height: number; rgb: Uint8Array }, s: number) {
  const w = Math.floor(img.width / s);
  const h = Math.floor(img.height / s);
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let dy = 0; dy < s; dy++)
          for (let dx = 0; dx < s; dx++)
            sum += img.rgb[((y * s + dy) * img.width + x * s + dx) * 3 + c]!;
        out[(y * w + x) * 3 + c] = Math.round(sum / (s * s));
      }
  return { width: w, height: h, rgb: out };
}

it('places contact sheets', () => {
  if (!existsSync(DIR)) return;
  const files = readdirSync(DIR);
  for (const seed of (env.SEEDS ?? '1983,4,9').split(',')) {
    const re = new RegExp(`^render-${seed}-place-([a-z]+)(\\d+)(-walk)?\\.png$`);
    const shots = files
      .map((f) => re.exec(f))
      .filter((m): m is RegExpExecArray => !!m)
      .map((m) => ({ file: m[0], kind: m[1]!, index: Number(m[2]), walk: !!m[3] }));
    if (!shots.length) continue;
    const order = ['summit', 'cuesta', 'hogback', 'mesa', 'butte'];
    const rows = [...new Set(shots.map((s) => `${s.kind}${s.walk ? ' walk' : ''}`))].sort(
      (a, b) =>
        order.indexOf(a.split(' ')[0]!) - order.indexOf(b.split(' ')[0]!) || a.localeCompare(b),
    );
    const cols = Math.max(...shots.map((s) => s.index)) + 1;
    let tileW = 0;
    let tileH = 0;
    const tiles = rows.map((row) =>
      Array.from({ length: cols }, (_, i) => {
        const s = shots.find((x) => `${x.kind}${x.walk ? ' walk' : ''}` === row && x.index === i);
        if (!s) return null;
        const img = shrink(decodePng(readFileSync(join(DIR, s.file))), SCALE);
        tileW = img.width;
        tileH = img.height;
        return img.rgb;
      }),
    );
    const sheet = composeSheet({
      tileW,
      tileH,
      columns: Array.from({ length: cols }, (_, i) => String(i)),
      rows: rows.map((r) => r.toUpperCase()),
      tiles,
      title: `SEED ${seed} PLACES`,
    });
    const out = join(DIR, `places-${seed}.png`);
    writeFileSync(out, encodePng(sheet.width, sheet.height, sheet.rgb));
    console.log(`wrote ${out}: ${rows.length} rows, ${cols} columns`);
  }
});
