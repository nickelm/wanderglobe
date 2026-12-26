/**
 * What phase 3 asks of the history of any world (P-031, WP-3.2), as named criteria that pass or fail.
 * `checkRecord` says whether a record is sound; these say whether it is the history we want.
 */
import { PEOPLES } from '../record/types';
import type { HistoryRecord } from '../record/types';
import { driftOf } from './drift';
import type { HistoryStats } from './stats';

export const CRITERIA = [
  'sound',
  'factions',
  'shares',
  'crisis',
  'drift',
  'dynasties',
  'peoples',
] as const;
export type Criterion = (typeof CRITERIA)[number];

export interface Verdict {
  passes: boolean;
  /** What was found, in a few words; for a failure, what is wrong. */
  found: string;
}

/** Least share of the people a faction has (P-031.1), and a people that counts as alive. */
const LEAST = { faction: 0.15, people: 0.002 } as const;

const percent = (x: number): string => `${(100 * x).toFixed(1)}%`;

/** Judges a history by each criterion; `wrong` is what `checkRecord` said of it. */
export function judgeWorld(
  record: HistoryRecord,
  stats: HistoryStats,
  wrong: readonly string[],
): Record<Criterion, Verdict> {
  const drifts = driftOf(record);
  const against = drifts.filter((d) => !(d.by > 0));
  const least = Math.min(...stats.factions);
  const nameless = unnamedRulers(record);
  const lines = record.dynasties.filter((d) => rulersOf(record, d.id).size > 1).length;
  const gone = PEOPLES.filter((k) => stats.kinds[k] < LEAST.people);
  return {
    sound: { passes: wrong.length === 0, found: wrong.length === 0 ? '0 wrong' : wrong.join('; ') },
    factions: {
      passes: stats.factions.length >= 3 && stats.factions.length <= 5,
      found: String(stats.factions.length),
    },
    shares: {
      passes: stats.factions.length > 0 && least >= LEAST.faction,
      found: `least ${percent(least)}`,
    },
    crisis: {
      passes: stats.schisms + stats.collapses > 0,
      found: `${stats.schisms} schisms, ${stats.collapses} collapses`,
    },
    drift: {
      passes: drifts.length > 0 && against.length === 0,
      found: [
        `${drifts.length - against.length} of ${drifts.length}`,
        ...against.map((d) => `${d.aspect} ${d.by.toFixed(3)} in ${d.age} years`),
      ].join('; '),
    },
    dynasties: {
      passes: lines > 0 && nameless === 0,
      found: `${lines} of two rulers and more${nameless > 0 ? `; ${nameless} without a name` : ''}`,
    },
    peoples: {
      passes: gone.length === 0,
      found: gone.length === 0 ? 'all five' : `no ${gone.join(', ')}`,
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
