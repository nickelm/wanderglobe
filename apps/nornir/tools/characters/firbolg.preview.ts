/**
 * Makes the firbolg's heads alone (WP-2.243), without the packs, for a look before the import:
 * drafts in `tools/out/characters/`, which DRAFT=1 of `figure.preview.ts` puts beside the
 * committed meshes.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { createRig } from '../../src/game/animation';
import type { CharacterManifest } from '../../src/game/character/manifest';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import { FIRBOLG_TEXTURE, makeFirbolg, writeFirbolgImages } from './firbolg/make';
import { readFrame, writeSkinnedGlb } from './skinGlb';

const OUT = join(import.meta.dirname, '../out/characters');
const ASSETS = join(import.meta.dirname, '../../assets/characters');

it('makes the heads', async () => {
  mkdirSync(join(OUT, 'textures'), { recursive: true });
  const manifest = JSON.parse(
    readFileSync(join(ASSETS, 'manifest.json'), 'utf8'),
  ) as CharacterManifest;
  const [masculine, feminine] = await Promise.all(
    BODY_FRAMES.map(async (frame) => {
      const packed = await readFrame(manifest, frame);
      return {
        rig: createRig(manifest.rigs[frame]),
        body: packed.get(`body.${frame}`)!,
        eyes: packed.get(`eyes.${frame}`)!,
      };
    }),
  );
  const bodies = { masculine, feminine };
  const made = await makeFirbolg(
    bodies,
    (frame) => manifest.skinned.find((m) => m.id === `eyes.${frame}`)!.source,
    console.log,
  );
  await writeFirbolgImages(made.images, OUT);
  for (const frame of BODY_FRAMES) {
    const own = new Set(made.records.filter((r) => r.frame === frame).map((r) => r.id));
    const glb = await writeSkinnedGlb(
      bodies[frame].rig,
      made.meshes.filter((m) => own.has(m.id)),
    );
    writeFileSync(join(OUT, `draft-${frame}.glb`), glb);
  }
  for (const r of made.records) console.log(`${r.id}: ${r.triangles.join(', ')} triangles`);
  writeFileSync(
    join(OUT, 'drafts.json'),
    JSON.stringify({ skinned: made.records, parts: [], textures: [FIRBOLG_TEXTURE] }),
  );
});
