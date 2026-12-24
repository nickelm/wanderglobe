/**
 * Seam curves (D-498, D-499, P-042's _Volumetric cutters_ and _Seams_): where an opening's
 * cutter (`cutters.ts`) meets the final surface. The hole region is the set of surface points
 * inside the cutter, `f(x) = C(x, h(x)) < 0`; the seam is its boundary, the zero contour of `f`.
 *
 * **The trace** (`traceSeam`). On a raster of the surface round a start point inside the hole
 * (`SEAM.raster`, 0.25 m, in a tangent plane at the start, one axis given), the hole's raster
 * points are found by a flood from the start (four-connected, so a cell whose diagonal corners
 * alone lie inside is two holes, not one), out to `SEAM.reach`; a hole that reaches it is not
 * closed. Marching squares link the cells' crossings into loops, each crossing bisected along
 * its raster edge to `SEAM.bisect` (1 mm) and placed on the surface. Each edge between two
 * crossings is checked at its middle against the true contour, found along the edge's normal,
 * and split where it strays more than `SEAM.refine`, so a corner (the face's sill meeting the
 * wall) is kept, not cut, or where it is longer than `SEAM.spacing`, as two crossings either side
 * of a steep face are. Then the loop is simplified: a vertex is dropped while the edge that
 * replaces it is no longer than `SEAM.spacing` (0.5 m) and stays within `SEAM.simplify` of the
 * vertices it replaces; refinement and simplification together keep every edge within
 * `SEAM.deviation` (2 cm) of the contour. Every vertex kept is a bisected crossing: on the
 * surface, and within a millimeter of the cutter's zero set along the raster.
 *
 * **The record** (`Seam`, P-042's interface). Its vertices are float32 offsets (m) in the east,
 * north, up frame at its anchor (float64, on the surface at the start), ordered with the terrain
 * on the left (seen from above, the hole on the right: clockwise round it); a hole's outer loop
 * first, then any islands of ground standing inside it, each a vertex range of `hole`.
 * `encodeSeams` and `decodeSeams` store them in one buffer.
 *
 * Pure: no three.js. The height function is the caller's (the CPU twin of the drawn ground at
 * the finest level, with the edits, in the tools; WP-2.96b's bake in the world's build).
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import type { Cutter } from './cutters';
import { localFrame } from './frame';

/** The seams' figures (m). */
export const SEAM = {
  /** The raster's spacing over the surface round an opening. */
  raster: 0.25,
  /** Each crossing is bisected along its raster edge to this. */
  bisect: 0.001,
  /** An edge's middle may stray this far from the contour before the edge is split. */
  refine: 0.005,
  /** A vertex is dropped while the replacing edge stays this close to the vertices it replaces. */
  simplify: 0.015,
  /** The most an edge of the seam strays from the true contour (refine + simplify). */
  deviation: 0.02,
  /** At most this between a seam's vertices. */
  spacing: 0.5,
  /** The raster reaches this far from its start; a hole that reaches it is open. */
  reach: 120,
  /** The search for the hole along the start's axis, from the start (m). */
  search: 30,
  /** The levels drawn stitched (D-506): from the coarsest drawn within a portal's draw distance. */
  levels: [8, 12] as [number, number],
} as const;

export type SeamKind = 'opening' | 'abutment' | 'wall-toe' | 'foundation' | 'step';
export type SeamOwnerKind = 'tunnel' | 'cave' | 'site' | 'bridge' | 'wall' | 'building' | 'path';

/** Codes of the kinds in storage. */
export const SEAM_KINDS: readonly SeamKind[] = [
  'opening',
  'abutment',
  'wall-toe',
  'foundation',
  'step',
];
export const SEAM_OWNERS: readonly SeamOwnerKind[] = [
  'tunnel',
  'cave',
  'site',
  'bridge',
  'wall',
  'building',
  'path',
];

/** A seam: where a mesh meets the terrain (P-042). */
export interface Seam {
  id: number;
  kind: SeamKind;
  owner: { kind: SeamOwnerKind; ref: number };
  /** The frame's origin on the surface (float64, planet-centered m). */
  anchor: Vec3d;
  /** East, north and up at the anchor. */
  frame: [Vec3d, Vec3d, Vec3d];
  /** xyz in the frame (m), ordered with the terrain on the left. */
  vertices: Float32Array;
  closed: boolean;
  /** Per loop, its first vertex and one past its last: the outer loop, then islands. */
  hole?: Uint32Array;
  /** The levels drawn stitched (D-506). */
  levels: [number, number];
}

