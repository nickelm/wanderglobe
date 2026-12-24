/**
 * How deep what is held goes into who holds it (P-051): each people through a weapon class's
 * whole set at the rules' own times, the drawn mesh of the weapon against the drawn mesh of the
 * bare body, as the figure draws them. A point of the weapon is inside where most ways out of it
 * leave the body through its back faces; how deep is the shortest of them. Hands and forearms do
 * not count: they hold it.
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
import type { Appearance } from '../../src/game/character/appearance';
import { shapeById } from '../../src/game/character/shapes';
import type { People } from '../../src/game/character/peoples';
import { emptyEquipment } from '../../src/game/items';
import type { Equipment } from '../../src/game/items';
import { cast } from './figureStage';
import { BODIES } from './checksFeet';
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
  /** The deepest inside a thigh, a calf or the hips (m): what `abody.ts` keeps it out of. */
  legs: number;
  /** For how long it was deeper in them than `HELD_BOUND` (s). */
  long: number;
}

/** How deep in the legs and the hips a held thing may be seen (m). */
export const HELD_BOUND = 0.025;

/** The bones of the limbs a held thing is kept out of. */
const LEGS = /^(thigh|calf|pelvis)/;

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

/** Along an edge of what is held a point every so far (m), one to a cell of this size, so many at most. */
const POINTS = { step: 0.04, cell: 0.025, most: 320 };

/**
 * Points on what is held, in its own frame: its vertices, and more along its edges, since a plain
 * shaft has vertices at its two ends alone and goes through a thigh between them.
 */
function pointsOn(
  position: Float32Array,
  index: ArrayLike<number>,
  own: (vertex: number) => boolean,
): Float32Array {
  const { step, cell, most } = POINTS;
  const seen = new Set<string>();
  const out: number[] = [];
  for (let t = 0; t < index.length; t += 3) {
    if (!own(index[t])) continue;
    for (let e = 0; e < 3; e++) {
      const [a, b] = [index[t + e] * 3, index[t + ((e + 1) % 3)] * 3];
      const d = [0, 1, 2].map((k) => position[b + k] - position[a + k]);
      const n = Math.max(1, Math.ceil(Math.hypot(...d) / step));
      for (let i = 0; i < n; i++) {
        const p = d.map((v, k) => position[a + k] + (v * i) / n);
        const key = p.map((v) => Math.round(v / cell)).join(',');
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(...p);
      }
    }
  }
  const every = Math.max(1, Math.ceil(out.length / 3 / most));
  return Float32Array.from(out.filter((_, i) => Math.floor(i / 3) % every === 0));
}

/** Ways out of a point: the corners and the faces of a cube. */
const WAYS = [-1, 0, 1]
  .flatMap((x) => [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((z) => [x, y, z])))
  .filter((v) => [1, 3].includes(Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2])))
  .map((v) => v.map((c) => c / Math.hypot(...v)));

/** A people's plain member with a weapon of a class and nothing else. */
export function heldCast(
  assets: CharacterAssets,
  people: People,
  weapon: Exclude<AnimWeaponClass, 'unarmed'>,
  frame = people.frames[0],
): { appearance: Appearance; equipment: Equipment } {
  const appearance = { ...defaultAppearance(people, assets.available), body: { frame } };
  // A shape holds what the person did.
  const bearer = shapeById(people.id) ? 'human' : people.id;
  const armed = cast(assets, { people: bearer, frame, weapon, offHand: 'none' }, 3).equipment;
  const equipment = emptyEquipment();
  equipment.items.mainHand = armed.items.mainHand;
  return { appearance, equipment };
}

/**
 * Takes a figure through the set a frame at a time. `each` is told what goes on and for how long
 * (s), and ends it by returning false.
 */
export function throughSet(
  figure: CharacterFigure,
  each: (doing: string, at: number) => boolean | void,
): void {
  figure.drive.stance = 'combat';
  figure.update(DT, { distance: 0, visible: true });
  for (const { doing, lasts, tell } of SET) {
    figure.drive.events.push(...tell.map((e) => ({ ...e })));
    if (doing === 'draw') figure.drive.drawn = true;
    if (doing === 'sheathe') figure.drive.drawn = false;
    for (let f = 0; f * DT < lasts; f++) {
      figure.update(DT, { distance: 0, visible: true });
      if (each(doing, f * DT) === false) return;
    }
  }
}

