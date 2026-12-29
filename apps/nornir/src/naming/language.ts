/**
 * One language: its sounds, its root for every concept, the way it builds names, and the laws that
 * have changed it (P-053, Section 1). A proto-language coins its whole lexicon when it is founded,
 * so no request can change what a word is; a daughter copies her parent's as it stands that day.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import { CONCEPTS, concept, type Concept } from './concepts';
import type { ConceptId } from './conceptIds';
import { fold, morphemeRefusal, rootRefusal } from './filter';
import { applyLaw, LAWS, SPARED, undoes, type Law } from './laws';
import { ECHOES, PALETTES, type Palette } from './palettes';
import { isVowel, join, sayable, spell, tidy } from './sounds';
import type { LanguageId, PaletteId, SoundLaw } from './types';

type Table = readonly (readonly [string, number])[];

/** "k5 t4 -2": sounds and weights, "-" for none. */
function table(text: string): Table {
  if (text === '') return [['', 1]];
  return text.split(' ').map((item) => {
    const m = /^(\D+)([\d.]+)$/.exec(item);
    if (m === null) throw new Error(`Bad palette entry: ${item}`);
    return [m[1] === '-' ? '' : m[1], Number(m[2])] as const;
  });
}

export function weighted<T>(r: Rng, items: readonly (readonly [T, number])[]): T {
  let total = 0;
  for (const [, w] of items) total += w;
  let x = r.nextFloat() * total;
  for (const [item, w] of items) {
    x -= w;
    if (x < 0) return item;
  }
  return items[items.length - 1][0];
}

/** Each language takes its own share of the palette's sounds, so two of one palette differ. */
function share(r: Rng, t: Table, keep: number): Table {
  if (t.length < 5) return t;
  const kept: (readonly [string, number])[] = [];
  for (const [s, w] of t) {
    const stays = w >= 4 || r.chance(keep);
    const scaled = w * r.range(0.5, 1.6);
    if (stays) kept.push([s, scaled]);
  }
  return kept.length >= 4 ? kept : t;
}

type Slot = 'O' | 'V' | 'W' | 'K' | 'M' | 'F' | 'E';
export type AffixRole = 'place' | 'water' | 'people' | 'dynasty' | 'genitive' | 'female' | 'male';
const ROLES: readonly (readonly [AffixRole, number])[] = [
  ['place', 2],
  ['water', 2],
  ['people', 1],
  ['dynasty', 2],
  ['genitive', 1],
  ['female', 3],
  ['male', 3],
];

/** What a law could not do: a root it would have made unsayable or ugly. */
export interface LawException {
  law: string;
  concept: ConceptId;
  why: 'taboo' | 'unsayable';
}

/** A language's words as they stood until a law changed them. */
interface Past {
  until: number;
  free: string[];
  stem: string[];
  affixes: Record<AffixRole, readonly string[]>;
}

export class Tongue {
  readonly palette: Palette;
  died = -1;
  label = '';
  /** Today's roots, by concept index: as a word of its own, and as a compound's first part. */
  free: string[] = [];
  stem: string[] = [];
  affixes: Record<AffixRole, readonly string[]>;
  linkAdjective: string;
  linkNoun: string;
  laws: (SoundLaw & { id: string })[] = [];
  exceptions: LawException[] = [];
  /** A whole year, so that a law and a name of one year never disagree. */
  nextLaw: number;
  /** One object, so that a view of a past year (`at`) counts here too. */
  readonly tally: { draws: number; refused: Record<string, number> } = { draws: 0, refused: {} };
  private past: Past[] = [];
  private slots: Readonly<Record<Slot, Table>>;
  private readonly lawRng: Rng;
  private drawn = 0;

