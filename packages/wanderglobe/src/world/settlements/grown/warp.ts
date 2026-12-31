/**
 * The bend of an assembled house (P-065, stage 4): one continuous map of the build frame that
 * sags the ridge, leans the walls and bulges them, so that a house of straight parts looks made
 * by hand and no joint between two parts can open. Everything at and under the floor's level
 * keeps its place, so plinths, thresholds and colliders stay on the plan; only the `bow` of a
 * longhouse's walls moves them, and `solids.ts` follows it.
 *
 * The build frame: x along the house frame's +u, y up from the ground floor, z toward the front
 * (the house frame's −v), in meters. The renderer, the tools, the doors and the anchors all bend
 * by this map.
 */
import * as exact from '../../../core/exact';
import { smoothstep } from '../geom';

export type V3 = [number, number, number];

/** A second ridge at right angles: its sag, inside the plan window it covers. */
export interface WarpWing {
  /** The window along the main ridge, faded over `fade` outside it (m). */
  a0: number;
  a1: number;
  fade: number;
  /** Across the main ridge: from where the wing leaves it to its gable (m). */
  c0: number;
  c1: number;
  /** The most its ridge falls (m). */
  sag: number;
}

export interface WarpParams {
  seed: number;
  /** Which way the main ridge runs in the build frame. */
  ridge: 'x' | 'z';
  /** The middle of the main ridge and its half length to the wall faces (m). */
  mid: number;
  half: number;
  /** The low point's shift from the middle (m). */
  low: number;
  /** Half the main mass's span across the ridge, and its center there (m). */
  span: number;
  spanMid: number;
  /** Heights over the floor of the eaves and the ridge (m). */
  eaves: number;
  top: number;
  /** The most the ridge falls (m). */
  sag: number;
  /** Lean: meters per meter of height, along x and z. */
  leanX: number;
  leanZ: number;
  /** The most a wall bulges between its foot and the eaves, and the roof's waves (m). */
  bulge: number;
  wobble: number;
  wing: WarpWing | null;
  /**
   * How far each long wall draws in at the ends of the ridge (m), so that the walls run in a slow
   * curve and the house is widest in its middle; absent, straight. It moves the whole house alike
   * from its foot to its ridge, the only bend that reaches the ground.
   */
  bow?: number;
}

/** A warp that moves nothing. */
export const STILL: WarpParams = {
  seed: 0,
  ridge: 'x',
  mid: 0,
  half: 1,
  low: 0,
  span: 1,
  spanMid: 0,
  eaves: 1,
  top: 2,
  sag: 0,
  leanX: 0,
  leanZ: 0,
  bulge: 0,
  wobble: 0,
  wing: null,
};

/** A hash of a lattice point into −1..1. */
function lattice(i: number, seed: number): number {
  let h = Math.imul(i ^ 0x5bd1e995, 0x9e3779b1) ^ Math.imul(seed ^ 0x27d4eb2f, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13), 0x27d4eb2f);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}

/** Smooth value noise on a line, −1..1, one feature per unit. */
export function wave(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const w = f * f * (3 - 2 * f);
  const a = lattice(i, seed);
  return a + (lattice(i + 1, seed) - a) * w;
}

/** 1 at the low point, 0 at both ends, and falling on beyond them, at most to −0.35. */
function dip(p: WarpParams, along: number): number {
  const d = along - p.mid - p.low;
  const q = d / (d > 0 ? p.half - p.low : p.half + p.low);
  return Math.max(-0.35, 1 - q * q);
}

