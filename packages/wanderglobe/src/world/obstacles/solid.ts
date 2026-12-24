/**
 * What stands on the ground, as a body meets it (WP-2.119, D-703): upright solids, each a disc or
 * a box in plan between a base and a top, and the few questions a capsule and a ray ask of one.
 *
 * Games stop a body on simple shapes and draw the detail over them: a trunk is a cylinder, a house
 * a box, a bridge's deck a flat box with a thin one for each rail. A solid lies in the plane
 * tangent to the sea-level sphere at its middle; over the few tens of meters of the longest the
 * sphere leaves it by millimeters. Heights are meters above sea level.
 *
 * - `block` stops a body from the side until the feet are over its top.
 * - `step` does so only where its top is more than the body's own step over the feet; below that
 *   the body walks up onto it: decks, landings, stepping stones, low stumps.
 * - `floor` never stops a body: it only carries one whose feet are within a step of its top, the
 *   stride between two stepping stones or the way up onto a landing.
 *
 * The top of each carries a body that comes down on it, and its base is a ceiling over one
 * underneath (a bridge's deck, a gate's arch), but a `floor`'s.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';

export type SolidClass = 'step' | 'block' | 'floor';

export interface Solid {
  /** What it is, as a ray's hit and a body's contact name it. */
  what: string;
  cls: SolidClass;
  /** Unit direction of its middle. */
  at: Vec3d;
  /** The radius of a disc (m), 0 for a box. */
  radius: number;
  /** A box's length along `ax` and its width along `side` (unit tangents, `side` = `ax` × up), halved (m). */
  ax: Vec3d;
  side: Vec3d;
  halfLength: number;
  halfWidth: number;
  /** Its base and top at the middle (m), and what they rise per meter along `ax`. */
  base: number;
  top: number;
  grade: number;
  /** Whether sight and rays pass it: a railing's bars, a shrub. */
  open: boolean;
}

/** The plan point of a direction in a solid's frame (m). */
export interface PlanPoint {
  u: number;
  v: number;
}

/** The meeting of a moving disc and a solid: the share of the move before it, and the way off (unit, plan). */
export interface PlanHit {
  t: number;
  nu: number;
  nv: number;
}

const ZERO = new Vec3d(0, 0, 0);

/** An upright cylinder over `at`. */
export function round(
  what: string,
  cls: SolidClass,
  at: Readonly<Vec3d>,
  radius: number,
  base: number,
  top: number,
  open = false,
): Solid {
  const d = new Vec3d().copy(at).normalize();
  // Any tangent serves: the disc's plan frame.
  const ax = new Vec3d(0, 1, 0).cross(d);
  if (ax.length() < 1e-6) ax.set(1, 0, 0);
  ax.normalize();
  const side = ax.clone().cross(d);
  return {
    what,
    cls,
    at: d,
    radius,
    ax,
    side,
    halfLength: 0,
    halfWidth: 0,
    base,
    top,
    grade: 0,
    open,
  };
}

/** An upright box over `at`, its length along the tangent `along`. */
export function box(
  what: string,
  cls: SolidClass,
  at: Readonly<Vec3d>,
  along: Readonly<Vec3d>,
  halfLength: number,
  halfWidth: number,
  base: number,
  top: number,
  opts: { grade?: number; open?: boolean } = {},
): Solid {
  const d = new Vec3d().copy(at).normalize();
  const ax = new Vec3d().copy(along);
  ax.addScaled(d, -ax.dot(d)).normalize();
  return {
    what,
    cls,
    at: d,
    radius: 0,
    ax,
    side: ax.clone().cross(d),
    halfLength,
    halfWidth,
    base,
    top,
    grade: opts.grade ?? 0,
    open: opts.open ?? false,
  };
}

/** How far a solid reaches from its middle in plan (m). */
export const reachOf = (s: Solid): number =>
  s.radius > 0 ? s.radius : exact.hypot(s.halfLength, s.halfWidth);

/** Direction `d` in the solid's plan frame (m). */
export function planOf(s: Solid, d: Readonly<Vec3d>, R: number, out: PlanPoint): PlanPoint {
  const x = (d.x - s.at.x) * R;
  const y = (d.y - s.at.y) * R;
  const z = (d.z - s.at.z) * R;
  out.u = x * s.ax.x + y * s.ax.y + z * s.ax.z;
  out.v = x * s.side.x + y * s.side.y + z * s.side.z;
  return out;
}

