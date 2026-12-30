/** The shape of a history in numbers, and whether it went flat: one realm over all, or no events. */
import { CRADLE_TUNING } from '../sim/cradles';
import { kindsOf, wayOf } from '../record/kinds';
import type { Way } from '../record/kinds';
import { RegionMap, settlementPeopleAt, sizeOf } from '../record/timeline';
import { FALL_CAUSES, HALL_BEINGS, PEOPLES, SIEGE_ENDS, WORK_KINDS } from '../record/types';
import type {
  FallCause,
  HallBeing,
  HistoryRecord,
  PeopleKind,
  SiegeEnd,
  WorkKind,
} from '../record/types';
import type { HistorySnapshot } from '../snapshot/format';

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
  /** How many of each realm's people are of its own peoples; 0 for neutral lands. */
  kin: number[];
  /** Of each side, how many of its people are of races native to it (P-075), and each guest race's share. */
  races: { native: number; guests: Partial<Record<PeopleKind, number>> }[];
  /**
   * Of each side's people, how many live in its largest connected piece: by land alone, and with the
   * narrow straits a country may span (`CRADLE_TUNING.strait`); with a snapshot.
   */
  whole?: { land: number; near: number }[];
  /** Kinds of people that ever had a culture, of the five. */
  peoples: number;
  /** The share each kind has of the people today, minorities counted. */
  kinds: Record<PeopleKind, number>;
  /**
   * Of the dvärgar and of the folk of the banks, how many live under the ground (`share`), and how many are
   * counted inside a settlement with a name (`named`); and the settlements they have there. `share`
   * is not found out by the history: it follows from the rule that few live over a door and that
   * of the folk of the banks without a named dwelling 85% have a room under some farm (`peopleUnder`).
   */
  under: Record<'hall' | 'bank', { share: number; named: number; settlements: number }>;
  /** Levels of the halls that stand, sorted. */
  levels: number[];
  /** Median local relief (m) of the land dvärgar live in, by people, and of all peopled land; with a snapshot. */
  relief?: { hall: number; land: number };
  /** Caves ever used and used today, and halls that went hungry when a war cut their roads. */
  caves: { used: number; today: number };
  hungry: number;
  /** Halls that fell, by cause, those that lie fallen today and those something holds; and who ever held one. */
  falls: Record<FallCause, number>;
  fallen: { today: number; held: number; again: number };
  holders: Record<HallBeing, number>;
  /** Sieges of halls by how they ended, second mouths found, deep roads dug, wars for what halls live on. */
  sieges: Record<SiegeEnd, number>;
  deepRoads: number;
  hallWars: { valley: number; vein: number };
  /**
   * Life beneath others: the share of each digging kind that lives beneath a people of another way,
   * the districts it does so in today, those with another lord than the fields, those with none, and
   * the terms ever agreed and in force.
   */
  below: {
    bank: number;
    hall: number;
    districts: number;
    otherLord: number;
    noLord: number;
    tenancies: number;
    inForce: number;
  };
  /** Great works by kind: how many were begun, done, given up, and lost after they were done. */
  works: Record<WorkKind, { begun: number; finished: number; givenUp: number; failed: number }>;
  /** Fleets lost on the long way round a neck, and canals dug for that. */
  fleets: { lost: number; canals: number };
  /** Events after a canal or a causeway was done, its own end aside, that name it as a cause; and of all works. */
  ledBy: { ways: number; works: number };
  /** Share of the events that are about works, and of the districts that feed more or fewer today for one. */
  workShare: { events: number; regions: number };
  /** The most people at work in one realm in a year, and those all works killed. */
  labor: { most: number; dead: number };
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

/** The least value that half of the weight lies at or under. */
function median(values: readonly (readonly [value: number, weight: number])[]): number {
  const list = values.filter((x) => x[1] > 0).sort((a, b) => a[0] - b[0]);
  const half = list.reduce((sum, x) => sum + x[1], 0) / 2;
  let sum = 0;
  for (const [value, weight] of list) if ((sum += weight) >= half) return value;
  return 0;
}

