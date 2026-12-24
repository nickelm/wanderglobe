/**
 * The foes' own clips, made in code (P-054, WP-2.161). They lie in files of their own, so that
 * only a page with such a foe on it loads them:
 *
 * - the **frenzy**: a bärsärk crosses its two weapons over a breath, roars, and thrusts them to the
 *   sky as it takes its shape. A person's or the troll's;
 * - the **draug**: it stands, walks and turns bent over, gets up into that stoop, and carries what
 *   it holds low before it. From the library's `Zombie_*` clips.
 */
import { LOCOMOTION_TUNING } from '../../src/game/animation';
import type { ClipTable, Rig } from '../../src/game/animation';
import { DUAL } from './authoredDual';
import type { DualStance } from './authoredDual';
import { at, mix, Puppet, readHands, unit } from './authoredPose';
import type { Key, Q, Recipe, Tracks } from './authoredPose';
import { redirect, turningFeet } from './authoredGait';
import { emptyClip } from './clipsLib';
import type { DenseClip, Library } from './clipsLib';
import { add, sub } from './vec';
import type { V3 } from './vec';

const FPS = 30;

// ---- The frenzy

/**
 * The moments of `Rage_Roar` (frames): the hafts crossed and the breath drawn, held until the
 * chest is full, the roar at its fullest, its end, the knees bent for the thrust, both weapons at
 * the sky, their coming down, and the stance again. The rules tell the rage 1.6 s ahead and go into
 * the shape 0.7 s into that (`FOES.rage`). The beast is whole under the dust at 1 s, which has
 * thinned by 1.3 s (`shapeSwirl.ts`): the weapons are up from a little before that until the roar
 * is over. What is after it is the way back, which a blow or the first step of the rage breaks off.
 */
const ROAR = { draw: 8, hold: 11, full: 16, to: 22, coil: 25, up: 32, down: 48, end: 60 } as const;

/** What a body needs told to roar in its own size. */
export interface FrenzyShape {
  stance: DualStance;
  /** The breath before it, and the roar. */
  drawn: DualStance;
  roar: DualStance;
  /**
   * Bent for the thrust, the hands drawn in. The weapons go over from the person to the beast in
   * it: there the hands of both are nearest to each other, and in the dust.
   */
  coiled: DualStance;
  /** Both weapons at the sky. */
  raised: DualStance;
}

/** What a person needs. */
export const PERSON_FRENZY: FrenzyShape = {
  stance: DUAL,
  drawn: {
    hips: [0, -0.2, -0.02],
    hipsTurn: [-8, 6, 0],
    chest: [-2, 26, 0],
    head: [0, 24, 0],
    r: { grip: [-0.14, 1.0, 0.36], haft: [0.62, 0.76, 0.1], elbow: [-1, -0.5, 0] },
    l: { grip: [0.15, 1.0, 0.52], haft: [-0.62, 0.7, 0.35], elbow: [1, -0.5, 0] },
  },
  roar: {
    hips: [0, -0.08, 0.06],
    hipsTurn: [-6, -2, 0],
    chest: [4, -20, 0],
    head: [0, -30, 0],
    r: { grip: [-0.6, 1.36, 0.04], haft: [-0.62, 0.76, 0.18], elbow: [-0.7, -0.9, -0.3] },
    l: { grip: [0.6, 1.38, 0.12], haft: [0.62, 0.76, 0.18], elbow: [0.7, -0.9, -0.3] },
  },
  coiled: {
    hips: [0, -0.17, 0.05],
    hipsTurn: [-6, 2, 0],
    chest: [4, -10, 0],
    head: [0, -16, 0],
    r: { grip: [-0.54, 1.34, 0.08], haft: [-0.5, 0.85, 0.15], elbow: [-0.8, -0.9, -0.3] },
    l: { grip: [0.54, 1.36, 0.16], haft: [0.5, 0.85, 0.15], elbow: [0.8, -0.9, -0.3] },
  },
  raised: {
    hips: [0, 0.01, 0.08],
    hipsTurn: [-4, -7, 0],
    chest: [2, -18, 0],
    head: [0, -26, 0],
    r: { grip: [-0.52, 2.0, 0.02], haft: [-0.34, 0.94, 0.02], elbow: [-1, -0.2, 0] },
    l: { grip: [0.52, 2.0, 0.04], haft: [0.34, 0.94, 0.02], elbow: [1, -0.2, 0] },
  },
};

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

/** The roar: the weapons crossed over a breath drawn, everything flung wide, and thrust up. */
export function frenzyRecipes(base: DenseClip, s: FrenzyShape): Recipe[] {
  const { draw, hold, full, to, coil, up, down, end } = ROAR;
  /** Shaken from when the roar breaks out until the weapons come down, and less before the thrust. */
  const tremble = (f: number, late: number) =>
    smooth((f - hold) / 4) *
    (1 - smooth((f - down + 4) / 5)) *
    (1 - 0.8 * smooth((f - to) / 3) * (1 - smooth((f - up) / 3))) *
    Math.sin(2 * Math.PI * (f / 4 + late));
  const row = (of: (p: DualStance) => V3) =>
    [
      [0, of(s.stance)],
      [draw, of(s.drawn)],
      [hold, of(s.drawn)],
      [full, of(s.roar)],
      [to, of(s.roar)],
      [coil, of(s.coiled)],
      [up, of(s.raised)],
      [down, of(s.raised)],
      [end, of(s.stance)],
    ] as const;
  const keyed = (
    of: (p: DualStance) => V3,
    { way = false, shake = () => [0, 0, 0] }: { way?: boolean; shake?: (f: number) => V3 } = {},
  ): Key[] =>
    Array.from({ length: end + 1 }, (_, f) => at(f / FPS, add(through(row(of), f, way), shake(f))));
  const arm = (side: 'r' | 'l', S: 'R' | 'L'): Tracks => ({
    [`grip${S}`]: keyed((p) => p[side].grip, {
      shake: (f) => [0, 0.006 * tremble(f, side === 'r' ? 0.2 : 0.45), 0],
    }),
    [`haft${S}`]: keyed((p) => p[side].haft, { way: true }),
    [`elbow${S}`]: keyed((p) => p[side].elbow, { way: true }),
    [`fist${S}`]: [at(0, 1)],
  });
  return [
    {
      name: 'Rage_Roar',
      seconds: end / FPS,
      base,
      impact: full / FPS,
      release: coil / FPS,
      tracks: {
        hips: keyed((p) => p.hips),
        hipsTurn: keyed((p) => p.hipsTurn),
        chest: keyed((p) => p.chest, { shake: (f) => [1.6 * tremble(f, 0), 0, 0] }),
        head: keyed((p) => p.head, {
          shake: (f) => [3 * tremble(f, 0.1), 0, 2 * tremble(f, 0.3)],
        }),
        ...arm('r', 'R'),
        ...arm('l', 'L'),
      },
    },
  ];
}

/** Its role, for a table; `of` goes before the clip's name. */
export const frenzyTable = (of = ''): ClipTable => ({ 'frenzy.roar': `${of}Rage_Roar` });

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
