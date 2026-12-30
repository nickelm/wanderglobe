/**
 * Fighting with a one-handed weapon in each hand, made in code (WP-2.164, D-1028): the stance, the
 * right hand's cut, the left hand's, both together, the crossed guard, and both drawn at once from
 * the hips, each hand from the other side's. The left hand's cut is the right hand's seen in a
 * mirror; the feet are not: the left one leads in every blow, as in the other sets.
 *
 * What makes it one fighter and not two arms: the trunk turns for the hand that strikes, and that
 * same turn carries the other weapon back over its own shoulder, from where the next blow comes.
 */
import { at } from './authoredPose';
import type { Recipe, Tracks } from './authoredPose';
import type { Striking } from '../../src/game/animation';
import type { DenseClip } from './clipsLib';
import type { V3 } from './vec';

/** An arm with a weapon in its hand: the grip (m), the way of the haft, the elbow's. */
export interface Arm {
  grip: V3;
  haft: V3;
  elbow: V3;
}

/** The trunk under both arms. */
interface Trunk {
  hips: V3;
  hipsTurn: V3;
  chest: V3;
  head: V3;
}

/** A pose with a weapon in each hand. */
export interface DualStance extends Trunk {
  r: Arm;
  l: Arm;
}

/** A moment of a blow: what differs from the stance, and where the left foot is on its step. */
export interface DualMoment extends Partial<Trunk> {
  t: number;
  r?: Partial<Arm>;
  l?: Partial<Arm>;
  step?: V3;
  /** The right heel's turn out and its lift, as the hips come round (degrees). */
  heel?: readonly [turn: number, lift: number];
}

/** Keys for the trunk, both arms and the feet through a row of moments. */
export function dualTracks(stance: DualStance, moments: readonly DualMoment[]): Tracks {
  const trunk = (c: keyof Trunk) => moments.map((m) => at(m.t, m[c] ?? stance[c]));
  const arm = (s: 'r' | 'l', c: keyof Arm) =>
    moments.map((m) => at(m.t, m[s]?.[c] ?? stance[s][c]));
  return {
    hips: trunk('hips'),
    hipsTurn: trunk('hipsTurn'),
    chest: trunk('chest'),
    head: trunk('head'),
    gripR: arm('r', 'grip'),
    haftR: arm('r', 'haft'),
    elbowR: arm('r', 'elbow'),
    gripL: arm('l', 'grip'),
    haftL: arm('l', 'haft'),
    elbowL: arm('l', 'elbow'),
    fistR: [at(0, 1)],
    fistL: [at(0, 1)],
    footL: moments.map((m) => at(m.t, m.step ?? [0, 0, 0], 0, (m.step?.[1] ?? 0) * 120)),
    footR: moments.map((m) => at(m.t, 0, 0, 0, m.heel?.[0] ?? 0, m.heel?.[1] ?? 0)),
  };
}

/** A person's: the left weapon leads, the right one waits beside the shoulder. */
export const DUAL: DualStance = {
  hips: [0, -0.1, 0.01],
  hipsTurn: [-8, 4, 0],
  chest: [-4, 9, 0],
  head: [0, 4, 0],
  r: { grip: [-0.46, 1.07, 0.17], haft: [-0.42, 0.76, 0.5], elbow: [-0.9, -0.9, -0.4] },
  l: { grip: [0.24, 1.04, 0.46], haft: [0.05, 0.6, 0.8], elbow: [0.4, -1, -0.2] },
};

