/** The record in words: names of the time, sentences with links, and entries of a chronicle. */
import { lastAt } from '../record/timeline';
import type { Cause, EntityKind, EntityRef, HistoryEvent, HistoryRecord } from '../record/types';

/** A piece of a sentence: plain text, or a name that stands for an entity. */
export type Segment = string | { ref: EntityRef; text: string };

export function splitRef(ref: string): [kind: EntityKind, id: number] {
  const slash = ref.indexOf('/');
  return [ref.slice(0, slash) as EntityKind, Number(ref.slice(slash + 1))];
}

/** A name as it was said in a year. */
export function nameAt(record: HistoryRecord, id: number, year: number): string {
  const name = record.names[id];
  if (!name) return '?';
  return lastAt(name.forms, year)?.text ?? name.forms[0]?.text ?? name.text;
}

/** The id of the name an entity bore in a year, −1 where it has none of its own. */
export function nameIdOf(record: HistoryRecord, ref: string, year = record.endYear): number {
  const [kind, id] = splitRef(ref);
  const of = (names: readonly { year: number; name: number }[] | undefined): number =>
    names ? (lastAt(names, year)?.name ?? names[0]?.name ?? -1) : -1;
  switch (kind) {
    case 'settlement':
      return of(record.settlements[id]?.names);
    case 'realm':
      return of(record.realms[id]?.names);
    case 'feature':
      return of(record.features.find((f) => f.feature === id)?.names);
    case 'cave':
      return of(record.caves.find((c) => c.cave === id)?.names);
    case 'culture':
      return record.cultures[id]?.name ?? -1;
    case 'faith':
      return record.faiths[id]?.name ?? -1;
    case 'shard':
      return record.shards[id]?.name ?? -1;
    case 'dynasty':
      return record.dynasties[id]?.name ?? -1;
    case 'person':
      return record.persons[id]?.name ?? -1;
    case 'war':
      return record.wars[id]?.name ?? -1;
    case 'faction':
      return record.factions[id]?.name ?? -1;
    case 'tribe':
      return record.tribes[id]?.name ?? -1;
    case 'trace':
      return record.traces[id]?.name ?? -1;
    case 'work':
      return record.works[id]?.name ?? -1;
    case 'treasure':
      return record.treasures[id]?.name ?? -1;
    case 'event':
      return record.events[id]?.name ?? -1;
    default:
      return -1;
  }
}

/** What to call an entity in a year, with its epithet for a person who has earned one by then. */
export function nameOf(record: HistoryRecord, ref: string, year = record.endYear): string {
  const [kind, id] = splitRef(ref);
  const name = nameIdOf(record, ref, year);
  if (kind === 'person') {
    const p = record.persons[id];
    const said = nameAt(record, name, year);
    if (!p.epithet) return said;
    // Nobody was called the Usurper before they had done it.
    const since = record.events[p.epithet.event].year + (p.epithet.text === 'the Usurper' ? 1 : 0);
    return since <= year ? `${said} ${p.epithet.text}` : said;
  }
  if (name >= 0) return nameAt(record, name, year);
  if (kind === 'region') return placeOf(record, id, year);
  if (kind === 'event') {
    // What was done is told in the names of its own year, however late it is remembered.
    const e = record.events[id];
    return e ? plain(record, e.text, e.year) : '?';
  }
  if (kind === 'treaty') return `the ${record.treaties[id]?.kind ?? 'treaty'}`;
  if (kind === 'deed') return record.deeds[id]?.what ?? '?';
  return '?';
}

/** A region by its largest settlement of the year, or as wild land. */
export function placeOf(record: HistoryRecord, region: number, year: number): string {
  let best = '';
  let most = -1;
  let ruin = '';
  for (const s of settlementsByRegion(record)[region] ?? []) {
    if (s.founded > year) continue;
    const people = lastAt(s.people, year)?.people ?? 0;
    const name = nameAt(record, lastAt(s.names, year)?.name ?? s.names[0].name, year);
    if (lastAt(s.states, year)?.state === 'ruined') ruin ||= name;
    else if (people > most) [best, most] = [name, people];
  }
  return best
    ? `the country of ${best}`
    : ruin
      ? `the country round the ruins of ${ruin}`
      : 'the wilds';
}

const byRegion = new WeakMap<HistoryRecord, HistoryRecord['settlements'][]>();
export function settlementsByRegion(record: HistoryRecord): HistoryRecord['settlements'][] {
  let lists = byRegion.get(record);
  if (!lists) {
    lists = Array.from({ length: record.regions.capacity.length }, () => []);
    for (const s of record.settlements) lists[s.region].push(s);
    byRegion.set(record, lists);
  }
  return lists;
}

/** Splits a sentence at its references in braces and names each as of `year`. */
export function segments(record: HistoryRecord, text: string, year: number): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const m of text.matchAll(/\{([a-z]+\/\d+)\}/g)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    const ref = m[1] as EntityRef;
    let name = nameOf(record, ref, year);
    // "the {faith/3}" of a faith called "the Quiet Road" says "the" once.
    const before = out[out.length - 1];
    if (typeof before === 'string' && /\bthe $/i.test(before) && name.startsWith('the '))
      name = name.slice(4);
    out.push({ ref, text: name });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push(text.slice(at));
  // A sentence that opens with a name opens with a capital: "The Kingdom of …".
  const first = out[0];
  if (typeof first === 'string') out[0] = capital(first);
  else if (first) out[0] = { ref: first.ref, text: capital(first.text) };
  return out;
}

export const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

export function plain(record: HistoryRecord, text: string, year: number): string {
  return segments(record, text, year)
    .map((s) => (typeof s === 'string' ? s : s.text))
    .join('');
}

/** An event's causes as sentences: "because a claim was left open: …". */
export function causeText(record: HistoryRecord, cause: Cause): string {
  if ('fact' in cause) return cause.fact;
  const e = record.events[cause.event];
  return `${cause.how} ({event/${e.id}}, ${e.year})`;
}

/** "In 1203, …" with the sentence plain. */
export function eventLine(record: HistoryRecord, e: HistoryEvent): string {
  return `${e.year}: ${plain(record, e.text, e.year)}.`;
}

const SMALL = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
/** "2,400". */
export const thousands = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ',');

/** "one district", "three districts", "42 districts". */
export function counted(n: number, one: string, many = `${one}s`): string {
  return `${SMALL[n] ?? thousands(n)} ${n === 1 ? one : many}`;
}
