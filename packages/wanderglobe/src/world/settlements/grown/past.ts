/**
 * A past for a settlement no historian has written about (P-065): when and why it was founded,
 * how its people grew and shrank, what befell it, what it lives by. Everything is drawn from the
 * site and the seed and is true of the site. The ages and the counts of events follow what the
 * historian's first run gives for world 1983: cities some 2,400 years old, villages from a
 * thousand to 2,600, one town in three once besieged, one village in four once left and refounded.
 */
import * as exact from '../../../core/exact';
import { rng } from '../../../core/rng';
import type { Rng, WorldSeed } from '../../../core/rng';
import { FIRST_COVER, RockKind } from '../../geology/rocks';
import { STYLE_NAMES, Tier } from '../types';
import type { SettlementInput } from '../types';
import { foundingSites, SiteGround } from './site';
import type { FoundingSite } from './site';
import type { GroundPatch, PastEvent, PastEventKind, SettlementPast } from './types';

/** The year the history's people live in. */
const PRESENT = 3000;

/** Age (years) at the tenth, the middle and the ninetieth settlement of a tier. */
const AGE: Record<Tier, [number, number, number]> = {
  [Tier.City]: [2360, 2400, 2490],
  [Tier.Town]: [1600, 2170, 2850],
  [Tier.Village]: [1120, 2020, 2590],
  [Tier.Hamlet]: [440, 1460, 2480],
  [Tier.Farmstead]: [200, 600, 1500],
};

/** How many of each event a settlement of a tier has had, in the mean. */
const OFTEN: Partial<Record<PastEventKind, Record<Tier, number>>> = {
  fire: tiers(3, 1.5, 0.35, 0.08),
  siege: tiers(1.25, 0.4, 0.03, 0),
  sack: tiers(0.5, 0.1, 0.01, 0),
  boom: tiers(1.6, 0.9, 0.3, 0),
  decline: tiers(1, 0.8, 0.25, 0.1),
  abandoned: tiers(0, 0.05, 0.26, 0.05),
  plague: tiers(1.5, 0.8, 0.3, 0.1),
  monument: tiers(2, 0.8, 0.05, 0),
  road: tiers(1, 0.5, 0.1, 0),
};

function tiers(c: number, t: number, v: number, h: number): Record<Tier, number> {
  return {
    [Tier.City]: c,
    [Tier.Town]: t,
    [Tier.Village]: v,
    [Tier.Hamlet]: h,
    [Tier.Farmstead]: 0,
  };
}

/** How the number of people changes with each event. */
const TOLL: Partial<Record<PastEventKind, number>> = {
  fire: 0.92,
  siege: 0.85,
  sack: 0.6,
  boom: 1.5,
  decline: 0.72,
  abandoned: 0.12,
  plague: 0.68,
  flood: 0.94,
};

/** The engine's own past for a settlement; `stone` is its building stone where the caller knows it. */
export function defaultPast(
  input: SettlementInput,
  patch: GroundPatch,
  seed: WorldSeed,
  stone: RockKind = RockKind.None,
): SettlementPast {
  const g = new SiteGround(patch, input, seed);
  const r = rng(seed, 'settlements/past').fork(input.key);
  const sites = foundingSites(g);
  const site = chosen(sites, r.fork('founding'));
  const [young, middle, old] = AGE[input.tier];
  const u = r.nextFloat();
  const age = Math.round(
    u < 0.5 ? young + (middle - young) * 2 * u : middle + (old - middle) * (2 * u - 1),
  );
  const founded = PRESENT - age;
  const events = befell(input, g, founded, r.fork('events'));
  const state = events.some((e) => e.kind === 'decline' && PRESENT - e.year < 220)
    ? 'declining'
    : 'thriving';
  const population = curve(input.population, founded, events, r.fork('people'));
  const peak = Math.max(...population.map((p) => p.people));
  const wealth = clamp(
    0.34 +
      0.13 * log10(Math.max(10, input.population) / 100) +
      (input.port ? 0.12 : 0) +
      0.05 * Math.min(3, input.arterials.length) +
      (state === 'declining' ? -0.18 : 0) -
      0.2 * (1 - input.population / peak) +
      r.range(-0.14, 0.14),
  );
  const culture = STYLE_NAMES[input.style] ?? 'nordic';
  return {
    founded,
    presentYear: PRESENT,
    founding: site.kind,
    because: `${site.because[0]!.toUpperCase()}${site.because.slice(1)}.`,
    builders: r.chance(0.13) ? `old ${culture}` : culture,
    people: culture,
    stone: stone >= FIRST_COVER ? RockKind.None : stone,
    wealth,
    trades: tradesOf(input, g, site, stone, r.fork('trades')),
    state,
    population,
    events,
  };
}

