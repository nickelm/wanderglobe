/**
 * Lots along the streets (P-065): each side of a street is taken up from the heart outward, one
 * front beside the next, every lot running back from its front as far as the land is free. Old
 * wide lots near the heart are parted among heirs when the town grows round them.
 */
import type { Rng } from '../../../core/rng';
import { polyArea } from '../geom';
import type { Poly } from '../geom';
import { onLine, sq } from './lines';
import { Land } from './net';
import { outlying } from './streets';
import type { Way } from './net';
import type { PlotRule } from './stylePack';
import { beyondWall, farmsteads, leastDepth, OUTSIDE, plotRule, quarterAt } from './town';
import type { Lot, Town } from './town';
import type { QuarterKind } from './types';

/** A point beside a way: `d` m from its middle on a side, at arc length `a`. */
export function beside(w: Way, way: 1 | -1, a: number, d: number): [number, number] {
  const o = onLine(w.points, w.arc, a);
  return [o.x - o.ty * d * way, o.y + o.tx * d * way];
}

/** The ground a front could have at `a0`–`a1`: its depth (m), 0 when the front itself is taken. */
function room(t: Town, w: Way, way: 1 | -1, a0: number, a1: number, want: number): number {
  const net = t.net;
  const f = a1 - a0;
  const n = Math.max(2, Math.ceil(f / 5));
  let depth = want;
  for (let k = 0; k <= n; k++) {
    // Inset from the sides, which are shared with the neighbors.
    const a = a0 + Math.min(1.2, f * 0.1) + (f - 2 * Math.min(1.2, f * 0.1)) * (k / n);
    const o = onLine(w.points, w.arc, a);
    const nx = -o.ty * way;
    const ny = o.tx * way;
    const d0 = w.halfWidth + net.cell * 0.9;
    const reach = 2 * want + 10;
    const d = net.free(o.x + nx * d0, o.y + ny * d0, nx, ny, reach);
    if (d < 6) return 0;
    // Facing another street's back or front across free land: each takes half of what lies between.
    if (net.stopped === Land.Street && d < 2 * want) depth = Math.min(depth, shared(t, d));
    else depth = Math.min(depth, d - 0.6);
  }
  return depth;
}

/** This side's part of a strip `d` m deep between two streets. */
function shared(t: Town, d: number): number {
  const least = leastDepth(t, 'heart');
  // Too shallow for two rows: the street that asks first takes it all.
  if (d < 2.1 * least) return d - 0.6;
  return d * 0.5 - 0.3;
}

function lotPoly(w: Way, way: 1 | -1, a0: number, a1: number, depth: number): Poly {
  const h = w.halfWidth;
  // Along +u of the house: with the street on the right.
  const [s, e] = way === 1 ? [a0, a1] : [a1, a0];
  const a = beside(w, way, s, h);
  const b = beside(w, way, e, h);
  const m = beside(w, way, 0.5 * (s + e), h);
  const c = beside(w, way, e, h + depth);
  const d = beside(w, way, s, h + depth);
  // The front keeps the street's bend where it matters.
  const bow = Math.abs((b[0] - a[0]) * (m[1] - a[1]) - (b[1] - a[1]) * (m[0] - a[0]));
  const l = Math.sqrt(sq(b[0] - a[0]) + sq(b[1] - a[1])) || 1;
  return bow / l > 0.25 ? [...a, ...m, ...b, ...c, ...d] : [...a, ...b, ...c, ...d];
}

/** How far back lots at `a0`–`a1` can run before their sides meet or gape (a street's bend). */
function converge(w: Way, way: 1 | -1, a0: number, a1: number, depth: number): number {
  let d = depth;
  for (let k = 0; k < 6; k++) {
    const p = beside(w, way, a0, w.halfWidth);
    const q = beside(w, way, a1, w.halfWidth);
    const r = beside(w, way, a0, w.halfWidth + d);
    const s = beside(w, way, a1, w.halfWidth + d);
    const front = [q[0] - p[0], q[1] - p[1]];
    const back = [s[0] - r[0], s[1] - r[1]];
    const share = (front[0]! * back[0]! + front[1]! * back[1]!) / (sq(front[0]!) + sq(front[1]!));
    if (share > 0.45 && share < 1.75) return d;
    d *= 0.72;
  }
  return 0;
}

/** A front's width for this quarter: small ones oftener than large. */
function frontOf(rule: PlotRule, regular: boolean, r: Rng): number {
  const [lo, hi] = rule.frontage;
  if (regular) return lo + 0.42 * (hi - lo);
  const u = r.nextFloat();
  return lo + (hi - lo) * (0.65 * u + 0.35 * u * u);
}

export function newLot(
  t: Town,
  w: Way,
  side: 0 | 1,
  a0: number,
  a1: number,
  depth: number,
  kind: QuarterKind,
  net: number,
): Lot {
  const way = w.sides[side].way;
  const polygon = lotPoly(w, way, a0, a1, depth);
  const front = polygon.length / 2 - 3;
  const lot: Lot = {
    index: t.lots.length,
    way: w.index,
    side,
    a0,
    a1,
    polygon,
    frontage: [polygon[0]!, polygon[1]!, polygon[front * 2]!, polygon[front * 2 + 1]!],
    depth,
    kind,
    use: 'house',
    era: t.era,
    year: t.year,
    net,
    claim: null,
    gone: false,
    regular: t.regular || w.regular,
    scar: 'none',
  };
  t.lots.push(lot);
  t.net.paintPoly(polygon, Land.Plot, lot.index);
  return lot;
}

