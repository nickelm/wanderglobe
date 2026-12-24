/**
 * The foes' own clips, made in code (P-054, WP-2.161). They lie in files of their own, so that
 * only a page with such a foe on it loads them:
 *
 * - the **frenzy**: a bärsärk bites the rim of its shield and shakes it, and roars. Made for a body
 *   by its measures, a person's or the troll's;
 * - the **draug**: it stands, walks and turns bent over, gets up into that stoop, and carries what
 *   it holds low before it. From the library's `Zombie_*` clips.
 */
import { LOCOMOTION_TUNING } from '../../src/game/animation';
import type { ClipTable, Rig } from '../../src/game/animation';
import { FACE_LANDMARKS } from '../../src/game/character/face';
import type { HeadMarks } from '../../src/game/character/face';
import type { BodyFrame } from '../../src/game/character/peoples';
import { about, inv, mix, mul, Puppet, readHands, turn, unit } from './authoredPose';
import type { Key, Q, Recipe, Tracks } from './authoredPose';
import { redirect, turningFeet } from './authoredGait';
import { Body, emptyClip } from './clipsLib';
import type { BodyShape, DenseClip, Library } from './clipsLib';
import { add, cross, sub } from './vec';
import type { V3 } from './vec';

const DEG = Math.PI / 180;
const FPS = 30;

// ---- The frenzy

/**
 * The point of a shield's rim that is bitten, in the shield's own axes (`specs/README.md`): so far
 * from the handle, and this way round it, counted from the bearer's left upward. There the round
 * shield, the heater and the kite reach equally far, to 2 cm; the buckler is 0.11 m too small.
 */
export const BITTEN = { reach: 0.3, angle: 145 } as const;
/** How far a shield is turned about its handle against the fist (`SHIELD_TURN`, sockets.ts). */
const SHIELD_TURN = 20 * DEG;

/** The moments of `Shield_Bite` (frames): teeth on the rim, the part that goes round, the end. */
const BITE = { on: 9, from: 12, to: 44, end: 56, shake: 8 } as const;
/** The moments of `Rage_Roar` (frames): the breath drawn, the roar at its fullest, its end. */
const ROAR = { draw: 5, full: 10, to: 29, end: 42 } as const;

/** Where an arm holds something: the grip, the way of the haft, the hand's way, the elbow's. */
interface Hold {
  at: V3;
  haft: V3;
  palm?: V3;
  elbow: V3;
}

/** What a body needs told to bite and to roar in its own size (m). */
export interface FrenzyShape {
  /** The mouth, from the head's joint in the bind pose. */
  mouth: V3;
  /** A shield's size against a person's (`People.held`). */
  size: number;
  /** How the stance has sword and shield. */
  sword: Hold;
  shield: Hold;
  /** Both in the bite: the hips, the chest and the head (degrees), and the sword drawn back. */
  bite: { hips: V3; hipsTurn: V3; chest: V3; head: V3; sword: Hold; elbow: V3 };
  /** The breath before the roar, and the roar. */
  drawn: { hips: V3; chest: V3; head: V3; sword: Hold; shield: Hold };
  roar: { hips: V3; chest: V3; head: V3; sword: Hold; shield: Hold };
}

/** A mouth from its head's joint, as the bind pose of a rig has them (m). */
export function mouthOf(rig: Rig, marks: BodyFrame | HeadMarks): V3 {
  const head = Array.from(
    rig.restModelT.subarray(rig.role.head * 3, rig.role.head * 3 + 3),
  ) as unknown as V3;
  return sub(FACE_LANDMARKS[marks].mouth as V3, head);
}

/** What a person needs. */
export const personFrenzy = (mouth: V3, sword: Hold, shield: Hold): FrenzyShape => ({
  mouth,
  size: 1,
  sword,
  shield,
  bite: {
    hips: [0, -0.04, 0.02],
    hipsTurn: [-6, 2, 0],
    chest: [0, 6, 0],
    head: [0, 12, 0],
    sword: {
      at: [-0.5, 0.98, 0.02],
      haft: [-0.35, 0.15, 0.9],
      elbow: [-1, -0.4, -0.6],
    },
    elbow: [1, -0.5, 0],
  },
  drawn: {
    hips: [0, -0.12, 0],
    chest: [0, 20, 0],
    head: [0, 16, 0],
    sword: { at: [-0.3, 1.08, 0.36], haft: [-0.2, 0.7, 0.68], elbow: [-1, -0.4, -0.3] },
    shield: { ...shield, at: [0.2, 1.16, 0.38] },
  },
  roar: {
    hips: [0, -0.05, 0.05],
    chest: [0, -18, 0],
    head: [0, -30, 0],
    sword: { at: [-0.52, 1.42, 0.16], haft: [-0.45, 0.88, -0.1], elbow: [-0.7, -0.8, -0.2] },
    shield: {
      at: [0.52, 1.5, 0.14],
      haft: [0.75, -0.35, -0.55],
      palm: [0.4, 0.9, 0.15],
      elbow: [0.7, -0.8, -0.2],
    },
  },
});

