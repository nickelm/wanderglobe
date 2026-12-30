/**
 * The naming service (P-053, Section 5): it holds a history's languages and the names coined in them,
 * and lets both change with the years. Every draw comes from a stream of its language and entity, so
 * what one entity is called depends on others only through its scope: the names already there refuse
 * a text they hold and, for a village's first draws, one a letter away. Whoever asks first wins.
 *
 * A request may be dated before the clock. It is answered with the language of its year, and the
 * name then wears as it would have.
 */
import { rng, type Rng, type WorldSeed } from '@nickelm/wanderglobe/core';
import {
  affixable,
  canModify,
  concept,
  CONCEPTS,
  goTogether,
  HEADS,
  leadsPerson,
  mayWish,
  NEUTRAL_HEADS,
  NEUTRAL_MODIFIERS,
  PERSON_CONCEPTS,
  PERSON_HEADS,
  suits,
} from './concepts';
import type { ConceptId } from './conceptIds';
import {
  affixed,
  compoundOf,
  mishear,
  morpheme,
  ownedBy,
  personOf,
  single,
  uses,
  type Draft,
  type Tree,
} from './drafts';
import { again, flat, glossTemplate, lower, title, translateCompound, type Slot } from './english';
import { fold, morphemeRefusal, nativeRefusal } from './filter';
import { Tongue, weighted, type AffixRole } from './language';
import { applyLaw, LAWS, type Law } from './laws';
import {
  capital,
  clip,
  knotted,
  MAX_LETTERS,
  MAX_SYLLABLES,
  MIN_LETTERS,
  sayable,
  syllables,
  tidy,
} from './sounds';
import type {
  CoinRequest,
  ComposeRequest,
  Language,
  LanguageId,
  Lexicon,
  Morpheme,
  Name,
  NameId,
  NameType,
  NamingReport,
  NamingService,
  PaletteId,
  SoundLaw,
  TakeoverRequest,
} from './types';

type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Drawable = readonly (readonly [ConceptId, number])[];

interface Entry {
  name: Mutable<Name>;
  words: string[];
  /** The words from each year they changed in. */
  steps: { year: number; words: string[] }[];
  main: number;
  tree: Tree;
  scope: string | null;
  english: boolean;
  /** Whether the name still changes with its language. */
  worn: boolean;
  /** For a composed name, the first name in it. */
  first: NameId;
  /** Added to tell the name from another: "Lower". */
  qualifier?: ConceptId;
}

interface Scope {
  texts: Map<string, NameId>;
  /** Village names and the same with one letter left out. */
  near: Map<string, number>;
}

/** Draws before a name takes a second modifier more freely, before it always does, and in all. */
const PATIENCE = 6;
const CROWDED = 20;
const LAST_DRAW = 80;

const SAMPLES: readonly ConceptId[] = [
  'river', 'stone', 'old', 'new', 'forest', 'mountain', 'sea', 'king', 'wolf', 'fire', 'home', 'ford',
]; // prettier-ignore
/** What a people may call its own speech. */
const LABELS: readonly ConceptId[] = [
  'people', 'home', 'free', 'river', 'hill', 'sea', 'stone', 'song', 'oak', 'star', 'horse', 'field',
  'clan', 'first', 'wind', 'dawn', 'friend', 'wolf',
]; // prettier-ignore
const PLACES: ReadonlySet<NameType> = new Set([
  'settlement', 'river', 'lake', 'sea', 'mountain', 'land', 'wood', 'cave', 'ruin', 'monument',
]); // prettier-ignore
const VILLAGE_LIKE: ReadonlySet<NameType> = new Set(['settlement', 'ruin']);
/** Qualifiers one name's license denies another: no Upper village where the land is low. */
const OPPOSITE: Partial<Record<ConceptId, ConceptId>> = {
  high: 'low', low: 'high', old: 'new', new: 'old', great: 'little', little: 'great', dry: 'wet', wet: 'dry',
  cold: 'warm', warm: 'cold', broad: 'narrow', narrow: 'broad', dark: 'bright', bright: 'dark',
}; // prettier-ignore
/** What anybody may call a thing of theirs, for a scope that has used up all else. */
const PRAISE: Drawable = [
  ['fair', 1], ['quiet', 1], ['beloved', 1], ['hidden', 1], ['bright', 1], ['golden', 1], ['free', 1],
  ['holy', 1], ['brave', 1], ['wise', 1], ['strong', 1], ['faithful', 1], ['swift', 1],
]; // prettier-ignore
const LAW_OF: ReadonlyMap<string, Law> = new Map(LAWS.map((l) => [l.id, l]));
const ONE_OF: Partial<Record<NameType, number>> = {
  river: 0.35, lake: 0.2, sea: 0.25, mountain: 0.12, land: 0.1, wood: 0.12, cave: 0.12, settlement: 0.03, ruin: 0.03,
}; // prettier-ignore
/** Types that take a trait and the language's own suffix. */
const AFFIXED: Partial<Record<NameType, AffixRole>> = {
  settlement: 'place', ruin: 'place', land: 'place', wood: 'place', mountain: 'place',
  realm: 'place', river: 'water', lake: 'water', sea: 'water', people: 'people', dynasty: 'dynasty',
}; // prettier-ignore

const NOTHING: ReadonlySet<ConceptId> = new Set();

export class Naming implements NamingService {
  readonly names: Mutable<Name>[] = [];
  readonly languages: Mutable<Language>[] = [];
  readonly tongues: Tongue[] = [];
  private readonly entries: Entry[] = [];
  /** Per language, the names that still change. */
  private living: NameId[][] = [];
  private readonly scopes = new Map<string, Scope>();
  private readonly root: Rng;
  /** The year of the next sound law anywhere, so that a year without one costs nothing. */
  private nextLaw = Infinity;
  /** The latest year any call has named. */
  private clock = -Infinity;

