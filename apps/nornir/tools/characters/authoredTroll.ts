/**
 * The troll's own clips (P-051): what it does with a weapon in both hands, and the two of one
 * hand's that would pass through its head and its belly. A person's keys do not fit it: its trunk
 * is twice as thick, its head hangs before its chest and its arms reach a meter and a quarter. So
 * these are posed on its body, with its stoop, in its own meters, and no other people loads them.
 *
 * It is huge and slow. The rules give a blow a third of a second before it lands, so the weight
 * is in how far back the weapon goes and how long it takes to come back up: the clips go on for
 * a second and a half after the blow, and the next one is due only then.
 */
import { buildClip, createModelTurns, createPose, sampleClip } from '../../src/game/animation';
import type { ClipTable, KeyTrack, Rig } from '../../src/game/animation';
import { measureBody } from '../../src/app/character/plan';
import { bodyFor } from '../../src/app/character/carriage';
import { layPosture } from '../../src/game/character/posture';
import { peopleById } from '../../src/game/character/peoples';
import { swing } from './authored';
import { frenzyRecipes, frenzyTable } from './authoredFoes';
import { TROLL_DUAL, trollDualRecipes } from './authoredTrollDual';
import type { Moment, Stance } from './authored';
import { at, closeHands, gripFrame, Puppet, readHands } from './authoredPose';
import type { MadeClip, Recipe, Tracks } from './authoredPose';
import { closeLoop } from './clips';
import { Body, emptyClip } from './clipsLib';
import type { DenseClip, Library } from './clipsLib';
import { readOne, rebindBody } from './skinParts';
import { bodyFile } from './skinBuild';
import type { V3 } from './vec';

const SOURCE = { pack: 'nornir', file: 'apps/nornir/tools/characters/authoredTroll.ts' };

/** The left hand on the haft, from the right one along it (m). */
const OFFHAND = { twoHanded: -0.3, staff: -0.6 } as const;

/** The blade out to the right before the belly: up beside the head there is no room for it. */
const TWO: Stance = {
  hips: [0, -0.06, 0],
  hipsTurn: [-12, 3, 0],
  chest: [-6, 5, 0],
  head: [0, 2, 0],
  grip: [-0.42, 1.28, 0.74],
  haft: [-0.6, 0.72, 0.2],
  elbowR: [-1, -0.5, -0.5],
  elbowL: [0.9, -0.7, 0],
};

const STAFF: Stance = {
  hips: [0, -0.05, 0],
  hipsTurn: [-12, 2, 0],
  chest: [-6, 4, 0],
  head: [0, 2, 0],
  grip: [-0.42, 1.42, 0.78],
  haft: [-0.62, 0.76, -0.03],
  elbowR: [-1, -0.5, -0.4],
  elbowL: [0.9, -0.7, -0.1],
};

/** A library clip laid on the rig, as the page would. */
function laidOn(rig: Rig, from: Rig, clip: DenseClip): DenseClip {
  const times = Float32Array.from({ length: clip.frames }, (_, f) => f / 30);
  const { root, pelvis } = from.role;
  const n = from.count;
  const tracks: KeyTrack[] = from.names.map((bone, i) => ({
    bone,
    path: 'rotation',
    times,
    values: Float32Array.from({ length: clip.frames * 4 }, (_, k) => {
      return clip.r[(Math.floor(k / 4) * n + i) * 4 + (k % 4)];
    }),
  }));
  tracks.push(
    { bone: from.names[root], path: 'translation', times, values: clip.root },
    { bone: from.names[pelvis], path: 'translation', times, values: clip.pelvis },
  );
  const built = buildClip(rig, { name: clip.name, loop: clip.loop, tracks }, { from });
  const out = emptyClip(rig, clip.name, clip.frames, clip.loop, clip.source);
  const pose = createPose(rig);
  for (let f = 0; f < clip.frames; f++) {
    sampleClip(built, rig, Math.min(f / built.fps, built.duration * (1 - 1e-7)), pose);
    out.r.set(pose.r, f * n * 4);
    for (let k = 0; k < 3; k++) {
      out.root[f * 3 + k] = pose.t[root * 3 + k];
      out.pelvis[f * 3 + k] = pose.t[pelvis * 3 + k];
    }
  }
  return out;
}

export interface PeopleClips {
  rig: Rig;
  clips: MadeClip[];
  table: ClipTable;
}

