/**
 * What is held stays out of the legs and the hips (P-051): the clips are made on the plain body
 * and end a blow at the hip, so a long blade or a staff crosses a thigh on another body, and in a
 * spell cast with it. A thing in a hand is turned about its grip, or about the middle between two
 * hands on one haft, until the points on it are clear of the limbs: the thighs, the calves, the
 * hips and the waist, each a rounded cone that goes with its bone.
 *
 * The turn a pose asks for is worked out from the pose alone and bounded: a thing that only grazes
 * a limb leaves it the short way, one that lies deep in it always leaves it outward, to that
 * limb's side, and between the two the ways are blended. A clip that swings a staff right through
 * a thigh still asks for one side and, two frames later, for the other, so the turn goes toward
 * what is asked at no more than `rate`, and the staff crosses the leg in a few frames instead of
 * leaping over it.
 * It allocates nothing after `limbsOf`.
 */
import { DEG } from '@nickelm/wanderglobe/core';
import type { Rig } from '../../game/animation';
import { HANGS } from './plan';
import type { BuiltLevel, MeshPiece } from './plan';

export const BODY_CLEARANCE = {
  /** The most a thing is turned (rad). A tool may set it to 0 to see the clips as they are. */
  most: 15 * DEG,
  /** How fast the turn changes at most (rad/s). */
  rate: 480 * DEG,
  /** How far two hands on one haft may be taken off it by the turn, each (m). */
  slack: 0.025,
  /** The off hand is on the haft within the first distance of its line and off it at the second (m). */
  onHaft: [0.06, 0.13],
  /** How far off a limb's surface the points are kept (m). */
  room: 0.01,
  /** A point this close to the grip is not moved by a turn, and at the second it is in full (m). */
  lever: [0.1, 0.22],
  /**
   * Where in a limb a point lies deep, as its distance from the limb's middle over the limb's
   * thickness: below the first number it leaves to the limb's side, above the second the short
   * way.
   */
  deep: [0.15, 0.5],
  /** The share of a limb's vertices within its thickness. */
  within: 0.95,
  /** A limb led by fewer vertices than this takes its thickness from its length. */
  few: 12,
  /** How often the turn is mended in one frame. */
  turns: 4,
  /** A point of the thing to a cell of this size (m), in larger cells where that gives more than so many. */
  cell: 0.05,
  points: 48,
};

/** The limbs a held thing is kept out of, in the bind pose. */
export interface Limbs {
  readonly count: number;
  /** The bone each goes with. */
  readonly bone: Int16Array;
  /** Its two ends (m), six a limb. */
  readonly ends: Float32Array;
  /** Its thickness at each end (m), two a limb; 0 and 0 for one that is not there. */
  readonly radius: Float32Array;
  /** A unit vector across it, three a limb: what the bone's stretch makes of it scales the thickness. */
  readonly across: Float32Array;
  /**
   * The way out of its depth, three a limb: shares of the body's left, of its forward, and of the
   * side of the limb that the grip is on.
   */
  readonly out: Float32Array;
  /** The bone whose turn says where left and forward are. */
  readonly pelvis: number;
}

/** What a limb is as thick as, of its length, where too little of the mesh says it. */
const PLAIN = { thigh: [0.19, 0.17], calf: [0.19, 0.1] } as const;
/**
 * Deep in a leg the way out is to the leg's own side: forward of a thigh the calf is often in the
 * way. Deep in the hips or the waist it is to the side the hand is on, and forward only where the
 * hand is before their middle.
 */
const OUT_OF_LEG = [1, 0, 0] as const;
const OUT_OF_HIPS = [0, 0.3, 1] as const;

/**
 * The limbs of a built character: both thighs, both calves, the hips and the waist. A leg is as
 * thick at each end as nearly all of the vertices its bone leads lie from its line in that half.
 * The hips and the waist lie across the body, each through the middle of what its bone leads.
 * What hangs (a robe's skirt) does not count on a leg, nor does what is rigid (a pouch) or swings
 * (a cloak) anywhere, nor what is further from a limb's line than the limb is long (a tail).
 */