/** Where the peoples live today: the races' shares, and who of them lives under the ground. */
function countKinds(
  record: HistoryRecord,
  snapshot: Readonly<HistorySnapshot> | undefined,
): Pick<HistoryStats, 'kinds' | 'under' | 'levels' | 'relief'> {
  const { regions, cultures, settlements } = record;
  const n = regions.capacity.length;
  const at = (regions.sampleYears.length - 1) * n;
  const now = new RegionMap(regions.culture, n).at(record.endYear, new Int16Array(n));
  const kinds = Object.fromEntries(PEOPLES.map((k) => [k, 0])) as Record<PeopleKind, number>;
  const dug = { hall: 0, bank: 0 };
  /** Those of the two kinds in districts where only one of them lives, so that `under` is theirs. */
  const alone = { hall: 0, bank: 0 };
  const heights: [number, number][] = [];
  const land: [number, number][] = [];
  for (let r = 0; r < n; r++) {
    const people = regions.people[at + r];
    if (now[r] < 0 || people === 0) continue;
    const less = regions.minority[r] >= 0 ? regions.minorityShare[r] / 255 : 0;
    const here = new Map<PeopleKind, number>([[cultures[now[r]].people, people * (1 - less)]]);
    if (less > 0) {
      const kind = cultures[regions.minority[r]].people;
      here.set(kind, (here.get(kind) ?? 0) + people * less);
    }
    for (const [kind, x] of here) kinds[kind] += x;
    const living = (way: Way): number => {
      let sum = 0;
      for (const [k, x] of here) if (wayOf(k) === way) sum += x;
      return sum;
    };
    const both = living('hall') > 0 && living('bank') > 0;
    for (const kind of ['hall', 'bank'] as const) {
      const x = living(kind);
      if (both || x === 0) continue;
      alone[kind] += x;
      dug[kind] += Math.min(x, regions.under[at + r]);
    }
    if (!snapshot) continue;
    land.push([snapshot.regions.relief[r], 1]);
    heights.push([snapshot.regions.relief[r], living('hall')]);
  }
  const all = Math.max(
    1,
    PEOPLES.reduce((sum, k) => sum + kinds[k], 0),
  );
  const standing = settlements.filter(
    (s) => s.under && s.states[s.states.length - 1].state !== 'ruined',
  );
  const underOf = (way: 'hall' | 'bank'): HistoryStats['under']['hall'] => {
    const own = standing.filter((s) => wayOf(cultures[s.culture].people) === way);
    const named = own.reduce((sum, s) => sum + settlementPeopleAt(s, record.endYear) - s.above, 0);
    return {
      share: dug[way] / Math.max(1, alone[way]),
      named: Math.min(1, named / Math.max(1, ways(kinds, way))),
      settlements: own.length,
    };
  };
  const under = { hall: underOf('hall'), bank: underOf('bank') };
  for (const k of PEOPLES) kinds[k] /= all;
  return {
    kinds,
    under,
    levels: standing
      .filter((s) => wayOf(cultures[s.culture].people) === 'hall')
      .map((s) => s.levels)
      .sort((a, b) => a - b),
    ...(snapshot ? { relief: { hall: median(heights), land: median(land) } } : {}),
  };
}

/** How many of each realm's people are of its own peoples, minorities counted. */
function kinOf(record: HistoryRecord): number[] {
  const { regions, cultures } = record;
  const n = regions.capacity.length;
  const people = regions.people.subarray(regions.people.length - n);
  const now = new RegionMap(regions.culture, n).at(record.endYear, new Int16Array(n));
  return record.factions.map((f) => {
    if (f.base === null) return 0;
    let [own, all] = [0, 1e-9];
    for (const r of f.regions) {
      const less = regions.minority[r] >= 0 ? regions.minorityShare[r] / 255 : 0;
      all += people[r];
      if (now[r] >= 0 && cultures[now[r]].base === f.base) own += people[r] * (1 - less);
      if (less > 0 && cultures[regions.minority[r]].base === f.base) own += people[r] * less;
    }
    return own / all;
  });
}

/** Which races live in each side, minorities counted. */
function racesOf(record: HistoryRecord): HistoryStats['races'] {
  const { regions, cultures } = record;
  const n = regions.capacity.length;
  const people = regions.people.subarray(regions.people.length - n);
  const now = new RegionMap(regions.culture, n).at(record.endYear, new Int16Array(n));
  return record.factions.map((f) => {
    const own = new Set(kindsOf(f.base));
    const guests: Partial<Record<PeopleKind, number>> = {};
    let [native, all] = [0, 1e-9];
    const add = (kind: PeopleKind, x: number): void => {
      if (own.has(kind)) native += x;
      else if (x > 0) guests[kind] = (guests[kind] ?? 0) + x;
    };
    for (const r of f.regions) {
      const less = regions.minority[r] >= 0 ? regions.minorityShare[r] / 255 : 0;
      all += people[r];
      if (now[r] >= 0) add(cultures[now[r]].people, people[r] * (1 - less));
      if (less > 0) add(cultures[regions.minority[r]].people, people[r] * less);
    }
    for (const k of Object.keys(guests) as PeopleKind[]) guests[k] = guests[k]! / all;
    return { native: native / all, guests };
  });
}

