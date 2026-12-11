/**
 * Before-and-after pair sheets of any renders (WP-2.62): every frame that tools/render.preview.ts
 * wrote into both DIR/render-before and DIR/render-after, side by side, ROWS frames to a sheet.
 *
 *   npx vitest run tools/pairSheets.preview.ts --config vitest.tools.config.ts
 *
 * Env: DIR (tools/out/wp262), BEFORE_LABEL, AFTER_LABEL (column titles), SCALE (2: the frames
 * shrink by it), ROWS (3), MATCH (only frames whose name holds this), NAME (the sheets' prefix,
 * pairs).
 *
 * Writes DIR/<NAME>-<n>.png: rows the frames (by name), columns before and after.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { decodePng, encodePng } from './png';
import { composeSheet } from './sheet';

const env = process.env;
const DIR = env.DIR ?? join(import.meta.dirname, 'out', 'wp262');
const SCALE = Number(env.SCALE ?? 2);
const ROWS = Number(env.ROWS ?? 3);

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

it('before-and-after pair sheets', () => {
  const before = join(DIR, 'render-before');
  const after = join(DIR, 'render-after');
  const names = readdirSync(before)
    .filter((f) => f.endsWith('.png') && existsSync(join(after, f)))
    .filter((f) => !env.MATCH || f.includes(env.MATCH))
    .sort();
  for (let s = 0; s * ROWS < names.length; s++) {
    const group = names.slice(s * ROWS, (s + 1) * ROWS);
    const tiles: Uint8Array[][] = [];
    let tileW = 0;
    let tileH = 0;
    for (const name of group) {
      const row = [before, after].map((dir) => {
        const img = shrink(decodePng(readFileSync(join(dir, name))), SCALE);
        tileW = img.width;
        tileH = img.height;
        return img.rgb;
      });
      tiles.push(row);
    }
    const sheet = composeSheet({
      tileW,
      tileH,
      columns: [env.BEFORE_LABEL ?? 'BEFORE', env.AFTER_LABEL ?? 'AFTER'],
      rows: group.map((n) =>
        n
          .replace(/^render-/, '')
          .replace(/\.png$/, '')
          .toUpperCase(),
      ),
      tiles,
      title: env.TITLE ?? 'BEFORE AND AFTER',
    });
    const file = join(DIR, `${env.NAME ?? 'pairs'}-${s + 1}.png`);
    writeFileSync(file, encodePng(sheet.width, sheet.height, sheet.rgb));
    console.log(`wrote ${file}: ${group.join(', ')}`);
  }
});