  constructor(
    readonly id: LanguageId,
    readonly key: string,
    readonly rng: Rng,
    palette: PaletteId,
    readonly ring: number,
    readonly parent: Tongue | null,
    readonly born: number,
  ) {
    this.palette = PALETTES[palette];
    this.lawRng = rng.fork('laws');
    if (parent === null) {
      const p = this.palette;
      const r = rng.fork('sounds');
      this.slots = {
        O: share(r, table(p.onsets), 0.7),
        V: share(r, table(p.vowels), 0.75),
        W: share(r, table(p.weak), 0.85),
        K: share(r, table(p.codas), 0.7),
        M: share(r, table(p.middles), 0.7),
        F: share(r, table(p.lasts), 0.8),
        E: table(p.endings),
      };
      const affixes: Partial<Record<AffixRole, readonly string[]>> = {};
      for (const [role, n] of ROLES) affixes[role] = some(r, p[role], n);
      this.affixes = affixes as Record<AffixRole, readonly string[]>;
      this.linkAdjective = r.pick(p.linkAdjective);
      this.linkNoun = r.pick(p.linkNoun);
      this.coinLexicon();
      this.nextLaw = Math.ceil(born + this.lawRng.range(120, 300));
    } else {
      const then = parent.at(born);
      this.slots = parent.slots;
      this.affixes = { ...then.affixes };
      this.linkAdjective = parent.linkAdjective;
      this.linkNoun = parent.linkNoun;
      this.free = [...then.free];
      this.stem = [...then.stem];
      this.laws = [...then.laws];
      // Two peoples part, and their speech soon follows.
      this.nextLaw = Math.ceil(born + this.lawRng.range(30, 160));
    }
  }

  /** Which family: the proto-language at its root. */
  get family(): Tongue {
    return this.parent === null ? this : this.parent.family;
  }

  /** The language as it was spoken in a year: itself, or a view with the words of that time. */
  at(year: number): Tongue {
    const then = this.past.find((p) => p.until > year);
    if (then === undefined) return this;
    const view = Object.create(this) as Tongue;
    view.free = then.free;
    view.stem = then.stem;
    view.affixes = then.affixes;
    view.laws = this.laws.filter((l) => l.year <= year);
    return view;
  }

  /** The years its words changed in, its birth first. */
  get turns(): number[] {
    return [...new Set([this.born, ...this.past.map((p) => p.until)])];
  }

  /** Takes back the laws after a year. */
  rewind(year: number): void {
    const then = this.at(year);
    [this.free, this.stem, this.affixes, this.laws] = [
      then.free,
      then.stem,
      then.affixes,
      then.laws,
    ];
    this.past = this.past.filter((p) => p.until <= year);
  }

  count(why: string | null): void {
    this.tally.draws++;
    if (why !== null) this.note(why);
  }

  /** Something the report should say that was no draw. */
  note(why: string): void {
    const { refused } = this.tally;
    refused[why] = (refused[why] ?? 0) + 1;
  }

  spell(phon: string): string {
    return spell(phon, this.palette.spelling);
  }

  private coinLexicon(): void {
    const taken = new Set<string>();
    const echo = this.palette.id in ECHOES ? (this.ring === 0 ? 0.75 : 0.35) : 0;
    const echoes = this.rng.fork('echoes');
    // The echoes first, so that no coined root takes their place.
    for (const c of CONCEPTS) {
      const word = ECHOES[this.palette.id]?.[c.id];
      if (echo === 0 || word === undefined || !echoes.chance(echo)) continue;
      const variant = echoes.pick(word.split(' '));
      this.free[c.index] = this.stem[c.index] = variant;
      taken.add(fold(this.spell(variant)));
    }
    for (const c of CONCEPTS) {
      if (this.free[c.index] !== undefined) continue;
      const root = this.coinRoot(c, `root/${c.id}`, taken);
      this.free[c.index] = root.free;
      this.stem[c.index] = root.stem;
      taken.add(fold(this.spell(root.free)));
      taken.add(fold(this.spell(root.stem)));
    }
  }

