/**
 * The clips the free libraries do not have, made in code (P-051): bow, staff and two-handed
 * fighting, drawing, blocks, a staff's spells, a stun, sideways and backward steps, turning on the
 * spot, and a few emotes. Poses are given as a person would describe them (authoredPose.ts).
 *
 * What is held where: a sword, a two-handed weapon and a staff hang in the right hand by its
 * grip and the left hand takes the haft `OFFHAND` further down; a bow hangs in the left hand,
 * its limbs along the grip's y, and the right hand draws the string.
 */
import { createRig, LOCOMOTION_TUNING } from '../../src/game/animation';
import type { Rig } from '../../src/game/animation';
import { dualRecipes } from './authoredDual';
import { at, mirrored, Puppet, readHands, valueAt } from './authoredPose';
import type { Key, MadeClip, Recipe, Tracks } from './authoredPose';
import type { V3 } from './vec';
import { frenzyRecipes, mouthOf, personFrenzy } from './authoredFoes';
import { redirect, turningFeet } from './authoredGait';
import { emptyClip } from './clipsLib';
import type { DenseClip, Library } from './clipsLib';
import { keptRigs } from './rig';

/** Where the left hand holds a two-handed haft, from the right one along it (m). */
export const OFFHAND = { twoHanded: -0.2, staff: -0.4 } as const;

/** How far the fingers of a hand at rest are closed, 0 to 1. */
const SLACK = 0.18;

/** A pose of both arms on one haft, with the body under it. */
export interface Stance {
  hips: V3;
  hipsTurn: V3;
  chest: V3;
  head: V3;
  grip: V3;
  haft: V3;
  elbowR: V3;
  elbowL: V3;
}

const TWO: Stance = {
  hips: [0.01, -0.09, 0],
  hipsTurn: [-14, 4, 0],
  chest: [-8, 6, 0],
  head: [0, 4, 0],
  // The head of it over the right shoulder, clear of the face however large it is.
  grip: [-0.16, 1.03, 0.31],
  haft: [-0.52, 0.84, 0.1],
  elbowR: [-0.9, -0.6, -0.5],
  elbowL: [0.7, -0.8, 0.1],
};

const STAFF: Stance = {
  hips: [0.01, -0.06, 0],
  hipsTurn: [-16, 3, 0],
  chest: [-8, 4, 0],
  head: [0, 3, 0],
  grip: [-0.14, 1.2, 0.29],
  haft: [-0.5, 0.82, 0.24],
  elbowR: [-0.9, -0.6, -0.3],
  elbowL: [0.8, -0.7, -0.3],
};

/** A moment of a swing: what differs from the stance. */
export type Moment = Partial<Stance> & { t: number; footL?: V3; footR?: V3 };

/** Keys for the arms and the trunk through a row of moments, each filled up from the stance. */
export function swing(stance: Stance, offhand: number, moments: readonly Moment[]): Tracks {
  const key = (c: keyof Stance) => moments.map((m) => at(m.t, m[c] ?? stance[c]));
  const foot = (c: 'footL' | 'footR') =>
    moments.map((m) => at(m.t, m[c] ?? [0, 0, 0], 0, (m[c]?.[1] ?? 0) * 120));
  return {
    hips: key('hips'),
    hipsTurn: key('hipsTurn'),
    chest: key('chest'),
    head: key('head'),
    gripR: key('grip'),
    haftR: key('haft'),
    elbowR: key('elbowR'),
    elbowL: key('elbowL'),
    offhand: [at(0, offhand, 1)],
    fistR: [at(0, 1)],
    fistL: [at(0, 1)],
    footL: foot('footL'),
    footR: foot('footR'),
  };
}

/** A foot's own keys, where it is lifted between two moments of the rest: its way, and its heel up. */
const strides = (keys: readonly (readonly [number, V3])[]) =>
  keys.map(([t, v]) => at(t, v, 0, v[1] * 120));

export interface Authored {
  clips: (DenseClip | MadeClip)[];
  puppet: Puppet;
}

