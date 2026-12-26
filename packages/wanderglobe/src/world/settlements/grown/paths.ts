/**
 * Least-cost ways over the ground (P-065): what carts and feet wear in before anyone plans a
 * street. Climbing costs more than going round, water costs dear, and a way already trodden costs
 * little, so later ways join earlier ones and run together.
 */
import * as exact from '../../../core/exact';
import { simplify } from '../geom';
import { relax, resample } from './lines';
import { Land } from './net';
import type { StreetNet } from './net';
import type { SiteGround } from './site';

/** Most a road that carts must take is cut into or raised over the ground (m). */
export const ROAD_SHIFT = 2.6;

const STEPS: readonly [number, number][] = [
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
  [2, 1],
  [1, 2],
  [-1, 2],
  [-2, 1],
  [-2, -1],
  [-1, -2],
  [1, -2],
  [2, -1],
];

/** A binary heap of nodes by cost. */
class Heap {
  private readonly cost: number[] = [];
  private readonly node: number[] = [];
  get size(): number {
    return this.node.length;
  }
  push(c: number, n: number): void {
    let i = this.node.length;
    this.cost.push(c);
    this.node.push(n);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.cost[p]! <= c) break;
      this.cost[i] = this.cost[p]!;
      this.node[i] = this.node[p]!;
      i = p;
    }
    this.cost[i] = c;
    this.node[i] = n;
  }
  pop(): [number, number] {
    const c = this.cost[0]!;
    const n = this.node[0]!;
    const lc = this.cost.pop()!;
    const ln = this.node.pop()!;
    const size = this.node.length;
    if (size) {
      let i = 0;
      for (;;) {
        let k = 2 * i + 1;
        if (k >= size) break;
        if (k + 1 < size && this.cost[k + 1]! < this.cost[k]!) k++;
        if (this.cost[k]! >= lc) break;
        this.cost[i] = this.cost[k]!;
        this.node[i] = this.node[k]!;
        i = k;
      }
      this.cost[i] = lc;
      this.node[i] = ln;
    }
    return [c, n];
  }
}

export interface PathRule {
  /** What climbing at a grade of 0.1 adds to a level meter's cost. */
  climb: number;
  /** Grade past which a way is all but closed. */
  maxGrade: number;
  /** How much the ground's small differences bend it (0: straight). */
  wander: number;
}

/**
 * The cheapest way from a point to the first node `goal` accepts, or null. Nodes lie every
 * `stride` patch cells. It crosses streets cheaply, plots hardly ever, water at a bridge's price.
 */
export function leastWay(
  g: SiteGround,
  net: StreetNet | null,
  from: readonly [number, number],
  goal: (x: number, y: number) => boolean,
  rule: PathRule,
  stride = 1,
): number[] | null {
  const { patch } = g;
  const nx = Math.floor((g.nx - 1) / stride) + 1;
  const ny = Math.floor((g.ny - 1) / stride) + 1;
  const cell = g.cell * stride;
  const n = nx * ny;
  const cost = new Float64Array(n).fill(Infinity);
  const back = new Int32Array(n).fill(-1);
  const X = (k: number): number => patch.x0 + (k % nx) * cell;
  const Y = (k: number): number => patch.y0 + Math.floor(k / nx) * cell;
  const H = (k: number): number =>
    patch.height[Math.floor(k / nx) * stride * g.nx + (k % nx) * stride]!;
  // What a meter costs at a node before its climb.
  const price = new Float32Array(n);
  const priceAt = (k: number): number => {
    if (price[k]) return price[k]!;
    const x = X(k);
    const y = Y(k);
    const m = Math.floor(k / nx) * stride * g.nx + (k % nx) * stride;
    let p =
      1 +
      rule.wander * (0.5 + 0.9 * g.noise.noise(x / 55, y / 55, 3.7)) +
      0.25 * rule.wander * g.noise.noise(x / 21, y / 21, 9.1);
    p = Math.max(0.35, p);
    const wet = g.wet[m]!;
    if (wet <= 0) p = 24;
    else if (wet < 9) p += (9 - wet) * 0.3;
    if (net) {
      const l = net.at(x, y);
      if (l === Land.Street) p *= 0.3;
      else if (l === Land.Plot || l === Land.Band) p *= 14;
      else if (l === Land.Open) p *= 2;
      else if (l === Land.Steep) p *= 2;
    }
    price[k] = p;
    return p;
  };
  const start =
    Math.min(ny - 1, Math.max(0, Math.round((from[1] - patch.y0) / cell))) * nx +
    Math.min(nx - 1, Math.max(0, Math.round((from[0] - patch.x0) / cell)));
  const heap = new Heap();
  cost[start] = 0;
  heap.push(0, start);
  let end = -1;
  while (heap.size) {
    const [c, k] = heap.pop();
    if (c > cost[k]!) continue;
    if (goal(X(k), Y(k))) {
      end = k;
      break;
    }
    const i = k % nx;
    const j = (k - i) / nx;
    const hk = H(k);
    const pk = priceAt(k);
    for (const [di, dj] of STEPS) {
      const a = i + di;
      const b = j + dj;
      if (a < 0 || b < 0 || a >= nx || b >= ny) continue;
      const m = b * nx + a;
      const l = cell * Math.sqrt(di * di + dj * dj);
      const grade = Math.abs(H(m) - hk) / l;
      const q = grade / 0.1;
      let f = 1 + rule.climb * q * q;
      if (grade > rule.maxGrade) f += 45 * (grade / rule.maxGrade - 1) + 3;
      const next = c + 0.5 * (pk + priceAt(m)) * l * f;
      if (next < cost[m]! - 1e-9) {
        cost[m] = next;
        back[m] = k;
        heap.push(next, m);
      }
    }
  }
  if (end < 0) return null;
  const out: number[] = [];
  for (let k = end; k >= 0; k = back[k]!) out.unshift(X(k), Y(k));
  out[0] = from[0];
  out[1] = from[1];
  return out;
}

