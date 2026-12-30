/**
 * Which native forms will not do (P-053, Section 4). Every list is compiled once into tables that
 * cost a few lookups per name, since a history asks some hundred thousand times.
 *
 * Two folds bring spellings of one sound together: the soft one maps letters (c, k and q; ph and f;
 * y and i; w and v; z and s; x to ks), the full one also counts a doubled letter once.
 */
import {
  ANYWHERE,
  ENGLISH,
  LEADING,
  LISTS,
  paletteExclusions,
  WHOLE_ONLY,
  type ListId,
} from './lists';
import type { PaletteId } from './types';

export type Refusal = ListId | 'palette' | 'english';

const SOFT: readonly (readonly [RegExp, string])[] = [
  [/ph/g, 'f'],
  [/[cq]/g, 'k'],
  [/x/g, 'ks'],
  [/y/g, 'i'],
  [/w/g, 'v'],
  [/z/g, 's'],
];
const NEEDS_SOFT = /ph|[cqxywz]/;
export function softFold(word: string): string {
  if (!NEEDS_SOFT.test(word)) return word;
  let w = word;
  for (const [from, to] of SOFT) w = w.replace(from, to);
  return w;
}
const DOUBLED = /(.)\1+/g;
export const undouble = (word: string): string => word.replace(DOUBLED, '$1');
export const fold = (word: string): string => undouble(softFold(undouble(word)));

/** Finds any of a set of strings inside another in one pass per starting letter. */
class SubstringSet {
  private readonly next: Int32Array;
  private readonly ends: Uint8Array;

  constructor(words: readonly string[]) {
    const size = 1 + words.reduce((n, w) => n + w.length, 0);
    this.next = new Int32Array(size * 26);
    this.ends = new Uint8Array(size);
    let count = 1;
    for (const w of words) {
      let node = 0;
      for (let i = 0; i < w.length; i++) {
        const at = node * 26 + w.charCodeAt(i) - 97;
        if (this.next[at] === 0) this.next[at] = count++;
        node = this.next[at];
      }
      this.ends[node] = 1;
    }
  }

  within(text: string): boolean {
    for (let from = 0; from < text.length; from++) {
      let node = 0;
      for (let i = from; i < text.length; i++) {
        node = this.next[node * 26 + text.charCodeAt(i) - 97];
        if (node === 0) break;
        if (this.ends[node] === 1) return true;
      }
    }
    return false;
  }
}