export function limbsOf(level: BuiltLevel, rig: Rig, pieces: readonly MeshPiece[]): Limbs {
  const T = BODY_CLEARANCE;
  const r = rig.role;
  const legs = [
    [r.thighL, r.calfL, 1, PLAIN.thigh],
    [r.calfL, r.footL, 1, PLAIN.calf],
    [r.thighR, r.calfR, -1, PLAIN.thigh],
    [r.calfR, r.footR, -1, PLAIN.calf],
  ] as const;
  const girths = [r.pelvis, r.spine1];
  const count = legs.length + girths.length;
  const limbs: Limbs = {
    count,
    bone: new Int16Array(count),
    ends: new Float32Array(count * 6),
    radius: new Float32Array(count * 2),
    across: new Float32Array(count * 3),
    out: new Float32Array(count * 3),
    pelvis: r.pelvis,
  };
  const joint = (bone: number) => jointOf(rig.inverseBind, bone * 16);
  const hipL = joint(r.thighL);
  const hipR = joint(r.thighR);
  const wide = Math.hypot(hipL[0] - hipR[0], hipL[1] - hipR[1], hipL[2] - hipR[2]);
  const across = [0, 1, 2].map((k) => (hipL[k] - hipR[k]) / wide);
  const e = limbs.ends;
  const of = new Int8Array(rig.count).fill(-1);
  legs.forEach(([bone, next, side], i) => {
    of[bone] = i;
    limbs.bone[i] = bone;
    e.set([...joint(bone), ...joint(next)], i * 6);
    limbs.out.set([side * OUT_OF_LEG[0], OUT_OF_LEG[1], OUT_OF_LEG[2]], i * 3);
  });
  girths.forEach((bone, g) => {
    const i = legs.length + g;
    // At first as wide as the hips' joints lie apart, about the bone's own.
    const mid = bone === r.pelvis ? hipL.map((v, k) => (v + hipR[k]) / 2) : joint(bone);
    of[bone] = i;
    limbs.bone[i] = bone;
    for (let k = 0; k < 3; k++) {
      e[i * 6 + k] = mid[k] + (across[k] * wide) / 2;
      e[i * 6 + 3 + k] = mid[k] - (across[k] * wide) / 2;
    }
    limbs.out.set(OUT_OF_HIPS, i * 3);
  });

  // How far each vertex lies from the line of the leg that leads it, by the half it lies in,
  // and the vertices of the hips and the waist themselves.
  const far: number[][] = Array.from({ length: count * 2 }, () => []);
  const round: number[][] = Array.from({ length: count }, () => []);
  const { position: p, joints, weights, piece } = level;
  for (let v = 0; v * 4 < joints.length; v++) {
    let best = v * 4;
    for (let k = best + 1; k < v * 4 + 4; k++) if (weights[k] > weights[best]) best = k;
    const i = joints[best] < rig.count ? of[joints[best]] : -1;
    if (i < 0) continue;
    const from = pieces[piece[v * 4]];
    if (!from || from.rigid || from.swing !== undefined) continue;
    if (i < legs.length && from.rank >= HANGS) continue;
    const o = i * 6;
    const [ax, ay, az] = [e[o + 3] - e[o], e[o + 4] - e[o + 1], e[o + 5] - e[o + 2]];
    const [x, y, z] = [p[v * 3] - e[o], p[v * 3 + 1] - e[o + 1], p[v * 3 + 2] - e[o + 2]];
    const long = ax * ax + ay * ay + az * az;
    const t = Math.min(1, Math.max(0, (x * ax + y * ay + z * az) / long));
    const d = Math.hypot(x - t * ax, y - t * ay, z - t * az);
    if (d * d > long) continue;
    if (i < legs.length) far[i * 2 + (t < 0.5 ? 0 : 1)].push(d);
    else round[i].push(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]);
  }
  const most = (d: number[]) => d.sort((a, b) => a - b)[Math.floor((d.length - 1) * T.within)];
  legs.forEach(([, , , plain], i) => {
    const o = i * 6;
    const axis = [e[o + 3] - e[o], e[o + 4] - e[o + 1], e[o + 5] - e[o + 2]];
    const long = Math.hypot(...axis);
    for (let half = 0; half < 2; half++) {
      const d = far[i * 2 + half];
      limbs.radius[i * 2 + half] = d.length < T.few ? plain[half] * long : most(d);
    }
    limbs.across.set(acrossOf(axis), i * 3);
  });
  for (let i = legs.length; i < count; i++) {
    const q = round[i];
    const n = q.length / 3;
    if (n < T.few) continue;
    const mid = [0, 1, 2].map((k) => {
      let sum = 0;
      for (let v = 0; v < n; v++) sum += q[v * 3 + k];
      return sum / n;
    });
    const along: number[] = [];
    const off: number[] = [];
    for (let v = 0; v < n; v++) {
      const d = [0, 1, 2].map((k) => q[v * 3 + k] - mid[k]);
      const a = d[0] * across[0] + d[1] * across[1] + d[2] * across[2];
      along.push(Math.abs(a));
      off.push(Math.hypot(d[0] - a * across[0], d[1] - a * across[1], d[2] - a * across[2]));
    }
    const thick = most(off);
    // A trunk is a box more than a ball: the round ends begin a little inside its sides.
    const half = Math.max(0.01, most(along) - 0.7 * thick);
    for (let k = 0; k < 3; k++) {
      e[i * 6 + k] = mid[k] + half * across[k];
      e[i * 6 + 3 + k] = mid[k] - half * across[k];
    }
    limbs.radius[i * 2] = limbs.radius[i * 2 + 1] = thick;
    limbs.across.set(acrossOf(across), i * 3);
  }
  return limbs;
}

