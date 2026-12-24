/**
 * Retaining walls over the tunnel mouths (WP-2.134, D-738 (b)): where a road's formation stands
 * high over a mouth's cut — a hairpin's other leg passing beside or over the throat, its bed held
 * at its design (D-569) while the mouth's cone and terraform take the hill down beside it — the
 * ground makes a cliff of tens of meters in a few, which the finest level's 3 m facets cannot
 * draw and the face's cutting box tears into shards. A wall of the tunnel kit's dressed stone
 * holds the road's edge there: its top at the road's edge, flagged and edged by a coping, its
 * face standing on the cut ground.
 *
 * **Found from the records, not per seed** (`findRetainingWalls`). The cut a mouth forces beside
 * a road is read from the edit stack itself — the stack of the roads, the mouths' cones and
 * terraforms and the bores' holds, evaluated over the drawn ground the alignment read under the
 * road (`CorridorEdit.ground`; a hill `RETAIN.proxy` m over the road where a corridor carries
 * none) — so a wall stands wherever the mouth's own edits leave a road's edge `RETAIN.drop` m
 * over the ground `RETAIN.probe` m beyond it, within `RETAIN.near` m of a face. Where the road's
 * own centerline is cut that deep (its formation taken away by the mouth's grading), a return
 * wall closes the formation's end across it. No wall stands in a mouth's throat or over its
 * cutting's formation.
 *
 * **The ground under the wall** is a hold of the edit stack (layer 4; `wallOperators`), read by
 * both twins as any operator: the road's level held from the road's edge out to the middle of the
 * wall's body (`RETAIN.step`), and the cut's level from there to its face. The finest level's
 * facets cannot draw a step of 20 m in less than their own 3 m, so the step stands in the middle
 * of a body `RETAIN.thickness` m deep, and every facet across it lies under the stone's top or
 * behind its face, not in front of it or in the road.
 *
 * Pure: no three.js. The renderer builds the masonry from the same records
 * (render/world/infra/retainingWalls.ts).
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { BORE_ROOF } from './boreHold';
import type { BoreHoldEdit } from './boreHold';
import type { CorridorEdit } from './corridor';
import { LAYER } from './stack';
import type { EditOperator } from './stack';

/** The finder's and the wall's proportions (m). */
export const RETAIN = {
  /** Whether worlds build their walls: off by default until the walls read as masonry and clear
   *  every approach (D-745; `?retainingWalls=1`, `RETAINING_WALLS=1` in the tools). */
  enabled: false,
  /** A road's samples within this far (plan, m) of a mouth's face are read. */
  near: 60,
  /** The samples along a road's centerline (m). */
  sample: 1,
  /** A wall's line keeps a point every this many meters (its stack pieces and masonry blocks). */
  spacing: 4,
  /** A wall stands where the road's edge is this far (m) over the ground the mouth leaves beyond it. */
  drop: 10,
  /** A wall runs on past that while the drop is at least this (m), so its ends meet low ground. */
  dropEnd: 5,
  /** That ground is read this far (m) out from the road's edge: past the beds' hand-over (`BED.fade`). */
  probe: 4,
  /** The proxy hill over the road's design where a corridor carries no ground (m). */
  proxy: 60,
  /** Walls shorter than this (m) are dropped; gaps of up to `bridge` samples are bridged. */
  least: 4,
  bridge: 3,
  /** A road's edge stands while it is within this (m) of the road's design. */
  stand: 2,
  /** The stone's top reaches this far back over the road's edge (m): a flag's margin. */
  back: 0.3,
  /** The road's level is held out to here from the edge (m), the cut's beyond: the step. */
  step: 3,
  /** The wall's depth from the road's edge to its face (m): two facets' width round the step. */
  thickness: 6,
  /** The cut's hold stops this short of the face (m), inside the stone. */
  inset: 0.2,
  /** The stone under the cut's level (m): a footing the drawn ground can sag onto. */
  footing: 3,
  /** Over a bore the stone's foot stays this far over its crown (m), clear of the lining. */
  overBore: 0.8,
  /** The stone keeps this far (m) clear of a mouth's throat and its cutting's formation. */
  clear: 1,
};

