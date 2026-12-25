/**
 * The boar (P-056): what of the shape *galthamn* is the boar's alone. A deep chest under high
 * shoulders, narrower haunches on cloven hooves and a thin tail; a heavy wedge of a head, long
 * from the crown to the round disc of its snout, with tusks that curve up and out, small eyes,
 * ears like leaves, and a ridge from the brow down the back for its bristles to stand on. In
 * meters, in the shape's stand.
 */
import type { V3 } from '../vec';
import { cross, dot } from '../vec';
import { chain, egg, limb, mix, rope } from '../troll/sdf';
import type { Carry, Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { unit } from '../troll/strand';
import type { HeadMarks } from './bear';
import { beastBody, on } from './body';
import type { BeastBody, Build } from './body';
import { outTo } from './features';
import { leaf } from './wolf';

/** `beastBody` makes a paw of `heel` to `apart`, whose place the trotters take (`boarBody`). */
const DEEP: Build = {
  trunk: [
    { up: 0.0, fore: -0.03, r: [0.285, 0.21, 0.235], join: 0.1 },
    { up: 0.28, fore: 0.04, r: [0.315, 0.31, 0.305], join: 0.15 },
    { up: 0.55, fore: 0.07, r: [0.37, 0.31, 0.33], join: 0.13 },
    { up: 0.8, fore: -0.12, r: [0.37, 0.25, 0.28], join: 0.14 },
  ],
  neck: [0.29, 0.23],
  shoulder: 0.18,
  arm: [0.18, 0.15, 0.115, 0.13, 0.084],
  elbow: [0.07, 0.07, 0.065],
  palm: [0.115, 0.058, 0.102],
  web: 0.044,
  fingers: [0.035, 0.037, 0.036, 0.032],
  thumb: [0.042, 0.038, 0.034, 0.03],
  leg: [0.185, 0.118, 0.108, 0.11, 0.074],
  knee: [0.08, 0.085, 0.07],
  heel: [0.082, 0.085, 0.09],
  foot: [0.092, 0.072, 0.13],
  toes: [0.045, 0.045],
  inner: -0.046,
  apart: 0.092,
  claws: { finger: 0.052, thumb: 0.044, toe: 0, thick: 0.02 },
};

/**
 * The tail's middle line, from its root on the hips to its tuft, with its radius. It is carried
 * high and to a side, as an angry boar's is, so that nothing of it hangs between the legs from in
 * front.
 */
export function boarTail(b: Pick<BeastBody, 'hip'>): [number, number, number, number][] {
  const [, py, pz] = b.hip;
  return rope(
    [
      [0, py + 0.08, pz - 0.18, 0.044],
      [0.004, py + 0.12, pz - 0.29, 0.03],
      [0.03, py + 0.13, pz - 0.38, 0.024],
      [0.075, py + 0.07, pz - 0.43, 0.021],
      [0.105, py - 0.01, pz - 0.425, 0.018],
    ],
    3,
  );
}

export function boarBody(s: Stand): BeastBody {
  const b = beastBody(s, DEEP);
  // Its feet are no paws.
  b.forms = b.forms.filter((f) => !['foot', 'toe', 'sole'].includes(f.name));
  for (const side of ['l', 'r'] as const) {
    const j = (n: string) => s.joint(`${n}_${side}`);
    const [hip, knee, ankle, ball] = [j('thigh'), j('calf'), j('foot'), j('ball')];
    const x = Math.sign(hip[0]);
    // Hams: round and high, over slim shins.
    b.forms.push({
      name: 'leg',
      at: limb(
        [hip[0] + 0.03 * x, hip[1] - 0.05, hip[2] - 0.05],
        0.15,
        [hip[0] + 0.012 * x, mix(hip[1], knee[1], 0.6), hip[2] - 0.02],
        0.105,
      ),
      join: 0.06,
      carry: on(`thigh_${side}`),
    });
    // ---- A trotter: a short pastern from the shin down to two blunt hooves side by side. It goes on
    // them alone; the heel is off the ground, and two small hooves hang behind it ----
    b.forms.push({
      name: 'foot',
      at: limb(
        [ankle[0], ankle[1] + 0.01, ankle[2] - 0.012],
        0.072,
        [ankle[0], 0.088, ball[2] - 0.02],
        0.066,
      ),
      join: 0.05,
      carry: on(`foot_${side}`),
      side: x,
    });
    for (const t of [-1, 1]) {
      b.forms.push({
        name: 'hoof',
        at: limb(
          [ankle[0] + 0.045 * t, 0.082, ball[2] - 0.012],
          0.049,
          [ankle[0] + 0.052 * t, 0.03, ball[2] + 0.064],
          0.039,
        ),
        join: 0.008,
        carry: on(`ball_${side}`),
        side: x,
      });
      b.forms.push({
        name: 'hoof',
        at: limb(
          [ankle[0] + 0.04 * t, 0.115, ankle[2] - 0.055],
          0.025,
          [ankle[0] + 0.052 * t, 0.07, ankle[2] - 0.1],
          0.016,
        ),
        join: 0.012,
        carry: on(`foot_${side}`),
        side: x,
      });
    }
    b.forms.push({
      name: 'sole',
      at: (_x, y) => y,
      join: -0.008,
      carry: on(`foot_${side}`),
    });
  }
  b.forms.push({ name: 'tail', at: chain(boarTail(b)), join: 0.03, carry: on('pelvis') });
  return { ...b, claws: b.claws.filter((c) => c.paw === 'hand') };
}

// ---- The head ----

/** How much larger the head is than the measures below. */
const GROWN = 1.2;

/** What is measured from the middle of the skull, in the measures before they are grown. */
function drawn(s: Stand) {
  const [, hy, hz] = s.joint('Head');
  const head: V3 = [0, hy + 0.03, hz + 0.1];
  const h = (x: number, y: number, z: number): V3 => [x, head[1] + y, head[2] + z];
  return {
    head,
    h,
    eye: h(0.089, 0.052, 0.112),
    nose: h(0, -0.082, 0.392),
    ear: h(0.096, 0.118, -0.045),
  };
}

export function boarMarks(s: Stand): HeadMarks {
  const [, hy, hz] = s.joint('Head');
  const m = drawn(s);
  const big = (p: V3): V3 => [p[0] * GROWN, hy + GROWN * (p[1] - hy), hz + GROWN * (p[2] - hz)];
  return {
    head: big(m.head),
    eye: big(m.eye),
    eyeRadius: 0.015 * GROWN,
    nose: big(m.nose),
    ear: big(m.ear),
  };
}

/** The disc's axes: across, up along it, and the way it looks: ahead and a little up. */
const DISC: readonly [V3, V3, V3] = [
  [1, 0, 0],
  [0, Math.cos(0.12), -Math.sin(0.12)],
  [0, Math.sin(0.12), Math.cos(0.12)],
];

/** How high an ear stands over its root (m), before it is grown. */
const EAR = 0.155;
/** The left ear's axes: out along its edge, up to its tip, and the way its cup looks. */
export function boarEar(x: number): readonly [V3, V3, V3] {
  const f = unit([0.42 * x, 0.0, 0.9]);
  const up0: V3 = [0.5 * x, 0.85, -0.12];
  const d = dot(up0, f);
  const u = unit([up0[0] - d * f[0], up0[1] - d * f[1], up0[2] - d * f[2]]);
  return [cross(u, f), u, f];
}

export function boarForms(s: Stand): Form[] {
  const { h, ...m } = drawn(s);
  const head = on('Head');
  const out: Form[] = [];
  const [, cy, cz] = s.joint('Head');
  const add = (name: string, at: Form['at'], join: number) =>
    out.push({
      name,
      at: (x, y, z) => GROWN * at(x / GROWN, cy + (y - cy) / GROWN, cz + (z - cz) / GROWN),
      join: join * GROWN,
      carry: head,
    });

  // ---- The skull: high and narrow, with heavy jowls ----
  add('head', egg(h(0, 0.025, -0.035), [0.125, 0.14, 0.17]), 0.1);
  add('head', egg(h(0, -0.06, 0.0), [0.128, 0.13, 0.15]), 0.08);
  for (const x of [1, -1]) {
    add('head', egg(h(0.078 * x, -0.068, 0.055), [0.066, 0.086, 0.1]), 0.05);
    add('brow', limb(h(0.045 * x, 0.082, 0.1), 0.024, h(0.095 * x, 0.082, 0.05), 0.026), 0.05);
  }
  // ---- The wedge: one straight line from the crown to the disc ----
  add('muzzle', limb(h(0, 0.028, 0.08), 0.084, h(0, -0.07, 0.35), 0.056), 0.06);
  for (const x of [1, -1])
    add('muzzle', limb(h(0.036 * x, -0.06, 0.12), 0.06, h(0.026 * x, -0.09, 0.345), 0.045), 0.03);
  // The lip is thrown up where a tusk comes out.
  for (const x of [1, -1])
    add('muzzle', egg(h(0.062 * x, -0.1, 0.232), [0.026, 0.026, 0.044]), 0.03);
  add('jaw', limb(h(0, -0.142, 0.06), 0.068, h(0, -0.17, 0.262), 0.036), 0.03);
  add('mouth', chain(rope(gape(h), 3)), -0.01);
  // The lips lie round the roots of the tusks, or those would hang on the cheek.
  for (const x of [1, -1]) {
    add('muzzle', egg(h(0.086 * x, -0.088, 0.212), [0.026, 0.02, 0.028]), 0.02);
    add('jaw', egg(h(0.064 * x, -0.15, 0.257), [0.027, 0.018, 0.032]), 0.025);
  }
  // ---- The disc, wider than what carries it, with two round holes ----
  const disc = (a: number, b: number, c: number): V3 =>
    [0, 1, 2].map(
      (k) => m.nose[k] + a * DISC[0][k] + b * DISC[1][k] + c * DISC[2][k],
    ) as unknown as V3;
  // Broader above than below: a round one would be a plate.
  add('disc', egg(disc(0, -0.01, 0), [0.062, 0.062, 0.024], DISC), 0.014);
  for (const x of [1, -1])
    add('disc', egg(disc(0.021 * x, 0.012, 0), [0.056, 0.053, 0.024], DISC), 0.012);
  add('discCup', egg(disc(0, 0.002, 0.029), [0.063, 0.055, 0.0125], DISC), -0.008);
  for (const x of [1, -1])
    add('nostril', egg(disc(0.028 * x, 0.001, 0.022), [0.0145, 0.02, 0.02], DISC), -0.007);
  // ---- Eyes ----
  for (const x of [1, -1]) {
    const [ex, ey, ez] = m.eye;
    const look = unit([0.8 * x, 0.1, 0.6]);
    const long = unit([0.6 * x, 0.25, -0.8]);
    const up = unit(cross(look, long).map((v) => v * x) as unknown as V3);
    const at = (a: number, b: number, c: number): V3 =>
      [0, 1, 2].map(
        (k) => [x * ex, ey, ez][k] + a * long[k] + b * up[k] + c * look[k],
      ) as unknown as V3;
    add('socket', egg(at(0, 0, 0.012), [0.021, 0.0115, 0.02], [long, up, look]), -0.014);
    const lid = (y: number, r: number) =>
      chain(
        rope(
          [
            [...at(-0.021, 0.2 * y, -0.002), 0.7 * r],
            [...at(-0.002, y, 0.0115), r],
            [...at(0.021, 0.4 * y, -0.004), 0.7 * r],
          ],
          4,
        ),
      );
    add('lid', lid(0.0155, 0.0075), 0.01);
    add('lid', lid(-0.0135, 0.0055), 0.01);
  }
  // ---- Ears: broad leaves that stand up and out ----
  for (const x of [1, -1]) {
    const turn = boarEar(x);
    const [, u, f] = turn;
    const at = (up: number, front: number): V3 =>
      [0, 1, 2].map(
        (k) => [x * m.ear[0], m.ear[1], m.ear[2]][k] + up * u[k] + front * f[k],
      ) as unknown as V3;
    add('ear', leaf(at(-0.02, 0), turn, 0.062, EAR, 0.021), 0.03);
    add('earCup', leaf(at(0.014, 0.018), turn, 0.044, EAR - 0.04, 0.0145), -0.008);
  }
  return out;
}

/** The gap between the lips, from corner to corner, with its depth. */
function gape(h: (x: number, y: number, z: number) => V3): [number, number, number, number][] {
  const points: [number, number, number, number][] = [
    // Behind this the lips lie closed: a gap in the heavy cheek was a hole of its own.
    [-0.083, -0.127, 0.2, 0.009],
    [-0.066, -0.136, 0.26, 0.012],
    [-0.036, -0.146, 0.315, 0.0115],
    [0, -0.148, 0.332, 0.011],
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

/** Where the lips run, for paint and teeth: a point of the gap's middle line for −1 to 1. */
export function boarLips(s: Stand): (t: number) => V3 {
  const m = boarMarks(s);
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

/** One tusk: its middle line from the gum to the tip, with its radius (m). */
export type Tusk = [number, number, number, number][];
/** The left side's: the long one of the lower jaw, and the short one that whets it from above. */
export function boarTusks(s: Stand): { lower: Tusk; upper: Tusk } {
  const m = boarMarks(s);
  const of = (points: readonly (readonly [number, number, number, number])[]): Tusk =>
    points.map(([x, y, z, r]) => [
      GROWN * x,
      m.head[1] + GROWN * y,
      m.head[2] + GROWN * z,
      GROWN * r,
    ]);
  return {
    lower: of([
      [0.06, -0.15, 0.255, 0.015],
      [0.079, -0.135, 0.262, 0.0175],
      [0.112, -0.095, 0.268, 0.0155],
      [0.124, -0.045, 0.262, 0.0115],
      [0.114, 0.006, 0.247, 0],
    ]),
    upper: of([
      [0.05, -0.088, 0.21, 0.016],
      [0.086, -0.092, 0.214, 0.0155],
      [0.108, -0.074, 0.212, 0.0115],
      [0.115, -0.04, 0.203, 0],
    ]),
  };
}

/** A point of the ridge, and the way out of the skin there. */
export interface CrestPoint {
  at: V3;
  up: V3;
}

/** The line its bristles stand on, from the brow over the crown and the neck down the back. */
export function crestLine(s: Stand, b: BeastBody, head: readonly Form[]): CrestPoint[] {
  const forms = [...b.forms, ...head];
  const m = boarMarks(s);
  const [, py, pz] = b.hip;
  const [, ny, nz] = b.neck;
  const from: [V3, V3][] = [
    [m.head, [0, 0.62, 0.8]],
    [m.head, [0, 0.84, 0.52]],
    [m.head, [0, 1, 0.12]],
    [m.head, [0, 0.9, -0.5]],
    [
      [0, ny + 0.12, nz + 0.03],
      [0, 0.75, -0.7],
    ],
    [
      [0, ny - 0.05, nz],
      [0, 0.55, -0.85],
    ],
    [
      [0, ny - 0.18, nz],
      [0, 0.1, -1],
    ],
    [
      [0, mix(py, ny, 0.52), pz],
      [0, 0, -1],
    ],
    [
      [0, mix(py, ny, 0.3), pz],
      [0, 0, -1],
    ],
  ];
  return from.map(([a, d]) => ({ at: outTo(forms, a, d), up: unit(d) }));
}

/** How soft the bones' shares meet (m), as the skin's own do. */
const BLEND = 0.022;

/** The ridge itself, on the bones of what it runs over. */
export function crestForm(line: readonly CrestPoint[], over: readonly Form[]): Form {
  const solid = over.filter((f) => f.join >= 0);
  const n = line.length - 1;
  const at = chain(
    rope(
      line.map(({ at: p }, i): [number, number, number, number] => {
        const t = Math.min(1, 0.02 + 1.12 * (i / n));
        return [...p, 0.014 + 0.042 * Math.sin(Math.PI * t) ** 0.8];
      }),
      3,
    ),
  );
  const carry: Carry = (x, y, z) => {
    const d = solid.map((f) => f.at(x, y, z));
    const least = Math.min(...d);
    const shares = d.map((v) => Math.exp(-(v - least) / BLEND));
    const sum = shares.reduce((a, v) => a + v, 0);
    return solid.flatMap((f, i) =>
      shares[i] < 0.004 * sum
        ? []
        : f.carry(x, y, z).map(([bone, w]) => [bone, (w * shares[i]) / sum] as const),
    );
  };
  return { name: 'crest', at, join: 0.03, carry };
}
