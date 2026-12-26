/**
 * What each city is known for (WP-2.207, D-1186): one good that none of its neighbors share, from
 * what the graph knows of the place, so that every plan can be told it without planning another.
 * The cities choose in the graph's order, the largest first; the same graph gives the same goods.
 */
import * as exact from '../../core/exact';
import { SETTLEMENT_COAST, SETTLEMENT_PORT, SETTLEMENT_RIVER } from '../graph/graph';
import type { WorldGraph } from '../graph/graph';
import { CITY_POPULATION } from './tiers';

/** What a city's surroundings lend it, each 0..1. */
interface Lie {
  port: number;
  coast: number;
  river: number;
  plains: number;
  hills: number;
  mountains: number;
  forest: number;
  dry: number;
  /** Distance from the equator, 0..1 over a quarter circle. */
  north: number;
}

export interface Specialty {
  good: string;
  /** Where it is made or sold. */
  house: 'workshop' | 'shop';
  /** How well it suits a place, about 0..2. */
  suits: (l: Lie) => number;
}

export const SPECIALTIES: readonly Specialty[] = [
  { good: 'ships', house: 'workshop', suits: (l) => 1.7 * l.port + 0.3 * l.forest },
  { good: 'salt and spice', house: 'shop', suits: (l) => 1.1 * l.port + 0.5 * l.coast },
  { good: 'glass', house: 'workshop', suits: (l) => 0.5 + 0.5 * l.coast + 0.7 * l.dry },
  { good: 'iron', house: 'workshop', suits: (l) => 0.4 + 2 * l.mountains + 0.5 * l.hills },
  { good: 'carved stone', house: 'workshop', suits: (l) => 0.3 + 1.6 * l.mountains + l.hills },
  { good: 'jewels', house: 'shop', suits: (l) => 0.4 + 1.8 * l.mountains },
  { good: 'cloth', house: 'shop', suits: (l) => 0.7 + 0.5 * l.river + 0.5 * l.hills },
  { good: 'dyes', house: 'workshop', suits: (l) => 0.4 + 0.7 * l.river },
  { good: 'leather', house: 'workshop', suits: (l) => 0.5 + 0.3 * l.river + 0.5 * l.plains },
  { good: 'saddles', house: 'workshop', suits: (l) => 0.3 + 1.1 * l.plains },
  { good: 'pots', house: 'workshop', suits: (l) => 0.4 + 0.5 * l.river + 0.4 * l.plains },
  { good: 'barrels', house: 'workshop', suits: (l) => 0.3 + 0.8 * l.forest + 0.3 * l.port },
  { good: 'bows', house: 'workshop', suits: (l) => 0.3 + 1.4 * l.forest },
  { good: 'furs', house: 'shop', suits: (l) => 0.2 + 0.8 * l.forest + l.north * l.north },
  { good: 'candles', house: 'shop', suits: (l) => 0.5 + 0.4 * l.forest },
  { good: 'remedies', house: 'shop', suits: (l) => 0.5 + 0.4 * l.forest + 0.3 * l.hills },
  { good: 'books', house: 'shop', suits: () => 0.85 },
];

/** Each city's nearest cities count as its neighbors, and it as theirs. */
const NEIGHBORS = 4;

/** The cities each city must differ from, by index in the graph's settlements. */
export function neighborCities(graph: Pick<WorldGraph, 'settlements'>): number[][] {
  const { points, population } = graph.settlements;
  let n = 0;
  while (n < population.length && population[n]! >= CITY_POPULATION) n++;
  const dot = (a: number, b: number): number =>
    points[3 * a]! * points[3 * b]! +
    points[3 * a + 1]! * points[3 * b + 1]! +
    points[3 * a + 2]! * points[3 * b + 2]!;
  const near = Array.from({ length: n }, () => new Set<number>());
  for (let i = 0; i < n; i++) {
    const others = Array.from({ length: n }, (_, j) => j).filter((j) => j !== i);
    others.sort((a, b) => dot(i, b) - dot(i, a) || a - b);
    for (const j of others.slice(0, NEIGHBORS)) {
      near[i]!.add(j);
      near[j]!.add(i);
    }
  }
  return near.map((s) => [...s].sort((a, b) => a - b));
}

/** The good each city is known for, by index in the graph's settlements (the cities come first). */
export function specialtiesOf(graph: Pick<WorldGraph, 'settlements' | 'nodes'>): string[] {
  const s = graph.settlements;
  const near = neighborCities(graph);
  const used = new Map<string, number>();
  const out: string[] = [];
  for (let i = 0; i < near.length; i++) {
    const land = graph.nodes[s.node[i]!]?.terrain;
    const flag = (f: number): number => ((s.flags[i]! & f) !== 0 ? 1 : 0);
    const lie: Lie = {
      port: flag(SETTLEMENT_PORT),
      coast: flag(SETTLEMENT_COAST),
      river: flag(SETTLEMENT_RIVER),
      plains: land?.plains ?? 0,
      hills: land?.hills ?? 0,
      mountains: land?.mountains ?? 0,
      forest: land?.forest ?? 0,
      dry: land?.desert ?? 0,
      north: Math.abs(exact.asin(Math.max(-1, Math.min(1, s.points[3 * i + 1]!)))) / (Math.PI / 2),
    };
    const taken = new Set(near[i]!.map((j) => out[j]));
    let best = SPECIALTIES[0]!.good;
    let top = -Infinity;
    for (const p of SPECIALTIES) {
      // A good shared far away is worth less, one a neighbor holds nothing.
      const v = p.suits(lie) - 0.35 * (used.get(p.good) ?? 0) - (taken.has(p.good) ? 100 : 0);
      if (v > top + 1e-9) [top, best] = [v, p.good];
    }
    used.set(best, (used.get(best) ?? 0) + 1);
    out.push(best);
  }
  return out;
}