/** From over the right shoulder down across to the left; the left weapon goes up behind it. */
const RIGHT: readonly DualMoment[] = [
  { t: 0 },
  {
    t: 0.12,
    hips: [-0.01, -0.09, -0.02],
    hipsTurn: [-14, 2, 0],
    chest: [-14, 5, -2],
    r: { grip: [-0.46, 1.34, 0.12], haft: [-0.3, 0.93, -0.15], elbow: [-0.9, -0.6, -0.2] },
    l: { grip: [0.2, 1.14, 0.48], haft: [-0.1, 0.78, 0.6] },
  },
  {
    t: 0.26,
    hips: [-0.03, -0.06, -0.06],
    hipsTurn: [-26, 0, 0],
    chest: [-30, -2, -5],
    r: { grip: [-0.4, 1.56, -0.04], haft: [0.02, 0.5, -0.86], elbow: [-1, -0.2, 0] },
    l: { grip: [0.14, 1.18, 0.52], haft: [-0.25, 0.82, 0.5] },
    step: [0, 0.03, 0.03],
  },
  {
    t: 0.37,
    hips: [-0.01, -0.11, 0.04],
    hipsTurn: [-10, 5, 0],
    chest: [2, 11, 0],
    r: { grip: [-0.32, 1.48, 0.38], haft: [-0.24, 0.93, 0.2], elbow: [-1, -0.5, 0] },
    l: { grip: [0.28, 1.14, 0.4], haft: [0.12, 0.86, 0.45], elbow: [0.9, -0.7, -0.2] },
    step: [0.01, 0.05, 0.12],
  },
  {
    t: 0.43,
    hips: [0.01, -0.15, 0.09],
    hipsTurn: [4, 7, 0],
    chest: [20, 16, 1],
    r: { grip: [-0.13, 1.2, 0.6], haft: [0.12, 0.52, 0.84], elbow: [-0.9, -0.6, 0] },
    l: { grip: [0.38, 1.14, 0.27], haft: [0.3, 0.92, 0.2], elbow: [0.9, -0.6, -0.4] },
    step: [0.01, 0, 0.16],
    heel: [-6, 6],
  },
  {
    t: 0.52,
    hips: [0.03, -0.17, 0.1],
    hipsTurn: [14, 8, 0],
    chest: [36, 19, 4],
    r: { grip: [0.1, 0.96, 0.52], haft: [0.4, 0, 0.92], elbow: [-1, -0.2, 0.2] },
    l: { grip: [0.47, 1.14, 0.2], haft: [0.38, 0.9, -0.15], elbow: [0.9, -0.6, -0.4] },
    step: [0.01, 0, 0.16],
    heel: [-14, 12],
  },
  {
    t: 0.62,
    hips: [0.03, -0.17, 0.1],
    hipsTurn: [15, 8, 0],
    chest: [38, 18, 4],
    r: { grip: [0.15, 0.92, 0.46], haft: [0.6, -0.18, 0.78], elbow: [-1, -0.1, 0.2] },
    l: { grip: [0.5, 1.17, 0.16], haft: [0.34, 0.9, -0.28], elbow: [0.9, -0.6, -0.3] },
    step: [0.01, 0, 0.16],
    heel: [-14, 12],
  },
  {
    t: 0.76,
    hips: [0.03, -0.16, 0.08],
    hipsTurn: [12, 7, 0],
    chest: [32, 16, 3],
    r: { grip: [0.1, 0.94, 0.48], haft: [0.5, 0.05, 0.86], elbow: [-1, -0.2, 0.2] },
    l: { grip: [0.49, 1.17, 0.19], haft: [0.3, 0.93, -0.2], elbow: [0.9, -0.6, -0.3] },
    step: [0.01, 0, 0.16],
    heel: [-10, 8],
  },
  {
    t: 0.95,
    hips: [0.01, -0.12, 0.04],
    hipsTurn: [0, 5, 0],
    chest: [8, 11, 0],
    r: { grip: [-0.24, 1.04, 0.42], haft: [-0.12, 0.7, 0.7], elbow: [-0.9, -0.6, -0.1] },
    l: { grip: [0.38, 1.16, 0.28], haft: [0.18, 0.92, 0.3], elbow: [0.9, -0.7, -0.2] },
    step: [0, 0.04, 0.07],
  },
  { t: 1.15 },
];

/**
 * The same from over the left shoulder, the arms changed about. It begins where the right hand's
 * ends: that weapon is up there already.
 */
