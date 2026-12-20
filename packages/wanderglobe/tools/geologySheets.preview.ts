/**
 * Before-and-after sheets of the geology stations' renders (WP-2.70): the frames that
 * `VIEWS=geology` in tools/render.preview.ts wrote for two generators, side by side.
 *
 *   npx vitest run tools/geologySheets.preview.ts --config vitest.tools.config.ts
 *
 * Env: DIR (tools/out/wp270; reads DIR/geology-views.json, DIR/render-before and
 * DIR/render-after), BEFORE_LABEL, AFTER_LABEL (column titles), SCALE (2: the frames shrink by it).
 *
 * Writes DIR/stations-<seed>-<kind>.png: rows the shots (walk, its low sun, near, far), columns
 * before and after.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { decodePng, encodePng } from './png';
import { composeSheet } from './sheet';

const env = process.env;
const DIR = env.DIR ?? join(import.meta.dirname, 'out', 'wp270');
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

it('geology station sheets', () => {
  const stations = JSON.parse(readFileSync(join(DIR, 'geology-views.json'), 'utf8')) as {
    seed: string;
    kind: string;
    lowSun?: boolean;
  }[];
  for (const st of stations) {
    const shots = ['walk', ...(st.lowSun ? ['walk-low'] : []), 'near', 'far'];
    const tiles: (Uint8Array | null)[][] = [];
    let tileW = 0;
    let tileH = 0;
    for (const shot of shots) {
      const row: (Uint8Array | null)[] = [];
      for (const side of ['before', 'after']) {
        const file = join(DIR, `render-${side}`, `render-${st.seed}-geo-${st.kind}-${shot}.png`);
        if (!existsSync(file)) {
          row.push(null);
          continue;
        }
        const img = shrink(decodePng(readFileSync(file)), SCALE);
        tileW = img.width;
        tileH = img.height;
        row.push(img.rgb);
      }
      tiles.push(row);
    }
    if (!tileW) continue;
    const sheet = composeSheet({
      tileW,
      tileH,
      columns: [env.BEFORE_LABEL ?? 'BEFORE', env.AFTER_LABEL ?? 'AFTER'],
      rows: shots.map((s) => s.toUpperCase()),
      tiles,
      title: `SEED ${st.seed}: ${st.kind.toUpperCase()}`,
    });
    writeFileSync(
      join(DIR, `stations-${st.seed}-${st.kind}.png`),
      encodePng(sheet.width, sheet.height, sheet.rgb),
    );
  }
});