/** A retaining wall: its line along the road's edge, the road's level there and the cut's. */
export interface RetainingWall {
  /** The wall's back line, along the road's edge (unit directions, xyz interleaved). */
  points: Float64Array;
  /** The road's edge (the wall's top) at each point (m). */
  top: Float64Array;
  /** The level the hold cuts to before the wall's face (m): the ground the wall stands on. */
  foot: Float64Array;
  /** The stone's bottom (m): the foot less the footing, clear of a bore's lining. */
  base: Float64Array;
  /** The way out of the road toward the cut, horizontal unit vectors (xyz interleaved). */
  out: Float64Array;
  /** `side` for a wall along the road's edge (−1 left, +1 right); 0 for a return across its end. */
  side: -1 | 0 | 1;
  /** The road's corridor (index into the corridors given) and the bore and face it stands by. */
  corridor: number;
  bore: number;
  face: 0 | 1;
}

const MOUTH_PRIORITY = 8;

interface Face {
  bore: number;
  end: 0 | 1;
  at: Vec3d;
  floor: number;
  /** Into the hill along the bore, a horizontal unit vector. */
  inward: Vec3d;
  halfWidth: number;
}

function lerp3(p: Float64Array, i: number, t: number, out: Vec3d): Vec3d {
  const a = i * 3;
  const b = a + 3;
  return out
    .set(
      p[a]! + (p[b]! - p[a]!) * t,
      p[a + 1]! + (p[b + 1]! - p[a + 1]!) * t,
      p[a + 2]! + (p[b + 2]! - p[a + 2]!) * t,
    )
    .normalize();
}

/** Each bore's two faces: where the face stands, its floor and the way in. */
function faces(bores: readonly BoreHoldEdit[]): Face[] {
  const out: Face[] = [];
  bores.forEach((b, bi) => {
    const n = b.s.length;
    for (const end of [0, 1] as const) {
      const s = b.portals[end];
      let i = 0;
      while (i + 2 < n && b.s[i + 1]! < s) i++;
      const span = b.s[i + 1]! - b.s[i]!;
      const t = span > 0 ? Math.min(1, Math.max(0, (s - b.s[i]!) / span)) : 0;
      const at = lerp3(b.points, i, t, new Vec3d());
      const a = lerp3(b.points, i, 0, new Vec3d());
      const c = lerp3(b.points, i, 1, new Vec3d());
      const inward = (end === 0 ? c.sub(a) : a.sub(c)).addScaled(at, 0);
      inward.addScaled(at, -inward.dot(at)).normalize();
      out.push({
        bore: bi,
        end,
        at,
        floor: b.elevation[i]! + (b.elevation[i + 1]! - b.elevation[i]!) * t,
        inward,
        halfWidth: b.halfWidth,
      });
    }
  });
  return out;
}

/** Where a direction lies along a bore between its faces: lateral distance (m), floor and crown. */
function overBore(
  b: BoreHoldEdit,
  d: Readonly<Vec3d>,
  R: number,
): { lateral: number; top: number } | null {
  let best: { lateral: number; top: number } | null = null;
  const A = new Vec3d();
  const B = new Vec3d();
  for (let i = 0; i + 1 < b.s.length; i++) {
    if (b.s[i + 1]! < b.portals[0] || b.s[i]! > b.portals[1]) continue;
    lerp3(b.points, i, 0, A);
    lerp3(b.points, i, 1, B);
    const ab = B.clone().sub(A);
    const len2 = ab.lengthSq();
    const t = len2 > 0 ? Math.min(1, Math.max(0, d.clone().sub(A).dot(ab) / len2)) : 0;
    const s = b.s[i]! + (b.s[i + 1]! - b.s[i]!) * t;
    if (s < b.portals[0] - 1 || s > b.portals[1] + 1) continue;
    const lateral = A.clone().addScaled(ab, t).distanceTo(d) * R;
    if (!best || lateral < best.lateral)
      best = {
        lateral,
        top: b.elevation[i]! + (b.elevation[i + 1]! - b.elevation[i]!) * t + b.crown,
      };
  }
  return best;
}

