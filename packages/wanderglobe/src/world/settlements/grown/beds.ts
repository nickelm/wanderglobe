/**
 * The streets' beds (P-065): each street's height along its line, eased over the ground's bumps
 * and pinned where it meets another, cut or filled by little; where it still climbs steeper than
 * feet and carts can take, that stretch becomes steps.
 */
import * as exact from '../../../core/exact';
import { segDist } from '../geom';
import type { Crossing } from './crossings';
import { arcs, cut, onLine } from './lines';
import { boxOf } from './net';
import type { Way } from './net';
import { ROAD_SHIFT } from './paths';
import type { SiteGround } from './site';
import type { Paving } from './surfaces';
import type { Town } from './town';
import type { StairFlight, StreetRole } from './types';

const BED = {
  /** Most a street is cut into or raised over the ground (m). */
  shift: 1.4,
  /** Stiffness: how much a point follows its neighbors against its ground. */
  stiff: 5,
  /** Shortest run of steps (m). */
  least: 5,
  /** Shortest stretch between two meeting streets that still has steps, and their distance from the paving (m). */
  tread: 1.2,
  apart: 0.3,
  /** Risers in one flight before a landing. */
  flight: 7,
  /** Steepest tilt of a square (m per m). */
  square: 0.055,
};

/** A tilted plane: its height `z` at (x, y) and its rise per meter east and north. */
export interface Plane {
  x: number;
  y: number;
  z: number;
  tilt: [number, number];
}

export const planeAt = (p: Plane, x: number, y: number): number =>
  p.z + p.tilt[0] * (x - p.x) + p.tilt[1] * (y - p.y);

/** A street as the plan has it: a stretch of a way of one role. */
export interface Bed {
  way: number;
  /** Arc lengths on the way it runs between. */
  a0: number;
  a1: number;
  role: StreetRole;
  points: number[];
  z: number[];
  grade: number;
  /** Laid with stone. */
  paved: boolean;
  /** The crossing it bridges, where it is a bridge's deck (WP-2.234). */
  over?: Crossing;
}

export interface Beds {
  list: Bed[];
  /** The height of a way's bed at an arc length. */
  at(way: number, a: number): number;
  /** The bed that holds a way at an arc length: index in `list`. */
  of(way: number, a: number): number;
  /** The square's plane. */
  square: Plane | null;
  stairs: StairFlight[];
}

/** Gives every way a point where another meets it, and the meeting streets the same point. */
function tieJoints(t: Town): void {
  const { ways, joints } = t.net;
  /** Arc lengths already tied to another street, by way. */
  const tied: number[][] = ways.map(() => []);
  const tiedAt = (w: Way, a: number): number | undefined =>
    tied[w.index]!.find((s) => Math.abs(s - a) < 0.8);
  /** The point of `w` at `a`, made a vertex; moved to `to` unless something is tied to it. */
  const vertex = (w: Way, a: number, to: { x: number; y: number }): { x: number; y: number } => {
    const old = tiedAt(w, a);
    let k = w.arc.findIndex((s) => Math.abs(s - (old ?? a)) < (old === undefined ? 0.8 : 1e-9));
    if (old !== undefined) return { x: w.points[k * 2]!, y: w.points[k * 2 + 1]! };
    if (k < 0) {
      k = w.arc.findIndex((s) => s > a);
      w.points.splice(k * 2, 0, to.x, to.y);
      // Arc lengths keep their old measure, so the lots' places stay true.
      w.arc.splice(k, 0, a);
    }
    const end = w.arc.length - 1;
    const seam = w.kind === 'ring' && (k === 0 || k === end);
    for (const i of seam ? [0, end] : [k]) {
      w.points[i * 2] = to.x;
      w.points[i * 2 + 1] = to.y;
      tied[w.index]!.push(w.arc[i]!);
    }
    return to;
  };
  // Where a guest's end is tied already, its host comes to it.
  for (const j of joints) {
    const host = ways[j.i]!;
    const guest = ways[j.j]!;
    const o = onLine(host.points, host.arc, j.a);
    const held = tiedAt(guest, j.b);
    const at = held === undefined ? o : vertex(guest, j.b, o);
    vertex(guest, j.b, vertex(host, j.a, at));
  }
  for (const w of ways) w.box = boxOf(w.points);
}