const LEFT: readonly DualMoment[] = [
  { t: 0 },
  {
    t: 0.12,
    hips: [0.01, -0.09, -0.01],
    hipsTurn: [0, 2, 0],
    chest: [12, 4, 2],
    l: { grip: [0.42, 1.34, 0.22], haft: [0.28, 0.94, -0.1], elbow: [0.9, -0.6, -0.2] },
    r: { grip: [-0.3, 1.12, 0.34], haft: [0.02, 0.8, 0.58], elbow: [-0.9, -0.7, -0.3] },
  },
  {
    t: 0.26,
    hips: [0.03, -0.07, -0.04],
    hipsTurn: [10, 0, 0],
    chest: [34, -2, 5],
    l: { grip: [0.42, 1.56, 0.0], haft: [-0.02, 0.5, -0.86], elbow: [1, -0.2, 0] },
    r: { grip: [-0.14, 1.14, 0.48], haft: [0.25, 0.82, 0.5], elbow: [-0.9, -0.7, -0.1] },
    step: [0, 0.03, 0.03],
    heel: [-10, 8],
  },
  {
    t: 0.37,
    hips: [0.02, -0.11, 0.05],
    hipsTurn: [-4, 5, 0],
    chest: [6, 11, 0],
    l: { grip: [0.32, 1.48, 0.4], haft: [0.24, 0.93, 0.2], elbow: [1, -0.5, 0] },
    r: { grip: [-0.28, 1.12, 0.34], haft: [-0.12, 0.86, 0.45], elbow: [-0.9, -0.7, -0.2] },
    step: [0.01, 0.05, 0.12],
    heel: [-4, 4],
  },
  {
    t: 0.43,
    hips: [0, -0.15, 0.1],
    hipsTurn: [-16, 7, 0],
    chest: [-12, 16, -1],
    l: { grip: [0.1, 1.2, 0.62], haft: [-0.2, 0.52, 0.83], elbow: [0.9, -0.6, 0] },
    r: { grip: [-0.4, 1.14, 0.16], haft: [-0.3, 0.92, 0.15], elbow: [-0.9, -0.6, -0.4] },
    step: [0.01, 0, 0.16],
  },
  {
    t: 0.52,
    hips: [-0.02, -0.17, 0.1],
    hipsTurn: [-26, 8, 0],
    chest: [-30, 19, -4],
    l: { grip: [-0.16, 0.98, 0.52], haft: [-0.62, 0.02, 0.78], elbow: [1, -0.2, 0.2] },
    r: { grip: [-0.47, 1.2, -0.02], haft: [-0.38, 0.9, -0.15], elbow: [-0.9, -0.6, -0.4] },
    step: [0.01, 0, 0.16],
  },
  {
    t: 0.62,
    hips: [-0.02, -0.17, 0.1],
    hipsTurn: [-27, 8, 0],
    chest: [-32, 18, -4],
    l: { grip: [-0.22, 0.94, 0.45], haft: [-0.8, -0.14, 0.58], elbow: [1, -0.1, 0.2] },
    r: { grip: [-0.48, 1.26, -0.08], haft: [-0.34, 0.9, -0.28], elbow: [-0.9, -0.6, -0.3] },
    step: [0.01, 0, 0.16],
  },
  {
    t: 0.76,
    hips: [-0.02, -0.16, 0.08],
    hipsTurn: [-25, 7, 0],
    chest: [-28, 16, -3],
    l: { grip: [-0.16, 0.96, 0.48], haft: [-0.7, 0.06, 0.7], elbow: [1, -0.2, 0.2] },
    r: { grip: [-0.47, 1.25, -0.04], haft: [-0.3, 0.93, -0.2], elbow: [-0.9, -0.6, -0.3] },
    step: [0.01, 0, 0.16],
  },
  {
    t: 0.95,
    hips: [0, -0.12, 0.04],
    hipsTurn: [-14, 5, 0],
    chest: [-12, 11, 0],
    l: { grip: [0.18, 1.04, 0.5], haft: [0.02, 0.66, 0.75], elbow: [0.9, -0.6, -0.1] },
    r: { grip: [-0.42, 1.18, 0.12], haft: [-0.24, 0.92, 0.2] },
    step: [0, 0.04, 0.07],
  },
  { t: 1.15 },
];

