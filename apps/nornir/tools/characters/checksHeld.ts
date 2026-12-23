/**
 * How deep what is held goes into who holds it (P-051): each people through a weapon class's
 * whole set at the rules' own times, the drawn mesh of the weapon against the drawn mesh of the
 * bare body. A point of the weapon is inside where most ways out of it leave the body through
 * its back faces; how deep is the shortest of them. Hands and forearms do not count: they hold it.
 */
import type { SkinnedMesh } from 'three/webgpu';
import type { EntitySkeleton } from '@nickelm/wanderglobe/render';
import type { CharacterAssets } from '../../src/app/character/assets';
import { CharacterFigure } from '../../src/app/character/figure';
import type { MeshLibrary } from '../../src/app/character/library';
import { buildLevel, shownTriangles } from '../../src/app/character/merge';
import { HELD_SLOTS } from '../../src/app/character/plan';
import type { AnimWeaponClass, DriveEvent } from '../../src/game/animation';
import { defaultAppearance } from '../../src/game/character/appearance';
import { PEOPLES } from '../../src/game/character/peoples';
import type { People } from '../../src/game/character/peoples';
import { emptyEquipment } from '../../src/game/items';
import { cast } from './figureStage';
import { bareSurface } from './checksLoad';
import { PosedTree } from './checksTree';

export interface HeldDepth {
  people: string;
  frame: string;
  weapon: string;
  /** What was going on: `draw`, `attack 1`, `cast release`, … */
  doing: string;
  /** The deepest point of the weapon inside the body (m), when (s into it), and by which bone. */
  depth: number;
  at: number;
  bone: string;
  clip: string;
}

/** What is done one after the other, how long each is looked at (s), and how it is told. */
const SET: readonly { doing: string; lasts: number; tell: readonly DriveEvent[] }[] = [
  { doing: 'draw', lasts: 1.3, tell: [{ type: 'draw' }] },
  { doing: 'ready', lasts: 0.8, tell: [] },
  { doing: 'attack 1', lasts: 1.7, tell: [{ type: 'attack', windup: 0.35, variant: 1 }] },
  { doing: 'attack 2', lasts: 1.7, tell: [{ type: 'attack', windup: 0.35, variant: 2 }] },
  { doing: 'attack 3', lasts: 1.7, tell: [{ type: 'attack', windup: 0.35, variant: 3 }] },
  { doing: 'block', lasts: 0.8, tell: [{ type: 'block', on: true }] },
  { doing: 'unblock', lasts: 0.5, tell: [{ type: 'block', on: false }] },
  { doing: 'cast', lasts: 1.5, tell: [{ type: 'castStart' }] },
  { doing: 'cast release', lasts: 1.2, tell: [{ type: 'castRelease' }] },
  { doing: 'sheathe', lasts: 1.1, tell: [{ type: 'sheathe' }] },
];
const DT = 1 / 60;
/** Every so many frames are looked at. */
const EVERY = 2;

/** Ways out of a point: the corners and the faces of a cube. */
const WAYS = [-1, 0, 1]
  .flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z])))
  .filter((v) => [1, 3].includes(Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2])))
  .map((v) => v.map((c) => c / Math.hypot(...v)));

