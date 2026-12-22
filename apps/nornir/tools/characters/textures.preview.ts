/**
 * Writes the texture sets (P-051): `assets/characters/textures/`, their records to
 * `tools/out/characters/textures.json` and comparison sheets beside them.
 * Env: PACKS; SETS=ranger,eyes for some of them (all take a few minutes); SHEETS=0 for no sheets.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { TextureSet } from '../../src/game/character/manifest';
import { packsFolder } from './rig';
import { makeSet, SET_IDS } from './textures';
import { SIZE } from './texturesAtlas';
import { dyed, readBytes, writeWebp } from './texturesBake';
import { oklab, toSrgb } from './texturesImage';

const ASSETS = join(import.meta.dirname, '../../assets/characters');
const OUT = join(import.meta.dirname, '../out/characters');
const LOOK = join(OUT, 'textures');
const only = process.env.SETS?.split(',');
const ids = SET_IDS.filter((id) => !only || only.includes(id));

interface Record_ extends TextureSet {
  measured: Record<string, number>;
}

describe('texture sets', () => {
  mkdirSync(join(ASSETS, 'textures'), { recursive: true });
  mkdirSync(LOOK, { recursive: true });
  const done: Record_[] = [];

  it.each(ids)('%s', async (id) => {
    const { set, baked, palettes } = await makeSet(packsFolder(), id);
    const mask = `textures/${id}.mask.webp`;
    const surface = `textures/${id}.surface.webp`;
    const bytes =
      (await writeWebp(baked.mask, join(ASSETS, mask), 'mask')) +
      (await writeWebp(baked.surface, join(ASSETS, surface), 'surface'));

    // From the written files: what the page will see.
    const m = await readBytes(join(ASSETS, mask));
    const s = await readBytes(join(ASSETS, surface));
    const wide = 4 * SIZE;
    const sheet = Buffer.alloc(wide * SIZE * 3, 40);
    const put = (column: number, i: number, c: readonly number[]) => {
      const at = 3 * (((i / SIZE) | 0) * wide + column * SIZE + (i % SIZE));
      for (let k = 0; k < 3; k++) sheet[at + k] = Math.round(255 * Math.min(1, Math.max(0, c[k])));
    };
    let used = 0;
    let sum = 0;
    let over = 0;
    let clipped = 0;
    let dyeError = 0;
    let angle = 0;
    for (let i = 0; i < SIZE * SIZE; i++) {
      if (baked.palette[i] < 0) continue;
      used++;
      const was = baked.color.data.subarray(3 * i, 3 * i + 3);
      const now = dyed(
        palettes[baked.palette[i]],
        m[3 * i] / 255,
        m[3 * i + 1] / 255,
        m[3 * i + 2] / 255,
      );
      const p = oklab(was[0], was[1], was[2]);
      const q = oklab(now[0], now[1], now[2]);
      const e = 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      sum += e;
      if (e > 5) over++;
      if (baked.mask[3 * i] === 255) clipped++;
      dyeError +=
        Math.max(
          Math.abs(m[3 * i + 1] - baked.mask[3 * i + 1]),
          Math.abs(m[3 * i + 2] - baked.mask[3 * i + 2]),
        ) > 32
          ? 1
          : 0;
      const n = (d: Uint8Array) => {
        const x = d[3 * i] / 127.5 - 1;
        const y = d[3 * i + 1] / 127.5 - 1;
        return [x, y, Math.sqrt(Math.max(0, 1 - x * x - y * y))];
      };
      const [a, b] = [n(s), n(baked.surface)];
      angle += Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
      put(0, i, [...was].map(toSrgb));
      put(1, i, now.map(toSrgb));
      put(2, i, [m[3 * i + 1] / 255, m[3 * i] / 255, m[3 * i + 2] / 255]);
      put(3, i, [e / 20, e / 20, e / 20]);
    }
    const round = (v: number, d = 2) => Number(v.toFixed(d));
    const measured = {
      bytes,
      used: round(used / (SIZE * SIZE)),
      deltaE: round(sum / used),
      deltaEOver5: round(over / used, 4),
      clipped: round(clipped / used, 5),
      dyeErrorOver32: round(dyeError / used, 5),
      normalErrorDeg: round(((angle / used) * 180) / Math.PI),
    };
    console.log(id, JSON.stringify(measured), JSON.stringify(set.colors));
    done.push({ ...set, mask, surface, measured });
    if (process.env.SHEETS !== '0')
      await sharp(sheet, { raw: { width: wide, height: SIZE, channels: 3 } })
        .png()
        .toFile(join(LOOK, `${id}.png`));
    expect(clipped / used).toBeLessThan(0.01);
  });

  // One file per set, so that several runs may work side by side.
  it('writes the records', () => {
    for (const { measured, ...set } of done) {
      writeFileSync(join(LOOK, `${set.id}.json`), JSON.stringify({ set, measured }, null, 2));
    }
    const all = SET_IDS.map((id) => join(LOOK, `${id}.json`))
      .filter((f) => existsSync(f))
      .map((f) => JSON.parse(readFileSync(f, 'utf8')) as { set: TextureSet });
    writeFileSync(
      join(OUT, 'textures.json'),
      JSON.stringify(
        all.map((r) => r.set),
        null,
        2,
      ) + '\n',
    );
  });
});