/** The share of the half span a bowed house keeps at a place along its ridge. */
export function bowAt(p: WarpParams, along: number): number {
  if (!p.bow) return 1;
  const q = (along - p.mid) / p.half;
  return 1 - (p.bow / p.span) * Math.min(1.25, q * q);
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** Bends the point (x, y, z) into `out`. */
export function warpPoint(p: WarpParams, x: number, y: number, z: number, out: V3): V3 {
  if (p.bow) {
    if (p.ridge === 'x') z = p.spanMid + (z - p.spanMid) * bowAt(p, x);
    else x = p.spanMid + (x - p.spanMid) * bowAt(p, z);
  }
  out[0] = x;
  out[1] = y;
  out[2] = z;
  if (y <= 0) return out;
  const along = p.ridge === 'x' ? x : z;
  const r = smoothstep(p.eaves * 0.7, p.top, y);
  let fall = p.sag * dip(p, along);
  const w = p.wing;
  if (w && w.sag > 0) {
    const t = ((p.ridge === 'x' ? z : x) - w.c0) / (w.c1 - w.c0);
    if (t > 0) {
      const inside =
        smoothstep(w.a0 - w.fade, w.a0, along) * (1 - smoothstep(w.a1, w.a1 + w.fade, along));
      fall += inside * w.sag * Math.max(-0.35, 4 * t * (1 - t));
    }
  }
  if (p.wobble > 0) fall += p.wobble * wave((x + 0.37 * z) / 1.9, p.seed);
  out[1] = y - r * fall;
  if (p.bulge > 0 && y < p.eaves) {
    // Zero at the foot and at the eaves: roofs sit on straight wall heads.
    const up = Math.min(1, y / p.eaves);
    const b = p.bulge * 4 * up * (1 - up);
    const across = clamp1(((p.ridge === 'x' ? z : x) - p.spanMid) / p.span);
    const end = clamp1((along - p.mid) / p.half);
    const bx = p.ridge === 'x' ? end : across;
    const bz = p.ridge === 'x' ? across : end;
    out[0] += b * bx * wave(z / 2.4, p.seed + 11);
    out[2] += b * bz * wave(x / 2.4, p.seed + 23);
  }
  out[0] += p.leanX * y;
  out[2] += p.leanZ * y;
  return out;
}

const H = 1 / 512;
const A: V3 = [0, 0, 0];
const B: V3 = [0, 0, 0];
const C: V3 = [0, 0, 0];
const D: V3 = [0, 0, 0];

/** Bends a point into `out` and turns the unit normal `n` with the surface it stands on. */
export function warpNormal(
  p: WarpParams,
  x: number,
  y: number,
  z: number,
  n: V3,
  out: V3,
  outN: V3,
): void {
  warpPoint(p, x, y, z, A);
  out[0] = A[0];
  out[1] = A[1];
  out[2] = A[2];
  if (y <= 0 && !p.bow) {
    outN[0] = n[0];
    outN[1] = n[1];
    outN[2] = n[2];
    return;
  }
  // The cofactors of the map's Jacobian carry a normal; its columns are the bent axes.
  warpPoint(p, x + H, y, z, B);
  warpPoint(p, x, y + H, z, C);
  warpPoint(p, x, y, z + H, D);
  const ax = B[0] - A[0];
  const ay = B[1] - A[1];
  const az = B[2] - A[2];
  const bx = C[0] - A[0];
  const by = C[1] - A[1];
  const bz = C[2] - A[2];
  const cx = D[0] - A[0];
  const cy = D[1] - A[1];
  const cz = D[2] - A[2];
  const nx = n[0] * (by * cz - bz * cy) + n[1] * (cy * az - cz * ay) + n[2] * (ay * bz - az * by);
  const ny = n[0] * (bz * cx - bx * cz) + n[1] * (cz * ax - cx * az) + n[2] * (az * bx - ax * bz);
  const nz = n[0] * (bx * cy - by * cx) + n[1] * (cx * ay - cy * ax) + n[2] * (ax * by - ay * bx);
  const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
  outN[0] = nx / l;
  outN[1] = ny / l;
  outN[2] = nz / l;
}

// ---- Rotations ---------------------------------------------------------------------------------

/** A rotation as a unit quaternion (x, y, z, w). */
export type Quat = [number, number, number, number];

export const UPRIGHT: Quat = [0, 0, 0, 1];

export function quatMul(a: Quat, b: Quat): Quat {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

/** A turn of `angle` (rad) about the axis 0 = x, 1 = y, 2 = z, right-handed. */
export function turn(axis: 0 | 1 | 2, angle: number): Quat {
  const q: Quat = [0, 0, 0, exact.cos(angle / 2)];
  q[axis] = exact.sin(angle / 2);
  return q;
}

/** `v` turned by `q`, into `out`. */
export function rotate(q: Quat, v: Readonly<V3>, out: V3 = [0, 0, 0]): V3 {
  const tx = 2 * (q[1] * v[2] - q[2] * v[1]);
  const ty = 2 * (q[2] * v[0] - q[0] * v[2]);
  const tz = 2 * (q[0] * v[1] - q[1] * v[0]);
  const x = v[0] + q[3] * tx + q[1] * tz - q[2] * ty;
  const y = v[1] + q[3] * ty + q[2] * tx - q[0] * tz;
  const z = v[2] + q[3] * tz + q[0] * ty - q[1] * tx;
  out[0] = x;
  out[1] = y;
  out[2] = z;
  return out;
}

/** The rotation whose columns are the orthonormal axes `x`, `y`, `z`. */
export function quatOfAxes(x: Readonly<V3>, y: Readonly<V3>, z: Readonly<V3>): Quat {
  const t = x[0] + y[1] + z[2];
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    return [(y[2] - z[1]) / s, (z[0] - x[2]) / s, (x[1] - y[0]) / s, s / 4];
  }
  if (x[0] > y[1] && x[0] > z[2]) {
    const s = Math.sqrt(1 + x[0] - y[1] - z[2]) * 2;
    return [s / 4, (y[0] + x[1]) / s, (z[0] + x[2]) / s, (y[2] - z[1]) / s];
  }
  if (y[1] > z[2]) {
    const s = Math.sqrt(1 + y[1] - x[0] - z[2]) * 2;
    return [(y[0] + x[1]) / s, s / 4, (z[1] + y[2]) / s, (z[0] - x[2]) / s];
  }
  const s = Math.sqrt(1 + z[2] - x[0] - y[1]) * 2;
  return [(z[0] + x[2]) / s, (z[1] + y[2]) / s, s / 4, (x[1] - y[0]) / s];
}

/**
 * How the bent house carries a rigid thing that stands at `at` with rotation `q`: the bent
 * point about which it turns and the rotation that follows the bend there. `about` is the point
 * of the thing, in its own frame, that must stay on the house: a door's middle, a chimney's foot.
 */
export function warpRigid(
  p: WarpParams,
  at: Readonly<V3>,
  q: Quat,
  about: Readonly<V3> = [0, 0, 0],
): { at: V3; turn: Quat } {
  const o = rotate(q, about);
  const x = at[0] + o[0];
  const y = at[1] + o[1];
  const z = at[2] + o[2];
  if (y <= 0 && !p.bow) return { at: [at[0], at[1], at[2]], turn: q };
  const c = warpPoint(p, x, y, z, [0, 0, 0]);
  const e = 0.25;
  // The bent axes, up first so that a door leans with its wall, then made square.
  // Never from over the point: a thing that stands lower than the floor would turn over.
  const lo = warpPoint(p, x, Math.min(y, Math.max(0, y - e)), z, [0, 0, 0]);
  const hi = warpPoint(p, x, y + e, z, [0, 0, 0]);
  const l = warpPoint(p, x - e, y, z, [0, 0, 0]);
  const r = warpPoint(p, x + e, y, z, [0, 0, 0]);
  const up = unit([hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]);
  const ax: V3 = [r[0] - l[0], r[1] - l[1], r[2] - l[2]];
  const d = ax[0] * up[0] + ax[1] * up[1] + ax[2] * up[2];
  const x1 = unit([ax[0] - d * up[0], ax[1] - d * up[1], ax[2] - d * up[2]]);
  const z1 = cross(x1, up);
  const turned = quatMul(quatOfAxes(x1, up, z1), q);
  const back = rotate(turned, about);
  return { at: [c[0] - back[0], c[1] - back[1], c[2] - back[2]], turn: turned };
}

export function unit(v: V3): V3 {
  const l = Math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}

export function cross(a: Readonly<V3>, b: Readonly<V3>): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