/** How much of each side hangs together. */
function wholeness(record: HistoryRecord, s: HistorySnapshot): { land: number; near: number }[] {
  const n = record.regions.capacity.length;
  const people = record.regions.people.subarray(record.regions.people.length - n);
  const { edges, crossings } = s;
  const join = (sea: boolean): number[][] => {
    const near: number[][] = Array.from({ length: n }, () => []);
    const add = (a: number, b: number): void => void (near[a].push(b), near[b].push(a));
    for (let k = 0; k < edges.count; k++) add(edges.a[k], edges.b[k]);
    for (let k = 0; sea && k < crossings.count; k++)
      if (crossings.distance[k] < CRADLE_TUNING.strait * 1000) add(crossings.a[k], crossings.b[k]);
    return near;
  };
  const largest = (regions: readonly number[], near: readonly number[][]): number => {
    const left = new Set(regions);
    let [all, most] = [1e-9, 0];
    for (const r of regions) {
      if (!left.delete(r)) continue;
      const piece = [r];
      let sum = 0;
      for (const x of piece) {
        sum += people[x];
        for (const y of near[x]) if (left.delete(y)) piece.push(y);
      }
      all += sum;
      most = Math.max(most, sum);
    }
    return most / all;
  };
  const [land, near] = [join(false), join(true)];
  return record.factions.map((f) => ({
    land: largest(f.regions, land),
    near: largest(f.regions, near),
  }));
}

/** The share of the people who live in one way. */
export const ways = (kinds: Record<PeopleKind, number>, way: Way): number =>
  PEOPLES.reduce((sum, k) => sum + (wayOf(k) === way ? kinds[k] : 0), 0);

/** The fate of halls, and life beneath others. */
function countHalls(
  record: HistoryRecord,
): Pick<HistoryStats, 'falls' | 'fallen' | 'holders' | 'sieges' | 'deepRoads' | 'hallWars' | 'below'> {
  const { regions, cultures } = record;
  const tally = <K extends string>(keys: readonly K[], all: readonly string[]): Record<K, number> =>
    Object.fromEntries(keys.map((k) => [k, all.filter((x) => x === k).length])) as Record<K, number>;
  const falls = record.halls.flatMap((h) => h.falls);
  const holders = falls.flatMap((f) => f.holders);
  const n = regions.capacity.length;
  const at = (regions.sampleYears.length - 1) * n;
  const now = (log: HistoryRecord['regions']['owner']): Int16Array =>
    new RegionMap(log, n).at(record.endYear, new Int16Array(n));
  const [majority, owner] = [now(regions.culture), now(regions.owner)];
  const [culture, lord] = [now(regions.below.culture), now(regions.below.owner)];
  const all = { hall: 0, bank: 0 };
  const beneath = { hall: 0, bank: 0 };
  const below = { districts: 0, otherLord: 0, noLord: 0 };
  for (let r = 0; r < n; r++) {
    const people = regions.people[at + r];
    if (majority[r] < 0 || people === 0) continue;
    const less = regions.minority[r] >= 0 ? regions.minorityShare[r] / 255 : 0;
    const most = wayOf(cultures[majority[r]].people);
    if (most === 'hall' || most === 'bank') all[most] += people * (1 - less);
    const kind = less > 0 ? wayOf(cultures[regions.minority[r]].people) : undefined;
    if (kind === 'hall' || kind === 'bank') {
      all[kind] += people * less;
      if (kind !== most) beneath[kind] += people * less;
    }
    if (culture[r] < 0) continue;
    below.districts++;
    if (lord[r] < 0) below.noLord++;
    else if (lord[r] !== owner[r]) below.otherLord++;
  }
  return {
    falls: tally(FALL_CAUSES, falls.map((f) => f.cause)),
    fallen: {
      today: falls.filter((f) => f.again < 0).length,
      held: holders.filter((x) => x.to < 0).length,
      again: falls.filter((f) => f.again >= 0).length,
    },
    holders: tally(HALL_BEINGS, holders.map((x) => x.being)),
    sieges: tally(SIEGE_ENDS, record.halls.flatMap((h) => h.sieges.map((x) => x.outcome))),
    deepRoads: record.deepRoads.length,
    hallWars: {
      valley: record.wars.filter((w) => w.over === 'valley').length,
      vein: record.wars.filter((w) => w.over === 'vein').length,
    },
    below: {
      ...below,
      bank: beneath.bank / Math.max(1, all.bank),
      hall: beneath.hall / Math.max(1, all.hall),
      tenancies: record.tenancies.length,
      inForce: record.tenancies.filter((t) => t.to < 0).length,
    },
  };
} // prettier-ignore

