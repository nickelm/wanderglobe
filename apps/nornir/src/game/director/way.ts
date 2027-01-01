/**
 * A realm's start and its way (P-089, option B): of the villages the history offers, the one on the
 * gentlest ground with a road before it, and from there the road of some 150 km that shows the most.
 */
import { NO_ZONE } from '@nickelm/wanderglobe/contract';
import { directionToCubeFace, Vec3d } from '@nickelm/wanderglobe/core';
import { NO_HOME } from '../../history/homes';
import type { HomeStart } from '../../history/homes';
import { along, LEVELS, START, WAY } from './numbers';
import { Near, span } from './near';
import type { DirectorWorld, Way } from './types';
import { pathTo, Web } from './web';

const scratch = new Vec3d();

/** The cell of a direction on a cube grid of `n` cells an edge. */
export function cellAt(n: number, x: number, y: number, z: number): number {
  const { face, u, v } = directionToCubeFace(scratch.set(x, y, z));
  const i = Math.min(n - 1, Math.max(0, Math.floor(u * n)));
  const j = Math.min(n - 1, Math.max(0, Math.floor(v * n)));
  return (face * n + j) * n + i;
}

/** The point of a way at a distance `s` (m) along it. */
export function pointAt(way: Pick<Way, 'points' | 'at'>, s: number): [number, number, number] {
  const { points: p, at } = way;
  // The first point at or beyond it, by halves: a laid road has thousands.
  let i = 1;
  for (let end = at.length - 1; i < end;) {
    const middle = (i + end) >> 1;
    if (at[middle]! < s) i = middle + 1;
    else end = middle;
  }
  const t = Math.min(1, Math.max(0, (s - at[i - 1]!) / (at[i]! - at[i - 1]! || 1)));
  const q = [0, 1, 2].map((k) => p[3 * i - 3 + k]! * (1 - t) + p[3 * i + k]! * t);
  const l = Math.sqrt(q[0]! * q[0]! + q[1]! * q[1]! + q[2]! * q[2]!);
  return [q[0]! / l, q[1]! / l, q[2]! / l];
}

/** The points that part a way into `steps` of one length, both its ends among them. */
export function pointsOn(
  way: Pick<Way, 'points' | 'at' | 'length'>,
  steps: number,
): [number, number, number][] {
  const { points, at, length } = way;
  let i = 1;
  return Array.from({ length: steps + 1 }, (_, k) => {
    const s = (length * k) / steps;
    while (i < at.length - 1 && at[i]! < s) i++;
    return pointAt(
      { points: points.subarray(3 * i - 3, 3 * i + 3), at: at.subarray(i - 1, i + 1) },
      s,
    );
  });
}

/** The level a way has reached at a distance along it. */
export const wayLevel = (way: Pick<Way, 'scale'>, s: number): number =>
  along(LEVELS.curve, s * way.scale);

type Line = Pick<Way, 'points' | 'at' | 'length' | 'capital'>;

export class WayFinder {
  private readonly sights: Near;
  private readonly zoneN: number;

  constructor(
    private readonly world: DirectorWorld,
    private readonly web: Web,
    /** How wild a place is, as a level. */
    private readonly wild: (x: number, y: number, z: number) => number,
    sights: readonly (readonly [number, number, number])[],
  ) {
    this.sights = new Near(WAY.sight, world.radius);
    for (const d of sights) this.sights.add(...d);
    this.zoneN = Math.round(Math.sqrt(world.zones.zone.length / 6));
  }

  /** The start and the way of a realm, or why it has none. */
  find(home: number, settlementOf: (given: number) => number): Way | string {
    const { homes } = this.world.homes;
    const { starts, capital } = homes[home]!;
    if (starts.length === 0) return 'its history knows no village to begin in';
    const town = capital < 0 ? -1 : settlementOf(capital);
    const all = starts.flatMap((s) => {
      const node = settlementOf(s.given);
      if (node < 0 || !this.web.joined(node)) return [];
      const way = this.from(home, node, town);
      return way ? [{ s, node, way, worth: this.worth(s, node) + 0.4 * way.score }] : [];
    });
    if (all.length === 0) return 'no road leads away from any village to begin in';
    // A whole way comes before everything, gentle ground before all that is left.
    const rank = (c: (typeof all)[number]) =>
      (c.way.line.length >= WAY.length ? 20 : (10 * c.way.line.length) / WAY.length) +
      (this.gentle(c.s) ? 5 : 0) +
      c.worth;
    all.sort((a, b) => rank(b) - rank(a) || a.node - b.node);
    const { node, way } = all[0]!;
    const { line } = way;
    return {
      home,
      start: node,
      ...line,
      scale: line.length >= WAY.length ? 1 : WAY.length / Math.max(WAY.least, line.length),
      areas: [],
    };
  }

  private slope(s: HomeStart): number | undefined {
    return this.world.grounds?.find((g) => g.given === s.given)?.slope;
  }

  private gentle(s: HomeStart): boolean {
    return (this.slope(s) ?? 0) <= START.slope;
  }