/** The troll's clips on the masculine rig, and the roles they take. */
export async function trollClips(
  lib: Library,
  made: readonly DenseClip[],
  rig: Rig,
  packs: string,
): Promise<PeopleClips> {
  const people = peopleById('troll')!;
  const bare = rebindBody(await readOne(bodyFile(packs, 'masculine'), 'super'), rig);
  let crown = 0;
  for (let i = 1; i < bare.position.length; i += 3) crown = Math.max(crown, bare.position[i]);
  const body = bodyFor(rig, people, measureBody(rig, Math.round(crown * 1e6) / 1e6));
  const turns = createModelTurns(rig);
  // The arms' share of the posture is laid on a body that holds nothing in both hands.
  const { upperArm: _, ...trunk } = people.posture;
  const layer = layPosture(rig, trunk);
  for (const b of layer.bones) turns.on[b] = 1;
  turns.q.set(layer.turns);
  const shape = { body, turns };

  const get = (name: string) => laidOn(rig, lib.rig, lib.clips.get(name)!);
  const idle = get('Idle_Loop');
  const sword = get('Sword_Idle');
  const hands = readHands(rig, sword, get('Idle_Talking_Loop'), 0);
  // Where its things sit in its hands: `People.held`.
  const plain = new Body(rig).load(sword, 0);
  closeHands(plain, hands);
  for (const s of ['l', 'r'] as const) {
    const g = gripFrame(plain, s);
    hands.grip[s] = {
      ...g,
      position: g.position.map((v) => v * people.held.hand) as unknown as V3,
    };
  }
  const puppet = new Puppet(rig, hands, shape, SOURCE);
  const clips: MadeClip[] = [];
  const make = (r: Recipe) => {
    const c = puppet.make({ ...r, name: `Troll_${r.name}` });
    if (c.loop) {
      closeLoop(rig, c);
      c.speed ??= { x: 0, z: 0 };
    }
    clips.push(c);
  };
  const breath = (idle.frames - 1) / 30;
  const ready = (name: string, tracks: Tracks) =>
    make({ name, seconds: breath, loop: true, base: idle, plays: true, tracks });
  const home = (t: number): Moment => ({ t });
  // The left foot steps into every blow, a third of a meter and more. It is lifted a hand and a
  // half on its way (`footL`, the second number): under half of that the solver still holds it
  // to the ground (`IK_TUNING.liftOff` for a body of this size) and it is dragged, not set.

  // --- Two-handed ---------------------------------------------------------------------------
  ready('TwoHanded_Ready', swing(TWO, OFFHAND.twoHanded, [home(0)]));
  // The blows are the same in one hand, the left arm before the body with what it bears.
  const shield = puppet.gripOf(get('Idle_Shield_Loop'), 0, 'l');
  const borne = {
    gripL: [0.42, 1.3, 0.95],
    haftL: shield.haft,
    palmL: shield.palm,
    elbowL: [1, -0.4, 0.2],
    fistL: [1],
  };
  const left: Tracks = Object.fromEntries(
    Object.entries(borne).map(([channel, v]) => [channel, [at(0, ...v)]]),
  );
  const swordHome = puppet.gripOf(sword, 0, 'r');
  const aside = { grip: [-0.92, 1.25, 0.45], haft: [-0.7, 0.65, 0.3] } as const;
  const ONE: Stance = { ...TWO, grip: swordHome.at, haft: swordHome.haft };
  const blow = (name: string, seconds: number, impact: number, moments: readonly Moment[]) => {
    const what = { seconds, impact };
    const both = swing(TWO, OFFHAND.twoHanded, moments);
    make({ ...what, name: `TwoHanded_${name}`, base: idle, tracks: both });
    // One hand's stance is out behind the right side: round the body from there and back.
    const { offhand: _, ...one } = swing(ONE, 0, [
      moments[0],
      { t: 0.1, ...aside },
      ...moments.slice(1, -1),
      { t: seconds - 0.18, ...aside },
      { t: seconds },
    ]);
    make({ ...what, name: `Sword_${name}`, base: idle, tracks: { ...one, ...left } });
  };
  // Heaved over the right shoulder and let fall across to the left foot, where it stays a while.
  blow('Cut', 2.3, 0.8, [
    home(0),
    {
      t: 0.36,
      hips: [-0.06, 0.02, -0.12],
      hipsTurn: [-26, -2, 0],
      chest: [-34, -10, -6],
      grip: [-0.8, 2.15, 0.3],
      haft: [-0.5, 0.5, -0.7],
      elbowR: [-1, -0.1, -0.2],
      elbowL: [0.4, -0.7, 0.8],
    },
    {
      t: 0.58,
      hips: [-0.07, 0.03, -0.16],
      hipsTurn: [-29, -3, 0],
      chest: [-40, -13, -7],
      grip: [-0.84, 2.24, 0.16],
      haft: [-0.45, 0.4, -0.8],
      elbowR: [-1, 0, -0.2],
      elbowL: [0.4, -0.6, 0.8],
      footL: [0, 0.14, 0.08],
    },
    {
      t: 0.72,
      hips: [0, -0.08, 0.08],
      hipsTurn: [-8, 6, 0],
      chest: [-6, 10, 0],
      grip: [-0.5, 2, 0.95],
      haft: [-0.2, 0.9, 0.4],
      elbowR: [-1, -0.3, 0],
      elbowL: [0.7, -0.6, 0.4],
      footL: [0.03, 0.18, 0.26],
    },
    {
      t: 0.8,
      hips: [0.04, -0.2, 0.2],
      hipsTurn: [8, 9, 0],
      chest: [16, 22, 2],
      grip: [-0.15, 1.28, 1.2],
      haft: [0.28, 0.35, 0.9],
      elbowR: [-0.9, -0.6, 0],
      elbowL: [0.9, -0.5, 0.1],
      footL: [0.03, 0, 0.36],
    },
    {
      t: 0.92,
      hips: [0.06, -0.27, 0.2],
      hipsTurn: [18, 11, 0],
      chest: [34, 28, 4],
      grip: [0.32, 0.98, 1.28],
      haft: [0.66, -0.12, 0.74],
      elbowR: [-0.6, -0.8, 0.3],
      elbowL: [1, -0.4, -0.4],
      footL: [0.03, 0, 0.36],
    },
    {
      t: 1.08,
      hips: [0.07, -0.29, 0.19],
      hipsTurn: [22, 11, 0],
      chest: [42, 30, 5],
      grip: [0.6, 0.9, 1.2],
      haft: [0.76, -0.2, 0.62],
      elbowR: [-0.5, -0.8, 0.4],
      elbowL: [1, -0.4, -0.5],
      footL: [0.03, 0, 0.36],
    },
    {
      t: 1.5,
      hips: [0.06, -0.26, 0.18],
      hipsTurn: [20, 10, 0],
      chest: [38, 26, 4],
      grip: [0.57, 0.94, 1.22],
      haft: [0.75, -0.18, 0.64],
      elbowR: [-0.5, -0.8, 0.4],
      elbowL: [1, -0.4, -0.5],
      footL: [0.03, 0, 0.36],
    },
    {
      t: 1.95,
      hips: [0.02, -0.14, 0.08],
      hipsTurn: [0, 6, 0],
      chest: [6, 14, 0],
      grip: [-0.1, 1.1, 0.95],
      haft: [0, 0.6, 0.8],
      footL: [0.01, 0.14, 0.16],
    },
    home(2.3),
  ]);
  // From behind its left hip level round to the far right, and the weapon's weight goes on.
  blow('Sweep', 2.3, 0.8, [
    home(0),
    {
      t: 0.2,
      hips: [0.03, -0.08, 0],
      hipsTurn: [-10, 9, 0],
      chest: [-14, 16, 0],
      grip: [-0.42, 1.28, 1.12],
      haft: [0.5, 0.15, 0.85],
      elbowR: [-0.8, -0.6, 0.2],
      elbowL: [1, -0.5, -0.1],
    },
    {
      t: 0.42,
      hips: [0.07, -0.1, -0.05],
      hipsTurn: [20, 4, 0],
      chest: [42, 5, 5],
      grip: [0.52, 1.28, 0.78],
      haft: [0.85, 0.4, 0.05],
      elbowR: [-0.3, -0.7, 0.7],
      elbowL: [1, -0.4, -0.4],
    },
    {
      t: 0.6,
      hips: [0.08, -0.12, -0.08],
      hipsTurn: [25, 4, 0],
      chest: [50, 5, 6],
      grip: [0.6, 1.26, 0.68],
      haft: [0.85, 0.38, -0.3],
      elbowR: [-0.3, -0.7, 0.8],
      elbowL: [1, -0.4, -0.5],
    },
    {
      t: 0.74,
      hips: [0.03, -0.16, 0.06],
      hipsTurn: [4, 7, 0],
      chest: [14, 10, 0],
      grip: [0.05, 1.25, 1.15],
      haft: [0.9, 0.2, 0.3],
      elbowR: [-0.8, -0.6, 0.2],
      elbowL: [1, -0.4, 0],
      footL: [0, 0.14, 0.1],
    },
    {
      t: 0.8,
      hips: [-0.01, -0.18, 0.1],
      hipsTurn: [-10, 7, 0],
      chest: [-10, 11, 0],
      grip: [-0.15, 1.24, 1.3],
      haft: [0.25, 0.3, 0.92],
      elbowR: [-0.9, -0.6, 0],
      elbowL: [0.9, -0.6, 0.2],
      footL: [0, 0, 0.16],
    },
    {
      t: 0.92,
      hips: [-0.06, -0.18, 0.08],
      hipsTurn: [-26, 6, 0],
      chest: [-36, 10, -4],
      grip: [-0.78, 1.34, 0.98],
      haft: [-0.55, 0.6, 0.57],
      elbowR: [-0.9, -0.7, -0.5],
      elbowL: [0.4, -0.8, 0.6],
      footL: [0, 0, 0.16],
    },
    {
      t: 1.1,
      hips: [-0.08, -0.17, 0.05],
      hipsTurn: [-32, 5, 0],
      chest: [-46, 8, -5],
      grip: [-0.86, 1.36, 0.88],
      haft: [-0.9, 0.42, 0.06],
      elbowR: [-0.8, -0.7, -0.7],
      elbowL: [0.3, -0.8, 0.7],
      footL: [0, 0, 0.16],
    },
    {
      t: 1.5,
      hips: [-0.06, -0.15, 0.04],
      hipsTurn: [-29, 5, 0],
      chest: [-40, 8, -4],
      grip: [-0.82, 1.3, 0.9],
      haft: [-0.9, 0.38, 0.1],
      elbowR: [-0.8, -0.7, -0.7],
      elbowL: [0.3, -0.8, 0.7],
      footL: [0, 0, 0.16],
    },
    { t: 2, footL: [0, 0.12, 0.06] },
    home(2.3),
  ]);
  // Straight down from over the head into the ground before it.
  blow('Chop', 2.4, 0.85, [
    home(0),
    { t: 0.16, grip: [-0.46, 1.7, 0.92], haft: [-0.62, 0.75, 0.02] },
    {
      t: 0.38,
      hips: [-0.01, 0.03, -0.1],
      hipsTurn: [-12, -6, 0],
      chest: [-6, -20, 0],
      head: [0, -4, 0],
      grip: [-0.3, 2.72, 0.62],
      haft: [0.36, 0.28, 0.9],
      elbowR: [-0.9, 0, 0.5],
      elbowL: [0.9, 0, 0.6],
    },
    {
      t: 0.6,
      hips: [0, 0.04, -0.14],
      hipsTurn: [-12, -8, 0],
      chest: [-5, -26, 0],
      head: [0, -6, 0],
      grip: [-0.16, 2.88, 0.42],
      haft: [-0.12, 0.3, -0.94],
      elbowR: [-0.9, 0, 0.5],
      elbowL: [0.9, 0, 0.6],
      footL: [0, 0.14, 0.08],
    },
    {
      t: 0.76,
      hips: [0, -0.08, 0.1],
      hipsTurn: [-4, 6, 0],
      chest: [0, 8, 0],
      grip: [-0.5, 2.35, 1.05],
      haft: [0.05, 0.92, 0.4],
      elbowR: [-0.9, -0.3, 0.3],
      elbowL: [0.9, -0.3, 0.3],
      footL: [0.03, 0.18, 0.3],
    },
    {
      t: 0.85,
      hips: [0.01, -0.24, 0.22],
      hipsTurn: [0, 13, 0],
      chest: [4, 28, 0],
      head: [0, 8, 0],
      grip: [-0.3, 1.24, 1.32],
      haft: [0.28, 0.28, 0.92],
      elbowR: [-1, -0.5, 0],
      elbowL: [1, -0.5, 0],
      footL: [0.03, 0, 0.4],
    },
    {
      t: 0.93,
      hips: [0.01, -0.32, 0.22],
      hipsTurn: [2, 17, 0],
      chest: [4, 38, 0],
      head: [0, 12, 0],
      grip: [-0.36, 0.98, 1.22],
      haft: [0.5, -0.28, 0.84],
      elbowR: [-1, -0.4, -0.2],
      elbowL: [1, -0.4, -0.2],
      footL: [0.03, 0, 0.4],
    },
    {
      t: 1.05,
      hips: [0.01, -0.29, 0.21],
      hipsTurn: [2, 15, 0],
      chest: [4, 34, 0],
      head: [0, 10, 0],
      grip: [-0.36, 0.98, 1.22],
      haft: [0.5, -0.2, 0.85],
      elbowR: [-1, -0.4, -0.2],
      elbowL: [1, -0.4, -0.2],
      footL: [0.03, 0, 0.4],
    },
    {
      t: 1.6,
      hips: [0.01, -0.28, 0.2],
      hipsTurn: [2, 15, 0],
      chest: [3, 33, 0],
      head: [0, 8, 0],
      grip: [-0.36, 0.98, 1.22],
      haft: [0.5, -0.2, 0.85],
      elbowR: [-1, -0.4, -0.2],
      elbowL: [1, -0.4, -0.2],
      footL: [0.03, 0, 0.4],
    },
    // A moment without the foot has it at home: it stays out here until the body comes up.
    {
      t: 1.82,
      grip: [-0.42, 1.08, 1.2],
      haft: [0.4, 0.35, 0.86],
      elbowR: [-1, -0.4, -0.2],
      footL: [0.03, 0, 0.4],
    },
    {
      t: 2.05,
      hips: [0.01, -0.16, 0.1],
      hipsTurn: [-4, 9, 0],
      chest: [-2, 18, 0],
      head: [0, 4, 0],
      grip: [-0.34, 1.25, 1.12],
      haft: [-0.1, 0.78, 0.6],
      elbowR: [-1, -0.5, -0.2],
      elbowL: [0.9, -0.6, -0.1],
      footL: [0.02, 0.14, 0.18],
    },
    home(2.4),
  ]);
  // The blade upright before it, wide as a door.
  ready(
    'TwoHanded_Block',
    swing(
      { ...TWO, chest: [-8, 6, 0], hips: [0, -0.14, -0.04], head: [0, 6, 0] },
      OFFHAND.twoHanded,
      [
        {
          t: 0,
          grip: [-0.06, 1.4, 1.06],
          haft: [-0.3, 0.9, 0.3],
          elbowR: [-1, -0.5, 0],
          elbowL: [1, -0.5, 0],
        },
      ],
    ),
  );

  // --- Staff --------------------------------------------------------------------------------
  ready('Staff_Ready', swing(STAFF, OFFHAND.staff, [home(0)]));
  make({
    name: 'Staff_Swing',
    seconds: 2.2,
    base: idle,
    impact: 0.78,
    tracks: swing(STAFF, OFFHAND.staff, [
      home(0),
      {
        t: 0.36,
        hips: [-0.05, 0, -0.1],
        hipsTurn: [-24, -1, 0],
        chest: [-26, -7, -5],
        grip: [-0.88, 1.92, 0.62],
        haft: [-0.6, 0.65, -0.46],
        elbowR: [-1, -0.2, -0.2],
        elbowL: [0.5, -0.8, 0.6],
      },
      {
        t: 0.56,
        hips: [-0.06, 0.01, -0.13],
        hipsTurn: [-27, -2, 0],
        chest: [-31, -9, -6],
        grip: [-0.92, 1.98, 0.54],
        haft: [-0.58, 0.6, -0.55],
        elbowR: [-1, -0.1, -0.2],
        elbowL: [0.5, -0.8, 0.6],
        footL: [0, 0.14, 0.06],
      },
      {
        t: 0.7,
        hips: [0, -0.08, 0.06],
        hipsTurn: [-8, 5, 0],
        chest: [-4, 8, 0],
        grip: [-0.42, 1.75, 1.12],
        haft: [-0.6, 0.7, 0.4],
        elbowR: [-1, -0.4, 0],
        elbowL: [0.7, -0.7, 0.3],
        footL: [0, 0.16, 0.18],
      },
      {
        t: 0.78,
        hips: [0.03, -0.17, 0.15],
        hipsTurn: [8, 7, 0],
        chest: [16, 16, 2],
        grip: [0.08, 1.32, 1.22],
        haft: [-0.5, 0.36, 0.79],
        elbowR: [-1, -0.5, 0],
        elbowL: [0.9, -0.5, -0.2],
        footL: [0, 0, 0.26],
      },
      {
        t: 0.92,
        hips: [0.05, -0.2, 0.15],
        hipsTurn: [17, 8, 0],
        chest: [30, 20, 3],
        grip: [0.34, 1.14, 1.12],
        haft: [-0.46, 0.1, 0.88],
        elbowR: [-0.8, -0.7, 0.2],
        elbowL: [1, -0.3, -0.6],
        footL: [0, 0, 0.26],
      },
      {
        t: 1.35,
        hips: [0.05, -0.18, 0.14],
        hipsTurn: [15, 8, 0],
        chest: [27, 18, 3],
        grip: [0.32, 1.16, 1.1],
        haft: [-0.48, 0.12, 0.87],
        elbowR: [-0.8, -0.7, 0.2],
        elbowL: [1, -0.3, -0.6],
        footL: [0, 0, 0.26],
      },
      {
        t: 1.85,
        hips: [0.01, -0.09, 0.05],
        chest: [2, 9, 0],
        grip: [-0.2, 1.36, 0.98],
        haft: [-0.62, 0.62, 0.35],
        footL: [0, 0.14, 0.1],
      },
      home(2.2),
    ]),
  });
  // The staff drawn back across the belly and its upper end driven out.
  make({
    name: 'Staff_Shove',
    seconds: 2.1,
    base: idle,
    impact: 0.74,
    tracks: swing(STAFF, OFFHAND.staff, [
      home(0),
      {
        t: 0.38,
        hips: [-0.03, -0.1, -0.13],
        hipsTurn: [-18, 2, 0],
        chest: [-18, 4, 0],
        grip: [-0.55, 1.36, 0.84],
        haft: [-0.92, 0.24, 0.28],
        elbowR: [-1, -0.5, -0.5],
        elbowL: [0.9, -0.4, -0.4],
      },
      {
        t: 0.58,
        hips: [-0.04, -0.12, -0.16],
        hipsTurn: [-21, 2, 0],
        chest: [-22, 4, 0],
        grip: [-0.6, 1.36, 0.8],
        haft: [-0.93, 0.22, 0.26],
        elbowR: [-1, -0.5, -0.6],
        elbowL: [0.9, -0.4, -0.4],
        footL: [0, 0.14, 0.05],
      },
      {
        t: 0.74,
        hips: [0.02, -0.2, 0.19],
        hipsTurn: [6, 8, 0],
        chest: [22, 14, 0],
        grip: [0.12, 1.38, 1.34],
        haft: [-0.46, 0.28, 0.84],
        elbowR: [-1, -0.6, 0],
        elbowL: [1, -0.4, -0.3],
        footL: [0, 0, 0.32],
      },
      {
        t: 0.86,
        hips: [0.02, -0.21, 0.2],
        hipsTurn: [7, 9, 0],
        chest: [25, 15, 0],
        grip: [0.14, 1.36, 1.36],
        haft: [-0.45, 0.24, 0.86],
        elbowR: [-1, -0.6, 0],
        elbowL: [1, -0.4, -0.3],
        footL: [0, 0, 0.32],
      },
      {
        t: 1.25,
        hips: [0.02, -0.19, 0.17],
        hipsTurn: [5, 8, 0],
        chest: [20, 13, 0],
        grip: [0.1, 1.34, 1.3],
        haft: [-0.48, 0.26, 0.84],
        elbowR: [-1, -0.6, 0],
        elbowL: [1, -0.4, -0.3],
        footL: [0, 0, 0.32],
      },
      {
        t: 1.7,
        hips: [0, -0.11, 0.05],
        chest: [2, 8, 0],
        grip: [-0.25, 1.4, 1.02],
        haft: [-0.68, 0.6, 0.35],
        footL: [0, 0.14, 0.12],
      },
      home(2.1),
    ]),
  });
  // Both arms up and the whole length of it down.
  make({
    name: 'Staff_Fell',
    seconds: 2.3,
    base: idle,
    impact: 0.84,
    tracks: swing(STAFF, OFFHAND.staff, [
      home(0),
      {
        t: 0.38,
        hips: [-0.01, 0.03, -0.1],
        hipsTurn: [2, 9, 0],
        chest: [6, 12, 0],
        head: [0, 0, 0],
        grip: [0.02, 1.35, 1.36],
        haft: [-0.5, 0.45, -0.72],
        elbowR: [-0.9, 0, 0.5],
        elbowL: [0.9, 0, 0.6],
      },
      {
        t: 0.6,
        hips: [0, 0.04, -0.14],
        hipsTurn: [-10, -7, 0],
        chest: [-5, -24, 0],
        head: [0, -6, 0],
        grip: [-0.3, 2.92, 0.4],
        haft: [-0.34, 0.2, -0.92],
        elbowR: [-0.9, 0, 0.5],
        elbowL: [0.9, 0, 0.6],
        footL: [0, 0.14, 0.08],
      },
      {
        t: 0.75,
        hips: [0, -0.07, 0.09],
        hipsTurn: [-4, 5, 0],
        chest: [0, 2, 0],
        grip: [-0.38, 1.95, 1.36],
        haft: [-0.8, 0.6, 0.12],
        elbowR: [-0.9, -0.3, 0.3],
        elbowL: [0.9, -0.3, 0.3],
        footL: [0.02, 0.18, 0.26],
      },
      {
        t: 0.84,
        hips: [0.01, -0.22, 0.2],
        hipsTurn: [2, 12, 0],
        chest: [6, 25, 0],
        head: [0, 8, 0],
        grip: [0.06, 1.3, 1.3],
        haft: [-0.46, 0.26, 0.85],
        elbowR: [-1, -0.5, 0],
        elbowL: [1, -0.5, 0],
        footL: [0.02, 0, 0.36],
      },
      {
        t: 0.93,
        hips: [0.01, -0.29, 0.2],
        hipsTurn: [4, 15, 0],
        chest: [8, 33, 0],
        head: [0, 12, 0],
        grip: [0.1, 1.04, 1.28],
        haft: [-0.46, -0.05, 0.88],
        elbowR: [-1, -0.4, -0.2],
        elbowL: [1, -0.4, -0.2],
        footL: [0.02, 0, 0.36],
      },
      {
        t: 1.06,
        hips: [0.01, -0.26, 0.19],
        hipsTurn: [4, 14, 0],
        chest: [7, 30, 0],
        head: [0, 10, 0],
        grip: [0.1, 1.09, 1.27],
        haft: [-0.46, 0, 0.88],
        elbowR: [-1, -0.4, -0.2],
        elbowL: [1, -0.4, -0.2],
        footL: [0.02, 0, 0.36],
      },
      {
        t: 1.5,
        hips: [0.01, -0.25, 0.18],
        hipsTurn: [3, 13, 0],
        chest: [6, 29, 0],
        head: [0, 8, 0],
        grip: [0.1, 1.1, 1.26],
        haft: [-0.46, 0.01, 0.88],
        elbowR: [-1, -0.4, -0.2],
        elbowL: [1, -0.4, -0.2],
        footL: [0.02, 0, 0.36],
      },
      {
        t: 1.95,
        hips: [0.01, -0.13, 0.08],
        hipsTurn: [-5, 7, 0],
        chest: [0, 15, 0],
        head: [0, 4, 0],
        grip: [-0.18, 1.32, 1.06],
        haft: [-0.6, 0.55, 0.5],
        footL: [0.01, 0.14, 0.16],
      },
      home(2.3),
    ]),
  });
  ready(
    'Staff_Block',
    swing({ ...STAFF, chest: [2, 4, 0], hips: [0, -0.13, -0.04], hipsTurn: [-6, 0, 0] }, -0.95, [
      {
        t: 0,
        grip: [-0.52, 1.48, 1.12],
        haft: [-0.97, 0.16, 0],
        elbowR: [-0.8, -0.8, 0],
        elbowL: [0.8, -0.8, 0],
      },
    ]),
  );

  // --- Spells -------------------------------------------------------------------------------
  type Limb = 'hips' | 'hipsTurn' | 'chest' | 'head' | 'gripR' | 'haftR' | 'elbowR';
  type More = 'gripL' | 'haftL' | 'palmL' | 'elbowL' | 'fistL';
  type Pose = Record<Limb | More, readonly number[]> &
    Partial<Record<'palmR' | 'fistR', readonly number[]>>;
  const keyed = (moments: readonly (readonly [number, Pose])[]): Tracks => {
    const out: Tracks = {};
    for (const c of ['fistR', ...Object.keys(moments[0][1])] as (keyof Pose)[])
      out[c] = moments.map(([t, p]) => at(t, ...(p[c] ?? [1])));
    return out;
  };
  const from = (s: Stance, offhand: number): Pose => {
    const l = Math.hypot(...s.haft);
    return {
      hips: s.hips,
      hipsTurn: s.hipsTurn,
      chest: s.chest,
      head: s.head,
      gripR: s.grip,
      haftR: s.haft,
      elbowR: s.elbowR,
      gripL: s.grip.map((v, k) => v + (s.haft[k] / l) * offhand),
      haftL: s.haft,
      palmL: [-0.3, 0.3, 1],
      elbowL: s.elbowL,
      fistL: [1],
    };
  };
  const round = (p: Pose, a: number): Pose => ({
    ...p,
    chest: [p.chest[0] + 2 * Math.cos(a), p.chest[1] + 2 * Math.sin(a), p.chest[2]],
    gripR: [p.gripR[0], p.gripR[1] + 0.035 * Math.sin(a), p.gripR[2]],
    gripL: [
      p.gripL[0] + 0.05 * Math.cos(a),
      p.gripL[1] + 0.05 * Math.sin(a),
      p.gripL[2] + 0.02 * Math.cos(a),
    ],
  });
  const step = (t: number, ...v: V3) => at(t, v, 0, v[1] * 120);
  const spell = (name: string, rest: Pose, held: Pose, thrown: Pose, over: Pose[] = []) => {
    make({
      name: `${name}_Enter`,
      seconds: 0.6,
      base: idle,
      tracks: keyed([
        [0, rest],
        [0.6, held],
      ]),
    });
    make({
      name: `${name}_Loop`,
      seconds: 2.6,
      loop: true,
      base: idle,
      tracks: keyed(
        Array.from({ length: 9 }, (_, i) => [(i / 8) * 2.6, round(held, (i / 8) * 2 * Math.PI)]),
      ),
    });
    make({
      name: `${name}_Release`,
      seconds: 1.5,
      base: idle,
      release: 0.2,
      tracks: {
        ...keyed([
          [0, held],
          [0.2, thrown],
          [0.3, thrown],
          [0.75, thrown],
          ...over.map((p): [number, Pose] => [1.15, p]),
          [1.5, rest],
        ]),
        footL: [
          step(0, 0, 0, 0),
          step(0.1, 0, 0.06, 0.12),
          step(0.2, 0, 0, 0.24),
          step(0.85, 0, 0, 0.24),
          step(1.15, 0, 0.06, 0.1),
          step(1.5, 0, 0, 0),
        ],
        footR: [step(0, 0, 0, 0)],
      },
    });
  };
  // The staff planted upright beside it, the left hand spread before its chest.
  spell(
    'Staff_Cast',
    from(STAFF, OFFHAND.staff),
    {
      hips: [0, -0.06, 0],
      hipsTurn: [-10, 0, 0],
      chest: [-4, 0, 0],
      head: [0, 0, 0],
      gripR: [-0.95, 1.68, 0.62],
      haftR: [-0.06, 1, 0.06],
      elbowR: [-1, -0.7, -0.2],
      gripL: [0.45, 1.5, 1.08],
      haftL: [0.75, 0.5, 0.1],
      palmL: [-0.1, 0.6, 0.8],
      elbowL: [0.9, -0.7, 0],
      fistL: [0],
    },
    {
      hips: [0.01, -0.18, 0.16],
      hipsTurn: [6, 6, 0],
      chest: [12, 14, 0],
      head: [0, 4, 0],
      gripR: [-0.62, 1.5, 1.1],
      haftR: [0.24, 0.5, 0.83],
      elbowR: [-1, -0.5, 0],
      gripL: [0.8, 1.25, 0.5],
      haftL: [-0.1, 0.95, 0.2],
      palmL: [0.8, 0.1, 0.5],
      elbowL: [0.9, -0.3, -0.6],
      fistL: [0.1],
    },
  );
  // With a blade, and whatever the left arm bears before the body.
  spell(
    'Sword_Cast',
    { ...from(TWO, OFFHAND.twoHanded), ...borne },
    {
      ...borne,
      hips: [0, -0.05, -0.03],
      hipsTurn: [-12, 0, 0],
      chest: [-12, -4, -2],
      head: [0, 0, 0],
      gripR: [-1, 1.62, 0.6],
      haftR: [-0.26, 0.96, 0.08],
      elbowR: [-1, -0.7, -0.2],
    },
    {
      ...borne,
      hips: [0.01, -0.17, 0.16],
      hipsTurn: [8, 6, 0],
      chest: [16, 13, 0],
      head: [0, 4, 0],
      gripR: [-0.5, 1.4, 1.12],
      haftR: [0.06, 0.36, 0.93],
      elbowR: [-1, -0.5, 0],
    },
  );

  // From the open right hand, the bow upright beside the leg and clear of it.
  const bow = made.find((c) => c.name === 'Bow_Ready')!;
  const drawn = { r: puppet.gripOf(bow, 0, 'r'), l: puppet.gripOf(bow, 0, 'l') };
  const low = {
    gripL: [0.8, 1.42, 0.85],
    haftL: [-0.1, 0.98, 0.12],
    palmL: [0.3, 0, 0.95],
    elbowL: [0.9, -0.5, -0.4],
    fistL: [1],
    palmR: [0.1, 0.6, 0.8],
  };
  const calling: Pose = {
    ...low,
    hips: [0, -0.06, 0],
    hipsTurn: [0, 0, 0],
    chest: [10, 0, 0],
    head: [0, 0, 0],
    gripR: [-0.5, 1.62, 1],
    haftR: [-0.75, 0.5, 0.1],
    elbowR: [-0.9, -0.7, 0],
    fistR: [0],
  };
  spell(
    'Bow_Cast',
    {
      ...from(STAFF, 0),
      gripR: drawn.r.at,
      haftR: drawn.r.haft,
      palmR: drawn.r.palm,
      gripL: drawn.l.at,
      haftL: drawn.l.haft,
      palmL: drawn.l.palm,
    },
    calling,
    {
      ...low,
      hips: [0.01, -0.16, 0.16],
      hipsTurn: [6, 6, 0],
      chest: [26, 12, 0],
      head: [0, 4, 0],
      gripR: [-0.2, 1.6, 1.36],
      haftR: [-0.75, 0.5, 0.1],
      elbowR: [-0.9, -0.6, 0],
      fistR: [0],
    },
    // The bow comes down once the foot is back from under it.
    [calling],
  );

  // --- Drawing ------------------------------------------------------------------------------
  const down = { r: puppet.gripOf(idle, 0, 'r'), l: puppet.gripOf(idle, 0, 'l') };
  const still: Moment = {
    t: 0,
    hips: [0, 0, 0],
    hipsTurn: [0, 0, 0],
    chest: [0, 0, 0],
    head: [0, 0, 0],
  };
  // Off its back over the right shoulder. A blade hangs hilt up, and its long end swings round
  // outside the arm; a staff hangs as it is held, and only its foot has to come round.
  type Way = readonly (readonly [number, V3])[];
  const over = (
    stance: Stance,
    offhand: number,
    name: string,
    grip: Way,
    haft: Way,
    round?: number,
  ) => {
    const end = 1.7;
    make({
      name,
      seconds: end,
      base: idle,
      release: 0.55,
      round,
      easeIn: 0.25,
      tracks: {
        ...swing(stance, offhand, [
          still,
          { ...still, t: 0.45, chest: [-12, -8, -6], hips: [0, -0.04, -0.03], head: [-8, 2, 0] },
          { ...still, t: 0.8, chest: [-20, -6, -6], hips: [-0.03, -0.02, -0.04] },
          { t: end },
        ]),
        gripR: [
          at(0, down.r.at),
          at(0.25, -0.95, 1.9, 0.35),
          ...grip.map(([t, v]) => at(t, v)),
          at(1.35, -0.75, 1.55, 0.85),
          at(end, stance.grip),
        ],
        haftR: [at(0, down.r.haft), ...haft.map(([t, v]) => at(t, v)), at(end, stance.haft)],
        elbowR: [
          at(0, -0.5, -0.6, -0.6),
          // Out to the side, not up: past straight up the upper arm turns over in one frame.
          at(0.46, -1, 0.1, 0.5),
          at(0.8, -1, 0.1, 0.2),
          at(end, stance.elbowR),
        ],
        fistR: [at(0, 1), at(0.15, 0.2), at(0.4, 0.4), at(0.53, 1)],
        gripL: [at(0, down.l.at), at(0.6, 0.62, 1.2, 0.6), at(1.1, 0.4, 1.2, 0.85)],
        haftL: [at(0, down.l.haft), at(0.6, 0.1, 0.7, 0.7), at(1.1, -0.2, 0.9, 0.4)],
        fistL: [at(0, 1), at(0.6, 0.3), at(1.2, 0.3), at(1.42, 1)],
        offhand: [at(0, offhand, 0), at(1.05, offhand, 0), at(1.45, offhand, 1)],
      },
    });
  };
  over(
    TWO,
    OFFHAND.twoHanded,
    'Draw_Back',
    [
      [0.46, [-0.56, 2.55, -0.5]],
      [0.55, [-0.56, 2.55, -0.5]],
      [0.78, [-0.9, 2.9, -0.05]],
      [1.05, [-1.1, 2.1, 0.55]],
    ],
    [
      [0.46, [0.4, -0.88, -0.2]],
      [0.62, [0.3, -0.88, -0.38]],
      [0.8, [-0.35, -0.55, -0.75]],
      [1, [-0.85, 0.05, -0.5]],
      [1.25, [-0.75, 0.62, 0]],
    ],
  );
  over(
    STAFF,
    OFFHAND.staff,
    'Draw_Staff',
    [
      [0.46, [-0.5, 2.4, -0.55]],
      [0.55, [-0.5, 2.4, -0.55]],
      [0.8, [-0.95, 2.6, -0.1]],
      [1.05, [-1, 2.2, 0.6]],
    ],
    // It is tipped nearly level over the arm, its foot behind; only so does the foot come round
    // outside the elbow, and not through the arm.
    [
      [0.46, [-0.28, 0.95, 0.12]],
      [0.67, [0.05, 0.6, 0.8]],
      [0.8, [0.6, 0.35, 0.7]],
      [0.93, [0.75, 0.6, 0.1]],
      [1.08, [0.2, 0.85, -0.5]],
      [1.32, [-0.4, 0.88, -0.25]],
    ],
    -45,
  );

  // Across to the left hip, drawn out forward past the belly and round before it.
  make({
    name: 'Draw_Hip',
    seconds: 1.5,
    base: idle,
    release: 0.45,
    easeIn: 0.25,
    tracks: {
      hips: [at(0, 0, 0, 0), at(0.42, 0.02, -0.05, 0), at(1.5, 0, -0.06, 0)],
      hipsTurn: [at(0, 0, 0, 0), at(0.42, 10, 3, 0), at(0.9, 0, 2, 0), at(1.5, -4, 2, 0)],
      chest: [at(0, 0, 0, 0), at(0.42, 34, 10, 4), at(0.8, 24, 6, 0), at(1.5, -8, 4, 0)],
      head: [at(0, 0, 0, 0), at(0.42, 14, 10, 0), at(0.8, 4, 2, 0)],
      gripR: [
        at(0, down.r.at),
        at(0.2, -0.45, 1.35, 0.8),
        at(0.4, 0.42, 1.48, 0.5),
        at(0.45, 0.42, 1.48, 0.5),
        at(0.72, 0.5, 1.75, 0.95),
        at(0.95, 0.1, 1.5, 1.2),
        at(1.2, -0.65, 1.4, 0.95),
        at(1.5, swordHome.at),
      ],
      haftR: [
        at(0, down.r.haft),
        at(0.4, 0.35, -0.8, -0.48),
        at(0.6, 0.45, -0.8, -0.4),
        at(0.78, 0.9, -0.3, 0.1),
        at(0.95, 0.75, 0.3, 0.6),
        at(1.2, -0.2, 0.75, 0.6),
        at(1.5, swordHome.haft),
      ],
      elbowR: [
        at(0, -0.5, -0.6, -0.6),
        at(0.42, -0.8, -0.4, 0.6),
        at(0.95, -1, -0.4, 0.1),
        at(1.5, -0.6, -0.4, -0.6),
      ],
      fistR: [at(0, 1), at(0.18, 0.3), at(0.42, 1)],
    },
  });

  // --- A weapon in each hand, and the roar over both ---------------------------------------
  trollDualRecipes(idle, down).forEach(make);
  frenzyRecipes(idle, {
    stance: TROLL_DUAL,
    drawn: {
      hips: [0, -0.2, 0],
      hipsTurn: [-8, 4, 0],
      chest: [-2, 20, 0],
      head: [0, 14, 0],
      r: { grip: [-0.48, 1.04, 0.98], haft: [0.78, 0.36, 0.5], elbow: [-1, -0.6, 0] },
      l: { grip: [0.4, 1.08, 1.36], haft: [-0.72, 0.36, 0.62], elbow: [1, -0.6, 0] },
    },
    roar: {
      hips: [0, 0, 0.04],
      hipsTurn: [-8, 0, 0],
      chest: [0, -14, 0],
      head: [0, -22, 0],
      r: { grip: [-1.15, 1.85, 0.5], haft: [-0.55, 0.82, 0.1], elbow: [-0.8, -0.7, -0.2] },
      l: { grip: [1.15, 1.85, 0.55], haft: [0.55, 0.82, 0.1], elbow: [0.8, -0.7, -0.2] },
    },
    coiled: {
      hips: [0, -0.12, 0.04],
      hipsTurn: [-8, 2, 0],
      chest: [0, -8, 0],
      head: [0, -14, 0],
      r: { grip: [-0.92, 2.1, 0.55], haft: [-0.5, 0.85, 0.1], elbow: [-0.9, -0.7, -0.1] },
      l: { grip: [0.92, 2.1, 0.6], haft: [0.5, 0.85, 0.1], elbow: [0.9, -0.7, -0.1] },
    },
    raised: {
      hips: [0, 0.02, 0.04],
      hipsTurn: [-6, -4, 0],
      chest: [0, -16, 0],
      head: [0, -20, 0],
      r: { grip: [-1.0, 2.72, 0.42], haft: [-0.28, 0.95, 0.05], elbow: [-1, -0.2, 0.1] },
      l: { grip: [1.0, 2.72, 0.46], haft: [0.28, 0.95, 0.05], elbow: [1, -0.2, 0.1] },
    },
  }).forEach(make);

  const table: ClipTable = {
    ...frenzyTable('Troll_'),
    'attack.oneHanded.1': 'Troll_Sword_Cut',
    'attack.oneHanded.2': 'Troll_Sword_Sweep',
    'attack.oneHanded.3': 'Troll_Sword_Chop',
    'draw.oneHanded': 'Troll_Draw_Hip',
    'sheathe.oneHanded': { clip: 'Troll_Draw_Hip', reverse: true },
    'ready.dual': 'Troll_Dual_Ready',
    'attack.dual.1': 'Troll_Dual_CutRight',
    'attack.dual.2': 'Troll_Dual_CutLeft',
    'attack.dual.3': 'Troll_Dual_CutBoth',
    'block.dual': 'Troll_Dual_Block',
    'draw.dual': 'Troll_Dual_Draw',
    'sheathe.dual': { clip: 'Troll_Dual_Draw', reverse: true },
    'cast.dual.start': 'Troll_Dual_Cast_Enter',
    'cast.dual.loop': 'Troll_Dual_Cast_Loop',
    'cast.dual.release': 'Troll_Dual_Cast_Release',
    'cast.bow.start': 'Troll_Bow_Cast_Enter',
    'cast.bow.loop': 'Troll_Bow_Cast_Loop',
    'cast.bow.release': 'Troll_Bow_Cast_Release',
    'ready.twoHanded': 'Troll_TwoHanded_Ready',
    'attack.twoHanded.1': 'Troll_TwoHanded_Cut',
    'attack.twoHanded.2': 'Troll_TwoHanded_Sweep',
    'attack.twoHanded.3': 'Troll_TwoHanded_Chop',
    'block.twoHanded': 'Troll_TwoHanded_Block',
    'draw.twoHanded': 'Troll_Draw_Back',
    'sheathe.twoHanded': { clip: 'Troll_Draw_Back', reverse: true },
    'ready.staff': 'Troll_Staff_Ready',
    'attack.staff.1': 'Troll_Staff_Swing',
    'attack.staff.2': 'Troll_Staff_Shove',
    'attack.staff.3': 'Troll_Staff_Fell',
    'block.staff': 'Troll_Staff_Block',
    'draw.staff': 'Troll_Draw_Staff',
    'sheathe.staff': { clip: 'Troll_Draw_Staff', reverse: true },
    'cast.staff.start': 'Troll_Staff_Cast_Enter',
    'cast.staff.loop': 'Troll_Staff_Cast_Loop',
    'cast.staff.release': 'Troll_Staff_Cast_Release',
    'cast.blade.start': 'Troll_Sword_Cast_Enter',
    'cast.blade.loop': 'Troll_Sword_Cast_Loop',
    'cast.blade.release': 'Troll_Sword_Cast_Release',
  };
  return { rig, clips, table };
}