const smooth = (u: number): number => {
  const c = Math.min(1, Math.max(0, u));
  return c * c * (3 - 2 * c);
};
const lerp = (a: V3, b: V3, u: number): V3 => add(a, sub(b, a), u);
const steady = (a: V3, b: V3, u: number): V3 => unit(lerp(unit(a), unit(b), u));

/** A row of poses by frame, one at each, for a channel: eased from one to the next. */
function through(poses: readonly (readonly [number, V3])[], f: number, way = false): V3 {
  let i = 0;
  while (i < poses.length - 2 && poses[i + 1][0] <= f) i++;
  const [[a, from], [b, to]] = [poses[i], poses[i + 1]];
  return (way ? steady : lerp)(from, to, smooth((f - a) / (b - a)));
}

/** A key for each frame up to `end`. */
const everyFrame = (end: number, of: (f: number) => V3): Key[] =>
  Array.from({ length: end + 1 }, (_, f) => [f / FPS, ...of(f)] as unknown as Key);

/**
 * The bite and the roar. The teeth hold the rim: first the body and the head are posed, and where
 * the mouth has come to is where the shield is held, frame by frame.
 */
export function frenzyRecipes(
  puppet: Puppet,
  rig: Rig,
  base: DenseClip,
  s: FrenzyShape,
  shape?: BodyShape,
): Recipe[] {
  const fists: Tracks = { fistR: [[0, 1]], fistL: [[0, 1]] };
  const rest = { hips: [0, 0, 0], hipsTurn: [0, 0, 0], chest: [-10, 0, 0], head: [0, 3, 0] } as {
    [k in 'hips' | 'hipsTurn' | 'chest' | 'head']: V3;
  };

  // --- The bite: up to the mouth, shaken there as long as it goes on, and torn away.
  const { on, from, to, end } = BITE;
  // How hard it shakes, and where in a shake it is: the same at both ends of the part that repeats.
  const force = (f: number) => smooth((f - on + 2) / 4) * (1 - smooth((f - to) / 4));
  const wave = (f: number, times = 1, late = 0) =>
    force(f) * Math.sin(2 * Math.PI * (((f - from) / BITE.shake) * times + late));
  const { bite } = s;
  const body = (
    c: 'hips' | 'hipsTurn' | 'chest' | 'head',
    back: V3,
    away: V3,
    shake: (f: number) => V3,
  ) =>
    everyFrame(end, (f) =>
      add(
        through(
          [
            [0, rest[c]],
            [4, back],
            [on, bite[c]],
            [to, bite[c]],
            [to + 5, away],
            [end, rest[c]],
          ],
          f,
        ),
        shake(f),
      ),
    );
  const k = s.size;
  const torso: Tracks = {
    hips: body('hips', [0, -0.03 * k, -0.02 * k], lerp(bite.hips, rest.hips, 0.4), (f) => [
      0.008 * k * wave(f),
      0.006 * k * wave(f, 2),
      0,
    ]),
    hipsTurn: body('hipsTurn', [-4, 0, 0], lerp(bite.hipsTurn, rest.hipsTurn, 0.4), () => [
      0, 0, 0,
    ]),
    chest: body('chest', [-6, -4, 0], [-4, -4, 0], (f) => [-4 * wave(f, 1, 0.05), wave(f, 2), 0]),
    head: body('head', [0, -14, 0], [0, -16, 0], (f) => [
      11 * wave(f),
      3 * wave(f, 2),
      -7 * wave(f, 1, 0.12),
    ]),
  };
  const posed = puppet.make({ name: 'bite', seconds: end / FPS, base, tracks: torso });
  const looks = new Body(rig, shape);
  const upright = Array.from(
    rig.restModelR.subarray(rig.role.head * 4, rig.role.head * 4 + 4),
  ) as unknown as Q;
  const straight = about([1, 0, 0], bite.head[1] * DEG);
  const size = shape ? s.size : 1;
  /** The shield with its rim between the teeth. */
  const bitten = (f: number): Hold => {
    looks.load(posed, f);
    const turned = mul(looks.quat('Head'), inv(upright));
    const mouth = add(looks.at('Head'), turn(turned, s.mouth));
    // The shield goes along with the head, but less: the arm holds against it.
    const along = mix([0, 0, 0, 1], mul(turned, inv(straight)), 0.6);
    const lay = (v: V3): V3 => turn(along, unit(v));
    // From the handle up to the mouth, aslant from the left, and the way the shield faces.
    const up = lay([-0.32, 0.92, -0.24]);
    const face = lay(cross([0.94, 0.33, 0], [-0.32, 0.92, -0.24]));
    const side = cross(face, up);
    const [c, sn] = [Math.cos(BITTEN.angle * DEG), Math.sin(BITTEN.angle * DEG)];
    const x = add(add([0, 0, 0], up, c), side, -sn);
    const haft = add(add([0, 0, 0], up, sn), side, c);
    const palm = add(add([0, 0, 0], face, Math.sin(SHIELD_TURN)), x, -Math.cos(SHIELD_TURN));
    return { at: add(mouth, up, -(BITTEN.reach - 0.012) * size), haft, palm, elbow: bite.elbow };
  };
  const hold = (
    side: 'R' | 'L',
    last: number,
    of: (f: number) => readonly (readonly [number, Hold])[],
  ): Tracks => {
    const channel = (c: 'at' | 'haft' | 'palm' | 'elbow') =>
      everyFrame(last, (f) =>
        through(
          of(f).map(([t, h]) => [t, h[c]!] as const),
          f,
          c !== 'at',
        ),
      );
    return {
      [`grip${side}`]: channel('at'),
      [`haft${side}`]: channel('haft'),
      [`elbow${side}`]: channel('elbow'),
      ...(side === 'L' ? { palmL: channel('palm') } : {}),
    };
  };
  const drawnBack = { ...s.shield, at: add(s.shield.at, [0.03 * k, -0.04 * k, 0.04 * k]) };
  const recipes: Recipe[] = [
    {
      name: 'Shield_Bite',
      seconds: end / FPS,
      base,
      impact: on / FPS,
      mouth: true,
      tracks: {
        ...torso,
        ...fists,
        ...hold('R', end, () => [
          [0, s.sword],
          [on + 2, bite.sword],
          [to, bite.sword],
          [end, s.sword],
        ]),
        ...hold('L', end, (f) => {
          const b = bitten(f);
          return [
            [0, s.shield],
            [4, drawnBack],
            [on, b],
            [to + 1, b],
            [end, s.shield],
          ];
        }),
      },
    },
  ];

  // --- The roar: a breath drawn, and everything flung wide.
  const { draw, full, to: over, end: last } = ROAR;
  const tremble = (f: number, late: number) =>
    smooth((f - draw) / 4) *
    (1 - smooth((f - over + 4) / 5)) *
    Math.sin(2 * Math.PI * (f / 4 + late));
  const roars = (c: 'hips' | 'chest' | 'head', shake: (f: number) => V3) =>
    everyFrame(last, (f) =>
      add(
        through(
          [
            [0, rest[c]],
            [draw, s.drawn[c]],
            [full, s.roar[c]],
            [over, s.roar[c]],
            [last, rest[c]],
          ],
          f,
        ),
        shake(f),
      ),
    );
  const arms = (side: 'R' | 'L', of: 'sword' | 'shield') =>
    hold(side, last, () => [
      [0, s[of]],
      [draw, s.drawn[of]],
      [full + 1, s.roar[of]],
      [over, s.roar[of]],
      [last, s[of]],
    ]);
  recipes.push({
    name: 'Rage_Roar',
    seconds: last / FPS,
    base,
    impact: full / FPS,
    tracks: {
      hips: roars('hips', () => [0, 0, 0]),
      hipsTurn: [[0, 0, 0, 0]],
      chest: roars('chest', (f) => [1.6 * tremble(f, 0), 0, 0]),
      head: roars('head', (f) => [3 * tremble(f, 0.1), 0, 2 * tremble(f, 0.3)]),
      ...fists,
      ...arms('R', 'sword'),
      ...arms('L', 'shield'),
    },
  });
  return recipes;
}

