/**
 * Style regions (WP-2.211, D-1265): the world's settlements in 8 to 14 regions of neighbors, each
 * with the kit that suits the climate most of its people live in. No settlement leaves its
 * region's kit for its own climate's sake.
 *
 * Villages and larger places are the units; a hamlet goes with the village nearest to it. Units
 * that neighbor each other join, the cheapest pair first, until as many regions are left as the
 * world is to have. What a join costs grows with the distance between the two, with how unlike
 * their climates are, and with how many live in the smaller: so regions are compact, their borders
 * fall where the climate changes when it changes near them, and a pocket of another climate goes
 * with those round it. Only sums, products and square roots: the same in every engine.
 *
 * In a world its history settled (`SettlementList.culture`) a culture is a region. It is split only
 * where its people live far apart, and a people of few joins its neighbor.
 */
import { hamletStart } from '../graph/graph';
import type { WorldGraph } from '../graph/graph';
import { kitForClimate, REGION_KITS } from './regionKits';

export const REGIONS = {
  /** Settlements to a region, and the least and the most regions of a world. */
  settlements: 1200,
  least: 8,
  most: 14,
  /** Neighbors a unit may join. */
  neighbors: 8,
  /** The distance (m) that weighs as much as living in another kit's climate. */
  climate: 500_000,
  /** How much farther another landmass is than it lies. */
  sea: 2,
  /** Under this share of the world's people a region is of few. */
  few: 0.015,
  /** The two halves of a people live far apart when their middles do (m). */
  apart: 330_000,
} as const;

export interface StyleRegions {
  /** Region per settlement. */
  of: Uint8Array;
  /** Kit per region (`REGION_KITS`). */
  kit: Uint8Array;
  /** People per region, and of them those whose own climate asks for each kit (row per region). */
  people: Float64Array;
  byKit: Float64Array;
}

const KITS = REGION_KITS.length;

/** Finds the `k` points nearest to a direction among some, by a sweep outward from its z. */
class Nearest {
  private readonly order: number[];
  constructor(
    private readonly p: Float64Array,
    count: number,
  ) {
    this.order = Array.from({ length: count }, (_, i) => i).sort(
      (a, b) => p[a * 3 + 2]! - p[b * 3 + 2]! || a - b,
    );
  }
  find(x: number, y: number, z: number, k: number, not = -1): number[] {
    const { p, order } = this;
    let lo = 0;
    let hi = order.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (p[order[mid]! * 3 + 2]! < z) lo = mid + 1;
      else hi = mid;
    }
    const best: number[] = [];
    const far: number[] = [];
    const look = (i: number) => {
      if (i === not) return;
      const [dx, dy, dz] = [p[i * 3]! - x, p[i * 3 + 1]! - y, p[i * 3 + 2]! - z];
      const d = dx * dx + dy * dy + dz * dz;
      let at = best.length;
      while (at > 0 && (d < far[at - 1]! || (d === far[at - 1]! && i < best[at - 1]!))) at--;
      if (at >= k) return;
      best.splice(at, 0, i);
      far.splice(at, 0, d);
      if (best.length > k) {
        best.pop();
        far.pop();
      }
    };
    let [a, b] = [lo - 1, lo];
    const { length } = order;
    while (a >= 0 || b < length) {
      const da = a >= 0 ? z - p[order[a]! * 3 + 2]! : Infinity;
      const db = b < length ? p[order[b]! * 3 + 2]! - z : Infinity;
      const d = Math.min(da, db);
      if (best.length === k && d * d > far[k - 1]!) break;
      if (da <= db) look(order[a--]!);
      else look(order[b++]!);
    }
    return best;
  }
}

/** Clusters that join, cheapest neighbors first. */
class Joining {
  readonly parent: Int32Array;
  readonly mass: Float64Array;
  /** Sums of position (m) by people, and people by kit. */
  private readonly at: Float64Array;
  readonly kits: Float64Array;
  private readonly links: Map<number, number>[];
  private readonly age: Int32Array;
  private heap: [cost: number, a: number, b: number, ageA: number, ageB: number][] = [];
  count: number;

  constructor(points: Float64Array, people: Float64Array, kits: Float64Array, radius: number) {
    const n = people.length;
    this.count = n;
    this.parent = Int32Array.from({ length: n }, (_, i) => i);
    this.mass = Float64Array.from(people);
    this.kits = Float64Array.from(kits);
    this.at = Float64Array.from(points, (v, i) => v * radius * people[Math.floor(i / 3)]!);
    this.links = Array.from({ length: n }, () => new Map<number, number>());
    this.age = new Int32Array(n);
  }

  /** Two units are neighbors; `stretch` lengthens the way between them. */
  link(a: number, b: number, stretch: number): void {
    this.links[a]!.set(b, stretch);
    this.links[b]!.set(a, stretch);
  }