/** Both up behind the shoulders and down side by side, the left one a tenth of a second after. */
const BOTH: readonly DualMoment[] = [
  { t: 0 },
  {
    t: 0.15,
    hips: [0, -0.1, -0.02],
    hipsTurn: [-8, 3, 0],
    chest: [-4, 4, 0],
    r: { grip: [-0.46, 1.34, 0.18], haft: [-0.32, 0.94, -0.05], elbow: [-0.9, -0.7, -0.2] },
    l: { grip: [0.4, 1.3, 0.3], haft: [0.3, 0.94, 0.05], elbow: [0.9, -0.7, -0.1] },
  },
  {
    t: 0.34,
    hips: [0, -0.03, -0.07],
    hipsTurn: [-10, -4, 0],
    chest: [-6, -14, 0],
    r: { grip: [-0.32, 1.66, 0.02], haft: [-0.06, 0.45, -0.89], elbow: [-1, 0, 0.3] },
    l: { grip: [0.32, 1.64, 0.08], haft: [0.06, 0.5, -0.86], elbow: [1, 0, 0.3] },
    step: [0, 0.04, 0.05],
  },
  {
    t: 0.44,
    hips: [0, -0.09, 0.06],
    hipsTurn: [-8, 5, 0],
    chest: [2, 4, 0],
    r: { grip: [-0.27, 1.56, 0.36], haft: [-0.05, 0.97, 0.12], elbow: [-1, -0.3, 0.2] },
    l: { grip: [0.32, 1.64, 0.18], haft: [0.08, 0.72, -0.66], elbow: [1, 0, 0.3] },
    step: [0.01, 0.06, 0.18],
  },
  {
    t: 0.5,
    hips: [0.01, -0.17, 0.13],
    hipsTurn: [-2, 8, 0],
    chest: [10, 16, 0],
    head: [0, 8, 0],
    r: { grip: [-0.16, 1.18, 0.64], haft: [-0.02, 0.52, 0.85], elbow: [-0.9, -0.6, 0] },
    l: { grip: [0.3, 1.58, 0.38], haft: [0.08, 0.95, 0.18], elbow: [1, -0.3, 0.2] },
    step: [0.01, 0, 0.22],
    heel: [-4, 8],
  },
  {
    t: 0.6,
    hips: [0.01, -0.23, 0.14],
    hipsTurn: [-8, 11, 0],
    chest: [-4, 24, 0],
    head: [0, 10, 0],
    r: { grip: [-0.2, 0.86, 0.52], haft: [-0.1, 0.02, 1], elbow: [-1, -0.4, -0.2] },
    l: { grip: [0.18, 1.14, 0.67], haft: [0.02, 0.48, 0.87], elbow: [0.9, -0.6, 0] },
    step: [0.01, 0, 0.22],
    heel: [-4, 10],
  },
  {
    t: 0.7,
    hips: [0.01, -0.25, 0.14],
    hipsTurn: [-12, 12, 0],
    chest: [-10, 28, 0],
    head: [0, 12, 0],
    r: { grip: [-0.24, 0.84, 0.44], haft: [-0.2, 0, 0.98], elbow: [-1, -0.4, -0.3] },
    l: { grip: [0.18, 0.84, 0.6], haft: [0.08, 0, 1], elbow: [1, -0.4, 0] },
    step: [0.01, 0, 0.22],
    heel: [-4, 10],
  },
  {
    t: 0.9,
    hips: [0.01, -0.22, 0.12],
    hipsTurn: [-11, 11, 0],
    chest: [-8, 24, 0],
    head: [0, 9, 0],
    r: { grip: [-0.25, 0.88, 0.42], haft: [-0.2, 0.12, 0.97], elbow: [-1, -0.4, -0.3] },
    l: { grip: [0.19, 0.88, 0.53], haft: [0.08, 0.12, 0.99], elbow: [1, -0.4, 0] },
    step: [0.01, 0, 0.22],
    heel: [-4, 8],
  },
  {
    t: 1.14,
    hips: [0.01, -0.14, 0.05],
    hipsTurn: [-9, 7, 0],
    chest: [-5, 14, 0],
    r: { grip: [-0.34, 1.04, 0.3], haft: [-0.24, 0.66, 0.7] },
    l: { grip: [0.23, 1.02, 0.48], haft: [0.08, 0.5, 0.86] },
    step: [0.01, 0.05, 0.1],
  },
  { t: 1.35 },
];

/** The hafts crossed before the breast, the left one outside: it leads in the stance already. */
const CROSSED: DualStance = {
  hips: [0, -0.16, -0.03],
  hipsTurn: [-8, 4, 0],
  chest: [-2, 10, 0],
  head: [0, 8, 0],
  r: { grip: [-0.16, 1.05, 0.36], haft: [0.52, 0.84, 0.05], elbow: [-1, -0.7, 0] },
  l: { grip: [0.17, 1.05, 0.56], haft: [-0.52, 0.8, 0.32], elbow: [1, -0.7, 0] },
};

/** What a body fights with two weapons by. A blow's `impact` is when its first weapon lands (s). */
export interface DualSet {
  stance: DualStance;
  crossed: DualStance;
  right: { impact: number; moments: readonly DualMoment[] };
  left: { impact: number; moments: readonly DualMoment[] };
  both: { impact: number; second: number; moments: readonly DualMoment[] };
  /** A spell gathered on the right blade and thrown from it: the poses, and how long it takes (s). */
  spell: {
    held: DualStance;
    thrown: DualStance;
    step: V3;
    times: { enter: number; loop: number; throws: number; until: number; back: number };
  };
}

