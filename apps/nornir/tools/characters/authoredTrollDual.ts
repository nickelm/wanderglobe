/**
 * The troll's set for a weapon in each hand (WP-2.164), in its own meters: what `authoredDual.ts`
 * does for a person, with a weight a person does not have. A blow lands after most of a second,
 * and the arm that struck takes as long again to come back; the other weapon hangs ready outside
 * the belly meanwhile, where an arm that thick has room for it.
 */
import { at } from './authoredPose';
import type { Recipe, Tracks } from './authoredPose';
import { dualFight } from './authoredDual';
import type { DualMoment, DualSet, DualStance, HandsDown } from './authoredDual';
import type { DenseClip } from './clipsLib';

/** Both weapons out beside the belly, the left one ahead. */
export const TROLL_DUAL: DualStance = {
  hips: [0, -0.08, 0],
  hipsTurn: [-10, 3, 0],
  chest: [-4, 7, 0],
  head: [0, 2, 0],
  r: { grip: [-0.88, 1.24, 0.5], haft: [-0.5, 0.72, 0.48], elbow: [-1, -0.6, -0.5] },
  l: { grip: [0.7, 1.24, 0.92], haft: [0.18, 0.72, 0.67], elbow: [1, -0.6, -0.1] },
};

const CROSSED: DualStance = {
  hips: [0, -0.18, -0.04],
  hipsTurn: [-8, 5, 0],
  chest: [-2, 10, 0],
  head: [0, 6, 0],
  // Low and ahead: where a person's would cross, there hangs its head.
  r: { grip: [-0.45, 1.18, 1.02], haft: [0.74, 0.44, 0.5], elbow: [-1, -0.6, 0] },
  l: { grip: [0.42, 1.2, 1.3], haft: [-0.7, 0.42, 0.62], elbow: [1, -0.6, 0] },
};

/** Heaved over the right shoulder and let fall across to the left foot. */
const RIGHT: readonly DualMoment[] = [
  { t: 0 },
  {
    t: 0.36,
    hips: [-0.06, 0.0, -0.12],
    hipsTurn: [-24, -2, 0],
    chest: [-30, -8, -6],
    r: { grip: [-0.92, 2.1, 0.3], haft: [-0.45, 0.6, -0.66], elbow: [-1, -0.1, -0.2] },
    l: { grip: [0.55, 1.3, 1.02], haft: [-0.05, 0.85, 0.5], elbow: [0.9, -0.7, 0.2] },
  },
  {
    t: 0.58,
    hips: [-0.07, 0.01, -0.15],
    hipsTurn: [-27, -3, 0],
    chest: [-36, -11, -7],
    r: { grip: [-0.92, 2.2, 0.16], haft: [-0.4, 0.45, -0.8], elbow: [-1, 0, -0.2] },
    l: { grip: [0.52, 1.32, 1.04], haft: [-0.1, 0.88, 0.45], elbow: [0.9, -0.7, 0.2] },
    step: [0, 0.14, 0.08],
  },
  {
    t: 0.72,
    hips: [0, -0.08, 0.08],
    hipsTurn: [-8, 6, 0],
    chest: [-6, 10, 0],
    r: { grip: [-0.55, 1.98, 0.95], haft: [-0.2, 0.9, 0.4], elbow: [-1, -0.3, 0] },
    l: { grip: [0.78, 1.32, 0.82], haft: [0.25, 0.88, 0.35], elbow: [1, -0.6, -0.1] },
    step: [0.03, 0.18, 0.26],
  },
  {
    t: 0.8,
    hips: [0.04, -0.2, 0.2],
    hipsTurn: [8, 9, 0],
    chest: [16, 20, 2],
    r: { grip: [-0.15, 1.3, 1.22], haft: [0.24, 0.4, 0.88], elbow: [-0.9, -0.6, 0] },
    l: { grip: [0.95, 1.34, 0.6], haft: [0.45, 0.88, 0.1], elbow: [1, -0.5, -0.3] },
    step: [0.03, 0, 0.36],
  },
  {
    t: 0.92,
    hips: [0.06, -0.26, 0.2],
    hipsTurn: [16, 11, 0],
    chest: [30, 25, 4],
    r: { grip: [0.25, 1.02, 1.28], haft: [0.6, -0.05, 0.8], elbow: [-0.7, -0.8, 0.3] },
    l: { grip: [1.05, 1.42, 0.38], haft: [0.5, 0.84, -0.15], elbow: [1, -0.4, -0.5] },
    step: [0.03, 0, 0.36],
  },
  {
    t: 1.08,
    hips: [0.07, -0.27, 0.19],
    hipsTurn: [19, 11, 0],
    chest: [36, 27, 5],
    r: { grip: [0.46, 0.96, 1.22], haft: [0.72, -0.14, 0.68], elbow: [-0.6, -0.8, 0.4] },
    l: { grip: [1.06, 1.48, 0.28], haft: [0.48, 0.84, -0.25], elbow: [1, -0.4, -0.5] },
    step: [0.03, 0, 0.36],
  },
  {
    t: 1.45,
    hips: [0.06, -0.24, 0.17],
    hipsTurn: [16, 9, 0],
    chest: [30, 23, 4],
    r: { grip: [0.42, 1.0, 1.24], haft: [0.7, -0.08, 0.7], elbow: [-0.6, -0.8, 0.4] },
    l: { grip: [1.04, 1.46, 0.34], haft: [0.46, 0.87, -0.15], elbow: [1, -0.4, -0.5] },
    step: [0.03, 0, 0.36],
  },
  {
    t: 1.88,
    hips: [0.02, -0.14, 0.08],
    hipsTurn: [0, 6, 0],
    chest: [6, 13, 0],
    r: { grip: [-0.38, 1.12, 1.02], haft: [-0.1, 0.62, 0.78], elbow: [-1, -0.7, 0] },
    l: { grip: [0.9, 1.34, 0.72], haft: [0.32, 0.84, 0.35] },
    step: [0.01, 0.14, 0.16],
  },
  { t: 2.25 },
];

