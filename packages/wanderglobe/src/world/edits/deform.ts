/**
 * Deformation operators (P-043, D-530 to D-533, D-544, D-545; WP-2.101a): layer 0 of the edit
 * stack, which moves the ground sideways before the strict layers 1 to 5 shape it.
 *
 * A deformation is a map of the ground, `φ(x) = x + d(x)`: the drawn ground at `x` is the
 * unedited ground at `φ(x)` (D-531, `h′(x) = h(φ(x))`). The displacement `d` points from where
 * the ground is drawn to where it came from, so a push that moves ground away from a line has
 * `d` pointing toward the line. Every reader of the unedited ground — the tiles' data, the render
 * detail, the materials, the global grid of a point query — reads it at `φ(x)`; the strict layers
 * (`EditStack`) act at `x` (D-539).
 *
 * **The five brushes** (D-532), each an analytic record with a closed-form Jacobian (D-544):
 *
 * | brush | footprint        | the map (drawn → source)                                         |
 * | ----- | ---------------- | ---------------------------------------------------------------- |
 * | push  | spline, capsule  | distance `D` from the line ↦ `D − a·B(D/Rb)`: out of the line    |
 * | pull  | spline, capsule  | `D ↦ D + a·B(D/Rb)`: toward the line                              |
 * | pinch | disc (± an axis) | across the axis `y ↦ y(1 + k·w(ρ))` (radial without an axis)      |
 * | swell | disc (± an axis) | `y ↦ y(1 − k·w(ρ))`                                              |
 * | twist | disc             | a rotation about the center by `−θ·w(ρ)`, its Jacobian exactly 1 |
 *
 * with `B(t) = 6.75 t (1 − t)²` on [0, 1] (its peak 1 at a third of the reach, its slope 0 at the
 * reach, so the move ends smoothly) and `w(ρ) = (1 − ρ²)²` of `ρ = r / Rb`. On a line brush the
 * map of the normal coordinate is monotone while `a/Rb` stays under its limit, and its singular
 * values along the normal are `1 ∓ (a/Rb)·B′(t)`, along the line 1 (or `1 ∓ (a/Rb)·B(t)/t`
 * round an end): `brushBounds` gives them, and `BRUSH_LIMITS` the largest amounts within
 * D-545's bounds (`det ∇φ` in [0.25, 4], the singular values in [0.4, 2.5]). A spline's
 * direction is the weighted mean of its segments' (`DEFORM.blend`), so it turns smoothly round
 * a bend and fades to nothing between a hairpin's legs (P-043: the amplitude goes to zero near
 * a medial line); at its joints the bound is checked on a raster (`recordCheck`).
 *
 * **Pins** (D-531, D-539): capsules and discs where nothing moves — rivers, lakes, wonders and
 * strict cores (portals, abutments, pads). The move is multiplied by `Π S((dist − radius) /
 * fade)` (`S` the smoothstep), taken at the drawn point; a pin's fade adds at most `|d|·1.5 /
 * fade` to the singular values, which the bounds include.
 *
 * **Composition.** Records apply in priority order (then as given): each moves the point the one
 * before it left, so the composed map is injective where each one is. The positions are planet
 * meters, the moves tangent to the sphere at the moving point, added without renormalizing (the
 * GPU twin's arithmetic, `DEFORM_WGSL`, relative to an anchor); a point query reads the
 * direction of the moved point.
 *
 * **The forward map** (`forward`): where ground that stood at `y` is drawn, the inverse of `φ`,
 * by Newton's method from `φ` itself, for anything placed before the warp (P-043, _Pipeline
 * order_).
 *
 * Pure: no three.js.
 */
import * as exact from '../../core/exact';
import {
  childTiles,
  tileForDirection,
  tileKey,
  tileKeyString,
  tileSampleDirection,
  TILE_TEXELS,
} from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import { Vec3d } from '../../core/vec3d';
import { localFrame } from './frame';

/** The five brushes. */
export type DeformBrush = 'push' | 'pull' | 'pinch' | 'swell' | 'twist';
export const BRUSH_CODE: Record<DeformBrush, number> = {
  push: 1,
  pull: 2,
  pinch: 3,
  swell: 4,
  twist: 5,
};

/** A record's kind: one of the five brushes, or a baked page of a general field (WP-2.101b). */
export type DeformKind = DeformBrush | 'page';
/** A baked page's code in the records (after the brushes'). */
export const PAGE_CODE = 6;

/**
 * A baked displacement page (D-544, WP-2.101b): a general field that has no closed form (a
 * composition, a valley bent with its river), sampled on a square grid of `n` × `n` nodes
 * `spacing` m apart in the tangent plane at `center`, its coordinates `e = (P − C)·E` and
 * `n = (P − C)·N` of the planet point `P` (m) against the center `C` and its frame (east, north).
 * Each node holds the move `d = φ(x) − x` (m, east then north), read bilinearly; nothing moves
 * outside the grid, and `bakePage` makes the border's moves zero.
 */
export interface DeformPage {
  center: Vec3d;
  /** The frame's east and north at the center (unit). */
  east: Vec3d;
  north: Vec3d;
  spacing: number;
  /** Nodes per side (the grid spans `(n − 1) · spacing` m, centered). */
  n: number;
  /** Per node (row-major from the south-west), the move east then north (m). */
  move: Float32Array;
  /** The greatest move (m) and the inversion's greatest residual (m) where it was baked. */
  maxMove: number;
  residual: number;
}

/** Where a brush acts: along a line (spline or capsule) or round a center (disc); a page's grid. */
export type DeformFootprint =
  /** A polyline of unit directions (x, y, z per point), its segments at most `DEFORM.maxSegment` m. */
  | { kind: 'spline'; points: Float64Array }
  | { kind: 'capsule'; a: Readonly<Vec3d>; b: Readonly<Vec3d> }
  /** A disc; with `axis` (a unit tangent at the center), pinch and swell act across that axis. */
  | { kind: 'disc'; center: Readonly<Vec3d>; axis?: Readonly<Vec3d> }
  /** A baked page (brush `page`): its reach and amount are the page's half-span and greatest move. */
  | { kind: 'page'; page: DeformPage };

export interface DeformOperator {
  brush: DeformKind;
  footprint: DeformFootprint;
  /** How far the move reaches (m): from the line for push and pull, the disc's radius otherwise. */
  reach: number;
  /**
   * How strong: push and pull the greatest move (m, at a third of the reach); pinch and swell the
   * factor `k` (> 0) of the across coordinate at the center; twist the angle at the center (rad,
   * counterclockwise seen from above, either sign).
   */
  amount: number;
  /** Lower first; equal priorities in the order given. */
  priority?: number;
  /** What made it (the stack's sources; `test` for the tools' and tests' records). */
  source: { kind: string; ref: number };
}

/** A pin: where no brush moves the ground, faded over `fade` m beyond `radius`. */
export type DeformPin =
  | { kind: 'capsule'; a: Readonly<Vec3d>; b: Readonly<Vec3d>; radius: number; fade: number }
  | { kind: 'disc'; center: Readonly<Vec3d>; radius: number; fade: number };

/** Tuning (m, rad; D-545's bounds). */
export const DEFORM = {
  /** `det ∇φ` within [jMin, jMax] and the singular values within [sMin, sMax] (D-545). */
  jMin: 0.25,
  jMax: 4,
  sMin: 0.4,
  sMax: 2.5,
  /**
   * The longest move a record may make (m): the tiles read the moved ground within their
   * border, and the kernel's linear step from the move to the data's coordinates stays within
   * a few millimeters (D-645).
   */
  maxMove: 40,
  /** A spline's segments blend their directions over this share of the reach, at least `blendMin` m. */
  blend: 0.25,
  blendMin: 4,
  /** And over at least this many times the move. */
  blendMove: 4,
  /** A spline's longest segment (m). */
  maxSegment: 60,
} as const;