  /** The first draw of a concept's own stream that sounds like the language and passes the filter. */
  private coinRoot(
    c: Concept,
    stream: string,
    taken: ReadonlySet<string>,
  ): { free: string; stem: string } {
    const r = this.rng.fork(stream);
    const shapes = table(c.common ? this.palette.short : this.palette.rest);
    let last = { free: '', stem: '' };
    for (let n = 0; n < 400; n++) {
      const root = this.shape(r, weighted(r, shapes));
      const word = this.spell(root.free);
      const least = this.palette.id === 'open' || this.palette.id === 'finnish' ? 2 : 3;
      if (
        word.length < least ||
        word.length > (c.common ? 7 : 8) ||
        !sayable(root.free, this.palette.seams.stops) ||
        clumsy(root.free, this.palette.id)
      ) {
        this.note('root/sound');
        continue;
      }
      const part = this.spell(root.stem);
      const why = rootRefusal(word, this.palette.id) ?? morphemeRefusal(part);
      if (why !== null) {
        this.note(`root/${why}`);
        continue;
      }
      last = root;
      // Late in a long search a homophone will do, as it does in every language.
      if (n < 60 && (taken.has(fold(word)) || taken.has(fold(part)))) {
        this.note('root/taken');
        continue;
      }
      return root;
    }
    return last;
  }

  private shape(r: Rng, shape: string): { free: string; stem: string } {
    let w = '';
    let ending = '';
    for (const slot of shape) {
      if (slot === 'D') w += w;
      else if (slot === 'E') ending = weighted(r, this.slots.E);
      else w += weighted(r, this.slots[slot as Slot]);
    }
    w = this.harmonize(w);
    const free = tidy(ending === '' ? w : attachRaw(w, ending));
    return { free, stem: tidy(w) };
  }

  /** Later vowels follow the first, back with back and front with front. */
  harmonize(phon: string): string {
    const map = this.palette.harmony;
    if (map === undefined) return phon;
    const front = this.isFront(phon);
    let seen = false;
    let out = '';
    for (const c of phon) {
      const v = isVowel(c);
      out += v && seen && front ? (map[c] ?? c) : c;
      if (!v && out !== '' && /[aeiouY]/.test(out)) seen = true;
    }
    return out;
  }

  private isFront(phon: string): boolean {
    const first = /[aeiouY]/.exec(phon);
    return first !== null && 'eiY'.includes(first[0]);
  }

  /** The vowels an affix leaves open. */
  private fill(affix: string, phon: string): string {
    if (!/[AU]/.test(affix)) return affix;
    const vowels = phon.replace(/[^aeiouY]/g, '');
    const front = this.palette.harmony !== undefined && /[eiY]$/.test(vowels) && this.isFront(phon);
    return affix.replace(/A/g, front ? 'e' : 'a').replace(/U/g, front ? 'i' : 'u');
  }

  /** A word with a suffix: a final vowel gives way to one that comes. */
  attach(phon: string, affix: string): string {
    const a = this.fill(affix, phon);
    if (a === '') return phon;
    if (isVowel(a[0])) return tidy(attachRaw(phon, a));
    return tidy(join(phon, a, this.palette.seams));
  }

  /** Modifiers and a head as one word, in the language's order. */
  compound(modifiers: readonly ConceptId[], head: ConceptId): string {
    if (this.palette.order === 'modifier') {
      let w = '';
      for (const m of modifiers) w = this.seam(w, this.linked(m));
      return tidy(this.seam(w, this.free[concept(head).index]));
    }
    let w = this.stem[concept(head).index];
    for (const m of [...modifiers].reverse()) {
      const link = concept(m).kind === 'quality' ? this.linkAdjective : this.linkNoun;
      w = this.seam(link === '' ? w : attachRaw(w, link), this.lenite(this.free[concept(m).index]));
    }
    return tidy(w);
  }

  seam(a: string, b: string): string {
    return join(a, b, this.palette.seams);
  }

  private linked(m: ConceptId): string {
    const c = concept(m);
    const link = c.kind === 'quality' ? this.linkAdjective : this.linkNoun;
    const stem = this.stem[c.index];
    if (link === '') return stem;
    return isVowel(link[0]) ? attachRaw(stem, link) : join(stem, link, this.palette.seams);
  }