export function layBeds(t: Town, paved: Paving, crossings: readonly Crossing[] = []): Beds {
  tieJoints(t);
  const g = t.ground;
  const { ways, joints } = t.net;
  const heights: number[][] = [];
  let square: Plane | null = null;
  ways.forEach((w, i) => {
    const pins = new Map<number, number>();
    const over = crossings.filter((c) => c.way === i);
    for (const j of joints) {
      const [me, it] =
        j.j === i && j.i < i
          ? [j.b, [j.i, j.a]]
          : j.i === i && j.j < i
            ? [j.a, [j.j, j.b]]
            : [0, null];
      if (!it) continue;
      const [other, a] = it as [number, number];
      const k = nearestVertex(w.arc, me);
      pins.set(k, heightOn(ways[other]!, heights[other]!, a));
    }
    // A bridge's deck is laid already; where the street ends on it, the other street's bed holds.
    for (const c of over) {
      const from = nearestVertex(w.arc, c.a0);
      c.z.forEach((z, k) => pins.has(from + k) || pins.set(from + k, z));
    }
    if (w.kind === 'ring') {
      square = plane(g, w);
      const s = square;
      heights.push(w.arc.map((_, k) => planeAt(s, w.points[k * 2]!, w.points[k * 2 + 1]!)));
      return;
    }
    heights.push(profile(t, w, pins));
  });
  const list: Bed[] = [];
  const stairs: StairFlight[] = [];
  ways.forEach((w, i) =>
    split(
      t,
      w,
      heights[i]!,
      paved,
      crossings.filter((c) => c.way === i),
      list,
      stairs,
    ),
  );
  const byWay = ways.map((_, i) => list.map((_b, k) => k).filter((k) => list[k]!.way === i));
  return {
    list,
    at: (way, a) => heightOn(ways[way]!, heights[way]!, a),
    of: (way, a) => {
      const mine = byWay[way]!;
      return mine.find((k) => a <= list[k]!.a1 + 1e-6) ?? mine[mine.length - 1]!;
    },
    square,
    stairs,
  };
}

function nearestVertex(s: readonly number[], a: number): number {
  let best = 0;
  for (let k = 1; k < s.length; k++) if (Math.abs(s[k]! - a) < Math.abs(s[best]! - a)) best = k;
  return best;
}

function heightOn(w: Way, z: readonly number[], a: number): number {
  const s = w.arc;
  for (let k = 0; k + 1 < s.length; k++)
    if (a <= s[k + 1]!) {
      const f = Math.max(0, Math.min(1, (a - s[k]!) / Math.max(1e-6, s[k + 1]! - s[k]!)));
      return z[k]! + (z[k + 1]! - z[k]!) * f;
    }
  return z[z.length - 1]!;
}

/** The plane nearest the ground round a square, its tilt held down. */
function plane(g: SiteGround, w: Way): Plane {
  const p = w.points;
  const n = p.length / 2 - 1;
  let [sx, sy, sh] = [0, 0, 0];
  for (let k = 0; k < n; k++) {
    sx += p[k * 2]! / n;
    sy += p[k * 2 + 1]! / n;
    sh += g.height(p[k * 2]!, p[k * 2 + 1]!) / n;
  }
  let [xx, xy, yy, xh, yh] = [1e-6, 0, 1e-6, 0, 0];
  for (let k = 0; k < n; k++) {
    const x = p[k * 2]! - sx;
    const y = p[k * 2 + 1]! - sy;
    const h = g.height(p[k * 2]!, p[k * 2 + 1]!) - sh;
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xh += x * h;
    yh += y * h;
  }
  const det = xx * yy - xy * xy || 1;
  let tx = (xh * yy - yh * xy) / det;
  let ty = (yh * xx - xh * xy) / det;
  const l = exact.hypot(tx, ty);
  if (l > BED.square) {
    tx *= BED.square / l;
    ty *= BED.square / l;
  }
  return { x: sx, y: sy, z: sh, tilt: [tx, ty] };
}

