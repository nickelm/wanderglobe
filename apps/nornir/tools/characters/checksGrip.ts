/**
 * Whether what is held comes through the hand that holds it (P-051): the drawn weapon against the
 * drawn hand, as the figure stands with it. From the outside a ray goes in to the haft's own line
 * all round and along the fist: where the fingers go over the haft, it has to meet them first. The
 * slot between the fingertips and the palm is not asked: a thick haft is seen in it in any fist.
 */
import type { SkinnedMesh } from 'three/webgpu';
import type { EntitySkeleton } from '@nickelm/wanderglobe/render';
import { CharacterFigure } from '../../src/app/character/figure';
import type { CharacterAssets } from '../../src/app/character/assets';
import type { MeshLibrary } from '../../src/app/character/library';
import { buildLevel } from '../../src/app/character/merge';
import { HELD_SLOTS } from '../../src/app/character/plan';
import { gearInShape, shapeById } from '../../src/game/character/shapes';
import type { CheckedBody } from './checksBodies';
import { heldCast, throughSet } from './checksHeld';
import type { HeldWeapon } from './checksHeld';
import { bareSurface } from './checksLoad';
import { PosedTree } from './checksTree';
import { cross, dot, sub } from './vec';
import type { V3 } from './vec';

export interface HeldGrip {
  hand: 'right' | 'left';
  /** How much of the fingers lies over the haft where they are thinnest (m); below 0 it is seen. */
  cover: number;
}

/** Points round the haft and along it, and how far from its line a hand's skin is looked for (m). */
const ROUND = 24;
const ALONG = 12;
const REACH = 0.12;

/** How a body holds a weapon at the ready: each hand that is round it. */
export async function heldGrips(
  assets: CharacterAssets,
  library: MeshLibrary,
  who: CheckedBody,
  weapon: HeldWeapon,
): Promise<HeldGrip[]> {
  const of = heldCast(assets, who, weapon);
  const plan = who.shape
    ? assets.wardrobe.plan(
        who.looks,
        who.people,
        gearInShape(shapeById(who.shape.id)!, of.equipment),
      )
    : assets.wardrobe.plan(of.appearance, who.people, of.equipment);
  const { joints, weights, position, index } = buildLevel(plan.mesh, library, 0);
  const figure = new CharacterFigure(assets, bareSurface(assets), of);
  await figure.ready;
  const { rig, model } = figure.animator;
  const { palette } = (figure.object.children[0] as SkinnedMesh).skeleton as EntitySkeleton;
  throughSet(figure, (doing, at) => doing !== 'ready' || at < 0.7);

  const place = new Float32Array(position.length);
  for (let v = 0; v < position.length / 3; v++)
    for (let c = 0; c < 3; c++) {
      let s = 0;
      for (let k = v * 4; k < v * 4 + 4; k++) {
        const o = joints[k] * 16 + c;
        const [x, y, z] = position.subarray(v * 3, v * 3 + 3);
        if (weights[k])
          s +=
            weights[k] *
            (palette[o] * x + palette[o + 4] * y + palette[o + 8] * z + palette[o + 12]);
      }
      place[v * 3 + c] = s / 255;
    }
  const entry = rig.count + HELD_SLOTS.indexOf('mainHand');
  const boneOf = (v: number): string => {
    let best = v * 4;
    for (let k = v * 4; k < v * 4 + 4; k++) if (weights[k] > weights[best]) best = k;
    return rig.names[joints[best]] ?? '';
  };
  const held: number[] = [];
  const hands = { right: [] as number[], left: [] as number[] };
  for (let t = 0; t < index.length; t += 3) {
    const three = [index[t], index[t + 1], index[t + 2]];
    if (joints[index[t] * 4] === entry && weights[index[t] * 4] === 255) held.push(...three);
    const bone = /^(hand|index|middle|ring|pinky|thumb).*_([lr])$/.exec(boneOf(index[t]));
    if (bone) hands[bone[2] === 'r' ? 'right' : 'left'].push(...three);
  }
  const tree = (of: number[]) => new PosedTree(place, of, new Uint8Array(of.length / 3));
  const haft = tree(held);
  const m = palette;
  const at = entry * 16;
  const line = [m[at + 4], m[at + 5], m[at + 6]];
  const long = Math.hypot(...line);
  const way = line.map((v) => v / long) as unknown as V3;
  const from: V3 = [m[at + 12], m[at + 13], m[at + 14]];
  const beside = cross(way, Math.abs(way[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]);
  const bl = Math.hypot(...beside);
  const u = beside.map((v) => v / bl) as unknown as V3;
  const w = cross(way, u);
  const out: HeldGrip[] = [];
  for (const hand of ['right', 'left'] as const) {
    // Between the first joints of the outer fingers: beyond them the hand ends and the haft goes on.
    const s = hand === 'right' ? 'r' : 'l';
    const joint = (bone: string) =>
      Array.from(model.t.subarray(rig.index(bone) * 3, rig.index(bone) * 3 + 3)) as unknown as V3;
    const along = ['index', 'pinky'].map((f) => dot(sub(joint(`${f}_01_${s}`), from), way));
    const skin = tree(hands[hand]);
    const over = new Set<number>();
    hands[hand].forEach((v, i) => {
      if (i % 3 === 0 && /^(index|middle|ring|pinky)_0[12]/.test(boneOf(v))) over.add(i / 3);
    });
    let cover = Infinity;
    let [all, round] = [0, 0];
    for (let i = 0; i < ALONG; i++) {
      const y = along[0] + ((along[1] - along[0]) * (i + 0.5)) / ALONG;
      const p = way.map((v, k) => from[k] + v * y);
      for (let j = 0; j < ROUND; j++) {
        const a = (2 * Math.PI * j) / ROUND;
        const d = u.map((v, k) => v * Math.cos(a) + w[k] * Math.sin(a));
        // From outside in, so that the first skin met is the outer one.
        const o = p.map((v, k) => v + d[k] * REACH);
        const ray = (t: PosedTree) =>
          t.ray(o[0], o[1], o[2], -d[0], -d[1], -d[2], REACH, 0, 1) ? REACH - t.distance : null;
        const [wood, flesh] = [ray(haft), ray(skin)];
        if (wood === null) continue;
        all++;
        if (flesh !== null) round++;
        if (flesh !== null && over.has(skin.triangle)) cover = Math.min(cover, flesh - wood);
      }
    }
    // A hand that has let go is not round it.
    if (round > all / 2) out.push({ hand, cover });
  }
  figure.dispose();
  return out;
}