/**
 * Takes up lots along a side of `w` as far as walking distance `limit`, at most `want` of them;
 * says how many it took.
 */
export function layLots(t: Town, w: Way, side: 0 | 1, limit: number, want: number): number {
  const s = w.sides[side];
  if (s.closed || w.role === 'path' || w.kind === 'alley') return 0;
  const r = t.rng.lots;
  const slack = w.kind === 'road' && w.length > 40 ? 0 : 1;
  const loose = farmsteads(t);
  let took = 0;
  let a = Math.max(s.next, 0);
  while (took < want && a < w.length - 3) {
    let n = t.net.net(w, a);
    if (n > limit) break;
    const o = onLine(w.points, w.arc, a);
    n += outlying(t, o.x, o.y);
    if (n > limit) break;
    if (n + OUTSIDE > limit) {
      // Outside the wall nobody builds while there is room within.
      const p = beside(w, s.way, a, w.halfWidth + 4);
      if (beyondWall(t, p[0], p[1])) break;
    }
    const mouth = s.mouths.find((m) => m.a + m.half > a && m.a - m.half < a + 0.5);
    if (mouth) {
      a = mouth.a + mouth.half + 0.05;
      continue;
    }
    const at = beside(w, s.way, a + 4, w.halfWidth + 4);
    const kind = quarterAt(t, w, at[0], at[1], n);
    const rule = plotRule(t, kind);
    const regular = t.regular || w.regular;
    let f = frontOf(rule, regular, r);
    // The room to the next mouth or the street's end, shared out so that no sliver is left.
    let end = w.length - (w.meets[1] ? 2 : 0) + (slack ? 0 : 0);
    for (const m of s.mouths) if (m.a - m.half > a) end = Math.min(end, m.a - m.half - 0.05);
    const left = end - a;
    const least = rule.frontage[0] * 0.85;
    if (left < least) {
      a = end + 0.2;
      continue;
    }
    if (left < f + least) f = left <= rule.frontage[1] * 1.3 ? left : left / 2;
    const deep = regular
      ? 0.5 * (rule.depth[0] + rule.depth[1])
      : rule.depth[0] +
        (rule.depth[1] - rule.depth[0]) *
          (0.5 + 0.5 * t.ground.noise.noise(at[0] / 70, at[1] / 70, 5.3)) +
        r.range(-1.5, 1.5);
    let d = Math.min(deep, room(t, w, s.way, a, a + f, deep));
    if (d > 0) d = converge(w, s.way, a, a + f, d);
    if (d < leastDepth(t, kind) || !dryFront(t, w, s.way, a, a + f)) {
      a += Math.max(2, t.net.cell);
      continue;
    }
    newLot(t, w, side, a, a + f, d, kind, n);
    a += f;
    if (loose && !t.tight && kind !== 'harbor') {
      // Open ground, but not where it would cost the next farmstead its front.
      const spare = end - a - least;
      a += spare < 0 ? 0 : Math.min(spare, r.range(...loose.apart));
    }
    took++;
  }
  s.next = a;
  return took;
}

/** The front's ground is dry and not steeper than a house can take. */
function dryFront(t: Town, w: Way, way: 1 | -1, a0: number, a1: number): boolean {
  for (const a of [a0, 0.5 * (a0 + a1), a1]) {
    const p = beside(w, way, a, w.halfWidth + 6);
    if (!t.ground.buildable(p[0], p[1])) return false;
  }
  return true;
}

/** Parts a wide old lot near the heart into two or three narrow ones; says how many it added. */
export function partLot(t: Town, lot: Lot, kind: QuarterKind): number {
  const w = t.net.ways[lot.way]!;
  const rule = plotRule(t, kind);
  const f = lot.a1 - lot.a0;
  const n = Math.min(3, Math.floor(f / (rule.frontage[0] * 1.02)));
  lot.kind = kind;
  if (n < 2) return 0;
  const cuts = [lot.a0];
  for (let k = 1; k < n; k++)
    cuts.push(lot.a0 + (f * (k + (lot.regular ? 0 : t.rng.lots.range(-0.08, 0.08)))) / n);
  cuts.push(lot.a1);
  lot.gone = true;
  for (let k = 0; k < n; k++) {
    const q = newLot(t, w, lot.side, cuts[k]!, cuts[k + 1]!, lot.depth, kind, lot.net);
    // One heir keeps the old house's place in time.
    if (k === 0) {
      q.era = lot.era;
      q.year = lot.year;
    }
  }
  return n - 1;
}

/** The lots of one side of a way in order along it. */
export function row(t: Town, way: number, side: 0 | 1): Lot[] {
  return t.lots
    .filter((l) => !l.gone && l.way === way && l.side === side)
    .sort((a, b) => a.a0 - b.a0);
}

