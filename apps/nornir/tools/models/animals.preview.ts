/**
 * Writes the animals beside the wolf (`animals.ts`): `assets/animals/<id>.<digest>.glbz` and their list,
 * `src/app/proving/animalFiles.ts`, from the pack's glTF folder. The same bytes every time.
 *
 *     PACK=<folder with Fox.gltf, Deer.gltf, …> npx vitest run --config apps/nornir/vitest.tools.config.ts tools/models/animals.preview.ts
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { digestOf, pack } from '../characters/files';
import { ANIMAL_ASSETS, ANIMALS, readModel } from './animals';
import { packAnimal } from './wolf';

const PACK = process.env.PACK;

it.runIf(PACK)('packs the animals', () => {
  mkdirSync(ANIMAL_ASSETS, { recursive: true });
  const names: string[] = [];
  const lines: string[] = [];
  for (const [id, a] of Object.entries(ANIMALS)) {
    const source = Uint8Array.from(readFileSync(join(PACK!, a.file)));
    expect(createHash('sha256').update(source).digest('hex'), `another ${a.file}`).toBe(a.sha256);
    const glb = packAnimal(readModel(source), a);
    const packed = pack(glb);
    const name = `${id}.${digestOf(glb)}.glbz`;
    names.push(name);
    lines.push(`  ${id}: 'animals/${name}',`);
    writeFileSync(join(ANIMAL_ASSETS, name), packed);
    console.log(
      `${name}: source ${source.length}, unpacked ${glb.length}, packed ${packed.length}`,
    );
  }
  for (const f of readdirSync(ANIMAL_ASSETS))
    if (!names.includes(f)) rmSync(join(ANIMAL_ASSETS, f));
  writeFileSync(
    join(import.meta.dirname, '../../src/app/proving/animalFiles.ts'),
    `/** The animals' files under the site's base, written by \`tools/models/animals.preview.ts\`. */\nexport const ANIMAL_FILES = {\n${lines.join('\n')}\n} as const;\n`,
  );
});