/** Where a bone's joint lies in the bind pose: what its inverse bind matrix takes to the origin. */
function jointOf(m: Float32Array, o: number): number[] {
  const [a, b, c, d, e, f, g, h, i] = [0, 1, 2, 4, 5, 6, 8, 9, 10].map((k) => m[o + k]);
  const [x, y, z] = [-m[o + 12], -m[o + 13], -m[o + 14]];
  const det = a * (e * i - f * h) - d * (b * i - c * h) + g * (b * f - c * e);
  return [
    (x * (e * i - f * h) - d * (y * i - z * h) + g * (y * f - z * e)) / det,
    (a * (y * i - z * h) - x * (b * i - c * h) + g * (b * z - c * y)) / det,
    (a * (e * z - f * y) - d * (b * z - c * y) + x * (b * f - c * e)) / det,
  ];
}

/** A unit vector across a line. */
function acrossOf(axis: readonly number[]): number[] {
  // Across the line and the axis it runs least along.
  const least = [0, 1, 2].reduce((b, k) => (Math.abs(axis[k]) < Math.abs(axis[b]) ? k : b), 0);
  const w = [0, 1, 2].map((k) => (k === least ? 1 : 0));
  const c = [
    axis[1] * w[2] - axis[2] * w[1],
    axis[2] * w[0] - axis[0] * w[2],
    axis[0] * w[1] - axis[1] * w[0],
  ];
  const l = Math.hypot(...c);
  return c.map((v) => v / l);
}

/**
 * Points on the thing that the palette's `entry` carries, in its own frame: its vertices and more
 * along its edges, one to a cell, since a plain shaft has vertices at its two ends alone. Those
 * that a turn about the grip does not move are left out, and the furthest comes first.
 */
export function pointsOf(level: BuiltLevel, entry: number): Float32Array {
  const T = BODY_CLEARANCE;
  const { position: p, joints, weights, index } = level;
  const far = (o: number[], i: number) => Math.hypot(o[i], o[i + 1], o[i + 2]);
  for (let cell = T.cell; ; cell *= 1.25) {
    const seen = new Set<number>();
    const out: number[] = [];
    for (let t = 0; t < index.length; t += 3) {
      const v = index[t];
      if (joints[v * 4] !== entry || weights[v * 4] !== 255) continue;
      for (let e = 0; e < 3; e++) {
        const a = index[t + e] * 3;
        const b = index[t + ((e + 1) % 3)] * 3;
        const [dx, dy, dz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
        const n = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / cell));
        for (let i = 0; i < n; i++) {
          const q = [p[a] + (dx * i) / n, p[a + 1] + (dy * i) / n, p[a + 2] + (dz * i) / n];
          const [x, y, z] = q.map((c) => Math.round(c / cell) + 512);
          const key = (x * 1024 + y) * 1024 + z;
          if (seen.has(key) || Math.hypot(q[0], q[1], q[2]) < T.lever[0]) continue;
          seen.add(key);
          out.push(q[0], q[1], q[2]);
        }
      }
    }
    if (out.length > T.points * 3) continue;
    let first = 0;
    for (let i = 3; i < out.length; i += 3) if (far(out, i) > far(out, first)) first = i;
    for (let k = 0; k < 3 && out.length > 0; k++)
      [out[k], out[first + k]] = [out[first + k], out[k]];
    return Float32Array.from(out);
  }
}