  constructor(seed: WorldSeed) {
    this.root = rng(seed, 'naming');
  }

  // ---- Languages ----

  found(o: { key: string; palette: PaletteId; ring: number; year: number }): LanguageId {
    this.advance(o.year);
    const stream = this.root.fork(`language/${this.fresh(o.key)}`);
    return this.enter(
      new Tongue(this.tongues.length, o.key, stream, o.palette, o.ring, null, o.year),
    );
  }

  split(parent: LanguageId, o: { key: string; year: number }): LanguageId {
    this.advance(o.year);
    const p = this.spoken(parent, o.year);
    const stream = this.root.fork(`language/${this.fresh(o.key)}`);
    return this.enter(
      new Tongue(this.tongues.length, o.key, stream, p.palette.id, p.ring, p, o.year),
    );
  }

  /** A key seeds a language's words and names, so no two may share one. */
  private fresh(key: string): string {
    if (this.tongues.some((t) => t.key === key)) throw new RangeError(`Two languages keyed ${key}`);
    return key;
  }

  private enter(t: Tongue): LanguageId {
    this.tongues.push(t);
    this.living.push([]);
    t.label = this.labelOf(t);
    this.languages.push({
      id: t.id,
      label: t.label,
      palette: t.palette.id,
      ring: t.ring,
      parent: t.parent?.id ?? -1,
      family: t.family.id,
      born: t.born,
      died: -1,
      laws: [],
      samples: [],
    });
    this.show(t);
    this.nextLaw = Math.min(this.nextLaw, t.nextLaw);
    // One founded in the past has laws to catch up with.
    this.advance(this.clock);
    return t.id;
  }

  private labelOf(t: Tongue): string {
    const taken = new Set(this.tongues.map((x) => fold(x.label.toLowerCase())));
    const r = t.rng.fork('label');
    const left = [...LABELS];
    let last = capital(t.spell(t.free[0]));
    while (left.length > 0) {
      const id = left.splice(r.int(left.length), 1)[0];
      for (const phon of [
        t.attach(t.free[concept(id).index], t.affixes.people[0]),
        t.free[concept(id).index],
      ]) {
        const word = t.spell(phon);
        if (word.length < 4 || word.length > 9 || !sayable(phon, t.palette.seams.stops)) continue;
        if (nativeRefusal(word, t.palette.id) !== null) continue;
        last = capital(word);
        if (!taken.has(fold(word))) return last;
      }
    }
    return last;
  }

  /** Copies what a caller may see of a language out of the working one. */
  private show(t: Tongue): void {
    const l = this.languages[t.id];
    l.died = t.died;
    l.laws = t.laws.map((x): SoundLaw => ({ year: x.year, text: x.text }));
    l.samples = SAMPLES.map((id) => [id, t.spell(t.free[concept(id).index])] as const);
  }

  private tongue(id: LanguageId): Tongue {
    const t = this.tongues[id];
    if (t === undefined) throw new RangeError(`No language ${id}`);
    return t;
  }

  /** A language that still had speakers in a year. */
  private spoken(id: LanguageId, year: number): Tongue {
    const t = this.tongue(id);
    if (t.died >= 0 && year > t.died) {
      throw new RangeError(`${t.label} died in ${t.died}: it gives no names in ${year}`);
    }
    return t;
  }

  advance(year: number): void {
    this.clock = Math.max(this.clock, year);
    while (this.nextLaw <= year) {
      // The laws of all languages act in the order of their years.
      const t = this.tongues.find((x) => x.died < 0 && x.nextLaw === this.nextLaw);
      if (t !== undefined) {
        const at = t.nextLaw;
        const law = t.change();
        if (law !== null) {
          this.wear(t, law, at);
          this.show(t);
        }
      }
      this.nextLaw = Infinity;
      for (const x of this.tongues) {
        if (x.died < 0) this.nextLaw = Math.min(this.nextLaw, x.nextLaw);
      }
    }
  }

  die(language: LanguageId, year: number): void {
    this.advance(year);
    const t = this.tongue(language);
    if (t.died >= 0) return;
    t.died = year;
    if (t.laws.some((l) => l.year > year)) {
      for (const id of this.living[language]) this.stop(this.entries[id], year);
      t.rewind(year);
    }
    this.living[language] = [];
    this.show(t);
  }

  distance(a: LanguageId, b: LanguageId): number {
    if (a === b) return 0;
    const x = this.tongue(a);
    const y = this.tongue(b);
    if (x.family !== y.family) return x.palette.id === y.palette.id ? 0.85 : 1;
    let same = 0;
    while (
      same < x.laws.length &&
      same < y.laws.length &&
      x.laws[same].id === y.laws[same].id &&
      x.laws[same].year === y.laws[same].year
    ) {
      same++;
    }
    const apart = x.laws.length + y.laws.length - 2 * same;
    // 0.04 at the parting, 0.3 after four laws, and never so far as a stranger.
    return 0.04 + (0.7 * apart) / (apart + 7);
  }

  report(): NamingReport {
    return {
      languages: this.tongues.map((t) => ({
        language: t.id,
        draws: t.tally.draws,
        refused: { ...t.tally.refused },
      })),
    };
  }

  lexicon(language: LanguageId): Lexicon {
    const t = this.tongue(language);
    const eras = t.turns.map((year) => [year, t.at(year)] as const);
    const words = CONCEPTS.map((c) => {
      const forms: { year: number; text: string; anew?: true }[] = [];
      const anew = new Set(
        t.exceptions
          .filter((x) => x.concept === c.id && x.why === 'taboo')
          .map((x) => t.laws.find((l) => l.id === x.law)?.year),
      );
      for (const [year, then] of eras) {
        const text = t.spell(then.free[c.index]);
        if (forms.at(-1)?.text !== text)
          forms.push({ year, text, ...(anew.has(year) ? { anew: true as const } : {}) });
      }
      return { concept: c.id, forms };
    });
    return {
      language,
      words,
      suffixes: Object.fromEntries(
        Object.entries(t.affixes).map(([k, v]) => [k, v.map((a) => t.spell(a))]),
      ),
      modifierFirst: t.palette.order === 'modifier',
      note: t.palette.note,
      exclusions: t.palette.exclusions,
      draws: t.tally.draws,
      refused: { ...t.tally.refused },
    };
  }

