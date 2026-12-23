/**
 * The troll's body (P-051): an old thing of the woods, after folklore and the mood of John
 * Bauer's paintings and no picture of his. A hump over a low big head, a nose down to the chin,
 * ears like leaves, a round belly on short legs, arms to the knees and a tail. All in meters, in
 * the troll's stand (`stand.ts`), +z forward, +x its left.
 */
import { cross, dot } from '../vec';
import type { V3 } from '../vec';
import type { Stand } from './stand';
import { chain, egg, limb, mix, rope, smooth } from './sdf';
import type { Carry, Form } from './sdf';

const on =
  (bone: string): Carry =>
  () => [[bone, 1]];

const HEAD = 1.3;

export interface TrollMarks {
  head: V3;
  /** The left eye's middle, and its radius. */
  eye: V3;
  eyeRadius: number;
  noseTip: V3;
  /** The head's size against the numbers it is drawn in. */
  size: number;
  hip: V3;
  chest: V3;
}

/** Where things are, from the stand's joints. */
export function trollMarks(s: Stand): TrollMarks {
  const [, hy, hz] = s.joint('Head');
  const [, py, pz] = s.joint('pelvis');
  const head: V3 = [0, hy + 0.02, hz + 0.38];
  return {
    head,
    size: HEAD,
    eye: [0.1 * HEAD, head[1] + 0.024 * HEAD, head[2] + 0.196 * HEAD],
    eyeRadius: 0.035 * HEAD,
    noseTip: [0, head[1] - 0.24 * HEAD, head[2] + 0.365 * HEAD],
    hip: [0, py, pz],
    chest: [0, py + 0.72, pz],
  };
}

