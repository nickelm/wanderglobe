/**
 * Makes the beasts alone (P-056), without the packs, for a look before the import: drafts in
 * `tools/out/characters/`, which DRAFT=1 of `look.preview.ts` and of `figure.preview.ts` put in
 * the place of the committed ones.
 *
 * Env: PAINT=0 for the shape alone, in a third of the time.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { createRig } from '../../src/game/animation';
import type { CharacterManifest } from '../../src/game/character/manifest';
import { SHAPES } from '../../src/game/character/shapes';
import { BEAST_TEXTURE, makeBeasts, writeBeastImages } from './beasts/parts';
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
  const { images, meshes, records } = await makeBeasts(rig, { paint, log: console.log });
  const bytes = await writeBeastImages(images, OUT);
  const glb = await writeSkinnedGlb(rig, meshes);
  writeFileSync(join(OUT, `draft-${frame}.glb`), glb);
  const sum = [0, 1, 2].map((l) => records.reduce((s, r) => s + r.triangles[l], 0));
  for (const r of records) console.log(`${r.part}: ${r.triangles.join(', ')} triangles`);
  console.log(
    `${sum.join(', ')} triangles, ${(glb.length / 1024).toFixed(0)} KB of meshes, ${(bytes / 1024).toFixed(0)} KB of images`,
  );
  writeFileSync(
    join(OUT, 'drafts.json'),
    JSON.stringify({ skinned: records, parts: [], textures: [BEAST_TEXTURE] }),
  );
});
