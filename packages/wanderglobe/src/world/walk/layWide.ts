/**
 * The search for a trail where no corridor round a guide holds one (WP-2.124): A* over the whole
 * lattice, as steep as a walker climbs, straight toward the end by what the guide says is left. It
 * says whether there is a way, not a good one: `lay.ts` lays its pieces anew.
 *
 * A node is read when a move first asks for it, and a move only when its node is next: over ground
 * whose facets are all climbed there is nothing to read.
 */
import { MinHeap } from '../../core/heap';
import { planeDistance } from './layNear';
import { LAY, NODE, nodeAt, nodeI, nodeId, nodeJ, PASS, slotOf } from './layGround';
import type { BadPlace, LayGround } from './layGround';
import type { Guide } from './layGuide';
import { ToGo } from './layGuide';
import { COUNT, gradeCost, LAY_MOVES, LENGTH, SHARPEST, TURN } from './layPiece';

export const WIDE = {
  /** The steepest move between two nodes (rise over run): what a walker climbs. */
  scramble: 0.82,
  /** How much more the way ahead weighs than the way done: a way soon, not the best. */
  greedy: 3,
  /** The most nodes it goes on from. */
  most: 60_000,
  /** A place that so few nodes are reached from is shut in: before a search, and where it failed. */
  pocket: 2500,
  terrace: 60_000,
  /** The spacing of the places by which a way out of it is sought (m), and how many. */
  fine: 2,
  fines: 200_000,
  /** How far a way between two places may go round them (m). */
  around: 100,
  /**
   * A rough way may also take places a little over a walker's limits, which its line then lists;
   * each costs as much as this many meters.
   */
  rough: { stand: 1.3, climb: 1.1, wade: 1.6 },
  price: 400,
  /** The shoulders asked for round a top that no way leads to, and how far apart they are (m). */
  shoulders: 3,
  apart: 250,
  /** A trail ends at the place least under the top, this much of the way to it added (`endCost`). */
  aside: 0.3,
} as const;

/** How good a trail's end is, `under` m under the top and `off` m from it: the least is best. */
export const endCost = (under: number, off: number): number =>
  Math.max(0, under) +
  WIDE.aside * off -
  (under <= LAY.shoulder && off <= LAY.shoulderWithin ? 1e5 : 0);

export type PlanePlace = readonly [number, number];
/** A way out of a pocket, from the node it was asked for to the node `to` outside. */
export interface Escape {
  places: PlanePlace[];
  to: number;
}

/** A way over the lattice, and what stood in its way most often. */
interface Way {
  nodes: number[];
  found: boolean;
  reason: 'slope' | 'water';
  /** Whether it stopped at its count (`WIDE.most`): there may be a way that it did not come to. */
  spent: boolean;
}

const placeOf = (n: number): PlanePlace => [nodeI(n) * LAY.lattice, nodeJ(n) * LAY.lattice];

const SLOTS = 64 * 64;
/** What is known of the nodes of one of the ground's pages. */
interface Page {
  best: Float64Array;
  /** What is left from a node, NaN where it was not asked. */
  left: Float32Array;
  by: Int8Array;
  done: Uint8Array;
}

/** Per move, the lattice squares it passes, as what their first node's number adds. */
const SQUARES = LAY_MOVES.map(([dx, dy]) => {
  const out = new Set<number>();
  for (let q = 0; q < 60; q++) {
    const t = (q + 0.5) / 60;
    out.add(nodeId(Math.floor(dx * t), Math.floor(dy * t)) - nodeId(0, 0));
  }
  return [...out];
});
const STEP = LAY_MOVES.map(([dx, dy]) => nodeId(dx, dy) - nodeId(0, 0));

export class WideSearch {
  /** Whether the last search over finer places that found nothing stopped at its count. */
  private spent = false;

  constructor(
    private readonly ground: LayGround,
    private readonly guide: Guide,
  ) {}

