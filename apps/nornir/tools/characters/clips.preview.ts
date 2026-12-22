/**
 * Builds `assets/characters/clips.glb` (P-051) from the animation libraries and the clips made in
 * code, and reports its size, its keys and what each role is filled with.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { clipTable } from './clipTable';
import { collectClips, writeClips } from './clips';
import { readLibrary } from './clipsLib';
import { readClipFile } from './clipsRead';
import type { ClipFile } from './clipsRead';
import { keptRigs, packsFolder } from './rig';
import {
  buildClip,
  ClipSet,
  CLIP_ROLES,
  createRig,
  describeReport,
  measureFootSlide,
} from '../../src/game/animation';
import { writeJson } from './writeJson';
import type { ClipTable } from '../../src/game/animation';

it('builds clips.glb', async () => {
  const lib = await readLibrary(packsFolder());
  const clips = collectClips(lib);
  const { glb, records, keys } = await writeClips(lib.rig, clips);
  const folder = join(import.meta.dirname, '../../assets/characters');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'clips.glb'), glb);
  const facts = { clips: records, clipTable: clipTable(clips) };
  // What the manifest says of the clips, kept for its writer and for the tests.
  await writeJson(join(import.meta.dirname, 'clipsRecords.json'), facts);
  const json = new DataView(glb.buffer).getUint32(12, true);
  let [kept, all] = [0, 0];
  for (const [k, n] of keys.values()) [kept, all] = [kept + k, all + n];
  report(await readClipFile(join(folder, 'clips.glb'), records), facts.clipTable);
  console.log(
    `${glb.length} bytes, ${json} of them JSON; ${records.length} clips, ${kept} of ${all} frames kept`,
  );
});

/** What fills each role on both canonical rigs, and how far the standing feet slide in a step. */
function report(file: ClipFile, table: ClipTable): void {
  for (const [frame, data] of Object.entries(keptRigs())) {
    const rig = createRig(data);
    const clips = [...file.clips.values()].map((c) => buildClip(rig, c, { from: file.rig }));
    const set = new ClipSet(rig, clips, table);
    console.log(`${frame}: ${CLIP_ROLES.length} roles`, describeReport(set.report).join('; '));
    for (const c of clips) {
      const v = Math.hypot(c.speed.x, c.speed.z);
      if (!c.loop || v < 0.3) continue;
      const mm = measureFootSlide(c, rig) * 1000;
      const steps = c.markers.footDownL.length + c.markers.footDownR.length;
      console.log(
        `  ${c.name.padEnd(20)} ${v.toFixed(2)} m/s, ${steps} steps, slides ${mm.toFixed(0)} mm a step`,
      );
    }
  }
}
