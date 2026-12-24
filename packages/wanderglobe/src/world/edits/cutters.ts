/**
 * Volumetric cutters (D-498, P-042's _Volumetric cutters_): a tunnel, a cave mouth or a
 * dungeon entrance is a signed distance volume `C(p)` over planet-centered points (m),
 * negative inside. The cutter knows nothing of the terrain; the seams (`seams.ts`) intersect
 * it with the final surface.
 *
 * - **A bore** (`ChordCutter`) is the swept arch of its profile along its floor line, sampled
 *   as D-260's chords: floor points no more than `CUTTER.chord` m apart, the floor straight
 *   between them. Its sections are plumb, as the tunnel kit's rings stand (sheared to the
 *   grade): the profile's height is measured along the radial up at the floor point, its offset
 *   along the section's level right. At each joint the section is the miter's (the plane
 *   halfway between the two chords' level directions) and along a chord it turns from one
 *   joint's to the next, so the sweep is continuous: no wedge on a bend's outside as D-260's
 *   overlapped chords leave, and no step where a graded floor turns, as mitered straight prisms
 *   leave (D-614). The first chord is capped at the face; the last may be left open (a cutter
 *   for one mouth's seam need not reach the other).
 * - **A mouth in a slope** (a sample site's, WP-2.35a) is a short `ChordCutter` capped at both
 *   ends; **a shaft** a vertical cylinder (`ShaftCutter`).
 * - **A cave** (D-113, for WP-2.37) is a bounded field of capsules and ellipsoids, their union
 *   smoothed, with seeded noise of a bounded amplitude (`FieldCutter`).
 *
 * The profile's signed distance (`profileSdf`) is exact in its plane: the sign by the
 * profile's own inequality (`archHeight`), the magnitude the distance to the nearest of its
 * floor, walls and arch (an ellipse quarter, solved to a micrometer). A bore's `sdf` is thus
 * exact on its zero set and, near it, an upper bound of the distance to it.
 *
 * Pure: no three.js.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { OPENING } from './openings';
import type { Shaft, SlopeMouth } from './openings';

/** The cutters' figures (m). */
export const CUTTER = {
  /** A bore's chords are at most this long (D-260's sampling; 8 m bend with the sphere 16 µm). */
  chord: 8,
  /** The cutter's floor stands this far under the design floor, so the paved floor never lies on it. */
  below: OPENING.below,
} as const;

/** A volume the terrain is cut by: negative inside. */
export interface Cutter {
  /** Signed distance (m) of planet-centered point `p` (m): negative inside. */
  sdf(p: Readonly<Vec3d>): number;
}

/** The arched profile of a bore or a mouth: half-width at the floor, walls to the springing, the arch's rise. */
export interface ArchProfile {
  halfWidth: number;
  spring: number;
  /** The arch's rise over the springing (m): min(`OPENING.rise`, halfWidth) by default. */
  rise: number;
  /** The cutter's floor this far under the design floor (m). */
  below: number;
}

/** The profile of a bore `halfWidth` m wide at the floor with walls `spring` m high (the kit's). */
export function archProfile(
  halfWidth: number,
  spring: number,
  below: number = CUTTER.below,
): ArchProfile {
  return { halfWidth, spring, rise: Math.min(OPENING.rise, halfWidth), below };
}

/**
 * The squared distance from (x, y) to the arch's quarter ellipse (centre (0, spring), semi-axes
 * halfWidth across and rise up, x ≥ 0), by a coarse search then golden sections to 1e-9 rad.
 */
function archDistanceSq(pr: ArchProfile, x: number, y: number): number {
  const a = pr.halfWidth;
  const b = pr.rise;
  const c = pr.spring;
  const d2 = (phi: number) => {
    const dx = x - a * exact.sin(phi);
    const dy = y - (c + b * exact.cos(phi));
    return dx * dx + dy * dy;
  };
  const N = 24;
  let best = 0;
  let bestD = Infinity;
  for (let k = 0; k <= N; k++) {
    const phi = (k / N) * (Math.PI / 2);
    const d = d2(phi);
    if (d < bestD) {
      bestD = d;
      best = k;
    }
  }
  let lo = (Math.max(0, best - 1) / N) * (Math.PI / 2);
  let hi = (Math.min(N, best + 1) / N) * (Math.PI / 2);
  const g = (Math.sqrt(5) - 1) / 2;
  let m1 = hi - g * (hi - lo);
  let m2 = lo + g * (hi - lo);
  let f1 = d2(m1);
  let f2 = d2(m2);
  while (hi - lo > 1e-9) {
    if (f1 < f2) {
      hi = m2;
      m2 = m1;
      f2 = f1;
      m1 = hi - g * (hi - lo);
      f1 = d2(m1);
    } else {
      lo = m1;
      m1 = m2;
      f1 = f2;
      m2 = lo + g * (hi - lo);
      f2 = d2(m2);
    }
  }
  return Math.min(bestD, f1, f2);
}