/** A stance as a moment of one's own. */
const poseAt = (t: number, p: DualStance, step?: V3): DualMoment => ({ t, ...p, step });

/** The stance, the three blows and the crossed guard of a body. `sway`: how a guard breathes. */
export function dualFight(base: DenseClip, set: DualSet, sway: Tracks): Recipe[] {
  const { stance, crossed, spell } = set;
  const { enter, loop, throws, until, back } = spell.times;
  const { held, thrown } = spell;
  /** The raised blade drawing a small round over the breath. */
  const round = (a: number): DualStance => ({
    ...held,
    chest: [held.chest[0] + Math.cos(a), held.chest[1] + Math.sin(a), held.chest[2]],
    r: {
      ...held.r,
      grip: [
        held.r.grip[0] + 0.02 * Math.cos(a),
        held.r.grip[1] + 0.025 * Math.sin(a),
        held.r.grip[2],
      ],
    },
  });
  const blow = (name: string, strikes: Striking, of: DualSet['right']): Recipe => ({
    name,
    strikes,
    seconds: of.moments[of.moments.length - 1].t,
    base,
    impact: of.impact,
    tracks: dualTracks(stance, of.moments),
  });
  return [
    {
      name: 'Dual_Ready',
      seconds: (base.frames - 1) / 30,
      loop: true,
      base,
      plays: true,
      tracks: dualTracks(stance, [{ t: 0 }]),
    },
    blow('Dual_CutRight', 'right', set.right),
    blow('Dual_CutLeft', 'left', set.left),
    { ...blow('Dual_CutBoth', 'both', set.both), second: set.both.second },
    {
      name: 'Dual_Block',
      seconds: 2.4,
      loop: true,
      base,
      tracks: {
        ...dualTracks(crossed, [{ t: 0 }]),
        hips: sway.hips!.map((k) => at(k[0], add3(k, crossed.hips))),
        chest: sway.chest!.map((k) => at(k[0], add3(k, crossed.chest))),
      },
    },
    {
      name: 'Dual_Cast_Enter',
      seconds: enter,
      base,
      tracks: dualTracks(stance, [{ t: 0 }, poseAt(enter, round(0))]),
    },
    {
      name: 'Dual_Cast_Loop',
      seconds: loop,
      loop: true,
      base,
      tracks: dualTracks(
        stance,
        Array.from({ length: 9 }, (_, i) => poseAt((i / 8) * loop, round((i / 4) * Math.PI))),
      ),
    },
    {
      name: 'Dual_Cast_Release',
      seconds: back,
      base,
      release: throws,
      tracks: dualTracks(stance, [
        poseAt(0, round(0)),
        poseAt(throws / 2, mean(held, thrown), [
          spell.step[0] / 2,
          0.3 * spell.step[2],
          spell.step[2] / 2,
        ]),
        poseAt(throws, thrown, spell.step),
        poseAt(until, thrown, spell.step),
        { t: (until + back) / 2, step: [0, 0.3 * spell.step[2], spell.step[2] / 2] },
        { t: back },
      ]),
    },
  ];
}

/** Halfway between two poses. */
function mean(a: DualStance, b: DualStance): DualStance {
  const half = (x: V3, y: V3): V3 => [0, 1, 2].map((k) => (x[k] + y[k]) / 2) as unknown as V3;
  const arm = (x: Arm, y: Arm): Arm => ({
    grip: half(x.grip, y.grip),
    haft: half(x.haft, y.haft),
    elbow: half(x.elbow, y.elbow),
  });
  return {
    hips: half(a.hips, b.hips),
    hipsTurn: half(a.hipsTurn, b.hipsTurn),
    chest: half(a.chest, b.chest),
    head: half(a.head, b.head),
    r: arm(a.r, b.r),
    l: arm(a.l, b.l),
  };
}

/** Where the hands of one at ease hang, for the drawing to begin at. */
export type HandsDown = Record<'r' | 'l', { at: V3; haft: V3 }>;