/** The final surface's height (m over the datum) at a unit direction. */
export type SeamHeight = (dir: Readonly<Vec3d>) => number;

/** Where a trace starts: a point of the hole on the surface's plan and the raster's first axis. */
export interface SeamStart {
  /** Unit direction near the hole (inside it, or within `SEAM.search` m along `axis`). */
  dir: Readonly<Vec3d>;
  /** A unit tangent at `dir`: the raster's x, and the way the search goes. */
  axis: Readonly<Vec3d>;
}

/** A traced seam: its loops, planet-centered and on the surface, and the trace's counts. */
export interface SeamTrace {
  /** The outer loop first, then islands; each ordered with the terrain on the left. */
  loops: Vec3d[][];
  closed: boolean;
  /** The start on the surface (planet-centered m) and its unit direction. */
  anchor: Vec3d;
  /** Raster points inside the hole, and the cutter-and-surface evaluations made. */
  inside: number;
  evaluations: number;
  /** Vertices inserted by the edge check, and before and after simplification. */
  refined: number;
  dense: number;
  kept: number;
}

const OFF = 1 << 14;
const SIZE = 1 << 15;
const key = (i: number, j: number) => (i + OFF) * SIZE + (j + OFF);

/** A raster of the surface round a start: plan coordinates (m) to surface points and `f`. */
class SurfaceRaster {
  readonly X: Vec3d;
  readonly Y: Vec3d;
  evaluations = 0;
  private readonly values = new Map<number, number>();

  constructor(
    readonly origin: Readonly<Vec3d>,
    axis: Readonly<Vec3d>,
    readonly cutter: Cutter,
    readonly height: SeamHeight,
    readonly R: number,
    readonly step: number,
  ) {
    const up = origin.clone().normalize();
    this.X = axis.clone().addScaled(up, -axis.dot(up)).normalize();
    this.Y = up.clone().cross(this.X).normalize();
  }

  /** The surface point (planet-centered m) at plan (x, y) m. */
  point(x: number, y: number): Vec3d {
    const d = this.origin
      .clone()
      .addScaled(this.X, x / this.R)
      .addScaled(this.Y, y / this.R)
      .normalize();
    return d.scale(this.R + this.height(d));
  }

  /** f at plan (x, y): the cutter's signed distance of the surface point there. */
  f(x: number, y: number): number {
    this.evaluations++;
    return this.cutter.sdf(this.point(x, y));
  }

  /** f at raster point (i, j), cached. */
  at(i: number, j: number): number {
    const k = key(i, j);
    let v = this.values.get(k);
    if (v === undefined) {
      v = this.f(i * this.step, j * this.step);
      this.values.set(k, v);
    }
    return v;
  }
}

/** A crossing: plan coordinates (m) and its surface point. */
interface Crossing {
  x: number;
  y: number;
  p: Vec3d;
}

/** The contour between an inside plan point and an outside one, bisected to `tol` (m). */
function bisect(
  r: SurfaceRaster,
  xi: number,
  yi: number,
  fi: number,
  xo: number,
  yo: number,
  fo: number,
  tol: number,
): Crossing {
  let ax = xi;
  let ay = yi;
  let fa = fi;
  let bx = xo;
  let by = yo;
  let fb = fo;
  while (exact.hypot(bx - ax, by - ay) > tol) {
    const mx = (ax + bx) / 2;
    const my = (ay + by) / 2;
    const fm = r.f(mx, my);
    if (fm < 0) {
      ax = mx;
      ay = my;
      fa = fm;
    } else {
      bx = mx;
      by = my;
      fb = fm;
    }
  }
  // The secant within the last bracket.
  const w = fb - fa > 1e-12 ? Math.min(1, Math.max(0, -fa / (fb - fa))) : 0.5;
  const x = ax + (bx - ax) * w;
  const y = ay + (by - ay) * w;
  return { x, y, p: r.point(x, y) };
}

/**
 * The contour near plan point (mx, my), along the plan normal (nx, ny) pointing out of the hole
 * (toward the terrain), within `span` m either side; null where none is found.
 */