/** The same from the left shoulder, across to the right. */
const LEFT: readonly DualMoment[] = [
  { t: 0 },
  {
    t: 0.36,
    hips: [0.06, 0.0, -0.1],
    hipsTurn: [8, -2, 0],
    chest: [34, -8, 6],
    l: { grip: [0.92, 2.1, 0.36], haft: [0.45, 0.6, -0.66], elbow: [1, -0.1, -0.2] },
    r: { grip: [-0.6, 1.26, 0.92], haft: [0.05, 0.85, 0.5], elbow: [-0.9, -0.7, 0.2] },
  },
  {
    t: 0.58,
    hips: [0.07, 0.01, -0.13],
    hipsTurn: [11, -3, 0],
    chest: [40, -11, 7],
    l: { grip: [0.92, 2.2, 0.22], haft: [0.4, 0.45, -0.8], elbow: [1, 0, -0.2] },
    r: { grip: [-0.56, 1.28, 0.95], haft: [0.1, 0.88, 0.45], elbow: [-0.9, -0.7, 0.2] },
    step: [0, 0.14, 0.08],
  },
  {
    t: 0.72,
    hips: [0, -0.08, 0.08],
    hipsTurn: [-8, 6, 0],
    chest: [8, 10, 0],
    l: { grip: [0.55, 1.98, 1.0], haft: [0.2, 0.9, 0.4], elbow: [1, -0.3, 0] },
    r: { grip: [-0.8, 1.28, 0.74], haft: [-0.25, 0.88, 0.35], elbow: [-1, -0.6, -0.1] },
    step: [0.03, 0.18, 0.26],
  },
  {
    t: 0.8,
    hips: [-0.02, -0.2, 0.2],
    hipsTurn: [-20, 9, 0],
    chest: [-14, 20, -2],
    l: { grip: [0.15, 1.3, 1.26], haft: [-0.24, 0.4, 0.88], elbow: [0.9, -0.6, 0] },
    r: { grip: [-0.95, 1.32, 0.5], haft: [-0.45, 0.88, 0.1], elbow: [-1, -0.5, -0.3] },
    step: [0.03, 0, 0.36],
  },
  {
    t: 0.92,
    hips: [-0.04, -0.26, 0.2],
    hipsTurn: [-28, 11, 0],
    chest: [-30, 25, -4],
    l: { grip: [-0.25, 1.02, 1.3], haft: [-0.6, -0.05, 0.8], elbow: [0.7, -0.8, 0.3] },
    r: { grip: [-1.05, 1.4, 0.28], haft: [-0.5, 0.84, -0.15], elbow: [-1, -0.4, -0.5] },
    step: [0.03, 0, 0.36],
  },
  {
    t: 1.08,
    hips: [-0.05, -0.27, 0.19],
    hipsTurn: [-31, 11, 0],
    chest: [-36, 27, -5],
    l: { grip: [-0.46, 0.96, 1.24], haft: [-0.72, -0.14, 0.68], elbow: [0.6, -0.8, 0.4] },
    r: { grip: [-1.06, 1.46, 0.18], haft: [-0.48, 0.84, -0.25], elbow: [-1, -0.4, -0.5] },
    step: [0.03, 0, 0.36],
  },
  {
    t: 1.45,
    hips: [-0.04, -0.24, 0.17],
    hipsTurn: [-28, 9, 0],
    chest: [-30, 23, -4],
    l: { grip: [-0.42, 1.0, 1.26], haft: [-0.7, -0.08, 0.7], elbow: [0.6, -0.8, 0.4] },
    r: { grip: [-1.04, 1.44, 0.24], haft: [-0.46, 0.87, -0.15], elbow: [-1, -0.4, -0.5] },
    step: [0.03, 0, 0.36],
  },
  {
    t: 1.88,
    hips: [0, -0.14, 0.08],
    hipsTurn: [-16, 6, 0],
    chest: [-10, 13, 0],
    l: { grip: [0.4, 1.12, 1.1], haft: [0.05, 0.62, 0.78], elbow: [1, -0.7, 0] },
    r: { grip: [-0.94, 1.3, 0.45], haft: [-0.42, 0.84, 0.3] },
    step: [0.01, 0.14, 0.16],
  },
  { t: 2.25 },
];

