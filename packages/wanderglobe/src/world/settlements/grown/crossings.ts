/**
 * Where a settlement's own streets cross water, and which of those crossings carry a bridge
 * (WP-2.234): a street between houses on both banks does, a street that only leads out over a
 * river stays a ford. A road of the land that crosses a river has the engine's bridge, and counts
 * as one here. The street runs straight over its bridge.
 */
import * as exact from '../../../core/exact';
import { LineSet, segDist } from '../geom';
import { BRIDGE, clearance, deckProfile } from './bridges';
import { arcs, onLine } from './lines';
import { boxOf } from './net';
import type { Way } from './net';
import type { Town } from './town';
import type { StreetRole } from './types';

export const CROSSING = {
  /** Water is looked for along a street in steps of this (m). */
  step: 0.5,
  /** Dry ground shorter than this between two waters is an islet: one bridge goes over both (m). */
  islet: 6,
  /** How far from the water a bridge comes to the ground (m): at least, and at most. */
  land: 1.6,
  reach: 14,
  /** Two bridges of one settlement stand this far apart, unless each leads to houses of its own (m). */
  apart: 130,
  /** A crossing this near to a laid road's bridge needs none of its own (m). */
  road: 45,
  /**
   * The longest water a settlement bridges (m): a river's, and a brook's, where more is a street
   * along its bed.
   */
  most: 260,
  brook: 60,
  /** How far over its lower bank, as a brook's level is taken, a river may stand (m). */
  brim: 0.75,
  /** The least dry ground (m) of a street before the water. */
  least: 0.6,
} as const;

/** A bridge's place on a street: arc lengths on its way, before and after the water. */
export interface Crossing {
  way: number;
  /** Whether it is open water, not only a brook's narrow bed. */
  river: boolean;
  /** Where it leaves the ground on either side. */
  a0: number;
  a1: number;
  /** Where the water begins and ends. */
  w0: number;
  w1: number;
  /** The highest water under it (m over the mean sea). */
  level: number;
  /** The deck's heights at even steps between its ends. */
  z: number[];
}

/** A street's stretch over water, and whether a laid road's own bridge stands beside it. */
interface Run extends Omit<Crossing, 'a0' | 'a1' | 'z'> {
  laid: boolean;
  /** Whether people live on both sides of it. */
  two: boolean;
  x: number;
  y: number;
}

const RANK: Record<StreetRole, number> = {
  main: 0,
  street: 1,
  lane: 2,
  alley: 3,
  path: 4,
  steps: 5,
};

/** The water about a town as its streets meet it: the patch's, its rivers' and its brooks'. */
export class Waters {
  private readonly rivers: LineSet;
  private readonly brooks: LineSet;
  private readonly wide: number;
  private readonly paved: { line: LineSet; half: number }[];

  constructor(private readonly t: Town) {
    const { rivers, brooks = [] } = t.input;
    this.wide = Math.max(0, ...rivers.map((r) => r.halfWidth), ...brooks.map((b) => b.halfWidth));
    // The input gives a river's whole width as its half (`fromGraph.ts`).
    const set = (list: { points: number[]; halfWidth: number }[], share: number): LineSet =>
      new LineSet(
        list.map((r) => ({ points: r.points, weight: share * r.halfWidth })),
        40,
      );
    this.rivers = set(rivers, 0.5);
    this.brooks = set(brooks, 1);
    this.paved = (t.input.laid ?? []).map((r) => ({ line: new LineSet([r], 40), half: r.half }));
  }

  private over(s: LineSet, x: number, y: number): boolean {
    if (s.empty) return false;
    const n = s.nearest(x, y, this.wide + 1);
    return n.d <= n.weight;
  }

  river(x: number, y: number): boolean {
    return this.over(this.rivers, x, y);
  }

  /** A laid road goes over a brook on its own bank, dry: no bridge stands on its paving. */
  private bank(x: number, y: number): boolean {
    return this.paved.some((r) => r.line.nearest(x, y, r.half).d <= r.half);
  }

