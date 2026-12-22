/**
 * Checks the finished GLBs in poses (P-051): counts the points of a lower layer that come through
 * the one above it, bodies under garments and garments under garments, at both builds, and writes
 * the poses' matrices for a look (`tools/out/characters/poses.json`). Run after `skinned` and
 * `clips`. A point counts where cloth lay over it in the bind pose, none does in the pose, and
 * cloth lies close beneath it instead.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import {
  buildClip,
  createModelPose,
  createPose,
  createProportions,
  createRig,
  forwardKinematics,
  modelMatrices,
  sampleClip,
  skinningPalette,
} from '../../src/game/animation';
import { BODY_FRAMES } from '../../src/game/character/peoples';
import { BODY_REGIONS } from '../../src/game/items';
import type { BodyRegion } from '../../src/game/items';
import { readClipFile } from './clipsRead';
import { TriangleTree } from './fitGeometry';
import { canonicalRigs, packsFolder } from './rig';
import { meshesOf, readSkinnedGlb } from './skinGlb';
import { positionsAt, skinMesh, smoothNormals, subMesh, triangleCount, weld } from './skinMesh';
import type { MeshData } from './skinMesh';

const OUT = join(import.meta.dirname, '../out/characters');
const ASSETS = join(import.meta.dirname, '../../assets/characters');

/** Clip and share of its length. */
const POSES: Record<string, readonly [string, number]> = {
  idle: ['Idle_Loop', 0],
  walk: ['Walk_Loop', 0.25],
  run: ['Jog_Fwd_Loop', 0.3],
  sprint: ['Sprint_Loop', 0.3],
  crouch: ['Crouch_Idle_Loop', 0],
  kneel: ['Fixing_Kneeling', 0.5],
  sit: ['Sitting_Idle_Loop', 0.5],
  roll: ['Roll', 0.45],
  slash: ['Sword_Slash_A', 0.5],
  chop: ['TwoHanded_Chop', 0.35],
  cheer: ['Cheer', 0.5],
  bow: ['Bow_Shot', 0.4],
  land: ['Jump_Land', 0.2],
  dance: ['Dance_Loop', 0.5],
};

const SETS: Record<string, readonly string[]> = {
  peasant: ['peasant.tunic', 'peasant.trousers', 'peasant.boots', 'peasant.gloves'],
  ranger: [
    'ranger.jerkin',
    'ranger.breeches',
    'ranger.boots',
    'ranger.gloves',
    'ranger.bracers',
    'ranger.belt',
    'ranger.pauldrons',
    'ranger.kneepads',
    'ranger.hood',
  ],
  mixed: ['peasant.tunic', 'ranger.breeches', 'peasant.boots', 'ranger.gloves', 'ranger.belt'],
  other: ['ranger.jerkin', 'peasant.trousers', 'ranger.boots', 'peasant.gloves'],
};

/** Which piece of cloth lies over which, beside the skin under all. */
const OVER: readonly [string, string][] = [
  ['trousers|breeches', 'boots'],
  ['trousers|breeches', 'tunic|jerkin'],
  ['trousers|breeches', 'kneepads'],
  ['tunic|jerkin', 'belt'],
  ['jerkin', 'bracers'],
  ['tunic|jerkin', 'pauldrons'],
];

const REACH = { over: 0.06, under: 0.03 };

function through(lower: MeshData, upper: MeshData, build: number, matrices: Float64Array): number {
  const { id } = weld(lower.position);
  const shape = (m: MeshData, posed: boolean) => {
    const at = {
      ...m,
      position: positionsAt(m, build),
      buildPosition: undefined,
      buildNormal: undefined,
    };
    return posed ? skinMesh(at, matrices).position : at.position;
  };
  const side = (posed: boolean) => {
    const p = shape(lower, posed);
    return {
      skin: new TriangleTree(p, lower.index),
      n: smoothNormals(p, lower.index, id),
      cloth: new TriangleTree(shape(upper, posed), upper.index),
    };
  };
  const [bind, pose] = [side(false), side(true)];
  const third: [number, number, number] = [1 / 3, 1 / 3, 1 / 3];
  let count = 0;
  for (let t = 0; t < triangleCount(lower); t++) {
    const hits = (s: typeof bind, way: number, reach: number) => {
      const o = s.skin.at(t, third);
      const n = s.skin.normal(t);
      return (
        s.cloth.ray(
          o,
          n.map((v) => v * way),
          0,
          reach,
        ).length > 0
      );
    };
    if (hits(bind, 1, REACH.over) && !hits(pose, 1, REACH.over) && hits(pose, -1, REACH.under))
      count++;
  }
  return count;
}

it('counts what comes through', async () => {
  const rigs = await canonicalRigs(packsFolder());
  const { clips: records } = JSON.parse(
    readFileSync(join(import.meta.dirname, 'clipsRecords.json'), 'utf8'),
  );
  const file = await readClipFile(join(ASSETS, 'clips.glb'), records);
  const { parts } = JSON.parse(readFileSync(join(OUT, 'skinned.json'), 'utf8')) as {
    parts: { id: string; covers: BodyRegion[] }[];
  };
  const palettes: Record<string, Record<string, number[]>> = {};
  const lines: string[] = [];
  for (const frame of BODY_FRAMES) {
    const rig = createRig(rigs[frame]);
    const meshes = meshesOf(await readSkinnedGlb(join(ASSETS, `${frame}.glb`)));
    const poses = new Map<string, Float64Array>();
    palettes[frame] = {};
    for (const [name, [clip, share]] of Object.entries(POSES)) {
      const c = buildClip(rig, file.clips.get(clip)!, { from: file.rig });
      const pose = createPose(rig);
      sampleClip(c, rig, share * c.duration, pose);
      const model = createModelPose(rig);
      const body = createProportions(rig);
      forwardKinematics(rig, pose, body, model);
      const m = new Float32Array(rig.count * 16);
      modelMatrices(model, body, m);
      const palette = new Float32Array(rig.count * 16);
      skinningPalette(rig, m, palette);
      poses.set(name, Float64Array.from(palette));
      palettes[frame][name] = Array.from(palette, (v) => Math.round(v * 1e6) / 1e6);
    }
    for (const [set, ids] of Object.entries(SETS)) {
      const hidden = new Set(ids.flatMap((id) => parts.find((p) => p.id === id)!.covers));
      const body = meshes.get(`body.${frame}`)!;
      const skin = subMesh(body, (t) => !hidden.has(BODY_REGIONS[body.region![body.index[t * 3]]]));
      const pairs: [string, MeshData, string][] = ids.map((id) => ['skin', skin, id]);
      for (const [a, b] of OVER)
        for (const lower of ids.filter((id) => new RegExp(a).test(id)))
          for (const upper of ids.filter((id) => new RegExp(b).test(id)))
            pairs.push([lower, meshes.get(`${lower}.${frame}`)!, upper]);
      for (const [lower, m, upper] of pairs) {
        const over = meshes.get(`${upper}.${frame}`)!;
        const counts: string[] = [];
        for (const [name, matrices] of poses) {
          const n = [0, 1].map((build) => through(m, over, build, matrices));
          if (n[0] + n[1] > 0) counts.push(`${name} ${n.join('/')}`);
        }
        lines.push(
          `${frame} ${set}: ${lower} (${triangleCount(m)}) under ${upper}: ${counts.join(', ') || 'none'}`,
        );
      }
    }
  }
  writeFileSync(join(OUT, 'poses.json'), JSON.stringify(palettes));
  console.log(lines.join('\n'));
}, 300_000);