/** The lots of a row from one of them outward whose fronts make `front` m, or null (`mergeLots`). */
function runOf(t: Town, lot: Lot, front: number, depth: number, most: number): Lot[] | null {
  if (lot.depth < depth) return null;
  const line = row(t, lot.way, lot.side);
  let i = line.indexOf(lot);
  let j = i;
  const usable = (q: Lot | undefined, beside: Lot): boolean =>
    !!q &&
    !q.claim &&
    q.use === 'house' &&
    q.depth >= depth &&
    (Math.abs(q.a1 - beside.a0) < 0.2 || Math.abs(q.a0 - beside.a1) < 0.2);
  while (line[j]!.a1 - line[i]!.a0 < front) {
    const l = usable(line[i - 1], line[i]!);
    const r = usable(line[j + 1], line[j]!);
    if (!l && !r) return null;
    const widthOf = (q: Lot): number => q.a1 - q.a0;
    if (r && (!l || widthOf(line[j + 1]!) <= widthOf(line[i - 1]!))) j++;
    else i--;
    if (j - i >= most) return null;
  }
  return line.slice(i, j + 1);
}

/** One lot in place of a run of them; null, and all as before, where a bend leaves it no ground. */
function joined(t: Town, run: readonly Lot[], depth: number): Lot | null {
  const [lot] = run;
  for (const q of run) q.gone = true;
  const out = newLot(
    t,
    t.net.ways[lot!.way]!,
    lot!.side,
    lot!.a0,
    run[run.length - 1]!.a1,
    depth,
    lot!.kind,
    Math.min(...run.map((q) => q.net)),
  );
  out.era = Math.min(...run.map((q) => q.era));
  out.year = Math.min(...run.map((q) => q.year));
  if (polyArea(out.polygon) > 0) return out;
  out.gone = true;
  for (const q of run) q.gone = false;
  return null;
}

/**
 * Joins a lot with those beside it until its front is `front` m wide, the back as deep as the
 * shallowest. Returns the new lot, or null if the row has no such run of `most` lots or fewer.
 */
export function mergeLots(t: Town, lot: Lot, front: number, depth: number, most = 4): Lot | null {
  if (lot.a1 - lot.a0 >= front && lot.depth >= depth) return lot;
  const run = runOf(t, lot, front, depth, most);
  if (!run) return null;
  return run.length === 1 ? lot : joined(t, run, Math.min(...run.map((q) => q.depth)));
}

/**
 * A lot `front` m wide and `depth` m deep where no row is as deep as that: it takes the ground
 * behind it from the lots of the next street, which grow shallower or, at most `cost` of them, are
 * given up. Null where a street, a claimed lot or open ground lies there, or where a bend pinches it.
 */
export function deepenLot(
  t: Town,
  lot: Lot,
  front: number,
  depth: number,
  cost: number,
): Lot | null {
  const run = runOf(t, lot, front, leastDepth(t, lot.kind), 6);
  if (!run) return null;
  const w = t.net.ways[lot.way]!;
  const way = w.sides[lot.side].way;
  const [a0, a1] = [run[0]!.a0, run[run.length - 1]!.a1];
  const [p, q] = [a0, a1].map((a) => beside(w, way, a, w.halfWidth + depth)) as [Pt, Pt];
  if (Math.sqrt(sq(p[0] - q[0]) + sq(p[1] - q[1])) < 0.95 * front) return null;
  const mine = new Set(run.map((l) => l.index));
  /** What is left of each lot behind (m). */
  const left = new Map<Lot, number>();
  const step = t.net.cell;
  for (let a = a0 + 0.3; a <= a1 - 0.3; a += step)
    for (let d = Math.min(...run.map((l) => l.depth)) - step; d < depth + 0.3; d += step) {
      const [x, y] = beside(w, way, a, w.halfWidth + d);
      const land = t.net.at(x, y);
      if (land === Land.Free) continue;
      const who = land === Land.Plot ? t.net.whoAt(x, y) : -1;
      if (mine.has(who)) continue;
      const l = t.lots[who];
      if (!l || l.claim || l.use !== 'house') return null;
      if (l.gone) continue;
      const [ax, ay, bx, by] = l.frontage;
      const long = Math.sqrt(sq(bx - ax) + sq(by - ay)) || 1;
      const off = Math.abs((x - ax) * (by - ay) - (y - ay) * (bx - ax)) / long;
      left.set(l, Math.min(left.get(l) ?? l.depth, off - step));
    }
  const least = (l: Lot) => Math.max(0.8 * l.depth, leastDepth(t, l.kind));
  if ([...left].filter(([l, d]) => d < least(l)).length > cost) return null;
  const out = joined(t, run, depth);
  if (!out) return null;
  for (const [l, d] of left) {
    l.gone = true;
    if (d < least(l)) continue;
    const cut = newLot(t, t.net.ways[l.way]!, l.side, l.a0, l.a1, d, l.kind, l.net);
    cut.era = l.era;
    cut.year = l.year;
    cut.scar = l.scar;
  }
  return out;
}

/** A place on the plan (m). */
type Pt = [number, number];