/** A height function over the edits without the walls: (direction, unedited height) → height. */
export type ProxyHeight = (dir: Readonly<Vec3d>, h: number) => number;

/**
 * The faces near `corridors`' chords and the corridors near them (indices): what the finder's
 * stack needs. A road is near when its chords pass within `RETAIN.near` m of a face, and the
 * stack takes every corridor whose reach comes within that of a face, and the mouths and bores.
 */
export function wallCandidates(
  corridors: readonly CorridorEdit[],
  bores: readonly BoreHoldEdit[],
  radius: number,
): { roads: number[]; stack: number[] } {
  const fs = faces(bores);
  const roads: number[] = [];
  const stack: number[] = [];
  if (fs.length === 0) return { roads, stack };
  const pad = (RETAIN.near + RETAIN.thickness) / radius;
  corridors.forEach((c, ci) => {
    const n = c.elevation.length;
    const nearby = facesNear(c, fs, pad + c.reach / radius);
    if (nearby.length === 0) return;
    let road = false;
    let reach = false;
    for (let i = 0; i + 1 < n && !road; i++)
      for (const f of nearby) {
        const d = chordDistance(c.points, i, f.at) * radius;
        if (d < RETAIN.near + c.reach + RETAIN.thickness) reach = true;
        if (d < RETAIN.near && c.priority < MOUTH_PRIORITY) road = true;
      }
    if (road) roads.push(ci);
    if (reach || road) stack.push(ci);
  });
  return { roads, stack };
}

/**
 * The retaining walls of a world's records: the roads among `corridors` (`roads`, indices; all
 * but the mouths' cones by default), the bores, and `height`, the edit stack of those records
 * without the walls.
 */