/** One street's heights at its points. */
function profile(t: Town, w: Way, pins: ReadonlyMap<number, number>): number[] {
  if (w.level !== undefined) return w.arc.map(() => w.level!);
  const g = t.ground;
  const s = w.arc;
  const n = s.length;
  const p = w.points;
  const h: number[] = [];
  for (let k = 0; k < n; k++) h.push(g.height(p[k * 2]!, p[k * 2 + 1]!));
  // Over a river the bed is the bridge's: straight from bank to bank.
  for (let k = 0; k < n; k++) {
    if (g.shore(p[k * 2]!, p[k * 2 + 1]!) > 0.5) continue;
    let e = k;
    while (e < n - 1 && g.shore(p[e * 2]!, p[e * 2 + 1]!) <= 0.5) e++;
    const from = Math.max(0, k - 1);
    for (let q = k; q < e; q++)
      h[q] = h[from]! + ((h[e]! - h[from]!) * (s[q]! - s[from]!)) / Math.max(1, s[e]! - s[from]!);
    k = e;
  }
  const z = h.slice();
  for (const [k, v] of pins) z[k] = v;
  const most = t.pack.layout.streets[w.role].maxGrade * 0.97;
  const shift = w.kind === 'road' ? ROAD_SHIFT : BED.shift;
  const hold = (k: number, v: number): number =>
    Math.max(h[k]! - shift, Math.min(h[k]! + shift, v));
  for (let sweep = 0; sweep < 90; sweep++) {
    const stiff = w.kind === 'road' && t.input.arterials.length ? BED.stiff * 0.5 : BED.stiff;
    for (let q = 0; q < n; q++) {
      const k = sweep % 2 ? n - 1 - q : q;
      if (pins.has(k)) continue;
      const a = Math.max(0, k - 1);
      const b = Math.min(n - 1, k + 1);
      const da = Math.max(0.5, s[k]! - s[a]!);
      const db = Math.max(0.5, s[b]! - s[k]!);
      const even = a === k ? z[b]! : b === k ? z[a]! : (z[a]! * db + z[b]! * da) / (da + db);
      z[k] = hold(k, (h[k]! + stiff * even) / (1 + stiff));
    }
    if (sweep < 30) continue;
    // Too steep a piece gives at both ends.
    for (let k = 0; k + 1 < n; k++) {
      const d = s[k + 1]! - s[k]!;
      const over = Math.abs(z[k + 1]! - z[k]!) - most * d;
      if (over <= 0) continue;
      const way = z[k + 1]! > z[k]! ? 1 : -1;
      const [pa, pb] = [pins.has(k), pins.has(k + 1)];
      if (!pa) z[k] = hold(k, z[k]! + way * over * (pb ? 1 : 0.5));
      if (!pb) z[k + 1] = hold(k + 1, z[k + 1]! - way * over * (pa ? 1 : 0.5));
    }
  }
  return z;
}

/** Cuts a way where its bed is too steep into streets and steps, and at its bridges. */
function split(
  t: Town,
  w: Way,
  z: number[],
  paved: Paving,
  over: readonly Crossing[],
  list: Bed[],
  stairs: StairFlight[],
): void {
  const s = w.arc;
  const n = s.length;
  const most = t.pack.layout.streets[w.role].maxGrade;
  const L = s[n - 1]!;
  const grade = (k: number): number =>
    Math.abs(z[k + 1]! - z[k]!) / Math.max(0.3, s[k + 1]! - s[k]!);
  // Carts must reach the place: its roads never become steps.
  const walked = w.kind !== 'road' && w.role !== 'main';
  const push = (a0: number, a1: number, role: StreetRole, bridge?: Crossing): void => {
    if (a1 - a0 < 0.5) return;
    const points = a0 <= 0 && a1 >= L ? w.points.slice() : cut(w.points, s, a0, a1);
    const local = arcs(points);
    const zs: number[] = [];
    // The way's own measure along the cut piece.
    const len = local[local.length - 1]! || 1;
    if (a0 <= 0 && a1 >= L) zs.push(...z);
    else for (const a of local) zs.push(heightOn(w, z, a0 + (a / len) * (a1 - a0)));
    let steep = 0;
    for (let k = 0; k + 1 < zs.length; k++)
      if (local[k + 1]! - local[k]! > 0.3)
        steep = Math.max(steep, Math.abs(zs[k + 1]! - zs[k]!) / (local[k + 1]! - local[k]!));
    if (role === 'steps') {
      const met = meetings(t, w).map(([a, by]) => [((a - a0) / (a1 - a0)) * len, by] as const);
      let from = 0;
      for (const [a, by] of [...met, [len + 1, 1] as const]) {
        const to = Math.min(len, a - by);
        if (to - from >= BED.tread)
          flights(t, points, local, zs, from, to, list.length, w.halfWidth, stairs);
        from = Math.max(from, a + by);
      }
    }
    const mid = paved.at(w, 0.5 * (a0 + a1));
    const bed: Bed = { way: w.index, a0, a1, role, points, z: zs, grade: steep, paved: mid };
    list.push(bridge ? { ...bed, paved: false, over: bridge } : bed);
  };
  /** A stretch between steps, in pieces of one surface. */
  const lay = (a0: number, a1: number): void => {
    let from = a0;
    for (const c of paved.cuts(w))
      if (c > from + 8 && c < a1 - 8) {
        push(from, c, w.role);
        from = c;
      }
    push(from, a1, w.role);
  };
  /** A stretch of the way between its ends and its bridges. */
  const ashore = (first: number, end: number): void => {
    const cuts: { a: number; b: number }[] = [];
    if (walked && w.kind !== 'ring')
      for (let k = 0; k + 1 < n; k++) {
        if (over.length && (s[k + 1]! <= first + 1e-6 || s[k]! >= end - 1e-6)) continue;
        if (grade(k) <= most * 1.02) continue;
        const last = cuts[cuts.length - 1];
        if (last && s[k]! - last.b < 9) last.b = s[k + 1]!;
        else cuts.push({ a: s[k]!, b: s[k + 1]! });
      }
    for (const c of cuts) {
      const more = BED.least - (c.b - c.a);
      if (more > 0) {
        c.a = Math.max(first, c.a - more / 2);
        c.b = Math.min(end, c.b + more / 2);
      }
      if (c.a - first < 6) c.a = first;
      if (end - c.b < 6) c.b = end;
    }
    let at = first;
    for (const c of cuts) {
      lay(at, c.a);
      push(Math.max(at, c.a), c.b, 'steps');
      at = c.b;
    }
    lay(at, end);
  };
  let at = 0;
  for (const c of over) {
    ashore(at, c.a0);
    push(c.a0, c.a1, w.role, c);
    at = c.a1;
  }
  ashore(at, L);
}

