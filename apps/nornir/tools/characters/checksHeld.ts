/**
 * How deep what is held goes into who holds it (P-051): each people through a weapon class's
 * whole set at the rules' own times, the drawn mesh of the weapon against the drawn mesh of the
 * bare body, as the figure draws them. A point of the weapon is inside where most ways out of it
 * leave the body through its back faces; how deep is the shortest of them. Hands and forearms do
 * not count: they hold it. Of a weapon in each hand (WP-2.164) each has only its own arm left out,
 * and the two are held against each other: for how long they touch, and whether one goes through
 * the other, from one side of it to the other between two frames.
 */
import type { SkinnedMesh } from 'three/webgpu';
import type { EntitySkeleton } from '@nickelm/wanderglobe/render';
import type { CharacterAssets } from '../../src/app/character/assets';
import { CharacterFigure } from '../../src/app/character/figure';
import type { MeshLibrary } from '../../src/app/character/library';
import { buildLevel, shownTriangles } from '../../src/app/character/merge';
import { HELD_SLOTS } from '../../src/app/character/plan';
import { armedWith } from '../../src/app/proving/armory';
import type { AnimWeaponClass, DriveEvent } from '../../src/game/animation';
import type { Appearance } from '../../src/game/character/appearance';
import { defaultPlayer } from '../../src/game/character/player';
import { gearInShape, shapeById, SHAPES } from '../../src/game/character/shapes';
import type { FigureShape } from '../../src/game/character/shapes';
import { defaultStart, emptyEquipment, NOTHING, startingEquipment } from '../../src/game/items';
import type { Equipment } from '../../src/game/items';
import { TOOTH_PATCH } from './beasts/make';
import { cast } from './figureStage';
import { BODIES } from './checksBodies';
import type { CheckedBody } from './checksBodies';
import { bareSurface } from './checksLoad';
import { PosedTree } from './checksTree';
import { cross, dot, sub } from './vec';
import type { V3 } from './vec';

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
  /** The deepest inside a beast's own head (m), which `depth` leaves out: its snout is long. */
  head: number;
  /** Of a weapon in each hand: which of them went that deep. */
  hand?: 'right' | 'left';
}

/** What the two weapons of one fighter do to each other in one of the set's acts. */
export interface HeldPair {
  people: string;
  frame: string;
  weapon: string;
  doing: string;
  /** For how long their meshes are in each other (s), the longest at a stretch, and from when. */
  touch: number;
  stretch: number;
  at: number;
  /** How often one passes through the other, and when first (s). */
  passes: number;
  passed: number;
}

/** Weapons by their type out of the armory: one, two alike, or a sword beside a shield. */
const ARMS = {
  axe: 'axe',
  sword: 'sword',
  mace: 'mace',
  seax: 'dagger',
  maces: 'mace.mace',
  seaxes: 'dagger.dagger',
  daggered: 'sword.dagger',
  shielded: 'shield',
  greatsword: 'greatsword',
  greataxe: 'greataxe',
  maul: 'maul',
  spear: 'spear',
} as const;

/**
 * What is tried: a class's weapon, or two alike: the starting axes, and two swords; or a sword and
 * a dagger, as most ulvhednar have; or another of `ARMS`.
 */
export type HeldWeapon =
  Exclude<AnimWeaponClass, 'unarmed'> | 'axes' | 'swords' | keyof typeof ARMS;

const isOfArms = (weapon: HeldWeapon): weapon is keyof typeof ARMS => weapon in ARMS;

/** How deep in the legs and the hips a held thing may be seen (m). */
export const HELD_BOUND = 0.025;

/** The meshes of a bare body, a people's or a beast's, and those of the beasts' heads. */
const TRUNK = /^(body|\w+\.body)/;
const HEAD = new RegExp(`^(${SHAPES.map((x) => x.id).join('|')})\\.head`);

/** The bones of the limbs a held thing is kept out of. */
const LEGS = /^(thigh|calf|pelvis)/;

