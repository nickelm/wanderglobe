/**
 * The body of any beast on two legs (P-056), from the neck down: a trunk, arms with paws that close
 * round a haft, legs on broad feet. In meters, in the shape's stand (`../troll/stand.ts`), +z
 * forward, +x its left. A shape's own head stands on its neck (`BeastHead`), its proportions
 * (`src/game/character/shapes.ts`) say how long everything is, and its `Build` how thick: a barrel
 * under a hump is a bear's, a deep chest over a narrow waist a wolf's.
 */
import type { V3 } from '../vec';
import { egg, limb, mix, smooth } from '../troll/sdf';
import type { Carry, Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';

export const on =
  (bone: string): Carry =>
  () => [[bone, 1]];

/** Where a claw grows: its root, the way it points, and the way it bends to. */
export interface Claw {
  at: V3;
  along: V3;
  bend: V3;
  long: number;
  thick: number;
  /** Its finger's or toe's bone, by a form of the body that hangs on it. */
  paw: 'hand' | 'foot';
}

/** An egg of the trunk: how far over the hips' joint and before it, its radii, and its fillet. */
export interface Bulk {
  up: number;
  fore: number;
  r: V3;
  join: number;
}

/** How thick a beast is, in radii (m) from the trunk outward. */
export interface Build {
  trunk: readonly Bulk[];
  /** Down to the throat, and under the head. */
  neck: readonly [number, number];
  /** At the shoulder, the middle, the elbow, the forearm's belly and the wrist. */
  shoulder: number;
  arm: readonly [number, number, number, number, number];
  elbow: V3;
  palm: V3;
  /** From the palm to a finger, the four fingers, and the thumb at its root, its middle and its tip. */
  web: number;
  fingers: readonly [number, number, number, number];
  thumb: readonly [number, number, number, number];
  /** At the hip, above and below the knee, the calf and the ankle. */
  leg: readonly [number, number, number, number, number];
  /** What stands before the knee. */
  knee: V3;
  heel: V3;
  foot: V3;
  /** Each toe's radius from the inner one, where that stands, and how far apart they are. */
  toes: readonly number[];
  inner: number;
  apart: number;
  claws: { finger: number; thumb: number; toe: number; thick: number };
}

/** The bear's. */
export const HEAVY: Build = {
  trunk: [
    { up: 0.02, fore: -0.02, r: [0.385, 0.25, 0.32], join: 0.1 },
    { up: 0.24, fore: 0.075, r: [0.41, 0.35, 0.37], join: 0.14 },
    { up: 0.56, fore: 0.045, r: [0.4, 0.34, 0.335], join: 0.14 },
    { up: 0.77, fore: -0.13, r: [0.36, 0.215, 0.25], join: 0.14 },
  ],
  neck: [0.29, 0.225],
  shoulder: 0.17,
  arm: [0.175, 0.15, 0.125, 0.142, 0.1],
  elbow: [0.08, 0.08, 0.07],
  palm: [0.125, 0.062, 0.112],
  web: 0.045,
  fingers: [0.034, 0.036, 0.035, 0.032],
  thumb: [0.044, 0.039, 0.035, 0.031],
  leg: [0.205, 0.148, 0.144, 0.14, 0.116],
  knee: [0.1, 0.1, 0.085],
  heel: [0.115, 0.1, 0.125],
  foot: [0.14, 0.085, 0.19],
  toes: [0.044, 0.045, 0.044, 0.041, 0.037],
  inner: -0.092,
  apart: 0.05,
  claws: { finger: 0.088, thumb: 0.068, toe: 0.075, thick: 0.0135 },
};

export interface BeastBody {
  forms: Form[];
  claws: Claw[];
  /** The hips' and the neck's middle, and the shoulder and the wrist of the left arm. */
  hip: V3;
  neck: V3;
  shoulder: V3;
  wrist: V3;
}

/**
 * What is over 0 is the head's mesh: over a plane that leans, so that the throat goes with the
 * head, and inside the shoulders, which rise over it.
 */
export const headSide = (b: Pick<BeastBody, 'neck'>, p: ArrayLike<number>): number =>
  0.8 * (p[1] - b.neck[1] + 0.055) +
  0.6 * (p[2] - b.neck[2] - 0.09) -
  1.2 * Math.max(0, Math.abs(p[0]) - 0.2);

export function beastBody(s: Stand, of: Build = HEAVY): BeastBody {
  const [, py, pz] = s.joint('pelvis');
  const [, ny, nz] = s.joint('neck_01');
  const spine = ['pelvis', 'spine_01', 'spine_02', 'spine_03'].map(
    (b) => [b, s.joint(b)[1]] as const,
  );
  /** The trunk bends as one: every bone of the spine has its say round its own height. */
  const trunk: Carry = (_x, y) => {
    const all = spine.map(([bone, at], i) => {
      const mid = i === 0 ? at - 0.05 : i === 3 ? Math.max(at + 0.1, y) : at + 0.07;
      return [bone, Math.exp(-(((y - mid) / 0.23) ** 2))] as [string, number];
    });
    const sum = all.reduce((t, [, w]) => t + w, 0);
    return all.map(([bone, w]) => [bone, w / sum]);
  };
  const forms: Form[] = [];
  const claws: Claw[] = [];
  const add = (name: string, at: Form['at'], join: number, carry: Carry) =>
    forms.push({ name, at, join, carry });
  // The feet stand close, and must not hang on each other's bones.
  const own = (from: number, side: number) => forms.slice(from).forEach((f) => (f.side = side));

  // ---- The trunk: hips, belly, chest, and the hump over the shoulders ----
  for (const { up, fore, r, join } of of.trunk)
    add('trunk', egg([0, py + up, pz + fore], r), join, trunk);

  for (const [side, x] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    const j = (b: string) => s.joint(`${b}_${side}`);
    // ---- The arm ----
    const [shoulder, elbow, wrist] = [j('upperarm'), j('lowerarm'), j('hand')];
    const arm = (t: number, dy = 0, dz = 0): V3 => {
      const [a, b, k] = t < 1 ? [shoulder, elbow, t] : [elbow, wrist, t - 1];
      return [mix(a[0], b[0], k), mix(a[1], b[1], k) + dy, mix(a[2], b[2], k) + dz];
    };
    const slope: Carry = (px) => {
      const t = smooth(0.12, 0.34, Math.abs(px));
      return [
        [`clavicle_${side}`, t],
        ['spine_03', 1 - t],
      ];
    };
    add(
      'shoulder',
      limb([0.12 * x, ny - 0.1, nz - 0.03], of.shoulder, arm(0.05), of.shoulder),
      0.14,
      slope,
    );
    const upper = on(`upperarm_${side}`);
    const lower = on(`lowerarm_${side}`);
    add('arm', limb(arm(0.03), of.arm[0], arm(0.55), of.arm[1]), 0.1, upper);
    add('arm', limb(arm(0.55), of.arm[1], arm(1), of.arm[2]), 0.08, upper);
    add('arm', limb(arm(1), of.arm[2], arm(1.4, -0.006), of.arm[3]), 0.06, lower);
    add('arm', limb(arm(1.4, -0.006), of.arm[3], arm(1.97), of.arm[4]), 0.06, lower);
    add('arm', egg(arm(1, 0, -0.06), of.elbow), 0.06, lower);

    // ---- The paw: a broad pad and four short fingers, and a thumb that meets them ----
    const hand = on(`hand_${side}`);
    const palm: V3 = [wrist[0] + 0.085 * x, wrist[1] - 0.004, wrist[2] - 0.004];
    add('paw', egg(palm, of.palm), 0.07, hand);
    for (const [i, f] of ['index', 'middle', 'ring', 'pinky'].entries()) {
      const r = of.fingers[i];
      const p = [1, 2, 3].map((n): V3 => j(`${f}_0${n}`));
      const tip: V3 = [p[2][0] + 0.022 * x, p[2][1] - 0.002, p[2][2]];
      const bones = [1, 2, 3].map((n) => on(`${f}_0${n}_${side}`));
      add('paw', limb(palm, of.web, p[0], r + 0.006), 0.035, hand);
      add('finger', limb(p[0], r + 0.004, p[1], r), 0.02, bones[0]);
      add('finger', limb(p[1], r + 0.001, p[2], r - 0.001), 0.02, bones[1]);
      add('finger', limb(p[2], r, tip, r - 0.004), 0.02, bones[2]);
      claws.push({
        at: [tip[0] + 0.012 * x, tip[1] + 0.012, tip[2]],
        along: [x, 0.12, 0],
        bend: [0, -1, 0],
        long: of.claws.finger,
        thick: of.claws.thick,
        paw: 'hand',
      });
    }
    {
      const p = [1, 2, 3].map((n): V3 => j(`thumb_0${n}`));
      const d = [0, 1, 2].map((k) => p[2][k] - p[1][k]);
      const l = Math.hypot(...d);
      const tip = p[2].map((v, k) => v + (0.02 * d[k]) / l) as unknown as V3;
      const bones = [1, 2, 3].map((n) => on(`thumb_0${n}_${side}`));
      add('paw', limb(p[0], of.thumb[0], p[1], of.thumb[1]), 0.04, bones[0]);
      add('finger', limb(p[1], of.thumb[1], p[2], of.thumb[2]), 0.02, bones[1]);
      add('finger', limb(p[2], of.thumb[2], tip, of.thumb[3]), 0.015, bones[2]);
      claws.push({
        at: tip.map((v, k) => v + (0.008 * d[k]) / l) as unknown as V3,
        along: [d[0] / l, d[1] / l + 0.1, d[2] / l],
        bend: [0.4 * x, -0.9, -0.3],
        long: of.claws.thumb,
        thick: of.claws.thick - 0.001,
        paw: 'hand',
      });
    }

    // ---- The leg ----
    const [hip, knee, ankle, ball] = [j('thigh'), j('calf'), j('foot'), j('ball')];
    const thigh = on(`thigh_${side}`);
    const calf = on(`calf_${side}`);
    const foot = on(`foot_${side}`);
    add('leg', limb([hip[0], hip[1] - 0.03, hip[2]], of.leg[0], knee, of.leg[1]), 0.1, thigh);
    add('leg', egg([knee[0], knee[1] + 0.01, knee[2] + 0.045], of.knee), 0.06, calf);
    const shin: V3 = [knee[0], mix(knee[1], ankle[1], 0.4), knee[2] - 0.02];
    add('leg', limb(knee, of.leg[2], shin, of.leg[3]), 0.06, calf);
    add('leg', limb(shin, of.leg[3], [ankle[0], ankle[1] + 0.03, ankle[2]], of.leg[4]), 0.06, calf);
    const first = forms.length;
    add('foot', egg([ankle[0], 0.082, ankle[2] - 0.04], of.heel), 0.07, foot);
    add(
      'foot',
      egg([ankle[0] + 0.006 * x, 0.066, mix(ankle[2], ball[2], 0.68)], of.foot),
      0.07,
      foot,
    );
    const toes = on(`ball_${side}`);
    for (let i = 0; i < of.toes.length; i++) {
      const r = of.toes[i];
      const a: V3 = [
        ankle[0] + x * (of.inner + of.apart * i),
        r - 0.002,
        ball[2] + 0.05 - 0.008 * (i - 1) ** 2,
      ];
      const b: V3 = [a[0] + 0.006 * x * (i - 1), r - 0.004, a[2] + 0.055];
      add('toe', limb(a, r + 0.003, b, r - 0.003), 0.025, toes);
      claws.push({
        at: [b[0], b[1] + 0.008, b[2] + r * 0.6],
        along: [0.06 * x * (i - 1), 0.25, 1],
        bend: [0, -1, 0],
        long: of.claws.toe,
        thick: of.claws.thick - 0.0005,
        paw: 'foot',
      });
    }
    own(first, x);
    // Flat soles.
    add('sole', (_px, y) => y, -0.01, foot);
  }

  // ---- The neck, as thick as the head it carries ----
  const neck: Carry = (_x, y, z) => {
    const t = smooth(ny - 0.1, ny + 0.14, y + 0.35 * (z - nz));
    return [
      ['spine_03', (1 - t) * (1 - t)],
      ['neck_01', 1 - t * t * 0.7 - (1 - t) * (1 - t)],
      ['Head', t * t * 0.7],
    ];
  };
  add(
    'neck',
    limb([0, ny - 0.13, nz], of.neck[0], [0, ny + 0.09, nz + 0.12], of.neck[1]),
    0.12,
    neck,
  );
  const [shoulder, wrist] = [s.joint('upperarm_l'), s.joint('hand_l')];
  return { forms, claws, hip: [0, py, pz], neck: [0, ny, nz], shoulder, wrist };
}
