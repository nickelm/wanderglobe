/** The troll's kilt (P-051): one old hide, a rope, and no tailor. It is always worn. */
import type { V3 } from '../vec';
import type { Painter } from './bake';
import { trollMarks } from './body';
import { cloud, noise } from './noise';
import { chain, clamp01, mix, smooth } from './sdf';
import type { Carry, Form } from './sdf';
import type { Stand } from './stand';

/** Its top and its ragged hem at a place round the hips, over the pelvis (m). */
const top = (z: number) => 0.13 - 0.16 * smooth(-0.1, 0.4, z);
function hem(x: number, z: number): number {
  const a = Math.atan2(x, z);
  const wide = noise(3 * Math.cos(a) + 9, 3 * Math.sin(a), 0, 7);
  const torn = Math.abs(((a * 3.2 + 2 * wide + 20) % 1) - 0.5) * 2;
  return -0.55 + 0.13 * wide + 0.09 * torn;
}

/** How far outside the skirt's fall a point is (m, about), under 0 within it. */
export function kiltSide(s: Stand): (x: number, y: number, z: number) => number {
  const [, py, pz] = trollMarks(s).hip;
  return (x, y, zz) => {
    const [h, z] = [y - py, zz - pz - 0.03];
    const t = clamp01((0.13 - h) / 0.65);
    const a = Math.atan2(x, z);
    const fold = Math.sin(a * 9 + 2 * Math.sin(a * 2)) * 0.02 * t;
    const [rx, rz] = [mix(0.47, 0.545, t) + fold, mix(0.425, 0.475, t) + fold];
    return (Math.hypot(x / rx, z / rz) - 1) * 0.42;
  };
}

export function kiltForms(s: Stand): Form[] {
  const [, py, pz] = trollMarks(s).hip;
  // The hide stands as far before the thighs as the belly does. Hung on them it would fly up
  // with a knee, and on the pelvis alone let the knee through. So the front goes partly with
  // the thighs, which lifts it, and a little with the calves, which pushes it out before the knee
  // and lets it hang there; each leg takes the other half along. The seat stays behind.
  const carry: Carry = (x, y, z) => {
    const front = smooth(pz - 0.2, pz + 0.15, z);
    const t = mix(0.1, 0.4, front) * smooth(py + 0.2, py - 0.05, y);
    const c = 0.25 * front * smooth(py + 0.15, py - 0.1, y);
    const l = smooth(-0.3, 0.3, x);
    return [
      ['pelvis', 1 - t - c],
      ['thigh_l', t * l],
      ['thigh_r', t * (1 - l)],
      ['calf_l', c * l],
      ['calf_r', c * (1 - l)],
    ];
  };
  const side = kiltSide(s);
  const skirt = (x: number, y: number, zz: number) => {
    const [h, z] = [y - py, zz - pz - 0.03];
    const out = side(x, y, zz);
    // Torn at the edge only: what fills it is one lining, a little higher.
    const low = mix(-0.4, hem(x, z), smooth(-0.07, -0.02, out));
    return Math.max(out, 0.9 * (h - top(z)), 0.5 * (low - h)) - 0.01;
  };
  const ring = Array.from({ length: 25 }, (_, i) => {
    const a = (i / 24) * 2 * Math.PI;
    const [x, z] = [0.485 * Math.sin(a), 0.44 * Math.cos(a)];
    return [x, py + top(z) - 0.035, pz + 0.03 + z, 0.03] as const;
  });
  const knot: V3 = [0.33, py + 0.0, pz + 0.37];
  return [
    { name: 'hide', at: skirt, join: 0.01, carry },
    { name: 'rope', at: chain(ring), join: 0.012, carry },
    {
      name: 'rope',
      at: chain([
        [...knot, 0.05],
        [knot[0] + 0.03, knot[1] - 0.12, knot[2] + 0.03, 0.026],
        [knot[0] + 0.02, knot[1] - 0.27, knot[2] + 0.04, 0.03],
      ]),
      join: 0.012,
      carry,
    },
  ];
}

export function kiltPaint(s: Stand): Painter {
  const [, py, pz] = trollMarks(s).hip;
  const side = kiltSide(s);
  return ([x, y, z], n, share) => {
    const rope = smooth(0.4, 0.7, share('rope'));
    const h = y - py;
    const a = Math.atan2(x, z - pz);
    // Its lining is the hide's bare side, seen when it sits or falls: a dark one is a hole.
    // The end of its fall is dirty.
    const inside = smooth(-0.03, -0.06, side(x, y, z));
    const low = smooth(0.12, 0.0, h - hem(x, z - pz - 0.03));
    // Hair of the hide, down its fall; bare and stained in patches.
    const hair = cloud(a * 26, y * 6, 0, 201, 2);
    const patch = smooth(0.5, 0.62, cloud(x * 5, y * 5, z * 5, 211, 2));
    let tone = 0.46 + 0.2 * (hair - 0.5) + 0.1 * (patch - 0.5) - 0.08 * low + 0.05 * n[1];
    let height = 0.004 * hair;
    // Seams where it was sewn together from three.
    const seam = Math.min(
      ...[-1.9, 0.75, 2.6].map((c) => Math.abs(a - c - 0.15 * Math.sin(y * 9))),
    );
    const stitch =
      smooth(0.03, 0.02, seam) * smooth(0.3, 0.45, Math.abs(((((y * 14) % 1) + 1) % 1) - 0.5) * 2);
    tone -= 0.16 * smooth(0.02, 0.006, seam);
    height -= 0.004 * smooth(0.02, 0.006, seam);
    tone += 0.1 * stitch;
    const twist = Math.abs(((((a * 14 + y * 30) % 1) + 1) % 1) - 0.5) * 2;
    tone = mix(tone, 0.42 + 0.24 * twist, rope);
    height = mix(height, 0.008 * twist, rope);
    tone = mix(tone, 0.45 + 0.12 * (patch - 0.5), inside);
    const g = Math.max(rope, 0.85 * low * (1 - inside), stitch * (1 - inside));
    return { tone, g, b: stitch * (1 - inside), height, light: 0.85 * inside };
  };
}
