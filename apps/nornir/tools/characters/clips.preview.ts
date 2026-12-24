/**
 * Builds the clips' files (P-051; `files.ts` says which holds what) from the animation libraries
 * and the clips made in code, and reports their sizes, their keys and what each role is filled with.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { draugClips } from './authoredFoes';
import { trollClips } from './authoredTroll';
import { clipTable } from './clipTable';
import { closeLoops, collectClips, writeClips } from './clips';
import { readLibrary } from './clipsLib';
import type { DenseClip } from './clipsLib';
import { readClipFiles } from './clipsRead';
import type { ClipFile } from './clipsRead';
import { clipFiles, emptyWork, workFile } from './files';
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
import type { ClipTable, Rig } from '../../src/game/animation';

it('builds the clips', async () => {
  const packs = packsFolder();
  const lib = await readLibrary(packs);
  const clips = collectClips(lib);
  const table = clipTable(clips);
  emptyWork('clips');
  const own = await trollClips(lib, clips, createRig(keptRigs().masculine), packs);
  const ownTable = clipTable(own.clips, own.table);
  const { records, paths } = await writeFiles(lib.rig, clips, table);
  const troll = await writeFiles(own.rig, own.clips, ownTable, 'troll');
  const foe = draugClips(lib, clips);
  closeLoops(foe.rig, foe.clips);
  const draugTable = clipTable(foe.clips, foe.table);
  const draug = await writeFiles(foe.rig, foe.clips, draugTable, 'draug');
  // What the manifest says of the clips, kept for its writer and for the tests.
  await writeJson(join(import.meta.dirname, 'clipsRecords.json'), {
    clips: records,
    clipTable: table,
    peopleClips: {
      troll: { clips: troll.records, table: ownTable },
      draug: { clips: draug.records, table: draugTable },
    },
  });
  report(await readClipFiles(paths, records), table);
});

type Records = Awaited<ReturnType<typeof writeClips>>['records'];

/** Writes the clips made on one rig, each group into its file. */
async function writeFiles(
  rig: Rig,
  clips: readonly DenseClip[],
  table: ClipTable,
  people?: string,
): Promise<{ records: Records; paths: string[] }> {
  const fileOf = clipFiles(
    clips.map((c) => c.name),
    table,
    people,
  );
  const paths: string[] = [];
  const records: Records = [];
  for (const file of [...new Set(fileOf.values())].sort()) {
    const mine = clips.filter((c) => fileOf.get(c.name) === file);
    const { glb, records: own, keys } = await writeClips(rig, mine);
    const path = workFile(`clips/${file.replace('clips.', '')}.glb`);
    writeFileSync(path, glb);
    paths.push(path);
    records.push(...own);
    let [kept, all] = [0, 0];
    for (const [k, n] of keys.values()) [kept, all] = [kept + k, all + n];
    console.log(
      `${file}: ${glb.length} bytes, ${own.length} clips, ${kept} of ${all} frames kept: ${own.map((r) => r.name).join(', ')}`,
    );
  }
  // As they were collected: a table of 101 lines stays as it was when a clip changes its file.
  const order = new Map(clips.map((c, i) => [c.name, i]));
  records.sort((a, b) => order.get(a.name)! - order.get(b.name)!);
  return { records, paths };
}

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
