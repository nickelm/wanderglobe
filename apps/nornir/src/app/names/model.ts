/** What the names' viewer and its headless twin show of a record (P-053, Section 6). No page here. */
import { nameAt, plain } from '../../history/chronicle/prose';
import type { HistoryRecord } from '../../history/record/types';
import { concept } from '../../naming/concepts';
import type { ConceptId, Language, LanguageId, Name, NameType } from '../../naming/types';

/** The languages as a tree is read: each with her daughters under her, by the year they parted. */
export function treeOf(record: HistoryRecord): { language: Language; depth: number }[] {
  const out: { language: Language; depth: number }[] = [];
  const put = (language: Language, depth: number): void => {
    out.push({ language, depth });
    record.languages
      .filter((l) => l.parent === language.id)
      .sort((a, b) => a.born - b.born || a.id - b.id)
      .forEach((l) => put(l, depth + 1));
  };
  record.languages
    .filter((l) => l.parent < 0)
    .sort((a, b) => a.ring - b.ring || a.id - b.id)
    .forEach((l) => put(l, 0));
  return out;
}

/** The laws a language had for herself: those after she parted from her mother. */
export const ownLaws = (l: Language): Language['laws'] =>
  l.parent < 0 ? l.laws : l.laws.filter((x) => x.year > l.born);

export interface Step {
  year: number;
  text: string;
  language: LanguageId;
  /** The law that made it; empty for the first, and where speakers took another word. */
  law: string;
}

/** A word from the first ancestor down to a language, with what changed it each time. */
export function follow(record: HistoryRecord, word: ConceptId, language: LanguageId): Step[] {
  const line: Language[] = [];
  for (let l = record.languages[language]; l; l = record.languages[l.parent]) line.unshift(l);
  const out: Step[] = [];
  line.forEach((l, i) => {
    const until = line[i + 1]?.born ?? Infinity;
    const { forms } = record.lexicons[l.id].words.find((w) => w.concept === word)!;
    for (const f of forms) {
      // What the mother said after they parted is none of the daughter's.
      if (f.year > until || out.at(-1)?.text === f.text) continue;
      const law =
        out.length === 0 || f.anew ? '' : (l.laws.find((x) => x.year === f.year)?.text ?? '');
      out.push({ year: f.year, text: f.text, language: l.id, law });
    }
  });
  return out;
}

export const wordNow = (record: HistoryRecord, word: ConceptId, language: LanguageId): string =>
  record.lexicons[language].words.find((w) => w.concept === word)!.forms.at(-1)!.text;

export const conceptsOf = (record: HistoryRecord): { id: ConceptId; noun: string }[] =>
  record.lexicons[0].words
    .map((w) => ({ id: w.concept, noun: concept(w.concept).noun }))
    .sort((a, b) => a.noun.localeCompare(b.noun, 'en'));

/** The letters a language is written in, and the letter pairs that stand for one sound. */
export function lettersOf(record: HistoryRecord, language: LanguageId): string[] {
  const seen = new Set<string>();
  for (const w of record.lexicons[language].words)
    for (const c of w.forms
      .at(-1)!
      .text.toLowerCase()
      .match(/[kgtspcz]h|[a-z]/g) ?? [])
      seen.add(c);
  return [...seen].sort();
}

/** Types in the order a reader would ask for them, those a language has names of. */
const TYPES: readonly NameType[] = [
  'settlement', 'person', 'river', 'lake', 'sea', 'mountain', 'land', 'wood', 'cave', 'ruin', 'monument',
  'dynasty', 'realm', 'people', 'faith', 'god', 'shard', 'magic', 'heirloom', 'faction', 'war', 'battle',
  'plague', 'age',
]; // prettier-ignore
export function typesOf(record: HistoryRecord, language: LanguageId): [NameType, number][] {
  const n = new Map<NameType, number>();
  for (const x of record.names)
    if (x.language === language) n.set(x.type, (n.get(x.type) ?? 0) + 1);
  return TYPES.filter((t) => n.has(t)).map((t) => [t, n.get(t)!]);
}

/** Up to `count` names of a language and type, spread over the years; `page` gives others. */
export function sampleOf(
  record: HistoryRecord,
  language: LanguageId,
  type: NameType,
  count = 50,
  page = 0,
): Name[] {
  const all = record.names.filter((n) => n.language === language && n.type === type);
  const step = Math.max(1, Math.floor(all.length / count));
  const from = page % step;
  return all.filter((_, i) => i % step === from).slice(0, count);
}

/** Names that hold what was typed, those that begin with it first. */
export function findNames(record: HistoryRecord, text: string, limit = 30): Name[] {
  const q = text.trim().toLowerCase();
  if (q === '') return [];
  const at = (n: Name): number => {
    const bare = n.text.toLowerCase().replace(/^the /, '');
    return bare === q ? 0 : bare.startsWith(q) ? 1 : bare.includes(q) ? 2 : 3;
  };
  return record.names
    .map((n) => [at(n), n] as const)
    .filter(([k]) => k < 3)
    .sort(([a, x], [b, y]) => a - b || x.id - y.id)
    .slice(0, limit)
    .map(([, n]) => n);
}

/** Everything the record knows of a name, as lines of a label and a text. */
export function storyOf(record: HistoryRecord, n: Name): [label: string, text: string][] {
  const language = record.languages[n.language];
  const why =
    'event' in n.reason
      ? `${record.events[n.reason.event].year}: ${plain(record, record.events[n.reason.event].text, record.events[n.reason.event].year)}`
      : plain(record, n.reason.fact, n.year);
  const roots = n.morphemes.map(
    (m) =>
      `${m.form} “${concept(m.concept).noun}”` +
      (m.language === n.language ? '' : ` (${record.languages[m.language].label})`),
  );
  const from = n.from && nameAt(record, n.from.name, n.year);
  const lines: [string, string | false | undefined][] = [
    ['Means', `${n.translation} (${n.gloss})`],
    ['In', `${language.label}, given in ${n.year}`],
    ['Native form', n.native !== n.text && n.native],
    ['Roots', roots.join(', ')],
    ['Why', why],
    ['Before', from && `${from}, ${n.from!.how}`],
    ['Worn', n.forms.length > 1 && n.forms.map((f) => `${f.text} ${f.year}`).join(', ')],
    ['Drawn', `by the pattern “${n.pattern}”, after ${n.attempt} refused`],
  ];
  return lines.filter((x): x is [string, string] => Boolean(x[1]));
}

/** What each list and rule refused, by language, the busiest reasons first. */
export function refusals(record: HistoryRecord): { why: string[]; total: Map<string, number> } {
  const total = new Map<string, number>();
  for (const l of record.lexicons)
    for (const [why, n] of Object.entries(l.refused)) total.set(why, (total.get(why) ?? 0) + n);
  return { why: [...total.keys()].sort((a, b) => total.get(b)! - total.get(a)!), total };
}