/** What is done one after the other, how long each is looked at (s), and how it is told. */
export type HeldActs = readonly { doing: string; lasts: number; tell: readonly DriveEvent[] }[];
const SET: HeldActs = [
  { doing: 'draw', lasts: 1.3, tell: [{ type: 'draw' }] },
  // As long as the weight takes from one foot to the other and back (`waiting`, stateMachine.ts).
  { doing: 'ready', lasts: 2.9, tell: [] },
  { doing: 'attack 1', lasts: 1.7, tell: [{ type: 'attack', windup: 0.35, variant: 1 }] },
  { doing: 'attack 2', lasts: 1.7, tell: [{ type: 'attack', windup: 0.35, variant: 2 }] },
  { doing: 'attack 3', lasts: 1.7, tell: [{ type: 'attack', windup: 0.35, variant: 3 }] },
  { doing: 'block', lasts: 0.8, tell: [{ type: 'block', on: true }] },
  { doing: 'unblock', lasts: 0.5, tell: [{ type: 'block', on: false }] },
  { doing: 'cast', lasts: 1.5, tell: [{ type: 'castStart' }] },
  { doing: 'cast release', lasts: 1.2, tell: [{ type: 'castRelease' }] },
  { doing: 'sheathe', lasts: 1.1, tell: [{ type: 'sheathe' }] },
];
const roar: DriveEvent = { type: 'frenzy', phase: 'roar' };
/**
 * What only a fighter with two weapons does (`ROAR` in `authoredFoes.ts`): the roar with the weapons
 * thrust up, and again with each blow that takes over from it while they are up. A bärsärk draws
 * the breath before it as the person it is: only from the roar on is its beast ever seen.
 */
const BREATH = { doing: 'breath', lasts: 0.5, tell: [roar] };
const ROARS: HeldActs = [
  BREATH,
  { doing: 'roar', lasts: 1.7, tell: [] },
  ...([1, 2, 3] as const).flatMap((variant) => [
    BREATH,
    { doing: `up for ${variant}`, lasts: 1.1, tell: [] },
    {
      doing: `down in ${variant}`,
      lasts: 1.7,
      tell: [{ type: 'attack' as const, windup: 0.35, variant }],
    },
  ]),
];
/** Whether that is part of the roar or of what takes over from it, and seen on a beast. */
const roars = (doing: string): boolean => /^(roar|up|down)/.test(doing);
/**
 * Blow upon blow at a rage's pace: every `every` s one that lands `windup` s into it, so that each
 * begins out of the one before it, each of the three after each other.
 */