  /** Whether the move `m` from node `n` passes; what it costs more of a rough way, Infinity for never. */
  private extra(n: number, m: number, rough: boolean): number {
    const { ground } = this;
    const s = LAY.lattice;
    const [x, y] = [nodeI(n) * s, nodeJ(n) * s];
    const [x1, y1] = [x + LAY_MOVES[m]![0] * s, y + LAY_MOVES[m]![1] * s];
    if (ground.shut.hits(x, y, x1, y1)) return Infinity;
    if (SQUARES[m]!.every((q) => ground.calm(n + q))) return 0;
    return this.price(x, y, x1, y1, rough);
  }

  private price(x: number, y: number, x1: number, y1: number, rough: boolean): number {
    const { ground } = this;
    if (ground.passes(x, y, x1, y1, PASS)) return 0;
    if (!rough || !ground.passes(x, y, x1, y1, WIDE.rough)) return Infinity;
    const bad: BadPlace[] = [];
    ground.passes(x, y, x1, y1, PASS, bad);
    return WIDE.price * bad.length;
  }

  private inside(n: number): boolean {
    return this.guide.holds(nodeI(n) * LAY.lattice, nodeJ(n) * LAY.lattice);
  }

  /**
   * The nodes that `a` is shut in with, each with the one it was come to from (−1 for `a`); null
   * where `a` is not shut in.
   */
  pocket(a: number, most: number): Map<number, number> | null {
    const { ground } = this;
    const seen = new Map<number, number>([[a, -1]]);
    // A map is walked in the order it is filled, what is added on the way with it.
    for (const n of seen.keys()) {
      const z = ground.nodeHeight(n);
      for (let m = 0; m < COUNT; m++) {
        const t = n + STEP[m]!;
        if (seen.has(t) || !this.inside(t) || !ground.open(t)) continue;
        if (Math.abs(ground.nodeHeight(t) - z) > WIDE.scramble * LENGTH[m]!) continue;
        if (this.extra(n, m, false) > 0) continue;
        seen.set(t, n);
        if (seen.size >= most) return null;
      }
    }
    return seen;
  }

  /**
   * The way out of a pocket by moves of 2 to 7 m, where the lattice has none, to a node outside it
   * from which `most` nodes are reached; `none` where there is none, `spent` where its count ended
   * the search.
   */
  escape(pocket: ReadonlyMap<number, number>, most: number): Escape | 'none' | 'spent' {
    const { ground } = this;
    const shut = new Set(pocket.keys());
    // Only the pocket's rim is left by a short move.
    const inner = (n: number) =>
      LAY_MOVES.every(
        ([dx, dy], m) => Math.abs(dx) > 1 || Math.abs(dy) > 1 || pocket.has(n + STEP[m]!),
      );
    const rim = [...pocket.keys()].filter((n) => !inner(n));
    let to = -1;
    const places = this.fine(rim.map(placeOf), {
      ends: (x, y) => {
        const node = nodeAt(x, y);
        const [nx, ny] = placeOf(node);
        if (nx !== x || ny !== y || shut.has(node)) return false;
        const stands = ground.open(node) && this.guide.holds(x, y);
        const more = stands ? this.pocket(node, most) : null;
        if (stands && !more) to = node;
        else for (const n of [node, ...(more?.keys() ?? [])]) shut.add(n);
        return to >= 0;
      },
      within: (x, y) => {
        const near = nodeAt(x, y);
        return this.guide.holds(x, y) && (!pocket.has(near) || !inner(near));
      },
    });
    if (!places) return this.spent ? 'spent' : 'none';
    const inside: PlanePlace[] = [];
    for (let n = pocket.get(nodeAt(...places[0]!))!; n >= 0; n = pocket.get(n)!)
      inside.push(placeOf(n));
    return { places: [...inside.reverse(), ...places], to };
  }

  /** What closes a pocket: steep ground, or water more often. */
  closing(pocket: ReadonlyMap<number, number>): 'slope' | 'water' {
    const { ground } = this;
    let [steeps, waters] = [0, 0];
    for (const n of pocket.keys())
      for (const step of STEP) {
        const t = n + step;
        if (pocket.has(t) || !this.inside(t)) continue;
        if (ground.open(t) || ground.nodeSlope(t) > PASS.stand) steeps++;
        else waters++;
      }
    return waters > steeps ? 'water' : 'slope';
  }