  // ---- Names through time ----

  /** One law on every living name of a language. */
  private wear(t: Tongue, law: Law, year: number): void {
    this.living[t.id] = this.living[t.id].filter((id) => this.entries[id].worn);
    for (const id of this.living[t.id]) this.wearOne(t, this.entries[id], law, year);
  }

  private wearOne(t: Tongue, e: Entry, law: Law, year: number): void {
    const words = e.words.map((w) => tidy(applyLaw(law, w)));
    if (words.every((w, i) => w === e.words[i])) return;
    const native = this.nativeOf(t, words);
    if (native !== e.name.native) {
      // A name that would grind down to nothing, turn ugly or turn into another keeps its form.
      const why = this.formRefusal(t, words);
      if (why !== null) return t.note(`kept/${why}`);
      if (!e.english) {
        const text = textOf(e.name.type, native);
        if (!this.rename(e, text)) return t.note('kept/taken');
        (e.name.forms as { year: number; text: string }[]).push({ year, text });
      }
    }
    e.words = words;
    e.name.native = native;
    e.steps.push({ year, words });
  }

  /** Gives a name another text in its scope, unless a different name has that one. */
  private rename(e: Entry, text: string): boolean {
    const scope = e.scope === null ? null : this.scope(e.scope);
    const holder = scope?.texts.get(text.toLowerCase());
    if (holder !== undefined && holder !== e.name.id) return false;
    if (scope !== null) this.leave(scope, e);
    e.name.text = text;
    if (scope !== null) this.join(scope, e);
    return true;
  }

  freeze(name: NameId, year: number): void {
    this.advance(year);
    this.stop(this.entry(name), year);
  }

  /** A name's wear ends in a year; what laws after it did is taken back. */
  private stop(e: Entry, year: number): void {
    if (!e.worn) return;
    e.worn = false;
    const last = e.steps.findLastIndex((x) => x.year <= year);
    const kept = Math.max(last, 0) + 1;
    if (kept === e.steps.length) return;
    const forms = e.name.forms.filter((f, i) => i === 0 || f.year <= year);
    const t = this.tongue(e.name.language);
    if (!e.english && !this.rename(e, forms[forms.length - 1].text)) return t.note('kept/taken');
    e.name.forms = forms;
    e.steps.length = kept;
    e.words = e.steps[kept - 1].words;
    e.name.native = this.nativeOf(t, e.words);
  }

  formAt(name: NameId, year: number): string {
    const { forms } = this.entry(name).name;
    let text = forms[0].text;
    for (const f of forms) if (f.year <= year) text = f.text;
    return text;
  }

  private wordsAt(e: Entry, year: number): string[] {
    return (e.steps.findLast((x) => x.year <= year) ?? e.steps[0] ?? e).words;
  }

  private entry(id: NameId): Entry {
    const e = this.entries[id];
    if (e === undefined) throw new RangeError(`No name ${id}`);
    return e;
  }

  // ---- Scopes ----

  private scope(id: string): Scope {
    let s = this.scopes.get(id);
    if (s === undefined) {
      s = { texts: new Map(), near: new Map() };
      this.scopes.set(id, s);
    }
    return s;
  }

  private join(scope: Scope, e: Entry): void {
    const text = e.name.text.toLowerCase();
    scope.texts.set(text, e.name.id);
    if (!VILLAGE_LIKE.has(e.name.type) || e.english) return;
    for (const f of oneLess(text)) scope.near.set(f, (scope.near.get(f) ?? 0) + 1);
  }

  private leave(scope: Scope, e: Entry): void {
    const text = e.name.text.toLowerCase();
    if (scope.texts.get(text) !== e.name.id) return;
    scope.texts.delete(text);
    if (!VILLAGE_LIKE.has(e.name.type) || e.english) return;
    for (const f of oneLess(text)) {
      const n = (scope.near.get(f) ?? 1) - 1;
      if (n === 0) scope.near.delete(f);
      else scope.near.set(f, n);
    }
  }

  // ---- Coining ----

  coin(q: CoinRequest): Name {
    this.advance(q.year);
    this.spoken(q.language, q.year);
    return this.register(q, this.search(q));
  }

  private search(
    q: CoinRequest,
    from?: { draft: (n: number) => Draft | null; draws: number },
  ): Draft & { attempt: number } {
    const t = this.tongue(q.language).at(q.year);
    const r = this.root.fork(`name/${t.key}/${q.type}/${q.entity}/${this.namesOf(q.entity)}`);
    const scope = q.type === 'person' ? null : this.scope(q.scope ?? 'world');
    // A place takes a qualifier soon, as villages do; other things once their own words run out.
    const patience = PLACES.has(q.type) || q.after !== undefined ? PATIENCE : CROWDED;
    let spare: Draft | null = null;
    const first = from?.draws ?? 0;
    for (let n = 0; n < LAST_DRAW; n++) {
      const d = n < first ? from!.draft(n) : this.draw(t, q, r, n - first);
      if (d === null) continue;
      const why = this.formRefusal(t, d.words, d.morphemes);
      t.count(why);
      if (why !== null) continue;
      if (scope === null) return { ...d, attempt: n };
      const held = this.holderOf(scope, t, q, d);
      // A name taken over was as near to its neighbors before.
      const early = n >= first && n < PATIENCE;
      if (held === undefined && !(early && this.isNear(scope, t, q, d))) {
        return { ...d, attempt: n };
      }
      t.note('taken');
      // Three words are too many for a village, while there is another way.
      if (held !== undefined && n >= patience && (d.words.length === 1 || n >= CROWDED)) {
        const other = this.qualify(t, q, r, d, scope, held);
        if (other !== null) return { ...other, attempt: n };
      }
      spare ??= d;
    }
    return { ...this.crowded(t, q, r, scope, spare ?? this.plain(t, q)), attempt: LAST_DRAW };
  }