/** `B(t)`: the line brushes' profile, 0 at the line and at the reach, 1 at a third of it. */
export function lineProfile(t: number): number {
  return t <= 0 || t >= 1 ? 0 : 6.75 * t * (1 - t) * (1 - t);
}
/** `B′(t)`. */
export function lineProfileSlope(t: number): number {
  return t < 0 || t >= 1 ? 0 : 6.75 * (1 - t) * (1 - 3 * t);
}
/** `w(ρ) = (1 − ρ²)²`: the disc brushes' falloff. */
export function discFalloff(rho: number): number {
  if (rho >= 1) return 0;
  const q = 1 - rho * rho;
  return q * q;
}

/** Smoothstep 0..1. */
function smooth01(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  return t * t * (3 - 2 * t);
}

/** The singular values and the determinant a record's map stays within (closed form). */
export interface BrushBounds {
  sMin: number;
  sMax: number;
  jMin: number;
  jMax: number;
}

/** Singular values of a 2 × 2 matrix [[a, b], [c, d]]. */
export function singular2(a: number, b: number, c: number, d: number): [number, number] {
  const s1 = exact.hypot(a + d, c - b);
  const s2 = exact.hypot(a - d, c + b);
  return [Math.abs(s1 - s2) / 2, (s1 + s2) / 2];
}

/**
 * The bounds of a brush's map from its dimensionless amount (closed form, sampled finely over
 * the normalized footprint): push and pull `a / reach`, pinch and swell `k`, twist `θ`. For the
 * line brushes, the straight runs and the round ends; a spline's joints are checked on a raster.
 */
export function brushBounds(brush: DeformBrush, x: number): BrushBounds {
  let sMin = Infinity;
  let sMax = -Infinity;
  let jMin = Infinity;
  let jMax = -Infinity;
  const take = (s0: number, s1: number, j: number) => {
    sMin = Math.min(sMin, s0);
    sMax = Math.max(sMax, s1);
    jMin = Math.min(jMin, j);
    jMax = Math.max(jMax, j);
  };
  const N = 2000;
  if (brush === 'push' || brush === 'pull') {
    const s = brush === 'push' ? -1 : 1;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const n = 1 + s * x * lineProfileSlope(t);
      // Along a straight run, 1; round an end, the radial map's tangential stretch.
      const e = 1 + s * x * (t > 0 ? lineProfile(t) / t : 6.75);
      take(Math.min(n, 1), Math.max(n, 1), n);
      take(Math.min(n, e), Math.max(n, e), n * e);
    }
  } else if (brush === 'pinch' || brush === 'swell') {
    const k = brush === 'pinch' ? x : -x;
    // Radial: along the radius 1 + k (w + ρ w′), across it 1 + k w.
    for (let i = 0; i <= N; i++) {
      const r = i / N;
      const q = 1 - r * r;
      const rad = 1 + k * q * (1 - 5 * r * r);
      const tan = 1 + k * q * q;
      take(Math.min(rad, tan), Math.max(rad, tan), rad * tan);
    }
    // Across an axis: [[1, 0], [k y ∂w/∂x, 1 + k (w + y ∂w/∂y)]] over the unit disc.
    const M = 200;
    for (let i = -M; i <= M; i++)
      for (let j = 0; j <= M; j++) {
        const ax = i / M;
        const y = j / M;
        const r2 = ax * ax + y * y;
        if (r2 >= 1) continue;
        const q = 1 - r2;
        const w = q * q;
        const c = k * y * (-4 * q * ax);
        const d = 1 + k * (w + y * (-4 * q * y));
        const [s0, s1] = singular2(1, 0, c, d);
        take(s0, s1, d);
      }
  } else {
    // A twist: a shear γ = r θ′(r) = −4 θ ρ² (1 − ρ²) in the polar frame, the determinant 1.
    for (let i = 0; i <= N; i++) {
      const r = i / N;
      const g = Math.abs(4 * x * r * r * (1 - r * r));
      const s1 = (g + Math.sqrt(g * g + 4)) / 2;
      take(1 / s1, s1, 1);
    }
  }
  return { sMin, sMax, jMin, jMax };
}

/** Whether bounds keep within D-545's. */
export function withinLimits(b: BrushBounds): boolean {
  return (
    b.jMin >= DEFORM.jMin - 1e-9 &&
    b.jMax <= DEFORM.jMax + 1e-9 &&
    b.sMin >= DEFORM.sMin - 1e-9 &&
    b.sMax <= DEFORM.sMax + 1e-9
  );
}

/** The largest dimensionless amount of each brush within D-545's bounds (by bisection). */
export const BRUSH_LIMITS: Record<DeformBrush, number> = (() => {
  const out = {} as Record<DeformBrush, number>;
  for (const brush of Object.keys(BRUSH_CODE) as DeformBrush[]) {
    let lo = 0;
    let hi = 4;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (withinLimits(brushBounds(brush, mid))) lo = mid;
      else hi = mid;
    }
    out[brush] = Math.floor(lo * 1e4) / 1e4;
  }
  return out;
})();

/** A record's dimensionless amount (`brushBounds`'s `x`); 0 for a page. */
export function dimensionless(op: DeformOperator): number {
  if (op.brush === 'page') return 0;
  return op.brush === 'push' || op.brush === 'pull' ? op.amount / op.reach : op.amount;
}

/** The greatest move a record makes (m). */
export function greatestMove(op: DeformOperator): number {
  switch (op.brush) {
    case 'page':
      return op.footprint.kind === 'page' ? op.footprint.page.maxMove : 0;
    case 'push':
    case 'pull':
      return Math.abs(op.amount);
    case 'pinch':
    case 'swell': {
      // max over ρ of ρ (1 − ρ²)² · k · Rb: at ρ² = 1/5.
      return Math.abs(op.amount) * op.reach * Math.sqrt(0.2) * 0.64;
    }
    case 'twist': {
      // max over ρ of 2 ρ sin(θ w / 2) · Rb.
      let m = 0;
      for (let i = 0; i <= 200; i++) {
        const r = i / 200;
        m = Math.max(m, 2 * r * Math.abs(exact.sin((op.amount * discFalloff(r)) / 2)));
      }
      return m * op.reach;
    }
  }
}

// ---- The baked records -------------------------------------------------------------------

/** Floats per record header: brush, footprint, reach, amount, blend, segments, sphere (c, r). */
export const DEFORM_HEAD = 10;
/** Floats per segment (a, b unit directions) and per disc (center, axis or 0). */
export const DEFORM_SEG = 6;
/** Floats per pin: kind (1 capsule, 2 disc), a, b (b = a for a disc), radius, fade. */
export const DEFORM_PIN = 9;
export const DEFORM_FOOT = { line: 1, disc: 2, axis: 3, page: 4 } as const;

function tangentOf(v: Vec3d, up: Readonly<Vec3d>): Vec3d {
  return v.addScaled(up, -v.dot(up));
}

/**
 * The records baked once (the stack's D-500): each a header and its segments or disc, in
 * application order, and the pins; listed per level-6 tile by their bounding caps.
 */
