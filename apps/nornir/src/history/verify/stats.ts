/** The shape of a history in numbers, and whether it went flat: one realm over all, or no events. */
import { RegionMap, settlementPeopleAt, sizeOf } from '../record/timeline';
import type { HistoryRecord } from '../record/types';

export interface HistoryStats {
  seed: string;
  events: number;
  people: number;
  realms: number;
  living: number;
  /** Lifespans of the realms that ended (years), sorted. */
  lifespans: number[];
  peaks: number[];
  wars: number;
  warYears: number[];
  warDead: number;
  battles: number;
  empires: number;
  plagues: number;
  schisms: number;
  collapses: number;
  corruptions: number;
  cultures: number;
  livingCultures: number;
  faiths: number;
  livingFaiths: number;
  /** Shares of the people, the largest first. */
  factions: number[];
  hostilePairs: number;
  alliedPairs: number;
  /** Kinds of people that ever had a culture, of the five. */
  peoples: number;
  ruins: number;
  deeds: number;
  /** Largest share of the peopled land one realm ever held, when, and its share today. */
  dominance: { most: number; year: number; now: number; years: number };
  /** Longest stretch after year 500 without a war beginning or an event of weight 0.5. */
  quiet: { years: number; from: number };
  /** Settlements that stand today, and those of 10,000 people and more. */
  standing: number;
  cities: number;
  flags: string[];
}

export const quantile = (sorted: readonly number[], q: number): number =>
  sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];

export function statsOf(record: HistoryRecord): HistoryStats {
  const { regions, events, realms, wars } = record;
  const n = regions.capacity.length;
  const last = regions.sampleYears.length - 1;
  const count = (kind: string): number => events.filter((e) => e.kind === kind).length;
  const up = (a: number, b: number): number => a - b;

  const owner = new RegionMap(regions.owner, n);
  const held = new Int16Array(n);
  const dominance = { most: 0, year: 0, now: 0, years: 0 };
  regions.sampleYears.forEach((year, k) => {
    owner.at(year, held);
    const by = new Map<number, number>();
    let peopled = 0;
    for (let r = 0; r < n; r++) {
      if (regions.people[k * n + r] < 25) continue;
      peopled++;
      if (held[r] >= 0) by.set(held[r], (by.get(held[r]) ?? 0) + 1);
    }
    const share = Math.max(0, ...by.values()) / Math.max(1, peopled);
    if (share > dominance.most) [dominance.most, dominance.year] = [share, year];
    if (share > 0.5) dominance.years += k > 0 ? year - regions.sampleYears[k - 1] : 0;
    if (k === last) dominance.now = share;
  });

  const quiet = { years: 0, from: 0 };
  let since = 500;
  for (const e of [...events.filter((x) => x.kind === 'war-begins' || x.weight >= 0.5), null]) {
    const year = e ? e.year : record.endYear;
    if (year <= 500) continue;
    if (year - since > quiet.years) [quiet.years, quiet.from] = [year - since, since];
    since = year;
  }

  let people = 0;
  for (let r = 0; r < n; r++) people += regions.people[last * n + r];
  const pairs = (stance: string): number =>
    record.factions.reduce(
      (sum, f) => sum + f.attitudes.filter((a) => a.stance === stance).length,
      0,
    ) / 2;
  const ruins = record.settlements.filter((s) => s.states[s.states.length - 1].state === 'ruined');
  const stats: HistoryStats = {
    seed: record.seed,
    events: events.length,
    people,
    realms: realms.length,
    living: realms.filter((r) => r.died < 0).length,
    lifespans: realms
      .filter((r) => r.died >= 0)
      .map((r) => r.died - r.born)
      .sort(up),
    peaks: realms.map((r) => r.peakRegions).sort(up),
    wars: wars.length,
    warYears: wars.map((w) => (w.end < 0 ? record.endYear : w.end) - w.start).sort(up),
    warDead: wars.reduce((s, w) => s + w.dead, 0),
    battles: count('battle') + count('siege'),
    empires: count('empire-proclaimed'),
    plagues: count('plague'),
    schisms: count('schism'),
    collapses: count('realm-falls'),
    corruptions: count('corruption'),
    cultures: record.cultures.length,
    livingCultures: record.cultures.filter((c) => c.died < 0).length,
    faiths: record.faiths.length,
    livingFaiths: record.faiths.filter((f) => f.died < 0).length,
    factions: record.factions.map((f) => f.share).sort((a, b) => b - a),
    hostilePairs: pairs('hostile'),
    alliedPairs: pairs('allied'),
    peoples: new Set(record.cultures.map((c) => c.people)).size,
    standing: record.settlements.length - ruins.length,
    cities: record.settlements.filter(
      (s) => sizeOf(settlementPeopleAt(s, record.endYear)) === 'city',
    ).length,
    ruins: ruins.length,
    deeds: record.deeds.length,
    dominance,
    quiet,
    flags: [],
  };
  const { flags } = stats;
  if (dominance.now > 0.5) flags.push('one realm holds over half the peopled land today');
  if (dominance.years >= 300) flags.push(`one realm held over half for ${dominance.years} years`);
  if (quiet.years >= 150) flags.push(`nothing of note from ${quiet.from} for ${quiet.years} years`);
  if (stats.wars < 30) flags.push(`only ${stats.wars} wars`);
  if (stats.standing < 1000) flags.push(`only ${stats.standing} settlements today`);
  if (stats.living < 5) flags.push(`only ${stats.living} realms today`);
  if (stats.factions.length < 3 || stats.factions.length > 5)
    flags.push(`${stats.factions.length} factions`);
  if ((stats.factions[0] ?? 0) > 0.6) flags.push('one faction has over 60% of the people');
  if ((stats.factions[stats.factions.length - 1] ?? 0) < 0.1)
    flags.push('a faction has under 10% of the people');
  return stats;
}