/** One people with one class of weapon, bare. */
export async function heldDepths(
  assets: CharacterAssets,
  library: MeshLibrary,
  people: People,
  weapon: Exclude<AnimWeaponClass, 'unarmed'>,
  frame = people.frames[0],
): Promise<HeldDepth[]> {
  const { appearance, equipment } = heldCast(assets, people, weapon, frame);
  const plan = assets.wardrobe.plan(appearance, people, equipment);
  const built = buildLevel(plan.mesh, library, 0);
  const figure = new CharacterFigure(assets, bareSurface(assets), { appearance, equipment });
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
    const mine = /^(body|troll\.body|beast\.body)/.test(piece.mesh);
    for (let i = 0; i < n; i++, t++) {
      const bone = rig.names[strongest(index[t * 3])] ?? '';
      if (mine && !/^(lowerarm|hand|index|middle|ring|pinky|thumb)/.test(bone))
        body.push(index[t * 3], index[t * 3 + 1], index[t * 3 + 2]);
    }
  }
  const points = pointsOn(
    position,
    index,
    (v) => joints[v * 4] === entry && weights[v * 4] === 255,
  );
  const verts = [...new Set(body)];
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
  let tree: PosedTree | null = null;

  const out: HeldDepth[] = [];
  let worst: HeldDepth | null = null;
  let frames = 0;
  throughSet(figure, (doing, at) => {
    if (doing !== worst?.doing) {
      worst = {
        people: people.id,
        frame,
        weapon,
        doing,
        depth: 0,
        at: 0,
        bone: '',
        clip: '',
        legs: 0,
        long: 0,
      };
      out.push(worst);
      frames = 0;
    }
    if (!tree) {
      skin(palette);
      tree = new PosedTree(place, body, new Uint8Array(body.length / 3));
    }
    // At rest on the back or the hip it lies against the body by design.
    if (frames++ % EVERY !== 0 || !figure.animator.weaponInHand) return;
    skin(palette);
    tree.refit(place);
    const o = entry * 16;
    const m = palette;
    let legs = 0;
    for (let i = 0; i < points.length; i += 3) {
      const [px, py, pz] = [points[i], points[i + 1], points[i + 2]];
      const x = m[o] * px + m[o + 4] * py + m[o + 8] * pz + m[o + 12];
      const y = m[o + 1] * px + m[o + 5] * py + m[o + 9] * pz + m[o + 13];
      const z = m[o + 2] * px + m[o + 6] * py + m[o + 10] * pz + m[o + 14];
      let [open, way, tri] = [0, Infinity, -1];
      for (let w = 0; w < WAYS.length; w++) {
        const [dx, dy, dz] = WAYS[w];
        if (!tree.ray(x, y, z, dx, dy, dz, 4, 0, 1)) continue;
        if (tree.facing < 0) continue;
        open++;
        if (tree.distance < way) [way, tri] = [tree.distance, tree.triangle];
      }
      if (open < WAYS.length * 0.7) continue;
      const bone = rig.names[strongest(body[tri * 3])];
      if (LEGS.test(bone)) legs = Math.max(legs, way);
      if (way <= worst.depth) continue;
      const { state } = figure.animator;
      Object.assign(worst, {
        depth: way,
        at,
        bone,
        clip: `${state.actionClip ?? state.baseClip ?? 'ready'} ${state.actionTime.toFixed(2)}`,
      });
    }
    worst.legs = Math.max(worst.legs, legs);
    if (legs > HELD_BOUND) worst.long += EVERY * DT;
  });
  figure.dispose();
  return out.filter((h) => h.depth > 0.02);
}

/** Every people's first frame with a weapon in both hands, and one in one. */
export async function allHeld(
  assets: CharacterAssets,
  library: MeshLibrary,
  peoples: readonly People[] = BODIES,
): Promise<HeldDepth[]> {
  const out: HeldDepth[] = [];
  for (const p of peoples)
    for (const w of ['twoHanded', 'staff', 'oneHanded', 'bow'] as const)
      out.push(...(await heldDepths(assets, library, p, w)));
  return out;
}
