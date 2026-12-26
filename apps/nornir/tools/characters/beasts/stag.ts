/**
 * The stag (P-056): what of the shape *hjorthamn* is the stag's alone. A deep chest over a narrow
 * waist, a long strong neck, long legs that thin out below the hock to cloven hooves, and a short
 * tail; a long narrow head with large eyes at its sides, ears like leaves held out to the sides, and
 * two antlers that go up and back. In meters, in the shape's stand.
 */
import type { V3 } from '../vec';
import { cross, dot } from '../vec';
import { chain, egg, limb, mix, rope, smooth } from '../troll/sdf';
import type { Carry, Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { unit } from '../troll/strand';
import type { HeadMarks } from './bear';
import { beastBody, on } from './body';
import type { BeastBody, Build } from './body';
import { leaf } from './wolf';

/** `beastBody` makes shins and a paw (`heel` to `apart`), whose place its own take (`stagBody`). */
const SLIGHT: Build = {
  trunk: [
    { up: 0.0, fore: -0.02, r: [0.19, 0.165, 0.18], join: 0.09 },
    { up: 0.22, fore: 0, r: [0.165, 0.28, 0.155], join: 0.13 },
    { up: 0.48, fore: 0.055, r: [0.245, 0.27, 0.25], join: 0.12 },
    { up: 0.46, fore: 0.155, r: [0.125, 0.22, 0.13], join: 0.14 },
    { up: 0.61, fore: -0.065, r: [0.235, 0.15, 0.17], join: 0.12 },
  ],
  neck: [0.185, 0.14],
  shoulder: 0.122,
  arm: [0.122, 0.1, 0.076, 0.088, 0.057],
  elbow: [0.047, 0.047, 0.052],
  palm: [0.1, 0.05, 0.088],
  web: 0.041,
  fingers: [0.033, 0.034, 0.033, 0.03],
  thumb: [0.036, 0.032, 0.029, 0.026],
  leg: [0.132, 0.086, 0.07, 0.07, 0.045],
  knee: [0.06, 0.07, 0.058],
  heel: [0.06, 0.06, 0.06],
  foot: [0.06, 0.06, 0.06],
  toes: [0.04, 0.04],
  inner: -0.04,
  apart: 0.08,
  claws: { finger: 0.05, thumb: 0.042, toe: 0, thick: 0.019 },
};

/** The tail's middle line, from its root on the hips to its tip, with its radius: short and thick. */
export function stagTail(b: Pick<BeastBody, 'hip'>): [number, number, number, number][] {
  const [, py, pz] = b.hip;
  return rope(
    [
      [0, py + 0.09, pz - 0.13, 0.04],
      [0.002, py + 0.075, pz - 0.215, 0.036],
      [0.007, py + 0.005, pz - 0.262, 0.034],
      [0.012, py - 0.075, pz - 0.27, 0.016],
    ],
    3,
  );
}

export function stagBody(s: Stand): BeastBody {
  const b = beastBody(s, SLIGHT);
  const shin = (f: Form) => f.carry(0, 0, 0)[0][0].startsWith('calf') && f.name === 'leg';
  b.forms = b.forms.filter((f) => !['foot', 'toe', 'sole'].includes(f.name) && !shin(f));
  for (const side of ['l', 'r'] as const) {
    const j = (n: string) => s.joint(`${n}_${side}`);
    const [hip, knee, ankle, ball] = [j('thigh'), j('calf'), j('foot'), j('ball')];
    const x = Math.sign(hip[0]);
    const calf = on(`calf_${side}`);
    const foot = on(`foot_${side}`);
    const add = (name: string, at: Form['at'], join: number, carry: Carry, own = false) =>
      b.forms.push({ name, at, join, carry, ...(own ? { side: x } : {}) });
    // Haunches: high, round to the back and the outside.
    add(
      'leg',
      limb(
        [hip[0] + 0.03 * x, hip[1] - 0.06, hip[2] - 0.05],
        0.122,
        [hip[0] + 0.014 * x, mix(hip[1], knee[1], 0.66), hip[2] - 0.015],
        0.078,
      ),
      0.06,
      on(`thigh_${side}`),
    );
    // ---- The shin leans back to a hock with its point behind; under that the leg is all bone ----
    const up = (t: number) => mix(knee[1], ankle[1], t);
    const hock: V3 = [ankle[0], up(0.56), ankle[2] - 0.022];
    add('leg', egg([knee[0], knee[1] + 0.012, knee[2] + 0.034], [0.056, 0.074, 0.05]), 0.05, calf);
    add('leg', limb(knee, 0.074, [knee[0], up(0.26), knee[2] - 0.03], 0.07), 0.06, calf);
    add('leg', limb([knee[0], up(0.26), knee[2] - 0.03], 0.07, hock, 0.045), 0.05, calf);
    add(
      'leg',
      limb(
        [ankle[0], up(0.4), ankle[2] - 0.07],
        0.016,
        [ankle[0], up(0.55), ankle[2] - 0.066],
        0.024,
      ),
      0.045,
      calf,
    );
    const fetlock: V3 = [ankle[0], ankle[1] + 0.012, ankle[2] + 0.004];
    add('leg', limb(hock, 0.043, [ankle[0], up(0.88), ankle[2] - 0.004], 0.037), 0.04, calf);
    // ---- The hoof: a pastern that slopes to the front, and two pointed toes. The heel is off the
    // ground, and two small dewclaws hang behind it ----
    add('foot', egg(fetlock, [0.048, 0.05, 0.05]), 0.04, foot, true);
    add('foot', limb(fetlock, 0.041, [ankle[0], 0.09, ball[2] - 0.095], 0.045), 0.035, foot, true);
    for (const t of [-1, 1]) {
      add(
        'hoof',
        limb(
          [ankle[0] + 0.029 * t, 0.08, ball[2] - 0.092],
          0.043,
          [ankle[0] + 0.034 * t, 0.026, ball[2] - 0.014],
          0.024,
        ),
        0.008,
        on(`ball_${side}`),
        true,
      );
      add(
        'hoof',
        limb(
          [ankle[0] + 0.026 * t, ankle[1] - 0.002, ankle[2] - 0.036],
          0.018,
          [ankle[0] + 0.031 * t, ankle[1] - 0.035, ankle[2] - 0.055],
          0.011,
        ),
        0.01,
        foot,
        true,
      );
    }
    b.forms.push({ name: 'sole', at: (_x, y) => y, join: -0.008, carry: foot });
  }
  b.forms.push({ name: 'tail', at: chain(stagTail(b)), join: 0.04, carry: on('pelvis') });
  return { ...b, claws: b.claws.filter((c) => c.paw === 'hand') };
}

// ---- The head ----

/** How much larger the head is than the measures below. */
const GROWN = 1.12;

/** What is measured from the middle of the skull, in the measures before they are grown. */
function drawn(s: Stand) {
  const [, hy, hz] = s.joint('Head');
  const head: V3 = [0, hy + 0.05, hz + 0.09];
  const h = (x: number, y: number, z: number): V3 => [x, head[1] + y, head[2] + z];
  return {
    head,
    h,
    eye: h(0.0665, 0.03, 0.082),
    nose: h(0, -0.082, 0.342),
    ear: h(0.076, 0.052, -0.052),
  };
}

export function stagMarks(s: Stand): HeadMarks {
  const [, hy, hz] = s.joint('Head');
  const m = drawn(s);
  const big = (p: V3): V3 => [p[0] * GROWN, hy + GROWN * (p[1] - hy), hz + GROWN * (p[2] - hz)];
  return {
    head: big(m.head),
    eye: big(m.eye),
    eyeRadius: 0.0205 * GROWN,
    nose: big(m.nose),
    ear: big(m.ear),
  };
}

/** The way the left eye looks: out to its side, and a little ahead. */
export const STAG_LOOK: V3 = [0.84, 0.08, 0.54];

/** How long an ear is (m), before it is grown. */
const EAR = 0.205;
/**
 * An ear's axes: across it, along to its tip, and the way its cup looks. They are held out to the
 * sides, the right one turned a little farther back than the left.
 */
export function stagEar(x: number): readonly [V3, V3, V3] {
  const back = x > 0 ? 0 : 0.14;
  const u = unit([0.88 * x, 0.36, -0.2 - back]);
  const f0: V3 = [0.12 * x, -0.12, 1];
  const d = dot(f0, u);
  const f = unit([f0[0] - d * u[0], f0[1] - d * u[1], f0[2] - d * u[2]]);
  return [cross(u, f), u, f];
}

export function stagForms(s: Stand, b: Pick<BeastBody, 'neck'>): Form[] {
  const { h, ...m } = drawn(s);
  const head = on('Head');
  const out: Form[] = [];
  const [, cy, cz] = s.joint('Head');
  const add = (name: string, at: Form['at'], join: number, carry: Carry = head) =>
    out.push({
      name,
      at: (x, y, z) => GROWN * at(x / GROWN, cy + (y - cy) / GROWN, cz + (z - cz) / GROWN),
      join: join * GROWN,
      carry,
    });

  // ---- The neck goes on up to the skull, deep from the side ----
  const [, ny, nz] = b.neck;
  out.push({
    name: 'neck',
    at: limb([0, ny + 0.05, nz + 0.075], 0.142, [0, cy + 0.035, cz + 0.035], 0.105),
    join: 0.08,
    carry: (_x, y) => {
      const t = smooth(ny + 0.02, cy + 0.03, y);
      return [
        ['neck_01', 1 - t],
        ['Head', t],
      ];
    },
  });

  // ---- The skull: long and narrow, a little domed, with a flat broad cheek ----
  add('head', egg(h(0, 0.012, -0.015), [0.079, 0.084, 0.118]), 0.07);
  add('head', egg(h(0, -0.045, 0.015), [0.066, 0.078, 0.105]), 0.06);
  for (const x of [1, -1]) {
    add('head', egg(h(0.04 * x, -0.05, 0.045), [0.04, 0.066, 0.085]), 0.045);
    // The brow juts out over the eye.
    add('brow', limb(h(0.036 * x, 0.052, 0.09), 0.018, h(0.066 * x, 0.052, 0.045), 0.018), 0.05);
    // What the antlers grow on.
    add('head', limb(h(0.034 * x, 0.06, -0.012), 0.03, h(0.044 * x, 0.1, -0.03), 0.026), 0.03);
  }
  // ---- The muzzle: long, straight along the bridge, narrow before the cheeks and full at its end ----
  add('muzzle', limb(h(0, 0.008, 0.09), 0.057, h(0, -0.066, 0.3), 0.036), 0.045);
  add('muzzle', limb(h(0, -0.05, 0.11), 0.05, h(0, -0.092, 0.29), 0.034), 0.03);
  for (const x of [1, -1])
    add('muzzle', egg(h(0.018 * x, -0.09, 0.308), [0.03, 0.032, 0.042]), 0.025);
  add('jaw', limb(h(0, -0.098, 0.05), 0.042, h(0, -0.136, 0.276), 0.024), 0.03);
  add('mouth', chain(rope(gape(h), 3)), -0.008);
  // ---- The nose: a broad dark pad with slanted nostrils ----
  add('nose', egg(m.nose, [0.034, 0.027, 0.02]), 0.012);
  for (const x of [1, -1]) {
    add(
      'nostril',
      egg(
        h(0.02 * x, -0.076, 0.36),
        [0.0085, 0.0125, 0.014],
        [unit([1, 0.55 * x, -0.4 * x]), unit([-0.55 * x, 1, 0]), unit([0.35 * x, 0, 1])],
      ),
      -0.006,
    );
    // ---- Eyes: large, at the sides, with a soft heavy upper lid ----
    const [ex, ey, ez] = m.eye;
    const look = unit([STAG_LOOK[0] * x, STAG_LOOK[1], STAG_LOOK[2]]);
    const long = unit([0.52 * x, 0.12, -0.84]);
    const up = unit(cross(look, long).map((v) => v * x) as unknown as V3);
    const at = (a: number, c: number, d: number): V3 =>
      [0, 1, 2].map(
        (k) => [x * ex, ey, ez][k] + a * long[k] + c * up[k] + d * look[k],
      ) as unknown as V3;
    add('socket', egg(at(0, 0, 0.014), [0.0265, 0.0175, 0.024], [long, up, look]), -0.014);
    const lid = (y: number, r: number) =>
      chain(
        rope(
          [
            [...at(-0.026, 0.1 * y - 0.003, -0.003), 0.7 * r],
            [...at(-0.002, y, 0.0135), r],
            [...at(0.026, 0.35 * y, -0.006), 0.7 * r],
          ],
          4,
        ),
      );
    add('lid', lid(0.0205, 0.0068), 0.01);
    add('lid', lid(-0.019, 0.0052), 0.01);
  }
  // ---- Ears: long leaves held out to the sides, narrow where they leave the head ----
  for (const x of [1, -1]) {
    const turn = stagEar(x);
    const [, u, f] = turn;
    const at = (up: number, front: number): V3 =>
      [0, 1, 2].map(
        (k) => [x * m.ear[0], m.ear[1], m.ear[2]][k] + up * u[k] + front * f[k],
      ) as unknown as V3;
    add('ear', limb(at(-0.03, 0), 0.03, at(0.035, 0), 0.029), 0.025);
    add('ear', leaf(at(0.03, 0), turn, 0.05, EAR - 0.03, 0.018), 0.02);
    add('earCup', leaf(at(0.045, 0.016), turn, 0.035, EAR - 0.075, 0.0135), -0.008);
  }
  return out;
}

/** The gap between the lips, from corner to corner, with its depth: short, for so long a muzzle. */
function gape(h: (x: number, y: number, z: number) => V3): [number, number, number, number][] {
  const points: [number, number, number, number][] = [
    [-0.045, -0.104, 0.19, 0.005],
    [-0.04, -0.112, 0.24, 0.0075],
    [-0.031, -0.12, 0.29, 0.009],
    [-0.016, -0.124, 0.318, 0.009],
    [0, -0.125, 0.326, 0.009],
  ];
  const all = [
    ...points,
    ...points
      .slice(0, -1)
      .reverse()
      .map(([x, y, z, r]) => [-x, y, z, r]),
  ];
  return all.map(([x, y, z, r]) => [...h(x, y, z), r] as [number, number, number, number]);
}

/** Where the lips run, for paint: a point of the gap's middle line for −1 to 1. */
export function stagLips(s: Stand): (t: number) => V3 {
  const m = stagMarks(s);
  const line = rope(
    gape((x, y, z) => [GROWN * x, m.head[1] + GROWN * y, m.head[2] + GROWN * z]),
    6,
  );
  return (t) => {
    const i = ((t + 1) / 2) * (line.length - 1);
    const a = line[Math.floor(i)];
    const b = line[Math.min(line.length - 1, Math.floor(i) + 1)];
    const k = i - Math.floor(i);
    return [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
  };
}

// ---- The antlers ----

/** A line of an antler, from its root to its tip, with its radius (m). */
export type Branch = [number, number, number, number][];
export interface Antler {
  beam: Branch;
  /** Each from inside the beam out. */
  tines: Branch[];
}

/**
 * The two antlers, the left one first, from the middle of the skull. The beam goes up and back and
 * out, and bends in again to its top; brow, bez and trez tines point ahead and up from it, and a
 * crown of three stands at its end. Where they are is what the weapons leave free.
 */
export function stagAntlers(s: Stand): Antler[] {
  const { head } = stagMarks(s);
  return ANTLERS.map(({ beam, tines }, i) => {
    const x = i === 0 ? 1 : -1;
    const at = (line: Branch): Branch =>
      line.map(([a, y, z, r]) => [x * a, head[1] + y, head[2] + z, r]);
    return { beam: at(beam), tines: tines.map(at) };
  });
}

const ANTLERS: readonly Antler[] = [
  {
    beam: [
      [0.046, 0.09, -0.028, 0.034],
      [0.068, 0.145, -0.075, 0.03],
      [0.138, 0.235, -0.175, 0.027],
      [0.2, 0.36, -0.265, 0.0245],
      [0.214, 0.49, -0.305, 0.022],
      [0.2, 0.6, -0.29, 0.016],
      [0.182, 0.685, -0.25, 0],
    ],
    tines: [
      [
        [0.056, 0.125, -0.055, 0.02],
        [0.07, 0.135, 0.04, 0.018],
        [0.086, 0.168, 0.095, 0.0135],
        [0.094, 0.225, 0.118, 0],
      ],
      [
        [0.088, 0.175, -0.11, 0.019],
        [0.132, 0.2, -0.045, 0.0165],
        [0.155, 0.275, 0.005, 0],
      ],
      [
        [0.176, 0.31, -0.23, 0.019],
        [0.214, 0.345, -0.155, 0.0165],
        [0.225, 0.435, -0.105, 0],
      ],
      [
        [0.213, 0.46, -0.298, 0.0195],
        [0.248, 0.545, -0.325, 0.016],
        [0.268, 0.635, -0.315, 0],
      ],
      [
        [0.208, 0.5, -0.305, 0.0185],
        [0.19, 0.58, -0.37, 0.015],
        [0.168, 0.655, -0.4, 0],
      ],
    ],
  },
  {
    beam: [
      [0.046, 0.09, -0.028, 0.034],
      [0.07, 0.142, -0.078, 0.03],
      [0.146, 0.225, -0.18, 0.027],
      [0.2, 0.345, -0.27, 0.0245],
      [0.214, 0.47, -0.304, 0.022],
      [0.21, 0.57, -0.284, 0.016],
      [0.192, 0.65, -0.242, 0],
    ],
    tines: [
      [
        [0.057, 0.123, -0.057, 0.02],
        [0.066, 0.128, 0.035, 0.018],
        [0.074, 0.16, 0.112, 0.0135],
        [0.072, 0.222, 0.158, 0],
      ],
      [
        [0.094, 0.172, -0.118, 0.019],
        [0.14, 0.202, -0.058, 0.0165],
        [0.17, 0.268, -0.012, 0],
      ],
      [
        [0.18, 0.3, -0.24, 0.019],
        [0.208, 0.342, -0.172, 0.0165],
        [0.218, 0.42, -0.132, 0],
      ],
      [
        [0.212, 0.43, -0.297, 0.0195],
        [0.244, 0.52, -0.345, 0.016],
        [0.25, 0.615, -0.358, 0],
      ],
    ],
  },
];