/** What was built, and what others made of it. */
function countWorks(
  record: HistoryRecord,
): Pick<HistoryStats, 'works' | 'fleets' | 'ledBy' | 'workShare' | 'labor'> {
  const { events, regions } = record;
  const works = Object.fromEntries(
    WORK_KINDS.map((k) => {
      const all = record.works.filter((w) => w.kind === k);
      return [
        k,
        {
          begun: all.length,
          finished: all.filter((w) => w.finished >= 0).length,
          givenUp: all.filter((w) => w.fate === 'given up').length,
          failed: all.filter((w) => w.fate === 'failed').length,
        },
      ];
    }),
  ) as HistoryStats['works'];
  const led = (ways: boolean): number =>
    record.works
      .filter((w) => w.finished >= 0 && (!ways || w.kind === 'canal' || w.kind === 'causeway'))
      .flatMap((w) => events[w.finishedEvent].led)
      .filter((e) => !events[e].kind.startsWith('work-') && events[e].kind !== 'monument').length;
  const changed = regions.capacity.reduce(
    (n, c, i) => n + (c !== regions.capacityNow[i] ? 1 : 0),
    0,
  );
  return {
    works,
    fleets: {
      lost: events.filter((e) => e.kind === 'fleet-lost').length,
      canals: record.works.filter((w) => w.motive === 'lost fleet').length,
    },
    ledBy: { ways: led(true), works: led(false) },
    workShare: {
      events: events.filter((e) => e.kind.startsWith('work-')).length / events.length,
      regions: changed / regions.capacity.length,
    },
    labor: {
      most: Math.max(0, ...record.works.map((w) => w.hands)),
      dead: record.works.reduce((s, w) => s + w.dead, 0),
    },
  };
}

export function statsOf(record: HistoryRecord, snapshot?: Readonly<HistorySnapshot>): HistoryStats {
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
    kin: kinOf(record),
    races: racesOf(record),
    ...(snapshot ? { whole: wholeness(record, snapshot) } : {}),
    peoples: new Set(record.cultures.map((c) => c.people)).size,
    standing: record.settlements.length - ruins.length,
    cities: record.settlements.filter(
      (s) => sizeOf(settlementPeopleAt(s, record.endYear)) === 'city',
    ).length,
    ...countKinds(record, snapshot),
    caves: {
      used: record.caves.length,
      today: record.caves.filter((c) => c.uses[c.uses.length - 1].to < 0).length,
    },
    ...countHalls(record),
    ...countWorks(record),
    hungry: events.filter((e) => e.kind === 'famine' && e.war !== undefined).length,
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
  if (stats.factions.length < 3 || stats.factions.length > 6)
    flags.push(`${stats.factions.length} factions`);
  for (const kind of PEOPLES)
    if (record.cultures.some((c) => c.people === kind) && stats.kinds[kind] < 0.002)
      flags.push(`there are no ${kind} today`);
  for (const way of ['hall', 'bank'] as const)
    if (ways(stats.kinds, way) > 0 && stats.under[way].share < 0.7)
      flags.push(
        `${Math.round(100 * stats.under[way].share)}% of the ${way} peoples live under the ground`,
      );
  if (ways(stats.kinds, 'hall') > 0.25) flags.push('over a quarter of all people live in halls');
  if (stats.relief && ways(stats.kinds, 'hall') > 0 && stats.relief.hall < 2 * stats.relief.land)
    flags.push('halls lie in the lowlands');
  return stats;
}