export class DeformField {
  readonly ops: readonly DeformOperator[];
  readonly pins: readonly DeformPin[];
  /** Per record (application order): its header and geometry, unit directions. */
  readonly records: Float64Array[];
  /** Per record: the bounding cap's center (unit) and angular radius, with the reach. */
  private readonly caps: Float64Array;
  /** Per pin, flattened (DEFORM_PIN each). */
  readonly pinData: Float64Array;
  private readonly pinCaps: Float64Array;
  private readonly tileCache = new Map<string, Int32Array>();

  constructor(
    readonly radius: number,
    ops: readonly DeformOperator[],
    pins: readonly DeformPin[] = [],
  ) {
    const order = ops
      .map((op, i) => ({ op, i }))
      .sort((a, b) => (a.op.priority ?? 0) - (b.op.priority ?? 0) || a.i - b.i)
      .map(({ op }) => op);
    this.ops = order;
    this.pins = pins;
    this.records = order.map((op) => bakeRecord(op, radius));
    this.caps = new Float64Array(order.length * 4);
    this.records.forEach((r, i) => {
      this.caps.set([r[6]!, r[7]!, r[8]!, r[9]! / radius], i * 4);
    });
    this.pinData = new Float64Array(pins.length * DEFORM_PIN);
    this.pinCaps = new Float64Array(pins.length * 4);
    pins.forEach((p, i) => {
      const a = p.kind === 'capsule' ? p.a : p.center;
      const b = p.kind === 'capsule' ? p.b : p.center;
      this.pinData.set(
        [p.kind === 'capsule' ? 1 : 2, a.x, a.y, a.z, b.x, b.y, b.z, p.radius, p.fade],
        i * DEFORM_PIN,
      );
      const c = a.clone().add(b).normalize();
      const ang = Math.max(exact.acos(Math.min(1, c.dot(a))), exact.acos(Math.min(1, c.dot(b))));
      this.pinCaps.set([c.x, c.y, c.z, ang + (p.radius + p.fade) / radius], i * 4);
    });
  }

  get count(): number {
    return this.records.length;
  }

  /** The records whose reach meets a cap round `c` of angular radius `angle` (rad). */
  recordsNear(c: Readonly<Vec3d>, angle: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.records.length; i++) {
      const o = i * 4;
      const dot = c.x * this.caps[o]! + c.y * this.caps[o + 1]! + c.z * this.caps[o + 2]!;
      if (exact.acos(Math.min(1, dot)) <= angle + this.caps[o + 3]!) out.push(i);
    }
    return out;
  }

  /** The pins that reach a cap round `c` of angular radius `angle` (rad). */
  pinsNear(c: Readonly<Vec3d>, angle: number): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.pins.length; i++) {
      const o = i * 4;
      const dot = c.x * this.pinCaps[o]! + c.y * this.pinCaps[o + 1]! + c.z * this.pinCaps[o + 2]!;
      if (exact.acos(Math.min(1, dot)) <= angle + this.pinCaps[o + 3]!) out.push(i);
    }
    return out;
  }

  /** The records that reach tile `t` (any level), in application order. */
  forTile(t: TileKey): Int32Array {
    if (this.records.length === 0) return EMPTY;
    const key = tileKeyString(t);
    let list = this.tileCache.get(key);
    if (!list) {
      const { c, angle } = capOf(t, this.radius);
      list = Int32Array.from(this.recordsNear(c, angle));
      if (this.tileCache.size > 4096) this.tileCache.clear();
      this.tileCache.set(key, list);
    }
    return list;
  }

  /** The pins that reach tile `t`. */
  pinsForTile(t: TileKey): Int32Array {
    if (this.pins.length === 0) return EMPTY;
    const { c, angle } = capOf(t, this.radius);
    return Int32Array.from(this.pinsNear(c, angle));
  }

  /**
   * The total move at planet point `X` (m, absolute), the records `list` (default every one
   * reaching the point's level-6 tile) and the pins `pins`: the vector (m) from `X` to the
   * point whose unedited ground is drawn at `X`. Writes into `out`.
   */
  move(
    X: Readonly<Vec3d>,
    out = new Vec3d(),
    list?: ArrayLike<number>,
    pins?: ArrayLike<number>,
  ): Vec3d {
    out.set(0, 0, 0);
    if (this.records.length === 0) return out;
    const dir = X.clone().normalize();
    const recs = list ?? this.forTile(tileForDirection(dir, 6));
    if (recs.length === 0) return out;
    const mask = this.mask(X, pins ?? this.pinsNear(dir, 0));
    if (mask <= 0) return out;
    const P = X.clone();
    const d = new Vec3d();
    for (let k = 0; k < recs.length; k++) {
      recordMove(this.records[recs[k]!]!, P, this.radius, d);
      P.addScaled(d, mask);
    }
    return out.copy(P).sub(X);
  }

  /** The pins' mask at planet point `X` (m): 0 inside a pin, 1 beyond every pin's fade. */
  mask(X: Readonly<Vec3d>, pins: ArrayLike<number>): number {
    let m = 1;
    const up = X.clone().normalize();
    for (let k = 0; k < pins.length; k++) {
      const o = pins[k]! * DEFORM_PIN;
      const pd = this.pinData;
      const dist = segmentTangentDistance(
        X,
        up,
        pd[o + 1]! * this.radius,
        pd[o + 2]! * this.radius,
        pd[o + 3]! * this.radius,
        pd[o + 4]! * this.radius,
        pd[o + 5]! * this.radius,
        pd[o + 6]! * this.radius,
      );
      m *= smooth01((dist - pd[o + 7]!) / Math.max(1e-6, pd[o + 8]!));
      if (m <= 0) return 0;
    }
    return m;
  }

  /** `φ(dir)`: the unit direction whose unedited ground is drawn at `dir`. */
  source(dir: Readonly<Vec3d>, out = new Vec3d()): Vec3d {
    if (this.records.length === 0) return out.copy(dir);
    const X = dir.clone().normalize().scale(this.radius);
    const m = this.move(X);
    return out.copy(X).add(m).normalize();
  }

  /**
   * The forward map (P-043): the direction where the ground that stood at `dir` is drawn, the
   * inverse of `source`, by Newton's method on the tangent plane (the Jacobian by central
   * differences of `source`); within `tol` m.
   */
  forward(dir: Readonly<Vec3d>, tol = 1e-4, out = new Vec3d()): Vec3d {
    const y = dir.clone().normalize();
    if (this.records.length === 0) return out.copy(y);
    const R = this.radius;
    const { east, north } = localFrame(y);
    const at = (e: number, n: number) =>
      y
        .clone()
        .addScaled(east, e / R)
        .addScaled(north, n / R)
        .normalize();
    const coords = (d: Vec3d): [number, number] => {
      const p = d.clone().scale(1 / d.dot(y));
      return [p.dot(east) * R, p.dot(north) * R];
    };
    let xe = 0;
    let xn = 0;
    const h = 0.05;
    for (let it = 0; it < 30; it++) {
      const [fe, fn] = coords(this.source(at(xe, xn)));
      const re = fe;
      const rn = fn;
      if (exact.hypot(re, rn) < tol) break;
      const [ae, an] = coords(this.source(at(xe + h, xn)));
      const [be, bn] = coords(this.source(at(xe - h, xn)));
      const [ce, cn] = coords(this.source(at(xe, xn + h)));
      const [de, dn] = coords(this.source(at(xe, xn - h)));
      const j00 = (ae - be) / (2 * h);
      const j10 = (an - bn) / (2 * h);
      const j01 = (ce - de) / (2 * h);
      const j11 = (cn - dn) / (2 * h);
      const det = j00 * j11 - j01 * j10;
      if (!(Math.abs(det) > 1e-12)) break;
      xe -= (j11 * re - j01 * rn) / det;
      xn -= (-j10 * re + j00 * rn) / det;
    }
    return out.copy(at(xe, xn));
  }
}