  at(x: number, y: number): boolean {
    if (this.t.ground.water(x, y) || this.river(x, y)) return true;
    return this.over(this.brooks, x, y) && !this.bank(x, y);
  }

  /** The level of the river at a point, by its nearest reach, or of a lake there; null where unknown. */
  level(x: number, y: number): number | null {
    let level: number | null = null;
    let least = Infinity;
    for (const r of this.t.input.rivers) {
      if (r.level === undefined) continue;
      const [ax, ay, bx, by] = r.points as [number, number, number, number];
      const { d } = segDist(x, y, ax, ay, bx, by);
      if (d >= least || d > 0.5 * r.halfWidth + 2) continue;
      least = d;
      level = r.level;
    }
    const { lakeLevel } = this.t.ground.patch;
    return level ?? (lakeLevel !== undefined && this.t.ground.water(x, y) ? lakeLevel : null);
  }
}

/** The stretches of a way over water with dry ground at both ends. */
function runsOf(t: Town, w: Way, waters: Waters, roads: readonly [number, number][]): Run[] {
  if (w.kind === 'ring' || w.level !== undefined) return [];
  const out: Run[] = [];
  const wet = (a: number): boolean => {
    const o = onLine(w.points, w.arc, a);
    return waters.at(o.x, o.y);
  };
  let from = -1;
  let last = -1;
  const close = (): void => {
    const [w0, w1] = [from, last];
    from = last = -1;
    if (w0 < CROSSING.least || w1 > w.length - CROSSING.least) return;
    const o = onLine(w.points, w.arc, 0.5 * (w0 + w1));
    // A brook stands a little under the lower of its banks.
    const [p, q] = [onLine(w.points, w.arc, w0 - 0.6), onLine(w.points, w.arc, w1 + 0.6)];
    const banks = Math.min(t.ground.height(p.x, p.y), t.ground.height(q.x, q.y)) - 0.15;
    let level = -Infinity;
    let river = false;
    for (let a = w0; a <= w1; a += 1) {
      const q = onLine(w.points, w.arc, a);
      level = Math.max(level, waters.level(q.x, q.y) ?? -Infinity);
      // A broad stream has open water as a river has.
      river ||= t.ground.water(q.x, q.y);
      river ||= waters.river(q.x, q.y);
    }
    const laid = river && roads.some((q) => exact.hypot(q[0] - o.x, q[1] - o.y) < CROSSING.road);
    out.push({
      way: w.index,
      w0,
      w1,
      // A steep river's level is its upper end's: here it stands no higher than its lower bank.
      level: Number.isFinite(level) ? Math.min(level, banks + CROSSING.brim) : banks,
      laid,
      river,
      two: false,
      x: o.x,
      y: o.y,
    });
  };
  for (let a = 0; a <= w.length; a += CROSSING.step) {
    if (wet(a)) {
      if (from < 0) from = a;
      last = a;
    } else if (from >= 0 && a - last > CROSSING.islet) close();
  }
  if (from >= 0) close();
  return out;
}

/** Where the land's own roads cross its rivers, each on a bridge of the engine's: the middles. */
function roadBridges(t: Town, waters: Waters): [number, number][] {
  const out: [number, number][] = [];
  for (const { points: p } of t.input.laid ?? []) {
    const s = arcs(p);
    const length = s[s.length - 1]!;
    let from = -1;
    for (let a = 0; a <= length + 2; a += 2) {
      const o = onLine(p, s, a);
      const wet = a <= length && waters.river(o.x, o.y);
      if (wet && from < 0) from = a;
      if (wet || from < 0) continue;
      const m = onLine(p, s, 0.5 * (from + a - 2));
      out.push([m.x, m.y]);
      from = -1;
    }
  }
  return out;
}