export function findRetainingWalls(
  corridors: readonly CorridorEdit[],
  bores: readonly BoreHoldEdit[],
  height: ProxyHeight,
  radius: number,
  roads?: readonly number[],
): RetainingWall[] {
  const walls: RetainingWall[] = [];
  const fs = faces(bores);
  if (fs.length === 0) return walls;
  const R = radius;
  const near = RETAIN.near / R;
  const cones = corridors.filter((c) => c.priority >= MOUTH_PRIORITY);
  const P = new Vec3d();
  const Q = new Vec3d();
  const E = new Vec3d();
  const X = new Vec3d();
  /** Whether a direction lies in a mouth's throat or its cutting's formation (and `clear`). */
  let nearFaces: Face[] = [];
  let nearCones: CorridorEdit[] = [];
  const blocked = (d: Readonly<Vec3d>): boolean => {
    for (const f of nearFaces) {
      const rel = d.clone().sub(f.at).scale(R);
      const outward = -rel.dot(f.inward);
      if (outward < -1 || outward > RETAIN.near) continue;
      const lateral = Math.sqrt(Math.max(0, rel.lengthSq() - outward * outward));
      if (lateral < f.halfWidth + RETAIN.clear) return true;
    }
    for (const c of nearCones)
      for (let i = 0; i + 1 < c.elevation.length; i++)
        if (chordDistance(c.points, i, d) * R < c.halfWidth + RETAIN.clear) return true;
    return false;
  };
  const list = roads ?? corridors.map((_, i) => i);
  for (const ci of list) {
    const c = corridors[ci]!;
    if (c.priority >= MOUTH_PRIORITY) continue;
    const n = c.elevation.length;
    const hits = new Set<number>();
    const box = facesNear(c, fs, near);
    for (let i = 0; i + 1 < n; i++)
      for (const f of box) if (chordDistance(c.points, i, f.at) < near) hits.add(fs.indexOf(f));
    if (hits.size === 0) continue;
    // The throats and cuttings this road can meet: those of the faces it passes.
    nearFaces = [...hits].map((fi) => fs[fi]!);
    const reach = (2 * RETAIN.near) / R;
    nearCones = cones.filter((k) => {
      for (let i = 0; i < k.elevation.length; i++) {
        const q = new Vec3d(k.points[i * 3]!, k.points[i * 3 + 1]!, k.points[i * 3 + 2]!);
        if (nearFaces.some((f) => f.at.distanceTo(q) < reach)) return true;
      }
      return false;
    });
    const hw = (q: number) => c.surface?.halfWidth[q] ?? c.halfWidth;
    type Sample = {
      at: Vec3d;
      right: Vec3d;
      design: number;
      ground: number;
      half: number;
      face: number;
    };
    const samples: (Sample | null)[] = [];
    for (let i = 0; i + 1 < n; i++) {
      // Chords nowhere near a face take no samples (a gap, as a sample over no face).
      let close = false;
      for (const fi of hits) if (chordDistance(c.points, i, fs[fi]!.at) < near) close = true;
      if (!close) {
        if (samples[samples.length - 1] !== null) samples.push(null);
        continue;
      }
      lerp3(c.points, i, 0, P);
      lerp3(c.points, i, 1, Q);
      const m = Math.max(1, Math.ceil((P.distanceTo(Q) * R) / RETAIN.sample));
      const along = Q.clone().sub(P);
      for (let k = 0; k < m; k++) {
        const t = k / m;
        const at = lerp3(c.points, i, t, new Vec3d());
        let face = -1;
        let best = near;
        for (const fi of hits) {
          const d = at.distanceTo(fs[fi]!.at);
          if (d < best) {
            best = d;
            face = fi;
          }
        }
        const design = c.elevation[i]! + (c.elevation[i + 1]! - c.elevation[i]!) * t;
        // Only a road over its face's floor can stand over the cut there.
        if (face < 0 || design - fs[face]!.floor < RETAIN.dropEnd) {
          samples.push(null);
          continue;
        }
        const g = c.ground
          ? c.ground[i]! + (c.ground[i + 1]! - c.ground[i]!) * t
          : design + RETAIN.proxy;
        samples.push({
          at,
          right: along.clone().cross(at).normalize(),
          design,
          ground: g,
          half: hw(i) + (hw(i + 1) - hw(i)) * t,
          face,
        });
      }
    }
    samples.push(null);
    // Per sample: the centerline's level, and each edge's level and the ground beyond it.
    const read = samples.map((s) => {
      if (!s) return null;
      const center = height(s.at, s.ground);
      const edges = ([-1, 1] as const).map((side) => {
        E.copy(s.at)
          .addScaled(s.right, (side * (s.half - 0.05)) / R)
          .normalize();
        X.copy(s.at)
          .addScaled(s.right, (side * (s.half + RETAIN.probe)) / R)
          .normalize();
        const top = height(E, s.ground);
        return { top, low: height(X, s.ground), edge: E.clone() };
      });
      return { center, edges };
    });
    const cut = (j: number) => {
      const s = samples[j];
      const r = read[j];
      return !!s && !!r && s.design - r.center >= RETAIN.drop;
    };
    // The body's line beyond an edge is clear of every throat and cutting.
    const clearOf = (edge: Vec3d, way: Vec3d): boolean => {
      for (const x of [0, RETAIN.thickness / 2, RETAIN.thickness])
        if (
          blocked(
            edge
              .clone()
              .addScaled(way, x / R)
              .normalize(),
          )
        )
          return false;
      return true;
    };
    // Side walls: runs of samples whose edge stands at the road's level (`RETAIN.stand`) over the
    // cut beside it, though the centerline itself be cut (a formation's nose the mouth bites into).
    for (const side of [-1, 1] as const) {
      const k = side < 0 ? 0 : 1;
      const drop = samples.map((s, j) => {
        const r = read[j];
        if (!s || !r) return 0;
        const e = r.edges[k]!;
        if (s.design - e.top > RETAIN.stand) return 0;
        if (!clearOf(e.edge, s.right.clone().scale(side))) return 0;
        return e.top - e.low;
      });
      for (const [a0, b0] of runs(
        drop.map((d) => d >= RETAIN.drop),
        RETAIN.bridge,
      )) {
        let a = a0;
        let b = b0;
        while (a > 0 && drop[a - 1]! >= RETAIN.dropEnd) a--;
        while (b + 1 < drop.length && drop[b + 1]! >= RETAIN.dropEnd) b++;
        const w = new WallBuilder(side, ci, fs[samples[a0]!.face]!);
        for (let j = a; j <= b; j++) {
          const s = samples[j];
          const r = read[j];
          if (!s || !r || drop[j]! <= 0) continue;
          const e = r.edges[k]!;
          w.push(e.edge, e.top, e.low, s.right.clone().scale(side));
        }
        const wall = w.build(bores, R);
        if (wall) walls.push(wall);
      }
    }
    // Returns: where the road's own formation is cut away, across its last standing sample.
    for (let j = 0; j < samples.length; j++) {
      const s = samples[j];
      if (!s || cut(j)) continue;
      for (const dj of [-1, 1] as const) {
        const nj = j + dj;
        if (nj < 0 || nj >= samples.length || !cut(nj)) continue;
        const r = read[j]!;
        const ahead = samples[nj]!.at.clone().sub(s.at);
        ahead.addScaled(s.at, -ahead.dot(s.at)).normalize();
        if (!clearOf(r.edges[0]!.edge, ahead) || !clearOf(r.edges[1]!.edge, ahead)) continue;
        const low = read[nj]!.center;
        const w = new WallBuilder(0, ci, fs[s.face]!);
        // Left to right facing the cut, so the face is on the line's right as the side walls'.
        const order = dj > 0 ? [0, 1] : [1, 0];
        for (const k of order) {
          const e = r.edges[k]!;
          w.push(e.edge, e.top, low, ahead);
        }
        const wall = w.build(bores, R);
        if (wall) walls.push(wall);
      }
    }
  }
  return walls;
}