export function trollForms(s: Stand): Form[] {
  const m = trollMarks(s);
  const [, hy, hz] = m.head;
  const [, py, pz] = m.hip;
  const spine = ['pelvis', 'spine_01', 'spine_02', 'spine_03'].map(
    (b) => [b, s.joint(b)[1]] as const,
  );
  /** The trunk hands its height on from bone to bone. */
  const trunk: Carry = (_x, y) => {
    for (let i = spine.length - 1; i > 0; i--) {
      const [bone, from] = spine[i];
      const t = smooth(from - 0.14, from + 0.14, y);
      if (t >= 1) return [[bone, 1]];
      if (t > 0)
        return [
          [bone, t],
          [spine[i - 1][0], 1 - t],
        ];
    }
    return [['pelvis', 1]];
  };
  const out: Form[] = [];
  const add = (name: string, at: Form['at'], join: number, carry: Carry) =>
    out.push({ name, at, join, carry });
  // The feet nearly touch, and must not hang on each other's bones.
  const own = (from: number, side: number) => out.slice(from).forEach((f) => (f.side = side));

  // ---- The trunk ----
  add('trunk', egg([0, py + 0.36, pz + 0.13], [0.5, 0.47, 0.45]), 0.1, trunk);
  add('trunk', egg([0, py + 0.02, pz - 0.02], [0.4, 0.27, 0.33]), 0.14, trunk);
  add('trunk', egg([0, py + 0.8, pz + 0.02], [0.47, 0.36, 0.37]), 0.16, trunk);
  add('trunk', egg([0, py + 1.06, pz - 0.12], [0.43, 0.27, 0.33]), 0.16, trunk);
  // ---- Arms and legs ----
  for (const [side, x] of [
    ['l', 1],
    ['r', -1],
  ] as const) {
    const j = (b: string) => s.joint(`${b}_${side}`);
    const [shoulder, elbow, wrist] = [j('upperarm'), j('lowerarm'), j('hand')];
    const arm = (t: number, dy = 0, dz = 0): V3 => {
      const [a, b, k] = t < 1 ? [shoulder, elbow, t] : [elbow, wrist, t - 1];
      return [mix(a[0], b[0], k), mix(a[1], b[1], k) + dy, mix(a[2], b[2], k) + dz];
    };
    const slope: Carry = (px) => {
      const t = smooth(0.2, 0.5, Math.abs(px));
      return [
        [`clavicle_${side}`, t],
        ['spine_03', 1 - t],
      ];
    };
    add('shoulder', limb([0.14 * x, py + 1.12, pz - 0.1], 0.2, arm(0.08, 0.0), 0.19), 0.14, slope);
    const upper = on(`upperarm_${side}`);
    const lower = on(`lowerarm_${side}`);
    add('arm', limb(arm(0.05), 0.185, arm(1), 0.125), 0.1, upper);
    add('arm', limb(arm(1), 0.125, arm(1.3, -0.012), 0.15), 0.06, lower);
    add('arm', limb(arm(1.3, -0.012), 0.15, arm(1.97), 0.095), 0.06, lower);
    // An elbow like a knot in a branch.
    add('arm', egg(arm(1, 0, -0.075), [0.085, 0.085, 0.07]), 0.05, lower);

    // ---- The hand: a thumb and three thick fingers ----
    const hand = on(`hand_${side}`);
    const palm: V3 = [wrist[0] + 0.12 * x, wrist[1], wrist[2] - 0.01];
    add('hand', egg(palm, [0.165, 0.074, 0.14]), 0.07, hand);
    const knuckle = (f: string, n: number) => j(`${f}_0${n}`);
    const fingers: [string, string | null, number][] = [
      ['index', null, 0.056],
      ['middle', 'ring', 0.06],
      ['pinky', null, 0.053],
    ];
    for (const [f, with_, r] of fingers) {
      const p = [1, 2, 3].map((n): V3 => {
        const a = knuckle(f, n);
        const b = with_ ? knuckle(with_, n) : a;
        return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      });
      const tip: V3 = [p[2][0] + 0.085 * x, p[2][1] - 0.004, p[2][2]];
      const bones = [1, 2, 3].map((n) => on(`${f}_0${n}_${side}`));
      add('hand', limb(palm, 0.05, p[0], r + 0.006), 0.03, hand);
      add('finger', limb(p[0], r + 0.004, p[1], r), 0.014, bones[0]);
      add('finger', limb(p[1], r + 0.003, p[2], r - 0.002), 0.014, bones[1]);
      add('finger', limb(p[2], r, tip, r - 0.004), 0.014, bones[2]);
      add(
        'nail',
        egg([tip[0] + 0.014 * x, tip[1] + r - 0.012, tip[2]], [0.036, 0.013, 0.028]),
        0.006,
        bones[2],
      );
    }
    {
      const p = [1, 2, 3].map((n): V3 => knuckle('thumb', n));
      const e: V3 = [
        p[2][0] + 0.8 * (p[2][0] - p[1][0]),
        p[2][1] + 0.8 * (p[2][1] - p[1][1]),
        p[2][2] + 0.8 * (p[2][2] - p[1][2]),
      ];
      const bones = [1, 2, 3].map((n) => on(`thumb_0${n}_${side}`));
      add('hand', limb(p[0], 0.066, p[1], 0.06), 0.04, bones[0]);
      add('finger', limb(p[1], 0.06, p[2], 0.055), 0.02, bones[1]);
      add('finger', limb(p[2], 0.056, e, 0.05), 0.015, bones[2]);
    }

    // ---- The leg ----
    const [hip, knee, ankle, ball] = [j('thigh'), j('calf'), j('foot'), j('ball')];
    const thigh = on(`thigh_${side}`);
    const calf = on(`calf_${side}`);
    const foot = on(`foot_${side}`);
    add('leg', limb([hip[0], hip[1] - 0.02, hip[2]], 0.215, knee, 0.145), 0.12, thigh);
    add('leg', egg([knee[0], knee[1] + 0.01, knee[2] + 0.07], [0.1, 0.1, 0.085]), 0.06, calf);
    add(
      'leg',
      limb(knee, 0.14, [knee[0], mix(knee[1], ankle[1], 0.35), knee[2] - 0.03], 0.15),
      0.06,
      calf,
    );
    add(
      'leg',
      limb(
        [knee[0], mix(knee[1], ankle[1], 0.35), knee[2] - 0.03],
        0.15,
        [ankle[0], ankle[1] + 0.04, ankle[2]],
        0.115,
      ),
      0.06,
      calf,
    );
    const first = out.length;
    add('foot', egg([ankle[0], 0.09, ankle[2] - 0.05], [0.14, 0.11, 0.14]), 0.08, foot);
    add(
      'foot',
      egg([ankle[0] - 0.005 * x, 0.078, mix(ankle[2], ball[2], 0.7)], [0.178, 0.1, 0.22]),
      0.08,
      foot,
    );
    const toes = on(`ball_${side}`);
    for (const [i, r] of [0.076, 0.064, 0.06, 0.055].entries()) {
      const a: V3 = [
        ankle[0] + x * (-0.105 + 0.08 * i),
        r - 0.004,
        ball[2] + 0.05 - 0.016 * i * i * 0.6,
      ];
      const b: V3 = [a[0] + 0.008 * x * i, r - 0.006, a[2] + 0.1];
      add('toe', limb(a, r, b, r * 0.92), 0.02, toes);
      add(
        'nail',
        egg([b[0], b[1] + r * 0.72, b[2] + r * 0.42], [r * 0.6, 0.016, 0.03]),
        0.006,
        toes,
      );
    }
    own(first, x);
    // Flat soles.
    add('sole', (_px, y) => y, -0.01, foot);
  }

  // ---- The tail ----
  const tail = rope(
    [
      [0, py + 0.02, pz - 0.26, 0.085],
      [0.02, py - 0.22, pz - 0.46, 0.06],
      [0.06, py - 0.43, pz - 0.6, 0.047],
      [0.13, py - 0.54, pz - 0.78, 0.04],
      [0.2, py - 0.46, pz - 0.98, 0.036],
      [0.23, py - 0.3, pz - 1.08, 0.034],
    ],
    4,
  );
  add('tail', chain(tail), 0.08, on('pelvis'));

  // ---- Neck and head ----
  const head = on('Head');
  const neck: Carry = (_x, _y, z) => {
    const t = smooth(pz + 0.05, hz - 0.05, z);
    return [
      ['Head', t * 0.6],
      ['neck_01', 1 - t * 0.6 - 0.3 * (1 - t)],
      ['spine_03', 0.3 * (1 - t)],
    ];
  };
  add('neck', limb([0, py + 1.02, pz + 0.05], 0.27, [0, hy - 0.05, hz - 0.1], 0.24), 0.14, neck);
  /** A point of the head in its own measures, and a length. */
  const h = (x: number, y: number, z: number): V3 => [HEAD * x, hy + HEAD * y, hz + HEAD * z];
  const e = (c: V3, r: V3, turn?: readonly [V3, V3, V3]) =>
    egg(h(...c), [HEAD * r[0], HEAD * r[1], HEAD * r[2]], turn);
  const l_ = (a: V3, ra: number, b: V3, rb: number) => limb(h(...a), HEAD * ra, h(...b), HEAD * rb);
  const r_ = (points: readonly (readonly [number, number, number, number])[], n: number) =>
    chain(
      rope(
        points.map((q) => [...h(q[0], q[1], q[2]), HEAD * q[3]] as const),
        n,
      ),
    );
  add('head', e([0, 0.05, -0.02], [0.225, 0.24, 0.25]), 0.12, head);
  // The face hangs heavy: cheeks, a wide jaw, a small chin.
  add('head', e([0, -0.15, 0.07], [0.225, 0.15, 0.19]), 0.12, head);
  for (const x of [1, -1])
    add('cheek', e([0.135 * x, -0.075, 0.155], [0.095, 0.08, 0.085]), 0.07, head);
  add('head', e([0, -0.275, 0.15], [0.1, 0.07, 0.08]), 0.07, head);
  // Brows like ledges, higher in the middle, which makes them kind.
  for (const x of [1, -1])
    add('brow', l_([0.035 * x, 0.12, 0.2], 0.044, [0.175 * x, 0.075, 0.135], 0.036), 0.05, head);
  for (const x of [1, -1])
    add('socket', e([0.102 * x, 0.024, 0.235], [0.06, 0.05, 0.045]), -0.035, head);
  // The lids: a bag below, a fold above.
  for (const x of [1, -1]) {
    add('lid', e([0.104 * x, -0.02, 0.196], [0.055, 0.022, 0.04]), 0.02, head);
    add('lid', e([0.104 * x, 0.063, 0.2], [0.058, 0.023, 0.042]), 0.02, head);
  }
  // The mouth: a long line that turns up at its ends, over a fat lower lip.
  add(
    'lip',
    r_(
      [
        [-0.15, -0.212, 0.16, 0.022],
        [-0.08, -0.237, 0.215, 0.034],
        [0, -0.242, 0.235, 0.038],
        [0.08, -0.237, 0.215, 0.034],
        [0.15, -0.212, 0.16, 0.022],
      ],
      3,
    ),
    0.04,
    head,
  );
  add('mouth', r_(MOUTH, 4), -0.02, head);

  // ---- The nose, which arrives before the troll ----
  add(
    'nose',
    r_(
      [
        [0, 0.085, 0.185, 0.05],
        [0, 0.03, 0.25, 0.064],
        [0, -0.05, 0.305, 0.072],
        [0, -0.145, 0.35, 0.083],
        [0, -0.24, 0.365, 0.1],
      ],
      4,
    ),
    0.055,
    head,
  );
  for (const x of [1, -1])
    add('nose', e([0.076 * x, -0.21, 0.32], [0.054, 0.056, 0.066]), 0.035, head);
  // Nostrils, seen from below.
  for (const x of [1, -1])
    add('nostril', e([0.052 * x, -0.295, 0.335], [0.02, 0.026, 0.024]), -0.02, head);
  // A wart, of course.
  add('nose', e([0.052, -0.1, 0.375], [0.02, 0.02, 0.018]), 0.014, head);

  // ---- The ears: leaves that hang out and back ----
  for (const x of [1, -1]) {
    const a: V3 = [0.19 * x, 0.0, -0.03];
    const u = unit([0.86 * x, -0.05, -0.42]);
    // Its cup looks forward and a little down.
    const f0: V3 = [0.42 * x, -0.12, 0.88];
    const d = dot(f0, u);
    const f = unit([f0[0] - d * u[0], f0[1] - d * u[1], f0[2] - d * u[2]]);
    const v = cross(u, f);
    const at = (t: number, up = 0, front = 0): V3 => [
      a[0] + t * u[0] + up * v[0] + front * f[0],
      a[1] + t * u[1] + up * v[1] + front * f[1],
      a[2] + t * u[2] + up * v[2] + front * f[2],
    ];
    const turn = [u, v, f] as const;
    add('ear', e(at(0.16), [0.17, 0.11, 0.034], turn), 0.04, head);
    add('ear', l_(at(0.24), 0.034, at(0.4, -0.02 * x), 0.012), 0.1, head);
    add('earCup', e(at(0.165, 0, 0.036), [0.125, 0.07, 0.032], turn), -0.02, head);
  }
  return out;
}

/** The line of the mouth in the head's measures, with its depth. */
export const MOUTH: readonly (readonly [number, number, number, number])[] = [
  [-0.185, -0.12, 0.13, 0.01],
  [-0.15, -0.172, 0.185, 0.013],
  [-0.08, -0.198, 0.235, 0.014],
  [0, -0.2, 0.25, 0.014],
  [0.08, -0.198, 0.235, 0.014],
  [0.15, -0.172, 0.185, 0.013],
  [0.185, -0.12, 0.13, 0.01],
];

const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / l, a[1] / l, a[2] / l];
};