  /** No scope is so full in practice: two qualifiers of any praise, or a name that repeats. */
  private crowded(t: Tongue, q: CoinRequest, r: Rng, scope: Scope | null, d: Draft): Draft {
    const held = scope === null ? undefined : this.holderOf(scope, t, q, d);
    if (scope === null || held === undefined) return d;
    for (const [id] of this.qualifiersOf(q, d, held, PRAISE)) {
      const once = this.qualified(t, q, d, id);
      if (this.formRefusal(t, once.words) !== null) continue;
      const twice = this.qualify(t, q, r, once, scope, held, PRAISE);
      if (twice !== null) return twice;
    }
    t.note('repeated');
    return d;
  }

  /** How many names an entity has had, so that its next draws are new ones, and since when. */
  private readonly named = new Map<string, { count: number; since: number }>();
  private namesOf(entity: string): number {
    return this.named.get(entity)?.count ?? 0;
  }

  private holderOf(scope: Scope, t: Tongue, q: CoinRequest, d: Draft): NameId | undefined {
    return scope.texts.get(this.shown(t, q, d).toLowerCase());
  }

  /** Whether a village's name is a letter away from another's. */
  private isNear(scope: Scope, t: Tongue, q: CoinRequest, d: Draft): boolean {
    if (q.show === 'english' || !VILLAGE_LIKE.has(q.type)) return false;
    return oneLess(this.shown(t, q, d).toLowerCase()).some((f) => scope.near.has(f));
  }

  private shown(t: Tongue, q: CoinRequest, d: Draft): string {
    return q.show === 'english' ? d.translation : textOf(q.type, this.nativeOf(t, d.words));
  }

  /** The village by the old ford is there already, so this one, on low land, is Lower. */
  private qualify(
    t: Tongue,
    q: CoinRequest,
    r: Rng,
    d: Draft,
    scope: Scope,
    held: NameId,
    more: Drawable = [],
  ): Draft | null {
    const left = [...this.qualifiersOf(q, d, held, more)];
    while (left.length > 0) {
      const id = weighted(r, left);
      left.splice(
        left.findIndex((x) => x[0] === id),
        1,
      );
      const out = this.qualified(t, q, d, id);
      if (this.formRefusal(t, out.words) !== null) continue;
      if (this.holderOf(scope, t, q, out) === undefined) return out;
    }
    return null;
  }

  /**
   * What may tell a name from its namesake and is true: what the request licenses, what nobody can
   * call false, and New or Old by which of the two is the younger.
   */
  private qualifiersOf(q: CoinRequest, d: Draft, held: NameId, more: Drawable = []): Drawable {
    const own = (q.licensed ?? []).filter(([id, w]) => w > 0 && canModify(id));
    const licensed = new Set(own.map(([id]) => id));
    const total = own.reduce((s, [, w]) => s + w, 0) || 4;
    const mine = this.named.get(q.entity)?.since ?? q.year;
    const theirs = this.named.get(this.entry(held).name.entity)?.since ?? mine;
    const age: Drawable =
      mine > theirs ? [['new', total * 0.3]] : mine < theirs ? [['old', total * 0.3]] : [];
    const wrong = mine > theirs ? 'old' : 'new';
    // One thing tells one word apart: "the Iron High Place", but not "the Iron Stone Home".
    const lone = d.tree.kind === 'single' || d.tree.kind === 'affixed';
    const pool = [
      ...own.map(([id, w]) => [id, rank(id) === 0 ? w : lone ? w * 0.3 : 0] as const),
      ...age,
      // A house may take a beast or an arm for its own: "the Wolf House of Lare".
      ...NEUTRAL_MODIFIERS[q.type].map(
        ([id, w]) => [id, rank(id) === 0 || q.type === 'dynasty' ? w * 0.4 : 0] as const,
      ),
      ...more,
    ];
    const seen = new Set<ConceptId>([...uses(d.tree), ...(d.qualifier ? [d.qualifier] : [])]);
    const taken = new Set<ConceptId>();
    return pool.filter(([id, w]) => {
      const opposite = OPPOSITE[id];
      const fits =
        w > 0 &&
        id !== wrong &&
        !taken.has(id) &&
        !(opposite !== undefined && licensed.has(opposite)) &&
        [...seen].every((c) => goTogether(c, id)) &&
        (d.tree.kind !== 'compound' || suits(id, d.tree.head, q.type));
      if (fits) taken.add(id);
      return fits;
    });
  }

  private qualified(t: Tongue, q: CoinRequest, d: Draft, id: ConceptId): Draft {
    const word = t.free[concept(id).index];
    const house = q.type === 'dynasty';
    const english = house
      ? id === 'new'
        ? 'younger'
        : id === 'old'
          ? 'elder'
          : concept(id).modifier
      : id === 'high'
        ? 'upper'
        : id === 'low'
          ? 'lower'
          : concept(id).modifier;
    const before = t.palette.order === 'modifier';
    // "The Younger House of Lare": the children themselves were not the younger ones.
    const said = house ? d.translation.replace('the Children of ', 'the House of ') : d.translation;
    const bare = said.replace(/^the /, '');
    return {
      ...d,
      words: before ? [word, ...d.words] : [...d.words, word],
      main: (d.main ?? 0) + (before ? 1 : 0),
      gloss: before ? `${english} + ${d.gloss}` : `${d.gloss} + ${english}`,
      translation: `${bare === said ? '' : 'the '}${title(english)} ${bare}`,
      pattern: before ? `qualifier+${d.pattern}` : `${d.pattern}+qualifier`,
      qualifier: id,
      morphemes: before ? [morpheme(t, id), ...d.morphemes] : [...d.morphemes, morpheme(t, id)],
    };
  }

