/**
 * The street net while a settlement grows (P-065): its streets and where they meet, the walking
 * distance from the heart along them, and a raster of what lies on every few square meters, which
 * the lanes and plots ask before they take ground.
 */
import * as exact from '../../../core/exact';
import type { Poly } from '../geom';
import { arcs, nearestOn, onLine } from './lines';
import type { OnLine } from './lines';
import type { SiteGround } from './site';
import type { StreetRole } from './types';

/** What lies on a cell of the raster. */
export const Land = {
  Free: 0,
  Water: 1,
  Steep: 2,
  /** Beyond the built-up outline: streets may run on, plots may not. */
  Out: 3,
  /** A brook's bed, or a laid road's paving without a street: streets cross it, nothing stands in it. */
  Brook: 4,
  Street: 5,
  Plot: 6,
  /** Kept clear for the wall and the lane along it. */
  Band: 7,
  /** The square, the green, the quay. */
  Open: 8,
} as const;

/** How a street came to be, which decides what may grow from it. */
export type WayKind = 'road' | 'ring' | 'track' | 'lane' | 'back' | 'alley' | 'quay' | 'wall';

/** A place kept open on a street's side for a lane to leave by, or taken by one. */
export interface Mouth {
  a: number;
  half: number;
  taken: boolean;
  /** How often no lane fit here. */
  tries: number;
}

export interface Side {
  /** 1 on the left of the street's direction, −1 on its right. */
  way: 1 | -1;
  /** Arc length (m) up to which plots have been tried. */
  next: number;
  mouths: Mouth[];
  /** Nothing may front here (a square's inner side). */
  closed: boolean;
}

export interface Way {
  index: number;
  points: number[];
  arc: number[];
  length: number;
  role: StreetRole;
  kind: WayKind;
  halfWidth: number;
  era: number;
  /** Straight and even, laid at once (a boom's quarter, a grid plan). */
  regular: boolean;
  sides: [Side, Side];
  /** Whether each end meets another street. */
  meets: [boolean, boolean];
  /** Whether a lane may run on from its far end, and how often none did. */
  tip: { open: boolean; tries: number };
  /** Walking cost per meter against a lane's. */
  weight: number;
  /** Its box: x0, y0, x1, y1 (m). */
  box: [number, number, number, number];
  /** Known distances from the heart (m) at arc lengths. */
  knots: { a: number; d: number }[];
  /** A harbor's quay lies at one height (m), and no wall cuts it off. */
  level?: number;
}

export interface Joint {
  i: number;
  a: number;
  j: number;
  b: number;
}

const WEIGHT: Record<StreetRole, number> = {
  main: 0.7,
  street: 0.8,
  lane: 1,
  alley: 1.25,
  path: 1.2,
  steps: 1.6,
};

/** The box round a line's points. */
export function boxOf(p: readonly number[]): [number, number, number, number] {
  const b: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 2) {
    b[0] = Math.min(b[0], p[i]!);
    b[1] = Math.min(b[1], p[i + 1]!);
    b[2] = Math.max(b[2], p[i]!);
    b[3] = Math.max(b[3], p[i + 1]!);
  }
  return b;
}

export class StreetNet {
  readonly ways: Way[] = [];
  readonly joints: Joint[] = [];
  /** The raster's cell (m), origin and size. */
  readonly nx: number;
  readonly ny: number;
  readonly x0: number;
  readonly y0: number;
  readonly land: Uint8Array;
  /** The street or plot on a cell, −1 without. */
  readonly who: Int32Array;
  /** Boxes (x0, y0, x1, y1) of all ground taken so far, in order: what a cached course checks. */
  readonly taken: number[] = [];

  constructor(
    readonly ground: SiteGround,
    readonly cell: number,
    reach: number,
    /** What a meter of main road weighs in a walk against a lane's: people live strung along it. */
    private readonly mainWeight = 0.7,
  ) {
    const n = Math.ceil(reach / cell);
    this.x0 = -n * cell;
    this.y0 = -n * cell;
    this.nx = this.ny = 2 * n + 1;
    this.land = new Uint8Array(this.nx * this.ny);
    this.who = new Int32Array(this.nx * this.ny).fill(-1);
    const g = ground;
    for (let j = 0; j < this.ny; j++)
      for (let i = 0; i < this.nx; i++) {
        const x = this.x0 + i * cell;
        const y = this.y0 + j * cell;
        this.land[j * this.nx + i] =
          g.shore(x, y) < 4
            ? Land.Water
            : !g.inside(x, y)
              ? Land.Out
              : g.slope(x, y) > 0.42
                ? Land.Steep
                : Land.Free;
      }
    for (const b of g.input.brooks ?? [])
      this.paintLine(b.points, b.halfWidth + 1.5, Land.Brook, -1, true);
  }