/** A wall's points as they are found, and its record with the foot and base settled. */
class WallBuilder {
  private readonly pts: Vec3d[] = [];
  private readonly top: number[] = [];
  private readonly low: number[] = [];
  private readonly outs: Vec3d[] = [];

  constructor(
    private readonly side: -1 | 0 | 1,
    private readonly corridor: number,
    private readonly face: Face,
  ) {}

  push(p: Vec3d, top: number, low: number, out: Vec3d): void {
    this.pts.push(p.clone());
    this.top.push(top);
    this.low.push(low);
    this.outs.push(out.clone());
  }

  build(bores: readonly BoreHoldEdit[], R: number): RetainingWall | null {
    const n = this.pts.length;
    if (n < 2) return null;
    let len = 0;
    for (let i = 1; i < n; i++) len += this.pts[i]!.distanceTo(this.pts[i - 1]!) * R;
    if (this.side !== 0 && len < RETAIN.least) return null;
    this.thin(R);
    return this.settle(bores, R);
  }

  /**
   * The line kept every `RETAIN.spacing` m (and its ends): the stack's pieces and the masonry's
   * blocks go by its segments. The cut's level of a dropped point goes to the next one kept, the
   * lower of the two, so the stone reaches the lowest ground it was found over.
   */
  private thin(R: number): void {
    const n = this.pts.length;
    const keep = [0];
    let run = 0;
    for (let i = 1; i < n; i++) {
      run += this.pts[i]!.distanceTo(this.pts[i - 1]!) * R;
      if (i === n - 1 || run >= RETAIN.spacing) {
        keep.push(i);
        run = 0;
      }
    }
    const low = keep.map((k, j) => {
      let m = this.low[k]!;
      for (let i = j > 0 ? keep[j - 1]! + 1 : k; i < k; i++) m = Math.min(m, this.low[i]!);
      return m;
    });
    const pick = <T>(a: T[]): T[] => keep.map((k) => a[k]!);
    this.pts.splice(0, n, ...pick(this.pts));
    this.top.splice(0, n, ...pick(this.top));
    this.outs.splice(0, n, ...pick(this.outs));
    this.low.splice(0, n, ...low);
  }

