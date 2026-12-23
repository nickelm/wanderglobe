/**
 * The clips the free libraries do not have, made in code (P-051): bow, staff and two-handed
 * fighting, drawing and sheathing, blocks, a stun, sideways and backward steps, turning on the
 * spot, and a few emotes. Poses are given as a person would describe them (authoredPose.ts).
 *
 * What is held where: a sword, a two-handed weapon and a staff hang in the right hand by its
 * grip and the left hand takes the haft `OFFHAND` further down; a bow hangs in the left hand,
 * its limbs along the grip's y, and the right hand draws the string.
 */
import { LOCOMOTION_TUNING } from '../../src/game/animation';
import type { Rig } from '../../src/game/animation';
import { mirrored, Puppet, readHands } from './authoredPose';
import type { Key, MadeClip, Recipe, Tracks } from './authoredPose';
import type { V3 } from './vec';
import { redirect, turningFeet } from './authoredGait';
import { emptyClip } from './clipsLib';
import type { DenseClip, Library } from './clipsLib';

/** Where the left hand holds a two-handed haft, from the right one along it (m). */
export const OFFHAND = { twoHanded: -0.2, staff: -0.4 } as const;

const at = (t: number, ...v: readonly (number | V3)[]): Key => [t, ...v.flat()] as Key;

