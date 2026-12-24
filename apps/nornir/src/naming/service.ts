/**
 * The naming service (P-053, Section 5): it holds a history's languages and the names coined in them,
 * and lets both change with the years. Every draw comes from a stream of its language and entity,
 * so what one entity is called depends on another only where the two would share a name.
 */
import { rng, type Rng, type WorldSeed } from '@nickelm/wanderglobe/core';
import {
  canModify,
  concept,
  goTogether,
  HEADS,
  mayWish,
  NEUTRAL_HEADS,
  NEUTRAL_MODIFIERS,
  PERSON_CONCEPTS,
  PERSON_HEADS,
} from './concepts';
import type { ConceptId } from './conceptIds';
import {
  affixed,
  compoundOf,
  founderOf,
  mishear,
  morpheme,
  ownedBy,
  personOf,
  single,
  uses,
  type Draft,
  type Tree,
} from './drafts';
import { lower, ordinal, ordinalGloss, title, translateCompound } from './english';
import { fold, morphemeRefusal, nativeRefusal } from './filter';
import { Tongue, weighted, type AffixRole } from './language';
import { applyLaw, type Law } from './laws';
import {
  capital,
  clip,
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
  main: number;
  tree: Tree;
  scope: string | null;
  english: boolean;
  /** Whether the name still changes with its language. */
  worn: boolean;
  /** For a composed name, the first name in it. */
  first: NameId;
}

interface Scope {
  texts: Map<string, NameId>;
  /** Village names and the same with one letter left out. */
  near: Map<string, number>;
}

/** Draws before a name may have a qualifier or two modifiers, and before the search gives up. */
const PATIENCE = 6;
const LAST_DRAW = 300;