  /** The way between two of the lattice's places by such moves, rough where it must be. */
  beside(a: PlanePlace, b: PlanePlace): PlanePlace[] | null {
    const [bx, by] = b;
    const off = (x: number, y: number) => planeDistance(x, y, bx, by);
    const most = planeDistance(...a, ...b) + 2 * WIDE.around;
    return this.fine([a], {
      ends: (x, y) => x === bx && y === by,
      within: (x, y) => planeDistance(...a, x, y) + off(x, y) <= most,
      left: off,
      rough: true,
    });
  }

  /** The way by such moves from `a` up to a place at `least` or higher, off `a` at most `reach` m. */
  up(a: PlanePlace, least: number, reach: number): PlanePlace[] | null {
    return this.fine([a], {
      ends: (x, y) => this.ground.height(x, y) >= least,
      within: (x, y) => planeDistance(...a, x, y) <= reach,
    });
  }

  /**
   * The way from one of some places to one that `ends` it, over places `WIDE.fine` m apart, counted
   * from the first; null where there is none.
   */
  private fine(
    starts: readonly PlanePlace[],
    o: {
      ends: (x: number, y: number) => boolean;
      within: (x: number, y: number) => boolean;
      left?: (x: number, y: number) => number;
      rough?: boolean;
    },
  ): PlanePlace[] | null {
    const s = WIDE.fine;
    const [ox, oy] = starts[0]!;
    const place = (q: number): PlanePlace => [ox + nodeI(q) * s, oy + nodeJ(q) * s];
    const left = o.left ?? (() => 0);
    const from = new Map<number, number>();
    const best = new Map<number, number>();
    const done = new Set<number>();
    const heap = new MinHeap(1 << 12);
    for (const [x, y] of starts) {
      const q = nodeId(Math.round((x - ox) / s), Math.round((y - oy) / s));
      best.set(q, 0);
      from.set(q, -1);
      heap.push(left(x, y), q);
    }
    while (heap.size > 0 && done.size < WIDE.fines) {
      const q = heap.pop();
      if (done.has(q)) continue;
      done.add(q);
      const [x, y] = place(q);
      if (o.ends(x, y)) {
        const out: PlanePlace[] = [];
        for (let p = q; p >= 0; p = from.get(p)!) out.push(place(p));
        return out.reverse();
      }
      for (let m = 0; m < COUNT; m++) {
        const t = q + STEP[m]!;
        let g = best.get(q)! + LENGTH[m]! / (LAY.lattice / s);
        if (done.has(t) || g >= (best.get(t) ?? Infinity)) continue;
        const [x1, y1] = place(t);
        if (!o.within(x1, y1)) continue;
        g += this.price(x, y, x1, y1, o.rough ?? false);
        if (g >= (best.get(t) ?? Infinity)) continue;
        best.set(t, g);
        from.set(t, q);
        heap.push(g + left(x1, y1), t);
      }
    }
    this.spent = heap.size > 0;
    return null;
  }