function contourNear(
  r: SurfaceRaster,
  mx: number,
  my: number,
  nx: number,
  ny: number,
  span: number,
): Crossing | null {
  const f0 = r.f(mx, my);
  const dir = f0 < 0 ? 1 : -1;
  const STEPS = 8;
  let px = mx;
  let py = my;
  let fp = f0;
  for (let k = 1; k <= STEPS; k++) {
    const qx = mx + (dir * nx * span * k) / STEPS;
    const qy = my + (dir * ny * span * k) / STEPS;
    const fq = r.f(qx, qy);
    if (fq < 0 !== fp < 0) {
      return fp < 0
        ? bisect(r, px, py, fp, qx, qy, fq, SEAM.bisect)
        : bisect(r, qx, qy, fq, px, py, fp, SEAM.bisect);
    }
    px = qx;
    py = qy;
    fp = fq;
  }
  return null;
}

/** The distance (m) from point p to segment a–b. */
function segmentDistance(p: Readonly<Vec3d>, a: Readonly<Vec3d>, b: Readonly<Vec3d>): number {
  const ab = b.clone().sub(a);
  const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-18)));
  return a.clone().addScaled(ab, t).distanceTo(p);
}

/**
 * How far the edge a–b of a loop strays from the contour at its middle (m), and the contour
 * point there; the plan normal out of the hole is the edge's left (the terrain's side).
 */
function edgeStray(r: SurfaceRaster, a: Crossing, b: Crossing): { d: number; c: Crossing } | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = exact.hypot(dx, dy);
  if (len < 1e-6) return null;
  const c = contourNear(
    r,
    (a.x + b.x) / 2,
    (a.y + b.y) / 2,
    -dy / len,
    dx / len,
    Math.max(0.05, len),
  );
  if (!c) return null;
  return { d: segmentDistance(c.p, a.p, b.p), c };
}

/**
 * Splits a closed loop's edges where their middles stray past `SEAM.refine`, or where they are
 * longer than `SEAM.spacing` (a crossing on each side of a steep face); returns the insertions.
 */
function refineLoop(r: SurfaceRaster, loop: Crossing[]): number {
  let added = 0;
  const out: Crossing[] = [];
  const split = (a: Crossing, b: Crossing, depth: number) => {
    const s = depth < 10 ? edgeStray(r, a, b) : null;
    if (s && (s.d > SEAM.refine || a.p.distanceTo(b.p) > SEAM.spacing)) {
      added++;
      split(a, s.c, depth + 1);
      out.push(s.c);
      split(s.c, b, depth + 1);
    }
  };
  for (let k = 0; k < loop.length; k++) {
    const a = loop[k]!;
    const b = loop[(k + 1) % loop.length]!;
    out.push(a);
    split(a, b, 0);
  }
  loop.splice(0, loop.length, ...out);
  return added;
}

/**
 * The loop simplified: from a start vertex (the sharpest turn), each edge reaches the furthest
 * vertex no more than `SEAM.spacing` away whose skipped vertices lie within `SEAM.simplify` of it.
 */
function simplifyLoop(loop: Crossing[]): Crossing[] {
  const n = loop.length;
  if (n <= 3) return loop.slice();
  // Start where the loop turns most, so a corner is kept.
  let start = 0;
  let sharpest = -Infinity;
  for (let k = 0; k < n; k++) {
    const a = loop[(k + n - 1) % n]!.p;
    const b = loop[k]!.p;
    const c = loop[(k + 1) % n]!.p;
    const u = b.clone().sub(a);
    const v = c.clone().sub(b);
    const lu = u.length();
    const lv = v.length();
    if (lu < 1e-9 || lv < 1e-9) continue;
    const turn = 1 - u.dot(v) / (lu * lv);
    if (turn > sharpest) {
      sharpest = turn;
      start = k;
    }
  }
  const ring = [...loop.slice(start), ...loop.slice(0, start)];
  const kept: Crossing[] = [ring[0]!];
  let i = 0;
  while (i < n) {
    let best = i + 1;
    for (let j = i + 2; j <= n; j++) {
      const pj = ring[j % n]!.p;
      if (pj.distanceTo(ring[i]!.p) > SEAM.spacing + 1e-9) break;
      let ok = true;
      for (let k = i + 1; k < j && ok; k++)
        if (segmentDistance(ring[k]!.p, ring[i]!.p, pj) > SEAM.simplify) ok = false;
      if (!ok) break;
      best = j;
    }
    if (best >= n) break;
    kept.push(ring[best]!);
    i = best;
  }
  return kept;
}

