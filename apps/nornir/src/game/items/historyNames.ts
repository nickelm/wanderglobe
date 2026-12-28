/** Names of gear from the history: the places, persons and heirlooms of a people (P-053, P-051). */
import { nameAt, plain } from '../../history/chronicle/prose';
import { lastAt } from '../../history/record/timeline';
import type { HistoryRecord } from '../../history/record/types';
import type { NameSource } from './names';

/** Who somebody must have been for a piece of theirs to be worth more. */
const OWNERS: ReadonlySet<string> = new Set([
  'king', 'queen', 'emperor', 'empress', 'chief', 'commander', 'high priest', 'high priestess', 'speaker',
]); // prettier-ignore

/**
 * The names a people puts on its gear, as the record has them: towns and named battles for a rare
 * piece, those who ruled and led for an epic one, heirlooms for a legendary one. A people that
 * parted from another tells its tales too, where it has few of its own.
 */
export function historyNameSource(record: HistoryRecord, culture: number): NameSource {
  const end = record.endYear;
  const people = record.cultures[culture];
  if (!people) throw new RangeError(`no culture ${culture}`);
  const line = new Set<number>();
  for (let c = culture; c >= 0; c = record.cultures[c].parent) line.add(c);
  /** Their own, or with those of the peoples they came from where these are fewer than eight. */
  const own = <T extends { culture: number }>(all: readonly T[]): T[] => {
    const mine = all.filter((x) => x.culture === culture);
    return mine.length >= 8 ? mine : all.filter((x) => line.has(x.culture));
  };
  const bare = (name: string): string => name.replace(/^The /, 'the ');
  const places = [
    ...new Set(
      own(record.settlements)
        // A hamlet nobody remembers makes no name for a sword.
        .filter((s) => s.peak >= 1000)
        .map((s) => bare(nameAt(record, lastAt(s.names, end)?.name ?? s.names[0].name, end))),
    ),
  ];
  const owners = [
    ...new Set(
      own(record.persons)
        .filter((p) => p.roles.some((x) => OWNERS.has(x.role)))
        .map((p) => nameAt(record, p.name, end)),
    ),
  ];
  /** "carried at the Battle of Kessmoor": a clause, so it opens small. */
  const told = (text: string): string => {
    const s = plain(record, text, end);
    return s.charAt(0).toLowerCase() + s.slice(1);
  };
  const famed = own(record.heirlooms).map(
    (h) => `${nameAt(record, h.name, end)}, ${told(h.because)}`,
  );
  const pieces = own(record.heirlooms).map((h) => nameAt(record, h.name, end));
  const anyone = owners.length > 0 ? owners : [record.names[people.name].text];
  const anywhere = places.length > 0 ? places : anyone;
  return {
    proper: (r) => r.pick(pieces.length > 0 ? pieces : anyone),
    epithet: (r) => `of ${r.pick(anywhere)}`,
    place: (r) => r.pick(anywhere),
    owner: (r) => r.pick(anyone),
    ...(famed.length > 0 ? { famed: (r) => r.pick(famed) } : {}),
  };
}