/**
 * The profile's signed distance at `u` m right of its axis and `v` m over its design floor:
 * negative inside the floor (at −below), the walls (at ±halfWidth, up to the springing) and the
 * arch over them.
 */
export function profileSdf(pr: ArchProfile, u: number, v: number): number {
  const x = Math.abs(u);
  const a = pr.halfWidth;
  const top =
    x <= a ? pr.spring + pr.rise * Math.sqrt(Math.max(0, 1 - (x / a) * (x / a))) : -Infinity;
  const inside = v >= -pr.below && x <= a && v <= top;
  // The floor, the wall and the arch: the nearest of the three.
  const floor = x <= a ? Math.abs(v + pr.below) : exact.hypot(x - a, v + pr.below);
  const wallV = Math.min(pr.spring, Math.max(-pr.below, v));
  const wall = exact.hypot(x - a, v - wallV);
  const arch = Math.sqrt(archDistanceSq(pr, x, v));
  const d = Math.min(floor, wall, arch);
  return inside ? -d : d;
}

/**
 * A bore's (or a mouth's) cutter: the plumb arched profile swept along its floor points
 * (planet-centered m), chord by chord, mitered at the joints, capped at the first point and,
 * if `capEnd`, at the last.
 */
export class ChordCutter implements Cutter {
  /** Per chord: its first point A, the chord vector and its level direction. */
  private readonly a: Vec3d[] = [];
  private readonly ab: Vec3d[] = [];
  private readonly f: Vec3d[] = [];
  /** Per joint (n + 1): the miter plane's normal (along increasing chord index). */
  private readonly m: Vec3d[] = [];
  /** Per joint: the joint's point. */
  private readonly j: Vec3d[] = [];
  /** The cutter's bounding sphere, for a quick reject. */
  readonly center: Vec3d;
  readonly radius: number;

  constructor(
    floor: readonly Readonly<Vec3d>[],
    readonly profile: ArchProfile,
    readonly capEnd = false,
  ) {
    if (floor.length < 2) throw new Error('chord cutter: needs two floor points');
    const n = floor.length - 1;
    for (let i = 0; i < n; i++) {
      const A = floor[i]!;
      const B = floor[i + 1]!;
      const ab = B.clone().sub(A);
      if (ab.lengthSq() < 1e-12) throw new Error(`chord cutter: chord ${i} has no length`);
      // Level along the chord at its middle: the radial component taken out.
      const up = A.clone().add(B).normalize();
      const f = ab.clone().addScaled(up, -ab.dot(up)).normalize();
      this.a.push(A.clone());
      this.ab.push(ab);
      this.f.push(f);
    }
    for (let i = 0; i <= n; i++) {
      const prev = this.f[Math.max(0, i - 1)]!;
      const next = this.f[Math.min(n - 1, i)]!;
      this.m.push(prev.clone().add(next).normalize());
      this.j.push(floor[i]!.clone());
    }
    const c = new Vec3d();
    for (const p of floor) c.add(p);
    c.scale(1 / floor.length);
    let rad = 0;
    for (const p of floor) rad = Math.max(rad, p.distanceTo(c));
    this.center = c;
    this.radius = rad + profile.halfWidth + profile.spring + profile.rise + profile.below;
  }

  /** The chords' count. */
  get chords(): number {
    return this.a.length;
  }

  /**
   * Signed distance (m) of `p` in chord `i`'s section at parameter `t` (0 at its first point,
   * 1 at its last), whose plane is plumb with normal `n` (level, along the chord).
   */
  private sectionAt(i: number, p: Readonly<Vec3d>, t: number, n: Readonly<Vec3d>): number {
    const A = this.a[i]!;
    const ab = this.ab[i]!;
    const F = A.clone().addScaled(ab, t);
    const up = F.clone().normalize();
    const r = n.clone().cross(up).normalize();
    const q = new Vec3d(p.x - F.x, p.y - F.y, p.z - F.z);
    return profileSdf(this.profile, q.dot(r), q.dot(up));
  }

