/**
 * The eras a settlement grew in (P-065), read off its past: each ends when the place has clearly
 * outgrown the one before, and a boom is an era of its own.
 */
import { Tier } from '../types';
import { sq } from './lines';
import type { PastEvent, SettlementPast } from './types';

export interface Era {
  /** The year it ended and the people it then had. */
  year: number;
  people: number;
  /** The most people there had ever been by then: what the houses were built for. */
  most: number;
  /** What marked it. */
  event: PastEvent | null;
}

/** The people at a year, by the past's step samples. */
export function peopleAt(past: SettlementPast, year: number): number {
  let p = past.population[0]?.people ?? 0;
  for (const s of past.population) if (s.year <= year) p = s.people;
  return p;
}

const MOST: Record<Tier, number> = {
  [Tier.City]: 8,
  [Tier.Town]: 6,
  [Tier.Village]: 5,
  [Tier.Hamlet]: 3,
  [Tier.Farmstead]: 3,
};

export function erasOf(past: SettlementPast, tier: Tier): Era[] {
  const samples = past.population;
  const n = MOST[tier];
  let top = 0;
  const rises: { year: number; most: number }[] = [];
  for (const s of samples)
    if (s.people > top) {
      top = s.people;
      rises.push({ year: s.year, most: top });
    }
  const first = Math.max(4, Math.min(rises[0]?.most ?? 4, top * 0.25));
  // Even steps between the first families and the most there ever were, on a scale between
  // plain and proportional growth.
  const out: Era[] = [];
  const root = (v: number): number => Math.sqrt(v);
  for (let k = 0; k < n; k++) {
    const goal = sq(root(first) + ((root(top) - root(first)) * k) / Math.max(1, n - 1));
    const hit = rises.find((r) => r.most >= goal - 0.5) ?? rises[rises.length - 1]!;
    const last = out[out.length - 1];
    // A rise of many steps at once is shared out over the years before it.
    const from = last ? last.year : past.founded;
    const year = Math.max(from + 1, Math.min(past.presentYear, hit.year));
    out.push({ year, people: peopleAt(past, year), most: goal, event: null });
  }
  const end = out[out.length - 1]!;
  end.year = past.presentYear;
  end.people = samples[samples.length - 1]?.people ?? end.people;
  end.most = top;
  const spread = out.filter((e, i) => i === out.length - 1 || e.year < past.presentYear - 1);
  for (let k = 0; k < spread.length; k++) {
    const from = k ? spread[k - 1]!.year : past.founded - 1;
    const e = spread[k]!;
    let best: PastEvent | null = null;
    for (const v of past.events)
      if (v.year > from && v.year <= e.year && (!best || rank(v) > rank(best))) best = v;
    e.event = best;
  }
  return spread;
}

/** Which event names an era: those that change a place's plan come first. */
function rank(e: PastEvent): number {
  const order: Partial<Record<PastEvent['kind'], number>> = {
    boom: 3,
    sack: 2.4,
    fire: 2,
    siege: 1.8,
  };
  return (order[e.kind] ?? 1) + e.weight * 0.5;
}
