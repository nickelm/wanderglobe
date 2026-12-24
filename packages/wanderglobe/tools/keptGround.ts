/**
 * The drawn ground (`water/drawnGround.ts`) of a tool's world, kept beside the worlds' own cache:
 * a software GPU takes most of a minute to draw it. `KEEP=0` draws it anew.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorldSeed } from '../src/core/rng';
import { TILE_TEXELS } from '../src/core/tiles';
import { DRAWN_GROUND, DrawnGround } from '../src/world/water/drawnGround';

export function keptGround(seed: WorldSeed, n: number) {
  const dir = join(tmpdir(), 'wanderglobe-tools-worlds');
  const file = join(dir, `drawn-${seed}-${n}-v${DRAWN_GROUND.version}.i16`);
  const count = 6 * 4 ** DRAWN_GROUND.level;
  const size = TILE_TEXELS * TILE_TEXELS;
  return {
    kept: (): DrawnGround | null => {
      if (process.env.KEEP === '0' || !existsSync(file)) return null;
      const raw = readFileSync(file);
      const all = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
      let at = count;
      return new DrawnGround(
        Array.from({ length: count }, (_, i) => (all[i] ? all.slice(at, (at += size)) : null)),
      );
    },
    keep: (g: DrawnGround): void => {
      const held = g.tiles.filter((t) => t !== null);
      const all = new Int16Array(count + held.length * size);
      g.tiles.forEach((t, i) => (all[i] = t ? 1 : 0));
      held.forEach((t, i) => all.set(t!, count + i * size));
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${file}.${process.pid}`, new Uint8Array(all.buffer));
      renameSync(`${file}.${process.pid}`, file);
    },
  };
}