  /**
   * The section of chord `i` through `p` between its joints: the plane's normal turns from the
   * miter's at its first point to the miter's at its last as t runs over it, so neighboring
   * chords share their joint's section and the sweep is continuous; t is the root of
   * (p − F(t)) · n(t), found by the Illinois method to a tenth of a micrometer.
   */
  private sweep(i: number, p: Readonly<Vec3d>, g0: number, g1: number): number {
    const t = this.sweepT(i, p, g0, g1);
    return this.sectionAt(i, p, t, this.normalAt(i, t));
  }

  /** The section's normal of chord `i` at parameter `t`: the joints' miters, turned between them. */
  private normalAt(i: number, t: number, out = new Vec3d()): Vec3d {
    const n = this.a.length;
    if (t <= 0 && i === 0) return out.copy(this.m[0]!);
    if (t >= 1 && i === n - 1) return out.copy(this.m[n]!);
    const c = Math.min(1, Math.max(0, t));
    return out
      .copy(this.m[i]!)
      .scale(1 - c)
      .addScaled(this.m[i + 1]!, c)
      .normalize();
  }

  /** The root t of (p − F(t)) · n(t) on chord `i` between its joints (`sweep`). */
  private sweepT(i: number, p: Readonly<Vec3d>, g0: number, g1: number): number {
    const A = this.a[i]!;
    const ab = this.ab[i]!;
    const m0 = this.m[i]!;
    const m1 = this.m[i + 1]!;
    const n = new Vec3d();
    const normal = (t: number) =>
      n
        .copy(m0)
        .scale(1 - t)
        .addScaled(m1, t)
        .normalize();
    const g = (t: number) => {
      const nn = normal(t);
      return (
        (p.x - A.x - t * ab.x) * nn.x +
        (p.y - A.y - t * ab.y) * nn.y +
        (p.z - A.z - t * ab.z) * nn.z
      );
    };
    let lo = 0;
    let hi = 1;
    let glo = g0;
    let ghi = g1;
    let side = 0;
    let t = 0;
    for (let it = 0; it < 60; it++) {
      t = (lo * ghi - hi * glo) / (ghi - glo);
      if (!(t > lo && t < hi)) t = (lo + hi) / 2;
      const gt = g(t);
      if (Math.abs(gt) < 1e-7 || hi - lo < 1e-12) break;
      if (gt > 0) {
        lo = t;
        glo = gt;
        if (side === 1) ghi /= 2;
        side = 1;
      } else {
        hi = t;
        ghi = gt;
        if (side === -1) glo /= 2;
        side = -1;
      }
    }
    return t;
  }

  /**
   * Where `p` lies in the sweep (WP-2.96b): its station `sigma` (the chord's index plus its
   * parameter along it, below 0 before the face and past the chords' count beyond the last
   * joint) and its offset `u` right and `v` up in that station's plumb section, from the slab
   * whose section is nearest `p` — the coordinates `pointAt` takes back. `d` is the section's
   * signed distance there (the profile's, without the caps).
   */
  locate(p: Readonly<Vec3d>): { sigma: number; u: number; v: number; d: number } {
    const n = this.a.length;
    const past = (k: number) => {
      const J = this.j[k]!;
      const M = this.m[k]!;
      return (p.x - J.x) * M.x + (p.y - J.y) * M.y + (p.z - J.z) * M.z;
    };
    let best: { sigma: number; u: number; v: number; d: number } | null = null;
    for (let i = 0; i < n; i++) {
      const s0 = past(i);
      const s1 = past(i + 1);
      const inSlab = (s0 >= 0 || i === 0) && (s1 < 0 || i === n - 1);
      if (!inSlab) continue;
      let t: number;
      if (s0 < 0) t = s0 / Math.max(1e-12, this.ab[0]!.dot(this.m[0]!));
      else if (s1 >= 0) t = 1 + s1 / Math.max(1e-12, this.ab[i]!.dot(this.m[n]!));
      else t = this.sweepT(i, p, s0, s1);
      const { u, v } = this.sectionCoords(i, p, t);
      const d = profileSdf(this.profile, u, v);
      if (!best || Math.abs(d) < Math.abs(best.d)) best = { sigma: i + t, u, v, d };
    }
    return best ?? { sigma: 0, u: 0, v: 0, d: Infinity };
  }