export const pressed = (every: number, windup: number): HeldActs => [
  { doing: 'draw', lasts: 1.3, tell: [{ type: 'draw' }] },
  ...([1, 2, 3, 1, 3, 2, 1] as const).map((variant, i, all) => ({
    doing: `blow ${variant}${i > 0 ? ` after ${all[i - 1]}` : ''}`,
    lasts: every,
    tell: [{ type: 'attack' as const, windup, variant }],
  })),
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

/** A body with a weapon of a class and nothing else, as its figure is asked for. */
export function heldCast(
  assets: CharacterAssets,
  { bearer: { people: bearer, looks }, shape }: CheckedBody,
  weapon: HeldWeapon,
  frame = bearer.frames[0],
): { appearance: Appearance; equipment: Equipment; shape: FigureShape | null } {
  const appearance = { ...looks, body: { frame } };
  if (isOfArms(weapon)) {
    const arms = ARMS[weapon];
    const plain = { ...defaultPlayer(), appearance: { ...looks, people: bearer.id } };
    const { mainHand, offHand } = armedWith(plain, arms, assets.catalog)!.equipment.items;
    const equipment = emptyEquipment();
    equipment.items = { mainHand, ...(/\.|shield/.test(arms) ? { offHand } : {}) };
    return { appearance, equipment, shape };
  }
  if (weapon === 'axes' || weapon === 'swords') {
    const arms = weapon === 'axes' ? 'dual' : 'sword';
    const start = { ...defaultStart(), set: NOTHING, arms };
    const held = startingEquipment(start, bearer, assets.catalog);
    const { mainHand } = held.items;
    if (!held.items.offHand && mainHand)
      held.items.offHand = { ...mainHand, id: `${mainHand.id}-second` };
    return { appearance, equipment: held, shape };
  }
  const armed = cast(assets, { people: bearer.id, frame, weapon, offHand: 'none' }, 3).equipment;
  const equipment = emptyEquipment();
  equipment.items.mainHand = armed.items.mainHand;
  return { appearance, equipment, shape };
}

/**
 * Takes a figure through the set a frame at a time. `each` is told what goes on and for how long
 * (s), and ends it by returning false.
 */
export function throughSet(
  figure: CharacterFigure,
  each: (doing: string, at: number) => boolean | void,
  acts?: HeldActs,
): void {
  figure.drive.stance = 'combat';
  figure.update(DT, { distance: 0, visible: true });
  const last = SET.length - 1;
  const all = figure.drive.offHand === 'dual' ? [...SET.slice(0, last), ...ROARS, SET[last]] : SET;
  for (const { doing, lasts, tell } of acts ?? all) {
    figure.drive.events.push(...tell.map((e) => ({ ...e })));
    if (doing === 'draw') figure.drive.drawn = true;
    if (doing === 'sheathe') figure.drive.drawn = false;
    for (let f = 0; f * DT < lasts; f++) {
      figure.update(DT, { distance: 0, visible: true });
      if (each(doing, f * DT) === false) return;
    }
  }
}

/** What one people does to itself with one kind of weapon, bare. */
export interface HeldFound {
  depths: HeldDepth[];
  pairs: HeldPair[];
}

/** One held thing: its bone in the palette, points on it, and the body it can go into. */
interface Probe {
  entry: number;
  hand: 'right' | 'left';
  points: Float32Array;
  body: number[];
  tree: PosedTree | null;
}

/** One body with one class of weapon, bare. */
export async function heldFound(
  assets: CharacterAssets,
  library: MeshLibrary,
  who: CheckedBody,
  weapon: HeldWeapon,
  frame = who.people.frames[0],
  /** What it does, where that is not the whole set. */
  acts?: HeldActs,
): Promise<HeldFound> {
  const cast = heldCast(assets, who, weapon, who.shape ? undefined : frame);
  const { equipment } = cast;
  const plan = who.shape
    ? assets.wardrobe.plan(who.looks, who.people, gearInShape(shapeById(who.shape.id)!, equipment))
    : assets.wardrobe.plan(cast.appearance, who.people, equipment);
  const built = buildLevel(plan.mesh, library, 0);
  const figure = new CharacterFigure(assets, bareSurface(assets), cast);
  await figure.ready;
  const { rig } = figure.animator;
  const two = equipment.items.offHand !== undefined;

  // Which triangles are the body, and which vertices the weapon.
  const { joints, weights, position, index } = built;
  const strongest = (v: number) => {
    let best = v * 4;
    for (let k = v * 4; k < v * 4 + 4; k++) if (weights[k] > weights[best]) best = k;
    return joints[best];
  };
  const probes = (['mainHand', 'offHand'] as const)
    .filter((slot) => equipment.items[slot])
    .map((slot): Probe => {
      const entry = rig.count + HELD_SLOTS.indexOf(slot);
      const own = (v: number) => joints[v * 4] === entry && weights[v * 4] === 255;
      return {
        entry,
        hand: slot === 'mainHand' ? 'right' : 'left',
        points: pointsOn(position, index, own),
        body: [],
        tree: null,
      };
    });
  const arm = /^(lowerarm|hand|index|middle|ring|pinky|thumb)/;
  let t = 0;
  for (const piece of plan.mesh.pieces) {
    const n = shownTriangles(piece, library.get(piece.mesh, 0)!).length;
    const mine = TRUNK.test(piece.mesh) || HEAD.test(piece.mesh);
    for (let i = 0; i < n; i++, t++) {
      if (!mine) continue;
      const bone = rig.names[strongest(index[t * 3])] ?? '';
      for (const p of probes)
        if (!arm.test(bone) || (two && !bone.endsWith(p.hand === 'right' ? '_r' : '_l')))
          p.body.push(index[t * 3], index[t * 3 + 1], index[t * 3 + 2]);
    }
  }
  const verts = [...new Set(probes.flatMap((p) => p.body))];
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
  const blades = two ? new Blades(position, index, joints, weights, probes) : null;

  const depths: HeldDepth[] = [];
  const pairs: HeldPair[] = [];
  let worst: HeldDepth[] = [];
  let pair: HeldPair | null = null;
  let stretch = 0;
  let frames = 0;
  throughSet(
    figure,
    (doing, at) => {
      if (doing !== worst[0]?.doing) {
        const what = { people: who.id, frame, weapon, doing };
        worst = probes.map((p) => ({
          ...what,
          depth: 0,
          at: 0,
          bone: '',
          clip: '',
          legs: 0,
          long: 0,
          head: 0,
          ...(two ? { hand: p.hand } : {}),
        }));
        depths.push(...worst);
        if (blades) {
          pair = { ...what, touch: 0, stretch: 0, at: 0, passes: 0, passed: 0 };
          pairs.push(pair);
          stretch = 0;
        }
        frames = 0;
      }
      const { weaponInHand, otherInHand } = figure.animator;
      // Two weapons can pass each other between the frames that are looked at: here every one is.
      if (blades && pair) {
        const both = weaponInHand && otherInHand;
        const { touching, passed } = blades.look(palette, both);
        stretch = touching ? stretch + DT : 0;
        if (touching) pair.touch += DT;
        if (stretch > pair.stretch) Object.assign(pair, { stretch, at: at - stretch + DT });
        if (passed && pair.passes++ === 0) pair.passed = at;
      }
      if (probes[0].tree === null) {
        skin(palette);
        for (const p of probes)
          p.tree = new PosedTree(place, p.body, new Uint8Array(p.body.length / 3));
      }
      // At rest on the back or the hip it lies against the body by design.
      if (frames++ % EVERY !== 0) return;
      skin(palette);
      probes.forEach((p, i) => {
        if (!(p.hand === 'right' ? weaponInHand : otherInHand)) return;
        goesIn(p, worst[i], at);
      });
    },
    acts,
  );
  figure.dispose();
  return { depths: depths.filter((h) => h.depth > 0.02 || h.head > 0.02), pairs };

  /** How deep `p` is in the body now, where that is more than `most` has. */
  function goesIn(p: Probe, most: HeldDepth, at: number): void {
    const { points, body } = p;
    const tree = p.tree!;
    tree.refit(place);
    const o = p.entry * 16;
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
      if (who.shape && bone === 'Head') {
        most.head = Math.max(most.head, way);
        continue;
      }
      if (way <= most.depth) continue;
      const { state } = figure.animator;
      Object.assign(most, {
        depth: way,
        at,
        bone,
        clip: `${state.actionClip ?? state.baseClip ?? 'ready'} ${state.actionTime.toFixed(2)}`,
      });
    }
    most.legs = Math.max(most.legs, legs);
    if (legs > HELD_BOUND) most.long += EVERY * DT;
  }
}