const EMPTY = new Int32Array(0);

/** A tile's bounding cap: its center's direction and the angle to its farthest corner. */
function capOf(t: TileKey, R: number): { c: Vec3d; angle: number } {
  const T = TILE_TEXELS;
  const c = tileSampleDirection(t, T / 2, T / 2);
  let angle = 0;
  for (const [x, y] of [
    [0, 0],
    [T, 0],
    [0, T],
    [T, T],
  ] as const)
    angle = Math.max(angle, exact.acos(Math.min(1, c.dot(tileSampleDirection(t, x, y)))));
  // The stencils' samples beyond the edge (two each way, and one for the slope) and the moves
  // a composed point can make before a later record reads it.
  angle += (3 * (Math.PI / 2)) / (T << t.level) + (4 * DEFORM.maxMove) / R;
  return { c, angle };
}

/** The level-6 tiles under a tile of a coarser level (its own key at 6 and finer). */
export function level6Under(t: TileKey): TileKey[] {
  if (t.level >= 6) {
    const s = t.level - 6;
    return [tileKey(t.face, 6, t.x >> s, t.y >> s)];
  }
  return childTiles(t).flatMap(level6Under);
}

/** A record's baked form: the header and its geometry (unit directions). */
function bakeRecord(op: DeformOperator, R: number): Float64Array {
  const f = op.footprint;
  if (f.kind === 'page' || op.brush === 'page') {
    if (f.kind !== 'page' || op.brush !== 'page') throw new Error('deform: a page needs a page');
    return bakePageRecord(f.page, R);
  }
  if (!(op.reach > 0)) throw new Error('deform: a record needs a reach');
  if (op.brush !== 'twist' && !(op.amount > 0))
    throw new Error(`deform: ${op.brush} needs a positive amount`);
  const segs: number[] = [];
  let foot: number = DEFORM_FOOT.line;
  if (f.kind === 'spline') {
    const p = f.points;
    if (p.length < 6) throw new Error('deform: a spline needs two points');
    for (let i = 0; i + 5 < p.length; i += 3)
      segs.push(p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!, p[i + 4]!, p[i + 5]!);
  } else if (f.kind === 'capsule') {
    segs.push(f.a.x, f.a.y, f.a.z, f.b.x, f.b.y, f.b.z);
  } else {
    foot = f.axis ? DEFORM_FOOT.axis : DEFORM_FOOT.disc;
    const ax = f.axis ? tangentOf(f.axis.clone(), f.center).normalize() : new Vec3d(0, 0, 0);
    segs.push(f.center.x, f.center.y, f.center.z, ax.x, ax.y, ax.z);
  }
  const isLine = foot === DEFORM_FOOT.line;
  if (isLine !== (op.brush === 'push' || op.brush === 'pull'))
    throw new Error(`deform: ${op.brush} needs a ${isLine ? 'disc' : 'spline or capsule'}`);
  const n = segs.length / DEFORM_SEG;
  // The bounding sphere: the points' mean, out to the farthest point, plus the reach.
  let cx = 0;
  let cy = 0;
  let cz = 0;
  const pts = isLine ? n * 2 : 1;
  for (let k = 0; k < n; k++) {
    cx += segs[k * 6]! + (isLine ? segs[k * 6 + 3]! : 0);
    cy += segs[k * 6 + 1]! + (isLine ? segs[k * 6 + 4]! : 0);
    cz += segs[k * 6 + 2]! + (isLine ? segs[k * 6 + 5]! : 0);
  }
  const c = new Vec3d(cx / pts, cy / pts, cz / pts).normalize();
  let rad = 0;
  for (let k = 0; k < n; k++)
    for (const e of isLine ? [0, 3] : [0])
      rad = Math.max(
        rad,
        exact.hypot(
          segs[k * 6 + e]! - c.x,
          segs[k * 6 + e + 1]! - c.y,
          segs[k * 6 + e + 2]! - c.z,
        ) * R,
      );
  const blend = Math.max(
    DEFORM.blendMin,
    DEFORM.blend * op.reach,
    DEFORM.blendMove * Math.abs(op.amount),
  );
  const head = [
    BRUSH_CODE[op.brush],
    foot,
    op.reach,
    op.amount,
    blend,
    n,
    c.x,
    c.y,
    c.z,
    rad + op.reach + 1,
  ];
  return Float64Array.from([...head, ...segs]);
}

/** Distance (m) in the tangent plane at `X` (up `up`) from planet point `X` to the segment A–B (m). */
function segmentTangentDistance(
  X: Readonly<Vec3d>,
  up: Readonly<Vec3d>,
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
): number {
  const ux = bx - ax;
  const uy = by - ay;
  const uz = bz - az;
  const px = X.x - ax;
  const py = X.y - ay;
  const pz = X.z - az;
  const len2 = ux * ux + uy * uy + uz * uz;
  const t = len2 > 1e-12 ? Math.min(1, Math.max(0, (px * ux + py * uy + pz * uz) / len2)) : 0;
  const vx = px - t * ux;
  const vy = py - t * uy;
  const vz = pz - t * uz;
  const r = vx * up.x + vy * up.y + vz * up.z;
  return exact.hypot(vx - r * up.x, vy - r * up.y, vz - r * up.z);
}

/**
 * One record's move at planet point `P` (m, absolute): written into `d` (m, tangent at `P`).
 * The same arithmetic as `DEFORM_WGSL`'s `dRecord`, in float64.
 */