  /** The planet-centered point at station `sigma`, `u` m right and `v` m up in its section. */
  pointAt(sigma: number, u: number, v: number, out = new Vec3d()): Vec3d {
    const n = this.a.length;
    const i = Math.min(n - 1, Math.max(0, Math.floor(sigma)));
    const t = sigma - i;
    const F = this.a[i]!.clone().addScaled(this.ab[i]!, t);
    const up = F.clone().normalize();
    const r = this.normalAt(i, t).cross(up).normalize();
    return out.copy(F).addScaled(r, u).addScaled(up, v);
  }

  /** Station `sigma`'s section frame: its right and up (`pointAt`'s axes) and its normal along. */
  frameAt(sigma: number): { r: Vec3d; up: Vec3d; n: Vec3d } {
    const n = this.a.length;
    const i = Math.min(n - 1, Math.max(0, Math.floor(sigma)));
    const t = sigma - i;
    const F = this.a[i]!.clone().addScaled(this.ab[i]!, t);
    const up = F.clone().normalize();
    const nn = this.normalAt(i, t);
    return { r: nn.clone().cross(up).normalize(), up, n: nn };
  }

  /** (u, v) of `p` in chord `i`'s section at parameter `t`. */
  private sectionCoords(i: number, p: Readonly<Vec3d>, t: number): { u: number; v: number } {
    const F = this.a[i]!.clone().addScaled(this.ab[i]!, t);
    const up = F.clone().normalize();
    const r = this.normalAt(i, t).cross(up).normalize();
    const q = new Vec3d(p.x - F.x, p.y - F.y, p.z - F.z);
    return { u: q.dot(r), v: q.dot(up) };
  }

  sdf(p: Readonly<Vec3d>): number {
    // Capped at both ends the cutter lies inside its bounding sphere; an open end runs on.
    if (this.capEnd) {
      const far = p.distanceTo(this.center) - this.radius;
      if (far > 1) return far;
    }
    const n = this.a.length;
    /** Signed distance of p past joint k's miter plane (positive beyond, along the chords). */
    const past = (k: number) => {
      const J = this.j[k]!;
      const M = this.m[k]!;
      return (p.x - J.x) * M.x + (p.y - J.y) * M.y + (p.z - J.z) * M.z;
    };
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      const s0 = past(i);
      const s1 = past(i + 1);
      // Chord i's slab: past joint i and before joint i + 1; the first chord also holds what
      // lies before the face (capped), the last what lies past its end, each in the plane of
      // its end's miter.
      const inSlab = (s0 >= 0 || i === 0) && (s1 < 0 || i === n - 1);
      if (!inSlab) continue;
      let d: number;
      if (s0 < 0) {
        const m0 = this.m[0]!;
        d = this.sectionAt(i, p, s0 / Math.max(1e-12, this.ab[0]!.dot(m0)), m0);
      } else if (s1 >= 0) {
        const mn = this.m[n]!;
        d = this.sectionAt(i, p, 1 + s1 / Math.max(1e-12, this.ab[i]!.dot(mn)), mn);
      } else d = this.sweep(i, p, s0, s1);
      // The caps: the face's plane, and the end's if it is capped.
      if (i === 0) d = Math.max(d, -s0);
      if (i === n - 1 && this.capEnd) d = Math.max(d, s1);
      best = Math.min(best, d);
    }
    return best;
  }
}

/** A bore's floor points from its own stations: unit directions and floor elevations (m). */
export function floorPoints(
  dirs: readonly Readonly<Vec3d>[],
  floor: readonly number[],
  R: number,
): Vec3d[] {
  return dirs.map((d, i) =>
    d
      .clone()
      .normalize()
      .scale(R + floor[i]!),
  );
}

/** A mouth in a slope's cutter (WP-2.35a's sample sites): its level passage, capped at both ends. */
export function slopeCutter(site: SlopeMouth, R: number): ChordCutter {
  const n = Math.max(1, Math.ceil(site.depth / CUTTER.chord));
  const pts: Vec3d[] = [];
  for (let k = 0; k <= n; k++) {
    const along = (k * site.depth) / n;
    pts.push(
      site.at
        .clone()
        .addScaled(site.axis, along / R)
        .normalize()
        .scale(R + site.floor),
    );
  }
  return new ChordCutter(pts, archProfile(site.halfWidth, site.spring), true);
}

