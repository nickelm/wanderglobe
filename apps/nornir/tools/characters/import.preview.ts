/**
 * The whole character import (P-051), one step after the other: textures, the rigs, clips, the
 * skinned meshes with our own garments, the rigid parts, and the manifest that names them all.
 *
 *     PACKS=<folder of the unpacked packs> npx vitest run \
 *       --config apps/nornir/vitest.tools.config.ts tools/characters/import.preview.ts
 *
 * The same packs and specs give the same bytes. Env: those of the steps, and FROM=clips to start
 * at a step (textures, rigCheck, clips, skinned, rigid, manifest) and keep what is before it.
 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, it } from 'vitest';
import { writeManifest } from './manifestWrite';

const STEPS = {
  textures: () => import('./textures.preview'),
  rigCheck: () => import('./rigCheck.preview'),
  clips: () => import('./clips.preview'),
  skinned: () => import('./skinned.preview'),
  rigid: () => import('./rigid.preview'),
};

// A step that fails stops the rest, which would build on the files of an earlier run.
let failed = false;
beforeEach(({ onTestFailed, skip }) => {
  onTestFailed(() => {
    failed = true;
  });
  if (failed) skip('a step before it failed');
});

// Each step is a test file of its own; importing it here adds its tests in this order.
const from = process.env.FROM ?? 'textures';
const names = Object.keys(STEPS) as (keyof typeof STEPS)[];
if (from !== 'manifest' && !names.includes(from as keyof typeof STEPS))
  throw new Error(`FROM is one of ${names.join(', ')}, manifest`);
for (const name of from === 'manifest' ? [] : names.slice(names.indexOf(from as 'clips')))
  await STEPS[name]();

it('writes the manifest', async () => {
  const m = await writeManifest();
  console.log(
    `${m.textures.length} texture sets, ${m.skinned.length} skinned and ${m.rigid.length} rigid meshes, ${m.clips.length} clips, ${m.parts.length} parts`,
  );
  const folder = join(import.meta.dirname, '../../assets/characters');
  let sum = 0;
  for (const name of readdirSync(folder, { recursive: true }).map(String).sort()) {
    const path = join(folder, name);
    if (!statSync(path).isFile()) continue;
    const data = readFileSync(path);
    sum += data.length;
    const digest = createHash('sha256').update(data).digest('hex').slice(0, 16);
    console.log(`${digest} ${String(data.length).padStart(9)} ${name}`);
  }
  console.log(`${sum} bytes`);
});