/** A trodden way as a street: the lattice's corners worn off into one winding line. */
export function worn(p: readonly number[], cell: number, step = 6): number[] {
  const flat = simplify(p.slice(), 0.8 * cell);
  return relax(resample(relax(resample(flat, step), 14), step), 6);
}

/**
 * The same on a hillside: a bend that keeps a way within `most` (rise over run) stays, however
 * often it is trodden. Feet cut corners only where the ground lets them.
 */
export function wornOn(
  g: SiteGround,
  p: readonly number[],
  cell: number,
  most: number,
  step = 6,
): number[] {
  let q = resample(simplify(p.slice(), 0.5 * cell), step);
  const steep = (ax: number, ay: number, bx: number, by: number): number =>
    Math.abs(g.height(bx, by) - g.height(ax, ay)) / Math.max(1, exact.hypot(bx - ax, by - ay));
  for (let round = 0; round < 3; round++) {
    for (let sweep = 0; sweep < 8; sweep++)
      for (let k = 2; k + 3 < q.length; k += 2) {
        const [ax, ay, bx, by] = [q[k - 2]!, q[k - 1]!, q[k + 2]!, q[k + 3]!];
        const x = 0.5 * q[k]! + 0.25 * (ax + bx);
        const y = 0.5 * q[k + 1]! + 0.25 * (ay + by);
        const now = Math.max(steep(ax, ay, x, y), steep(x, y, bx, by));
        if (now > most) {
          const was = Math.max(steep(ax, ay, q[k]!, q[k + 1]!), steep(q[k]!, q[k + 1]!, bx, by));
          if (now > was) continue;
        }
        q[k] = x;
        q[k + 1] = y;
      }
    q = resample(q, step);
  }
  return q;
}

/**
 * How far (m) a bed along a line would miss its limits: no steeper than `most` and never more than
 * `shift` m over or under the ground. 0 when a road can be built there. Over water it is a bridge.
 */
export function bedMiss(g: SiteGround, p: readonly number[], most: number, shift: number): number {
  let [lo, hi] = [-Infinity, Infinity];
  let miss = 0;
  let [x, y] = [p[0]!, p[1]!];
  let run = 0;
  for (let k = 0; k < p.length; k += 2) {
    run += exact.hypot(p[k]! - x, p[k + 1]! - y);
    x = p[k]!;
    y = p[k + 1]!;
    if (g.shore(x, y) <= 0.5) continue;
    const h = g.height(x, y);
    lo = Math.max(h - shift, lo - most * run);
    hi = Math.min(h + shift, hi + most * run);
    run = 0;
    if (lo > hi) {
      miss = Math.max(miss, lo - hi);
      lo = hi = 0.5 * (lo + hi);
    }
  }
  return miss;
}

/**
 * The way of a road that carts must take: the least-cost way, or where that climbs too steeply for
 * any bed, one found with longer strides, which turns back and forth up the slope.
 */
export function cartWay(
  g: SiteGround,
  net: StreetNet | null,
  from: readonly [number, number],
  goal: (x: number, y: number) => boolean,
  rule: PathRule,
  shift: number,
): number[] | null {
  let best: number[] | null = null;
  let least = Infinity;
  for (const stride of [1, 2, 3, 4]) {
    const p = leastWay(g, net, from, goal, rule, stride);
    if (!p) continue;
    const q = stride === 1 ? worn(p, g.cell) : wornOn(g, p, g.cell, rule.maxGrade);
    const miss = bedMiss(g, q, rule.maxGrade, shift);
    if (miss < least - 0.25) {
      best = q;
      least = miss;
    }
    if (miss <= 0) break;
  }
  return best;
}

/**
 * Bends a line sideways by a slow wave where it runs straight for long: feet wander on open
 * ground. The ends stay. `amount` is the wave's height (m).
 */
export function wander(g: SiteGround, p: readonly number[], amount: number): number[] {
  if (amount <= 0) return p.slice();
  const n = p.length / 2;
  const out = p.slice();
  for (let i = 1; i < n - 1; i++) {
    const x = p[i * 2]!;
    const y = p[i * 2 + 1]!;
    const tx = p[i * 2 + 2]! - p[i * 2 - 2]!;
    const ty = p[i * 2 + 3]! - p[i * 2 - 1]!;
    const l = exact.hypot(tx, ty) || 1;
    const ends = Math.min(1, Math.min(i, n - 1 - i) / 5);
    const d = amount * ends * 2 * g.noise.noise(x / 46, y / 46, 21.3);
    const qx = x - (ty / l) * d;
    const qy = y + (tx / l) * d;
    if (g.shore(qx, qy) < 5 && g.shore(x, y) >= 5) continue;
    out[i * 2] = qx;
    out[i * 2 + 1] = qy;
  }
  return relax(out, 2);
}