  /** The last resort: one root of the language that passes the filter. */
  private plain(t: Tongue, q: CoinRequest): Draft {
    const ids = [...HEADS[q.type], ...NEUTRAL_HEADS[q.type].map(([id]) => id), ...LABELS];
    for (const id of ids) {
      const d = single(t, id, q.type);
      if (this.formRefusal(t, d.words) === null) return d;
    }
    const d = single(t, ids[0], q.type);
    return { ...d, words: [t.attach(d.words[0], t.affixes.place[0])] };
  }

  /** Whether the words of a name will do, or the first reason they will not. */
  private formRefusal(
    t: Tongue,
    words: readonly string[],
    morphemes: readonly Morpheme[] = [],
  ): string | null {
    let known = this.sounded.get(t.palette.id);
    if (!known) this.sounded.set(t.palette.id, (known = new Map()));
    for (const w of words) {
      let why = known.get(w);
      if (why === undefined) {
        if (known.size > 100_000) known.clear();
        known.set(w, (why = this.wordRefusal(t, w)));
      }
      if (why !== null) return why;
    }
    for (const m of morphemes) {
      const why = morphemeRefusal(m.form);
      if (why !== null) return why;
    }
    return null;
  }

  /** What has been found of words of each kind of tongue, which has nothing to do with the year. */
  private readonly sounded = new Map<string, Map<string, string | null>>();
  private wordRefusal(t: Tongue, w: string): string | null {
    const s = t.spell(w);
    if (s.length < MIN_LETTERS || s.length > MAX_LETTERS || syllables(w) > MAX_SYLLABLES)
      return 'length';
    if (/([a-z])\1\1/.test(s) || !sayable(w, t.palette.seams.stops) || knotted(w)) return 'sound';
    return nativeRefusal(s, t.palette.id);
  }

  private nativeOf(t: Tongue, words: readonly string[]): string {
    return words.map((w) => capital(t.spell(w))).join(' ');
  }

  // ---- Drawing a meaning ----

  private draw(t: Tongue, q: CoinRequest, r: Rng, n: number): Draft | null {
    if (q.after !== undefined && n < 40 && this.solid(q.after).words.length > 0)
      return this.after(t, q, r, n);
    if (q.type === 'person') return this.person(t, q, r);
    const heads = this.kept(q, `heads/${q.type}`, () => this.headsOf(q));
    const modifiers = this.modifiersOf(q, n);
    if (q.type === 'god') return this.god(t, q, r, heads, modifiers, n);
    const role = AFFIXED[q.type];
    if (q.type === 'people' || q.type === 'dynasty') {
      // One trait and the suffix; a second trait once the plain ones are taken.
      if (n < PATIENCE || r.chance(0.3)) return this.trait(t, r, modifiers, role!, q.type);
      return this.compound(t, r, q, heads, modifiers, n < CROWDED ? 1 : 2);
    }
    const x = r.nextFloat();
    const one = ONE_OF[q.type] ?? 0;
    if (x < one * 0.4) return single(t, weighted(r, heads), q.type);
    if (role !== undefined && (x < one || r.chance(t.palette.affixed))) {
      return this.trait(t, r, modifiers, role, q.type);
    }
    const two = r.chance(n < PATIENCE ? t.palette.three : n < CROWDED ? 0.35 : 0.8) ? 2 : 1;
    return this.compound(t, r, q, heads, modifiers, two);
  }

  private trait(
    t: Tongue,
    r: Rng,
    modifiers: Drawable,
    role: AffixRole,
    type: NameType,
  ): Draft | null {
    const fit = modifiers.filter(([id]) => affixable(id, type));
    return fit.length === 0 ? null : affixed(t, weighted(r, fit), role, type);
  }

  /** The heads a request licenses, and those its type does. */
  private headsOf(q: CoinRequest): Drawable {
    const own = (q.licensed ?? []).filter(([id, w]) => w > 0 && HEADS[q.type].has(id));
    const total = own.reduce((s, [, w]) => s + w, 0);
    const neutral = NEUTRAL_HEADS[q.type];
    if (own.length === 0) return neutral;
    const sum = neutral.reduce((s, [, w]) => s + w, 0);
    return [...own, ...neutral.map(([id, w]) => [id, (w / sum) * total * 0.45] as const)];
  }

  private readonly drawables = new WeakMap<object, Map<string, Drawable>>();
  private kept(q: CoinRequest, key: string, make: () => Drawable): Drawable {
    if (!q.licensed) return make();
    let known = this.drawables.get(q.licensed);
    if (!known) this.drawables.set(q.licensed, (known = new Map()));
    let list = known.get(key);
    if (!list) known.set(key, (list = make()));
    return list;
  }

  private modifiersOf(q: CoinRequest, n: number): Drawable {
    return this.kept(q, `${q.type}/${n < PATIENCE}`, () => this.makeModifiers(q, n));
  }

  private makeModifiers(q: CoinRequest, n: number): Drawable {
    const own = (q.licensed ?? []).filter(([id, w]) => w > 0 && canModify(id));
    const total = own.reduce((s, [, w]) => s + w, 0);
    const neutral = NEUTRAL_MODIFIERS[q.type];
    if (own.length === 0 || total === 0) return neutral;
    // What is true of this place in particular comes first; the wishes wait for a full scope.
    const share = n < PATIENCE ? 0.12 : 0.5;
    const sum = neutral.reduce((s, [, w]) => s + w, 0);
    return [...own, ...neutral.map(([id, w]) => [id, (w / sum) * total * share] as const)];
  }

