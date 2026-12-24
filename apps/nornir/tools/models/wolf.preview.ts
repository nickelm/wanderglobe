/**
 * Writes the proving ground's wolf (`wolf.ts`): `assets/models/wolf.<digest>.glbz` from
 * `source/wolf.glb`, and takes out the file it replaces. The same bytes every time.
 *
 *     npx vitest run --config apps/nornir/vitest.tools.config.ts tools/models/wolf.preview.ts
 *
 * After it, put the name it prints into `WOLF_MODEL_PATH` (`src/app/proving/gltfWolf.ts`),
 * `assets/PROVENANCE.md` and `THIRD_PARTY.md`; `tests/wolfModel.test.ts` says which is stale.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { digestOf, pack } from '../characters/files';
import { packWolf, readGlb, WOLF_ASSETS, WOLF_SOURCE, WOLF_SOURCE_SHA256 } from './wolf';

it('packs the wolf', () => {
  const source = Uint8Array.from(readFileSync(WOLF_SOURCE));
  expect(createHash('sha256').update(source).digest('hex'), 'another source').toBe(
    WOLF_SOURCE_SHA256,
  );
  const glb = packWolf(source);
  const packed = pack(glb);
  const name = `wolf.${digestOf(glb)}.glbz`;
  mkdirSync(WOLF_ASSETS, { recursive: true });
  for (const f of readdirSync(WOLF_ASSETS))
    if (f.startsWith('wolf.') && f !== name) rmSync(join(WOLF_ASSETS, f));
  writeFileSync(join(WOLF_ASSETS, name), packed);

  const { json } = readGlb(glb);
  const clips = json.animations.map((a) => `${a.name} ${a.channels.length}`);
  const channels = json.animations.reduce((n, a) => n + a.channels.length, 0);
  console.log(
    [
      `models/${name}`,
      `source ${source.length} bytes, unpacked ${glb.length}, packed ${packed.length}`,
      `${channels} channels (${clips.join(', ')})`,
      `${json.accessors.length} accessors, ${json.bufferViews.length} buffer views`,
    ].join('\n'),
  );
});