/** The roles of the two, for a table; `of` goes before the clips' names. */
export const frenzyTable = (of = ''): ClipTable => ({
  'frenzy.bite': { clip: `${of}Shield_Bite`, hold: [BITE.from / FPS, BITE.to / FPS] },
  'frenzy.roar': `${of}Rage_Roar`,
});

// ---- The draug

/** How it rises (frames): the library's getting up, until it would straighten its back. */
const RISE = { bends: 26, end: 45 } as const;

/** The rising, that ends in how the draug stands. */
function into(rig: Rig, rising: DenseClip, still: DenseClip): DenseClip {
  const out = emptyClip(rig, 'Draug_Rise', RISE.end + 1, false, rising.source);
  const n = rig.count * 4;
  const quat = (a: Float64Array, o: number): Q => [a[o], a[o + 1], a[o + 2], a[o + 3]];
  for (let f = 0; f <= RISE.end; f++) {
    const w = smooth((f - RISE.bends) / (RISE.end - RISE.bends));
    for (let i = 0; i < n; i += 4)
      out.r.set(mix(quat(rising.r, f * n + i), quat(still.r, i), w), f * n + i);
    for (const k of ['root', 'pelvis'] as const)
      for (let c = 0; c < 3; c++)
        out[k][f * 3 + c] = rising[k][f * 3 + c] * (1 - w) + still[k][c] * w;
  }
  return out;
}

