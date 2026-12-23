/**
 * Builds the rigid parts of Nornir's characters (P-051, section 7): our own from
 * `specs/*.json` and the packs' weapons and tools, with the sockets they hang from.
 *
 *     PACKS=<folder of the unpacked packs> npx vitest run \
 *       --config apps/nornir/vitest.tools.config.ts tools/characters/rigid.preview.ts
 *
 * Writes a GLB for each family of parts and the texture set `nornir`, for `manifestWrite.ts` to put
 * into the assets, and tools/out/characters/rigid.json (the manifest's rigid meshes, parts, sockets
 * and texture set).
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DYE_CHANNELS, ITEM_TYPES } from '../../src/game/items';
import type { Part } from '../../src/game/items';
import type { TextureSet } from '../../src/game/character/manifest';
import { assembleItem } from '../../src/game/character/assembly';
import { emptyWork, OUT, rigidFile, workFile } from './files';
import type { RigidRecord } from './files';
import { packRigids } from './rigidProps';
import { boundsOf, triangleCount, writeRigidGlb } from './rigidMesh';
import type { RigidGeometry } from './rigidMesh';
import { packsFolder } from './rig';
import { rigSockets } from './sockets';
import { readSpecs } from './spec';
import { buildPart, channelsOf, jointsOf } from './specBuild';
import { paintSheet, writeSheet } from './specTexture';

const out = join(OUT, 'rigid.json');

/** The parts a part made for some outlines alone goes with; undefined where it goes with all. */
function facesOf(p: Part, parts: readonly Part[], rigid: readonly RigidRecord[]) {
  const shapes = rigid.filter((m) => m.part === p.id).map((m) => m.shape);
  if (shapes.includes(undefined)) return undefined;
  const under = parts
    .filter((q) => q.types.some((t) => p.types.includes(t)))
    .map((q) => rigid.find((m) => m.part === q.id)!)
    .filter((m) => m.joints?.[p.slot]);
  const fit = under.filter((m) => shapes.includes(m.shape));
  return fit.length < under.length ? fit.map((m) => m.part) : undefined;
}

describe('rigid parts', () => {
  it('builds the parts, the sheet and the sockets', async () => {
    const packs = packsFolder();
    const library = readSpecs();
    const rigid: RigidRecord[] = [];
    const parts: Part[] = [];
    const meshes: { name: string; geometry: RigidGeometry }[] = [];
    const add = (
      record: Omit<RigidRecord, 'triangles' | 'min' | 'max'>,
      levels: RigidGeometry[],
    ) => {
      rigid.push({ ...record, triangles: levels.map(triangleCount), ...boundsOf(levels[0]) });
      levels.forEach((geometry, i) =>
        meshes.push({ name: i === 0 ? record.id : `${record.id}.lod${i}`, geometry }),
      );
    };
    for (const spec of library.parts) {
      const joints = jointsOf(spec, library);
      const own = channelsOf(spec, library);
      parts.push({
        id: spec.id,
        slot: spec.slot,
        types: spec.types,
        covers: [],
        channels: DYE_CHANNELS.filter((c) => own.has(c)),
      });
      for (const shape of spec.shapes ?? [spec.shape])
        add(
          {
            id: spec.shapes ? `${spec.id}@${shape}` : spec.id,
            part: spec.id,
            texture: 'nornir',
            ...(Object.keys(joints).length > 0 ? { joints } : {}),
            ...(shape ? { shape } : {}),
            source: { pack: 'nornir', file: library.files[spec.id] },
          },
          [buildPart(spec, library, 0, shape), buildPart(spec, library, 1, shape)],
        );
    }
    for (const p of await packRigids(packs)) {
      parts.push(p.part);
      add(p.mesh, p.levels);
    }
    for (const p of parts) p.goesWith = facesOf(p, parts, rigid);
    const sockets = await rigSockets(packs);
    const texture: TextureSet = {
      id: 'nornir',
      mask: 'textures/nornir.mask.webp',
      surface: 'textures/nornir.surface.webp',
      colors: { primary: '#a3a9ae', secondary: '#7b5038', metal: '#94744c', accent: '#c08d47' },
      source: { pack: 'nornir', file: 'apps/nornir/tools/characters/specTexture.ts' },
    };
    emptyWork('rigid');
    let bytes = 0;
    for (const file of new Set(rigid.map(rigidFile))) {
      const glb = await writeRigidGlb(meshes.filter((m) => rigidFile({ id: m.name }) === file));
      writeFileSync(workFile(`rigid/${file.replace('rigid.', '')}.glb`), glb);
      bytes += glb.length;
    }
    await writeSheet(paintSheet(), workFile(texture.mask), workFile(texture.surface));
    writeFileSync(
      out,
      JSON.stringify({ rigid, parts, sockets, textures: [texture] }, null, 1) + '\n',
    );

    for (const m of rigid) console.log(m.id.padEnd(30), m.triangles.join(' / '));
    console.log(`${rigid.length} meshes, ${parts.length} parts, ${(bytes / 1024).toFixed(0)} KB`);
    for (const type of ITEM_TYPES.filter((t) => t.weaponClass || t.offHandClass)) {
      let ways: Part[][] = [[]];
      for (const slot of type.parts) {
        const fit = parts.filter((p) => p.slot === slot.id && p.types.includes(type.id));
        ways = ways.flatMap((w) => fit.map((p) => [...w, p]));
      }
      const most = [0, 1].map((level) =>
        Math.max(
          ...ways.map((w) =>
            assembleItem(w, rigid).reduce((s, m) => s + m.mesh.triangles[level], 0),
          ),
        ),
      );
      console.log(`${type.id}: ${ways.length} ways, at most ${most.join(' / ')} triangles`);
      expect(most[0], type.id).toBeLessThan(900);
      expect(most[1], type.id).toBeLessThan(250);
    }
  });
});