  /** What a list of modifiers has for a head, looked up once for each list a request draws from. */
  private readonly fits = new WeakMap<Drawable, Map<string, Drawable>>();
  private fitting(
    q: CoinRequest,
    all: Drawable,
    head: ConceptId,
    own: ReadonlySet<ConceptId>,
  ): Drawable {
    const find = (): Drawable =>
      all.filter(([id]) => goTogether(id, head) && suits(id, head, q.type) && (mayWish(id, head) || own.has(id))); // prettier-ignore
    // The words any name of a type may have are shared by requests that license others.
    if (all === NEUTRAL_MODIFIERS[q.type] && own.size > 0) return find();
    let known = this.fits.get(all);
    if (!known) this.fits.set(all, (known = new Map()));
    const key = `${q.type}/${head}`;
    let fit = known.get(key);
    if (!fit) known.set(key, (fit = find()));
    return fit;
  }

  /** What a request licenses, by the list it gives: a stock of names gives the same one each time. */
  private readonly licenses = new WeakMap<object, ReadonlySet<ConceptId>>();
  private licensedBy(q: CoinRequest): ReadonlySet<ConceptId> {
    if (!q.licensed) return NOTHING;
    let own = this.licenses.get(q.licensed);
    if (!own) this.licenses.set(q.licensed, (own = new Set(q.licensed.map(([id]) => id))));
    return own;
  }

  private compound(
    t: Tongue,
    r: Rng,
    q: CoinRequest,
    heads: Drawable,
    modifiers: Drawable,
    count: number,
  ): Draft | null {
    const head = weighted(r, heads);
    const own = this.licensedBy(q);
    const chosen: ConceptId[] = [];
    for (let i = 0; i < count; i++) {
      // Two things in a row, "the Ford Oak Home", are no English.
      const fit = this.fitting(q, modifiers, head, own).filter(([id]) =>
        chosen.every((c) => goTogether(id, c) && rank(c) + rank(id) < 2),
      );
      if (fit.length === 0) break;
      chosen.push(weighted(r, fit));
    }
    if (chosen.length === 0) return single(t, head, q.type);
    // A quality goes before a thing: "the old stone ford".
    chosen.sort((a, b) => rank(a) - rank(b));
    return compoundOf(t, chosen, head, q);
  }

  private person(t: Tongue, q: CoinRequest, r: Rng): Draft | null {
    const own = (q.licensed ?? []).filter(([id, w]) => w > 0 && canModify(id));
    const pool: Drawable = own.length > 0 && r.chance(0.5) ? own : PERSON_CONCEPTS;
    const parts = [weighted(r, pool)];
    const two = r.chance(t.palette.twoPartPersons) && leadsPerson(parts[0]);
    const sex = q.sex ?? (r.chance(0.5) ? 'f' : 'm');
    const role = sex === 'f' ? 'female' : 'male';
    if (two) {
      const fit = PERSON_HEADS.filter(([id]) => goTogether(id, parts[0]));
      const d = personOf(t, [parts[0], weighted(r, fit)], role, r);
      // Two wishes make a name only if it can be called across a yard.
      if (t.spell(d.words[0]).length <= 9 && syllables(d.words[0]) <= 3) return d;
    }
    return personOf(t, parts, role, r);
  }

  private god(
    t: Tongue,
    q: CoinRequest,
    r: Rng,
    heads: Drawable,
    modifiers: Drawable,
    n: number,
  ): Draft | null {
    const role =
      q.sex === 'f' ? 'female' : q.sex === 'm' ? 'male' : r.chance(0.5) ? 'female' : 'male';
    if (r.chance(n < PATIENCE ? 0.55 : n < CROWDED ? 0.3 : 0)) {
      const id = weighted(r, modifiers);
      return {
        ...single(t, id, q.type),
        words: [t.attach(t.stem[concept(id).index], r.pick(t.affixes[role]))],
        pattern: 'trait+ending',
      };
    }
    const wrong: readonly ConceptId[] =
      role === 'female' ? ['father', 'king', 'lord'] : ['mother', 'queen'];
    return this.compound(
      t,
      r,
      q,
      heads.filter(([id]) => !wrong.includes(id)),
      modifiers,
      n < CROWDED ? 1 : 2,
    );
  }

  /** A name built on another's: a founder's, a people's, a town's. */
  private after(t: Tongue, q: CoinRequest, r: Rng, n: number): Draft | null {
    const base = this.solid(q.after!);
    const role = q.type === 'dynasty' || q.type === 'people' ? AFFIXED[q.type]! : null;
    if (role !== null) return this.afterOf(t, q, base, null, role, n);
    if (q.type === 'person') {
      // A child named for another: the same wish, under its own ending.
      const parts = uses(base.tree);
      if (parts.length === 0 || n > 3) return this.person(t, q, r);
      return personOf(t, [parts[0]], q.sex === 'f' ? 'female' : 'male', r);
    }
    if (q.type === 'realm' && r.chance(0.5)) return this.afterOf(t, q, base, null, 'place');
    return this.afterOf(t, q, base, weighted(r, this.headsOf(q)), null);
  }

  /** The name itself, or the first one inside a composed name. */
  private solid(id: NameId): Entry {
    let e = this.entry(id);
    while (e.tree.kind === 'composed' && e.first >= 0) e = this.entry(e.first);
    return e;
  }