/**
 * How deep its own forearms and hands go into its head (m) in what a fighter with two weapons does
 * beside its blows (`ROARS`), at the most, and when.
 */
export async function armsInHead(
  assets: CharacterAssets,
  library: MeshLibrary,
  who: CheckedBody,
  frame = who.people.frames[0],
): Promise<{ depth: number; doing: string; at: number }> {
  const of = heldCast(assets, who, 'axes', who.shape ? undefined : frame);
  const plan = who.shape
    ? assets.wardrobe.plan(who.looks, who.people, emptyEquipment())
    : assets.wardrobe.plan(of.appearance, who.people, emptyEquipment());
  const { joints, weights, position, index } = buildLevel(plan.mesh, library, 0);
  const figure = new CharacterFigure(assets, bareSurface(assets), of);
  await figure.ready;
  const { rig, palette } = figure.animator;
  const head: number[] = [];
  const arms = new Set<number>();
  let t = 0;
  for (const piece of plan.mesh.pieces) {
    const n = shownTriangles(piece, library.get(piece.mesh, 0)!).length;
    const skull = /^(body|troll\.body)/.test(piece.mesh) || HEAD.test(piece.mesh);
    for (let i = 0; i < n * 3; i++, t++) {
      const v = index[t];
      let best = v * 4;
      for (let k = v * 4; k < v * 4 + 4; k++) if (weights[k] > weights[best]) best = k;
      const bone = rig.names[joints[best]] ?? '';
      if (skull && bone === 'Head' && i % 3 === 0) head.push(v, index[t + 1], index[t + 2]);
      if (TRUNK.test(piece.mesh) && /^(lowerarm|hand)/.test(bone)) arms.add(v);
    }
  }
  const verts = new Set([...head, ...arms]);
  const place = new Float32Array(position.length);
  let tree: PosedTree | null = null;
  const most = { depth: 0, doing: '', at: 0 };
  let frames = 0;
  throughSet(figure, (doing, at) => {
    if (!roars(doing) || frames++ % EVERY !== 0) return;
    for (const v of verts)
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let k = v * 4; k < v * 4 + 4; k++) {
          const o = joints[k] * 16 + c;
          const [x, y, z] = [position[v * 3], position[v * 3 + 1], position[v * 3 + 2]];
          s +=
            weights[k] *
            (palette[o] * x + palette[o + 4] * y + palette[o + 8] * z + palette[o + 12]);
        }
        place[v * 3 + c] = s / 255;
      }
    tree ??= new PosedTree(place, head, new Uint8Array(head.length / 3));
    tree.refit(place);
    for (const v of arms) {
      let [open, way] = [0, Infinity];
      for (const [dx, dy, dz] of WAYS) {
        if (!tree.ray(place[v * 3], place[v * 3 + 1], place[v * 3 + 2], dx, dy, dz, 4, 0, 1))
          continue;
        if (tree.facing < 0) continue;
        open++;
        way = Math.min(way, tree.distance);
      }
      // A head alone is open at its neck: fewer ways out of it than out of a whole body are closed.
      if (open >= WAYS.length * 0.6 && way > most.depth)
        Object.assign(most, { depth: way, doing, at });
    }
  });
  if (head.length === 0 || arms.size === 0) throw new Error(`${who.id}: no head or no arms`);
  figure.dispose();
  return most;
}