class Joined {
  private readonly up: number[];
  constructor(n: number) {
    this.up = Array.from({ length: n }, (_, i) => i);
  }
  of(i: number): number {
    while (this.up[i] !== i) i = this.up[i] = this.up[this.up[i]!]!;
    return i;
  }
  join(a: number, b: number): void {
    this.up[this.of(a)] = this.of(b);
  }
}

/** Every crossing of a town's streets, with the banks' houses, for the choice and for the tools. */
export function allCrossings(t: Town): { runs: Run[]; needed: Set<number> } {
  const waters = new Waters(t);
  const roads = roadBridges(t, waters);
  const runs = t.net.ways.flatMap((w) => runsOf(t, w, waters, roads));
  const needed = new Set<number>();
  if (!runs.length) return { runs, needed };
  // The streets' dry pieces, and what joins them.
  const cuts = t.net.ways.map((): number[] => []);
  for (const r of runs) cuts[r.way]!.push(0.5 * (r.w0 + r.w1));
  const first: number[] = [];
  let n = 0;
  for (const c of cuts) {
    first.push(n);
    n += c.length + 1;
  }
  const piece = (way: number, a: number): number =>
    first[way]! + cuts[way]!.filter((c) => c < a).length;
  const dry = new Joined(n);
  for (const j of t.net.joints) dry.join(piece(j.i, j.a), piece(j.j, j.b));
  const homes = new Map<number, number>();
  for (const l of t.lots) {
    if (l.gone || l.use !== 'house') continue;
    const k = dry.of(piece(l.way, 0.5 * (l.a0 + l.a1)));
    homes.set(k, (homes.get(k) ?? 0) + 1);
  }
  const sides = runs.map((r) => {
    const at = 0.5 * (r.w0 + r.w1);
    return [piece(r.way, at - 0.01), piece(r.way, at + 0.01)] as const;
  });
  const lived = (k: number): boolean => (homes.get(dry.of(k)) ?? 0) > 0;
  runs.forEach((r, i) => (r.two = lived(sides[i]![0]) && lived(sides[i]![1])));
  const reached = new Joined(n);
  for (let k = 0; k < n; k++) reached.join(k, dry.of(k));
  const stand: Run[] = [];
  runs.forEach((r, i) => {
    if (!r.laid) return;
    reached.join(...sides[i]!);
    stand.push(r);
  });
  // The broadest street first, then the shortest water.
  const order = runs.map((_, i) => i).filter((i) => runs[i]!.two && !runs[i]!.laid);
  const role = (i: number): number => RANK[t.net.ways[runs[i]!.way]!.role];
  const wide = (i: number): number => runs[i]!.w1 - runs[i]!.w0;
  order.sort((a, b) => role(a) - role(b) || wide(a) - wide(b) || a - b);
  const far = (i: number, q: Run): number => exact.hypot(q.x - runs[i]!.x, q.y - runs[i]!.y);
  for (const i of order) {
    if (wide(i) > (runs[i]!.river ? CROSSING.most : CROSSING.brook)) continue;
    const [a, b] = sides[i]!;
    const away = reached.of(a) !== reached.of(b);
    // One already dry-shod on both sides gets another only a good way off.
    if (!away && stand.some((q) => far(i, q) < (q.laid ? CROSSING.road : CROSSING.apart))) continue;
    needed.add(i);
    reached.join(a, b);
    stand.push(runs[i]!);
  }
  return { runs, needed };
}

/**
 * The crossings that carry a bridge, in the streets' order. Each street is laid straight over its
 * own, with a point at every step of the deck, and streets that met it there meet it beside the
 * bridge. None in a settlement on one bank.
 */