/** The set for a person, on the library's rig. */
export function dualRecipes(base: DenseClip, down: HandsDown, sway: Tracks): Recipe[] {
  const set: DualSet = {
    stance: DUAL,
    crossed: CROSSED,
    right: { impact: 0.43, moments: RIGHT },
    left: { impact: 0.43, moments: LEFT },
    both: { impact: 0.5, second: 0.6, moments: BOTH },
    spell: {
      held: {
        ...DUAL,
        hipsTurn: [-14, 2, 0],
        chest: [-12, 2, 0],
        r: { grip: [-0.48, 1.34, 0.2], haft: [-0.16, 0.97, 0.1], elbow: [-0.8, -0.8, -0.1] },
        l: { grip: [0.24, 1.08, 0.46], haft: [0.2, 0.8, 0.55], elbow: [0.5, -1, -0.2] },
      },
      thrown: {
        ...DUAL,
        hips: [0.01, -0.12, 0.05],
        hipsTurn: [2, 5, 0],
        chest: [14, 12, 0],
        r: { grip: [-0.18, 1.24, 0.58], haft: [0.04, 0.42, 0.9], elbow: [-0.9, -0.7, 0] },
        l: { grip: [0.42, 1.12, 0.2], haft: [0.4, 0.88, 0.1], elbow: [0.8, -0.8, -0.4] },
      },
      step: [0, 0, 0.1],
      times: { enter: 0.45, loop: 2, throws: 0.14, until: 0.5, back: 0.95 },
    },
  };
  return [
    ...dualFight(base, set, sway),
    {
      // Each hand to the other side's hip, the right arm over the left, and out one after the other.
      name: 'Dual_Draw',
      seconds: 1,
      base,
      release: 0.31,
      second: 0.55,
      easeIn: 0.2,
      tracks: {
        hips: [at(0, 0, 0, 0), at(0.32, 0, -0.06, 0), at(1, DUAL.hips)],
        hipsTurn: [at(0, 0, 0, 0), at(0.32, 4, 5, 0), at(0.55, -10, 3, 0), at(1, DUAL.hipsTurn)],
        chest: [
          at(0, 0, 0, 0),
          at(0.32, 6, 20, 0),
          at(0.5, -10, 8, 0),
          at(0.66, 2, 4, 0),
          at(1, DUAL.chest),
        ],
        head: [at(0, 0, 0, 0), at(0.3, 2, 14, 0), at(0.6, 0, 3, 0), at(1, DUAL.head)],
        gripR: [
          at(0, down.r.at),
          at(0.24, 0.2, 0.98, 0.21),
          at(0.31, 0.2, 0.98, 0.21),
          at(0.45, 0.06, 1.2, 0.46),
          at(0.57, -0.24, 1.32, 0.42),
          at(1, DUAL.r.grip),
        ],
        haftR: [
          at(0, down.r.haft),
          at(0.24, 0.12, -0.55, -0.82),
          at(0.4, 0.14, -0.5, -0.85),
          at(0.49, 0.8, 0.1, 0.3),
          at(0.59, 0.05, 0.86, 0.5),
          at(1, DUAL.r.haft),
        ],
        elbowR: [
          at(0, -0.5, -0.6, -0.6),
          at(0.3, -0.7, -0.3, 0.6),
          at(0.58, -1, -0.4, -0.1),
          at(1, DUAL.r.elbow),
        ],
        fistR: [at(0, 1), at(0.14, 0.35), at(0.28, 1)],
        gripL: [
          at(0, down.l.at),
          // It waits beside the hip until the right blade is out from under it.
          at(0.12, 0.32, 0.88, 0.16),
          at(0.26, 0.38, 0.9, 0.24),
          at(0.4, 0.34, 0.92, 0.3),
          at(0.51, -0.18, 0.95, 0.15),
          at(0.55, -0.18, 0.95, 0.14),
          at(0.67, -0.1, 1.08, 0.42),
          at(0.79, 0.2, 1.2, 0.5),
          at(1, DUAL.l.grip),
        ],
        haftL: [
          at(0, down.l.haft),
          at(0.5, -0.12, -0.55, -0.82),
          at(0.59, -0.12, -0.5, -0.85),
          at(0.71, -0.85, 0.1, 0.3),
          at(0.81, -0.1, 0.8, 0.6),
          at(1, DUAL.l.haft),
        ],
        elbowL: [
          at(0, 0.5, -0.6, -0.6),
          at(0.48, 0.9, -0.4, 0.4),
          at(0.74, 1, -0.4, 0),
          at(1, DUAL.l.elbow),
        ],
        fistL: [at(0, 1), at(0.3, 0.35), at(0.52, 1)],
      },
    },
  ];
}

const add3 = (k: readonly number[], v: V3): V3 => [k[1] + v[0], k[2] + v[1], k[3] + v[2]];