  /**
   * The nodes from `a` to `b`, or where it does not get there, to the best end it reached
   * (`endCost`).
   */
  find(a: number, b: number, rough = false): Way {
    const { ground, guide } = this;
    /** What moves cost more that were read and do not just pass, by node come to × `COUNT` + move. */
    const extra = new Map<number, number>();
    const s = LAY.lattice;
    const cellOf = (n: number) => guide.cellAt(nodeI(n) * s, nodeJ(n) * s);
    const toGo = new ToGo(guide, cellOf(b), cellOf(a));
    const pages = new Map<number, Page>();
    let lastKey = NaN;
    let last: Page | null = null;
    const pageOf = (n: number): Page => {
      const key = Math.floor(nodeJ(n) / 64) * 1024 + Math.floor(nodeI(n) / 64);
      if (key === lastKey) return last!;
      let p = pages.get(key);
      if (!p) {
        p = {
          best: new Float64Array(SLOTS).fill(Infinity),
          left: new Float32Array(SLOTS).fill(NaN),
          by: new Int8Array(SLOTS).fill(-1),
          done: new Uint8Array(SLOTS),
        };
        pages.set(key, p);
      }
      lastKey = key;
      return (last = p);
    };
    const zb = ground.nodeHeight(b);
    const off = (n: number) => {
      const di = nodeI(n) - nodeI(b);
      const dj = nodeJ(n) - nodeJ(b);
      return Math.sqrt(di * di + dj * dj) * s;
    };
    const heap = new MinHeap(1 << 14);
    const push = (p: Page, k: number, n: number, z: number) => {
      if (Number.isNaN(p.left[k]!)) {
        const least = Math.max(off(n), Math.abs(z - zb) / LAY.grade);
        p.left[k] = WIDE.greedy * Math.max(least, toGo.from(nodeI(n) * s, nodeJ(n) * s));
      }
      heap.push(p.best[k]! + p.left[k]!, n);
    };
    /** What the way to a node costs by move `m` from `n`; Infinity where it does not go. */
    const costBy = (n: number, m: number, z1: number, cost1: number): number => {
      const p = pageOf(n);
      const k = slotOf(n);
      const came = p.by[k]!;
      const turn = came >= 0 ? TURN[came * COUNT + m]! : 0;
      if (turn > SHARPEST) return Infinity;
      const g = p.best[k]!;
      const at = ground.page(n);
      const length = LENGTH[m]!;
      const grade = Math.abs(at.height[k]! - z1) / length;
      if (!(grade <= WIDE.scramble)) return Infinity;
      return g + length * (0.5 * (at.cost[k]! + cost1) + gradeCost(grade)) + 5 * turn * turn;
    };
    const first = pageOf(a);
    first.best[slotOf(a)] = 0;
    push(first, slotOf(a), a, ground.nodeHeight(a));
    let end = a;
    let least = Infinity;
    let closed = 0;
    /** Nodes come to that cannot be stood on, steep ones and others. */
    let [steeps, waters] = [0, 0];
    while (heap.size > 0 && closed < WIDE.most) {
      const n = heap.pop();
      const k = slotOf(n);
      let p = pageOf(n);
      if (p.done[k] || p.best[k] === Infinity) continue;
      const by = p.by[k]!;
      const at = ground.page(n);
      const z = at.height[k]!;
      const cost = at.cost[k]!;
      const move = n * COUNT + by;
      const more = by < 0 || extra.has(move) ? 0 : this.extra(n - STEP[by]!, by, rough);
      if (more > 0) {
        // The next best way to it, by the nodes it was not asked for before.
        extra.set(move, more);
        let g = Infinity;
        let m1 = -1;
        for (let m = 0; m < COUNT; m++) {
          const f = n - STEP[m]!;
          if (!pageOf(f).done[slotOf(f)]) continue;
          const g1 = costBy(f, m, z, cost) + (extra.get(n * COUNT + m) ?? 0);
          if (g1 < g) [g, m1] = [g1, m];
        }
        p = pageOf(n);
        p.best[k] = g;
        p.by[k] = m1;
        if (m1 >= 0) push(p, k, n, z);
        continue;
      }
      p.done[k] = 1;
      closed++;
      const short = endCost(zb - z, off(n));
      if (short < least) [least, end] = [short, n];
      if (n === b) break;
      for (let m = 0; m < COUNT; m++) {
        const t = n + STEP[m]!;
        if (!this.inside(t)) continue;
        const kt = slotOf(t);
        if (pageOf(t).done[kt]) continue;
        const there = ground.page(t);
        if (there.state[kt] !== NODE.open && t !== b) {
          const slope = there.slope[kt]!;
          if (slope > PASS.stand) steeps++;
          else waters++;
          if (!rough || slope > WIDE.rough.stand) continue;
        }
        const zt = there.height[kt]!;
        const g = costBy(n, m, zt, there.cost[kt]!) + (extra.get(t * COUNT + m) ?? 0);
        const q = pageOf(t);
        if (g >= q.best[kt]!) continue;
        q.best[kt] = g;
        q.by[kt] = m;
        push(q, kt, t, zt);
      }
    }
    const nodes: number[] = [];
    for (let n = end, m = 0; m >= 0; n -= STEP[m] ?? 0) {
      nodes.push(n);
      m = pageOf(n).by[slotOf(n)]!;
    }
    const reason = waters > steeps ? 'water' : 'slope';
    const found = end === b;
    return { nodes: nodes.reverse(), found, reason, spent: !found && heap.size > 0 };
  }
}