/** The signed area (m²) of a loop's plan: negative clockwise. */
function planArea(loop: readonly Crossing[]): number {
  let a = 0;
  for (let k = 0; k < loop.length; k++) {
    const p = loop[k]!;
    const q = loop[(k + 1) % loop.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

/**
 * The seam where `cutter` meets the surface `height` gives, from `start` (see the file's
 * comment); null when no point of the hole lies within `SEAM.search` m of the start along its axis.
 */
export function traceSeam(
  cutter: Cutter,
  height: SeamHeight,
  start: SeamStart,
  R: number,
): SeamTrace | null {
  const h = SEAM.raster;
  const origin = start.dir.clone().normalize();
  const r = new SurfaceRaster(origin, start.axis, cutter, height, R, h);
  // The first raster point inside, along the axis from the start, a little either side.
  let seed: [number, number] | null = null;
  const reachI = Math.ceil(SEAM.search / h);
  search: for (let i = 0; i <= reachI; i++)
    for (const j of [0, 1, -1, 2, -2, 4, -4]) {
      if (r.at(i, j) < 0) {
        seed = [i, j];
        break search;
      }
    }
  if (!seed) return null;
  // The flood: four-connected, to the reach.
  const bound = Math.ceil(SEAM.reach / h);
  const inside = new Set<number>();
  const queue: [number, number][] = [seed];
  inside.add(key(seed[0], seed[1]));
  let closed = true;
  while (queue.length > 0) {
    const [i, j] = queue.pop()!;
    if (Math.abs(i) >= bound || Math.abs(j) >= bound) {
      closed = false;
      continue;
    }
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const ni = i + di;
      const nj = j + dj;
      const k = key(ni, nj);
      if (inside.has(k)) continue;
      if (r.at(ni, nj) < 0) {
        inside.add(k);
        queue.push([ni, nj]);
      }
    }
  }
  const isIn = (i: number, j: number) => inside.has(key(i, j));
  // Marching squares: per cell, from each entry edge to the next exit going round it
  // counterclockwise (corners c0 (i, j), c1 (i+1, j), c2 (i+1, j+1), c3 (i, j+1)), so the hole
  // lies on the right and a saddle keeps its corners apart.
  const crossings = new Map<number, Crossing>();
  const edgeKey = (i: number, j: number, vertical: boolean) => key(i, j) * 2 + (vertical ? 1 : 0);
  const corner = (i: number, j: number, c: number): [number, number] =>
    c === 0 ? [i, j] : c === 1 ? [i + 1, j] : c === 2 ? [i + 1, j + 1] : [i, j + 1];
  /** Edge e of cell (i, j): from corner e to corner e + 1. */
  const cross = (i: number, j: number, e: number): number => {
    const [ai, aj] = corner(i, j, e);
    const [bi, bj] = corner(i, j, (e + 1) % 4);
    const vertical = ai === bi;
    const k = edgeKey(Math.min(ai, bi), Math.min(aj, bj), vertical);
    if (!crossings.has(k)) {
      const aIn = isIn(ai, aj);
      const [pi, pj, qi, qj] = aIn ? [ai, aj, bi, bj] : [bi, bj, ai, aj];
      crossings.set(
        k,
        bisect(r, pi * h, pj * h, r.at(pi, pj), qi * h, qj * h, r.at(qi, qj), SEAM.bisect),
      );
    }
    return k;
  };
  const next = new Map<number, number>();
  const cells = new Set<number>();
  for (const k of inside) {
    const i = Math.floor(k / SIZE) - OFF;
    const j = (k % SIZE) - OFF;
    cells.add(key(i, j));
    cells.add(key(i - 1, j));
    cells.add(key(i, j - 1));
    cells.add(key(i - 1, j - 1));
  }
  for (const c of cells) {
    const i = Math.floor(c / SIZE) - OFF;
    const j = (c % SIZE) - OFF;
    const flags = [0, 1, 2, 3].map((q) => {
      const [a, b] = corner(i, j, q);
      return isIn(a, b);
    });
    for (let e = 0; e < 4; e++) {
      // An entry: going counterclockwise, from outside to inside.
      if (flags[e] || !flags[(e + 1) % 4]) continue;
      for (let s = 1; s < 4; s++) {
        const x = (e + s) % 4;
        if (flags[x] && !flags[(x + 1) % 4]) {
          next.set(cross(i, j, e), cross(i, j, x));
          break;
        }
      }
    }
  }
  // Link the segments into loops.
  const loops: Crossing[][] = [];
  const used = new Set<number>();
  for (const k0 of next.keys()) {
    if (used.has(k0)) continue;
    const loop: Crossing[] = [];
    let k = k0;
    let ok = true;
    while (!used.has(k)) {
      used.add(k);
      loop.push(crossings.get(k)!);
      const n = next.get(k);
      if (n === undefined) {
        ok = false;
        break;
      }
      k = n;
    }
    if (!ok || k !== k0) closed = false;
    if (loop.length >= 3) loops.push(loop);
  }
  // Refine, simplify, the outer loop first.
  let refined = 0;
  let dense = 0;
  let kept = 0;
  const out = loops
    .map((loop) => {
      refined += refineLoop(r, loop);
      dense += loop.length;
      const s = simplifyLoop(loop);
      kept += s.length;
      return { s, area: Math.abs(planArea(s)) };
    })
    .sort((a, b) => b.area - a.area)
    .map(({ s }) => s.map((c) => c.p));
  return {
    loops: out,
    closed,
    anchor: r.point(0, 0),
    inside: inside.size,
    evaluations: r.evaluations,
    refined,
    dense,
    kept,
  };
}

/**
 * How far each edge of a trace strays from the true contour at its middle (m): the worst, for
 * the checks. `axis` and `start` as the trace had them.
 */
export function seamEdgeStray(
  cutter: Cutter,
  height: SeamHeight,
  start: SeamStart,
  R: number,
  loops: readonly (readonly Readonly<Vec3d>[])[],
): number {
  const origin = start.dir.clone().normalize();
  const r = new SurfaceRaster(origin, start.axis, cutter, height, R, SEAM.raster);
  // Plan coordinates of a surface point: its direction in the raster's tangent plane.
  const plan = (p: Readonly<Vec3d>): Crossing => {
    const d = p.clone().normalize();
    const t = d
      .scale(1 / d.dot(origin))
      .sub(origin)
      .scale(R);
    // The raster's plan maps (x, y) to normalize(origin + (X x + Y y) / R): invert exactly.
    return { x: t.dot(r.X), y: t.dot(r.Y), p: p.clone() };
  };
  let worst = 0;
  for (const loop of loops)
    for (let k = 0; k < loop.length; k++) {
      const s = edgeStray(r, plan(loop[k]!), plan(loop[(k + 1) % loop.length]!));
      if (s) worst = Math.max(worst, s.d);
    }
  return worst;
}

/** A seam record from a trace (P-042's `Seam`). */
export function seamFromTrace(
  trace: SeamTrace,
  id: number,
  owner: Seam['owner'],
  kind: SeamKind = 'opening',
  levels: [number, number] = [SEAM.levels[0], SEAM.levels[1]],
): Seam {
  const anchor = trace.anchor.clone();
  const up = anchor.clone().normalize();
  const { east, north } = localFrame(up);
  const n = trace.loops.reduce((a, l) => a + l.length, 0);
  const vertices = new Float32Array(n * 3);
  const hole = new Uint32Array(trace.loops.length * 2);
  let at = 0;
  trace.loops.forEach((loop, li) => {
    hole[li * 2] = at;
    for (const p of loop) {
      const q = p.clone().sub(anchor);
      vertices[at * 3] = q.dot(east);
      vertices[at * 3 + 1] = q.dot(north);
      vertices[at * 3 + 2] = q.dot(up);
      at++;
    }
    hole[li * 2 + 1] = at;
  });
  return {
    id,
    kind,
    owner,
    anchor,
    frame: [east, north, up],
    vertices,
    closed: trace.closed,
    hole,
    levels,
  };
}

/** Vertex `k` of a seam, planet-centered (m, float64 from its float32 offset). */
export function seamPoint(s: Seam, k: number, out = new Vec3d()): Vec3d {
  const [e, n, u] = s.frame;
  const x = s.vertices[k * 3]!;
  const y = s.vertices[k * 3 + 1]!;
  const z = s.vertices[k * 3 + 2]!;
  return out.copy(s.anchor).addScaled(e, x).addScaled(n, y).addScaled(u, z);
}

/** A seam's loops as vertex ranges (the whole seam when it has no `hole`). */
export function seamLoops(s: Seam): [number, number][] {
  const n = s.vertices.length / 3;
  if (!s.hole || s.hole.length === 0) return [[0, n]];
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < s.hole.length; k += 2) out.push([s.hole[k]!, s.hole[k + 1]!]);
  return out;
}

/** The storage's magic ("SEAM") and version. */
const MAGIC = 0x4d414553;
const VERSION = 1;

/** The seams in one little-endian buffer: a header, then per seam its fields and its vertices. */
export function encodeSeams(seams: readonly Seam[]): ArrayBuffer {
  let size = 12;
  for (const s of seams)
    size += 4 + 4 + 4 + 2 + 24 + 4 + 4 + (s.hole?.length ?? 0) * 4 + s.vertices.length * 4;
  const buf = new ArrayBuffer(size);
  const v = new DataView(buf);
  let o = 0;
  v.setUint32(o, MAGIC, true);
  v.setUint32(o + 4, VERSION, true);
  v.setUint32(o + 8, seams.length, true);
  o += 12;
  for (const s of seams) {
    v.setInt32(o, s.id, true);
    v.setUint8(o + 4, SEAM_KINDS.indexOf(s.kind));
    v.setUint8(o + 5, SEAM_OWNERS.indexOf(s.owner.kind));
    v.setUint8(o + 6, s.closed ? 1 : 0);
    v.setUint8(o + 7, 0);
    v.setInt32(o + 8, s.owner.ref, true);
    v.setUint8(o + 12, s.levels[0]);
    v.setUint8(o + 13, s.levels[1]);
    o += 14;
    v.setFloat64(o, s.anchor.x, true);
    v.setFloat64(o + 8, s.anchor.y, true);
    v.setFloat64(o + 16, s.anchor.z, true);
    o += 24;
    const holes = s.hole?.length ?? 0;
    v.setUint32(o, holes, true);
    v.setUint32(o + 4, s.vertices.length / 3, true);
    o += 8;
    for (let k = 0; k < holes; k++, o += 4) v.setUint32(o, s.hole![k]!, true);
    for (let k = 0; k < s.vertices.length; k++, o += 4) v.setFloat32(o, s.vertices[k]!, true);
  }
  return buf;
}

/** The seams of `encodeSeams`; the frame is rebuilt from the anchor, as `seamFromTrace` made it. */
export function decodeSeams(buf: ArrayBuffer): Seam[] {
  const v = new DataView(buf);
  if (v.getUint32(0, true) !== MAGIC) throw new Error('seams: not a seam buffer');
  if (v.getUint32(4, true) !== VERSION) throw new Error(`seams: version ${v.getUint32(4, true)}`);
  const count = v.getUint32(8, true);
  let o = 12;
  const out: Seam[] = [];
  for (let q = 0; q < count; q++) {
    const id = v.getInt32(o, true);
    const kind = SEAM_KINDS[v.getUint8(o + 4)]!;
    const ownerKind = SEAM_OWNERS[v.getUint8(o + 5)]!;
    const closed = v.getUint8(o + 6) === 1;
    const ref = v.getInt32(o + 8, true);
    const levels: [number, number] = [v.getUint8(o + 12), v.getUint8(o + 13)];
    o += 14;
    const anchor = new Vec3d(
      v.getFloat64(o, true),
      v.getFloat64(o + 8, true),
      v.getFloat64(o + 16, true),
    );
    o += 24;
    const holes = v.getUint32(o, true);
    const n = v.getUint32(o + 4, true);
    o += 8;
    const hole = new Uint32Array(holes);
    for (let k = 0; k < holes; k++, o += 4) hole[k] = v.getUint32(o, true);
    const vertices = new Float32Array(n * 3);
    for (let k = 0; k < n * 3; k++, o += 4) vertices[k] = v.getFloat32(o, true);
    const up = anchor.clone().normalize();
    const { east, north } = localFrame(up);
    out.push({
      id,
      kind,
      owner: { kind: ownerKind, ref },
      anchor,
      frame: [east, north, up],
      vertices,
      closed,
      hole,
      levels,
    });
  }
  return out;
}