/** Whether two words differ by one letter at most: added, lost or changed. */
export function withinOneEdit(a: string, b: string): boolean {
  if (a.length > b.length) return withinOneEdit(b, a);
  if (b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (i === a.length) return true;
  return a.length === b.length ? a.slice(i + 1) === b.slice(i + 1) : a.slice(i) === b.slice(i + 1);
}

/** Words within one edit of a listed one, found through the words with one letter left out. */
class NearSet {
  private readonly byForm = new Map<string, { word: string; list: Refusal }[]>();

  add(words: readonly string[], list: Refusal): void {
    for (const word of new Set(words)) {
      this.put(word, word, list);
      for (let i = 0; i < word.length; i++) {
        this.put(word.slice(0, i) + word.slice(i + 1), word, list);
      }
    }
  }

  private put(form: string, word: string, list: Refusal): void {
    const at = this.byForm.get(form);
    if (at === undefined) this.byForm.set(form, [{ word, list }]);
    else at.push({ word, list });
  }

  /** The list a word comes too near to, in any of its forms, or null. */
  near(word: string): Refusal | null {
    for (const form of nearForms(word)) {
      const list = this.nearForm(form);
      if (list !== null) return list;
    }
    return null;
  }

  private nearForm(word: string): Refusal | null {
    if (word.length < 4) return null;
    const whole = this.hit(word, word);
    if (whole !== null) return whole;
    for (let i = 0; i < word.length; i++) {
      const list = this.hit(word.slice(0, i) + word.slice(i + 1), word);
      if (list !== null) return list;
    }
    return null;
  }

  private hit(form: string, word: string): Refusal | null {
    const listed = this.byForm.get(form);
    if (listed === undefined) return null;
    return listed.find((l) => withinOneEdit(word, l.word))?.list ?? null;
  }
}

/** Listed words of this many letters or more are refused anywhere in a name. */
const SUBSTRING_FROM = 4;
/** And of this many or more, doubled letters counted once, also when one letter is off. */
const NEAR_FROM = 5;

const offensive = LISTS.offensive;
const long = offensive.filter((w) => w.length >= SUBSTRING_FROM);
const rawInside = new SubstringSet(long);
const softInside = new SubstringSet(long.map(softFold));
const fullInside = new SubstringSet(long.map(fold).filter((w) => w.length >= SUBSTRING_FROM));

/** Three-letter stems too ugly to stand anywhere, or at the head of a word: "tsex", "Huyek". */
const shortAnywhere = new RegExp(ANYWHERE.join('|'));
const shortLeading = new RegExp(`^(?:${LEADING.join('|')})`);
/** Read as spelled, but for x, which says ks. */
const shortStem = (word: string): boolean => {
  const w = word.includes('x') ? word.replace(/x/g, 'ks') : word;
  return shortAnywhere.test(w) || shortLeading.test(w);
};

/**
 * A word as the near misses read it: x is one letter there, or "Saxan" would be two edits from the
 * word it is one letter from.
 */
const nearForms = (word: string): readonly string[] => {
  const full = fold(word);
  if (!word.includes('x')) return [full];
  return [full, undouble(word.split('x').map(softFold).join('x'))];
};
const withX = (words: readonly string[], from: number): string[] =>
  words.flatMap(nearForms).filter((w) => w.length >= from);

const nearOffensive = new NearSet();
nearOffensive.add(withX(offensive, NEAR_FROM), 'offensive');
/** The offensive ones, and figures and franchises, for a borrowed hero with one letter changed. */
const nearAny = new NearSet();
nearAny.add(withX(offensive, NEAR_FROM), 'offensive');
for (const id of ['myth', 'franchise'] as const) {
  nearAny.add(withX(LISTS[id], NEAR_FROM + 1), id);
}

const whole = new Map<string, Refusal>();
for (const id of ['offensive', 'places', 'persons', 'myth', 'franchise', 'common'] as const) {
  for (const w of LISTS[id]) {
    const f = fold(w);
    if (!whole.has(f)) whole.set(f, id);
  }
}
// The long public lists count whole only: with a letter to spare they would leave no name at all.
for (const id of ['places', 'persons', 'myth', 'franchise'] as const)
  for (const w of WHOLE_ONLY[id]) if (!whole.has(fold(w))) whole.set(fold(w), id);
// Alone, an ending is a word of a real language too: "Stad", "Dal".
for (const e of LISTS.endings)
  if (e.length >= 3 && !whole.has(fold(e))) whole.set(fold(e), 'endings');
/** English words, matched as spelled: nearly any sound is like some English word. */
const english = new Set([...ENGLISH, 'test']);
/** An English word with one of the endings that make another: test, tester, testing. */
const derived = (word: string): boolean => {
  const stem = /^(.{3,}?)(?:er|ers|ing|ed)$/.exec(word)?.[1];
  return stem !== undefined && (english.has(stem) || english.has(`${stem}e`));
};
const uglyMorphemes = new Set(offensive.map(fold));

const ofPalette = new Map<PaletteId, ReadonlySet<string>>();
function exclusions(palette: PaletteId): ReadonlySet<string> {
  let set = ofPalette.get(palette);
  if (set === undefined) {
    set = new Set(paletteExclusions(palette).map(fold));
    ofPalette.set(palette, set);
  }
  return set;
}

/** Why one lower-case word may not stand in a name, or null. */
export function wordRefusal(word: string, palette?: PaletteId): Refusal | null {
  // The same roots and compounds are drawn again and again: a history asks some half a million times.
  let known = asked.get(palette);
  if (!known) asked.set(palette, (known = new Map()));
  let why = known.get(word);
  if (why === undefined) {
    if (known.size > 100_000) known.clear();
    known.set(word, (why = refuseWord(word, palette)));
  }
  return why;
}
const asked = new Map<PaletteId | undefined, Map<string, Refusal | null>>();

function refuseWord(word: string, palette?: PaletteId): Refusal | null {
  const soft = softFold(word);
  const full = fold(word);
  const listed = whole.get(full);
  if (listed !== undefined) return listed;
  if (shortStem(word)) return 'offensive';
  if (rawInside.within(word) || softInside.within(soft) || fullInside.within(full)) {
    return 'offensive';
  }
  const near = nearAny.near(word);
  if (near !== null) return near;
  for (const e of LISTS.endings) {
    if (word.length > e.length + 1 && word.endsWith(e)) return 'endings';
  }
  if (english.has(word) || derived(word)) return 'english';
  if (palette !== undefined && exclusions(palette).has(full)) return 'palette';
  return null;
}

/** Why a morpheme may not be used, or null: the offensive ones, whole or near. */
export function morphemeRefusal(morpheme: string): Refusal | null {
  let why = askedParts.get(morpheme);
  if (why === undefined) {
    if (askedParts.size > 100_000) askedParts.clear();
    const ugly = uglyMorphemes.has(fold(morpheme)) || shortStem(morpheme);
    askedParts.set(morpheme, (why = ugly ? 'offensive' : nearOffensive.near(morpheme)));
  }
  return why;
}
const askedParts = new Map<string, Refusal | null>();

/** Why a root may not enter a language: it must do both as a morpheme and alone. */
export function rootRefusal(root: string, palette: PaletteId): Refusal | null {
  return morphemeRefusal(root) ?? wordRefusal(root, palette);
}

/** The first refusal of a native form, word by word, or null. */
export function nativeRefusal(native: string, palette?: PaletteId): Refusal | null {
  for (const word of native.toLowerCase().split(/[^a-z]+/)) {
    if (word === '') continue;
    const why = wordRefusal(word, palette);
    if (why !== null) return why;
  }
  return null;
}