  at(x: number, y: number): number {
    const i = Math.round((x - this.x0) / this.cell);
    const j = Math.round((y - this.y0) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return Land.Out;
    return this.land[j * this.nx + i]!;
  }

  whoAt(x: number, y: number): number {
    const i = Math.round((x - this.x0) / this.cell);
    const j = Math.round((y - this.y0) / this.cell);
    if (i < 0 || j < 0 || i >= this.nx || j >= this.ny) return -1;
    return this.who[j * this.nx + i]!;
  }

  private set(k: number, land: number, who: number, gently: boolean): void {
    const now = this.land[k]!;
    if (gently && now !== Land.Free && now !== Land.Steep) return;
    // A street stays a street under a plot's edge, and water stays water.
    if (land === Land.Plot && now === Land.Street) return;
    if (now === Land.Water && land !== Land.Street) return;
    if (land === Land.Band && now === Land.Street) return;
    this.land[k] = land;
    this.who[k] = who;
  }

  paintLine(p: readonly number[], half: number, land: number, who: number, gently = false): void {
    this.take(p, half);
    const c = this.cell;
    for (let s = 0; s + 3 < p.length; s += 2) {
      const ax = p[s]!;
      const ay = p[s + 1]!;
      const dx = p[s + 2]! - ax;
      const dy = p[s + 3]! - ay;
      const l2 = dx * dx + dy * dy || 1;
      const i0 = Math.max(0, Math.floor((Math.min(ax, ax + dx) - half - this.x0) / c));
      const i1 = Math.min(this.nx - 1, Math.ceil((Math.max(ax, ax + dx) + half - this.x0) / c));
      const j0 = Math.max(0, Math.floor((Math.min(ay, ay + dy) - half - this.y0) / c));
      const j1 = Math.min(this.ny - 1, Math.ceil((Math.max(ay, ay + dy) + half - this.y0) / c));
      for (let j = j0; j <= j1; j++)
        for (let i = i0; i <= i1; i++) {
          const px = this.x0 + i * c - ax;
          const py = this.y0 + j * c - ay;
          const t = Math.max(0, Math.min(1, (px * dx + py * dy) / l2));
          const ex = px - t * dx;
          const ey = py - t * dy;
          if (ex * ex + ey * ey <= half * half) this.set(j * this.nx + i, land, who, gently);
        }
    }
  }

  paintPoly(p: Poly, land: number, who: number, gently = false): void {
    this.take(p, 0);
    const c = this.cell;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (let i = 1; i < p.length; i += 2) {
      y0 = Math.min(y0, p[i]!);
      y1 = Math.max(y1, p[i]!);
    }
    const n = p.length / 2;
    const j1 = Math.min(this.ny - 1, Math.floor((y1 - this.y0) / c));
    for (let j = Math.max(0, Math.ceil((y0 - this.y0) / c)); j <= j1; j++) {
      const y = this.y0 + j * c + 1e-7;
      const xs: number[] = [];
      for (let i = 0, k = n - 1; i < n; k = i++) {
        const ya = p[i * 2 + 1]!;
        const yb = p[k * 2 + 1]!;
        if (ya > y !== yb > y)
          xs.push(p[i * 2]! + ((y - ya) * (p[k * 2]! - p[i * 2]!)) / (yb - ya));
      }
      xs.sort((a, b) => a - b);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        const i1 = Math.min(this.nx - 1, Math.floor((xs[q + 1]! - this.x0) / c));
        for (let i = Math.max(0, Math.ceil((xs[q]! - this.x0) / c)); i <= i1; i++)
          this.set(j * this.nx + i, land, who, gently);
      }
    }
  }