export function recordMove(rec: Float64Array, P: Readonly<Vec3d>, R: number, d: Vec3d): Vec3d {
  d.set(0, 0, 0);
  const sx = rec[6]! * R - P.x;
  const sy = rec[7]! * R - P.y;
  const sz = rec[8]! * R - P.z;
  if (sx * sx + sy * sy + sz * sz > rec[9]! * rec[9]!) return d;
  const brush = rec[0]!;
  const foot = rec[1]!;
  const reach = rec[2]!;
  const amount = rec[3]!;
  if (foot === DEFORM_FOOT.page) return pageMove(rec, P, R, d);
  const plen = exact.hypot(P.x, P.y, P.z);
  const ux = P.x / plen;
  const uy = P.y / plen;
  const uz = P.z / plen;
  if (foot === DEFORM_FOOT.line) {
    const blend = rec[4]!;
    const n = rec[5]!;
    // The nearest distance, then the directions of the segments within the blend, weighted.
    let D = Infinity;
    for (let k = 0; k < n; k++) {
      const o = DEFORM_HEAD + k * DEFORM_SEG;
      const g = footVector(rec, o, P, R, ux, uy, uz);
      D = Math.min(D, g[3]);
    }
    if (D >= reach) return d;
    let gx = 0;
    let gy = 0;
    let gz = 0;
    let wsum = 0;
    for (let k = 0; k < n; k++) {
      const o = DEFORM_HEAD + k * DEFORM_SEG;
      const g = footVector(rec, o, P, R, ux, uy, uz);
      const q = 1 - (g[3] - D) / blend;
      if (q <= 0 || g[3] < 1e-9) continue;
      const w = q * q * q;
      gx += (w * g[0]) / g[3];
      gy += (w * g[1]) / g[3];
      gz += (w * g[2]) / g[3];
      wsum += w;
    }
    if (wsum <= 0) return d;
    const s = (brush === BRUSH_CODE.push ? -1 : 1) * amount * lineProfile(D / reach);
    return d.set((s * gx) / wsum, (s * gy) / wsum, (s * gz) / wsum);
  }
  // A disc: v = tangent(P − C), ρ = |v| / reach.
  const o = DEFORM_HEAD;
  let vx = P.x - rec[o]! * R;
  let vy = P.y - rec[o + 1]! * R;
  let vz = P.z - rec[o + 2]! * R;
  const r0 = vx * ux + vy * uy + vz * uz;
  vx -= r0 * ux;
  vy -= r0 * uy;
  vz -= r0 * uz;
  const r = exact.hypot(vx, vy, vz);
  const rho = r / reach;
  if (rho >= 1) return d;
  const w = discFalloff(rho);
  if (brush === BRUSH_CODE.twist) {
    const th = -amount * w;
    const c = exact.cos(th) - 1;
    const sn = exact.sin(th);
    // v rotated by th about up: v cos + (up × v) sin; the move is that minus v.
    const cx = uy * vz - uz * vy;
    const cy = uz * vx - ux * vz;
    const cz = ux * vy - uy * vx;
    return d.set(vx * c + cx * sn, vy * c + cy * sn, vz * c + cz * sn);
  }
  const k = (brush === BRUSH_CODE.pinch ? 1 : -1) * amount * w;
  if (foot === DEFORM_FOOT.disc) return d.set(k * vx, k * vy, k * vz);
  // Across the axis: ŷ = normalize(up × axis), y = v · ŷ.
  const ex = rec[o + 3]!;
  const ey = rec[o + 4]!;
  const ez = rec[o + 5]!;
  let yx = uy * ez - uz * ey;
  let yy = uz * ex - ux * ez;
  let yz = ux * ey - uy * ex;
  const yl = exact.hypot(yx, yy, yz);
  yx /= yl;
  yy /= yl;
  yz /= yl;
  const y = vx * yx + vy * yy + vz * yz;
  return d.set(k * y * yx, k * y * yy, k * y * yz);
}

/** The tangent vector from the foot on segment at `o` to `P` and its length: [x, y, z, len]. */
const footOut = [0, 0, 0, 0] as [number, number, number, number];
function footVector(
  rec: Float64Array,
  o: number,
  P: Readonly<Vec3d>,
  R: number,
  ux: number,
  uy: number,
  uz: number,
): [number, number, number, number] {
  const ax = rec[o]! * R;
  const ay = rec[o + 1]! * R;
  const az = rec[o + 2]! * R;
  const bx = rec[o + 3]! * R - ax;
  const by = rec[o + 4]! * R - ay;
  const bz = rec[o + 5]! * R - az;
  const px = P.x - ax;
  const py = P.y - ay;
  const pz = P.z - az;
  const len2 = bx * bx + by * by + bz * bz;
  const t = len2 > 1e-12 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / len2)) : 0;
  let vx = px - t * bx;
  let vy = py - t * by;
  let vz = pz - t * bz;
  const r = vx * ux + vy * uy + vz * uz;
  vx -= r * ux;
  vy -= r * uy;
  vz -= r * uz;
  footOut[0] = vx;
  footOut[1] = vy;
  footOut[2] = vz;
  footOut[3] = exact.hypot(vx, vy, vz);
  return footOut;
}

// ---- Baked pages (WP-2.101b) -----------------------------------------------------------------

/** The baked pages' figures (D-544): 8 to 16 m nodes, the flow in small steps, the inversion. */
export const PAGE = {
  /** The node spacing a page takes unless told (m). */
  spacing: 12,
  /** Integration steps of the flow over its unit time (RK4). */
  steps: 16,
  /** The inversion: fixed-point iterations, their relaxation and the tolerance (m). */
  iterations: 200,
  relax: 0.6,
  tolerance: 1e-4,
  /** A border node may move at most this much (m): the page ends where its field does. */
  border: 1e-3,
};

/** A velocity field in a page's tangent frame: (e, n) m → (ve, vn) m per unit time. */
export type PageVelocity = (e: number, n: number) => readonly [number, number];

/**
 * Bakes a general field into a page (D-544, WP-2.101b): the ground at `y` flows along `velocity`
 * for one unit of time in `PAGE.steps` small steps (RK4), so it is drawn at `Φ(y)`; the page holds
 * the drawn-to-source map `φ = Φ⁻¹`, found at each node `x` by the relaxed fixed-point iteration
 * `y ← y + ω (x − Φ(y))`, which converges while `∇Φ` keeps within D-545's bounds. The field must
 * vanish at the page's border (`PAGE.border`); a page whose border moves throws. `half` is the
 * half-span (m) of the square grid round `center`.
 */
export function bakePage(
  center: Readonly<Vec3d>,
  half: number,
  velocity: PageVelocity,
  opts: { spacing?: number; steps?: number; iterations?: number; relax?: number } = {},
): DeformPage {
  const spacing = opts.spacing ?? PAGE.spacing;
  const steps = opts.steps ?? PAGE.steps;
  const iterations = opts.iterations ?? PAGE.iterations;
  const relax = opts.relax ?? PAGE.relax;
  const n = 2 * Math.ceil(half / spacing) + 1;
  const h0 = ((n - 1) / 2) * spacing;
  const c = center.clone().normalize();
  const { east, north } = localFrame(c);
  const flow = (e: number, nn: number): [number, number] => {
    let x = e;
    let y = nn;
    const dt = 1 / steps;
    for (let k = 0; k < steps; k++) {
      const [a0, b0] = velocity(x, y);
      const [a1, b1] = velocity(x + (dt / 2) * a0, y + (dt / 2) * b0);
      const [a2, b2] = velocity(x + (dt / 2) * a1, y + (dt / 2) * b1);
      const [a3, b3] = velocity(x + dt * a2, y + dt * b2);
      x += (dt / 6) * (a0 + 2 * a1 + 2 * a2 + a3);
      y += (dt / 6) * (b0 + 2 * b1 + 2 * b2 + b3);
    }
    return [x, y];
  };
  const move = new Float32Array(2 * n * n);
  let maxMove = 0;
  let residual = 0;
  let border = 0;
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const xe = -h0 + i * spacing;
      const xn = -h0 + j * spacing;
      let ye = xe;
      let yn = xn;
      let r = Infinity;
      for (let it = 0; it < iterations; it++) {
        const [fe, fn] = flow(ye, yn);
        const re = xe - fe;
        const rn = xn - fn;
        r = exact.hypot(re, rn);
        if (r < PAGE.tolerance) break;
        ye += relax * re;
        yn += relax * rn;
      }
      const de = ye - xe;
      const dn = yn - xn;
      move[2 * (j * n + i)] = de;
      move[2 * (j * n + i) + 1] = dn;
      const m = exact.hypot(de, dn);
      maxMove = Math.max(maxMove, m);
      residual = Math.max(residual, r);
      if (i === 0 || j === 0 || i === n - 1 || j === n - 1) border = Math.max(border, m);
    }
  if (border > PAGE.border)
    throw new Error(
      `deform: a page's border moves ${border.toFixed(3)} m; its field must end inside`,
    );
  return { center: c, east, north, spacing, n, move, maxMove, residual };
}