  distance2(a: number, b: number): number {
    let d2 = 0;
    for (let c = 0; c < 3; c++) {
      const d = this.at[a * 3 + c]! / this.mass[a]! - this.at[b * 3 + c]! / this.mass[b]!;
      d2 += d * d;
    }
    return d2;
  }

  private cost(a: number, b: number, stretch: number): number {
    const [ma, mb] = [this.mass[a]!, this.mass[b]!];
    let k2 = 0;
    for (let k = 0; k < KITS; k++) {
      const d = this.kits[a * KITS + k]! / ma - this.kits[b * KITS + k]! / mb;
      k2 += 0.5 * d * d;
    }
    return (
      ((ma * mb) / (ma + mb)) *
      (this.distance2(a, b) * stretch * stretch + REGIONS.climate * REGIONS.climate * k2)
    );
  }

  private static before(p: readonly number[], q: readonly number[]): boolean {
    return p[0]! !== q[0]! ? p[0]! < q[0]! : p[1]! !== q[1]! ? p[1]! < q[1]! : p[2]! < q[2]!;
  }

  private push(a: number, b: number): void {
    const [i, j] = a < b ? [a, b] : [b, a];
    const { heap } = this;
    const item = [
      this.cost(i, j, this.links[i]!.get(j)!),
      i,
      j,
      this.age[i]!,
      this.age[j]!,
    ] as (typeof heap)[number];
    let k = heap.length;
    heap.push(item);
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (!Joining.before(item, heap[up]!)) break;
      heap[k] = heap[up]!;
      k = up;
    }
    heap[k] = item;
  }

  private pop(): (typeof this.heap)[number] {
    const { heap } = this;
    const top = heap[0]!;
    const item = heap.pop()!;
    const n = heap.length;
    if (n === 0) return top;
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= n) break;
      if (c + 1 < n && Joining.before(heap[c + 1]!, heap[c]!)) c++;
      if (!Joining.before(heap[c]!, item)) break;
      heap[k] = heap[c]!;
      k = c;
    }
    heap[k] = item;
    return top;
  }

  /** Joins the cheapest neighbors that `may` join while more than `least` clusters are left. */
  run(least: number, may: (a: number, b: number) => boolean): void {
    this.heap = [];
    this.links.forEach((l, a) => {
      for (const b of l.keys()) if (a < b) this.push(a, b);
    });
    while (this.count > least && this.heap.length > 0) {
      const [, a, b, ageA, ageB] = this.pop();
      if (this.age[a] !== ageA || this.age[b] !== ageB || !may(a, b)) continue;
      // `b` goes into `a`.
      this.parent[b] = a;
      this.count--;
      this.age[a]!++;
      this.age[b] = -1;
      this.mass[a]! += this.mass[b]!;
      for (let c = 0; c < 3; c++) this.at[a * 3 + c]! += this.at[b * 3 + c]!;
      for (let k = 0; k < KITS; k++) this.kits[a * KITS + k]! += this.kits[b * KITS + k]!;
      const [la, lb] = [this.links[a]!, this.links[b]!];
      la.delete(b);
      for (const [c, stretch] of lb) {
        this.links[c]!.delete(b);
        if (c === a) continue;
        const s = Math.min(stretch, la.get(c) ?? Infinity);
        la.set(c, s);
        this.links[c]!.set(a, s);
      }
      lb.clear();
      for (const c of la.keys()) this.push(a, c);
    }
  }

  root(i: number): number {
    let r = i;
    while (this.parent[r] !== r) r = this.parent[r]!;
    while (this.parent[i] !== r) {
      const up = this.parent[i]!;
      this.parent[i] = r;
      i = up;
    }
    return r;
  }
}

const made = new WeakMap<object, { at: number; regions: StyleRegions }>();

/**
 * A world's style regions, found once for its settlements where they stand: the towns and the
 * fields ask. `biomeOf` and `moistureOf` give a settlement's climate; one world has one of each.
 */
export function regionsOf(
  graph: Pick<WorldGraph, 'settlements' | 'radius'>,
  biomeOf: (i: number) => number,
  moistureOf: (i: number) => number,
): StyleRegions {
  const { settlements } = graph;
  // Loading a world moves some of them ashore.
  const at = settlements.points.reduce((sum, v, k) => sum + v * ((k % 97) + 1), 0);
  const known = made.get(settlements);
  if (known?.at === at) return known.regions;
  const regions = findRegions(graph, biomeOf, moistureOf);
  made.set(settlements, { at, regions });
  return regions;
}