export function layCrossings(t: Town): Crossing[] {
  const { runs, needed } = allCrossings(t);
  const chosen = runs.filter((_, i) => needed.has(i));
  // What a bridge's ends keep off: the next water on the same street.
  return chosen.map((r) => {
    const w = t.net.ways[r.way]!;
    const mine = runs.filter((q) => q.way === r.way && q !== r);
    const before = Math.max(0, ...mine.filter((q) => q.w1 < r.w0).map((q) => q.w1 + 0.6));
    const after = Math.min(w.length, ...mine.filter((q) => q.w0 > r.w1).map((q) => q.w0 - 0.6));
    const c = landed(t, w, r, before, after);
    makeWay(t, w, c);
    straighten(w, c);
    return c;
  });
}

/** Finds a bridge's ends: as near the water as its ramps allow, within what the street has. */
function landed(t: Town, w: Way, r: Run, before: number, after: number): Crossing {
  const top = r.level + clearance(r.river);
  const height = (a: number): number => {
    const o = onLine(w.points, w.arc, a);
    return t.ground.height(o.x, o.y);
  };
  const end = (from: number, way: 1 | -1, last: number): number => {
    const room = Math.abs(last - from);
    for (let d: number = CROSSING.land; d < Math.min(room, CROSSING.reach); d += 0.5)
      if (height(from + way * d) >= top - BRIDGE.grade * d) return from + way * d;
    return from + way * Math.min(room, CROSSING.reach);
  };
  let a0 = end(r.w0, -1, before);
  let a1 = end(r.w1, 1, after);
  // No stub of a street is left between a bridge and the street's end.
  if (a0 < 1) a0 = 0;
  if (w.length - a1 < 1) a1 = w.length;
  const [p0, p1] = [onLine(w.points, w.arc, a0), onLine(w.points, w.arc, a1)];
  const length = exact.hypot(p1.x - p0.x, p1.y - p0.y);
  const share = length / (a1 - a0);
  const z = deckProfile({
    length,
    wet: [(r.w0 - a0) * share, length - (a1 - r.w1) * share],
    water: r.level,
    river: r.river,
    ground: (s) =>
      t.ground.height(p0.x + ((p1.x - p0.x) * s) / length, p0.y + ((p1.y - p0.y) * s) / length),
  });
  const { way, w0, w1, level, river } = r;
  return { way, a0, a1, w0, w1, level, river, z };
}

/** Moves the ends of other streets off a bridge, along the street to the nearer bank. */
function makeWay(t: Town, w: Way, c: Crossing): void {
  for (const j of t.net.joints) {
    for (const [me, at, it] of [
      ['i', 'a', 'j'],
      ['j', 'b', 'i'],
    ] as const) {
      if (j[me] !== w.index || j[at] <= c.a0 || j[at] >= c.a1) continue;
      const half = t.net.ways[j[it]]!.halfWidth;
      const first = j[at] < 0.5 * (c.a0 + c.a1);
      j[at] = first ? Math.max(0, c.a0 - half) : Math.min(w.length, c.a1 + half);
    }
  }
}

/** Lays a way straight between a crossing's ends; its arc lengths keep their measure. */
function straighten(w: Way, c: Crossing): void {
  const p0 = onLine(w.points, w.arc, c.a0);
  const p1 = onLine(w.points, w.arc, c.a1);
  const points: number[] = [];
  const arc: number[] = [];
  const put = (x: number, y: number, a: number): void => {
    points.push(x, y);
    arc.push(a);
  };
  const n = c.z.length - 1;
  let done = false;
  const span = (): void => {
    done = true;
    for (let k = 0; k <= n; k++) {
      const f = k / n;
      put(p0.x + (p1.x - p0.x) * f, p0.y + (p1.y - p0.y) * f, c.a0 + (c.a1 - c.a0) * f);
    }
  };
  w.arc.forEach((a, k) => {
    if (a > c.a0 - 0.8 && a < c.a1 + 0.8) {
      if (a > c.a0 - 0.05 || (a > 0 && a < w.length)) return;
    }
    if (!done && a >= c.a1) span();
    put(w.points[2 * k]!, w.points[2 * k + 1]!, a);
  });
  if (!done) span();
  w.points = points;
  w.arc = arc;
  w.box = boxOf(points);
}