  private worth(s: HomeStart, node: number): number {
    // A dwelling under the ground shows a few houses above it: a village makes the better morning.
    const houses = Math.min(1, this.world.graph.settlements.population[node]! / START.people);
    return s.score - 2 * (this.slope(s) ?? 0) + 1.5 * this.room(s) + 0.6 * houses;
  }

  /** The share of land in the country round a village, where the first levels are played. */
  private room({ dir: [x, y, z] }: HomeStart): number {
    const step = START.room / 3 / this.world.radius;
    let land = 0;
    let all = 0;
    for (let i = -3; i <= 3; i++)
      for (let j = -3; j <= 3; j++)
        for (let k = -3; k <= 3; k++) {
          if (i * i + j * j + k * k > 9) continue;
          all++;
          if (!this.sea(x + i * step, y + j * step, z + k * step)) land++;
        }
    return land / all;
  }

  private sea(x: number, y: number, z: number): boolean {
    return this.world.zones.zone[cellAt(this.zoneN, x, y, z)] === NO_ZONE;
  }

  /** The best way from a village; null where the roads lead nowhere. */
  private from(home: number, start: number, town: number): { line: Line; score: number } | null {
    const { web } = this;
    const direct = web.from(start, WAY.most);
    const ends = (d: Float64Array, least: number): number[] => {
      const out: number[] = [];
      for (let i = 0; i < web.settlements; i++) if (d[i]! >= least && d[i]! < Infinity) out.push(i);
      const every = Math.max(1, Math.ceil(out.length / WAY.ends));
      return out.filter((_, k) => k % every === 0);
    };
    let best: { line: Line; score: number } | null = null;
    const look = (nodes: number[], capital: boolean): void => {
      const line = this.line(nodes, capital);
      const score = this.score(home, line);
      if (!best || score > best.score) best = { line, score };
    };
    const [near, far] = WAY.capital;
    const toTown = town < 0 ? Infinity : direct.length[town]!;
    if (toTown >= near! && toTown <= far!) {
      const first = pathTo(direct.before, town);
      const onward = web.from(town, WAY.most - toTown, new Set(first));
      for (const e of ends(onward.length, WAY.length - toTown))
        look([...first, ...pathTo(onward.before, e).slice(1)], true);
    }
    let ways = ends(direct.length, WAY.length);
    if (ways.length === 0) {
      // The roads end too soon: the farthest place they lead to.
      let e = -1;
      for (let i = 0; i < web.settlements; i++)
        if (direct.length[i]! < Infinity && (e < 0 || direct.length[i]! > direct.length[e]!)) e = i;
      if (e === start) return best;
      ways = [e];
    }
    for (const e of ways) look(pathTo(direct.before, e), false);
    return best;
  }

  private line(nodes: number[], capital: boolean): Line {
    const { xyz } = this.web.nodes;
    const at = new Float64Array(nodes.length);
    for (let i = 1; i < nodes.length; i++)
      at[i] = at[i - 1]! + this.web.between(nodes[i - 1]!, nodes[i]!);
    return {
      points: Float64Array.from(nodes.flatMap((a) => xyz.slice(3 * a, 3 * a + 3))),
      at,
      length: at[at.length - 1]!,
      capital,
    };
  }

  /** How much a way shows, and how well it keeps to its land and away from itself. */
  private score(home: number, line: Line): number {
    const { homes, zones, radius } = this.world;
    const steps = Math.max(1, Math.floor(line.length / WAY.step));
    const pts = pointsOn(line, steps);
    const bins = new Set<number>();
    const seen = new Set<number>();
    let foreign = 0;
    let wet = 0;
    pts.forEach(([x, y, z], i) => {
      const whose = homes.land[cellAt(homes.n, x, y, z)]!;
      if (whose !== NO_HOME && whose !== home) foreign++;
      if (this.sea(x, y, z)) wet++;
      seen.add(zones.zone[cellAt(this.zoneN, x, y, z)]!);
      this.sights.each(x, y, z, WAY.sight, () => bins.add(Math.floor((i * WAY.step) / 10_000)));
    });
    const [far, near] = WAY.apart;
    const gap = Math.ceil(far! / WAY.step);
    let folded = 0;
    for (let i = gap; i < pts.length; i++)
      for (let j = 0; j <= i - gap; j++)
        if (span(...pts[i]!, ...pts[j]!) * radius < near!) {
          folded++;
          break;
        }
    const [after, share] = WAY.outward;
    let back = 0;
    pts.forEach((p, i) => {
      const s = (line.length * i) / steps;
      if (s > after! && span(...p, ...pts[0]!) * radius < share! * s) back++;
    });
    const n = pts.length;
    const crow = span(...pts[0]!, ...pts[n - 1]!) * radius;
    return (
      (2 * bins.size * 10_000) / line.length +
      0.5 * Math.min(1, (seen.size * 30_000) / line.length) +
      0.8 * (crow / line.length) +
      1.5 * (this.wild(...pts[n - 1]!) / LEVELS.top) +
      (line.capital ? 0.5 : 0) -
      (3 * foreign) / n -
      (3 * wet) / n -
      (4 * back) / n -
      (3 * folded) / n
    );
  }
}