  lenite(phon: string): string {
    const map = this.palette.lenition;
    if (map === undefined) return phon;
    const two = map[phon.slice(0, 2)];
    if (two !== undefined) return two + phon.slice(2);
    const one = map[phon[0]];
    if (one === undefined || (one === '' && !isVowel(phon[1])) || !/[aeiouYrl]/.test(phon[1])) {
      return phon;
    }
    return one + phon.slice(1);
  }

  /** The law due next takes hold: every root and affix changes by it. Null if none would do. */
  change(): Law | null {
    const year = this.nextLaw;
    this.nextLaw += Math.ceil(this.lawRng.range(200, 350));
    const r = this.lawRng.fork(`${this.drawn++}`);
    const known = new Set(this.laws.map((l) => l.id));
    const spared = SPARED[this.palette.id];
    const left = LAWS.filter(
      (l) => !known.has(l.id) && !this.laws.some((x) => undoes(x.id, l.id)) && !spared.has(l.id),
    );
    // Of a few that would do, the one that changes most is the likeliest to be remembered.
    const found: (readonly [Law, number])[] = [];
    while (left.length > 0 && found.length < 6) {
      const l = weighted(
        r,
        left.map((x) => [x, x.weight] as const),
      );
      left.splice(left.indexOf(l), 1);
      const changed = this.effect(l);
      if (changed > 0) found.push([l, changed * changed]);
    }
    if (found.length === 0) return null;
    const l = weighted(r, found);
    this.past.push({ until: year, free: this.free, stem: this.stem, affixes: this.affixes });
    this.free = [...this.free];
    this.stem = [...this.stem];
    this.affixes = { ...this.affixes };
    this.apply(l);
    this.laws.push({ id: l.id, year, text: l.text });
    return l;
  }

  /** How many words a law changes; 0 if too few to notice, or if it runs words together or spoils them. */
  private effect(l: Law): number {
    let changed = 0;
    let bad = 0;
    const before = new Set<string>();
    const after = new Set<string>();
    for (const w of this.free) {
      const x = tidy(applyLaw(l, w));
      before.add(w);
      after.add(x);
      if (x === w) continue;
      changed++;
      if (!sayable(x, this.palette.seams.stops) || morphemeRefusal(this.spell(x)) !== null) bad++;
    }
    return changed >= 8 && bad <= 5 && before.size - after.size <= 7 ? changed : 0;
  }

  private apply(l: Law): void {
    for (const c of CONCEPTS) {
      const free = tidy(applyLaw(l, this.free[c.index]));
      const stem = tidy(applyLaw(l, this.stem[c.index]));
      if (free === this.free[c.index] && stem === this.stem[c.index]) continue;
      const ugly =
        morphemeRefusal(this.spell(free)) !== null || morphemeRefusal(this.spell(stem)) !== null;
      if (ugly) {
        // Speakers avoid what a word has come to sound like, and take another for the thing.
        const root = this.coinRoot(c, `taboo/${l.id}/${c.id}`, new Set());
        this.free[c.index] = root.free;
        this.stem[c.index] = root.stem;
        this.exceptions.push({ law: l.id, concept: c.id, why: 'taboo' });
        this.note('taboo');
      } else if (!sayable(free, this.palette.seams.stops)) {
        this.exceptions.push({ law: l.id, concept: c.id, why: 'unsayable' });
      } else {
        this.free[c.index] = free;
        this.stem[c.index] = stem;
      }
    }
    for (const [role] of ROLES) this.affixes[role] = this.affixes[role].map((a) => bend(l, a));
  }

  /** A foreign word as this language's speakers say it. */
  fit(phon: string): string {
    const own = new Set(this.free.join('') + this.stem.join(''));
    let w = '';
    for (const c of phon) w += own.has(c) ? c : (nearestSound(c, own) ?? '');
    w = this.harmonize(tidy(w));
    if (this.palette.id === 'open') w = w.replace(/[^aeiouY]+(?=[^aeiouY])/g, '');
    else w = this.easeInside(w);
    const end = this.palette.loanEnd;
    if (end !== undefined && !end.allowed.test(w)) w += end.add;
    return tidy(w);
  }