  /**
   * Free ground (m) from a point along a unit direction, up to `reach`: what ends it is in
   * `stopped` afterwards (a `Land` value, or −1 when nothing did).
   */
  free(x: number, y: number, dx: number, dy: number, reach: number): number {
    const step = this.cell;
    for (let d = 0; d <= reach; d += step) {
      const l = this.at(x + dx * d, y + dy * d);
      if (l !== Land.Free) {
        this.stopped = l;
        return d;
      }
    }
    this.stopped = -1;
    return reach;
  }
  stopped = -1;

  /** Whether ground within a box was taken since `taken` held `since` numbers. */
  touched(box: readonly number[], since: number): boolean {
    const t = this.taken;
    for (let i = since; i < t.length; i += 4)
      if (t[i]! < box[2]! && t[i + 2]! > box[0]! && t[i + 1]! < box[3]! && t[i + 3]! > box[1]!)
        return true;
    return false;
  }

  private take(p: readonly number[], half: number): void {
    const [x0, y0, x1, y1] = boxOf(p);
    this.taken.push(x0 - half, y0 - half, x1 + half, y1 + half);
  }

  add(o: {
    points: number[];
    role: StreetRole;
    kind: WayKind;
    halfWidth: number;
    era: number;
    regular?: boolean;
    closed?: 0 | 1 | -1;
  }): Way {
    const arc = arcs(o.points);
    const length = arc[arc.length - 1]!;
    const side = (way: 1 | -1): Side => ({
      way,
      next: 0,
      mouths: [],
      closed: o.closed === way,
    });
    const w: Way = {
      index: this.ways.length,
      points: o.points,
      arc,
      length,
      role: o.role,
      kind: o.kind,
      halfWidth: o.halfWidth,
      era: o.era,
      regular: o.regular ?? false,
      sides: [side(1), side(-1)],
      meets: [false, false],
      tip: { open: false, tries: 0 },
      weight: 1,
      box: boxOf(o.points),
      knots: [],
    };
    const g = this.ground;
    let climb = 0;
    for (let i = 0; i + 3 < o.points.length; i += 2)
      climb += Math.abs(
        g.height(o.points[i + 2]!, o.points[i + 3]!) - g.height(o.points[i]!, o.points[i + 1]!),
      );
    w.weight =
      o.kind === 'ring'
        ? 0.1
        : (o.role === 'main' ? this.mainWeight : WEIGHT[o.role]) *
          (1 + (3 * climb) / Math.max(1, length));
    this.ways.push(w);
    this.paintLine(o.points, o.halfWidth + 0.35 * this.cell, Land.Street, w.index);
    return w;
  }

  /** Records that street `j` meets street `i`: `a` on `i`, `b` on `j`; opens both mouths. */
  join(i: number, a: number, j: number, b: number): void {
    this.joints.push({ i, a, j, b });
    const wi = this.ways[i]!;
    const wj = this.ways[j]!;
    const mouth = (host: Way, at: number, guest: Way, end: number): void => {
      const o = onLine(host.points, host.arc, at);
      // The guest runs away from the host over its first meters.
      for (const way of [1, -1]) {
        const q = end + way * 9;
        if (q < -0.5 || q > guest.length + 0.5) continue;
        const g = onLine(guest.points, guest.arc, q);
        const dx = g.x - o.x;
        const dy = g.y - o.y;
        const l = exact.hypot(dx, dy) || 1;
        const across = (o.tx * dy - o.ty * dx) / l;
        const along = (o.tx * dx + o.ty * dy) / l;
        const sin = Math.max(0.45, Math.abs(across));
        const half = (guest.halfWidth + 0.4) / sin;
        const side = host.sides[across >= 0 ? 0 : 1];
        const lean = (along * host.halfWidth) / sin;
        const m = side.mouths.find((k) => !k.taken && Math.abs(k.a - at) < k.half + 1.5);
        if (m) {
          m.taken = true;
          m.a = at + lean;
          m.half = half;
        } else side.mouths.push({ a: at + lean, half, taken: true, tries: 0 });
      }
    };
    mouth(wi, a, wj, b);
    if (b > 1 && b < wj.length - 1) mouth(wj, b, wi, a);
    if (b <= 1) wj.meets[0] = true;
    if (b >= wj.length - 1) wj.meets[1] = true;
    if (a <= 1) wi.meets[0] = true;
    if (a >= wi.length - 1) wi.meets[1] = true;
    this.relax();
  }

  /** Walking distance (m, a main street's counting less) from the heart to a place on a street. */
  net(w: Way, a: number): number {
    let d = Infinity;
    for (const k of w.knots) d = Math.min(d, k.d + Math.abs(k.a - a) * w.weight);
    return d;
  }

