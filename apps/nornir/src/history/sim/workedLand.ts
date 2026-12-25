/**
 * The land as the works of its peoples have left it: the ways between districts, what each can
 * carry, its harbors, and all travel over them. A run begins with the land of the snapshot, which
 * never changes (`land.ts`); each work lays its own changes over it and takes them back when it
 * fails. Every stage asks here, never `Land`, so that no two of them disagree about the present.
 */
import { MinHeap } from '@nickelm/wanderglobe/core';
import type { LandChange } from '../record/types';
import type { Land, Licensed, Site, Way } from './land';

interface Port {
  work: number;
  region: number;
  harbor: number;
  /** The snapshot's place that ships now reach, −1 for none. */
  place: number;
}

type Bare<T> = T extends unknown ? Omit<T, 'year' | 'event' | 'work'> : never;

export class WorkedLand {
  /** Ways out of each region: the land's own first, then those works opened, the oldest first. */
  readonly ways: (readonly Way[])[];
  /** People each region can carry in its best state. */
  readonly capacity: Float32Array;
  /** How good a harbor each region has, 0..1. */
  readonly harbor: Float32Array;
  /** Every change, in order: what the record keeps of it. */
  readonly changes: LandChange[] = [];
  /** Goes up with every change of the ways: a travel cost kept from an earlier one is out of date. */
  revision = 0;

  /** People more or fewer a work lets a region carry: by region, then by work. */
  private readonly gains = new Map<number, Map<number, number>>();
  private ports: Port[] = [];
  private readonly goodsOf: (readonly string[] | undefined)[] = [];

  constructor(private readonly land: Land) {
    this.ways = [...land.naturalWays];
    this.capacity = Float32Array.from(land.naturalCapacity);
    this.harbor = Float32Array.from(land.s.regions.harbor);
  }

  // ---- What works change ----

  private year = 0;
  private event = -1;
  /** Says when and by which event the land changes from here on. */
  by(year: number, event: number): this {
    [this.year, this.event] = [year, event];
    return this;
  }

  private note(work: number, change: Bare<LandChange>): void {
    this.changes.push({ year: this.year, event: this.event, work, ...change });
  }

  /** Opens a way between two regions, both ways: a canal, a causeway, a road under a mountain. */
  openWay(work: number, a: number, b: number, cost: number, bySea: boolean): void {
    this.ways[a] = [...this.ways[a], { to: b, cost, bySea, edge: -1, work }];
    this.ways[b] = [...this.ways[b], { to: a, cost, bySea, edge: -1, work }];
    this.revision++;
    this.note(work, { what: 'way', open: true, a, b, cost, bySea });
  }

  /** Opens a deep road between the halls of two regions: a way like the land's own, until it is closed. */
  openRoad(road: number, a: number, b: number, cost: number): void {
    this.ways[a] = [...this.ways[a], { to: b, cost, bySea: false, edge: -1, work: -1, road }];
    this.ways[b] = [...this.ways[b], { to: a, cost, bySea: false, edge: -1, work: -1, road }];
    this.revision++;
    this.note(-1, { road, what: 'way', open: true, a, b, cost, bySea: false });
  }

  closeRoad(road: number): void {
    const a = this.ways.findIndex((list) => list.some((w) => w.road === road));
    if (a < 0) return;
    const { to: b, cost } = this.ways[a].find((w) => w.road === road)!;
    for (const i of [a, b]) this.ways[i] = this.ways[i].filter((w) => w.road !== road);
    this.revision++;
    this.note(-1, { road, what: 'way', open: false, a, b, cost, bySea: false });
  }

  /** Closes every way a work opened. */
  closeWay(work: number): void {
    let closed = false;
    this.ways.forEach((list, i) => {
      if (!list.some((w) => w.work === work)) return;
      this.ways[i] = list.filter((w) => w.work !== work);
      for (const { to: b, cost, bySea, work: of } of list)
        if (of === work && i < b)
          this.note(work, { what: 'way', open: false, a: i, b, cost, bySea });
      closed = true;
    });
    if (closed) this.revision++;
  }

