/**
 * What phase 3 asks of the history of any world (P-031, WP-3.2), as named criteria that pass or fail.
 * `checkRecord` says whether a record is sound; these say whether it is the history we want.
 */
import { BASES, PALETTE_OF, PEOPLES } from '../record/kinds';
import type { HistoryRecord } from '../record/types';
import type { Lives } from './lives';
import type { HistoryStats } from './stats';

export const CRITERIA = [
  'sound',
  'realms',
  'shares',
  'kin',
  'races',
  'whole',
  'crisis',
  'dynasties',
  'peoples',
  'schools',
  'hybrids',
  'homes',
  'towns',
  'ruins',
  'villas',
  'sayings',
] as const;
export type Criterion = (typeof CRITERIA)[number];

export interface Verdict {
  passes: boolean;
  /** What was found, in a few words; for a failure, what is wrong. */
  found: string;
}

/**
 * Least share of the people a realm has (P-073); of a realm's that speak as its own peoples do, that
 * are of its native races, and that hang together; of a guest race that counts as living there
 * (P-075); and of a people that counts as alive.
 */
const LEAST = {
  realm: 0.2,
  kin: 0.8,
  native: 0.5,
  guest: 0.01,
  whole: 0.8,
  starts: 3,
  people: 0.002,
  school: 0.8,
  start: 0.5,
  /** Events of its own the median settlement has, and nine of ten have (WP-3.17). */
  events: 6,
  few: 4,
  /** Of the ruins: with a trail of three steps, and ended by an army (WP-3.13). */
  trails: 0.5,
  violent: 1 / 6,
  /** Of the villas: within a day's ride of the capital. */
  villas: 0.9,
  /** Different sentences in the median hundred events. */
  sayings: 80,
} as const;
/** Most of the people a realm has. */
const MOST = 0.4;
/** Most of the people who may live under three strong schools and more: past it no land has its own magic. */
const CROWDED = 0.1;

const percent = (x: number): string => `${(100 * x).toFixed(1)}%`;