/** Both heaved up beside the head and let fall before the feet, the left one a beat after. */
const BOTH: readonly DualMoment[] = [
  { t: 0 },
  {
    t: 0.38,
    hips: [-0.01, 0.02, -0.1],
    hipsTurn: [-12, -5, 0],
    chest: [-6, -14, 0],
    head: [0, -4, 0],
    r: { grip: [-0.8, 2.25, 0.45], haft: [-0.35, 0.8, -0.45], elbow: [-1, 0, 0.1] },
    l: { grip: [0.78, 2.2, 0.55], haft: [0.35, 0.82, -0.4], elbow: [1, 0, 0.1] },
  },
  {
    t: 0.62,
    hips: [0, 0.03, -0.14],
    hipsTurn: [-12, -7, 0],
    chest: [-6, -20, 0],
    head: [0, -6, 0],
    r: { grip: [-0.72, 2.45, 0.3], haft: [-0.2, 0.5, -0.84], elbow: [-1, 0.1, 0.2] },
    l: { grip: [0.74, 2.42, 0.38], haft: [0.2, 0.55, -0.8], elbow: [1, 0.1, 0.2] },
    step: [0, 0.14, 0.08],
  },
  {
    t: 0.77,
    hips: [0, -0.08, 0.1],
    hipsTurn: [-4, 6, 0],
    chest: [2, 6, 0],
    r: { grip: [-0.55, 2.15, 1.05], haft: [-0.1, 0.9, 0.42], elbow: [-1, -0.3, 0.1] },
    l: { grip: [0.7, 2.4, 0.62], haft: [0.18, 0.88, -0.4], elbow: [1, 0, 0.2] },
    step: [0.03, 0.18, 0.3],
  },
  {
    t: 0.85,
    hips: [0.01, -0.22, 0.21],
    hipsTurn: [0, 12, 0],
    chest: [8, 24, 0],
    head: [0, 6, 0],
    r: { grip: [-0.42, 1.36, 1.3], haft: [0.04, 0.4, 0.92], elbow: [-1, -0.6, 0] },
    l: { grip: [0.78, 2.05, 1.0], haft: [0.2, 0.92, 0.32], elbow: [1, -0.3, 0.1] },
    step: [0.03, 0, 0.4],
  },
  {
    t: 0.99,
    hips: [0.01, -0.3, 0.22],
    hipsTurn: [-6, 16, 0],
    chest: [-4, 33, 0],
    head: [0, 10, 0],
    r: { grip: [-0.55, 0.98, 1.16], haft: [-0.15, -0.05, 0.98], elbow: [-1, -0.5, -0.2] },
    l: { grip: [0.44, 1.26, 1.34], haft: [-0.02, 0.35, 0.93], elbow: [1, -0.6, 0] },
    step: [0.03, 0, 0.4],
  },
  {
    t: 1.13,
    hips: [0.01, -0.31, 0.22],
    hipsTurn: [-8, 16, 0],
    chest: [-7, 35, 0],
    head: [0, 11, 0],
    r: { grip: [-0.6, 0.98, 1.1], haft: [-0.2, -0.05, 0.97], elbow: [-1, -0.5, -0.3] },
    l: { grip: [0.5, 0.98, 1.24], haft: [0.1, -0.08, 0.98], elbow: [1, -0.5, -0.1] },
    step: [0.03, 0, 0.4],
  },
  {
    t: 1.6,
    hips: [0.01, -0.28, 0.2],
    hipsTurn: [-7, 14, 0],
    chest: [-6, 30, 0],
    head: [0, 8, 0],
    r: { grip: [-0.6, 1.0, 1.1], haft: [-0.2, 0, 0.98], elbow: [-1, -0.5, -0.3] },
    l: { grip: [0.5, 1.0, 1.24], haft: [0.1, 0, 0.99], elbow: [1, -0.5, -0.1] },
    step: [0.03, 0, 0.4],
  },
  {
    t: 2.05,
    hips: [0.01, -0.16, 0.1],
    hipsTurn: [-9, 8, 0],
    chest: [-4, 16, 0],
    head: [0, 4, 0],
    r: { grip: [-0.8, 1.14, 0.82], haft: [-0.38, 0.55, 0.74] },
    l: { grip: [0.62, 1.14, 1.08], haft: [0.14, 0.52, 0.84] },
    step: [0.02, 0.14, 0.18],
  },
  { t: 2.4 },
];