  private settle(bores: readonly BoreHoldEdit[], R: number): RetainingWall {
    const n = this.pts.length;
    const points = new Float64Array(n * 3);
    const out = new Float64Array(n * 3);
    const foot = new Float64Array(n);
    const base = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const p = this.pts[i]!;
      const o = this.outs[i]!;
      points.set([p.x, p.y, p.z], i * 3);
      out.set([o.x, o.y, o.z], i * 3);
      // The cut's level, and the stone under it, held clear of a bore the body stands over: the
      // foot no lower than the bores' roof (D-737), the base clear of the lining.
      let f = Math.min(this.low[i]!, this.top[i]! - RETAIN.dropEnd);
      let b = f - RETAIN.footing;
      for (const x of [RETAIN.step, RETAIN.thickness, 0]) {
        const d = p
          .clone()
          .addScaled(o, x / R)
          .normalize();
        for (const bore of bores) {
          const at = overBore(bore, d, R);
          if (!at || at.lateral > bore.halfWidth + BORE_ROOF.side + RETAIN.overBore) continue;
          f = Math.max(f, at.top + BORE_ROOF.cover + 0.2);
          b = Math.max(b, at.top + RETAIN.overBore);
        }
      }
      foot[i] = Math.min(f, this.top[i]! - 1);
      base[i] = Math.min(b, foot[i]! - 0.5);
    }
    return {
      points,
      top: Float64Array.from(this.top),
      foot,
      base,
      out,
      side: this.side,
      corridor: this.corridor,
      bore: this.face.bore,
      face: this.face.end,
    };
  }
}

/** Runs of `true` (index ranges, inclusive), gaps of up to `bridge` falses bridged. */
function runs(on: readonly boolean[], bridge: number): [number, number][] {
  const out: [number, number][] = [];
  let a = -1;
  let last = -1;
  for (let j = 0; j < on.length; j++) {
    if (!on[j]) continue;
    if (a >= 0 && j - last - 1 <= bridge) last = j;
    else {
      if (a >= 0) out.push([a, last]);
      a = j;
      last = j;
    }
  }
  if (a >= 0) out.push([a, last]);
  return out;
}

/** The faces within a corridor's box (unit directions) widened by `margin` (unit-sphere). */
function facesNear(c: CorridorEdit, fs: readonly Face[], margin: number): Face[] {
  const p = c.points;
  let x0 = Infinity;
  let y0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let z1 = -Infinity;
  for (let i = 0; i < p.length; i += 3) {
    x0 = Math.min(x0, p[i]!);
    x1 = Math.max(x1, p[i]!);
    y0 = Math.min(y0, p[i + 1]!);
    y1 = Math.max(y1, p[i + 1]!);
    z0 = Math.min(z0, p[i + 2]!);
    z1 = Math.max(z1, p[i + 2]!);
  }
  const m = margin;
  return fs.filter(
    (f) =>
      f.at.x > x0 - m &&
      f.at.x < x1 + m &&
      f.at.y > y0 - m &&
      f.at.y < y1 + m &&
      f.at.z > z0 - m &&
      f.at.z < z1 + m,
  );
}

/** Distance (unit-sphere chord) from `p` to the chord `i` of `points`. */
function chordDistance(points: Float64Array, i: number, p: Readonly<Vec3d>): number {
  const o = i * 3;
  const ax = points[o]!;
  const ay = points[o + 1]!;
  const az = points[o + 2]!;
  const bx = points[o + 3]! - ax;
  const by = points[o + 4]! - ay;
  const bz = points[o + 5]! - az;
  const px = p.x - ax;
  const py = p.y - ay;
  const pz = p.z - az;
  const len2 = bx * bx + by * by + bz * bz;
  const t = len2 > 0 ? Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / len2)) : 0;
  return exact.hypot(px - t * bx, py - t * by, pz - t * bz);
}

/**
 * A wall's line moved `x` m out (along its `out`), unit directions; with `trim` m taken off each
 * end along the line, so a spline's round ends keep within the wall's ends.
 */
