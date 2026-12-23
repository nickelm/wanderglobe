/**
 * Makes the troll and the great beard alone (P-051), without the packs, for a look before the import:
 * `tools/out/characters/drafts.json` and `draft-<frame>.glb`, which DRAFT=1 of `look.preview.ts`
 * puts in the place of the committed ones.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { createRig } from '../../src/game/animation';
import type { CharacterManifest } from '../../src/game/character/manifest';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import { makeBeard } from './beard';
import { meshesOf, readSkinnedGlb, writeSkinnedGlb } from './skinGlb';
import { makeTroll, TROLL_FRAME, TROLL_TEXTURE, TROLL_VEST, writeTrollImages } from './troll/parts';

const OUT = join(import.meta.dirname, '../out/characters');
const ASSETS = join(import.meta.dirname, '../../assets/characters');

it('makes the troll', async () => {
  mkdirSync(join(OUT, 'textures'), { recursive: true });
  const manifest = JSON.parse(
    readFileSync(join(ASSETS, 'manifest.json'), 'utf8'),
  ) as CharacterManifest;
  const packed = meshesOf(await readSkinnedGlb(join(ASSETS, manifest.files.skinned[TROLL_FRAME])));
  const { source } = manifest.skinned.find((m) => m.id === `eyes.${TROLL_FRAME}`)!;
  const rig = createRig(manifest.rigs[TROLL_FRAME]);
  const troll = await makeTroll(rig, packed.get(`eyes.${TROLL_FRAME}`)!, source, console.log);
  // The great beard is painted with the troll's hair.
  const beards = BODY_FRAMES.map((frame) => ({
    frame,
    rig: createRig(manifest.rigs[frame]),
  })).map((f) => ({ ...f, ...makeBeard(f.rig, f.frame) }));
  let bytes = 0;
  for (const b of beards) {
    const own = b.frame === TROLL_FRAME ? troll.meshes : [];
    const glb = await writeSkinnedGlb(b.rig, [...own, b.mesh]);
    writeFileSync(join(OUT, `draft-${b.frame}.glb`), glb);
    bytes += glb.length;
  }
  const images = await writeTrollImages(troll.images, OUT);
  const records = [...troll.records, ...beards.map((b) => b.record)];
  for (const r of records) console.log(`${r.part}: ${r.triangles.join(', ')} triangles`);
  console.log(
    `${(bytes / 1024).toFixed(0)} KB of meshes, ${(images / 1024).toFixed(0)} KB of images`,
  );
  const { colors } = TROLL_TEXTURE;
  writeFileSync(
    join(OUT, 'drafts.json'),
    JSON.stringify({
      skinned: records,
      parts: [{ ...TROLL_VEST, channels: Object.keys(colors) }],
      textures: [TROLL_TEXTURE],
    }),
  );
});
