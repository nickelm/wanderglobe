/**
 * The drawn ground (`water/drawnGround.ts`) of a tool's world, kept beside the worlds' own cache:
 * a software GPU takes minutes to draw it. A file holds for a generator, for the text of the
 * kernel, which carries the wonders, and for the settlements; a synthesizer with a tuning of its
 * own keeps nothing.
 * `KEEP=0` draws the ground anew.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hashString64 } from '../src/core/rng';
import type { WorldSeed } from '../src/core/rng';
import { TILE_TEXELS } from '../src/core/tiles';
import { TILE_SYNTH_TUNING } from '../src/world/gpu/tileSynth';
import type { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { DRAWN_GROUND, DrawnGround } from '../src/world/water/drawnGround';
import { GENERATOR_VERSION } from '../src/world/worldStore';

export function keptGround(seed: WorldSeed, n: number) {
  const dir = join(tmpdir(), 'wanderglobe-tools-worlds');
  /** The file of a synthesizer's ground; null where its tuning is not the generator's. */
  const fileOf = (synth: TileSynthesizer): string | null => {
    const keys = Object.keys(TILE_SYNTH_TUNING) as (keyof typeof TILE_SYNTH_TUNING)[];
    const own = (k: keyof typeof TILE_SYNTH_TUNING) =>
      JSON.stringify(synth.tuning[k]) !== JSON.stringify(TILE_SYNTH_TUNING[k]);
    if (keys.some(own)) return null;
    const made = synth.bareWgsl(DRAWN_GROUND.level) + synth.own + JSON.stringify(synth.settlements);
    const text = hashString64(made).toString(16);
    const version = `g${GENERATOR_VERSION}-v${DRAWN_GROUND.version}`;
    return join(dir, `drawn-${seed}-${n}-${version}-${text}.i16`);
  };
  const count = 6 * 4 ** DRAWN_GROUND.level;
  const size = TILE_TEXELS * TILE_TEXELS;
  return {
    kept: (synth: TileSynthesizer): DrawnGround | null => {
      const file = fileOf(synth);
      if (process.env.KEEP === '0' || !file || !existsSync(file)) return null;
      const raw = readFileSync(file);
      const all = new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
      let at = count;
      return new DrawnGround(
        Array.from({ length: count }, (_, i) => (all[i] ? all.slice(at, (at += size)) : null)),
      );
    },
    keep: (g: DrawnGround, synth: TileSynthesizer): void => {
      const file = fileOf(synth);
      if (!file) return;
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