/** The operator of a baked page, to list with the brushes (its priority among theirs). */
export function pageOperator(page: DeformPage, priority = 0, ref = 0): DeformOperator {
  const half = ((page.n - 1) / 2) * page.spacing;
  return {
    brush: 'page',
    footprint: { kind: 'page', page },
    reach: half,
    amount: page.maxMove,
    priority,
    source: { kind: 'page', ref },
  };
}

/**
 * A page's record: the header (brush `PAGE_CODE`, foot `page`, half-span, spacing, nodes per side,
 * the groups of six that follow, the bounding sphere), then its frame (east, north) and its nodes'
 * moves, padded to a group of six.
 */
function bakePageRecord(page: DeformPage, R: number): Float64Array {
  const n = page.n;
  const half = ((n - 1) / 2) * page.spacing;
  const words = 6 + 2 * n * n;
  const groups = Math.ceil(words / DEFORM_SEG);
  const out = new Float64Array(DEFORM_HEAD + groups * DEFORM_SEG);
  const c = page.center;
  out.set([PAGE_CODE, DEFORM_FOOT.page, half, page.spacing, n, groups, c.x, c.y, c.z], 0);
  out[9] = half * Math.SQRT2 + 1;
  void R;
  const e = page.east;
  const no = page.north;
  out.set([e.x, e.y, e.z, no.x, no.y, no.z], DEFORM_HEAD);
  for (let k = 0; k < 2 * n * n; k++) out[DEFORM_HEAD + 6 + k] = page.move[k]!;
  return out;
}

/** A page's move at planet point `P` (m): its nodes bilinear, 0 off the grid. `DEFORM_WGSL`'s twin. */
function pageMove(rec: Float64Array, P: Readonly<Vec3d>, R: number, d: Vec3d): Vec3d {
  const half = rec[2]!;
  const s = rec[3]!;
  const n = rec[4]!;
  const vx = P.x - rec[6]! * R;
  const vy = P.y - rec[7]! * R;
  const vz = P.z - rec[8]! * R;
  const o = DEFORM_HEAD;
  const fx = (vx * rec[o]! + vy * rec[o + 1]! + vz * rec[o + 2]! + half) / s;
  const fy = (vx * rec[o + 3]! + vy * rec[o + 4]! + vz * rec[o + 5]! + half) / s;
  if (!(fx >= 0 && fy >= 0 && fx <= n - 1 && fy <= n - 1)) return d.set(0, 0, 0);
  const x0 = Math.min(n - 2, Math.floor(fx));
  const y0 = Math.min(n - 2, Math.floor(fy));
  const tx = fx - x0;
  const ty = fy - y0;
  const at = (i: number, j: number, k: number) => rec[o + 6 + 2 * (j * n + i) + k]!;
  const lerp2 = (k: number) =>
    (1 - ty) * ((1 - tx) * at(x0, y0, k) + tx * at(x0 + 1, y0, k)) +
    ty * ((1 - tx) * at(x0, y0 + 1, k) + tx * at(x0 + 1, y0 + 1, k));
  const de = lerp2(0);
  const dn = lerp2(1);
  return d.set(
    de * rec[o]! + dn * rec[o + 3]!,
    de * rec[o + 1]! + dn * rec[o + 4]!,
    de * rec[o + 2]! + dn * rec[o + 5]!,
  );
}

/**
 * The record check of a page: no closed form, so its own map on a raster `step` m apart over the
 * grid (the determinant and singular values by central differences), widened by the pins as a
 * brush's are.
 */
function pageCheck(field: DeformField, index: number, step: number): RecordReport {
  const R = field.radius;
  const rec = field.records[index]!;
  const op = field.ops[index]!;
  const half = rec[2]!;
  const o = DEFORM_HEAD;
  const E = new Vec3d(rec[o]!, rec[o + 1]!, rec[o + 2]!);
  const N = new Vec3d(rec[o + 3]!, rec[o + 4]!, rec[o + 5]!);
  const C = new Vec3d(rec[6]!, rec[7]!, rec[8]!);
  const U = C.clone();
  const point = (e: number, n: number, out: Vec3d) => {
    const up = Math.sqrt(Math.max(0, R * R - e * e - n * n)) - R;
    return out.copy(C).scale(R).addScaled(E, e).addScaled(N, n).addScaled(U, up);
  };
  const P = new Vec3d();
  const d = new Vec3d();
  const src = (e: number, n: number): [number, number] => {
    point(e, n, P);
    pageMove(rec, P, R, d);
    return [e + d.dot(E), n + d.dot(N)];
  };
  const b: BrushBounds = { sMin: Infinity, sMax: -Infinity, jMin: Infinity, jMax: -Infinity };
  let worstAt = C.clone();
  const h = Math.min(0.25, step / 8);
  const m = Math.ceil(half / step);
  for (let j = -m; j <= m; j++)
    for (let i = -m; i <= m; i++) {
      const e = Math.max(-half + h, Math.min(half - h, i * step));
      const n = Math.max(-half + h, Math.min(half - h, j * step));
      const [ae, an] = src(e + h, n);
      const [be, bn] = src(e - h, n);
      const [ce, cn] = src(e, n + h);
      const [de, dn] = src(e, n - h);
      const a = (ae - be) / (2 * h);
      const bq = (ce - de) / (2 * h);
      const cq = (an - bn) / (2 * h);
      const dq = (cn - dn) / (2 * h);
      const det = a * dq - bq * cq;
      const [s0, s1] = singular2(a, bq, cq, dq);
      b.sMin = Math.min(b.sMin, s0);
      b.sMax = Math.max(b.sMax, s1);
      b.jMax = Math.max(b.jMax, det);
      if (det < b.jMin) {
        b.jMin = det;
        worstAt = point(e, n, new Vec3d()).normalize();
      }
    }
  const move = greatestMove(op);
  let eps = 0;
  for (const p of field.pinsNear(C, rec[9]! / R)) eps += (move * 1.5) / field.pins[p]!.fade;
  const dj = (2 * b.sMax + eps) * eps;
  const bounds: BrushBounds = {
    sMin: b.sMin - eps,
    sMax: b.sMax + eps,
    jMin: b.jMin - dj,
    jMax: b.jMax + dj,
  };
  const folds = bounds.jMin <= 0 || bounds.sMin <= 0;
  let problem = '';
  if (folds) problem = `folds: det ${bounds.jMin.toFixed(3)}`;
  else if (!withinLimits(bounds))
    problem = `outside D-545: det ${bounds.jMin.toFixed(3)}..${bounds.jMax.toFixed(3)}, σ ${bounds.sMin.toFixed(3)}..${bounds.sMax.toFixed(3)}`;
  else if (move > DEFORM.maxMove + 1e-9)
    problem = `moves ${move.toFixed(1)} m (> ${DEFORM.maxMove})`;
  return { index, brush: 'page', bounds, folds, ok: problem === '', problem, worstAt };
}

// ---- Checks --------------------------------------------------------------------------------

/** What `recordCheck` finds of one record. */
export interface RecordReport {
  index: number;
  brush: DeformKind;
  /** The bounds: closed form, widened by the pins' fades, and a spline's joints from a raster. */
  bounds: BrushBounds;
  /** The determinant goes to zero or below: the map folds. */
  folds: boolean;
  /** Within D-545's bounds and `DEFORM.maxMove`. */
  ok: boolean;
  /** What is wrong, or ''. */
  problem: string;
  /** Where the raster found its worst determinant (unit direction), for a spline. */
  worstAt?: Vec3d;
}