/** The two weapons of one fighter against each other, frame by frame. */
class Blades {
  private readonly verts: [number[], number[]];
  private readonly entries: [number, number];
  /** The edges and the faces of each: the edges of one are looked for in the faces of the other. */
  private readonly edges: number[][][];
  private readonly faces: number[][];
  /** Each haft from its butt to its tip, in the weapon's own frame. */
  private readonly ends: { butt: V3; tip: V3 }[];
  private readonly posed: Float32Array;
  private trees: PosedTree[] | null = null;
  /** Which side of the other the first lay on in the last frame; 0 for beside it. */
  private side = 0;

  constructor(
    private readonly position: Float32Array,
    index: ArrayLike<number>,
    joints: ArrayLike<number>,
    weights: ArrayLike<number>,
    probes: readonly Probe[],
  ) {
    const own = (e: number) => (v: number) => joints[v * 4] === e && weights[v * 4] === 255;
    this.entries = [probes[0].entry, probes[1].entry];
    const faces = this.entries.map((e) => {
      const mine = own(e);
      const out: number[] = [];
      for (let t = 0; t < index.length; t += 3)
        if (mine(index[t])) out.push(index[t], index[t + 1], index[t + 2]);
      return out;
    });
    this.verts = faces.map((f) => [...new Set(f)]) as [number[], number[]];
    this.faces = faces;
    this.edges = faces.map((f) => {
      const seen = new Map<string, number[]>();
      f.forEach((v, i) => {
        const w = i % 3 === 2 ? f[i - 2] : f[i + 1];
        seen.set(v < w ? `${v},${w}` : `${w},${v}`, [v, w]);
      });
      return [...seen.values()];
    });
    this.ends = this.verts.map((vs) => {
      const y = vs.map((v) => position[v * 3 + 1]);
      return { butt: [0, Math.min(...y), 0], tip: [0, Math.max(...y), 0] };
    });
    this.posed = new Float32Array(position.length);
  }