/**
 * The draug's clips on the library's rig, and the roles they take in the place of everyone's. It
 * is never upright but when it strikes. The library's `Zombie_*` clips stand and walk; the rest
 * is made from them.
 */
export function draugClips(
  lib: Library,
  made: readonly DenseClip[],
): { rig: Rig; clips: DenseClip[]; table: ClipTable } {
  const { rig } = lib;
  const get = (name: string, as: string): DenseClip => {
    const c = lib.clips.get(name);
    if (!c) throw new Error(`No clip "${name}" in the libraries`);
    return { ...c, name: as };
  };
  const still = get('Zombie_Idle_Loop', 'Draug_Idle');
  const walk = get('Zombie_Walk_Fwd_Loop', 'Draug_Walk');
  const sword = get('Sword_Idle', 'fist');
  const puppet = new Puppet(rig, readHands(rig, sword, get('Idle_Talking_Loop', 'open'), 0));
  // After a player: the same walk with a long, quick stride. It does not run.
  const stride = redirect(rig, walk, still, {
    name: 'Draug_Stride',
    angle: 0,
    hips: 0,
    stride: 1.4,
    time: 0.62,
    pitch: 4,
  });
  // Its feet stand far apart: a mirrored turn would have to change them about first.
  const turning = (name: string, way: 1 | -1) =>
    puppet.make({
      name,
      seconds: 1.2,
      loop: true,
      base: still,
      tracks: turningFeet(rig, still, 1.2, way / LOCOMOTION_TUNING.turnStrides),
    });
  // What it holds in both hands hangs low before it, the head of it nearly dragged along.
  const ready = puppet.make({
    name: 'Draug_Ready',
    seconds: (still.frames - 1) / FPS,
    loop: true,
    base: still,
    plays: true,
    tracks: {
      gripR: [[0, -0.2, 0.78, 0.3]],
      haftR: [[0, -0.72, 0.05, 0.6]],
      elbowR: [[0, -0.9, -0.3, -0.5]],
      elbowL: [[0, 0.8, -0.5, -0.1]],
      offhand: [[0, -0.2, 1]],
      fistR: [[0, 1]],
      fistL: [[0, 1]],
    },
  });
  // Off its back and into the stoop: it never straightens.
  const rising = made.find((c) => c.name === 'LayToIdle')!;
  const rise = into(rig, rising, still);
  // Until then it lies there without a breath.
  const lies = puppet.make({
    name: 'Draug_Lying',
    seconds: 1,
    loop: true,
    base: rising,
    tracks: { hips: [[0, 0, 0.04, 0]] },
  });
  const turns = [turning('Draug_TurnLeft', 1), turning('Draug_TurnRight', -1)];
  const clips = [still, walk, stride, ...turns, ready, rise, lies];
  const table: ClipTable = {
    'locomotion.idle': 'Draug_Idle',
    'locomotion.idleShift': 'Draug_Idle',
    'locomotion.alert': 'Draug_Idle',
    'locomotion.walk.forward': 'Draug_Walk',
    'locomotion.brisk.forward': 'Draug_Stride',
    'locomotion.turnLeft': 'Draug_TurnLeft',
    'locomotion.turnRight': 'Draug_TurnRight',
    'ready.twoHanded': 'Draug_Ready',
    'lying.down': { clip: 'Draug_Rise', reverse: true },
    'lying.loop': 'Draug_Lying',
    'lying.up': 'Draug_Rise',
  };
  return { rig, clips, table };
}