/**
 * The record check (P-043's _analytic records_): each record's bounds from its parameters —
 * closed form for the profile (`brushBounds`), widened by the pins that reach it by
 * `move · 1.5 / fade` — and for a spline, its joints and legs on a raster `step` m apart within
 * its reach (the determinant and the singular values of the record's own map by central
 * differences), where its segments' directions blend. A fold is a determinant at or under 0.
 */
export function recordCheck(field: DeformField, step = 2): RecordReport[] {
  const R = field.radius;
  return field.ops.map((op, index): RecordReport => {
    const rec = field.records[index]!;
    if (op.brush === 'page') return pageCheck(field, index, step);
    const x = dimensionless(op);
    const b = brushBounds(op.brush, Math.abs(x));
    const move = greatestMove(op);
    // The pins near the record widen the bounds by the move times the mask's steepest slope.
    const c = new Vec3d(rec[6]!, rec[7]!, rec[8]!);
    let eps = 0;
    for (const p of field.pinsNear(c, rec[9]! / R)) eps += (move * 1.5) / field.pins[p]!.fade;
    // A perturbation E of the Jacobian (|E| ≤ eps) moves each singular value by at most eps and
    // the determinant by at most (2 σmax + eps) eps.
    const dj = (2 * b.sMax + eps) * eps;
    let bounds: BrushBounds = {
      sMin: b.sMin - eps,
      sMax: b.sMax + eps,
      jMin: b.jMin - dj,
      jMax: b.jMax + dj,
    };
    let worstAt: Vec3d | undefined;
    if (op.footprint.kind === 'spline') {
      const r = splineRaster(rec, R, op.reach, step);
      bounds = {
        sMin: Math.min(bounds.sMin, r.sMin - eps),
        sMax: Math.max(bounds.sMax, r.sMax + eps),
        jMin: Math.min(bounds.jMin, r.jMin),
        jMax: Math.max(bounds.jMax, r.jMax),
      };
      worstAt = r.worstAt;
    }
    const folds = bounds.jMin <= 0 || bounds.sMin <= 0;
    let problem = '';
    if (folds) problem = `folds: det ${bounds.jMin.toFixed(3)}`;
    else if (!withinLimits(bounds))
      problem = `outside D-545: det ${bounds.jMin.toFixed(3)}..${bounds.jMax.toFixed(3)}, σ ${bounds.sMin.toFixed(3)}..${bounds.sMax.toFixed(3)}`;
    else if (move > DEFORM.maxMove + 1e-9)
      problem = `moves ${move.toFixed(1)} m (> ${DEFORM.maxMove})`;
    return {
      index,
      brush: op.brush,
      bounds,
      folds,
      ok: problem === '',
      problem,
      ...(worstAt ? { worstAt } : {}),
    };
  });
}

