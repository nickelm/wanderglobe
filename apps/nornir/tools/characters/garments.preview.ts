/**
 * Makes our own garments alone (P-051), in seconds, to work on a spec: from the bodies and
 * outfits of the last `PLAIN=1` run of `skinned.preview.ts`. Writes
 * `tools/out/characters/garments-<frame>.glb` and `garments.json`, which `look.preview.ts` draws
 * with DRAFT=1. The committed files come from `import.preview.ts`.
 *
 * Env: ONLY=nornir.robe,nornir.cloak for some of them.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { createRig } from '../../src/game/animation';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import type { SkinnedMesh } from '../../src/game/character/manifest';
import type { Part } from '../../src/game/items';
import { makeGarments } from './garmentParts';
import { channelsOfGarment } from './garmentSpec';
import { keptRigs } from './rig';
import { meshesOf, readSkinnedGlb, writeSkinnedGlb } from './skinGlb';
import { triangleCount } from './skinMesh';

const OUT = join(import.meta.dirname, '../out/characters');

it('makes the garments', async () => {
  const rigs = keptRigs();
  const only = process.env.ONLY?.split(',');
  const skinned: SkinnedMesh[] = [];
  const parts: Part[] = [];
  for (const frame of BODY_FRAMES) {
    const rig = createRig(rigs[frame]);
    const plain = meshesOf(await readSkinnedGlb(join(OUT, `plain-${frame}.glb`)));
    const worn = new Map([...plain].map(([id, m]) => [id.slice(0, -frame.length - 1), m]));
    const own = await makeGarments({ rig, body: worn.get('body')!, worn }, only);
    for (const g of own) {
      console.log(
        `${g.spec.id}.${frame}: ${g.levels.map(triangleCount).join(', ')}; covers ${g.covers.join(', ')}`,
      );
      skinned.push({
        id: `${g.spec.id}.${frame}`,
        frame,
        kind: 'gear',
        part: g.spec.id,
        texture: 'nornir',
        build: g.levels[0].buildPosition !== undefined,
        triangles: g.levels.map(triangleCount),
        doubleSided: g.spec.doubleSided ?? true,
        source: { pack: 'nornir', file: g.file },
      });
      const other = parts.find((p) => p.id === g.spec.id);
      if (other) other.covers = other.covers.filter((r) => g.covers.includes(r));
      else
        parts.push({
          id: g.spec.id,
          slot: g.spec.slot,
          types: g.spec.types,
          covers: g.covers,
          channels: channelsOfGarment(g.spec),
        });
    }
    writeFileSync(
      join(OUT, `garments-${frame}.glb`),
      await writeSkinnedGlb(
        rig,
        own.map((g) => ({ id: `${g.spec.id}.${frame}`, levels: g.levels })),
        false,
      ),
    );
  }
  writeFileSync(join(OUT, 'garments.json'), JSON.stringify({ skinned, parts }, null, 1));
});