/** A pose of both arms on one haft, with the body under it. */
interface Stance {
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
  grip: [-0.08, 1.04, 0.35],
  haft: [0.06, 0.92, 0.38],
  elbowR: [-0.8, -0.7, -0.4],
  elbowL: [0.8, -0.8, -0.1],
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
type Moment = Partial<Stance> & { t: number; footL?: V3; footR?: V3 };

/** Keys for the arms and the trunk through a row of moments, each filled up from the stance. */
function swing(stance: Stance, offhand: number, moments: readonly Moment[]): Tracks {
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
        footL: [0, 0.03, 0.05],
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
      { t: 1.2, footL: [0, 0.03, 0.03] },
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
    tracks: swing(STAFF, OFFHAND.staff, [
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
        footL: [0, 0, 0.16],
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
        footL: [0, 0, 0.16],
      },
      {
        t: 0.86,
        hips: [0, -0.1, 0],
        grip: [-0.06, 1.18, 0.36],
        haft: [-0.45, 0.6, 0.65],
        footL: [0, 0.05, 0.07],
      },
      home(1.2),
    ]),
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
  const bowHome = {
    hips: [0, -0.04, 0],
    hipsTurn: [-24, 2, 0],
    chest: [-14, 3, 0],
    head: [4, 3, 0],
    gripL: [0.2, 1.08, 0.38],
    haftL: [-0.62, 0.74, 0.25],
    palmL: [-0.2, -0.3, 1],
    elbowL: [1, -0.5, -0.4],
    gripR: [-0.08, 1.08, 0.2],
    haftR: [0.35, 0.85, 0.35],
    elbowR: [-0.9, -0.7, -0.5],
    fistR: [0.75],
  };
  type Bow = { [K in keyof typeof bowHome]: number[] };
  const bow = (moments: readonly (Partial<Bow> & { t: number })[]): Tracks => {
    const out: Tracks = { fistL: [at(0, 1)] };
    for (const c of Object.keys(bowHome) as (keyof Bow)[])
      out[c] = moments.map((m) => [m.t, ...(m[c] ?? bowHome[c])] as Key);
    return out;
  };
  const drawn: Partial<Bow> = {
    hips: [-0.01, -0.05, -0.01],
    hipsTurn: [-48, 0, 0],
    chest: [-34, -2, 0],
    head: [0, 0, -6],
    gripL: [0.06, 1.45, 0.655],
    haftL: [-0.12, 0.99, 0],
    palmL: [0, 0, 1],
    elbowL: [0.7, -0.7, 0],
    gripR: [-0.07, 1.47, 0.12],
    haftR: [0.25, 0.95, 0.1],
    elbowR: [-0.55, 0.1, -1],
    fistR: [0.8],
  };
  ready('Bow_Ready', bow([{ t: 0 }]));
  // To the quiver, an arrow to the string, the draw to the cheek, and the string let go.
  make({
    name: 'Bow_Shot',
    seconds: 2,
    base: idle,
    impact: 1.25,
    release: 1.25,
    tracks: bow([
      { t: 0 },
      {
        t: 0.28,
        hipsTurn: [-30, 0, 0],
        chest: [-20, -3, 0],
        gripR: [-0.22, 1.63, -0.12],
        haftR: [0.5, -0.8, 0.2],
        elbowR: [-0.8, 0.5, 0.5],
        fistR: [0.6],
      },
      {
        t: 0.6,
        hipsTurn: [-34, 0, 0],
        chest: [-12, 2, 0],
        gripL: [0.12, 1.28, 0.55],
        haftL: [-0.3, 0.95, 0.05],
        palmL: [0, 0, 1],
        gripR: [0.05, 1.3, 0.38],
        haftR: [0.2, 0.95, 0.2],
        elbowR: [-1, -0.4, -0.2],
        fistR: [0.8],
      },
      { t: 1.02, ...drawn },
      { t: 1.25, ...drawn, gripR: [-0.075, 1.47, 0.1] },
      {
        t: 1.33,
        ...drawn,
        gripL: [0.07, 1.44, 0.66],
        gripR: [-0.17, 1.47, -0.02],
        fistR: [0.2],
      },
      { t: 1.55, ...drawn, gripL: [0.07, 1.42, 0.65], gripR: [-0.2, 1.45, -0.04], fistR: [0.2] },
      { t: 2 },
    ]),
  });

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
  const reversed = (c: MadeClip, name: string): MadeClip => {
    const out = { ...emptyClip(rig, name, c.frames, false, c.source), report: c.report };
    const n = rig.count * 4;
    for (let f = 0; f < c.frames; f++) {
      const g = c.frames - 1 - f;
      out.r.set(c.r.subarray(g * n, g * n + n), f * n);
      out.root.set(c.root.subarray(g * 3, g * 3 + 3), f * 3);
      out.pelvis.set(c.pelvis.subarray(g * 3, g * 3 + 3), f * 3);
    }
    if (c.haft) out.haft = true;
    return { ...out, release: (c.frames - 1) / 30 - c.release! };
  };
  const both = (draw: Recipe, away: string) => {
    make(draw);
    made.push(reversed(made[made.length - 1], away));
  };
  // Across to the left hip and out forward and up.
  both(
    {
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
    },
    'Sheathe_Hip',
  );
  // Over the shoulder: up behind the neck, out over the head and down into the stance.
  const over = (stance: Stance, offhand: number, name: string, away: string) => {
    const end = 1.1;
    const t = swing(stance, offhand, [
      none,
      { ...none, t: 0.3, chest: [-14, -6, -6], hips: [0, -0.03, 0], head: [-8, 4, 0] },
      { t: end },
    ]);
    const l0 = down.l;
    both(
      {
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
      },
      away,
    );
  };
  over(TWO, OFFHAND.twoHanded, 'Draw_Back', 'Sheathe_Back');
  over(STAFF, OFFHAND.staff, 'Draw_Staff', 'Sheathe_Staff');
  // The bow comes over the left shoulder in the left hand.
  {
    const end = 1.1;
    const t = bow([
      { t: 0, hips: [0, 0, 0], hipsTurn: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0] },
      { t: 0.32, hips: [0, -0.02, 0], hipsTurn: [4, 0, 0], chest: [14, -6, 5], head: [8, 4, 0] },
      { t: end },
    ]);
    both(
      {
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
      },
      'Sheathe_Bow',
    );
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
  make({ name: 'Fists_Ready', seconds: 2.4, loop: true, base: guard, tracks: sway });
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
      gripR: [at(0, -0.07, 1.47, 0.32)],
      haftR: [at(0, -0.8, 0, -0.6)],
      palmR: [at(0, 0.15, 1, 0.1)],
      elbowR: [at(0, -0.5, -1, 0.2)],
      gripL: [at(0, 0.1, 1.49, 0.34)],
      haftL: [at(0, 0.8, 0, -0.6)],
      palmL: [at(0, -0.15, 1, 0.1)],
      elbowL: [at(0, 0.5, -1, 0.2)],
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
      fistR: [at(0, 0.35)],
      fistL: [at(0, 0.35)],
    },
  });

  // --- Emotes -------------------------------------------------------------------------------
  const waving = [0.45, 0.67, 0.89, 1.11, 1.33, 1.55].map((t, i) => {
    const s = i % 2 === 0 ? 1 : -1;
    return { t, x: s * 0.09, tilt: s * 0.45 };
  });
  make({
    name: 'Wave',
    seconds: 2.1,
    base: idle,
    easeIn: 0.25,
    easeOut: 0.3,
    tracks: {
      hipsTurn: [at(0, 0, 0, 0), at(0.4, 0, 0, 3), at(1.6, 0, 0, 3), at(2.1, 0, 0, 0)],
      chest: [at(0, 0, 0, 0), at(0.4, 0, -3, 5), at(1.6, 0, -3, 5), at(2.1, 0, 0, 0)],
      head: [at(0, 0, 0, 0), at(0.4, 0, -4, -4), at(1.6, 0, -4, -4), at(2.1, 0, 0, 0)],
      gripR: [
        at(0, down.r.at),
        at(0.24, -0.4, 1.35, 0.2),
        ...waving.map((w) => at(w.t, -0.42 + w.x, 1.72, 0.16)),
        at(1.8, -0.4, 1.3, 0.18),
        at(2.1, down.r.at),
      ],
      haftR: [
        at(0, down.r.haft),
        ...waving.map((w) => at(w.t, 1, -w.tilt, 0.1)),
        at(2.1, down.r.haft),
      ],
      palmR: [
        at(0, down.r.palm),
        ...waving.map((w) => at(w.t, w.tilt, 1, 0.1)),
        at(2.1, down.r.palm),
      ],
      elbowR: [
        at(0, -0.6, -0.7, -0.4),
        at(0.4, -0.8, -0.8, 0.1),
        at(1.6, -0.8, -0.8, 0.1),
        at(2.1, -0.6, -0.7, -0.4),
      ],
      fistR: [at(0, 1), at(0.3, 0), at(1.7, 0), at(2.1, 1)],
    },
  });
  make({
    name: 'Point',
    seconds: 1.9,
    base: idle,
    easeIn: 0.25,
    easeOut: 0.3,
    tracks: {
      hipsTurn: [at(0, 0, 0, 0), at(0.4, 6, 0, 0), at(1.3, 6, 0, 0), at(1.9, 0, 0, 0)],
      chest: [at(0, 0, 0, 0), at(0.4, 16, 4, 0), at(1.3, 16, 4, 0), at(1.9, 0, 0, 0)],
      head: [at(0, 0, 0, 0), at(0.4, 0, 0, 0), at(1.9, 0, 0, 0)],
      gripR: [
        at(0, down.r.at),
        at(0.2, -0.26, 1.2, 0.25),
        at(0.42, -0.1, 1.48, 0.7),
        at(0.55, -0.1, 1.47, 0.67),
        at(1.3, -0.1, 1.47, 0.67),
        at(1.9, down.r.at),
      ],
      haftR: [
        at(0, down.r.haft),
        at(0.42, 0.75, 0.65, 0),
        at(1.3, 0.75, 0.65, 0),
        at(1.9, down.r.haft),
      ],
      palmR: [at(0, down.r.palm), at(0.42, 0, 0, 1), at(1.3, 0, 0, 1), at(1.9, down.r.palm)],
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
    base: idle,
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
        at(0, down.r.at),
        at(0.3, -0.18, 1.12, 0.26),
        at(0.75, 0.02, 1.02, 0.36),
        at(1.4, 0.02, 1.02, 0.36),
        at(2.4, down.r.at),
      ],
      haftR: [
        at(0, down.r.haft),
        at(0.75, 0, 0.9, 0.45),
        at(1.4, 0, 0.9, 0.45),
        at(2.4, down.r.haft),
      ],
      palmR: [at(0, down.r.palm), at(0.75, 1, 0, 0.1), at(1.4, 1, 0, 0.1), at(2.4, down.r.palm)],
      elbowR: [
        at(0, -0.6, -0.7, -0.4),
        at(0.75, -1, -0.3, 0),
        at(1.4, -1, -0.3, 0),
        at(2.4, -0.6, -0.7, -0.4),
      ],
      fistR: [at(0, 1), at(0.4, 0.1), at(1.9, 0.1), at(2.4, 1)],
      gripL: [
        at(0, down.l.at),
        at(0.75, 0.42, 0.98, -0.18),
        at(1.4, 0.42, 0.98, -0.18),
        at(2.4, down.l.at),
      ],
      haftL: [
        at(0, down.l.haft),
        at(0.75, -0.2, -0.3, 1),
        at(1.4, -0.2, -0.3, 1),
        at(2.4, down.l.haft),
      ],
      fistL: [at(0, 1), at(0.5, 0.2), at(1.9, 0.2), at(2.4, 1)],
    },
  });
  const cheer = (s: number): Tracks => {
    const S = s > 0 ? 'L' : 'R';
    const d = s > 0 ? down.l : down.r;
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
    base: idle,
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
  return { clips: [...made, ...steps], puppet };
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