/**
 * Where other streets meet a way: how far along it, in order, and how much of it their paving
 * takes to either side. Steps end there, or their slabs would lie across that paving.
 */
function meetings(t: Town, w: Way): [number, number][] {
  const { ways, joints } = t.net;
  const out: [number, number][] = [];
  const meet = (a: number, other: Way, b: number): void => {
    const me = onLine(w.points, w.arc, a);
    const it = onLine(other.points, other.arc, b);
    // Two ways that meet at a slant share more of their length; along one another, no more yet.
    const sin = Math.max(0.35, Math.abs(me.tx * it.ty - me.ty * it.tx));
    const cos = Math.abs(me.tx * it.tx + me.ty * it.ty);
    out.push([a, (other.halfWidth + w.halfWidth * cos) / sin + BED.apart]);
  };
  for (const j of joints) {
    if (j.i === w.index) meet(j.a, ways[j.j]!, j.b);
    else if (j.j === w.index) meet(j.b, ways[j.i]!, j.a);
  }
  // An end that lies on another street's paving without a joint meets it all the same.
  for (const a of [0, w.arc[w.arc.length - 1]!]) {
    const { x, y } = onLine(w.points, w.arc, a);
    for (const other of ways) {
      if (other === w || out.some(([q]) => Math.abs(q - a) < 0.8)) continue;
      const { points: p, arc } = other;
      for (let i = 0; i + 1 < arc.length; i++) {
        const near = segDist(x, y, p[i * 2]!, p[i * 2 + 1]!, p[i * 2 + 2]!, p[i * 2 + 3]!);
        if (near.d >= other.halfWidth) continue;
        meet(a, other, arc[i]! + near.t * (arc[i + 1]! - arc[i]!));
        break;
      }
    }
  }
  return out.sort((p, q) => p[0] - q[0]);
}

/** Flights with landings between them along a stretch of steps, from `from` to `to`. */
function flights(
  t: Town,
  p: number[],
  s: number[],
  z: number[],
  from: number,
  to: number,
  street: number,
  halfWidth: number,
  out: StairFlight[],
): void {
  const { riser, tread } = t.pack.levels;
  const L = to - from;
  const zAt = (a: number): number => {
    for (let k = 0; k + 1 < s.length; k++)
      if (a <= s[k + 1]!)
        return z[k]! + ((z[k + 1]! - z[k]!) * (a - s[k]!)) / Math.max(1e-6, s[k + 1]! - s[k]!);
    return z[z.length - 1]!;
  };
  const n = Math.ceil(Math.abs(zAt(to) - zAt(from)) / riser);
  if (n < 1) return;
  const count = Math.max(1, Math.ceil(n / BED.flight));
  for (let f = 0; f < count; f++) {
    const a0 = from + (L * f) / count;
    const a1 = from + (L * (f + 1)) / count;
    const z0 = zAt(a0);
    const z1 = zAt(a1);
    const risers = Math.max(1, Math.ceil(Math.abs(z1 - z0) / riser - 1e-6));
    // Wide treads where the slope is gentle, never narrower than the ground allows.
    const run = Math.min(
      a1 - a0,
      risers * Math.max(tread, Math.min(0.62, (0.8 * (a1 - a0)) / risers)),
    );
    const mid = 0.5 * (a0 + a1);
    const q0 = onLine(p, s, mid - run / 2);
    const q1 = onLine(p, s, mid + run / 2);
    const up = z1 >= z0;
    const [lo, hi] = up ? [q0, q1] : [q1, q0];
    out.push({
      street,
      x0: lo.x,
      y0: lo.y,
      z0: Math.min(z0, z1),
      x1: hi.x,
      y1: hi.y,
      z1: Math.max(z0, z1),
      halfWidth: Math.max(0.8, halfWidth - 0.15),
      risers,
    });
  }
}