/** A spline record's own map on a raster round its points and segments: the Jacobian's extremes. */
function splineRaster(
  rec: Float64Array,
  R: number,
  reach: number,
  step: number,
): BrushBounds & { worstAt: Vec3d } {
  const n = rec[5]!;
  let sMin = Infinity;
  let sMax = -Infinity;
  let jMin = Infinity;
  let jMax = -Infinity;
  let worstAt = new Vec3d(rec[6]!, rec[7]!, rec[8]!);
  const d = new Vec3d();
  const h = Math.min(0.25, step / 8);
  const seen = new Set<string>();
  for (let k = 0; k <= n; k++) {
    // Round each point: a square raster of the reach.
    const o = DEFORM_HEAD + Math.min(k, n - 1) * DEFORM_SEG + (k === n ? 3 : 0);
    const c = new Vec3d(rec[o]!, rec[o + 1]!, rec[o + 2]!);
    const { east, north } = localFrame(c);
    const m = Math.ceil(reach / step);
    for (let i = -m; i <= m; i++)
      for (let j = -m; j <= m; j++) {
        const e = i * step;
        const nn = j * step;
        const q = c
          .clone()
          .addScaled(east, e / R)
          .addScaled(north, nn / R)
          .normalize();
        const key = `${Math.round((q.x * R) / step)},${Math.round((q.y * R) / step)},${Math.round((q.z * R) / step)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const src = (de: number, dn: number): [number, number] => {
          const X = q
            .clone()
            .addScaled(east, de / R)
            .addScaled(north, dn / R)
            .normalize()
            .scale(R);
          recordMove(rec, X, R, d);
          const S = X.add(d);
          const rel = S.clone()
            .scale((1 / S.dot(c)) * R)
            .sub(c.clone().scale(R));
          return [rel.dot(east), rel.dot(north)];
        };
        const [ae, an] = src(h, 0);
        const [be, bn] = src(-h, 0);
        const [ce, cn] = src(0, h);
        const [de, dn] = src(0, -h);
        const a = (ae - be) / (2 * h);
        const bq = (ce - de) / (2 * h);
        const cq = (an - bn) / (2 * h);
        const dq = (cn - dn) / (2 * h);
        const det = a * dq - bq * cq;
        const [s0, s1] = singular2(a, bq, cq, dq);
        sMin = Math.min(sMin, s0);
        sMax = Math.max(sMax, s1);
        jMax = Math.max(jMax, det);
        if (det < jMin) {
          jMin = det;
          worstAt = q;
        }
      }
  }
  return { sMin, sMax, jMin, jMax, worstAt };
}

// ---- The GPU twin ----------------------------------------------------------------------------

/**
 * The records and pins of one anchor for the GPU twin, relative to the anchor (m, float32): the
 * anchor's up (3), the record count, the pin count, then each record (its header with the
 * sphere's center relative, then its segments' ends or its disc's center relative and its axis),
 * then each pin (kind, a and b relative, radius, fade).
 */
export function packDeform(
  field: DeformField,
  records: ArrayLike<number>,
  pins: ArrayLike<number>,
  anchor: Readonly<Vec3d>,
  reach: number,
): number[] {
  const R = field.radius;
  const out: number[] = [anchor.x, anchor.y, anchor.z, 0, 0];
  const rel = (x: number, y: number, z: number) =>
    out.push((x - anchor.x) * R, (y - anchor.y) * R, (z - anchor.z) * R);
  let nr = 0;
  for (let k = 0; k < records.length; k++) {
    const rec = field.records[records[k]!]!;
    // Out of reach of the anchor's cell: the kernel would skip it at its sphere.
    const far = exact.hypot(rec[6]! - anchor.x, rec[7]! - anchor.y, rec[8]! - anchor.z) * R;
    if (far > rec[9]! + reach) continue;
    nr++;
    out.push(rec[0]!, rec[1]!, rec[2]!, rec[3]!, rec[4]!, rec[5]!);
    rel(rec[6]!, rec[7]!, rec[8]!);
    out.push(rec[9]!);
    const n = rec[5]!;
    if (rec[1] === DEFORM_FOOT.page) {
      // A page's frame and nodes are not positions: as baked.
      for (let i = DEFORM_HEAD; i < DEFORM_HEAD + n * DEFORM_SEG; i++) out.push(rec[i]!);
      continue;
    }
    for (let s = 0; s < n; s++) {
      const o = DEFORM_HEAD + s * DEFORM_SEG;
      rel(rec[o]!, rec[o + 1]!, rec[o + 2]!);
      if (rec[1] === DEFORM_FOOT.line) rel(rec[o + 3]!, rec[o + 4]!, rec[o + 5]!);
      else out.push(rec[o + 3]!, rec[o + 4]!, rec[o + 5]!);
    }
  }
  let np = 0;
  for (let k = 0; k < pins.length; k++) {
    const o = pins[k]! * DEFORM_PIN;
    const pd = field.pinData;
    const far =
      Math.min(
        exact.hypot(pd[o + 1]! - anchor.x, pd[o + 2]! - anchor.y, pd[o + 3]! - anchor.z),
        exact.hypot(pd[o + 4]! - anchor.x, pd[o + 5]! - anchor.y, pd[o + 6]! - anchor.z),
      ) * R;
    const len =
      exact.hypot(pd[o + 4]! - pd[o + 1]!, pd[o + 5]! - pd[o + 2]!, pd[o + 6]! - pd[o + 3]!) * R;
    if (far - len > pd[o + 7]! + pd[o + 8]! + reach) continue;
    np++;
    out.push(pd[o]!);
    rel(pd[o + 1]!, pd[o + 2]!, pd[o + 3]!);
    rel(pd[o + 4]!, pd[o + 5]!, pd[o + 6]!);
    out.push(pd[o + 7]!, pd[o + 8]!);
  }
  out[3] = nr;
  out[4] = np;
  return out;
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/**
 * The GPU twin of `DeformField.move` (WGSL, reading `jf` of the host's job buffer): `dWarp(p, at)`
 * is the move (m) at offset `p` (m) from the anchor whose list `packDeform` wrote at word `at`
 * (0: none).
 */
export const DEFORM_WGSL = /* wgsl */ `
const D_HEAD = ${DEFORM_HEAD}u;
const D_RADIUS: f32 = RADIUS_HERE;
fn dSmooth01(t: f32) -> f32 { let x = clamp(t, 0.0, 1.0); return x * x * (3.0 - 2.0 * x); }
// The tangent vector from segment a-b's foot to p, in the plane normal to up.
fn dFoot(p: vec3f, a: vec3f, b: vec3f, up: vec3f) -> vec3f {
  let ab = b - a;
  let l2 = dot(ab, ab);
  var t = 0.0;
  if (l2 > 1e-12) { t = clamp(dot(p - a, ab) / l2, 0.0, 1.0); }
  let v = p - a - t * ab;
  return v - dot(v, up) * up;
}
fn dV3(i: u32) -> vec3f { return vec3f(jf(i), jf(i + 1u), jf(i + 2u)); }
// One record at word o: its move at p (up the point's up).
fn dRecord(p: vec3f, up: vec3f, o: u32) -> vec3f {
  let c = dV3(o + 6u);
  let rb = jf(o + 9u);
  if (dot(p - c, p - c) > rb * rb) { return vec3f(0.0); }
  let brush = u32(jf(o));
  let foot = u32(jf(o + 1u));
  let reach = jf(o + 2u);
  let amount = jf(o + 3u);
  let g0 = o + D_HEAD;
  if (foot == ${DEFORM_FOOT.page}u) {
    // A baked page (WP-2.101b): its nodes bilinear in its frame, nothing off the grid.
    let E = dV3(g0);
    let N = dV3(g0 + 3u);
    let n = jf(o + 4u);
    let fx = (dot(p - c, E) + reach) / amount;
    let fy = (dot(p - c, N) + reach) / amount;
    if (!(fx >= 0.0 && fy >= 0.0 && fx <= n - 1.0 && fy <= n - 1.0)) { return vec3f(0.0); }
    let x0 = min(n - 2.0, floor(fx));
    let y0 = min(n - 2.0, floor(fy));
    let tx = fx - x0;
    let ty = fy - y0;
    let nu = u32(n);
    let k00 = g0 + 6u + 2u * (u32(y0) * nu + u32(x0));
    let k01 = k00 + 2u * nu;
    let mv = (1.0 - ty) * ((1.0 - tx) * vec2f(jf(k00), jf(k00 + 1u)) + tx * vec2f(jf(k00 + 2u), jf(k00 + 3u)))
      + ty * ((1.0 - tx) * vec2f(jf(k01), jf(k01 + 1u)) + tx * vec2f(jf(k01 + 2u), jf(k01 + 3u)));
    return mv.x * E + mv.y * N;
  }
  if (foot == 1u) {
    let blend = jf(o + 4u);
    let n = u32(jf(o + 5u));
    var dmin = 1e30;
    for (var k = 0u; k < n; k++) {
      let s = g0 + k * 6u;
      dmin = min(dmin, length(dFoot(p, dV3(s), dV3(s + 3u), up)));
    }
    if (dmin >= reach) { return vec3f(0.0); }
    var g = vec3f(0.0);
    var wsum = 0.0;
    for (var k = 0u; k < n; k++) {
      let s = g0 + k * 6u;
      let v = dFoot(p, dV3(s), dV3(s + 3u), up);
      let l = length(v);
      let q = 1.0 - (l - dmin) / blend;
      if (q <= 0.0 || l < 1e-9) { continue; }
      let w = q * q * q;
      g += w * v / l;
      wsum += w;
    }
    if (wsum <= 0.0) { return vec3f(0.0); }
    let t = dmin / reach;
    var sgn = 1.0;
    if (brush == ${BRUSH_CODE.push}u) { sgn = -1.0; }
    let prof = 6.75 * t * (1.0 - t) * (1.0 - t);
    return (sgn * amount * prof / wsum) * g;
  }
  var v = p - dV3(g0);
  v -= dot(v, up) * up;
  let rho = length(v) / reach;
  if (rho >= 1.0) { return vec3f(0.0); }
  let q = 1.0 - rho * rho;
  let w = q * q;
  if (brush == ${BRUSH_CODE.twist}u) {
    let th = -amount * w;
    return v * (cos(th) - 1.0) + cross(up, v) * sin(th);
  }
  var k = amount * w;
  if (brush != ${BRUSH_CODE.pinch}u) { k = -k; }
  if (foot == ${DEFORM_FOOT.disc}u) { return k * v; }
  let yh = normalize(cross(up, dV3(g0 + 3u)));
  return k * dot(v, yh) * yh;
}
// The pins' mask at p.
fn dMask(p: vec3f, up: vec3f, at: u32, nr: u32, np: u32) -> f32 {
  var o = at + 5u;
  for (var k = 0u; k < nr; k++) { o += D_HEAD + u32(jf(o + 5u)) * 6u; }
  var m = 1.0;
  for (var k = 0u; k < np; k++) {
    let d = length(dFoot(p, dV3(o + 1u), dV3(o + 4u), up));
    m *= dSmooth01((d - jf(o + 7u)) / max(1e-6, jf(o + 8u)));
    o += ${DEFORM_PIN}u;
  }
  return m;
}
// The move at p (m from the anchor whose list starts at word at; 0 for none).
fn dWarp(p: vec3f, at: u32) -> vec3f {
  if (at == 0u) { return vec3f(0.0); }
  let nr = u32(jf(at + 3u));
  if (nr == 0u) { return vec3f(0.0); }

  let anchor = dV3(at);
  let np = u32(jf(at + 4u));
  let m = dMask(p, normalize(anchor + p / D_RADIUS), at, nr, np);
  if (m <= 0.0) { return vec3f(0.0); }
  var q = p;
  var o = at + 5u;
  for (var k = 0u; k < nr; k++) {
    q += m * dRecord(q, normalize(anchor + q / D_RADIUS), o);
    o += D_HEAD + u32(jf(o + 5u)) * 6u;
  }
  return q - p;
}
`;

/** `DEFORM_WGSL` for a planet of radius `radius` (m). */
export function deformWgsl(radius: number): string {
  return DEFORM_WGSL.replace('RADIUS_HERE', f(radius));
}