/** Region 0 has the most people. */
function findRegions(
  graph: Pick<WorldGraph, 'settlements' | 'radius'>,
  biomeOf: (i: number) => number,
  moistureOf: (i: number) => number,
): StyleRegions {
  const s = graph.settlements;
  const n = s.cells.length;
  // The units: villages and up, or all there is where there are none.
  const units = hamletStart(s) || n;
  const points = s.points.slice(0, units * 3);
  const near = new Nearest(points, units);
  const { culture } = s;
  // A hamlet goes with the nearest village, of its own people if one of the nearest few is.
  const unitOf = Int32Array.from({ length: n }, (_, i) => {
    if (i < units) return i;
    const [x, y, z] = [s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!];
    const round = near.find(x, y, z, culture ? 4 : 1);
    return round.find((u) => culture?.[u] === culture?.[i]) ?? round[0]!;
  });
  const people = new Float64Array(units);
  const kits = new Float64Array(units * KITS);
  const kitOf = Uint8Array.from({ length: n }, (_, i) => kitForClimate(biomeOf(i), moistureOf(i)));
  let all = 0;
  for (let i = 0; i < n; i++) {
    const p = s.population[i]!;
    all += p;
    people[unitOf[i]!]! += p;
    kits[unitOf[i]! * KITS + kitOf[i]!]! += p;
  }
  const j = new Joining(points, people, kits, graph.radius);
  linkUnits(j, s, near, units);

  const { least, most, settlements, few } = REGIONS;
  const wanted = Math.max(least, Math.min(most, Math.round(n / settlements)));
  const isFew = (a: number) => j.mass[a]! < few * all;
  if (culture) {
    const same = (a: number, b: number) => culture[a] === culture[b];
    // A people stays one but where two halves of it, neither of few, live far apart.
    const { apart } = REGIONS;
    j.run(1, (a, b) => same(a, b) && (isFew(a) || isFew(b) || j.distance2(a, b) < apart * apart));
    j.run(least, (a, b) => isFew(a) || isFew(b));
    // Too many: the halves of one people first.
    j.run(most, same);
    j.run(most, () => true);
  } else {
    j.run(wanted, () => true);
    j.run(least, (a, b) => isFew(a) || isFew(b));
  }

  const roots: number[] = [];
  for (let u = 0; u < units; u++) if (j.root(u) === u) roots.push(u);
  roots.sort((a, b) => j.mass[b]! - j.mass[a]! || a - b);
  const index = new Map(roots.map((r, k) => [r, k]));
  const byKit = new Float64Array(roots.length * KITS);
  const kit = Uint8Array.from(roots, (r, k) => {
    let best = 0;
    for (let q = 0; q < KITS; q++) {
      const v = (byKit[k * KITS + q] = j.kits[r * KITS + q]!);
      if (v > byKit[k * KITS + best]!) best = q;
    }
    return best;
  });
  return {
    of: Uint8Array.from(unitOf, (u) => index.get(j.root(u))!),
    kit,
    people: Float64Array.from(roots, (r) => j.mass[r]!),
    byKit,
  };
}

/** Links each unit to its neighbors, and what lies apart by the shortest way over. */
function linkUnits(j: Joining, s: WorldGraph['settlements'], near: Nearest, units: number): void {
  const { node, points } = s;
  const stretch = (a: number, b: number) => (node[a] === node[b] ? 1 : REGIONS.sea);
  const group = Int32Array.from({ length: units }, (_, i) => i);
  const root = (i: number): number => {
    while (group[i] !== i) i = group[i] = group[group[i]!]!;
    return i;
  };
  for (let i = 0; i < units; i++)
    for (const k of near.find(
      points[i * 3]!,
      points[i * 3 + 1]!,
      points[i * 3 + 2]!,
      REGIONS.neighbors,
      i,
    )) {
      j.link(i, k, stretch(i, k));
      group[root(i)] = root(k);
    }
  // Islands and what lies beyond a gap: each to the nearest of the others.
  for (;;) {
    const members = new Map<number, number[]>();
    for (let i = 0; i < units; i++) {
      const r = root(i);
      const l = members.get(r);
      if (l) l.push(i);
      else members.set(r, [i]);
    }
    if (members.size < 2) return;
    let small: number[] | null = null;
    for (const l of members.values()) if (!small || l.length < small.length) small = l;
    const own = root(small![0]!);
    let best: [number, number, number] = [Infinity, 0, 0];
    for (const i of small!)
      for (let k = 0; k < units; k++) {
        if (root(k) === own) continue;
        const [dx, dy, dz] = [
          points[i * 3]! - points[k * 3]!,
          points[i * 3 + 1]! - points[k * 3 + 1]!,
          points[i * 3 + 2]! - points[k * 3 + 2]!,
        ];
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best[0]) best = [d, i, k];
      }
    j.link(best[1], best[2], stretch(best[1], best[2]));
    group[own] = root(best[2]);
  }
}