const clamp = (v: number): number => Math.max(0.04, Math.min(0.96, v));
const log10 = (v: number): number => exact.log(v) / Math.LN10;

/** The best reason, or one nearly as good. */
function chosen(sites: FoundingSite[], r: Rng): FoundingSite {
  let best = sites[0]!;
  let top = -1;
  for (const s of sites) {
    const v = s.score * r.range(0.86, 1.14);
    if (v > top) {
      top = v;
      best = s;
    }
  }
  return best;
}

function befell(input: SettlementInput, g: SiteGround, founded: number, r: Rng): PastEvent[] {
  const out: PastEvent[] = [];
  const age = PRESENT - founded;
  const walled = input.population >= 900;
  const kinds = Object.keys(OFTEN) as PastEventKind[];
  const wet = g.wet.some((d, k) => d < 1 && k % 7 === 0) && input.rivers.length > 0;
  const often: [PastEventKind, number][] = kinds.map((k) => [k, OFTEN[k]![input.tier]]);
  if (wet) often.push(['flood', input.population >= 100 ? 0.5 : 0.2]);
  for (const [kind, mean] of often) {
    const q = r.fork(kind);
    let left = mean;
    let n = 0;
    while (left > 0 && n < 5) {
      if (q.chance(Math.min(1, left) * (left >= 1 ? 0.75 : 1))) {
        // Later centuries are remembered better; the first ones had little to lose.
        const at = 0.12 + 0.88 * exact.pow(q.nextFloat(), 0.7);
        const year = Math.round(founded + at * age);
        if (year < PRESENT) out.push({ year, kind, weight: q.range(0.25, 1), text: '' });
        n++;
      }
      left--;
    }
  }
  out.sort((a, b) => a.year - b.year || (a.kind < b.kind ? -1 : 1));
  // No two calamities in one generation, and none in a place left empty.
  const kept: PastEvent[] = [];
  for (const e of out) {
    const last = kept[kept.length - 1];
    if (last && e.year - last.year < 28) continue;
    if ((e.kind === 'siege' || e.kind === 'sack') && !walled && r.chance(0.5)) continue;
    kept.push(e);
    if (e.kind === 'abandoned') {
      const back = e.year + 40 + r.int(120);
      if (back > PRESENT - 60) {
        kept.pop();
        continue;
      }
      kept.push({ year: back, kind: 'refounded', weight: 0.6, text: '' });
    }
  }
  for (const e of kept) e.text = told(e, input.name);
  return kept;
}

/** An event in a sentence. */
function told(e: PastEvent, name: string): string {
  const much = e.weight > 0.65;
  switch (e.kind) {
    case 'fire':
      return much ? `Fire took a quarter of ${name} in one night.` : `A row of houses burned down.`;
    case 'siege':
      return much ? `${name} was besieged and its wall breached.` : `${name} withstood a siege.`;
    case 'sack':
      return `${name} was taken and burned.`;
    case 'boom':
      return `Trade doubled within a generation, and new streets were laid out.`;
    case 'decline':
      return `Trade went elsewhere, and houses at the edge stood empty.`;
    case 'abandoned':
      return `${name} was left empty.`;
    case 'refounded':
      return `Families came back and roofed the old walls.`;
    case 'plague':
      return `A sickness took one in ${much ? 'three' : 'five'}.`;
    case 'flood':
      return `The river stood in the lower street.`;
    case 'monument':
      return `The people raised a great building.`;
    case 'seat':
      return `${name} became the seat of its country.`;
    case 'road':
      return `The road was made fit for carts.`;
  }
}

