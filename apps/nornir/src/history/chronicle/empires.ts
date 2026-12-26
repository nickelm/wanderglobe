/**
 * The arc of a world's empires as a page of Markdown (P-031.2): how each rose, when it was greatest,
 * how and why it fell, and the houses that ruled it. Everything is read from the record.
 */
import type { EntityRef, HistoryEvent, HistoryRecord, Realm } from '../record/types';
import { counted, eventLine, nameOf, plain, thousands } from './prose';

export interface EmpireArc {
  realm: number;
  born: number;
  /** The event that proclaimed it an empire. */
  proclaimed: HistoryEvent;
  /** When it held most, how many districts, and how many people lived there. */
  peak: { year: number; regions: number; people: number };
  /** −1 while it stands. */
  died: number;
  /** Its houses in order: how many of each ruled, and from when to when (−1 while they do). */
  houses: { dynasty: number; rulers: number; from: number; to: number }[];
}

/** Every realm that was ever proclaimed an empire, in the order they were. */
export function empiresOf(record: HistoryRecord): EmpireArc[] {
  const seen = new Set<number>();
  const out: EmpireArc[] = [];
  for (const e of record.events) {
    if (e.kind !== 'empire-proclaimed') continue;
    const id = Number(e.who.find((w) => w.role === 'realm')!.ref.split('/')[1]);
    if (seen.has(id)) continue;
    seen.add(id);
    const realm = record.realms[id];
    const top = realm.samples.reduce(
      (a, b) => (b.regions > a.regions ? b : a),
      realm.samples[0] ?? { year: e.year, regions: realm.peakRegions, people: 0 },
    );
    out.push({
      realm: id,
      born: realm.born,
      proclaimed: e,
      peak: { year: top.year, regions: top.regions, people: top.people },
      died: realm.died,
      houses: housesOf(record, realm),
    });
  }
  return out;
}

function housesOf(record: HistoryRecord, realm: Realm): EmpireArc['houses'] {
  const out: EmpireArc['houses'] = [];
  for (const { person, from, to } of realm.rulers) {
    const { dynasty } = record.persons[person];
    const last = out.at(-1);
    if (last && last.dynasty === dynasty) {
      last.rulers++;
      last.to = to;
    } else out.push({ dynasty, rulers: 1, from, to });
  }
  return out;
}

const BARS = '▁▂▃▄▅▆▇█';

/** The districts it held, a bar for each century from its birth to its end. */
function arcOf(record: HistoryRecord, realm: Realm): string {
  const end = realm.died < 0 ? record.endYear : realm.died;
  const most = Math.max(1, ...realm.samples.map((s) => s.regions));
  let out = '';
  for (let year = realm.born; year < end; year += 100) {
    const here = realm.samples.filter((s) => s.year >= year && s.year < year + 100);
    const held = Math.max(0, ...here.map((s) => s.regions));
    out += held === 0 ? '·' : BARS[Math.min(7, Math.floor((8 * held) / most))];
  }
  return out;
}

/** The causes of an event, one a line. */
function causes(record: HistoryRecord, e: HistoryEvent): string[] {
  return e.because.map((c) =>
    'fact' in c
      ? `  - because ${plain(record, c.fact, e.year)}`
      : `  - because ${plain(record, c.how, e.year)} (${record.events[c.event].year})`,
  );
}

/** What tells of a rise or a fall between two events: the weightiest that name the realm. */
const TELLS = new Set<HistoryEvent['kind']>([
  'conquest',
  'war-ends',
  'realm-joins',
  'realm-secedes',
  'submission',
  'usurpation',
  'dynasty-ends',
  'revolt',
  'plague',
  'corruption',
  'capital-moved',
  'schism',
]);