  private afterOf(
    t: Tongue,
    { type, year }: { type: NameType; year: number },
    base: Entry,
    head: ConceptId | null,
    role: AffixRole | null,
    n = 0,
  ): Draft {
    const own = base.name.language === t.id;
    const whole = this.wordsAt(base, year)[base.main] ?? '';
    const who = own ? whole : t.fit(whole);
    // The word under a person's or a people's ending, for when the whole runs long.
    const source = this.tongue(base.name.language).at(year);
    const roots = (base.name.from === undefined ? uses(base.tree) : []).map((id) => {
      const root = source.stem[concept(id).index];
      return own ? root : t.fit(root);
    });
    const short = roots[0] ?? who;
    const name = this.formAt(base.name.id, year);
    const known = base.name.gloss.length <= 40 ? ` (${flat(base.name.gloss)})` : '';
    const parts: readonly Morpheme[] = base.name.morphemes;
    if (head === null) {
      // Each draw another suffix, and after those another part of the name.
      const affixes = t.affixes[role!];
      const affix = affixes[n % affixes.length];
      const bases = base.name.type === 'people' ? [short, who] : [who, short, clip(short)];
      const words = [...new Set([...bases, ...roots.slice(1)].map((b) => t.attach(b, affix)))];
      const fit = words.filter((w) => t.spell(w).length <= 10 && syllables(w) <= MAX_SYLLABLES);
      const word = fit[Math.floor(n / affixes.length) % fit.length] ?? words[words.length - 1];
      const is =
        type === 'dynasty'
          ? base.name.type === 'person'
            ? 'children'
            : 'house'
          : type === 'people'
            ? 'people'
            : 'land';
      const article = base.name.type === 'people' ? 'the ' : '';
      return {
        words: [word],
        gloss: `${is} of ${article}${name}${known}`,
        translation: `the ${title(is)} of ${article}${name}`,
        pattern: type === 'dynasty' ? 'founder+suffix' : 'name+suffix',
        tree: { kind: 'after', base: base.name.id, head: null, role },
        morphemes: [...parts],
      };
    }
    const bearer = base.name.type === 'people' ? `the ${name}'s` : `${name}'s`;
    const possessive = base.name.type === 'people' && name.endsWith('s') ? `the ${name}'` : bearer;
    return {
      ...ownedBy(t, base.name.type === 'people' ? short : who, short, head),
      gloss: `${possessive} ${concept(head).noun}`,
      translation: `${possessive} ${title(concept(head).noun)}`,
      pattern: base.name.type === 'person' ? 'founder+head' : 'name+head',
      tree: { kind: 'after', base: base.name.id, head, role: null },
      morphemes:
        t.palette.order === 'modifier'
          ? [...parts, morpheme(t, head)]
          : [morpheme(t, head), ...parts],
    };
  }

  private register(q: CoinRequest, d: Draft & { attempt: number }, from?: Name['from']): Name {
    const t = this.tongue(q.language);
    const text = this.shown(t, q, d);
    return this.keep({
      name: {
        id: this.names.length,
        entity: q.entity,
        type: q.type,
        text,
        native: this.nativeOf(t, d.words),
        gloss: d.gloss,
        translation: d.translation,
        language: t.id,
        year: q.year,
        morphemes: d.morphemes,
        reason: q.reason,
        pattern: d.pattern,
        ...(from === undefined ? {} : { from }),
        attempt: d.attempt,
        forms: [{ year: q.year, text }],
      },
      words: d.words,
      steps: [{ year: q.year, words: d.words }],
      main: d.main ?? 0,
      tree: d.tree,
      scope: q.type === 'person' ? null : (q.scope ?? 'world'),
      english: q.show === 'english',
      worn: true,
      first: -1,
      ...(d.qualifier === undefined ? {} : { qualifier: d.qualifier }),
    });
  }

  private keep(e: Entry): Name {
    const { id, entity, year } = e.name;
    this.names.push(e.name);
    this.entries.push(e);
    const had = this.named.get(entity);
    this.named.set(entity, {
      count: (had?.count ?? 0) + 1,
      since: Math.min(had?.since ?? year, year),
    });
    if (e.scope !== null) this.join(this.scope(e.scope), e);
    if (!e.worn) return e.name;
    const t = this.tongue(e.name.language);
    // A name given in the past has worn since.
    for (const l of t.laws) if (l.year > year) this.wearOne(t, e, LAW_OF.get(l.id)!, l.year);
    if (t.died < 0) this.living[t.id].push(id);
    return e.name;
  }

  // ---- Composed names ----

  compose(q: ComposeRequest): Name {
    this.advance(q.year);
    const t = this.spoken(q.language, q.year).at(q.year);
    const morphemes: Morpheme[] = [];
    let first = -1;
    const texts: string[] = [];
    const slots: (Slot | string)[] = [];
    for (const p of q.parts) {
      if ('name' in p) {
        const e = this.entry(p.name);
        if (first < 0) first = p.name;
        const text = this.formAt(p.name, q.year);
        texts.push(text);
        slots.push(explain(e, text));
        morphemes.push(...e.name.morphemes);
      } else if ('concept' in p) {
        const c = concept(p.concept);
        const word = p.as === 'modifier' ? c.modifier : p.as === 'plural' ? c.plural : c.noun;
        texts.push(title(word));
        slots.push(word);
        morphemes.push(morpheme(t, p.concept));
      } else {
        texts.push(p.text);
        slots.push(p.gloss === '' ? lower(p.text) : p.gloss);
      }
    }
    let text = q.template
      .replace(/\{(\d+)\}/g, (all, i: string) => {
        if (texts[Number(i)]) return texts[Number(i)];
        throw new RangeError(`${q.entity}: nothing for ${all} of "${q.template}"`);
      })
      .replace(/\bthe the\b/gi, 'the');
    let gloss = glossTemplate(q.template, slots);
    if (text.trim() === '') throw new RangeError(`${q.entity}: an empty name`);
    // The same realm may take its old style again; another's becomes the second.
    const { texts: used } = this.scope(q.scope ?? 'world');
    for (;;) {
      const held = used.get(text.toLowerCase());
      if (held === undefined || this.entry(held).name.entity === q.entity) break;
      text = again(text);
      gloss = again(gloss);
    }
    return this.keep({
      name: {
        id: this.names.length,
        entity: q.entity,
        type: q.type,
        text,
        native: text,
        gloss,
        translation: text,
        language: t.id,
        year: q.year,
        morphemes,
        reason: q.reason,
        pattern: 'compose',
        attempt: 0,
        forms: [{ year: q.year, text }],
      },
      words: [],
      steps: [],
      main: 0,
      tree: { kind: 'composed' },
      scope: q.scope ?? 'world',
      english: true,
      worn: false,
      first,
    });
  }