/** Step samples of the number of people, from a few families to today's count. */
function curve(
  now: number,
  founded: number,
  events: PastEvent[],
  r: Rng,
): { year: number; people: number }[] {
  const age = PRESENT - founded;
  const first = Math.min(now * 0.6, 12 + r.range(4, 34) * Math.sqrt(now / 400 + 0.2));
  const n = Math.round(4 + 1.6 * log10(Math.max(10, now)));
  const years = new Set<number>([founded]);
  for (let k = 1; k < n; k++) years.add(Math.round(founded + (age * (k + r.range(-0.2, 0.2))) / n));
  for (const e of events) if (TOLL[e.kind]) years.add(e.year);
  const list = [...years].filter((y) => y < PRESENT - 5).sort((a, b) => a - b);
  // Growth is slow, then fast, then slow again; each event marks it for a century and a half.
  const bend = r.range(0.8, 1.35);
  const at = (y: number): number => {
    const u = exact.pow((y - founded) / age, bend);
    const s = u * u * (3 - 2 * u) * 0.55 + u * 0.45;
    let p = first * exact.pow(now / first, s);
    for (const e of events) {
      const toll = TOLL[e.kind];
      if (!toll || y < e.year) continue;
      const since = y - e.year;
      const fade = toll > 1 ? 1 : exact.exp(-since / 150);
      const share =
        toll > 1 ? 1 + (toll - 1) * e.weight * 0.5 : 1 - (1 - toll) * fade * (0.4 + 0.6 * e.weight);
      p *= share;
    }
    return p;
  };
  const scale = now / at(PRESENT);
  const out = list.map((year, i) => ({
    year,
    people: Math.max(
      8,
      Math.round(at(year) * (i ? 1 + (scale - 1) * ((year - founded) / age) : 1)),
    ),
  }));
  out.push({ year: PRESENT, people: Math.round(now) });
  return out;
}

/** What a place lives by, from what lies round it. */
function tradesOf(
  input: SettlementInput,
  g: SiteGround,
  site: FoundingSite,
  stone: RockKind,
  r: Rng,
): { good: string; weight: number }[] {
  const slope = g.slope(site.x, site.y);
  let wet = 0;
  for (let k = 0; k < g.wet.length; k += 5) if (g.wet[k] === 0) wet++;
  const water = (5 * wet) / g.wet.length;
  const sea = input.port || (water > 0.12 && !input.rivers.length);
  const w: [string, number][] = [
    ['grain', slope < 0.06 ? 1 : 0.4],
    ['wool', slope > 0.06 ? 0.9 : 0.4],
    ['timber', 0.55],
    ['fish', sea ? 1.3 : water > 0.03 ? 0.5 : 0],
    ['salt', sea ? 0.4 : 0],
    ['iron', site.kind === 'mine' ? 1.5 : slope > 0.12 ? 0.35 : 0.1],
    ['stone', stone !== RockKind.None && stone < FIRST_COVER && slope > 0.08 ? 0.5 : 0],
    ['leather', 0.35],
    ['cloth', input.population > 800 ? 0.6 : 0.15],
    ['honey', 0.25],
    ['ale', 0.3],
  ];
  const out = w
    .map(([good, v]) => ({ good, weight: v * r.range(0.6, 1.4) }))
    .filter((t) => t.weight > 0.12);
  out.sort((a, b) => b.weight - a.weight || (a.good < b.good ? -1 : 1));
  const kept = out.slice(0, 5);
  const sum = kept.reduce((s, t) => s + t.weight, 0);
  const trades = kept.map((t) => ({ good: t.good, weight: t.weight / sum }));
  // A city lives first by what it is known for.
  const known = input.specialty;
  if (!known) return trades;
  return [
    { good: known, weight: 0.35 },
    ...trades
      .filter((t) => t.good !== known)
      .map((t) => ({ good: t.good, weight: 0.65 * t.weight })),
  ];
}