/** The page for one world. */
export function empireReport(record: HistoryRecord): string {
  const arcs = empiresOf(record);
  const of = new Map<EntityRef, HistoryEvent[]>();
  for (const e of record.events)
    if (TELLS.has(e.kind))
      for (const ref of new Set([...e.who.map((w) => w.ref), ...e.effects.map((x) => x.ref)]))
        if (ref.startsWith('realm/')) of.set(ref, [...(of.get(ref) ?? []), e]);
  const standing = arcs.filter((a) => a.died < 0);
  const lines = [
    `# The empires of world ${record.seed}`,
    '',
    arcs.length === 0
      ? 'No realm of this world was ever called an empire.'
      : `${counted(arcs.length, 'realm').replace(/^./, (c) => c.toUpperCase())} became ${arcs.length === 1 ? 'an empire' : 'empires'} in ${thousands(record.endYear)} years; ${standing.length === 1 ? 'one stands' : counted(standing.length, 'of them stands', 'of them stand')} today. A bar is a century from the realm's birth, by the districts it held.`,
  ];
  if (arcs.length === 0) return `${lines.join('\n')}\n`;
  lines.push(
    '',
    '| Empire | Born | Proclaimed | Greatest | Districts | People then | Ended | Rulers | Arc |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const a of arcs) {
    const realm = record.realms[a.realm];
    lines.push(
      `| ${nameOf(record, `realm/${a.realm}`, a.peak.year)} | ${a.born} | ${a.proclaimed.year} | ${a.peak.year} | ${a.peak.regions} | ${thousands(a.peak.people)} | ${a.died < 0 ? 'stands' : a.died} | ${realm.rulers.length} | ${arcOf(record, realm)} |`,
    );
  }
  for (const a of arcs) {
    const ref: EntityRef = `realm/${a.realm}`;
    const realm = record.realms[a.realm];
    const end = a.died < 0 ? record.endYear : a.died;
    const told = (from: number, to: number, most: number): string[] =>
      (of.get(ref) ?? [])
        .filter((e) => e.year > from && e.year <= to && e.id !== realm.endEvent)
        .sort((x, y) => y.weight - x.weight || x.id - y.id)
        .slice(0, most)
        .sort((x, y) => x.id - y.id)
        .map((e) => `- ${eventLine(record, e)}`);
    lines.push('', `## ${nameOf(record, ref, Math.max(a.peak.year, a.proclaimed.year))}`, '');
    const born = record.events[realm.bornEvent];
    lines.push('**Rise.**', '', `- ${eventLine(record, born)}`);
    lines.push(...told(a.born, a.proclaimed.year, 3));
    lines.push(`- ${eventLine(record, a.proclaimed)}`, ...causes(record, a.proclaimed));
    lines.push(
      '',
      `**Peak.** ${a.peak.year}: ${counted(a.peak.regions, 'district')} and ${thousands(a.peak.people)} people.`,
      '',
    );
    const last = record.events[realm.endEvent];
    const now = realm.samples.at(-1);
    lines.push(a.died < 0 ? '**Since then.**' : '**Fall.**', '');
    lines.push(...told(Math.max(a.proclaimed.year, a.peak.year), end, 5));
    if (a.died < 0)
      lines.push(
        `- It stands today${now ? `, with ${counted(now.regions, 'district')} and ${thousands(now.people)} people` : ''}.`,
      );
    else {
      lines.push(`- ${eventLine(record, last)}`, ...causes(record, last));
      const heirs = last.led
        .map((id) => record.events[id])
        .filter((e) => e.kind === 'realm-founded' && e.year - last.year <= 25)
        .flatMap((e) => e.effects.filter((x) => x.what === 'founded').map((x) => x.ref));
      if (heirs.length > 0)
        lines.push(
          `- Out of it came ${[...new Set(heirs)].map((r) => nameOf(record, r, last.year + 25)).join(', ')}.`,
        );
    }
    lines.push('', '**Houses.**', '');
    for (const h of a.houses)
      lines.push(
        `- ${h.dynasty < 0 ? 'Rulers of no house' : nameOf(record, `dynasty/${h.dynasty}`)}: ${counted(h.rulers, 'ruler')}, ${h.from} to ${h.to < 0 ? 'today' : h.to}, the first ${nameOf(record, `person/${realm.rulers.find((x) => x.from === h.from && record.persons[x.person].dynasty === h.dynasty)!.person}`, h.from)}`,
      );
  }
  return `${lines.join('\n')}\n`;
}