/** A shaft's cutter: a vertical cylinder of its radius from its floor to its top. */
export class ShaftCutter implements Cutter {
  private readonly at: Vec3d;
  constructor(
    readonly shaft: Shaft,
    readonly R: number,
  ) {
    this.at = shaft.at.clone().normalize();
  }

  sdf(p: Readonly<Vec3d>): number {
    const up = this.at;
    const v = p.dot(up) - this.R;
    const lateral = p.clone().addScaled(up, -p.dot(up)).length();
    const dr = lateral - this.shaft.radius;
    const dv = Math.max(this.shaft.floor - v, v - this.shaft.top);
    if (dr <= 0 && dv <= 0) return Math.max(dr, dv);
    return exact.hypot(Math.max(dr, 0), Math.max(dv, 0));
  }
}

/** A capsule of a cave's field (D-113): a segment and a radius, planet-centered m. */
export interface FieldCapsule {
  a: Readonly<Vec3d>;
  b: Readonly<Vec3d>;
  radius: number;
}

/** An ellipsoid of a cave's field: a centre, three orthogonal unit axes and their semi-axes (m). */
export interface FieldEllipsoid {
  center: Readonly<Vec3d>;
  axes: readonly [Readonly<Vec3d>, Readonly<Vec3d>, Readonly<Vec3d>];
  radii: readonly [number, number, number];
}

/** A cave's bounded field (D-113): its shapes, their smoothing and the noise over them. */
export interface CaveField {
  capsules: readonly FieldCapsule[];
  ellipsoids: readonly FieldEllipsoid[];
  /** The smooth union's radius (m; 0 a plain union). */
  blend: number;
  /** Seeded noise in [−1, 1] at a point (m), scaled by `amplitude` (m): the walls' roughness. */
  noise?: (p: Readonly<Vec3d>) => number;
  amplitude?: number;
}

/** A capsule's signed distance. */
function capsuleSdf(c: FieldCapsule, p: Readonly<Vec3d>): number {
  const ab = c.b.clone().sub(c.a);
  const ap = p.clone().sub(c.a);
  const t = Math.min(1, Math.max(0, ap.dot(ab) / Math.max(ab.lengthSq(), 1e-12)));
  return ap.addScaled(ab, -t).length() - c.radius;
}

/** An ellipsoid's signed distance, bounded (the usual k0 (k0 − 1) / k1 form: exact zero set). */
function ellipsoidSdf(e: FieldEllipsoid, p: Readonly<Vec3d>): number {
  const q = p.clone().sub(e.center);
  const x = q.dot(e.axes[0]) / e.radii[0];
  const y = q.dot(e.axes[1]) / e.radii[1];
  const z = q.dot(e.axes[2]) / e.radii[2];
  const k0 = exact.hypot(x, y, z);
  const k1 = exact.hypot(x / e.radii[0], y / e.radii[1], z / e.radii[2]);
  if (k1 < 1e-12) return -Math.min(...e.radii);
  return (k0 * (k0 - 1)) / k1;
}

/** A cave's cutter (D-113, for WP-2.37): the smooth union of its field's shapes, roughened by its noise. */
export class FieldCutter implements Cutter {
  constructor(readonly field: CaveField) {
    if (field.capsules.length + field.ellipsoids.length === 0)
      throw new Error('field cutter: needs a shape');
  }

  sdf(p: Readonly<Vec3d>): number {
    const k = this.field.blend;
    let d = Infinity;
    const join = (e: number) => {
      if (d === Infinity) d = e;
      else if (k <= 0) d = Math.min(d, e);
      else {
        // Polynomial smooth minimum: within k of each other the two blend.
        const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (e - d)) / k));
        d = e * (1 - h) + d * h - k * h * (1 - h);
      }
    };
    for (const c of this.field.capsules) join(capsuleSdf(c, p));
    for (const e of this.field.ellipsoids) join(ellipsoidSdf(e, p));
    const amp = this.field.amplitude ?? 0;
    return this.field.noise && amp > 0 ? d + amp * this.field.noise(p) : d;
  }
}