  look(m: Float32Array, both: boolean): { touching: boolean; passed: boolean } {
    if (!both) {
      this.side = 0;
      return { touching: false, passed: false };
    }
    const at = (entry: number, x: number, y: number, z: number): V3 => {
      const o = entry * 16;
      return [0, 1, 2].map(
        (r) => m[o + r] * x + m[o + 4 + r] * y + m[o + 8 + r] * z + m[o + 12 + r],
      ) as unknown as V3;
    };
    this.verts.forEach((vs, i) => {
      for (const v of vs) {
        const p = this.position;
        this.posed.set(at(this.entries[i], p[v * 3], p[v * 3 + 1], p[v * 3 + 2]), v * 3);
      }
    });
    const { posed } = this;
    this.trees ??= this.faces.map((f) => new PosedTree(posed, f, new Uint8Array(f.length / 3)));
    const goesIn = (edges: readonly number[][], tree: PosedTree) => {
      tree.refit(posed);
      return edges.some(([v, w]) => {
        const d = [0, 1, 2].map((k) => posed[w * 3 + k] - posed[v * 3 + k]);
        const n = Math.hypot(...d);
        const [x, y, z] = [posed[v * 3], posed[v * 3 + 1], posed[v * 3 + 2]];
        return n > 1e-6 && tree.ray(x, y, z, d[0] / n, d[1] / n, d[2] / n, n, 0, 1);
      });
    };
    const touching = goesIn(this.edges[0], this.trees[1]) || goesIn(this.edges[1], this.trees[0]);
    // Which side of the other's plane it is on, where the two cross at all, seen across both.
    const [a, b] = this.ends.map(({ butt, tip }, i) => {
      const from = at(this.entries[i], ...butt);
      return { from, way: sub(at(this.entries[i], ...tip), from) };
    });
    const n = cross(a.way, b.way);
    const nn = dot(n, n);
    const r = sub(b.from, a.from);
    const s = dot(cross(r, b.way), n) / nn;
    const u = dot(cross(r, a.way), n) / nn;
    const crosses = nn > 1e-8 && s > 0 && s < 1 && u > 0 && u < 1;
    // The normal turns over with the angle between them: it is counted from a's own frame.
    const side = crosses ? Math.sign(dot(r, n)) * this.turn(n) : 0;
    const passed = side !== 0 && this.side !== 0 && side !== this.side;
    this.side = side;
    return { touching, passed };
  }

  private last: V3 = [0, 0, 0];
  /** Keeps the normal on the side it was on in the frame before. */
  private turn(n: V3): number {
    const same = dot(n, this.last) >= 0 ? 1 : -1;
    this.last = [n[0] * same, n[1] * same, n[2] * same];
    return same;
  }
}

/** What of its body an antler can go into: its arms, and its back and shoulders. */
const LIMBS = {
  arms: /^(upperarm|lowerarm|hand|index|middle|ring|pinky|thumb)/,
  back: /^(spine|clavicle)/,
};

/**
 * For how long something was on a tusk or an antler in one of the set's acts (s), the last time,
 * and what: the weapon of a hand, or its own arms or back.
 */
export interface TuskTouch {
  weapon: string;
  doing: string;
  hand: 'right' | 'left' | keyof typeof LIMBS;
  touch: number;
  at: number;
}

/**
 * Whether a stag's antlers go into its own weapons, its arms or its back, as `tusksHit` has it for
 * a boar, with one weapon as with two. The breath before a roar is not looked at (`BREATH`).
 */
export async function antlersHit(
  assets: CharacterAssets,
  library: MeshLibrary,
  who: CheckedBody,
  weapon: HeldWeapon,
): Promise<TuskTouch[]> {
  const hits = await tusksHit(assets, library, who, weapon, true);
  return hits.filter((h) => h.doing !== BREATH.doing);
}

/**
 * Whether a fighter with two weapons hits its own tusks with them, which stand out of the head and
 * lie in the mesh of what grows on it: the edges of the tusks against the faces of the weapons, in
 * every frame of the set; with `limbs` against those of its arms and its back as well.
 */