  /** Sets how many people more (or fewer, below 0) a region carries for a work; 0 takes it back. */
  feed(work: number, region: number, people: number): void {
    let gains = this.gains.get(region);
    if (!gains) this.gains.set(region, (gains = new Map()));
    if ((gains.get(work) ?? 0) === people) return;
    if (people === 0) gains.delete(work);
    else gains.set(work, people);
    let sum = this.land.naturalCapacity[region];
    for (const g of gains.values()) sum += g;
    this.capacity[region] = Math.max(0, sum);
    this.goodsOf[region] = undefined;
    this.note(work, { what: 'capacity', region, people });
  }

  /** Gives a region a harbor at least this good, and one of its places a landing for ships. */
  openPort(work: number, region: number, harbor: number, place = -1): void {
    this.ports.push({ work, region, harbor, place });
    this.weighHarbor(region);
    this.note(work, { what: 'port', open: true, region, harbor, place });
  }

  closePort(work: number): void {
    const gone = this.ports.filter((p) => p.work === work);
    this.ports = this.ports.filter((p) => p.work !== work);
    for (const p of gone) {
      this.weighHarbor(p.region);
      this.note(work, {
        what: 'port',
        open: false,
        region: p.region,
        harbor: p.harbor,
        place: p.place,
      });
    }
  }

  private weighHarbor(region: number): void {
    let best = this.land.s.regions.harbor[region];
    for (const p of this.ports) if (p.region === region) best = Math.max(best, p.harbor);
    this.harbor[region] = best;
  }

  /** Takes back all a work did to the land. */
  undo(work: number): void {
    this.closeWay(work);
    this.closePort(work);
    for (const [region, gains] of this.gains) if (gains.has(work)) this.feed(work, region, 0);
  }

  // ---- What the stages ask ----

  /** Whether ships land at a site. */
  isPort(site: Site | undefined): boolean {
    return site !== undefined && (site.port || this.ports.some((p) => p.place === site.place));
  }

  /** Goods the region is known for, the best first. */
  goods(region: number): readonly string[] {
    return (this.goodsOf[region] ??= this.land.goodsAt(region, this.capacity[region]));
  }

  /** The words that are true of a region, and of a site in it, for the naming system. */
  concepts(region: number, site?: Site): Licensed {
    return this.land.concepts(region, site && { ...site, port: this.isPort(site) });
  }

  /**
   * Travel cost (km) from a set of regions, out to `limit`; Infinity beyond. `through` says which
   * regions may be crossed, `sea` how much a crossing costs against its own cost.
   */
  reach(
    from: Iterable<number>,
    limit = Infinity,
    through?: (region: number) => boolean,
    sea = 1,
    came?: Int32Array,
  ): Float64Array {
    const { count } = this.land;
    const cost = new Float64Array(count).fill(Infinity);
    const done = new Uint8Array(count);
    const heap = new MinHeap();
    for (const f of from) {
      cost[f] = 0;
      heap.push(0, f);
    }
    came?.fill(-1);
    while (heap.size > 0) {
      const at = heap.pop();
      if (done[at]) continue;
      done[at] = 1;
      for (const w of this.ways[at]) {
        if (done[w.to] || (through && !through(w.to))) continue;
        const c = cost[at] + w.cost * (w.bySea ? sea : 1);
        if (c > limit || c >= cost[w.to]) continue;
        cost[w.to] = c;
        if (came) came[w.to] = at;
        heap.push(c, w.to);
      }
    }
    return cost;
  }

  /** The regions on the cheapest way from a to b, ends included; empty if there is none. */
  path(a: number, b: number, limit = Infinity, through?: (region: number) => boolean): number[] {
    const came = new Int32Array(this.land.count);
    const cost = this.reach([a], limit, through, 1, came);
    if (cost[b] === Infinity) return [];
    const out = [b];
    for (let at = b; at !== a;) out.push((at = came[at]));
    return out.reverse();
  }
}