  // ---- A change of speakers ----

  takeover(q: TakeoverRequest): Name {
    this.advance(q.year);
    const t = this.spoken(q.language, q.year).at(q.year);
    const old = this.entry(q.from);
    if (old.name.entity === q.entity) {
      // The old name goes out of use with this one: it changes no more, and its form is free.
      this.stop(old, q.year);
      if (old.scope !== null) this.leave(this.scope(old.scope), old);
    }
    const e = this.solid(q.from);
    const r = this.root.fork(`takeover/${t.key}/${q.entity}/${this.namesOf(q.entity)}`);
    let heard: { modifier: ConceptId; head: ConceptId }[] | null = null;
    const draft = (n: number): Draft | null => {
      if (q.how === 'adopted') return this.adopted(t, e, q.year, n);
      if (q.how === 'translated') {
        const own = this.translated(t, q, e, n, r);
        return own === null || e.qualifier === undefined
          ? own
          : this.qualified(t, q, own, e.qualifier);
      }
      if (q.how === 'reinterpreted') {
        heard ??=
          e.words.length === 0
            ? []
            : mishear(t, q.type, t.fit(this.wordsAt(e, q.year)[e.main]), e.tree);
        const own = heard[n];
        return own === undefined ? null : compoundOf(t, [own.modifier], own.head, q);
      }
      return null;
    };
    const draws = q.how === 'replaced' ? 0 : 4;
    const d = this.search(q, { draft, draws });
    // If the old name will not do in the new mouths, they give another.
    const how = draws > 0 && d.attempt >= draws ? 'replaced' : q.how;
    return this.register(q, d, { name: q.from, how });
  }

  private adopted(t: Tongue, e: Entry, year: number, n: number): Draft | null {
    if (n > 1 || e.words.length === 0) return null;
    // Speakers of the same tongue find nothing to put right.
    const say = (w: string): string => (e.name.language === t.id ? w : t.fit(w));
    const heard = this.wordsAt(e, year).map(say);
    const words = n === 0 ? heard : [t.attach(heard[e.main], t.affixes.place[0])];
    const main = n === 0 ? e.main : 0;
    return {
      words,
      main,
      gloss: e.name.gloss,
      translation: e.name.translation,
      pattern: 'adopted',
      tree: e.tree,
      morphemes: [...e.name.morphemes],
      ...(e.qualifier === undefined ? {} : { qualifier: e.qualifier }),
    };
  }

  private translated(t: Tongue, q: TakeoverRequest, e: Entry, n: number, r: Rng): Draft | null {
    const { tree } = e;
    if (tree.kind === 'compound') {
      if (n === 0) return compoundOf(t, tree.modifiers, tree.head, q);
      // The same two words said apart, where the compound will not do.
      const d = compoundOf(t, tree.modifiers, tree.head, q);
      const words = d.morphemes.map((m) => t.free[concept(m.concept).index]);
      return n === 1 && words.length === 2 ? { ...d, words } : null;
    }
    if (n > 1) return null;
    if (tree.kind === 'single') return single(t, tree.concept, q.type);
    if (tree.kind === 'affixed') return affixed(t, tree.concept, tree.role, q.type);
    if (tree.kind === 'after')
      return this.afterOf(t, q, this.entry(tree.base), tree.head, tree.role);
    if (tree.kind === 'person') return personOf(t, tree.parts, tree.role, r);
    return null;
  }
}

const rank = (id: ConceptId): number => (concept(id).kind === 'quality' ? 0 : 1);

/** What the game shows for a native form: a river takes an article, a lake and a sea their word. */
function textOf(type: NameType, native: string): string {
  if (type === 'river') return `the ${native}`;
  if (type === 'lake') return `Lake ${native}`;
  if (type === 'sea') return `the ${native} Sea`;
  return native;
}

/** A name inside another's gloss, as it was said then: "the old ford" and "Garress". */
function explain(e: Entry, text: string): Slot {
  const { name, tree } = e;
  const bare = text.replace(/^the /, '');
  if (tree.kind === 'composed') {
    const article = text === bare ? '' : 'the ';
    const said = name.gloss.length > 60 ? text : article + name.gloss;
    return { said, aside: '', name: bare, means: flat(name.gloss) };
  }
  const means = flat(name.gloss);
  const byName =
    name.type === 'person' ||
    name.type === 'people' ||
    name.type === 'dynasty' ||
    name.type === 'god';
  if (byName || tree.kind === 'after') {
    return { said: name.type === 'people' ? `the ${text}` : text, aside: means, name: bare, means };
  }
  const said = lower(
    tree.kind === 'compound' && e.qualifier === undefined
      ? translateCompound(tree.modifiers, tree.head, name.type, true)
      : name.translation,
  );
  return e.english
    ? { said, aside: '', name: lower(bare), means: '' }
    : { said, aside: text, name: bare, means: said };
}

/** A text and every text with one letter less. */
function oneLess(text: string): string[] {
  const out = [text];
  for (let i = 0; i < text.length; i++) {
    if (i === 0 || text[i] !== text[i - 1]) out.push(text.slice(0, i) + text.slice(i + 1));
  }
  return out;
}