  /** Runs a borrowed word through the language's own seams, vowel by vowel. */
  private easeInside(phon: string): string {
    const parts = phon.match(/[^aeiouY]*[aeiouY]+[^aeiouY]*$|[^aeiouY]*[aeiouY]+/g);
    if (parts === null) return phon;
    let w = '';
    for (const p of parts) {
      const at = p.search(/[aeiouY]/);
      // The first consonant of a run closes the syllable before it.
      if (w !== '' && at > 1) w = this.seam(w + p[0], p.slice(1));
      else w += p;
    }
    return w;
  }
}

/** Words a language would smooth away: r twice, a long vowel before a cluster, "nin" and "tat". */
function clumsy(phon: string, palette: PaletteId): boolean {
  if (/r[aeiouY]+r|[aeiouY]{2}[^aeiouY]{2}$/.test(phon)) return true;
  if (palette === 'open') return /^[bpt](.)[bpt]\1$/.test(phon);
  return palette !== 'finnish' && /l[aeiouY]+l|^([^aeiouY])[aeiouY]+\1/.test(phon);
}

/** Puts an affix that begins with a vowel after a word, in place of a final vowel. */
function attachRaw(phon: string, affix: string): string {
  if (!isVowel(affix[0])) return phon + affix;
  const cut = phon.replace(/[aeiouY]+$/, '');
  return /[aeiouY]/.test(cut) ? cut + affix : phon + 'n' + affix;
}

function some(r: Rng, items: readonly string[], n: number): readonly string[] {
  const left = [...items];
  const out: string[] = [];
  while (out.length < n && left.length > 0) out.push(left.splice(r.int(left.length), 1)[0]);
  return out;
}

/** An affix under a law, as it stands after a plain syllable. */
function bend(l: Law, affix: string): string {
  if (affix === '' || /[AU]/.test(affix)) return affix;
  const before = isVowel(affix[0]) ? 'tar' : 'ta';
  const bent = tidy(applyLaw(l, before + affix));
  return bent.startsWith(before) && /[aeiouY]/.test(bent.slice(before.length))
    ? bent.slice(before.length)
    : affix;
}

/** Sounds that stand in for one a language lacks, the nearest first. */
const NEAR: Readonly<Record<string, string>> = {
  p: 'bfktm', b: 'pvmd', t: 'dTkps', d: 'tTnb', k: 'gXhtp', g: 'kGXydt', f: 'pvhb', v: 'wbfm',
  w: 'vub', s: 'zShT', z: 'sZd', S: 'sCzZ', C: 'StkjZ', T: 'tsd', X: 'hkG', Z: 'zSsj', G: 'gXkh',
  h: 'Xk', j: 'yzCZd', y: 'ij', l: 'rn', r: 'ln', m: 'nb', n: 'ml',
  a: 'oeui', e: 'iao', i: 'eYu', o: 'uae', u: 'oYi', Y: 'iue',
}; // prettier-ignore
const nearestSound = (c: string, own: ReadonlySet<string>): string | undefined =>
  [...(NEAR[c] ?? '')].find((x) => own.has(x));

/** Letters two sounds do not share, for judging how near two words are. */
function soundCost(a: string, b: string): number {
  if (a === b) return 0;
  if (isVowel(a) !== isVowel(b)) return 1.6;
  if ((NEAR[a] ?? '').includes(b)) return 0.4;
  return isVowel(a) ? 0.6 : 1;
}

/** Weighted edit distance of two words, over the longer one's length. */
export function unlikeness(a: string, b: string): number {
  let row: number[] = [];
  for (let j = 0; j <= b.length; j++) row.push(j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + soundCost(a[i - 1], b[j - 1])));
    }
    row = next;
  }
  return row[b.length] / Math.max(a.length, b.length, 1);
}