const SET: DualSet = {
  stance: TROLL_DUAL,
  crossed: CROSSED,
  right: { impact: 0.8, moments: RIGHT },
  left: { impact: 0.8, moments: LEFT },
  both: { impact: 0.85, second: 0.99, moments: BOTH },
  spell: {
    held: {
      ...TROLL_DUAL,
      hipsTurn: [-14, 0, 0],
      chest: [-14, -3, -2],
      r: { grip: [-1.02, 1.6, 0.6], haft: [-0.3, 0.95, 0.08], elbow: [-1, -0.7, -0.2] },
      l: { grip: [0.7, 1.2, 0.95], haft: [0.3, 0.6, 0.74], elbow: [1, -0.6, -0.1] },
    },
    thrown: {
      ...TROLL_DUAL,
      hips: [0.01, -0.17, 0.16],
      hipsTurn: [6, 6, 0],
      chest: [14, 13, 0],
      head: [0, 4, 0],
      r: { grip: [-0.5, 1.36, 1.16], haft: [0.06, 0.32, 0.94], elbow: [-1, -0.5, 0] },
      l: { grip: [0.98, 1.24, 0.55], haft: [0.6, 0.6, 0.5], elbow: [1, -0.5, -0.4] },
    },
    step: [0, 0, 0.24],
    times: { enter: 0.6, loop: 2.6, throws: 0.2, until: 0.75, back: 1.5 },
  },
};