/** Every clip made in code, in one order. */
export function authorClips(lib: Library): Authored {
  const { rig, clips } = lib;
  const get = (n: string): DenseClip => {
    const c = clips.get(n);
    if (!c) throw new Error(`No clip "${n}" in the libraries`);
    return c;
  };
  const idle = get('Idle_Loop');
  const sword = get('Sword_Idle');
  const guard = get('Punch_Jab');
  const hands = readHands(rig, sword, get('Idle_Talking_Loop'), 0);
  const puppet = new Puppet(rig, hands);
  const made: MadeClip[] = [];
  const make = (r: Recipe) => made.push(puppet.make(r));
  const breath = (idle.frames - 1) / 30;

  // --- Two-handed ---------------------------------------------------------------------------
  const ready = (name: string, tracks: Tracks) =>
    make({ name, seconds: breath, loop: true, base: idle, plays: true, tracks });
  const home = (t: number): Moment => ({ t });
  ready('TwoHanded_Ready', swing(TWO, OFFHAND.twoHanded, [home(0)]));
  // A cut from over the right shoulder down to the left hip, with a step into it.
  make({
    name: 'TwoHanded_Cut',
    seconds: 1.35,
    base: idle,
    impact: 0.6,
    tracks: swing(TWO, OFFHAND.twoHanded, [
      home(0),
      {
        t: 0.38,
        hips: [-0.03, -0.06, -0.06],
        hipsTurn: [-32, 0, 0],
        chest: [-30, -4, -6],
        grip: [-0.24, 1.55, 0.0],
        haft: [-0.25, 0.65, -0.72],
        elbowR: [-1, -0.1, 0.1],
        elbowL: [0.5, -0.4, 0.8],
        footL: [0, 0.03, 0.05],
      },
      {
        t: 0.535,
        hips: [0, -0.1, 0.05],
        hipsTurn: [-10, 5, 0],
        chest: [-4, 10, 0],
        grip: [-0.12, 1.4, 0.42],
        haft: [0, 0.85, 0.5],
        elbowR: [-1, -0.4, 0],
        elbowL: [0.7, -0.6, 0.4],
        footL: [0.02, 0.05, 0.14],
      },
      {
        t: 0.6,
        hips: [0.02, -0.15, 0.1],
        hipsTurn: [8, 8, 0],
        chest: [16, 16, 2],
        grip: [-0.12, 1.06, 0.46],
        haft: [0.3, 0.42, 0.86],
        elbowR: [-0.9, -0.6, 0],
        elbowL: [0.9, -0.5, 0.1],
        footL: [0.02, 0, 0.18],
      },
      {
        t: 0.71,
        hips: [0.03, -0.17, 0.1],
        hipsTurn: [20, 8, 0],
        chest: [34, 18, 4],
        grip: [0.1, 0.92, 0.45],
        haft: [0.66, 0.12, 0.72],
        elbowR: [-0.6, -0.8, 0.3],
        elbowL: [1, -0.4, -0.4],
        footL: [0.02, 0, 0.18],
      },
      {
        t: 0.95,
        hips: [0.03, -0.16, 0.08],
        hipsTurn: [18, 8, 0],
        chest: [30, 16, 4],
        grip: [0.1, 0.92, 0.43],
        haft: [0.7, 0.1, 0.68],
        elbowR: [-0.6, -0.8, 0.3],
        elbowL: [1, -0.4, -0.4],
        footL: [0.02, 0, 0.18],
      },
      { t: 1.2, footL: [0.01, 0.04, 0.08] },
      home(1.35),
    ]),
  });
  // Back the other way: from the left side level across to the right.
  make({
    name: 'TwoHanded_Sweep',
    seconds: 1.35,
    base: idle,
    impact: 0.6,
    tracks: swing(TWO, OFFHAND.twoHanded, [
      home(0),
      // Before the face and round the left shoulder to behind it: straight over goes through the head.
      {
        t: 0.17,
        hips: [0.03, -0.1, -0.01],
        hipsTurn: [1, 4, 0],
        chest: [12, 5, 2],
        grip: [0.02, 1.13, 0.45],
        haft: [0.1, 0.78, 0.6],
        elbowR: [-0.7, -0.6, 0.1],
        elbowL: [0.9, -0.6, -0.1],
      },
      {
        t: 0.28,
        hips: [0.045, -0.1, -0.025],
        hipsTurn: [12, 4, 0],
        chest: [28, 4, 3],
        grip: [0.14, 1.18, 0.34],
        haft: [0.7, 0.68, 0.1],
        elbowR: [-0.45, -0.6, 0.55],
        elbowL: [1, -0.4, -0.25],
      },
      {
        t: 0.38,
        hips: [0.05, -0.1, -0.03],
        hipsTurn: [18, 4, 0],
        chest: [38, 4, 4],
        grip: [0.2, 1.22, 0.24],
        haft: [0.62, 0.5, -0.6],
        elbowR: [-0.3, -0.6, 0.8],
        elbowL: [1, -0.4, -0.3],
      },
      {
        t: 0.535,
        hips: [0.03, -0.13, 0.04],
        hipsTurn: [6, 6, 0],
        chest: [16, 8, 0],
        grip: [0.1, 1.12, 0.44],
        haft: [0.8, 0.4, -0.1],
        elbowR: [-0.7, -0.6, 0.3],
        elbowL: [1, -0.4, 0],
        footL: [0, 0.07, 0.05],
      },
      {
        t: 0.6,
        hips: [0, -0.14, 0.06],
        hipsTurn: [-10, 6, 0],
        chest: [-10, 9, 0],
        grip: [-0.12, 1.08, 0.5],
        haft: [0.32, 0.42, 0.86],
        elbowR: [-0.9, -0.6, 0],
        elbowL: [0.9, -0.6, 0.2],
        footL: [0, 0, 0.08],
      },
      {
        t: 0.65,
        hips: [-0.02, -0.14, 0.06],
        hipsTurn: [-18, 6, 0],
        chest: [-24, 9, -1],
        grip: [-0.17, 1.12, 0.53],
        haft: [-0.2, 0.74, 0.62],
        elbowR: [-0.9, -0.7, -0.3],
        elbowL: [0.6, -0.8, 0.4],
        footL: [0, 0, 0.08],
      },
      {
        t: 0.71,
        hips: [-0.03, -0.14, 0.05],
        hipsTurn: [-26, 5, 0],
        chest: [-36, 8, -3],
        grip: [-0.26, 1.1, 0.34],
        haft: [-0.8, 0.3, 0.45],
        elbowR: [-0.9, -0.7, -0.5],
        elbowL: [0.4, -0.8, 0.5],
        footL: [0, 0, 0.08],
      },
      {
        t: 0.96,
        hips: [-0.03, -0.13, 0.04],
        hipsTurn: [-25, 5, 0],
        chest: [-34, 7, -3],
        grip: [-0.27, 1.1, 0.3],
        haft: [-0.85, 0.35, 0.3],
        elbowR: [-0.9, -0.7, -0.5],
        elbowL: [0.4, -0.8, 0.5],
        footL: [0, 0, 0.08],
      },
      { t: 1.2, footL: [0, 0.06, 0.03] },
      home(1.35),
    ]),
  });
  // Straight down from over the head.
  make({
    name: 'TwoHanded_Chop',
    seconds: 1.45,
    base: idle,
    impact: 0.68,
    tracks: swing(TWO, OFFHAND.twoHanded, [
      home(0),
      {
        t: 0.44,
        hips: [0, -0.02, -0.05],
        hipsTurn: [-14, -4, 0],
        chest: [-6, -18, 0],
        head: [0, 0, 0],
        grip: [-0.05, 1.82, 0.05],
        haft: [-0.05, 0.35, -0.93],
        elbowR: [-0.8, 0, 0.7],
        elbowL: [0.8, 0, 0.7],
        footL: [0, 0.03, 0.05],
      },
      {
        t: 0.605,
        hips: [0, -0.08, 0.06],
        hipsTurn: [-6, 6, 0],
        chest: [0, 8, 0],
        grip: [-0.05, 1.6, 0.46],
        haft: [0.14, 0.92, 0.36],
        elbowR: [-0.9, -0.3, 0.3],
        elbowL: [0.9, -0.3, 0.3],
        footL: [0.02, 0.05, 0.16],
      },
      {
        t: 0.68,
        hips: [0.01, -0.18, 0.12],
        hipsTurn: [0, 12, 0],
        chest: [4, 24, 0],
        head: [0, 8, 0],
        grip: [-0.13, 1.04, 0.5],
        haft: [0.3, 0.4, 0.86],
        elbowR: [-1, -0.5, 0],
        elbowL: [1, -0.5, 0],
        footL: [0.02, 0, 0.2],
      },
      {
        t: 0.76,
        hips: [0.01, -0.22, 0.12],
        hipsTurn: [2, 14, 0],
        chest: [4, 30, 0],
        head: [0, 10, 0],
        grip: [-0.14, 0.82, 0.44],
        haft: [0.32, 0.04, 0.94],
        elbowR: [-1, -0.4, -0.2],
        elbowL: [1, -0.4, -0.2],
        footL: [0.02, 0, 0.2],
      },
      {
        t: 1.02,
        hips: [0.01, -0.2, 0.11],
        hipsTurn: [2, 13, 0],
        chest: [4, 27, 0],
        head: [0, 9, 0],
        grip: [-0.14, 0.84, 0.43],
        haft: [0.32, 0.1, 0.94],
        elbowR: [-1, -0.4, -0.2],
        elbowL: [1, -0.4, -0.2],
        footL: [0.02, 0, 0.2],
      },
      {
        t: 1.2,
        hips: [0.01, -0.15, 0.06],
        hipsTurn: [-5, 9, 0],
        chest: [-2, 16, 0],
        head: [0, 6, 0],
        grip: [-0.14, 0.96, 0.46],
        haft: [0.28, 0.62, 0.7],
        elbowR: [-0.9, -0.6, -0.3],
        elbowL: [0.9, -0.6, -0.1],
        footL: [0.02, 0.02, 0.15],
      },
      { t: 1.32, footL: [0.01, 0.04, 0.09] },
      home(1.45),
    ]),
  });
  ready(
    'TwoHanded_Block',
    swing({ ...TWO, chest: [-10, 2, -4], hips: [0, -0.13, -0.03] }, OFFHAND.twoHanded, [
      {
        t: 0,
        grip: [-0.2, 1.42, 0.34],
        haft: [0.86, 0.42, 0.2],
        elbowR: [-1, -0.5, 0],
        elbowL: [0.3, -0.9, 0.5],
      },
    ]),
  );

  // --- Staff --------------------------------------------------------------------------------
  ready('Staff_Ready', swing(STAFF, OFFHAND.staff, [home(0)]));
  // The upper end from over the right shoulder down across the front.
  make({
    name: 'Staff_Swing',
    seconds: 1.25,
    base: idle,
    impact: 0.56,
    tracks: swing(STAFF, OFFHAND.staff, [
      home(0),
      {
        t: 0.36,
        hips: [-0.02, -0.05, -0.05],
        hipsTurn: [-30, 0, 0],
        chest: [-26, -4, -5],
        grip: [-0.3, 1.5, 0.12],
        haft: [-0.55, 0.62, -0.55],
        elbowR: [-1, -0.2, -0.1],
        elbowL: [0.4, -0.8, 0.6],
      },
      {
        t: 0.5,
        hips: [0, -0.09, 0.04],
        hipsTurn: [-10, 4, 0],
        chest: [-4, 6, 0],
        grip: [-0.18, 1.4, 0.43],
        haft: [-0.5, 0.74, 0.42],
        elbowR: [-1, -0.4, 0],
        elbowL: [0.7, -0.7, 0.3],
        footL: [0, 0.04, 0.09],
      },
      {
        t: 0.56,
        hips: [0.02, -0.12, 0.08],
        hipsTurn: [8, 6, 0],
        chest: [16, 12, 2],
        grip: [0.03, 1.14, 0.52],
        haft: [-0.48, 0.4, 0.78],
        elbowR: [-1, -0.5, 0],
        elbowL: [0.9, -0.5, -0.2],
        footL: [0, 0, 0.12],
      },
      {
        t: 0.66,
        hips: [0.03, -0.13, 0.08],
        hipsTurn: [16, 7, 0],
        chest: [26, 14, 3],
        grip: [0.12, 1.02, 0.49],
        haft: [-0.45, 0.14, 0.88],
        elbowR: [-0.8, -0.7, 0.2],
        elbowL: [1, -0.3, -0.6],
        footL: [0, 0, 0.12],
      },
      {
        t: 0.88,
        hips: [0.03, -0.12, 0.07],
        hipsTurn: [15, 7, 0],
        chest: [24, 13, 3],
        grip: [0.12, 1.02, 0.47],
        haft: [-0.45, 0.16, 0.88],
        elbowR: [-0.8, -0.7, 0.2],
        elbowL: [1, -0.3, -0.6],
        footL: [0, 0, 0.12],
      },
      { t: 1.14, footL: [0, 0.04, 0.05] },
      home(1.25),
    ]),
  });
  // A thrust with the upper end, the staff level.
  make({
    name: 'Staff_Thrust',
    seconds: 1.2,
    base: idle,
    impact: 0.5,
    tracks: {
      ...swing(STAFF, OFFHAND.staff, [
        home(0),
        {
          t: 0.36,
          hips: [-0.01, -0.1, -0.09],
          hipsTurn: [-20, 2, 0],
          chest: [-14, 4, 0],
          grip: [-0.22, 1.15, 0.32],
          haft: [-0.75, 0.35, 0.55],
          elbowR: [-1, -0.5, -0.3],
          elbowL: [0.9, -0.2, -0.8],
        },
        {
          t: 0.5,
          hips: [0.01, -0.15, 0.11],
          hipsTurn: [4, 6, 0],
          chest: [20, 10, 0],
          grip: [0.06, 1.16, 0.6],
          haft: [-0.34, 0.36, 0.87],
          elbowR: [-1, -0.6, 0],
          elbowL: [1, -0.4, -0.3],
        },
        {
          t: 0.62,
          hips: [0.01, -0.15, 0.11],
          hipsTurn: [4, 6, 0],
          chest: [19, 10, 0],
          grip: [0.06, 1.15, 0.58],
          haft: [-0.34, 0.36, 0.87],
          elbowR: [-1, -0.6, 0],
          elbowL: [1, -0.4, -0.3],
        },
        {
          t: 0.86,
          hips: [0, -0.1, 0],
          grip: [-0.06, 1.18, 0.36],
          haft: [-0.45, 0.6, 0.65],
        },
        home(1.2),
      ]),
      // Off the ground well before the thrust and down with it: held low it is dragged.
      footL: strides([
        [0, [0, 0, 0]],
        [0.28, [0, 0, 0]],
        [0.4, [0, 0.075, 0.06]],
        [0.45, [0, 0.07, 0.12]],
        [0.5, [0, 0, 0.16]],
        [0.66, [0, 0, 0.16]],
        [0.86, [0, 0.06, 0.08]],
        [1.06, [0, 0, 0]],
      ]),
    },
  });
  // The lower end swung up and forward, the left hand leading.
  make({
    name: 'Staff_Rise',
    seconds: 1.2,
    base: idle,
    impact: 0.52,
    tracks: {
      ...swing(STAFF, OFFHAND.staff, [
        home(0),
        {
          t: 0.34,
          hips: [0.02, -0.13, -0.05],
          hipsTurn: [6, 6, 0],
          chest: [16, 10, 2],
          grip: [-0.16, 1.22, 0.46],
          haft: [-0.42, 0.72, 0.55],
          elbowR: [-1, -0.4, 0],
          elbowL: [0.9, -0.2, -0.8],
        },
        {
          t: 0.46,
          hips: [0, -0.12, 0.05],
          hipsTurn: [-10, 4, 0],
          chest: [-6, 6, 0],
          grip: [-0.2, 1.24, 0.36],
          haft: [-0.3, 0.95, -0.1],
          elbowR: [-1, -0.2, -0.3],
          elbowL: [0.9, -0.6, 0],
        },
        {
          t: 0.52,
          hips: [-0.01, -0.1, 0.08],
          hipsTurn: [-24, 2, 0],
          chest: [-24, 2, -2],
          grip: [-0.22, 1.3, 0.24],
          haft: [-0.24, 0.42, -0.86],
          elbowR: [-1, 0, -0.5],
          elbowL: [0.8, -0.7, 0.2],
        },
        {
          t: 0.62,
          hips: [-0.01, -0.09, 0.08],
          hipsTurn: [-30, 0, 0],
          chest: [-32, -4, -3],
          grip: [-0.22, 1.36, 0.2],
          haft: [-0.24, 0.05, -0.95],
          elbowR: [-1, 0.1, -0.5],
          elbowL: [0.8, -0.8, 0.2],
        },
        {
          t: 0.8,
          hips: [-0.01, -0.08, 0.06],
          hipsTurn: [-27, 1, 0],
          chest: [-26, -1, -2],
          grip: [-0.22, 1.33, 0.24],
          haft: [-0.3, 0.4, -0.8],
          elbowR: [-1, 0, -0.5],
          elbowL: [0.8, -0.8, 0.1],
        },
        home(1.06),
        home(1.2),
      ]),
      footL: strides([
        [0, [0, 0, 0]],
        [0.28, [0, 0, 0]],
        [0.38, [0.01, 0.05, 0.03]],
        [0.45, [0.02, 0.045, 0.09]],
        [0.52, [0.02, 0, 0.13]],
        [0.86, [0.02, 0, 0.13]],
        [1.02, [0.01, 0.06, 0.06]],
        [1.18, [0, 0, 0]],
      ]),
    },
  });
  ready(
    'Staff_Block',
    swing({ ...STAFF, chest: [4, -2, 0], hips: [0, -0.12, -0.03], hipsTurn: [-8, 0, 0] }, -0.44, [
      {
        t: 0,
        grip: [-0.22, 1.42, 0.42],
        haft: [-0.97, 0.22, 0],
        elbowR: [-0.7, -0.8, 0],
        elbowL: [0.7, -0.8, 0],
      },
    ]),
  );

  // --- Bow ----------------------------------------------------------------------------------
  // An arrow lies on the string and two fingers of the right hand with it.
  const bowHome = {
    hips: [0, -0.05, 0],
    hipsTurn: [-26, 2, 0],
    chest: [-16, 4, 0],
    head: [2, 2, 0],
    gripL: [0.12, 1.1, 0.46],
    haftL: [0.42, 0.9, 0.08],
    palmL: [-0.1, -0.15, 1],
    elbowL: [1, -0.6, -0.3],
    gripR: [-0.02, 1.1, 0.26],
    haftR: [0.5, 0.85, 0.1],
    elbowR: [-0.9, -0.6, -0.5],
    fistR: [0.85],
  };
  type Bow = { [K in keyof typeof bowHome]: number[] };
  const bow = (moments: readonly (Partial<Bow> & { t: number })[]): Tracks => {
    const out: Tracks = { fistL: [at(0, 1)] };
    for (const c of Object.keys(bowHome) as (keyof Bow)[])
      out[c] = moments.map((m) => [m.t, ...(m[c] ?? bowHome[c])] as Key);
    return out;
  };
  ready('Bow_Ready', bow([{ t: 0 }]));
  // The draw, the string let go, a hand to the quiver and the next arrow to the string. The shot
  // comes first: a wind-up is a draw, and what follows it has the time until the next.
  const shot = (name: string, aim: Partial<Bow>, loose: Partial<Bow>) =>
    make({
      name,
      seconds: 2,
      base: idle,
      impact: 0.6,
      release: 0.6,
      tracks: bow([
        { t: 0 },
        { t: 0.42, ...aim },
        { t: 0.6, ...aim },
        { t: 0.68, ...aim, ...loose, fistR: [0.2] },
        { t: 0.86, ...aim, ...loose, fistR: [0.2] },
        {
          t: 1.16,
          hipsTurn: [-32, 0, 0],
          chest: [-20, -3, 0],
          gripL: [0.12, 1.2, 0.5],
          haftL: [0.2, 0.95, 0.05],
          gripR: [-0.22, 1.63, -0.12],
          haftR: [0.5, -0.8, 0.2],
          elbowR: [-0.8, 0.5, 0.5],
          fistR: [0.6],
        },
        {
          t: 1.42,
          hipsTurn: [-30, 0, 0],
          chest: [-16, 2, 0],
          gripL: [0.12, 1.16, 0.5],
          haftL: [0.3, 0.92, 0.05],
          gripR: [-0.16, 1.4, 0.24],
          haftR: [0.5, 0.4, 0.4],
          elbowR: [-1, 0, 0.1],
          fistR: [0.85],
        },
        { t: 1.68 },
        { t: 2 },
      ]),
    });
  shot(
    'Bow_Shot',
    {
      hips: [-0.01, -0.05, -0.01],
      hipsTurn: [-48, 0, 0],
      chest: [-34, -2, 0],
      head: [0, 0, -6],
      gripL: [0.06, 1.45, 0.655],
      haftL: [-0.12, 0.99, 0],
      palmL: [0, 0, 1],
      elbowL: [0.7, -0.7, 0],
      gripR: [-0.07, 1.47, 0.11],
      haftR: [0.25, 0.95, 0.1],
      elbowR: [-0.55, 0.1, -1],
    },
    { gripL: [0.07, 1.43, 0.66], gripR: [-0.19, 1.47, -0.03] },
  );
  // From the hip, the bow canted: quick, and loosed low.
  shot(
    'Bow_Snap',
    {
      hips: [0, -0.12, 0.02],
      hipsTurn: [-40, 4, 0],
      chest: [-32, 6, -4],
      head: [0, 0, -4],
      gripL: [0.06, 1.25, 0.65],
      haftL: [-0.62, 0.78, 0],
      palmL: [0, 0, 1],
      elbowL: [0.8, -0.5, 0],
      gripR: [-0.13, 1.25, 0.12],
      haftR: [-0.3, 0.95, 0.1],
      elbowR: [-0.7, -0.1, -1],
    },
    { gripL: [0.07, 1.24, 0.66], gripR: [-0.26, 1.22, 0.0] },
  );
  // Up on a long front leg, the draw to the ear.
  shot(
    'Bow_High',
    {
      hips: [-0.03, -0.11, -0.07],
      hipsTurn: [-52, -4, 0],
      chest: [-32, -9, 4],
      head: [0, -4, -6],
      gripL: [0.06, 1.58, 0.58],
      haftL: [-0.05, 0.96, -0.24],
      palmL: [0, 0.24, 0.96],
      elbowL: [0.7, -0.7, 0],
      gripR: [-0.08, 1.46, 0.05],
      haftR: [0.2, 0.95, -0.15],
      elbowR: [-0.6, 0, -1],
    },
    { gripL: [0.07, 1.57, 0.6], gripR: [-0.2, 1.43, -0.08] },
  );
  // The bow across the way, the right hand on the string behind it.
  ready(
    'Bow_Block',
    bow([
      {
        t: 0,
        hips: [0, -0.13, -0.05],
        hipsTurn: [-20, 0, 0],
        chest: [-6, -2, 0],
        gripL: [0.08, 1.2, 0.5],
        haftL: [-0.93, 0.36, 0],
        palmL: [0, 0.1, 1],
        elbowL: [0.9, -0.6, 0],
        gripR: [-0.18, 1.12, 0.3],
        haftR: [0.5, 0.8, 0.2],
      },
    ]),
  );
  // A spell from the open right hand, the bow held low out of its way.
  {
    const aside: Partial<Bow> = {
      gripL: [0.34, 0.98, 0.26],
      haftL: [0.25, 0.93, 0.26],
      palmL: [0.5, -0.1, 0.85],
    };
    const open: Partial<Bow> = {
      ...aside,
      hipsTurn: [-6, 0, 0],
      chest: [8, 0, 0],
      gripR: [-0.24, 1.36, 0.5],
      haftR: [-0.75, 0.5, 0.1],
      elbowR: [-0.9, -0.7, 0],
      fistR: [0],
    };
    const cast = (name: string, seconds: number, moments: (Partial<Bow> & { t: number })[]) =>
      make({
        name,
        seconds,
        loop: name === 'Bow_Cast_Loop',
        base: idle,
        ...(name === 'Bow_Cast_Release' ? { release: 0.12 } : {}),
        tracks: { ...bow(moments), palmR: [at(0, 0.1, 0.6, 0.8)] },
      });
    cast('Bow_Cast_Enter', 0.45, [{ t: 0 }, { t: 0.45, ...open }]);
    cast('Bow_Cast_Loop', 2, [
      { t: 0, ...open },
      { t: 0.5, ...open, gripR: [-0.22, 1.385, 0.51], haftR: [-0.7, 0.58, 0.1] },
      { t: 1, ...open, gripR: [-0.24, 1.37, 0.52] },
      { t: 1.5, ...open, gripR: [-0.26, 1.345, 0.5], haftR: [-0.8, 0.42, 0.1] },
      { t: 2, ...open },
    ]);
    const thrown: Partial<Bow> = {
      ...open,
      hips: [0.01, -0.08, 0.05],
      hipsTurn: [4, 3, 0],
      chest: [24, 6, 0],
      gripR: [-0.16, 1.38, 0.66],
    };
    cast('Bow_Cast_Release', 0.95, [
      { t: 0, ...open },
      { t: 0.12, ...thrown },
      { t: 0.45, ...thrown, gripR: [-0.17, 1.36, 0.63] },
      { t: 0.95 },
    ]);
  }

  // --- Drawing and putting away -------------------------------------------------------------
  const down = { r: puppet.gripOf(idle, 0, 'r'), l: puppet.gripOf(idle, 0, 'l') };
  const swordHome = puppet.gripOf(sword, 0, 'r');
  const none: Moment = {
    t: 0,
    hips: [0, 0, 0],
    hipsTurn: [0, 0, 0],
    chest: [0, 0, 0],
    head: [0, 0, 0],
  };
  // Across to the left hip and out forward and up.
  make({
    name: 'Draw_Hip',
    seconds: 0.9,
    base: idle,
    release: 0.3,
    easeIn: 0.2,
    tracks: {
      hips: [at(0, 0, 0, 0), at(0.3, 0.01, -0.03, 0), at(0.9, 0.04, -0.14, -0.02)],
      hipsTurn: [at(0, 0, 0, 0), at(0.3, 8, 3, 0), at(0.55, -8, 2, 0), at(0.9, 0, 0, 0)],
      chest: [at(0, 0, 0, 0), at(0.3, 22, 8, 3), at(0.55, -12, 2, 0), at(0.9, -10, 6, 0)],
      head: [at(0, 0, 0, 0), at(0.3, 14, 12, 0), at(0.6, 0, 2, 0)],
      gripR: [
        at(0, down.r.at),
        at(0.24, 0.2, 1.0, 0.2),
        at(0.3, 0.2, 1.0, 0.2),
        at(0.44, 0.05, 1.22, 0.42),
        at(0.58, -0.25, 1.3, 0.4),
        at(0.9, swordHome.at),
      ],
      haftR: [
        at(0, down.r.haft),
        at(0.24, 0.12, -0.55, -0.82),
        at(0.36, 0.12, -0.5, -0.85),
        at(0.46, 0.75, 0.1, 0.1),
        at(0.58, 0.1, 0.8, 0.6),
        at(0.9, swordHome.haft),
      ],
      elbowR: [
        at(0, -0.5, -0.6, -0.6),
        at(0.3, -0.7, -0.3, 0.6),
        at(0.58, -1, -0.4, -0.2),
        at(0.9, -0.6, -0.4, -0.6),
      ],
      fistR: [at(0, 1), at(0.14, 0.35), at(0.26, 1)],
    },
  });
  // Over the shoulder: up behind the neck, out over the head and down into the stance.
  const over = (stance: Stance, offhand: number, name: string) => {
    const end = 1.1;
    const t = swing(stance, offhand, [
      none,
      { ...none, t: 0.3, chest: [-14, -6, -6], hips: [0, -0.03, 0], head: [-8, 4, 0] },
      { t: end },
    ]);
    const l0 = down.l;
    make({
      name,
      seconds: end,
      base: idle,
      release: 0.38,
      easeIn: 0.2,
      tracks: {
        ...t,
        gripR: [
          at(0, down.r.at),
          at(0.18, -0.36, 1.45, 0.22),
          at(0.32, -0.2, 1.66, -0.12),
          at(0.38, -0.2, 1.66, -0.12),
          at(0.56, -0.28, 1.88, 0.02),
          at(0.74, -0.2, 1.52, 0.34),
          at(end, stance.grip),
        ],
        haftR: [
          at(0, down.r.haft),
          at(0.32, 0.42, -0.88, -0.2),
          at(0.44, 0.42, -0.85, -0.3),
          at(0.56, 0.1, -0.4, -0.9),
          at(0.68, -0.3, 0.75, -0.45),
          at(0.8, -0.05, 0.95, 0.2),
          at(end, stance.haft),
        ],
        elbowR: [
          at(0, -0.5, -0.6, -0.6),
          at(0.32, -0.8, 0.7, 0.6),
          at(0.56, -0.9, 0.2, 0.6),
          at(end, stance.elbowR),
        ],
        fistR: [at(0, 1), at(0.12, 0.2), at(0.26, 0.4), at(0.36, 1)],
        gripL: [at(0, l0.at), at(0.4, 0.3, 1.05, 0.22), at(0.7, 0.2, 1.15, 0.36)],
        haftL: [at(0, l0.haft), at(0.4, 0.1, 0.7, 0.7), at(0.7, 0, 0.9, 0.4)],
        fistL: [at(0, 1), at(0.4, 0.3), at(0.75, 0.3), at(0.92, 1)],
        offhand: [at(0, offhand, 0), at(0.62, offhand, 0), at(0.92, offhand, 1)],
      },
    });
  };
  over(TWO, OFFHAND.twoHanded, 'Draw_Back');
  over(STAFF, OFFHAND.staff, 'Draw_Staff');
  // The bow comes over the left shoulder in the left hand.
  {
    const end = 1.1;
    const t = bow([
      { t: 0, hips: [0, 0, 0], hipsTurn: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0] },
      { t: 0.32, hips: [0, -0.02, 0], hipsTurn: [4, 0, 0], chest: [14, -6, 5], head: [8, 4, 0] },
      { t: end },
    ]);
    make({
      name: 'Draw_Bow',
      seconds: end,
      base: idle,
      release: 0.38,
      easeIn: 0.2,
      tracks: {
        ...t,
        palmL: undefined,
        gripL: [
          at(0, down.l.at),
          at(0.18, 0.38, 1.45, 0.22),
          at(0.32, 0.22, 1.64, -0.12),
          at(0.38, 0.22, 1.64, -0.12),
          at(0.56, 0.3, 1.84, 0.04),
          at(0.76, 0.26, 1.4, 0.42),
          at(end, bowHome.gripL as unknown as V3),
        ],
        haftL: [
          at(0, down.l.haft),
          at(0.32, -0.42, -0.88, -0.2),
          at(0.44, -0.42, -0.85, -0.3),
          at(0.56, -0.2, -0.4, -0.9),
          at(0.68, 0.1, 0.8, -0.45),
          at(end, bowHome.haftL as unknown as V3),
        ],
        elbowL: [
          at(0, 0.5, -0.6, -0.6),
          at(0.32, 0.8, 0.7, 0.6),
          at(0.56, 0.9, 0.2, 0.6),
          at(end, bowHome.elbowL as unknown as V3),
        ],
        fistL: [at(0, 1), at(0.12, 0.2), at(0.26, 0.4), at(0.36, 1)],
        gripR: [at(0, down.r.at), at(end, bowHome.gripR as unknown as V3)],
        haftR: [at(0, down.r.haft), at(end, bowHome.haftR as unknown as V3)],
      },
    });
  }

  // --- Unarmed ------------------------------------------------------------------------------
  const sway: Tracks = {
    hips: [
      at(0, 0, 0, 0),
      at(0.6, 0.006, -0.018, 0),
      at(1.2, 0, 0, 0),
      at(1.8, -0.006, -0.018, 0),
      at(2.4, 0, 0, 0),
    ],
    chest: [
      at(0, 0, 0, 0),
      at(0.7, 1.5, 1.5, 0),
      at(1.3, 0, 0, 0),
      at(1.9, -1.5, 1.5, 0),
      at(2.4, 0, 0, 0),
    ],
  };
  // Fists before the chest, forearms well forward: held high, a troll's long arms hide its eyes.
  const fists: Tracks = {
    gripR: [at(0, -0.17, 1.33, 0.26)],
    haftR: [at(0, 0.5, 0.75, -0.45)],
    elbowR: [at(0, -0.4, -1, -0.2)],
    gripL: [at(0, 0.13, 1.36, 0.38)],
    haftL: [at(0, -0.5, 0.75, -0.45)],
    elbowL: [at(0, 0.35, -1, 0)],
  };
  make({
    name: 'Fists_Ready',
    seconds: 2.4,
    loop: true,
    base: guard,
    tracks: { ...sway, ...fists },
  });
  make({
    name: 'Fists_Block',
    seconds: 2.4,
    loop: true,
    base: guard,
    tracks: {
      ...sway,
      hips: sway.hips!.map((k) => at(k[0], k[1], k[2] - 0.05, k[3] - 0.02)),
      chest: sway.chest!.map((k) => at(k[0], k[1] + 6, k[2] + 14, k[3])),
      head: [at(0, 0, 14, 0)],
      gripR: [at(0, -0.09, 1.43, 0.33)],
      haftR: [at(0, -0.8, 0, -0.6)],
      palmR: [at(0, 0.15, 1, 0.1)],
      elbowR: [at(0, -0.5, -1, 0.2)],
      gripL: [at(0, 0.12, 1.45, 0.35)],
      haftL: [at(0, 0.8, 0, -0.6)],
      palmL: [at(0, -0.15, 1, 0.1)],
      elbowL: [at(0, 0.5, -1, 0.2)],
    },
  });

  // A round blow of the right hand off a planted foot. The library's throws the whole body down.
  {
    const [home, haft, palm]: V3[] = [
      [-0.17, 1.33, 0.26],
      [0.5, 0.75, -0.45],
      [0.35, 0.2, 0.9],
    ];
    make({
      name: 'Fists_Hook',
      seconds: 0.95,
      base: guard,
      impact: 0.31,
      tracks: {
        ...fists,
        hips: [
          at(0, 0, 0, 0),
          at(0.17, -0.03, -0.05, -0.03),
          at(0.31, 0.02, -0.05, 0.06),
          at(0.55, 0.02, -0.04, 0.05),
          at(0.95, 0, 0, 0),
        ],
        hipsTurn: [
          at(0, 0, 0, 0),
          at(0.17, -16, 2, 0),
          at(0.31, 14, 5, 0),
          at(0.42, 20, 5, 0),
          at(0.55, 18, 5, 0),
          at(0.95, 0, 0, 0),
        ],
        chest: [
          at(0, 0, 0, 0),
          at(0.17, -26, 3, -5),
          at(0.31, 24, 8, 0),
          at(0.42, 38, 9, 4),
          at(0.55, 34, 8, 3),
          at(0.95, 0, 0, 0),
        ],
        head: [at(0, 0, 5, 0)],
        gripR: [
          at(0, home),
          at(0.17, -0.4, 1.3, 0.12),
          at(0.25, -0.42, 1.4, 0.4),
          at(0.31, -0.1, 1.44, 0.6),
          at(0.42, 0.16, 1.42, 0.44),
          at(0.55, 0.14, 1.41, 0.42),
          at(0.95, home),
        ],
        haftR: [
          at(0, haft),
          at(0.17, 0.1, 0.9, 0.3),
          at(0.31, 0, 1, 0.1),
          at(0.55, -0.1, 1, 0.1),
          at(0.95, haft),
        ],
        palmR: [
          at(0, palm),
          at(0.17, 0.2, 0, 1),
          at(0.31, 0.75, 0, 0.65),
          at(0.42, 1, 0, 0),
          at(0.55, 1, 0, 0.1),
          at(0.95, palm),
        ],
        elbowR: [
          at(0, -0.4, -1, -0.2),
          at(0.17, -1, -0.4, -0.4),
          at(0.31, -1, 0, 0),
          at(0.55, -1, -0.1, 0.4),
          at(0.95, -0.4, -1, -0.2),
        ],
        footR: [
          at(0, 0, 0, 0, 0, 0),
          at(0.31, 0, 0, 0.02, 14, 22),
          at(0.55, 0, 0, 0.02, 14, 20),
          at(0.95, 0, 0, 0, 0, 0),
        ],
        footL: [at(0, 0, 0, 0, 0, 0)],
      },
    });
  }

  // --- One-handed, and what the other hand has ----------------------------------------------
  const shield = puppet.gripOf(get('Idle_Shield_Loop'), 0, 'l');
  // The sword's stance with the shield before the left side rather than out behind the arm.
  make({
    name: 'Shield_Ready',
    seconds: (sword.frames - 1) / 30,
    loop: true,
    base: sword,
    plays: true,
    tracks: {
      chest: [at(0, -10, 0, 0)],
      gripL: [at(0, 0.12, 1.12, 0.38)],
      haftL: [at(0, shield.haft)],
      palmL: [at(0, shield.palm)],
      elbowL: [at(0, 1, -0.4, 0.2)],
      fistL: [at(0, 1)],
    },
  });
  // Behind the shield, the blade ready beside it.
  make({
    name: 'Shield_Block',
    seconds: 2.4,
    loop: true,
    base: sword,
    tracks: {
      ...sway,
      hips: sway.hips!.map((k) => at(k[0], k[1], k[2] - 0.05, k[3] - 0.04)),
      hipsTurn: [at(0, -14, 4, 0)],
      chest: sway.chest!.map((k) => at(k[0], k[1] - 14, k[2] + 10, k[3])),
      gripL: [at(0, 0.06, 1.34, 0.42)],
      haftL: [at(0, shield.haft)],
      palmL: [at(0, shield.palm)],
      elbowL: [at(0, 1, -0.5, 0.2)],
      fistL: [at(0, 1)],
    },
  });
  // The library's sword cuts leap a meter and more, which a body the rules hold in place has to
  // slide over. These stand on the back foot and step with the front one; the left arm stays
  // before the body, for a shield or a book to be where it belongs.
  type Cut = {
    t: number;
    hips?: V3;
    hipsTurn?: V3;
    chest?: V3;
    head?: V3;
    grip?: V3;
    haft?: V3;
    elbow?: V3;
    left?: V3;
    step?: V3;
  };
  const cut = (name: string, seconds: number, impact: number, moments: readonly Cut[]) => {
    const rows = [{ t: 0 }, ...moments, { t: seconds }] as readonly Cut[];
    const key = (c: Exclude<keyof Cut, 't'>, rest: V3) => rows.map((m) => at(m.t, m[c] ?? rest));
    make({
      name,
      seconds,
      base: sword,
      impact,
      tracks: {
        hips: key('hips', [0, 0, 0]),
        hipsTurn: key('hipsTurn', [0, 0, 0]),
        chest: key('chest', [-6, 0, 0]),
        head: key('head', [0, 3, 0]),
        gripR: key('grip', swordHome.at),
        haftR: key('haft', swordHome.haft),
        elbowR: key('elbow', [-0.7, -0.5, -0.5]),
        fistR: [at(0, 1)],
        gripL: key('left', [0.18, 1.1, 0.4]),
        haftL: [at(0, shield.haft)],
        palmL: [at(0, shield.palm)],
        elbowL: [at(0, 1, -0.4, 0.2)],
        fistL: [at(0, 1)],
        footL: rows.map((m) => at(m.t, m.step ?? [0, 0, 0], 0, (m.step?.[1] ?? 0) * 120)),
        footR: [at(0, 0, 0, 0, 0, 0)],
      },
    });
  };
  // From over the right shoulder down across to the left hip.
  cut('Sword_Cut', 1.05, 0.43, [
    {
      t: 0.12,
      hipsTurn: [-8, 0, 0],
      chest: [-18, -2, -2],
      grip: [-0.5, 1.32, 0.2],
      haft: [-0.35, 0.92, -0.05],
      elbow: [-0.8, -0.7, -0.2],
    },
    {
      t: 0.26,
      hips: [-0.03, 0.02, -0.06],
      hipsTurn: [-20, 0, 0],
      chest: [-30, -5, -5],
      grip: [-0.42, 1.58, 0],
      haft: [0, 0.55, -0.84],
      elbow: [-1, -0.2, 0],
      step: [0, 0.03, 0.03],
    },
    {
      t: 0.37,
      hips: [-0.01, -0.02, 0.04],
      hipsTurn: [-4, 4, 0],
      chest: [2, 8, 0],
      grip: [-0.34, 1.5, 0.4],
      haft: [-0.25, 0.92, 0.22],
      elbow: [-1, -0.5, 0],
      step: [0.01, 0.05, 0.12],
    },
    {
      t: 0.43,
      hips: [0.01, -0.07, 0.09],
      hipsTurn: [9, 6, 0],
      chest: [20, 13, 1],
      grip: [-0.15, 1.24, 0.6],
      left: [0.34, 1.08, 0.4],
      haft: [0.12, 0.55, 0.83],
      elbow: [-0.9, -0.6, 0],
      step: [0.01, 0, 0.16],
    },
    {
      t: 0.52,
      hips: [0.03, -0.1, 0.1],
      hipsTurn: [18, 7, 0],
      chest: [36, 17, 4],
      grip: [0.1, 0.98, 0.5],
      left: [0.42, 0.94, 0.26],
      haft: [0.38, 0.05, 0.92],
      elbow: [-1, -0.2, 0.2],
      step: [0.01, 0, 0.16],
    },
    {
      t: 0.6,
      hips: [0.03, -0.1, 0.1],
      hipsTurn: [18, 7, 0],
      chest: [38, 17, 4],
      grip: [0.17, 0.92, 0.42],
      left: [0.43, 0.92, 0.22],
      haft: [0.6, -0.22, 0.77],
      elbow: [-1, -0.1, 0.2],
      step: [0.01, 0, 0.16],
    },
    {
      t: 0.74,
      hips: [0.03, -0.09, 0.09],
      hipsTurn: [16, 7, 0],
      chest: [34, 16, 4],
      grip: [0.15, 0.93, 0.42],
      left: [0.42, 0.93, 0.24],
      haft: [0.58, -0.18, 0.79],
      elbow: [-1, -0.1, 0.2],
      step: [0.01, 0, 0.16],
    },
    {
      t: 0.9,
      hipsTurn: [4, 2, 0],
      chest: [6, 4, 0],
      grip: [-0.26, 1.06, 0.42],
      haft: [-0.2, 0.55, 0.8],
      elbow: [-0.8, -0.6, 0],
      step: [0, 0.04, 0.07],
    },
  ]);
  // Low, from the left hip out to the right.
  cut('Sword_Backhand', 1.05, 0.43, [
    {
      t: 0.1,
      hipsTurn: [5, 1, 0],
      chest: [8, 2, 0],
      grip: [-0.3, 1.16, 0.42],
      haft: [-0.2, 0.95, 0.35],
      elbow: [-0.9, -0.6, 0],
    },
    {
      t: 0.26,
      hips: [0.02, -0.05, -0.04],
      hipsTurn: [16, 5, 0],
      chest: [38, 10, 4],
      grip: [0.12, 1.16, 0.36],
      haft: [0.62, 0.75, -0.2],
      elbow: [-0.7, -0.6, 0.5],
      left: [0.28, 1.16, 0.34],
    },
    {
      t: 0.37,
      hips: [0.01, -0.09, 0.05],
      hipsTurn: [6, 7, 0],
      chest: [20, 14, 0],
      grip: [0.06, 1.04, 0.5],
      haft: [0.85, 0.35, 0.4],
      elbow: [-0.9, -0.5, 0.2],
      left: [0.3, 1.12, 0.36],
      step: [0, 0.04, 0.08],
    },
    {
      t: 0.43,
      hips: [-0.01, -0.12, 0.08],
      hipsTurn: [-6, 8, 0],
      chest: [-4, 14, 0],
      grip: [-0.18, 1, 0.55],
      haft: [0.3, 0.25, 0.92],
      elbow: [-1, -0.5, 0],
      left: [0.3, 1.08, 0.38],
      step: [0, 0, 0.12],
    },
    {
      t: 0.52,
      hips: [-0.03, -0.11, 0.07],
      hipsTurn: [-18, 6, 0],
      chest: [-28, 9, -3],
      grip: [-0.5, 1.12, 0.32],
      haft: [-0.75, 0.55, 0.35],
      elbow: [-0.6, -0.8, -0.4],
      left: [0.28, 1.08, 0.38],
      step: [0, 0, 0.12],
    },
    {
      t: 0.72,
      hips: [-0.03, -0.09, 0.05],
      hipsTurn: [-17, 5, 0],
      chest: [-28, 7, -3],
      grip: [-0.52, 1.14, 0.22],
      haft: [-0.7, 0.7, 0.05],
      elbow: [-0.6, -0.8, -0.4],
      left: [0.26, 1.08, 0.38],
      step: [0, 0, 0.12],
    },
    { t: 0.9, step: [0, 0.04, 0.05] },
  ]);
  // Up over the head and straight down with the weight behind it: the heavy one.
  cut('Sword_Chop', 1.25, 0.5, [
    {
      t: 0.14,
      hipsTurn: [-6, -1, 0],
      chest: [-14, -3, -2],
      grip: [-0.48, 1.38, 0.22],
      haft: [-0.3, 0.94, -0.05],
      elbow: [-0.8, -0.7, -0.2],
    },
    {
      t: 0.33,
      hips: [-0.01, 0.05, -0.07],
      hipsTurn: [-14, -5, 0],
      chest: [-16, -13, -3],
      grip: [-0.3, 1.66, 0.1],
      haft: [0, 0.45, -0.89],
      elbow: [-1, 0, 0.3],
      left: [0.28, 1.22, 0.36],
      step: [0, 0.04, 0.05],
    },
    {
      t: 0.44,
      hips: [0, 0.0, 0.07],
      hipsTurn: [-4, 5, 0],
      chest: [0, 6, 0],
      grip: [-0.26, 1.58, 0.36],
      haft: [-0.04, 0.97, 0.1],
      elbow: [-1, -0.3, 0.2],
      step: [0.01, 0.06, 0.18],
    },
    {
      t: 0.5,
      hips: [0.01, -0.09, 0.13],
      hipsTurn: [5, 8, 0],
      chest: [10, 18, 0],
      head: [0, 8, 0],
      grip: [-0.16, 1.18, 0.64],
      haft: [0, 0.55, 0.84],
      elbow: [-0.9, -0.6, 0],
      left: [0.34, 1.12, 0.38],
      step: [0.01, 0, 0.22],
    },
    {
      t: 0.59,
      hips: [0.01, -0.16, 0.13],
      hipsTurn: [8, 10, 0],
      chest: [15, 23, 0],
      head: [0, 10, 0],
      grip: [-0.1, 0.84, 0.5],
      haft: [0.1, 0.05, 0.99],
      elbow: [-0.9, -0.5, -0.2],
      left: [0.4, 1.0, 0.34],
      step: [0.01, 0, 0.22],
    },
    {
      t: 0.84,
      hips: [0.01, -0.14, 0.12],
      hipsTurn: [7, 9, 0],
      chest: [13, 21, 0],
      head: [0, 9, 0],
      grip: [-0.1, 0.88, 0.48],
      haft: [0.1, 0.12, 0.99],
      elbow: [-0.9, -0.5, -0.2],
      left: [0.38, 1.02, 0.36],
      step: [0.01, 0, 0.22],
    },
    {
      t: 1.06,
      hipsTurn: [0, 3, 0],
      chest: [-2, 6, 0],
      grip: [-0.36, 1.08, 0.36],
      haft: [-0.3, 0.45, 0.84],
      elbow: [-0.8, -0.6, 0],
      step: [0.01, 0.05, 0.1],
    },
  ]);
  // The blade across the body, both ways out of the block's own frame.
  make({
    name: 'Sword_Guard',
    seconds: 2.4,
    loop: true,
    base: get('Sword_Block'),
    baseFrame: 13,
    tracks: sway,
  });
  // A spell from the blade, for one whose left hand is full: it is raised upright beside the head, and
  // points at whom the spell is for.
  {
    const behind: Tracks = {
      gripL: [at(0, 0.18, 1.1, 0.34)],
      haftL: [at(0, shield.haft)],
      palmL: [at(0, shield.palm)],
      elbowL: [at(0, 1, -0.4, 0.2)],
      fistL: [at(0, 1)],
      fistR: [at(0, 1)],
    };
    const up = {
      hipsTurn: [-10, 0, 0] as V3,
      chest: [-16, -4, -2] as V3,
      gripR: [-0.46, 1.34, 0.24] as V3,
      haftR: [-0.12, 0.97, 0.1] as V3,
      elbowR: [-0.8, -0.8, -0.1] as V3,
    };
    const rest = {
      hipsTurn: [0, 0, 0] as V3,
      chest: [-10, 0, 0] as V3,
      gripR: swordHome.at,
      haftR: swordHome.haft,
      elbowR: [-0.7, -0.5, -0.5] as V3,
    };
    type Limb = keyof typeof up;
    const limbs = Object.keys(up) as Limb[];
    const raised = (f: (k: Limb) => Key[]): Tracks =>
      Object.fromEntries(limbs.map((k) => [k, f(k)]));
    make({
      name: 'Sword_Cast_Enter',
      seconds: 0.45,
      base: sword,
      tracks: { ...behind, ...raised((k) => [at(0, rest[k]), at(0.45, up[k])]) },
    });
    make({
      name: 'Sword_Cast_Loop',
      seconds: 2,
      loop: true,
      base: sword,
      tracks: {
        ...behind,
        ...raised((k) => [at(0, up[k])]),
        gripR: [
          at(0, up.gripR),
          at(0.5, -0.45, 1.36, 0.24),
          at(1, -0.46, 1.345, 0.25),
          at(1.5, -0.47, 1.32, 0.24),
          at(2, up.gripR),
        ],
      },
    });
    const out: Record<Limb, V3> = {
      hipsTurn: [8, 3, 0],
      chest: [16, 7, 0],
      gripR: [-0.22, 1.24, 0.56],
      haftR: [0.02, 0.42, 0.9],
      elbowR: [-0.9, -0.7, 0],
    };
    make({
      name: 'Sword_Cast_Release',
      seconds: 0.95,
      base: sword,
      release: 0.14,
      tracks: {
        ...behind,
        ...raised((k) => [at(0, up[k]), at(0.14, out[k]), at(0.45, out[k]), at(0.95, rest[k])]),
        footL: [
          at(0, 0, 0, 0, 0, 0),
          at(0.07, 0, 0.03, 0.05, 0, 4),
          at(0.14, 0, 0, 0.1, 0, 0),
          at(0.5, 0, 0, 0.1, 0, 0),
          at(0.7, 0, 0.03, 0.05, 0, 4),
          at(0.95, 0, 0, 0, 0, 0),
        ],
        footR: [at(0, 0, 0, 0, 0, 0)],
      },
    });
  }
  // The left hand before the chest, open upward: an orb floats on it, a book lies in it.
  const bearing = { palmL: [at(0, -0.45, 0.12, 0.88)], fistL: [at(0, 0.35)] };
  make({
    name: 'Focus_Ready',
    seconds: (sword.frames - 1) / 30,
    loop: true,
    base: sword,
    plays: true,
    tracks: {
      chest: [at(0, 6, 0, 0)],
      gripL: [at(0, 0.24, 1.24, 0.36)],
      haftL: [at(0, 0.85, 0.2, 0.4)],
      elbowL: [at(0, 0.8, -0.9, -0.3)],
      ...bearing,
    },
  });
  make({
    name: 'Focus_Block',
    seconds: 2.4,
    loop: true,
    base: get('Sword_Block'),
    baseFrame: 13,
    tracks: {
      ...sway,
      gripL: [at(0, 0.14, 1.32, 0.52)],
      haftL: [at(0, 0.9, 0.3, 0.1)],
      elbowL: [at(0, 0.9, -0.7, 0)],
      ...bearing,
    },
  });

  // --- Spells from a staff -----------------------------------------------------------------
  // Upright before the body in the right hand, the left before it with the fingers spread.
  const casting = {
    hips: [0, -0.05, 0] as V3,
    hipsTurn: [-12, 0, 0] as V3,
    chest: [-4, -4, 0] as V3,
    gripR: [-0.38, 1.32, 0.3] as V3,
    haftR: [-0.08, 0.99, 0.1] as V3,
    elbowR: [-1, -0.6, -0.1] as V3,
    gripL: [0.2, 1.36, 0.44] as V3,
    haftL: [0.75, 0.5, 0.1] as V3,
    palmL: [-0.1, 0.6, 0.8] as V3,
    elbowL: [0.9, -0.7, 0] as V3,
  };
  const lower = (c: 'l' | 'r') => {
    const s = c === 'r' ? 0 : OFFHAND.staff;
    const h = Math.hypot(...STAFF.haft);
    return STAFF.grip.map((v, k) => v + (STAFF.haft[k] / h) * s) as unknown as V3;
  };
  make({
    name: 'Staff_Cast_Enter',
    seconds: 0.5,
    base: idle,
    tracks: {
      hips: [at(0, STAFF.hips), at(0.5, casting.hips)],
      hipsTurn: [at(0, STAFF.hipsTurn), at(0.5, casting.hipsTurn)],
      chest: [at(0, STAFF.chest), at(0.5, casting.chest)],
      gripR: [at(0, lower('r')), at(0.24, -0.3, 1.38, 0.34), at(0.5, casting.gripR)],
      haftR: [at(0, STAFF.haft), at(0.5, casting.haftR)],
      elbowR: [at(0, STAFF.elbowR), at(0.5, casting.elbowR)],
      gripL: [at(0, lower('l')), at(0.5, casting.gripL)],
      haftL: [at(0, STAFF.haft), at(0.5, casting.haftL)],
      palmL: [at(0, 0, 0.3, 1), at(0.5, casting.palmL)],
      elbowL: [at(0, STAFF.elbowL), at(0.5, casting.elbowL)],
      fistR: [at(0, 1)],
      fistL: [at(0, 1), at(0.25, 0)],
    },
  });
  const rounds = (f: (a: number) => number[]): Key[] =>
    Array.from({ length: 9 }, (_, i) => at(i * 0.25, ...f((i / 8) * 2 * Math.PI)));
  const about = (v: V3, a: number, r: V3): number[] => [
    v[0] + r[0] * Math.cos(a),
    v[1] + r[1] * Math.sin(a),
    v[2] + r[2] * Math.cos(a),
  ];
  make({
    name: 'Staff_Cast_Loop',
    seconds: 2,
    loop: true,
    base: idle,
    tracks: {
      hips: [at(0, casting.hips)],
      hipsTurn: [at(0, casting.hipsTurn)],
      chest: rounds((a) => about(casting.chest, a, [2.5, 2, 0])),
      gripR: rounds((a) => about(casting.gripR, a, [0, 0.025, 0.012])),
      haftR: [at(0, casting.haftR)],
      elbowR: [at(0, casting.elbowR)],
      gripL: rounds((a) => about(casting.gripL, a, [0.05, 0.05, 0.02])),
      haftL: rounds((a) => about(casting.haftL, a, [0.1, 0.12, 0])),
      palmL: [at(0, casting.palmL)],
      elbowL: [at(0, casting.elbowL)],
      fistR: [at(0, 1)],
      fistL: [at(0, 0)],
    },
  });
  // The head of the staff thrown forward at whom it is for, and back into the stance.
  make({
    name: 'Staff_Cast_Release',
    seconds: 1,
    base: idle,
    release: 0.2,
    tracks: {
      hips: [
        at(0, casting.hips),
        at(0.2, 0.01, -0.12, 0.09),
        at(0.5, 0.01, -0.11, 0.08),
        at(1, STAFF.hips),
      ],
      hipsTurn: [
        at(0, casting.hipsTurn),
        at(0.2, 6, 4, 0),
        at(0.5, 5, 4, 0),
        at(1, STAFF.hipsTurn),
      ],
      chest: [at(0, casting.chest), at(0.2, 14, 10, 0), at(0.5, 13, 9, 0), at(1, STAFF.chest)],
      gripR: [
        at(0, casting.gripR),
        at(0.2, -0.12, 1.3, 0.62),
        at(0.5, -0.12, 1.28, 0.6),
        at(1, lower('r')),
      ],
      haftR: [
        at(0, casting.haftR),
        at(0.2, 0, 0.55, 0.85),
        at(0.5, 0, 0.6, 0.8),
        at(1, STAFF.haft),
      ],
      elbowR: [
        at(0, casting.elbowR),
        at(0.2, -1, -0.5, 0),
        at(0.5, -1, -0.5, 0),
        at(1, STAFF.elbowR),
      ],
      gripL: [
        at(0, casting.gripL),
        at(0.2, 0.42, 1.12, 0.1),
        at(0.5, 0.4, 1.1, 0.12),
        at(1, lower('l')),
      ],
      haftL: [
        at(0, casting.haftL),
        at(0.2, -0.1, 0.95, 0.2),
        at(0.5, -0.1, 0.95, 0.25),
        at(1, STAFF.haft),
      ],
      palmL: [at(0, casting.palmL), at(0.2, 0.8, 0.1, 0.5), at(0.5, 0.7, 0, 0.6), at(1, 0, 0.3, 1)],
      elbowL: [at(0, casting.elbowL), at(0.2, 0.9, -0.3, -0.6), at(1, STAFF.elbowL)],
      fistR: [at(0, 1)],
      fistL: [at(0, 0), at(0.55, 0.1), at(0.95, 1)],
      footL: [
        at(0, 0, 0, 0, 0, 0),
        at(0.1, 0, 0.04, 0.08, 0, 4),
        at(0.2, 0, 0, 0.14, 0, 0),
        at(0.6, 0, 0, 0.14, 0, 0),
        at(0.8, 0, 0.04, 0.06, 0, 4),
        at(1, 0, 0, 0, 0, 0),
      ],
      footR: [at(0, 0, 0, 0, 0, 0)],
    },
  });

  // --- Struck -------------------------------------------------------------------------------
  // Added to whatever the body does: each starts from the pose it is measured against.
  const blow = (name: string, chest: V3, hips: V3, head: V3) =>
    make({
      name,
      seconds: 0.5,
      base: idle,
      tracks: {
        hips: [at(0, 0, 0, 0), at(0.09, hips), at(0.5, 0, 0, 0)],
        chest: [
          at(0, 0, 0, 0),
          at(0.09, chest),
          at(0.3, chest.map((v) => v * 0.2) as unknown as V3),
          at(0.5, 0, 0, 0),
        ],
        head: [at(0, 0, 0, 0), at(0.11, head), at(0.5, 0, 0, 0)],
      },
    });
  blow('Hit_Back', [8, 24, 0], [0, -0.03, 0.03], [4, -14, 0]);
  blow('Hit_Left', [-22, 4, -20], [-0.03, -0.02, 0], [-10, 6, -16]);
  blow('Hit_Right', [22, 4, 20], [0.03, -0.02, 0], [10, 6, 16]);

  // Dazed: the weight goes round over the feet, the head hangs and follows late.
  const ring = (n: number, f: (a: number) => number[], seconds: number): Key[] =>
    Array.from({ length: n + 1 }, (_, i) => at((i / n) * seconds, ...f((i / n) * 2 * Math.PI)));
  make({
    name: 'Stunned',
    seconds: 2.4,
    loop: true,
    base: idle,
    tracks: {
      hips: ring(
        12,
        (a) => [0.05 * Math.sin(a), -0.09 + 0.012 * Math.cos(2 * a), 0.03 * Math.cos(a)],
        2.4,
      ),
      hipsTurn: ring(12, (a) => [5 * Math.sin(a), 4, -3 * Math.sin(a)], 2.4),
      chest: ring(
        12,
        (a) => [8 * Math.sin(a - 0.6), 17 + 6 * Math.cos(a - 0.6), 9 * Math.sin(a - 0.5)],
        2.4,
      ),
      head: ring(
        12,
        (a) => [12 * Math.sin(a - 1.2), 30 + 9 * Math.cos(a - 1.2), 16 * Math.sin(a - 1.2)],
        2.4,
      ),
      // The arms hang clear and follow the sway, and what they hold points ahead, off the legs.
      gripR: ring(
        12,
        (a) => [-0.37 + 0.04 * Math.sin(a - 0.9), 0.82, 0.1 + 0.03 * Math.cos(a)],
        2.4,
      ),
      haftR: [at(0, -0.4, -0.1, 0.9)],
      elbowR: [at(0, -0.5, -0.2, -0.9)],
      gripL: ring(
        12,
        (a) => [0.37 + 0.04 * Math.sin(a - 0.9), 0.82, 0.1 + 0.03 * Math.cos(a)],
        2.4,
      ),
      haftL: [at(0, 0.4, -0.1, 0.9)],
      elbowL: [at(0, 0.5, -0.2, -0.9)],
      fistR: [at(0, 0.7)],
      fistL: [at(0, 0.5)],
    },
  });

  // --- At ease -------------------------------------------------------------------------------
  // The library's idle stands wide on bent knees with its fists closed, ready for anything: the
  // stance under a drawn weapon. Out of a fight the feet are under the hips, the knees nearly
  // straight and the hands open; the weight goes from one leg to the other and back. Both clips
  // stand on the same spots, so that one goes over into the other.
  const eased = (name: string, breaths: number, tracks: Tracks) => {
    const seconds = breath * breaths;
    const air = Array.from({ length: breaths * 2 + 1 }, (_, k) => k % 2);
    make({
      name,
      seconds,
      loop: true,
      base: idle,
      tracks: {
        ...tracks,
        chest: air.map((full, k) => {
          const t = (k / (breaths * 2)) * seconds;
          const [yaw, pitch, roll] = valueAt(tracks.chest!, t);
          return at(t, yaw, pitch - 1.6 * full, roll);
        }),
        footL: [at(0, -0.04, 0, -0.205, 17, 0)],
        footR: [at(0, 0.12, 0, 0.12, 27, 0)],
        elbowR: [at(0, -0.55, -0.3, -0.9)],
        elbowL: [at(0, 0.55, -0.3, -0.9)],
        haftR: [at(0, 0.12, 0.12, 1)],
        haftL: [at(0, -0.12, 0.12, 1)],
        fistR: [at(0, SLACK)],
        fistL: [at(0, SLACK)],
      },
    });
  };
  eased('Idle_Calm', 4, {
    hips: [at(0, 0.02, 0.024, 0.05), at(5.2, 0.026, 0.022, 0.048), at(8, 0.004, 0.026, 0.052)],
    hipsTurn: [at(0, 14, 0, -1.5), at(5.2, 12, 0, -2), at(8, 15, 0, 0)],
    chest: [at(0, 6, -1, 1.5), at(5.2, 8, -1, 2), at(8, 5, -1, 0)],
    head: [at(0, 2, 1, 0), at(3, -3, 2, 0), at(6, 3, 0, 0), at(8.6, 2, 1, 0)],
    gripR: [at(0, -0.262, 0.79, 0.0)],
    gripL: [at(0, 0.272, 0.782, 0.03), at(5.2, 0.277, 0.778, 0.03)],
  });
  // The weight on the other leg, and a look round.
  eased('Idle_Calm_Shift', 4, {
    hips: [at(0, -0.022, 0.022, 0.048), at(4, -0.03, 0.02, 0.044), at(7.4, -0.012, 0.025, 0.05)],
    hipsTurn: [at(0, 17, 0, 2), at(4, 19, 0, 2.5), at(7.4, 16, 0, 1)],
    chest: [at(0, 1, -1, -2), at(4, -2, 0, -2.5), at(7.4, 2, -1, -1)],
    head: [
      at(0, -2, 1, 0),
      at(2.4, -16, 1, 0),
      at(4.4, -17, 2, 0),
      at(6.4, 13, 0, 0),
      at(8.2, 11, 1, 0),
    ],
    gripR: [at(0, -0.272, 0.782, 0.02), at(4, -0.276, 0.778, 0.02)],
    gripL: [at(0, 0.262, 0.788, 0.05)],
  });
  const calm = made.find((c) => c.name === 'Idle_Calm')!;
  const loose = { r: puppet.gripOf(calm, 0, 'r'), l: puppet.gripOf(calm, 0, 'l') };

  // --- Emotes -------------------------------------------------------------------------------
  const waving = [0.45, 0.67, 0.89, 1.11, 1.33, 1.55].map((t, i) => {
    const s = i % 2 === 0 ? 1 : -1;
    return { t, x: s * 0.09, tilt: s * 0.45 };
  });
  make({
    name: 'Wave',
    seconds: 2.1,
    base: calm,
    easeIn: 0.25,
    easeOut: 0.3,
    tracks: {
      hipsTurn: [at(0, 0, 0, 0), at(0.4, 0, 0, 3), at(1.6, 0, 0, 3), at(2.1, 0, 0, 0)],
      chest: [at(0, 0, 0, 0), at(0.4, 0, -3, 5), at(1.6, 0, -3, 5), at(2.1, 0, 0, 0)],
      head: [at(0, 0, 0, 0), at(0.4, 0, -4, -4), at(1.6, 0, -4, -4), at(2.1, 0, 0, 0)],
      gripR: [
        at(0, loose.r.at),
        at(0.24, -0.4, 1.35, 0.2),
        ...waving.map((w) => at(w.t, -0.42 + w.x, 1.72, 0.16)),
        at(1.8, -0.4, 1.3, 0.18),
        at(2.1, loose.r.at),
      ],
      haftR: [
        at(0, loose.r.haft),
        ...waving.map((w) => at(w.t, 1, -w.tilt, 0.1)),
        at(2.1, loose.r.haft),
      ],
      palmR: [
        at(0, loose.r.palm),
        ...waving.map((w) => at(w.t, w.tilt, 1, 0.1)),
        at(2.1, loose.r.palm),
      ],
      elbowR: [
        at(0, -0.6, -0.7, -0.4),
        at(0.4, -0.8, -0.8, 0.1),
        at(1.6, -0.8, -0.8, 0.1),
        at(2.1, -0.6, -0.7, -0.4),
      ],
      fistR: [at(0, SLACK), at(0.3, 0), at(1.7, 0), at(2.1, SLACK)],
    },
  });
  make({
    name: 'Point',
    seconds: 1.9,
    base: calm,
    easeIn: 0.25,
    easeOut: 0.3,
    tracks: {
      hipsTurn: [at(0, 0, 0, 0), at(0.4, 6, 0, 0), at(1.3, 6, 0, 0), at(1.9, 0, 0, 0)],
      chest: [at(0, 0, 0, 0), at(0.4, 16, 4, 0), at(1.3, 16, 4, 0), at(1.9, 0, 0, 0)],
      head: [at(0, 0, 0, 0), at(0.4, 0, 0, 0), at(1.9, 0, 0, 0)],
      gripR: [
        at(0, loose.r.at),
        at(0.2, -0.26, 1.2, 0.25),
        at(0.42, -0.1, 1.48, 0.7),
        at(0.55, -0.1, 1.47, 0.67),
        at(1.3, -0.1, 1.47, 0.67),
        at(1.9, loose.r.at),
      ],
      haftR: [
        at(0, loose.r.haft),
        at(0.42, 0.75, 0.65, 0),
        at(1.3, 0.75, 0.65, 0),
        at(1.9, loose.r.haft),
      ],
      palmR: [at(0, loose.r.palm), at(0.42, 0, 0, 1), at(1.3, 0, 0, 1), at(1.9, loose.r.palm)],
      elbowR: [
        at(0, -0.6, -0.7, -0.4),
        at(0.42, -0.8, -0.8, 0),
        at(1.3, -0.8, -0.8, 0),
        at(1.9, -0.6, -0.7, -0.4),
      ],
      fistR: [at(0, 1)],
      pointR: [at(0, 0), at(0.35, 1), at(1.4, 1), at(1.75, 0)],
    },
  });
  make({
    name: 'Bow_Emote',
    seconds: 2.4,
    base: calm,
    easeIn: 0.25,
    easeOut: 0.3,
    tracks: {
      hips: [
        at(0, 0, 0, 0),
        at(0.75, 0, -0.02, -0.12),
        at(1.35, 0, -0.02, -0.12),
        at(2.2, 0, 0, 0),
      ],
      hipsTurn: [at(0, 0, 0, 0), at(0.75, 0, 24, 0), at(1.35, 0, 24, 0), at(2.2, 0, 0, 0)],
      chest: [at(0, 0, 0, 0), at(0.8, 0, 30, 0), at(1.4, 0, 30, 0), at(2.25, 0, 0, 0)],
      head: [at(0, 0, 0, 0), at(0.8, 0, 58, 0), at(1.4, 0, 58, 0), at(2.2, 0, 0, 0)],
      gripR: [
        at(0, loose.r.at),
        at(0.3, -0.18, 1.12, 0.26),
        at(0.75, 0.02, 1.02, 0.36),
        at(1.4, 0.02, 1.02, 0.36),
        at(2.4, loose.r.at),
      ],
      haftR: [
        at(0, loose.r.haft),
        at(0.75, 0, 0.9, 0.45),
        at(1.4, 0, 0.9, 0.45),
        at(2.4, loose.r.haft),
      ],
      palmR: [at(0, loose.r.palm), at(0.75, 1, 0, 0.1), at(1.4, 1, 0, 0.1), at(2.4, loose.r.palm)],
      elbowR: [
        at(0, -0.6, -0.7, -0.4),
        at(0.75, -1, -0.3, 0),
        at(1.4, -1, -0.3, 0),
        at(2.4, -0.6, -0.7, -0.4),
      ],
      fistR: [at(0, SLACK), at(0.4, 0.1), at(1.9, 0.1), at(2.4, SLACK)],
      gripL: [
        at(0, loose.l.at),
        at(0.75, 0.42, 0.98, -0.18),
        at(1.4, 0.42, 0.98, -0.18),
        at(2.4, loose.l.at),
      ],
      haftL: [
        at(0, loose.l.haft),
        at(0.75, -0.2, -0.3, 1),
        at(1.4, -0.2, -0.3, 1),
        at(2.4, loose.l.haft),
      ],
      fistL: [at(0, SLACK), at(0.5, 0.2), at(1.9, 0.2), at(2.4, SLACK)],
    },
  });
  const cheer = (s: number): Tracks => {
    const S = s > 0 ? 'L' : 'R';
    const d = s > 0 ? loose.l : loose.r;
    const high = (t: number, y: number) => at(t, s * 0.34, y, 0.12);
    return {
      [`grip${S}`]: [
        at(0, d.at),
        at(0.22, s * 0.36, 1.3, 0.24),
        high(0.46, 1.92),
        high(0.68, 1.74),
        high(0.9, 1.94),
        high(1.12, 1.76),
        high(1.34, 1.92),
        at(1.62, s * 0.36, 1.3, 0.2),
        at(1.9, d.at),
      ],
      [`haft${S}`]: [
        at(0, d.haft),
        at(0.46, -s * 0.9, 0.1, 0.3),
        at(1.34, -s * 0.9, 0.1, 0.3),
        at(1.9, d.haft),
      ],
      [`palm${S}`]: [
        at(0, d.palm),
        at(0.46, s * 0.1, 1, 0),
        at(1.34, s * 0.1, 1, 0),
        at(1.9, d.palm),
      ],
      [`elbow${S}`]: [
        at(0, s * 0.6, -0.7, -0.4),
        at(0.4, s, -0.4, 0.2),
        at(1.4, s, -0.4, 0.2),
        at(1.9, s * 0.6, -0.7, -0.4),
      ],
    };
  };
  make({
    name: 'Cheer',
    seconds: 1.9,
    base: calm,
    easeIn: 0.25,
    easeOut: 0.3,
    tracks: {
      ...cheer(1),
      ...cheer(-1),
      hips: [
        at(0, 0, 0, 0),
        at(0.22, 0, -0.1, 0),
        at(0.46, 0, 0.01, 0.02),
        at(0.68, 0, -0.06, 0),
        at(0.9, 0, 0.01, 0.02),
        at(1.12, 0, -0.06, 0),
        at(1.34, 0, 0.01, 0.02),
        at(1.9, 0, 0, 0),
      ],
      chest: [
        at(0, 0, 0, 0),
        at(0.22, 0, 8, 0),
        at(0.46, 0, -10, 0),
        at(1.34, 0, -10, 0),
        at(1.9, 0, 0, 0),
      ],
      head: [at(0, 0, 0, 0), at(0.46, 0, -14, 0), at(1.34, 0, -14, 0), at(1.9, 0, 0, 0)],
    },
  });
  // Palms up beside the shoulders, and the head to one side.
  const shrug = (s: number): Tracks => {
    const S = s > 0 ? 'L' : 'R';
    const d = s > 0 ? loose.l : loose.r;
    const up = (t: number) => at(t, s * 0.4, 1.2, 0.28);
    return {
      [`grip${S}`]: [at(0, d.at), up(0.38), at(0.6, s * 0.41, 1.23, 0.28), up(1.05), at(1.6, d.at)],
      [`haft${S}`]: [
        at(0, d.haft),
        at(0.38, s * 0.3, 0.1, -0.9),
        at(1.05, s * 0.3, 0.1, -0.9),
        at(1.6, d.haft),
      ],
      [`palm${S}`]: [
        at(0, d.palm),
        at(0.38, s * 0.8, 0.45, 0.3),
        at(1.05, s * 0.8, 0.45, 0.3),
        at(1.6, d.palm),
      ],
      [`elbow${S}`]: [
        at(0, s * 0.6, -0.7, -0.4),
        at(0.38, s * 0.5, -1, -0.2),
        at(1.05, s * 0.5, -1, -0.2),
        at(1.6, s * 0.6, -0.7, -0.4),
      ],
      [`fist${S}`]: [at(0, SLACK), at(0.3, 0), at(1.1, 0), at(1.6, SLACK)],
    };
  };
  make({
    name: 'Shrug',
    seconds: 1.6,
    base: calm,
    easeIn: 0.2,
    easeOut: 0.3,
    tracks: {
      ...shrug(1),
      ...shrug(-1),
      chest: [at(0, 0, 0, 0), at(0.4, 0, -5, 0), at(1.05, 0, -5, 0), at(1.6, 0, 0, 0)],
      head: [at(0, 0, 0, 0), at(0.4, 0, 2, 14), at(1.05, 0, 2, 14), at(1.6, 0, 0, 0)],
    },
  });
  // The hands on the belly, the head back, then bent over with it.
  const shakes = Array.from({ length: 12 }, (_, i) => 0.4 + i * 0.13);
  const belly = (s: number): Tracks => {
    const S = s > 0 ? 'L' : 'R';
    const d = s > 0 ? loose.l : loose.r;
    const y = s > 0 ? 1.1 : 1.02;
    const on = (t: number, dy = 0) => at(t, s * 0.1, y + dy, 0.25);
    return {
      [`grip${S}`]: [at(0, d.at), ...shakes.map((t, i) => on(t, i % 2 ? 0.018 : 0)), at(2.4, d.at)],
      [`haft${S}`]: [at(0, d.haft), at(0.4, 0, 0.9, 0.3), at(1.9, 0, 0.9, 0.3), at(2.4, d.haft)],
      [`palm${S}`]: [at(0, d.palm), at(0.4, -s, 0, 0.1), at(1.9, -s, 0, 0.1), at(2.4, d.palm)],
      [`elbow${S}`]: [
        at(0, s * 0.6, -0.7, -0.4),
        at(0.4, s, -0.5, 0),
        at(1.9, s, -0.5, 0),
        at(2.4, s * 0.6, -0.7, -0.4),
      ],
      [`fist${S}`]: [at(0, SLACK), at(0.35, 0.25), at(1.95, 0.25), at(2.4, SLACK)],
    };
  };
  make({
    name: 'Laugh',
    seconds: 2.4,
    base: calm,
    easeIn: 0.25,
    easeOut: 0.35,
    tracks: {
      ...belly(1),
      ...belly(-1),
      hips: [
        at(0, 0, 0, 0),
        at(0.4, 0, 0, 0.02),
        at(1.1, 0, -0.05, -0.05),
        at(1.9, 0, -0.04, -0.04),
        at(2.4, 0, 0, 0),
      ],
      chest: [
        at(0, 0, 0, 0),
        ...shakes.map((t, i) => at(t, 0, (i < 5 ? -13 : 16) + (i % 2 ? 4 : -3), 0)),
        at(2.4, 0, 0, 0),
      ],
      head: [
        at(0, 0, 0, 0),
        ...shakes.map((t, i) => at(t, 0, (i < 5 ? -24 : 22) + (i % 2 ? 4 : 0), i < 5 ? 5 : -4)),
        at(2.4, 0, 0, 0),
      ],
    },
  });
  // Laid down on the back, as the get-up clip begins.
  make({
    name: 'Rest_Lying',
    seconds: 4,
    loop: true,
    base: get('LayToIdle'),
    baseFrame: 0,
    tracks: {
      hips: [at(0, 0, 0.04, 0)],
      chest: [at(0, 0, 0, 0), at(1.8, 0, -2.5, 0), at(4, 0, 0, 0)],
    },
  });
  // On the ground, leaning back on the hands, as the get-up clip passes through it.
  make({
    name: 'Rest_Ground',
    seconds: 3.2,
    loop: true,
    base: get('LayToIdle'),
    baseFrame: 8,
    tracks: {
      head: [at(0, 0, 4, 0), at(1.1, 3, 6, 0), at(2.2, -2, 3, 0), at(3.2, 0, 4, 0)],
      // The library's frame has the hips in the ground and the right foot over it.
      hips: [at(0, 0, 0.07, 0)],
      footL: [at(0, 0, 0.03, 0, 0, 0)],
      footR: [at(0, 0, -0.035, 0, 0, 16)],
    },
  });

  // --- Steps --------------------------------------------------------------------------------
  const [walk, jog] = [get('Walk_Loop'), get('Jog_Fwd_Loop')];
  const steps: DenseClip[] = [];
  const left = (from: DenseClip, name: string, o: Omit<Parameters<typeof redirect>[3], 'name'>) => {
    const c = redirect(rig, from, idle, { name: `${name}Left`, ...o });
    steps.push(c, mirroredGait(rig, c, `${name}Right`));
  };
  left(walk, 'Walk_', { angle: 90, hips: 34, feet: 40, stride: 0.72, time: 0.8, calm: 0.5 });
  left(jog, 'Run_', { angle: 90, hips: 42, feet: 52, stride: 0.8, time: 0.86, calm: 0.35 });
  // The game's walk is a brisk one, between the library's stroll and its jog.
  steps.push(
    redirect(rig, walk, idle, {
      name: 'Walk_Brisk',
      angle: 0,
      hips: 0,
      stride: 1.4,
      time: 0.62,
      pitch: 4,
    }),
  );
  left(walk, 'Walk_Brisk', {
    angle: 90,
    hips: 40,
    feet: 48,
    stride: 0.95,
    time: 0.52,
    calm: 0.4,
  });
  steps.push(
    redirect(rig, walk, idle, {
      name: 'Walk_Back',
      angle: 0,
      hips: 0,
      stride: 0.75,
      time: 0.85,
      reverse: true,
      calm: 0.4,
      wide: 0.03,
      pitch: 4,
    }),
    redirect(rig, jog, idle, {
      name: 'Run_Back',
      angle: 0,
      hips: 0,
      stride: 0.58,
      time: 0.95,
      reverse: true,
      calm: 0.4,
      wide: 0.03,
      pitch: -8,
    }),
  );
  left(walk, 'Walk_Back', {
    angle: -45,
    hips: -24,
    feet: -30,
    stride: 0.75,
    time: 0.85,
    reverse: true,
    calm: 0.45,
    wide: 0.02,
    pitch: 4,
  });
  left(jog, 'Run_Back', {
    angle: -45,
    hips: -28,
    feet: -34,
    stride: 0.6,
    time: 0.92,
    reverse: true,
    calm: 0.4,
    wide: 0.02,
    pitch: -8,
  });
  // One stride of the clip turns as far as the animator lets a stride turn.
  const whole = 1 / LOCOMOTION_TUNING.turnStrides;
  const turning = puppet.make({
    name: 'Turn_Left',
    seconds: 1,
    loop: true,
    base: idle,
    tracks: { ...turningFeet(rig, idle, 1, whole), head: [at(0, 6, 2, 0)] },
  });
  steps.push(turning, mirroredGait(rig, turning, 'Turn_Right'));
  // --- A weapon in each hand -----------------------------------------------------------------
  const dual = dualRecipes(idle, down, sway).map((r) => puppet.make(r));

  // --- A foe's frenzy, last: whoever meets none does not load it ------------------------------
  const inHands = personFrenzy(
    // From a real head's joint: the library's own sits lower in it.
    mouthOf(createRig(keptRigs().masculine), 'masculine'),
    { ...swordHome, elbow: [-0.6, -0.4, -0.6] },
    { at: [0.2, 1.12, 0.36], haft: shield.haft, palm: shield.palm, elbow: [1, -0.5, 0.1] },
  );
  const frenzy = frenzyRecipes(puppet, rig, sword, inHands).map((r) => puppet.make(r));
  return { clips: [...made, ...steps, ...dual, ...frenzy], puppet };
}

/** Mirrored, and half a stride on, so that the left foot comes down where it did. */
function mirroredGait(rig: Rig, clip: DenseClip, name: string): DenseClip {
  const m = mirrored(rig, clip, name);
  const out = emptyClip(rig, name, m.frames, true, m.source);
  const n = rig.count * 4;
  const last = m.frames - 1;
  for (let f = 0; f <= last; f++) {
    const g = (f + Math.round(last / 2)) % last;
    out.r.set(m.r.subarray(g * n, g * n + n), f * n);
    out.root.set(m.root.subarray(g * 3, g * 3 + 3), f * 3);
    out.pelvis.set(m.pelvis.subarray(g * 3, g * 3 + 3), f * 3);
  }
  if (m.speed) out.speed = m.speed;
  return out;
}