export function wallLine(w: RetainingWall, x: number, R: number, trim = 0): Float64Array {
  const n = w.top.length;
  const pts: Vec3d[] = [];
  for (let i = 0; i < n; i++)
    pts.push(
      new Vec3d(w.points[i * 3]!, w.points[i * 3 + 1]!, w.points[i * 3 + 2]!)
        .addScaled(new Vec3d(w.out[i * 3]!, w.out[i * 3 + 1]!, w.out[i * 3 + 2]!), x / R)
        .normalize(),
    );
  const kept = trim > 0 ? trimLine(pts, trim, R) : pts;
  const out = new Float64Array(kept.length * 3);
  kept.forEach((p, i) => out.set([p.x, p.y, p.z], i * 3));
  return out;
}

/** The arc lengths (m) of a line's points. */
function stations(pts: readonly Vec3d[], R: number): number[] {
  const s = [0];
  for (let i = 1; i < pts.length; i++) s.push(s[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!) * R);
  return s;
}

/** A line with `trim` m taken off each end (the points kept and the two new ends). */
function trimLine(pts: readonly Vec3d[], trim: number, R: number): Vec3d[] {
  const s = stations(pts, R);
  const len = s[s.length - 1]!;
  const at = (x: number): Vec3d => {
    let i = 0;
    while (i + 2 < s.length && s[i + 1]! < x) i++;
    const t = (x - s[i]!) / Math.max(1e-9, s[i + 1]! - s[i]!);
    return pts[i]!.clone()
      .scale(1 - t)
      .addScaled(pts[i + 1]!, t)
      .normalize();
  };
  const a = Math.min(trim, len / 2 - 0.25);
  const b = len - a;
  const out = [at(a)];
  for (let i = 0; i < pts.length; i++) if (s[i]! > a + 0.05 && s[i]! < b - 0.05) out.push(pts[i]!);
  out.push(at(b));
  return out;
}

/** A per-point value of a wall resampled onto `wallLine(w, x, R, trim)`'s points. */
function trimValues(w: RetainingWall, v: Float64Array, trim: number, R: number): Float64Array {
  if (!(trim > 0)) return v;
  const n = w.top.length;
  const pts: Vec3d[] = [];
  for (let i = 0; i < n; i++)
    pts.push(new Vec3d(w.points[i * 3]!, w.points[i * 3 + 1]!, w.points[i * 3 + 2]!));
  const s = stations(pts, R);
  const len = s[n - 1]!;
  const value = (x: number): number => {
    let i = 0;
    while (i + 2 < n && s[i + 1]! < x) i++;
    const t = Math.min(1, Math.max(0, (x - s[i]!) / Math.max(1e-9, s[i + 1]! - s[i]!)));
    return v[i]! + (v[i + 1]! - v[i]!) * t;
  };
  const a = Math.min(trim, len / 2 - 0.25);
  const b = len - a;
  const out = [value(a)];
  for (let i = 0; i < n; i++) if (s[i]! > a + 0.05 && s[i]! < b - 0.05) out.push(v[i]!);
  out.push(value(b));
  return Float64Array.from(out);
}

/**
 * The edit operators of a wall (layer 4, holds): the road's level held (`max`) from the road's
 * edge out to the step, and the cut's (`min`) from the step to just inside the face, each a
 * spline along the wall of that band's half-width, so the ground's step stands in the middle of
 * the stone. Both carry the wall's source, so the seams' excerpt carries them with it.
 */
export function wallOperators(w: RetainingWall, ref: number, R: number): EditOperator[] {
  const fade = 0.1;
  const band = (x0: number, x1: number, z: Float64Array, blend: 'max' | 'min'): EditOperator => {
    // The band's round ends kept within the wall's: its half-width taken off each end.
    const half = (x1 - x0) / 2;
    const points = wallLine(w, (x0 + x1) / 2, R, half);
    const zs = trimValues(w, z, half, R);
    return {
      layer: LAYER.hold,
      priority: 0,
      source: { kind: 'wall', ref },
      footprint: {
        kind: 'spline',
        points,
        halfWidth: new Float64Array(zs.length).fill(half),
      },
      target: { kind: 'profile', z: zs },
      blend,
      falloff: { inner: 0, outer: fade },
    };
  };
  return [
    band(-RETAIN.back, RETAIN.step - fade, w.top, 'max'),
    band(RETAIN.step + fade, RETAIN.thickness - RETAIN.inset, w.foot, 'min'),
  ];
}
