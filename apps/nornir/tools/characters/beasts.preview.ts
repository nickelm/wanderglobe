/**
 * Makes the beasts alone (P-056), without the packs, for a look before the import: drafts in
 * `tools/out/characters/`, which DRAFT=1 of `look.preview.ts` puts in the place of the committed ones.
 *
 * Env: SHAPES=wolf for one of them; PAINT=0 for the shape alone, in a third of the time.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { createRig } from '../../src/game/animation';
import type { CharacterManifest } from '../../src/game/character/manifest';
import { SHAPES } from '../../src/game/character/shapes';
import { BEAST_TEXTURES, makeBeasts, writeBeastImages } from './beasts/parts';
import { writeSkinnedGlb } from './skinGlb';

const OUT = join(import.meta.dirname, '../out/characters');
const ASSETS = join(import.meta.dirname, '../../assets/characters');

it('makes the beasts', async () => {
  mkdirSync(join(OUT, 'textures'), { recursive: true });
  const manifest = JSON.parse(
    readFileSync(join(ASSETS, 'manifest.json'), 'utf8'),
  ) as CharacterManifest;
  const { frame } = SHAPES[0];
  const rig = createRig(manifest.rigs[frame]);
  const paint = process.env.PAINT !== '0';
  const only = process.env.SHAPES?.split(',');
  const { images, meshes, records } = await makeBeasts(rig, { paint, only, log: console.log });
  const bytes = await writeBeastImages(images, OUT);
  const glb = await writeSkinnedGlb(rig, meshes);
  writeFileSync(join(OUT, `draft-${frame}.glb`), glb);
  for (const r of records) console.log(`${r.part}: ${r.triangles.join(', ')} triangles`);
  for (const { texture } of images) {
    const own = records.filter((r) => r.texture === texture.id);
    const ids = new Set(own.map((r) => r.id));
    const alone = await writeSkinnedGlb(
      rig,
      meshes.filter((m) => ids.has(m.id)),
    );
    const sum = [0, 1, 2].map((l) => own.reduce((s, r) => s + r.triangles[l], 0));
    console.log(
      `${texture.id}: ${sum.join(', ')} triangles, ${(alone.length / 1024).toFixed(0)} KB of meshes, ${(bytes[texture.id] / 1024).toFixed(0)} KB of images`,
    );
  }
  writeFileSync(
    join(OUT, 'drafts.json'),
    JSON.stringify({
      skinned: records,
      parts: [],
      textures: BEAST_TEXTURES.filter((t) => images.some((i) => i.texture === t)),
    }),
  );
});