/** A guard's breath: a rise and a sink of the hips and the chest. */
const SWAY: Tracks = {
  hips: [at(0, 0, 0, 0), at(1.2, 0, -0.015, 0), at(2.4, 0, 0, 0)],
  chest: [at(0, 0, 0, 0), at(1.2, 0, 1.5, 0), at(2.4, 0, 0, 0)],
};

/** The set on the troll's rig. Its arms do not cross behind its belly: each hand draws by itself. */
export function trollDualRecipes(idle: DenseClip, down: HandsDown): Recipe[] {
  const home = TROLL_DUAL;
  return [
    ...dualFight(idle, SET, SWAY),
    {
      // The right hand's from the left hip, then the left hand's from the right one.
      name: 'Dual_Draw',
      seconds: 1.9,
      base: idle,
      release: 0.45,
      second: 1.04,
      easeIn: 0.25,
      tracks: {
        hips: [at(0, 0, 0, 0), at(0.42, 0.02, -0.05, 0), at(1.9, home.hips)],
        hipsTurn: [at(0, 0, 0, 0), at(0.42, 10, 3, 0), at(1.05, -18, 3, 0), at(1.9, home.hipsTurn)],
        chest: [
          at(0, 0, 0, 0),
          at(0.42, 34, 10, 4),
          at(0.7, 14, 8, 0),
          at(0.95, -34, 10, -4),
          at(1.05, -34, 10, -4),
          at(1.35, -14, 6, 0),
          at(1.9, home.chest),
        ],
        head: [
          at(0, 0, 0, 0),
          at(0.42, 14, 10, 0),
          at(0.7, 4, 2, 0),
          at(1, -10, 8, 0),
          at(1.9, home.head),
        ],
        gripR: [
          at(0, down.r.at),
          at(0.2, -0.45, 1.35, 0.8),
          at(0.4, 0.42, 1.48, 0.5),
          at(0.45, 0.42, 1.48, 0.5),
          at(0.68, 0.5, 1.5, 1.05),
          at(0.88, -0.24, 1.36, 1.42),
          at(1.08, -1.04, 1.5, 0.95),
          at(1.3, -1.0, 1.5, 1.0),
          at(1.9, home.r.grip),
        ],
        haftR: [
          at(0, down.r.haft),
          at(0.4, 0.35, -0.8, -0.48),
          at(0.58, 0.45, -0.8, -0.4),
          at(0.74, 0.85, -0.2, 0.5),
          at(0.9, 0.3, 0.3, 0.9),
          at(1.08, -0.45, 0.62, 0.64),
          at(1.9, home.r.haft),
        ],
        elbowR: [
          at(0, -0.5, -0.6, -0.6),
          at(0.42, -0.8, -0.4, 0.6),
          at(0.88, -1, -0.4, 0.1),
          at(1.9, home.r.elbow),
        ],
        fistR: [at(0, 1), at(0.18, 0.3), at(0.42, 1)],
        gripL: [
          at(0, down.l.at),
          at(0.4, 1.12, 1.45, 0.55),
          at(0.62, 1.05, 1.45, 0.7),
          at(0.8, 0.5, 1.3, 0.95),
          at(0.98, -0.42, 1.44, 0.5),
          at(1.04, -0.42, 1.44, 0.5),
          at(1.28, -0.5, 1.5, 1.05),
          at(1.5, 0.3, 1.34, 1.32),
          at(1.9, home.l.grip),
        ],
        haftL: [
          at(0, down.l.haft),
          at(0.7, -0.2, -0.5, 0.2),
          at(0.98, -0.35, -0.8, -0.48),
          at(1.16, -0.45, -0.8, -0.4),
          at(1.34, -0.85, -0.2, 0.5),
          at(1.52, -0.25, 0.32, 0.9),
          at(1.9, home.l.haft),
        ],
        elbowL: [
          at(0, 0.5, -0.6, -0.6),
          at(1, 0.8, -0.4, 0.6),
          at(1.5, 1, -0.4, 0.1),
          at(1.9, home.l.elbow),
        ],
        fistL: [at(0, 1), at(0.7, 0.3), at(1, 1)],
      },
    },
  ];
}
