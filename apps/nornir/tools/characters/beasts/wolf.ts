/**
 * The wolf (P-056): what of the shape *varghamn* is the wolf's alone. A lean body with a deep chest
 * over a narrow waist, slim shins and wrists, and a tail; a flat wedge of a skull with a long
 * muzzle, tall ears that stand up, and eyes set aslant. In meters, in the shape's stand.
 */
import type { V3 } from '../vec';
import { cross, dot } from '../vec';
import { chain, egg, limb, mix, rope } from '../troll/sdf';
import type { Field, Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { unit } from '../troll/strand';
import type { HeadMarks } from './bear';
import { beastBody, on } from './body';
import type { BeastBody, Build } from './body';

const LEAN: Build = {
  trunk: [
    { up: 0.0, fore: -0.02, r: [0.205, 0.17, 0.185], join: 0.09 },
    { up: 0.23, fore: 0, r: [0.19, 0.29, 0.175], join: 0.13 },
    { up: 0.52, fore: 0.05, r: [0.27, 0.27, 0.25], join: 0.12 },
    { up: 0.49, fore: 0.15, r: [0.13, 0.22, 0.13], join: 0.14 },
    { up: 0.66, fore: -0.08, r: [0.25, 0.17, 0.19], join: 0.12 },
  ],
  neck: [0.2, 0.15],
  shoulder: 0.13,
  arm: [0.13, 0.108, 0.084, 0.098, 0.062],
  elbow: [0.05, 0.05, 0.055],
  palm: [0.1, 0.05, 0.088],
  web: 0.041,
  fingers: [0.033, 0.034, 0.033, 0.03],
  thumb: [0.036, 0.032, 0.029, 0.026],
  leg: [0.132, 0.092, 0.086, 0.088, 0.06],
  knee: [0.066, 0.075, 0.062],
  heel: [0.07, 0.085, 0.095],
  foot: [0.088, 0.072, 0.155],
  toes: [0.044, 0.049, 0.049, 0.044],
  inner: -0.067,
  apart: 0.05,
  claws: { finger: 0.066, thumb: 0.052, toe: 0.058, thick: 0.0115 },
};

/** The tail's middle line, from its root on the hips to its tip, with its radius. */
export function tailLine(b: Pick<BeastBody, 'hip'>): [number, number, number, number][] {
  const [, py, pz] = b.hip;
  return rope(
    [
      [0, py + 0.04, pz - 0.1, 0.055],
      [0, py + 0.03, pz - 0.24, 0.052],
      [0, py - 0.09, pz - 0.36, 0.062],
      [0, py - 0.27, pz - 0.43, 0.076],
      [0, py - 0.46, pz - 0.46, 0.07],
      [0, py - 0.62, pz - 0.47, 0.028],
    ],
    4,
  );
}

export function wolfBody(s: Stand): BeastBody {
  const b = beastBody(s, LEAN);
  for (const side of ['l', 'r'] as const) {
    const j = (n: string) => s.joint(`${n}_${side}`);
    const [hip, knee, ankle, ball] = [j('thigh'), j('calf'), j('foot'), j('ball')];
    const x = Math.sign(hip[0]);
    // Haunches: the thigh's bulk lies behind and outside, high up.
    b.forms.push({
      name: 'leg',
      at: limb(
        [hip[0] + 0.03 * x, hip[1] - 0.06, hip[2] - 0.045],
        0.112,
        [hip[0] + 0.015 * x, mix(hip[1], knee[1], 0.62), hip[2] - 0.02],
        0.078,
      ),
      join: 0.06,
      carry: on(`thigh_${side}`),
    });
    // The calf is high and short, and the heel's sinew runs down behind the ankle.
    b.forms.push({
      name: 'leg',
      at: limb(
        [knee[0], mix(knee[1], ankle[1], 0.22), knee[2] - 0.045],
        0.066,
        [ankle[0], mix(knee[1], ankle[1], 0.95), ankle[2] - 0.045],
        0.03,
      ),
      join: 0.05,
      carry: on(`calf_${side}`),
    });
    // The instep comes down steeply on a short paw.
    b.forms.push({
      name: 'foot',
      at: limb(
        [ankle[0], ankle[1] + 0.03, ankle[2] + 0.01],
        0.058,
        [ball[0], ball[1] + 0.035, ball[2] - 0.01],
        0.055,
      ),
      join: 0.05,
      carry: on(`foot_${side}`),
      side: x,
    });
  }
  b.forms.push({ name: 'tail', at: chain(tailLine(b)), join: 0.07, carry: on('pelvis') });
  return b;
}

// ---- The head ----

/** How much larger the head is than the measures below. */
const GROWN = 1.06;

/** What is measured from the middle of the skull, in the measures before they are grown. */
function drawn(s: Stand) {
  const [, hy, hz] = s.joint('Head');
  const head: V3 = [0, hy + 0.055, hz + 0.1];
  const h = (x: number, y: number, z: number): V3 => [x, head[1] + y, head[2] + z];
  return {
    head,
    h,
    eye: h(0.0635, 0.03, 0.115),
    nose: h(0, -0.01, 0.324),
    ear: h(0.077, 0.092, -0.05),
  };
}

export function wolfMarks(s: Stand): HeadMarks {
  const [, hy, hz] = s.joint('Head');
  const m = drawn(s);
  const big = (p: V3): V3 => [p[0] * GROWN, hy + GROWN * (p[1] - hy), hz + GROWN * (p[2] - hz)];
  return {
    head: big(m.head),
    eye: big(m.eye),
    eyeRadius: 0.0155 * GROWN,
    nose: big(m.nose),
    ear: big(m.ear),
  };
}

/** How high an ear stands over its root (m), before it is grown. */
const EAR = 0.172;
/** The left ear's axes: out along its edge, up to its tip, and the way its cup looks. */
export function earAxes(x: number): readonly [V3, V3, V3] {
  const f = unit([0.5 * x, 0.05, 0.86]);
  const up0: V3 = [0.3 * x, 0.95, -0.1];
  const d = dot(up0, f);
  const u = unit([up0[0] - d * f[0], up0[1] - d * f[1], up0[2] - d * f[2]]);
  return [cross(u, f), u, f];
}

/** A leaf that stands on `root`: `wide` at its broadest, a fifth of the way up, and pointed. */
export function leaf(
  root: V3,
  [v, u, f]: readonly [V3, V3, V3],
  wide: number,
  high: number,
  thick: number,
): Field {
  // Limbs in a space where it is as thick as it is wide.
  const flat = wide / thick;
  const parts = [
    [0, 0.82],
    [0.2, 1],
    [0.45, 0.83],
    [0.72, 0.5],
    [0.96, 0.22],
  ].map(([t, w]) => [t * high, w * wide] as const);
  const limbs = parts
    .slice(1)
    .map(([y, r], i) => limb([0, parts[i][0], 0], parts[i][1], [0, y, 0], r));
  return (x, y, z) => {
    const p: V3 = [x - root[0], y - root[1], z - root[2]];
    const [a, b, c] = [dot(p, v), dot(p, u), dot(p, f) * flat];
    let d = Infinity;
    for (const l of limbs) d = Math.min(d, l(a, b, c));
    // Back out of that space: a step across the leaf is `flat` times as long in it.
    const past = b - Math.max(0, Math.min(high, b));
    const steep = Math.hypot(a, past, flat * c) / (Math.hypot(a, past, c) || 1);
    return d / Math.max(1, steep);
  };
}

export function wolfForms(s: Stand): Form[] {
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

  // ---- The skull: a wedge, flat over the brow, narrowing from the cheeks to the muzzle ----
  add('head', egg(h(0, 0.02, -0.04), [0.118, 0.105, 0.155]), 0.09);
  add('head', egg(h(0, -0.045, -0.02), [0.112, 0.09, 0.13]), 0.07);
  for (const x of [1, -1]) {
    add('head', egg(h(0.074 * x, -0.038, 0.032), [0.052, 0.066, 0.09]), 0.05);
    // The brow slants up and out over the eye.
    add('brow', limb(h(0.024 * x, 0.05, 0.112), 0.022, h(0.08 * x, 0.064, 0.05), 0.024), 0.055);
  }
  // ---- The muzzle: long, and deep to its end, a step below the brow ----
  add('muzzle', limb(h(0, -0.006, 0.1), 0.058, h(0, -0.02, 0.275), 0.047), 0.045);
  for (const x of [1, -1])
    add('muzzle', limb(h(0.036 * x, -0.03, 0.1), 0.046, h(0.022 * x, -0.042, 0.28), 0.034), 0.03);
  // The lower jaw hangs a little open, and ends just behind the upper lip.
  add('jaw', limb(h(0, -0.1, 0.04), 0.056, h(0, -0.122, 0.262), 0.036), 0.03);
  add('mouth', chain(rope(gape(h), 3)), -0.01);
  // ---- Nose, eyes ----
  add('nose', egg(m.nose, [0.031, 0.025, 0.022]), 0.008);
  add('nose', egg(h(0, -0.036, 0.314), [0.009, 0.016, 0.011]), 0.01);
  for (const x of [1, -1]) {
    add('nostril', egg(h(0.013 * x, -0.01, 0.3405), [0.0068, 0.0062, 0.009]), -0.006);
    const [ex, ey, ez] = m.eye;
    // Its corners: the inner one low and in front, the outer one high.
    const long = unit([0.8 * x, 0.38, -0.46]);
    const look = unit([0.5 * x, 0.08, 0.86]);
    const up = unit(cross(look, long).map((v) => v * x) as unknown as V3);
    const at = (a: number, b: number, c: number): V3 =>
      [0, 1, 2].map(
        (k) => [x * ex, ey, ez][k] + a * long[k] + b * up[k] + c * look[k],
      ) as unknown as V3;
    add('socket', egg(at(0, 0, 0.012), [0.024, 0.0125, 0.022], [long, up, look]), -0.014);
    const lid = (y: number, r: number) =>
      chain(
        rope(
          [
            [...at(-0.024, 0.2 * y, -0.003), 0.7 * r],
            [...at(-0.004, y, 0.0125), r],
            [...at(0.024, 0.45 * y, -0.006), 0.7 * r],
          ],
          4,
        ),
      );
    add('lid', lid(0.0165, 0.0062), 0.01);
    add('lid', lid(-0.0148, 0.0058), 0.01);
  }
  // ---- Ears: tall leaves that stand up, turned a little out ----
  for (const x of [1, -1]) {
    const turn = earAxes(x);
    const [, u, f] = turn;
    const at = (up: number, front: number): V3 =>
      [0, 1, 2].map(
        (k) => [x * m.ear[0], m.ear[1], m.ear[2]][k] + up * u[k] + front * f[k],
      ) as unknown as V3;
    add('ear', leaf(at(-0.02, 0), turn, 0.06, EAR, 0.02), 0.03);
    add('earCup', leaf(at(0.012, 0.017), turn, 0.042, EAR - 0.045, 0.0145), -0.008);
  }
  return out;
}

/** The gap between the lips, from corner to corner, with its depth. */
function gape(h: (x: number, y: number, z: number) => V3): [number, number, number, number][] {
  const points: [number, number, number, number][] = [
    [-0.066, -0.066, 0.09, 0.005],
    [-0.061, -0.073, 0.125, 0.008],
    [-0.053, -0.08, 0.185, 0.011],
    [-0.042, -0.084, 0.25, 0.0125],
    [-0.022, -0.086, 0.297, 0.0125],
    [0, -0.086, 0.309, 0.0125],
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
export function lipLine(s: Stand): (t: number) => V3 {
  const m = wolfMarks(s);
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
