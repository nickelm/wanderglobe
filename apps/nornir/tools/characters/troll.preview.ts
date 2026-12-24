/**
 * Makes the troll and the great beard alone (P-051), without the packs, for a look before the import:
 * `tools/out/characters/drafts.json` and `draft-<frame>.glb`, which DRAFT=1 of `look.preview.ts`
 * puts in the place of the committed ones.
 *
 * Env: ONLY=troll.smock,troll.greaves for some of its garments alone, in a few seconds.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { createRig } from '../../src/game/animation';
import type { CharacterManifest, TextureSet } from '../../src/game/character/manifest';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import { DYE_CHANNELS } from '../../src/game/items';
import { makeBeard } from './beard';
import type { SkinnedRecord } from './files';
import { readFrame, writeSkinnedGlb } from './skinGlb';
import type { NamedMesh } from './skinGlb';
import {
  makeTroll,
  makeTrollWear,
  TROLL_FRAME,
  TROLL_GEAR,
  TROLL_TEXTURE,
  writeTrollImages,
} from './troll/parts';

const OUT = join(import.meta.dirname, '../out/characters');
const ASSETS = join(import.meta.dirname, '../../assets/characters');

it('makes the troll', async () => {
  mkdirSync(join(OUT, 'textures'), { recursive: true });
  const manifest = JSON.parse(
    readFileSync(join(ASSETS, 'manifest.json'), 'utf8'),
  ) as CharacterManifest;
  const rigs = Object.fromEntries(BODY_FRAMES.map((f) => [f, createRig(manifest.rigs[f])]));
  const made = { meshes: [] as NamedMesh[], records: [] as SkinnedRecord[] };
  const textures: TextureSet[] = [];
  const only = process.env.ONLY?.split(',');
  if (only) Object.assign(made, await makeTrollWear(rigs[TROLL_FRAME], only));
  else {
    const packed = await readFrame(manifest, TROLL_FRAME);
    const { source } = manifest.skinned.find((m) => m.id === `eyes.${TROLL_FRAME}`)!;
    const eyes = packed.get(`eyes.${TROLL_FRAME}`)!;
    const troll = await makeTroll(rigs[TROLL_FRAME], eyes, source, console.log);
    // The great beard is painted with the troll's hair.
    const beards = BODY_FRAMES.map((frame) => makeBeard(rigs[frame], frame));
    made.meshes = [...troll.meshes, ...beards.map((b) => b.mesh)];
    made.records = [...troll.records, ...beards.map((b) => b.record)];
    textures.push(TROLL_TEXTURE);
    const bytes = await writeTrollImages(troll.images, OUT);
    console.log(`${(bytes / 1024).toFixed(0)} KB of images`);
  }
  for (const frame of BODY_FRAMES) {
    const own = new Set(made.records.filter((r) => r.frame === frame).map((r) => r.id));
    const glb = await writeSkinnedGlb(
      rigs[frame],
      made.meshes.filter((m) => own.has(m.id)),
    );
    writeFileSync(join(OUT, `draft-${frame}.glb`), glb);
    console.log(`${frame}: ${(glb.length / 1024).toFixed(0)} KB of meshes`);
  }
  for (const r of made.records) console.log(`${r.part}: ${r.triangles.join(', ')} triangles`);
  const parts = TROLL_GEAR.filter((p) => made.records.some((r) => r.part === p.id));
  writeFileSync(
    join(OUT, 'drafts.json'),
    JSON.stringify({
      skinned: made.records,
      parts: parts.map((p) => ({ ...p, channels: DYE_CHANNELS })),
      textures,
    }),
  );
});