export async function tusksHit(
  assets: CharacterAssets,
  library: MeshLibrary,
  who: CheckedBody,
  weapon: HeldWeapon,
  limbs = false,
): Promise<TuskTouch[]> {
  const of = heldCast(assets, who, weapon);
  const gear = gearInShape(shapeById(who.shape!.id)!, of.equipment);
  const plan = assets.wardrobe.plan(who.looks, who.people, gear);
  const { joints, weights, position, index } = buildLevel(plan.mesh, library, 0);
  const figure = new CharacterFigure(assets, bareSurface(assets), of);
  await figure.ready;
  const { rig } = figure.animator;
  const { palette } = (figure.object.children[0] as SkinnedMesh).skeleton as EntitySkeleton;
  const edges: [number, number][] = [];
  const parts = { arms: [] as number[], back: [] as number[] };
  /** Which of `parts` a corner of the body is in, by the bone that has the most of it. */
  const partOf = (v: number) => {
    let best = v * 4;
    for (let k = v * 4; k < v * 4 + 4; k++) if (weights[k] > weights[best]) best = k;
    const bone = rig.names[joints[best]] ?? '';
    return (['arms', 'back'] as const).find((k) => LIMBS[k].test(bone));
  };
  let t = 0;
  for (const piece of plan.mesh.pieces) {
    const own = library.get(piece.mesh, 0)!;
    const shown = shownTriangles(piece, own);
    for (let i = 0; i < shown.length; i++, t += 3) {
      const part = limbs && TRUNK.test(piece.mesh) && partOf(index[t]);
      if (part) parts[part].push(index[t], index[t + 1], index[t + 2]);
      if (!piece.mesh.startsWith(`${who.shape!.id}.ruff`)) continue;
      const corners = [0, 1, 2].map((k) => own.index[shown[i] * 3 + k]);
      if (!corners.every((v) => isTooth(own.uv[v * 2], own.uv[v * 2 + 1]))) continue;
      for (let e = 0; e < 3; e++) edges.push([index[t + e], index[t + ((e + 1) % 3)]]);
    }
  }
  if (edges.length === 0) throw new Error(`${who.id}: no tusks`);
  const hands = [
    ['mainHand', 'right'],
    ['offHand', 'left'],
  ] as const;
  const held = hands.map(([slot, hand]) => {
    const entry = rig.count + HELD_SLOTS.indexOf(slot);
    const faces = [...index].filter((v) => joints[v * 4] === entry && weights[v * 4] === 255);
    return { faces, hand: hand as TuskTouch['hand'], tree: null as PosedTree | null };
  });
  for (const hand of ['arms', 'back'] as const)
    if (limbs) held.push({ faces: parts[hand], hand, tree: null });
  const verts = [...new Set([...edges.flat(), ...held.flatMap((h) => h.faces)])];
  const place = new Float32Array(position.length);
  const out = new Map<string, TuskTouch>();
  const look = (doing: string, at: number) => {
    const { weaponInHand, otherInHand } = figure.animator;
    for (const v of verts)
      for (let c = 0; c < 3; c++) {
        let s = 0;
        for (let k = v * 4; k < v * 4 + 4; k++) {
          const o = joints[k] * 16 + c;
          const [x, y, z] = [position[v * 3], position[v * 3 + 1], position[v * 3 + 2]];
          s +=
            weights[k] *
            (palette[o] * x + palette[o + 4] * y + palette[o + 8] * z + palette[o + 12]);
        }
        place[v * 3 + c] = s / 255;
      }
    for (const h of held) {
      if (h.faces.length === 0) continue;
      h.tree ??= new PosedTree(place, h.faces, new Uint8Array(h.faces.length / 3));
      if ((h.hand === 'right' && !weaponInHand) || (h.hand === 'left' && !otherInHand)) continue;
      h.tree.refit(place);
      const hits = edges.some(([v, w]) => {
        const d = [0, 1, 2].map((k) => place[w * 3 + k] - place[v * 3 + k]);
        const n = Math.hypot(...d);
        const [x, y, z] = [place[v * 3], place[v * 3 + 1], place[v * 3 + 2]];
        return n > 1e-6 && h.tree!.ray(x, y, z, d[0] / n, d[1] / n, d[2] / n, n, 0, 1);
      });
      if (!hits) continue;
      const key = `${doing}/${h.hand}`;
      const so = out.get(key)?.touch ?? 0;
      out.set(key, { weapon, doing, hand: h.hand, touch: so + DT, at });
    }
  };
  throughSet(figure, look);
  figure.dispose();
  return [...out.values()];
}
const isTooth = (u: number, v: number): boolean =>
  u > TOOTH_PATCH[0] - 0.001 &&
  u < TOOTH_PATCH[2] + 0.001 &&
  v > TOOTH_PATCH[1] - 0.001 &&
  v < TOOTH_PATCH[3] + 0.001;

/** One people with one class of weapon, bare: how deep it goes. */
export async function heldDepths(...of: Parameters<typeof heldFound>): Promise<HeldDepth[]> {
  return (await heldFound(...of)).depths;
}

/** Every body in each of its frames, with each kind of weapon and with two alike. */
export async function allHeld(
  assets: CharacterAssets,
  library: MeshLibrary,
  bodies: readonly CheckedBody[] = BODIES,
  weapons: readonly HeldWeapon[] = ['twoHanded', 'staff', 'oneHanded', 'bow', 'axes', 'swords'],
): Promise<HeldFound> {
  const out: HeldFound = { depths: [], pairs: [] };
  for (const p of bodies)
    for (const frame of p.people.frames)
      for (const w of weapons) {
        const { depths, pairs } = await heldFound(assets, library, p, w, frame);
        out.depths.push(...depths);
        out.pairs.push(...pairs);
      }
  return out;
}