/** The solid's top and base (m) at `u` m along it, taken at its ends beyond them. */
export function topAt(s: Solid, u: number): number {
  return s.grade === 0
    ? s.top
    : s.top + s.grade * Math.min(s.halfLength, Math.max(-s.halfLength, u));
}
export function baseAt(s: Solid, u: number): number {
  return s.grade === 0
    ? s.base
    : s.base + s.grade * Math.min(s.halfLength, Math.max(-s.halfLength, u));
}

/**
 * The distance (m) from a plan point to the solid's side, negative inside, and the way off it
 * into `out` (unit; `t` untouched).
 */
export function gapTo(s: Solid, u: number, v: number, out: PlanHit): number {
  if (s.radius > 0) {
    const d = exact.hypot(u, v);
    if (d > 1e-9) {
      out.nu = u / d;
      out.nv = v / d;
    } else {
      out.nu = 1;
      out.nv = 0;
    }
    return d - s.radius;
  }
  const du = Math.abs(u) - s.halfLength;
  const dv = Math.abs(v) - s.halfWidth;
  const su = u < 0 ? -1 : 1;
  const sv = v < 0 ? -1 : 1;
  if (du > 0 && dv > 0) {
    const d = exact.hypot(du, dv);
    out.nu = (su * du) / d;
    out.nv = (sv * dv) / d;
    return d;
  }
  if (du > dv) {
    out.nu = su;
    out.nv = 0;
    return du;
  }
  out.nu = 0;
  out.nv = sv;
  return dv;
}

/**
 * Where a disc of radius `r` at the plan point (u, v), moving by (du, dv), meets the solid's side:
 * exact, whatever the move's length, so nothing thin is passed over. A disc that touches it
 * already is stopped at once if the move goes deeper, and free otherwise. False if they never meet.
 */
export function sweepDisc(
  s: Solid,
  u: number,
  v: number,
  du: number,
  dv: number,
  r: number,
  out: PlanHit,
): boolean {
  if (gapTo(s, u, v, out) <= r) {
    out.t = 0;
    return du * out.nu + dv * out.nv < -1e-12;
  }
  if (s.radius > 0) return sweepCircle(u, v, du, dv, s.radius + r, out);
  // The box grown by the disc, square corners first.
  const L = s.halfLength + r;
  const W = s.halfWidth + r;
  let t0 = -Infinity;
  let t1 = Infinity;
  let nu = 0;
  let nv = 0;
  if (Math.abs(du) < 1e-12) {
    if (Math.abs(u) > L) return false;
  } else {
    const g = du > 0 ? -1 : 1;
    t0 = (g * L - u) / du;
    t1 = (-g * L - u) / du;
    nu = g;
  }
  if (Math.abs(dv) < 1e-12) {
    if (Math.abs(v) > W) return false;
  } else {
    const g = dv > 0 ? -1 : 1;
    const a = (g * W - v) / dv;
    if (a > t0) {
      t0 = a;
      nu = 0;
      nv = g;
    }
    t1 = Math.min(t1, (-g * W - v) / dv);
  }
  if (t0 > t1 || t1 < 0 || t0 > 1) return false;
  const at = Math.max(0, t0);
  const pu = u + du * at;
  const pv = v + dv * at;
  // On a grown corner, the rounded one decides.
  if (Math.abs(pu) > s.halfLength && Math.abs(pv) > s.halfWidth) {
    const cu = Math.sign(pu) * s.halfLength;
    const cv = Math.sign(pv) * s.halfWidth;
    if (sweepCircle(u - cu, v - cv, du, dv, r, out)) return true;
    // Past the corner's round, the move may still meet a side further on.
    return sweepSides(s, u, v, du, dv, r, out);
  }
  if (t0 < 0) return false;
  out.t = t0;
  out.nu = nu;
  out.nv = nv;
  return true;
}

/** A point moving by (du, dv) against a circle of radius `r` round the origin. */
function sweepCircle(
  u: number,
  v: number,
  du: number,
  dv: number,
  r: number,
  out: PlanHit,
): boolean {
  const a = du * du + dv * dv;
  if (a < 1e-18) return false;
  const b = u * du + v * dv;
  if (b >= 0) return false;
  const q = b * b - a * (u * u + v * v - r * r);
  if (q < 0) return false;
  const t = (-b - Math.sqrt(q)) / a;
  if (t < 0 || t > 1) return false;
  out.t = t;
  out.nu = (u + du * t) / r;
  out.nv = (v + dv * t) / r;
  return true;
}