  private knot(w: Way, a: number, d: number): boolean {
    if (d >= this.net(w, a) - 0.01) return false;
    const k = w.knots.find((q) => Math.abs(q.a - a) < 0.01);
    if (k) k.d = d;
    else w.knots.push({ a, d });
    return true;
  }

  /** A second heart, `d` m from the first: people settle round it as early as at that distance. */
  heart(w: Way, a: number, d: number): void {
    this.knot(w, a, d);
    this.relax();
  }

  /** Lets plots stand beyond the built-up outline, within `r` m of a line. */
  settleBy(p: readonly number[], r: number): void {
    const g = this.ground;
    const s = arcs(p);
    const [x0, y0, x1, y1] = boxOf(p);
    for (let j = 0; j < this.ny; j++)
      for (let i = 0; i < this.nx; i++) {
        const k = j * this.nx + i;
        if (this.land[k] !== Land.Out) continue;
        const x = this.x0 + i * this.cell;
        const y = this.y0 + j * this.cell;
        if (x < x0 - r || y < y0 - r || x > x1 + r || y > y1 + r) continue;
        if (g.slope(x, y) > 0.42 || nearestOn(p, s, x, y).d > r) continue;
        this.land[k] = Land.Free;
      }
  }

  /** The heart: distance 0 along this whole street (a square's ring) or at one point of it. */
  source(w: Way, a = 0): void {
    this.knot(w, a, 0);
    this.relax();
  }

  relax(): void {
    for (let sweep = 0; sweep < 40; sweep++) {
      let moved = false;
      for (const t of this.joints) {
        const wi = this.ways[t.i]!;
        const wj = this.ways[t.j]!;
        if (this.knot(wj, t.b, this.net(wi, t.a))) moved = true;
        if (this.knot(wi, t.a, this.net(wj, t.b))) moved = true;
      }
      if (!moved) return;
    }
  }

  /** Gives a street's ground back to the land. */
  release(w: Way): void {
    const e = w.halfWidth + 2 * this.cell;
    const at = (v: number, from: number, most: number): number =>
      Math.max(0, Math.min(most, Math.round((v - from) / this.cell)));
    const [x0, y0, x1, y1] = w.box;
    for (let j = at(y0 - e, this.y0, this.ny - 1); j <= at(y1 + e, this.y0, this.ny - 1); j++)
      for (let i = at(x0 - e, this.x0, this.nx - 1); i <= at(x1 + e, this.x0, this.nx - 1); i++) {
        const k = j * this.nx + i;
        if (this.land[k] !== Land.Street || this.who[k] !== w.index) continue;
        this.land[k] = Land.Free;
        this.who[k] = -1;
      }
  }

  /** Whether a point lies on any street, or within `slack` m of its edge. */
  onStreet(x: number, y: number, slack: number): boolean {
    return this.ways.some((w) => {
      const b = w.box;
      const e = w.halfWidth + slack;
      if (x < b[0] - e || y < b[1] - e || x > b[2] + e || y > b[3] + e) return false;
      return nearestOn(w.points, w.arc, x, y).d < e;
    });
  }

  /** The nearest street to a point within `reach`, by its centerline; `skip` leaves some out. */
  nearest(
    x: number,
    y: number,
    reach: number,
    skip?: (w: Way) => boolean,
  ): { way: Way; d: number; on: OnLine } | null {
    let way: Way | null = null;
    let d = reach;
    let a = 0;
    for (const w of this.ways) {
      const b = w.box;
      if (x < b[0] - d || y < b[1] - d || x > b[2] + d || y > b[3] + d || skip?.(w)) continue;
      const n = nearestOn(w.points, w.arc, x, y);
      if (n.d >= d) continue;
      way = w;
      d = n.d;
      a = n.a;
    }
    return way && { way, d, on: onLine(way.points, way.arc, a) };
  }

  /** Distance (m) along a street from `a` to the nearest joint on it. */
  jointGap(w: Way, a: number): number {
    let d = Infinity;
    for (const t of this.joints) {
      if (t.i === w.index) d = Math.min(d, Math.abs(t.a - a));
      if (t.j === w.index) d = Math.min(d, Math.abs(t.b - a));
    }
    return d;
  }
}
