/**
 * The bear (P-056): what of the shape *björnhamn* is the bear's alone. A broad skull with a dished
 * face, a square muzzle, small round ears set wide, small eyes, and a mouth a little open on its
 * teeth; a brown bear's in its bones, whatever its coat. In meters, in the shape's stand.
 */
import type { V3 } from '../vec';
import { cross, dot } from '../vec';
import { chain, egg, limb, rope } from '../troll/sdf';
import type { Form } from '../troll/sdf';
import type { Stand } from '../troll/stand';
import { unit } from '../troll/strand';
import { on } from './body';

export interface HeadMarks {
  /** The middle of the skull; what follows is measured from it. */
  head: V3;
  /** The left eye's middle and its radius. */
  eye: V3;
  eyeRadius: number;
  nose: V3;
  /** Where the lips part, in the middle, and the left corner of the mouth. */
  lips: V3;
  corner: V3;
  ear: V3;
}

/** How much larger the head is than the measures below, which are those of a real bear's skull. */
const GROWN = 1.14;

export function bearMarks(s: Stand): HeadMarks {
  const [, hy, hz] = s.joint('Head');
  const m = drawnMarks(s);
  const big = (p: V3): V3 => [p[0] * GROWN, hy + GROWN * (p[1] - hy), hz + GROWN * (p[2] - hz)];
  return {
    head: big(m.head),
    eye: big(m.eye),
    eyeRadius: m.eyeRadius * GROWN,
    nose: big(m.nose),
    lips: big(m.lips),
    corner: big(m.corner),
    ear: big(m.ear),
  };
}

function drawnMarks(s: Stand): HeadMarks {
  const [, hy, hz] = s.joint('Head');
  const head: V3 = [0, hy + 0.045, hz + 0.125];
  const h = (x: number, y: number, z: number): V3 => [x, head[1] + y, head[2] + z];
  return {
    head,
    eye: h(0.079, 0.036, 0.142),
    eyeRadius: 0.0158,
    nose: h(0, -0.012, 0.335),
    lips: h(0, -0.094, 0.3),
    corner: h(0.083, -0.083, 0.135),
    ear: h(0.137, 0.128, -0.045),
  };
}

export function bearForms(s: Stand): Form[] {
  const m = drawnMarks(s);
  const [, hy, hz] = m.head;
  const h = (x: number, y: number, z: number): V3 => [x, hy + y, hz + z];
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

  // ---- The skull: broad between the ears, full in the cheeks, low in the brow ----
  add('head', egg(h(0, 0.028, -0.025), [0.172, 0.138, 0.19]), 0.1);
  add('head', egg(h(0, -0.055, 0.02), [0.178, 0.125, 0.15]), 0.08);
  for (const x of [1, -1]) {
    add('head', egg(h(0.105 * x, -0.045, 0.045), [0.082, 0.09, 0.1]), 0.05);
    add('brow', limb(h(0.04 * x, 0.07, 0.136), 0.036, h(0.118 * x, 0.076, 0.088), 0.038), 0.05);
  }
  // ---- The muzzle: a square block with a dish before the brow ----
  add('muzzle', limb(h(0, 0.0, 0.12), 0.085, h(0, -0.024, 0.262), 0.066), 0.05);
  for (const x of [1, -1])
    add('muzzle', limb(h(0.036 * x, -0.045, 0.14), 0.06, h(0.033 * x, -0.055, 0.278), 0.047), 0.03);
  // The lower jaw hangs a little open.
  add('jaw', limb(h(0, -0.122, 0.08), 0.076, h(0, -0.142, 0.236), 0.043), 0.035);
  add('mouth', chain(rope(gape(h), 3)), -0.012);
  // ---- Nose, eyes ----
  add('nose', egg(m.nose, [0.046, 0.033, 0.026]), 0.01);
  add('nose', egg(h(0, -0.043, 0.33), [0.013, 0.024, 0.014]), 0.012);
  for (const x of [1, -1]) {
    add('nostril', egg(h(0.02 * x, -0.013, 0.355), [0.0095, 0.0085, 0.012]), -0.008);
    const [ex, ey, ez] = m.eye;
    add('socket', egg([x * ex, ey, ez + 0.012], [0.024, 0.0135, 0.024]), -0.02);
    add(
      'lid',
      limb(
        [x * (ex - 0.02), ey + 0.017, ez + 0.012],
        0.009,
        [x * (ex + 0.02), ey + 0.017, ez - 0.004],
        0.009,
      ),
      0.012,
    );
    add(
      'lid',
      limb(
        [x * (ex - 0.018), ey - 0.017, ez + 0.012],
        0.007,
        [x * (ex + 0.018), ey - 0.015, ez - 0.002],
        0.007,
      ),
      0.012,
    );
  }
  // ---- Ears: round cups, set wide and turned a little out ----
  for (const x of [1, -1]) {
    const f = unit([0.34 * x, 0.02, 0.94]);
    const up0: V3 = [0.42 * x, 0.9, -0.1];
    const d = dot(up0, f);
    const u = unit([up0[0] - d * f[0], up0[1] - d * f[1], up0[2] - d * f[2]]);
    const v = cross(u, f);
    const turn = [v, u, f] as const;
    const at = (up: number, front = 0): V3 => [
      x * m.ear[0] + up * u[0] + front * f[0],
      m.ear[1] + up * u[1] + front * f[1],
      m.ear[2] + up * u[2] + front * f[2],
    ];
    add('ear', egg(at(0.012), [0.055, 0.053, 0.026], turn), 0.03);
    add('earCup', egg(at(0.016, 0.024), [0.034, 0.034, 0.019], turn), -0.012);
  }
  return out;
}

/** The gap between the lips, from corner to corner, with its depth. */
function gape(h: (x: number, y: number, z: number) => V3): [number, number, number, number][] {
  const points: [number, number, number, number][] = [
    [-0.084, -0.083, 0.135, 0.007],
    [-0.076, -0.09, 0.165, 0.01],
    [-0.055, -0.1, 0.23, 0.0125],
    [-0.028, -0.106, 0.275, 0.014],
    [0, -0.107, 0.285, 0.0145],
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
  const m = bearMarks(s);
  const line = rope(
    gape((x, y, z) => [GROWN * x, m.head[1] + GROWN * y, m.head[2] + GROWN * z]),
    6,
  );
  return (t) => {
    const i = ((t + 1) / 2) * (line.length - 1);
    const a = line[Math.floor(i)];
    const b = line[Math.min(line.length - 1, Math.floor(i) + 1)];
    const k = i - Math.floor(i);
    return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  };
}