const smooth = (lo: number, hi: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/**
 * The limbs within reach as the pose has them, eight numbers each: where the line begins, the way
 * to its other end, that way's length squared, and the thickness at the beginning.
 */
let posed = new Float32Array(0);
/** And how much thicker each is at its other end, and which limb it is. */
let grows = new Float32Array(0);
let which = new Int8Array(0);
/** The body's left and its forward. */
const left = [1, 0, 0];
const fore = [0, 0, 1];
const pivot = [0, 0, 0];
/** The thing's matrix as the pose has it, and the turn the pose asks for (rad, along its axis). */
const hung = new Float32Array(16);
const wish = [0, 0, 0];

/** Turns the matrix at `o` of `m` by `angle` about an axis through the pivot. */
function turnAt(m: Float32Array, o: number, ax: number, ay: number, az: number, angle: number) {
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  m[o + 12] -= pivot[0];
  m[o + 13] -= pivot[1];
  m[o + 14] -= pivot[2];
  for (let c = o; c < o + 16; c += 4) {
    const vx = m[c];
    const vy = m[c + 1];
    const vz = m[c + 2];
    const dot = (ax * vx + ay * vy + az * vz) * (1 - cos);
    m[c] = vx * cos + (ay * vz - az * vy) * sin + ax * dot;
    m[c + 1] = vy * cos + (az * vx - ax * vz) * sin + ay * dot;
    m[c + 2] = vz * cos + (ax * vy - ay * vx) * sin + az * dot;
  }
  m[o + 12] += pivot[0];
  m[o + 13] += pivot[1];
  m[o + 14] += pivot[2];
}

/**
 * Turns the thing whose matrix is at `o` of `palette` out of the limbs, about its grip. `points`
 * lie on it in its own frame (`pointsOf`), and `palette` holds the bones' skin matrices before
 * it. `other` is where the free hand closes (m, the model's space), or null where that hand is
 * full: on the thing's line, the turn goes about the middle between the hands. `last` is the turn
 * of the frame before (rad, along its axis, the model's space), and becomes this frame's; without
 * it the pose has the turn it asks for. `dt` is the time between the two (s). Returns how far it
 * turned (rad).
 */
export function clearOfBody(
  palette: Float32Array,
  o: number,
  points: Float32Array,
  limbs: Limbs,
  other: ArrayLike<number> | null = null,
  last: Float32Array | null = null,
  dt = Infinity,
): number {
  const T = BODY_CLEARANCE;
  const m = palette;
  if (points.length === 0 || T.most <= 0) {
    last?.fill(0);
    return 0;
  }
  wish[0] = wish[1] = wish[2] = 0;
  if (last) for (let k = 0; k < 16; k++) hung[k] = m[o + k];
  if (posed.length < limbs.count * 8) {
    posed = new Float32Array(limbs.count * 8);
    grows = new Float32Array(limbs.count);
    which = new Int8Array(limbs.count);
  }

  // The grip, and with two hands on one haft the middle between them.
  let most = T.most;
  pivot[0] = m[o + 12];
  pivot[1] = m[o + 13];
  pivot[2] = m[o + 14];
  // The thing's reach from its grip: its furthest point, in the model's space.
  const fx = m[o] * points[0] + m[o + 4] * points[1] + m[o + 8] * points[2];
  const fy = m[o + 1] * points[0] + m[o + 5] * points[1] + m[o + 9] * points[2];
  const fz = m[o + 2] * points[0] + m[o + 6] * points[1] + m[o + 10] * points[2];
  const reach = Math.sqrt(fx * fx + fy * fy + fz * fz);
  if (other) {
    const hx = other[0] - pivot[0];
    const hy = other[1] - pivot[1];
    const hz = other[2] - pivot[2];
    const along = (hx * fx + hy * fy + hz * fz) / reach;
    const off = Math.sqrt(Math.max(0, hx * hx + hy * hy + hz * hz - along * along));
    const half = 0.5 * along * (1 - smooth(T.onHaft[0], T.onHaft[1], off));
    pivot[0] += (half * fx) / reach;
    pivot[1] += (half * fy) / reach;
    pivot[2] += (half * fz) / reach;
    if (Math.abs(half) * most > T.slack) most = T.slack / Math.abs(half);
  }

  // The limbs as they are posed, those out of the thing's reach left out, and a box round them.
  let near = 0;
  let [x0, y0, z0, x1, y1, z1] = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (let i = 0; i < limbs.count; i++) {
    if (limbs.radius[i * 2] <= 0) continue;
    const b = limbs.bone[i] * 16;
    const e = i * 6;
    const q = near * 8;
    const [ax, ay, az] = [limbs.ends[e], limbs.ends[e + 1], limbs.ends[e + 2]];
    const [bx, by, bz] = [limbs.ends[e + 3], limbs.ends[e + 4], limbs.ends[e + 5]];
    const px = m[b] * ax + m[b + 4] * ay + m[b + 8] * az + m[b + 12];
    const py = m[b + 1] * ax + m[b + 5] * ay + m[b + 9] * az + m[b + 13];
    const pz = m[b + 2] * ax + m[b + 6] * ay + m[b + 10] * az + m[b + 14];
    const wx = m[b] * bx + m[b + 4] * by + m[b + 8] * bz + m[b + 12] - px;
    const wy = m[b + 1] * bx + m[b + 5] * by + m[b + 9] * bz + m[b + 13] - py;
    const wz = m[b + 2] * bx + m[b + 6] * by + m[b + 10] * bz + m[b + 14] - pz;
    const [cx, cy, cz] = [limbs.across[i * 3], limbs.across[i * 3 + 1], limbs.across[i * 3 + 2]];
    const sx = m[b] * cx + m[b + 4] * cy + m[b + 8] * cz;
    const sy = m[b + 1] * cx + m[b + 5] * cy + m[b + 9] * cz;
    const sz = m[b + 2] * cx + m[b + 6] * cy + m[b + 10] * cz;
    const scale = Math.sqrt(sx * sx + sy * sy + sz * sz);
    const r0 = limbs.radius[i * 2] * scale + T.room;
    const r1 = limbs.radius[i * 2 + 1] * scale + T.room;
    const r = Math.max(r0, r1);
    // From the pivot to the limb's middle, against the thing's reach and the limb's own.
    const long = wx * wx + wy * wy + wz * wz;
    const mx = px + wx / 2 - pivot[0];
    const my = py + wy / 2 - pivot[1];
    const mz = pz + wz / 2 - pivot[2];
    const round = reach + 0.5 * Math.sqrt(long) + r + T.onHaft[1];
    if (mx * mx + my * my + mz * mz > round * round) continue;
    posed[q] = px;
    posed[q + 1] = py;
    posed[q + 2] = pz;
    posed[q + 3] = wx;
    posed[q + 4] = wy;
    posed[q + 5] = wz;
    posed[q + 6] = long;
    posed[q + 7] = r0;
    grows[near] = r1 - r0;
    which[near] = i;
    near++;
    x0 = Math.min(x0, px, px + wx) - r;
    y0 = Math.min(y0, py, py + wy) - r;
    z0 = Math.min(z0, pz, pz + wz) - r;
    x1 = Math.max(x1, px, px + wx) + r;
    y1 = Math.max(y1, py, py + wy) + r;
    z1 = Math.max(z1, pz, pz + wz) + r;
  }
  let turned = 0;
  let faced = false;
  for (let again = 0; near > 0 && again < T.turns && turned < most - 1e-5; again++) {
    // Every point in a limb asks for a turn of its own; the deeper it lies, the more it counts.
    let [tx, ty, tz, weight] = [0, 0, 0, 0];
    for (let s = 0; s < points.length; s += 3) {
      const [sx, sy, sz] = [points[s], points[s + 1], points[s + 2]];
      const x = m[o] * sx + m[o + 4] * sy + m[o + 8] * sz + m[o + 12];
      if (x < x0 || x > x1) continue;
      const y = m[o + 1] * sx + m[o + 5] * sy + m[o + 9] * sz + m[o + 13];
      if (y < y0 || y > y1) continue;
      const z = m[o + 2] * sx + m[o + 6] * sy + m[o + 10] * sz + m[o + 14];
      if (z < z0 || z > z1) continue;
      for (let i = 0; i < near; i++) {
        const q = i * 8;
        const rx = x - posed[q];
        const ry = y - posed[q + 1];
        const rz = z - posed[q + 2];
        const along = (rx * posed[q + 3] + ry * posed[q + 4] + rz * posed[q + 5]) / posed[q + 6];
        const t = along < 0 ? 0 : along > 1 ? 1 : along;
        const dx = rx - t * posed[q + 3];
        const dy = ry - t * posed[q + 4];
        const dz = rz - t * posed[q + 5];
        const r = posed[q + 7] + grows[i] * t;
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r) continue;
        let wx = x - pivot[0];
        let wy = y - pivot[1];
        let wz = z - pivot[2];
        const lever = Math.sqrt(wx * wx + wy * wy + wz * wz);
        const moved = smooth(T.lever[0], T.lever[1], lever);
        if (moved <= 0) continue;
        if (!faced) {
          faced = true;
          const pb = limbs.pelvis * 16;
          const l = Math.hypot(m[pb], m[pb + 1], m[pb + 2]) || 1;
          const f = Math.hypot(m[pb + 8], m[pb + 9], m[pb + 10]) || 1;
          for (let k = 0; k < 3; k++) {
            left[k] = m[pb + k] / l;
            fore[k] = m[pb + 8 + k] / f;
          }
        }
        // The way out: the short way where it grazes, the limb's own where it lies deep.
        const d = Math.sqrt(d2);
        const g = smooth(T.deep[0], T.deep[1], d / r);
        const way = which[i] * 3;
        // Which side of the limb's middle the pivot is on, and no side close before it.
        const side =
          limbs.out[way + 2] === 0
            ? 0
            : ((pivot[0] - posed[q] - posed[q + 3] / 2) * left[0] +
                (pivot[1] - posed[q + 1] - posed[q + 4] / 2) * left[1] +
                (pivot[2] - posed[q + 2] - posed[q + 5] / 2) * left[2]) /
              r;
        let aside = limbs.out[way] + limbs.out[way + 2] * (side < -1 ? -1 : side > 1 ? 1 : side);
        let ahead = limbs.out[way + 1];
        const whole = (1 - g) / Math.sqrt(aside * aside + ahead * ahead);
        aside *= whole;
        ahead *= whole;
        const k = d > 1e-6 ? g / d : 0;
        let bx = k * dx + aside * left[0] + ahead * fore[0];
        let by = k * dy + aside * left[1] + ahead * fore[1];
        let bz = k * dz + aside * left[2] + ahead * fore[2];
        // Only across the way from the pivot to the point: a turn moves nothing along it.
        wx /= lever;
        wy /= lever;
        wz /= lever;
        const on = bx * wx + by * wy + bz * wz;
        bx -= on * wx;
        by -= on * wy;
        bz -= on * wz;
        const share = Math.sqrt(bx * bx + by * by + bz * bz);
        if (share < 1e-4) continue;
        bx /= share;
        by /= share;
        bz /= share;
        // How far that way the limb's surface is, the limb taken for a ball about its nearest point.
        const c = dx * bx + dy * by + dz * bz;
        const out = -c + Math.sqrt(c * c + r * r - d2);
        const angle = Math.atan2((share < 1 ? share : 1) * out * moved, lever);
        // About the line across the way to the point and the way out.
        const count = ((r - d) * moved) ** 2 * angle;
        tx += count * (wy * bz - wz * by);
        ty += count * (wz * bx - wx * bz);
        tz += count * (wx * by - wy * bx);
        weight += ((r - d) * moved) ** 2;
      }
    }
    if (weight <= 0) break;
    const asked = Math.sqrt(tx * tx + ty * ty + tz * tz) / weight;
    const angle = Math.min(asked, most - turned);
    if (angle < 1e-5) break;
    turned += angle;
    const ax = tx / (asked * weight);
    const ay = ty / (asked * weight);
    const az = tz / (asked * weight);
    wish[0] += angle * ax;
    wish[1] += angle * ay;
    wish[2] += angle * az;
    turnAt(m, o, ax, ay, az, angle);
  }
  if (!last) return turned;

  // Toward it from the turn of the frame before, as far as the time allows.
  const dx = wish[0] - last[0];
  const dy = wish[1] - last[1];
  const dz = wish[2] - last[2];
  const change = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (change <= T.rate * dt) {
    last[0] = wish[0];
    last[1] = wish[1];
    last[2] = wish[2];
    return turned;
  }
  const part = (T.rate * dt) / change;
  last[0] += part * dx;
  last[1] += part * dy;
  last[2] += part * dz;
  for (let k = 0; k < 16; k++) m[o + k] = hung[k];
  const angle = Math.sqrt(last[0] * last[0] + last[1] * last[1] + last[2] * last[2]);
  if (angle > 1e-6) turnAt(m, o, last[0] / angle, last[1] / angle, last[2] / angle, angle);
  return angle;
}