/** Judges a history by each criterion; `wrong` is what `checkRecord` said of it. */
export function judgeWorld(
  record: HistoryRecord,
  stats: HistoryStats,
  wrong: readonly string[],
  lives: Lives,
): Record<Criterion, Verdict> {
  const realms = record.factions.filter((f) => f.base !== null);
  const astray = realms.filter(
    (f) => record.languages[record.names[f.name].language]?.palette !== PALETTE_OF[f.base!],
  );
  const kin = realms.map((f) => stats.kin[f.id]);
  const races = realms.map((f) => stats.races[f.id]);
  const guests = (x: (typeof races)[number]): [string, number][] =>
    Object.entries(x.guests).filter(([, share]) => share >= LEAST.guest);
  const whole = realms.map((f) => stats.whole?.[f.id] ?? { land: 1, near: 1 });
  const nameless = unnamedRulers(record);
  const lines = record.dynasties.filter((d) => rulersOf(record, d.id).size > 1).length;
  const known = PEOPLES.filter((k) => record.cultures.some((c) => c.people === k));
  const gone = known.filter((k) => stats.kinds[k] < LEAST.people);
  const weakest = Math.min(
    ...record.schools.flatMap((x) => x.home.map((i) => x.strength[i] / 255)),
  );
  const under = underSchools(record);
  const homeless = realms.filter(
    (f) => !f.sanctuary || f.starts.length < LEAST.starts || !(f.starts[0].score >= LEAST.start),
  );
  return {
    sound: { passes: wrong.length === 0, found: wrong.length === 0 ? '0 wrong' : wrong.join('; ') },
    realms: {
      passes:
        realms.length === BASES.length &&
        BASES.every((b) => realms.some((f) => f.base === b)) &&
        astray.length === 0,
      found: [
        realms.map((f) => f.base).join(', '),
        ...astray.map((f) => `${f.base} with a foreign name`),
        `${record.factions.length - realms.length} neutral`,
      ].join('; '),
    },
    shares: {
      passes: realms.length > 0 && realms.every((f) => f.share >= LEAST.realm && f.share <= MOST),
      found: record.factions
        .map((f) => (f.base ? percent(f.share) : `(${percent(f.share)})`))
        .join(' '),
    },
    kin: {
      passes: kin.every((x) => x >= LEAST.kin),
      found: kin.map(percent).join(' '),
    },
    races: {
      passes: races.every((x) => x.native >= LEAST.native && guests(x).length > 0),
      found: races
        .map((x) => `${percent(x.native)} native, ${guests(x).map(([k, v]) => `${k} ${percent(v)}`).join(' ') || 'no guests'}`)
        .join('; '),
    }, // prettier-ignore
    whole: {
      passes: whole.every((x) => x.near >= LEAST.whole),
      found: `${whole.map((x) => percent(x.near)).join(' ')}; by land alone ${whole.map((x) => percent(x.land)).join(' ')}`,
    },
    crisis: {
      passes: stats.schisms + stats.collapses > 0,
      found: `${stats.schisms} schisms, ${stats.collapses} collapses`,
    },
    dynasties: {
      passes: lines > 0 && nameless === 0,
      found: `${lines} of two rulers and more${nameless > 0 ? `; ${nameless} without a name` : ''}`,
    },
    peoples: {
      passes: gone.length === 0,
      found: gone.length === 0 ? `all ${known.length}` : `no ${gone.join(', ')}`,
    },
    schools: {
      passes: weakest >= LEAST.school - 1 / 255 && under.three <= CROWDED,
      found: `at home at least ${weakest.toFixed(2)}; under one ${percent(under.one)}, two ${percent(under.two)}, more ${percent(under.three)}`,
    },
    hybrids: {
      passes: record.hybrids.some((x) => x.people > 0),
      found: record.hybrids.map((x) => x.kind).join(', ') || 'none',
    },
    homes: {
      passes: homeless.length === 0,
      found: realms
        .map(
          (f) =>
            `${f.starts.map((x) => x.score.toFixed(2)).join(' ') || 'no start'}${f.sanctuary ? '' : ', no sanctuary'}`,
        )
        .join('; '),
    },
    towns: {
      passes: lives.events.median >= LEAST.events && lives.events.most >= LEAST.few,
      found: `${lives.events.median} events, nine of ten ${lives.events.most}`,
    },
    ruins: {
      passes: lives.trails >= LEAST.trails && lives.violent >= LEAST.violent,
      found: `${percent(lives.trails)} with a trail, ${percent(lives.violent)} by arms`,
    },
    villas: {
      passes: lives.villas.near >= LEAST.villas,
      found: `${lives.villas.count}, ${percent(lives.villas.near)} near`,
    },
    sayings: {
      passes: lives.sayings.median >= LEAST.sayings,
      found: `${lives.sayings.median} in 100, nine of ten ${lives.sayings.most}`,
    },
  };
}

/** Everyone of a dynasty who ruled a realm. */
export function rulersOf(record: HistoryRecord, dynasty: number): Set<number> {
  return new Set(
    record.dynasties[dynasty].realms.flatMap((r) =>
      record.realms[r].rulers
        .map((x) => x.person)
        .filter((p) => record.persons[p]?.dynasty === dynasty),
    ),
  );
}

/** Dynasties and rulers whose name is missing or empty. */
function unnamedRulers(record: HistoryRecord): number {
  const named = (id: number | undefined): boolean =>
    id !== undefined && (record.names[id]?.text ?? '') !== '';
  const rulers = new Set(record.realms.flatMap((r) => r.rulers.map((x) => x.person)));
  return (
    record.dynasties.filter((d) => !named(d.name)).length +
    [...rulers].filter((p) => !named(record.persons[p]?.name)).length
  );
}

/** The shares of the people of today who live under one, two and three or more schools over a half. */
export function underSchools(record: HistoryRecord): { one: number; two: number; three: number } {
  const n = record.regions.capacity.length;
  const people = record.regions.people.subarray(record.regions.people.length - n);
  const of = [0, 0, 0, 0];
  let all = 0;
  people.forEach((p, i) => {
    of[Math.min(3, record.schools.filter((x) => x.strength[i] > 127).length)] += p;
    all += p;
  });
  return { one: of[1] / all, two: of[2] / all, three: of[3] / all };
}