const SAMPLES: readonly ConceptId[] = [
  'river', 'stone', 'old', 'new', 'forest', 'mountain', 'sea', 'king', 'wolf', 'fire', 'home', 'ford',
]; // prettier-ignore
/** What a people may call its own speech. */
const LABELS: readonly ConceptId[] = [
  'people', 'home', 'free', 'river', 'hill', 'sea', 'stone', 'song', 'oak', 'star', 'horse', 'field',
  'clan', 'first', 'wind', 'dawn', 'friend', 'wolf',
]; // prettier-ignore
const PLACES: ReadonlySet<NameType> = new Set([
  'settlement', 'river', 'lake', 'sea', 'mountain', 'land', 'wood', 'ruin', 'monument',
]); // prettier-ignore
const VILLAGE_LIKE: ReadonlySet<NameType> = new Set(['settlement', 'ruin']);
const QUALIFIERS: Drawable = [
  ['high', 3], ['low', 3], ['old', 2], ['new', 3], ['great', 2], ['little', 3], ['far', 1.5],
]; // prettier-ignore
const QUALIFIER_WORDS: Partial<Record<ConceptId, string>> = { high: 'upper', low: 'lower' };
const ONE_OF: Partial<Record<NameType, number>> = {
  river: 0.35, lake: 0.2, sea: 0.25, mountain: 0.12, land: 0.1, wood: 0.12, settlement: 0.03, ruin: 0.03,
}; // prettier-ignore
/** Types that take a trait and the language's own suffix. */
const AFFIXED: Partial<Record<NameType, AffixRole>> = {
  settlement: 'place', ruin: 'place', land: 'place', wood: 'place', mountain: 'place',
  realm: 'place', river: 'water', lake: 'water', sea: 'water', people: 'people', dynasty: 'dynasty',
}; // prettier-ignore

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

  constructor(seed: WorldSeed) {
    this.root = rng(seed, 'naming');
  }

  // ---- Languages ----

  found(o: { key: string; palette: PaletteId; ring: number; year: number }): LanguageId {
    this.advance(o.year);
    const stream = this.root.fork(`language/${o.key}`);
    return this.enter(new Tongue(this.tongues.length, stream, o.palette, o.ring, null, o.year));
  }

  split(parent: LanguageId, o: { key: string; year: number }): LanguageId {
    this.advance(o.year);
    const p = this.tongue(parent);
    const stream = this.root.fork(`language/${o.key}`);
    return this.enter(new Tongue(this.tongues.length, stream, p.palette.id, p.ring, p, o.year));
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
    return t.id;
  }

  private labelOf(t: Tongue): string {
    const taken = new Set(this.tongues.map((x) => fold(x.label.toLowerCase())));
    const r = t.rng.fork('label');
    const left = [...LABELS];
    let last = capital(t.spell(t.free[0]));
    while (left.length > 0) {
      const id = left.splice(r.int(Math.min(left.length, 5)), 1)[0];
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

  advance(year: number): void {
    while (this.nextLaw <= year) {
      // The laws of all languages act in the order of their years.
      const t = this.tongues.find((x) => x.died < 0 && x.nextLaw === this.nextLaw);
      if (t !== undefined) {
        const at = Math.floor(t.nextLaw);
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
        draws: t.draws,
        refused: { ...t.refused },
      })),
    };
  }

  // ---- Names through time ----

  /** One law on every living name of a language. */
  private wear(t: Tongue, law: Law, year: number): void {
    const still: NameId[] = [];
    for (const id of this.living[t.id]) {
      const e = this.entries[id];
      if (!e.worn) continue;
      still.push(id);
      const words = e.words.map((w) => tidy(applyLaw(law, w)));
      if (words.every((w, i) => w === e.words[i])) continue;
      const native = this.nativeOf(t, words);
      if (native === e.name.native) {
        e.words = words;
        continue;
      }
      // A name that would grind down to nothing, turn ugly or turn into another keeps its form.
      const why = this.formRefusal(t, words);
      if (why !== null) {
        t.note(`kept/${why}`);
        continue;
      }
      const text = e.english ? e.name.text : textOf(e.name.type, native);
      if (!e.english && e.scope !== null) {
        const scope = this.scope(e.scope);
        const holder = scope.texts.get(text.toLowerCase());
        if (holder !== undefined && holder !== id) {
          t.note('kept/taken');
          continue;
        }
        this.leave(scope, e);
        e.name.text = text;
        this.join(scope, e);
      }
      e.words = words;
      e.name.native = native;
      if (e.english) continue;
      e.name.text = text;
      (e.name.forms as { year: number; text: string }[]).push({ year, text });
    }
    this.living[t.id] = still;
  }

  freeze(name: NameId, year: number): void {
    this.advance(year);
    this.entry(name).worn = false;
  }

  formAt(name: NameId, year: number): string {
    const { forms } = this.entry(name).name;
    let text = forms[0].text;
    for (const f of forms) if (f.year <= year) text = f.text;
    return text;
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
    return this.register(q, this.search(q));
  }

  private search(
    q: CoinRequest,
    from?: { draft: (n: number) => Draft | null; draws: number },
  ): Draft & { attempt: number } {
    const t = this.tongue(q.language);
    const r = this.root.fork(`name/${t.id}/${q.type}/${q.entity}/${this.namesOf(q.entity)}`);
    const scope = q.type === 'person' ? null : this.scope(q.scope ?? 'world');
    const english = q.show === 'english';
    let spare: Draft | null = null;
    const first = from?.draws ?? 0;
    for (let n = 0; n < LAST_DRAW; n++) {
      const d = n < first ? from!.draft(n) : this.draw(t, q, r, n - first);
      if (d === null) continue;
      const why = this.formRefusal(t, d.words, d.morphemes);
      t.count(why);
      if (why !== null) continue;
      if (scope === null || this.isFree(scope, t, q, d, n < PATIENCE)) return { ...d, attempt: n };
      t.note('taken');
      if (n >= 2 && (PLACES.has(q.type) || n > 30)) {
        const other = this.qualify(t, q, r, d, scope);
        if (other !== null) return { ...other, attempt: n };
      }
      if (spare === null || english) spare = d;
    }
    // No scope is so full in practice; a name that repeats is better than none.
    return { ...(spare ?? this.plain(t, q)), attempt: LAST_DRAW };
  }

  /** How many names an entity has had: its next draws are new ones. */
  private readonly named = new Map<string, number>();
  private namesOf(entity: string): number {
    return this.named.get(entity) ?? 0;
  }

  private isFree(scope: Scope, t: Tongue, q: CoinRequest, d: Draft, strict: boolean): boolean {
    const text = this.shown(t, q, d).toLowerCase();
    if (scope.texts.has(text)) return false;
    if (!strict || q.show === 'english' || !VILLAGE_LIKE.has(q.type)) return true;
    for (const f of oneLess(text)) if (scope.near.has(f)) return false;
    return true;
  }

  private shown(t: Tongue, q: CoinRequest, d: Draft): string {
    return q.show === 'english' ? d.translation : textOf(q.type, this.nativeOf(t, d.words));
  }

  /** The village by the old ford is there already, so this one is Lower. */
  private qualify(t: Tongue, q: CoinRequest, r: Rng, d: Draft, scope: Scope): Draft | null {
    const left = QUALIFIERS.filter(
      ([id]) =>
        uses(d.tree).every((c) => goTogether(c, id)) &&
        (PLACES.has(q.type) || (id !== 'high' && id !== 'low' && id !== 'far')),
    );
    while (left.length > 0) {
      const id = weighted(r, left);
      left.splice(
        left.findIndex((x) => x[0] === id),
        1,
      );
      const word = t.free[concept(id).index];
      const english = QUALIFIER_WORDS[id] ?? concept(id).modifier;
      const before = t.palette.order === 'modifier';
      const bare = d.translation.replace(/^the /, '');
      const out: Draft = {
        ...d,
        words: before ? [word, ...d.words] : [...d.words, word],
        main: before ? 1 : 0,
        gloss: before ? `${english} + ${d.gloss}` : `${d.gloss} + ${english}`,
        translation: `${bare === d.translation ? '' : 'the '}${title(english)} ${bare}`,
        pattern: before ? `qualifier+${d.pattern}` : `${d.pattern}+qualifier`,
        qualifier: id,
        morphemes: before ? [morpheme(t, id), ...d.morphemes] : [...d.morphemes, morpheme(t, id)],
      };
      if (word.length < 2 || this.formRefusal(t, out.words) !== null) continue;
      if (this.isFree(scope, t, q, out, false)) return out;
    }
    return null;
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
    for (const w of words) {
      const s = t.spell(w);
      if (words.length === 1 && s.length < MIN_LETTERS) return 'length';
      if (s.length > MAX_LETTERS || syllables(w) > MAX_SYLLABLES) return 'length';
      if (/([a-z])\1\1/.test(s) || !sayable(w, t.palette.seams.stops)) return 'sound';
      if (words.length > 1 && s.length < MIN_LETTERS) continue;
      const why = nativeRefusal(s, t.palette.id);
      if (why !== null) return why;
    }
    for (const m of morphemes) {
      const why = morphemeRefusal(m.form);
      if (why !== null) return why;
    }
    return null;
  }

  private nativeOf(t: Tongue, words: readonly string[]): string {
    return words.map((w) => capital(t.spell(w))).join(' ');
  }

  // ---- Drawing a meaning ----

  private draw(t: Tongue, q: CoinRequest, r: Rng, n: number): Draft | null {
    if (q.after !== undefined && n < 40 && this.solid(q.after).words.length > 0)
      return this.after(t, q, r, n);
    if (q.type === 'person') return this.person(t, q, r);
    const heads = this.headsOf(q);
    const modifiers = this.modifiersOf(q, n);
    if (q.type === 'god') return this.god(t, q, r, heads, modifiers, n);
    const role = AFFIXED[q.type];
    if (q.type === 'people' || q.type === 'dynasty') {
      // One trait and the suffix; a second trait once the plain ones are taken.
      if (n < PATIENCE || r.chance(0.3)) return affixed(t, weighted(r, modifiers), role!, q.type);
      return this.compound(t, r, q, heads, modifiers, 1);
    }
    const x = r.nextFloat();
    const one = ONE_OF[q.type] ?? 0;
    if (x < one * 0.4) return single(t, weighted(r, heads), q.type);
    if (role !== undefined && (x < one || r.chance(t.palette.affixed))) {
      return affixed(t, weighted(r, modifiers), role, q.type);
    }
    const founders = q.licensed === undefined || q.licensed.length < 3 ? 0.3 : 0.05;
    if (VILLAGE_LIKE.has(q.type) && r.chance(n < PATIENCE ? founders : 0.4)) {
      return this.founder(t, r, heads);
    }
    const two = r.chance(n < PATIENCE ? t.palette.three : 0.35) ? 2 : 1;
    return this.compound(t, r, q, heads, modifiers, two);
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

  private modifiersOf(q: CoinRequest, n: number): Drawable {
    const own = (q.licensed ?? []).filter(([id, w]) => w > 0 && canModify(id));
    const total = own.reduce((s, [, w]) => s + w, 0);
    const neutral = NEUTRAL_MODIFIERS[q.type];
    if (own.length === 0 || total === 0) return neutral;
    // What is true of this place in particular comes first; the wishes wait for a full scope.
    const share = n < PATIENCE ? 0.12 : 0.5;
    const sum = neutral.reduce((s, [, w]) => s + w, 0);
    return [...own, ...neutral.map(([id, w]) => [id, (w / sum) * total * share] as const)];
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
    const own = new Set((q.licensed ?? []).map(([id]) => id));
    const chosen: ConceptId[] = [];
    for (let i = 0; i < count; i++) {
      const fit = modifiers.filter(
        ([id]) =>
          goTogether(id, head) &&
          (mayWish(id, head) || own.has(id)) &&
          // Two things in a row, "the Ford Oak Home", are no English.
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
    const sex = q.sex ?? (r.chance(0.5) ? 'f' : 'm');
    const role = sex === 'f' ? 'female' : 'male';
    if (r.chance(t.palette.twoPartPersons)) {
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
    if (r.chance(n < PATIENCE ? 0.55 : 0.3)) {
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
      n < 20 ? 1 : 2,
    );
  }

  private founder(t: Tongue, r: Rng, heads: Drawable): Draft {
    const parts = [weighted(r, PERSON_CONCEPTS)];
    const role = r.chance(0.4) ? 'female' : 'male';
    const head = weighted(r, heads);
    return founderOf(t, parts, role, head, r);
  }

  /** A name built on another's: a founder's, a people's, a town's. */
  private after(t: Tongue, q: CoinRequest, r: Rng, n: number): Draft | null {
    const base = this.solid(q.after!);
    const role = q.type === 'dynasty' || q.type === 'people' ? AFFIXED[q.type]! : null;
    if (role !== null) return this.afterOf(t, q.type, base, null, role, n);
    if (q.type === 'person') {
      // A child named for another: the same wish, under its own ending.
      const parts = uses(base.tree);
      if (parts.length === 0 || n > 3) return this.person(t, q, r);
      return personOf(t, [parts[0]], q.sex === 'f' ? 'female' : 'male', r);
    }
    if (q.type === 'realm' && r.chance(0.5)) return this.afterOf(t, q.type, base, null, 'place');
    return this.afterOf(t, q.type, base, weighted(r, this.headsOf(q)), null);
  }

  /** The name itself, or the first one inside a composed name. */
  private solid(id: NameId): Entry {
    let e = this.entry(id);
    while (e.tree.kind === 'composed' && e.first >= 0) e = this.entry(e.first);
    return e;
  }

  private afterOf(
    t: Tongue,
    type: NameType,
    base: Entry,
    head: ConceptId | null,
    role: AffixRole | null,
    n = 0,
  ): Draft {
    const own = base.name.language === t.id;
    const whole = base.words[base.main] ?? '';
    const who = own ? whole : t.fit(whole);
    // The word under a person's or a people's ending, for when the whole runs long.
    const root = uses(base.tree)[0];
    const source = this.tongue(base.name.language);
    const cut =
      root === undefined || base.name.from !== undefined ? who : source.stem[concept(root).index];
    const short = own || cut === who ? cut : t.fit(cut);
    const name = base.name.text;
    const known = base.name.gloss.length <= 40 ? ` (${base.name.gloss})` : '';
    const parts: readonly Morpheme[] = base.name.morphemes;
    if (head === null) {
      const affix = t.affixes[role!][n % t.affixes[role!].length];
      const bases = base.name.type === 'people' ? [short, who] : [who, short, clip(short)];
      const words = bases.map((b) => t.attach(b, affix));
      const word =
        words.find((w) => t.spell(w).length <= 10 && syllables(w) <= MAX_SYLLABLES) ??
        words[words.length - 1];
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
    const native = this.nativeOf(t, d.words);
    const text = this.shown(t, q, d);
    const name: Mutable<Name> = {
      id: this.names.length,
      entity: q.entity,
      type: q.type,
      text,
      native,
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
    };
    return this.keep({
      name,
      words: d.words,
      main: d.main ?? 0,
      tree: d.tree,
      scope: q.type === 'person' ? null : (q.scope ?? 'world'),
      english: q.show === 'english',
      worn: t.died < 0,
      first: -1,
    });
  }

  private keep(e: Entry): Name {
    this.names.push(e.name);
    this.entries.push(e);
    this.named.set(e.name.entity, this.namesOf(e.name.entity) + 1);
    if (e.worn) this.living[e.name.language].push(e.name.id);
    if (e.scope !== null) this.join(this.scope(e.scope), e);
    return e.name;
  }

  // ---- Composed names ----

  compose(q: ComposeRequest): Name {
    this.advance(q.year);
    const t = this.tongue(q.language);
    const morphemes: Morpheme[] = [];
    let first = -1;
    const texts: string[] = [];
    const glosses: string[] = [];
    // A native name follows its meaning in brackets, at the end if the slot is not the last word.
    const asides: string[] = [];
    for (const [i, p] of q.parts.entries()) {
      if ('name' in p) {
        const e = this.entry(p.name);
        if (first < 0) first = p.name;
        texts.push(e.name.text);
        const { said, named } = explain(e);
        const last = q.template.trimEnd().endsWith(`{${i}}`);
        glosses.push(last && named !== '' ? `${said} (${named})` : said);
        if (!last && named !== '') asides.push(named);
        morphemes.push(...e.name.morphemes);
      } else if ('concept' in p) {
        const c = concept(p.concept);
        const word = p.as === 'modifier' ? c.modifier : p.as === 'plural' ? c.plural : c.noun;
        texts.push(title(word));
        glosses.push(word);
        morphemes.push(morpheme(t, p.concept));
      } else {
        texts.push(p.text);
        glosses.push(p.gloss);
      }
    }
    const fill = (template: string, parts: readonly string[]): string =>
      template
        .replace(/\{(\d+)\}/g, (all, i: string) => parts[Number(i)] ?? all)
        .replace(/\bthe the\b/gi, 'the');
    const base = fill(q.template, texts);
    const bare = fill(lower(q.template).replace(/^the /, ''), glosses);
    const about = asides.length === 0 ? bare : `${bare} (${asides.join(', ')})`;
    let text = base;
    let gloss = about;
    if (q.scope !== undefined) {
      const { texts: used } = this.scope(q.scope);
      for (let n = 2; used.has(text.toLowerCase()); n++) {
        text = ordinal(base, n);
        gloss = ordinalGloss(about, n);
      }
    }
    return this.keep({
      name: {
        id: this.names.length,
        entity: q.entity,
        type: q.type,
        text,
        native: text,
        gloss: gloss === '' ? lower(text) : gloss,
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
      main: 0,
      tree: { kind: 'composed' },
      scope: q.scope ?? null,
      english: true,
      worn: false,
      first,
    });
  }

  // ---- A change of speakers ----

  takeover(q: TakeoverRequest): Name {
    this.advance(q.year);
    const old = this.entry(q.from);
    if (old.name.entity === q.entity) {
      // The old name goes out of use with this one: it changes no more, and its form is free.
      old.worn = false;
      if (old.scope !== null) this.leave(this.scope(old.scope), old);
    }
    const t = this.tongue(q.language);
    const e = this.solid(q.from);
    const r = this.root.fork(`takeover/${t.id}/${q.entity}/${this.namesOf(q.entity)}`);
    let heard: { modifier: ConceptId; head: ConceptId }[] | null = null;
    const draft = (n: number): Draft | null => {
      if (q.how === 'adopted') return this.adopted(t, e, n);
      if (q.how === 'translated') return this.translated(t, q, e, n, r);
      if (q.how === 'reinterpreted') {
        heard ??= e.words.length === 0 ? [] : mishear(t, q.type, t.fit(e.words[e.main]), e.tree);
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

  private adopted(t: Tongue, e: Entry, n: number): Draft | null {
    if (n > 1 || e.words.length === 0) return null;
    const words =
      n === 0
        ? e.words.map((w) => t.fit(w))
        : [t.attach(t.fit(e.words[e.main]), t.affixes.place[0])];
    const main = n === 0 ? e.main : 0;
    return {
      words,
      main,
      gloss: e.name.gloss,
      translation: e.name.translation,
      pattern: 'adopted',
      tree: e.tree,
      morphemes: [...e.name.morphemes],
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
      return this.afterOf(t, q.type, this.entry(tree.base), tree.head, tree.role);
    if (tree.kind === 'founder') return founderOf(t, tree.parts, tree.role, tree.head, r);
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

/** A name inside another's gloss: "the old ford" and "Garress", or "Hreska" and "wolf + gift". */
function explain(e: Entry): { said: string; named: string } {
  const { name, tree } = e;
  if (tree.kind === 'composed')
    return { said: name.gloss.length > 60 ? name.text : name.gloss, named: '' };
  const byName =
    name.type === 'person' ||
    name.type === 'people' ||
    name.type === 'dynasty' ||
    name.type === 'god';
  if (byName || tree.kind === 'after' || tree.kind === 'founder') {
    return { said: name.type === 'people' ? `the ${name.text}` : name.text, named: name.gloss };
  }
  const said =
    tree.kind === 'compound' && !name.pattern.includes('qualifier')
      ? translateCompound(tree.modifiers, tree.head, name.type, true)
      : name.translation;
  return { said: lower(said), named: e.english ? '' : name.text };
}

/** A text and every text with one letter less. */
function oneLess(text: string): string[] {
  const out = [text];
  for (let i = 0; i < text.length; i++) {
    if (i === 0 || text[i] !== text[i - 1]) out.push(text.slice(0, i) + text.slice(i + 1));
  }
  return out;
}