/** One people with one class of weapon, bare. */
export async function heldDepths(
  assets: CharacterAssets,
  library: MeshLibrary,
  people: People,
  weapon: Exclude<AnimWeaponClass, 'unarmed'>,
  frame = people.frames[0],
): Promise<HeldDepth[]> {
  const look = { ...defaultAppearance(people, assets.available), body: { frame } };
  const armed = cast(assets, { people: people.id, frame, weapon, offHand: 'none' }, 3).equipment;
  const gear = emptyEquipment();
  gear.items.mainHand = armed.items.mainHand;
  const plan = assets.wardrobe.plan(look, people, gear);
  const built = buildLevel(plan.mesh, library, 0);
  const figure = new CharacterFigure(assets, bareSurface(assets), {
    appearance: look,
    equipment: gear,
  });
  await figure.ready;
  const { rig } = figure.animator;
  const entry = rig.count + HELD_SLOTS.indexOf('mainHand');

  // Which triangles are the body, and which vertices the weapon.
  const { joints, weights, position, index } = built;
  const strongest = (v: number) => {
    let best = v * 4;
    for (let k = v * 4; k < v * 4 + 4; k++) if (weights[k] > weights[best]) best = k;
    return joints[best];
  };
  const body: number[] = [];
  let t = 0;
  for (const piece of plan.mesh.pieces) {
    const n = shownTriangles(piece, library.get(piece.mesh, 0)!).length;
    const mine = /^(body|troll\.body)/.test(piece.mesh);
    for (let i = 0; i < n; i++, t++) {
      const bone = rig.names[strongest(index[t * 3])] ?? '';
      if (mine && !/^(lowerarm|hand|index|middle|ring|pinky|thumb)/.test(bone))
        body.push(index[t * 3], index[t * 3 + 1], index[t * 3 + 2]);
    }
  }
  const all = Array.from({ length: position.length / 3 }, (_, v) => v).filter(
    (v) => joints[v * 4] === entry && weights[v * 4] === 255,
  );
  const held = all.filter((_, i) => i % Math.max(1, Math.round(all.length / 220)) === 0);
  const verts = [...new Set([...body, ...held])];
  const place = new Float32Array(position.length);
  const skin = (m: Float32Array) => {
    for (const v of verts) {
      const [x, y, z] = [position[v * 3], position[v * 3 + 1], position[v * 3 + 2]];
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let k = v * 4; k < v * 4 + 4; k++) {
          const o = joints[k] * 16 + c;
          if (weights[k]) s += weights[k] * (m[o] * x + m[o + 4] * y + m[o + 8] * z + m[o + 12]);
        }
        place[v * 3 + c] = s / 255;
      }
    }
  };
  const { palette } = (figure.object.children[0] as SkinnedMesh).skeleton as EntitySkeleton;
  figure.drive.stance = 'combat';
  figure.update(DT, { distance: 0, visible: true });
  skin(palette);
  const tree = new PosedTree(place, body, new Uint8Array(body.length / 3));

  const out: HeldDepth[] = [];
  for (const { doing, lasts, tell } of SET) {
    const worst: HeldDepth = {
      people: people.id,
      frame,
      weapon,
      doing,
      depth: 0,
      at: 0,
      bone: '',
      clip: '',
    };
    figure.drive.events.push(...tell.map((e) => ({ ...e })));
    if (doing === 'draw') figure.drive.drawn = true;
    if (doing === 'sheathe') figure.drive.drawn = false;
    for (let f = 0; f * DT < lasts; f++) {
      figure.update(DT, { distance: 0, visible: true });
      // At rest on the back or the hip it lies against the body by design.
      if (f % EVERY !== 0 || !figure.animator.weaponInHand) continue;
      skin(palette);
      tree.refit(place);
      for (const v of held) {
        const [x, y, z] = [place[v * 3], place[v * 3 + 1], place[v * 3 + 2]];
        let [open, way, tri] = [0, Infinity, -1];
        for (let w = 0; w < WAYS.length; w++) {
          const [dx, dy, dz] = WAYS[w];
          if (!tree.ray(x, y, z, dx, dy, dz, 4, 0, 1)) continue;
          if (tree.facing < 0) continue;
          open++;
          if (tree.distance < way) [way, tri] = [tree.distance, tree.triangle];
        }
        if (open < WAYS.length * 0.7 || way <= worst.depth) continue;
        const { state } = figure.animator;
        Object.assign(worst, {
          depth: way,
          at: f * DT,
          bone: rig.names[strongest(body[tri * 3])],
          clip: `${state.actionClip ?? state.baseClip ?? 'ready'} ${state.actionTime.toFixed(2)}`,
        });
      }
    }
    if (worst.depth > 0.02) out.push(worst);
  }
  figure.dispose();
  return out;
}

/** Every people's first frame with a weapon in both hands, and one in one. */
export async function allHeld(
  assets: CharacterAssets,
  library: MeshLibrary,
  peoples: readonly People[] = PEOPLES,
): Promise<HeldDepth[]> {
  const out: HeldDepth[] = [];
  for (const p of peoples)
    for (const w of ['twoHanded', 'staff', 'oneHanded', 'bow'] as const)
      out.push(...(await heldDepths(assets, library, p, w)));
  return out;
}