/** The disc against the box's four sides alone and its three other corners. */
function sweepSides(
  s: Solid,
  u: number,
  v: number,
  du: number,
  dv: number,
  r: number,
  out: PlanHit,
): boolean {
  let best = Infinity;
  let nu = 0;
  let nv = 0;
  for (const g of [-1, 1]) {
    if (Math.abs(du) > 1e-12 && du * g < 0) {
      const t = (g * (s.halfLength + r) - u) / du;
      if (t >= 0 && t <= 1 && t < best && Math.abs(v + dv * t) <= s.halfWidth) {
        best = t;
        nu = g;
        nv = 0;
      }
    }
    if (Math.abs(dv) > 1e-12 && dv * g < 0) {
      const t = (g * (s.halfWidth + r) - v) / dv;
      if (t >= 0 && t <= 1 && t < best && Math.abs(u + du * t) <= s.halfLength) {
        best = t;
        nu = 0;
        nv = g;
      }
    }
  }
  for (const cu of [-s.halfLength, s.halfLength])
    for (const cv of [-s.halfWidth, s.halfWidth])
      if (sweepCircle(u - cu, v - cv, du, dv, r, out) && out.t < best) {
        best = out.t;
        nu = out.nu;
        nv = out.nv;
      }
  if (best === Infinity) return false;
  out.t = best;
  out.nu = nu;
  out.nv = nv;
  return true;
}

/** Where a ray met a solid: its distance (m) and the surface's unit normal, planet frame. */
export interface SolidHit {
  distance: number;
  normal: Vec3d;
}

/**
 * The ray from `o` (planet-centered, m) along unit `dir` against the solid, within `reach` m, or
 * null. A ray that starts inside it passes out unhindered: an eye pressed into a trunk sees.
 */
export function raySolid(
  s: Solid,
  o: Readonly<Vec3d>,
  dir: Readonly<Vec3d>,
  reach: number,
  R: number,
): SolidHit | null {
  const x = o.x - s.at.x * R;
  const y = o.y - s.at.y * R;
  const z = o.z - s.at.z * R;
  const dot = (a: Readonly<Vec3d>, px: number, py: number, pz: number) =>
    a.x * px + a.y * py + a.z * pz;
  const u = dot(s.ax, x, y, z);
  const v = dot(s.side, x, y, z);
  const h = dot(s.at, x, y, z);
  const du = dot(s.ax, dir.x, dir.y, dir.z);
  const dv = dot(s.side, dir.x, dir.y, dir.z);
  const dh = dot(s.at, dir.x, dir.y, dir.z);
  let t0 = -Infinity;
  let t1 = Infinity;
  let nu = 0;
  let nv = 0;
  let nh = 0;
  // Each half-space p + q·t ≤ 0, entered where q < 0.
  const half = (p: number, q: number, a: number, b: number, c: number): boolean => {
    if (Math.abs(q) < 1e-12) return p <= 0;
    const t = -p / q;
    if (q < 0) {
      if (t > t0) {
        t0 = t;
        nu = a;
        nv = b;
        nh = c;
      }
    } else t1 = Math.min(t1, t);
    return t0 <= t1;
  };
  if (s.radius > 0) {
    const a = du * du + dv * dv;
    const c = u * u + v * v - s.radius * s.radius;
    if (a < 1e-12) {
      if (c > 0) return null;
    } else {
      const b = u * du + v * dv;
      const q = b * b - a * c;
      if (q < 0) return null;
      const w = Math.sqrt(q);
      t0 = (-b - w) / a;
      t1 = (-b + w) / a;
      nu = (u + du * t0) / s.radius;
      nv = (v + dv * t0) / s.radius;
    }
  } else if (
    !half(u - s.halfLength, du, 1, 0, 0) ||
    !half(-u - s.halfLength, -du, -1, 0, 0) ||
    !half(v - s.halfWidth, dv, 0, 1, 0) ||
    !half(-v - s.halfWidth, -dv, 0, -1, 0)
  )
    return null;
  const g = s.grade;
  if (!half(h - s.top - g * u, dh - g * du, -g, 0, 1)) return null;
  if (!half(s.base + g * u - h, g * du - dh, g, 0, -1)) return null;
  if (t0 < 0 || t0 > t1 || t0 > reach) return null;
  const normal = ZERO.clone()
    .addScaled(s.ax, nu)
    .addScaled(s.side, nv)
    .addScaled(s.at, nh)
    .normalize();
  return { distance: t0, normal };
}
