/**
 * Words as sounds. Inside the naming layer a word is a string with one character per sound: small
 * letters say themselves, and capitals stand for the sounds English spells with two letters, S sh,
 * C ch, T th, X kh, G gh and Z zh; Y is the vowel of "bryn" and y the consonant of "yes". A doubled
 * character is a long sound. Sound laws and seams work on this form, and a language's spelling
 * turns it into the letters a player sees.
 */

export const isVowel = (c: string): boolean =>
  c === 'a' || c === 'e' || c === 'i' || c === 'o' || c === 'u' || c === 'Y';
const SONORANTS = new Set('lrmnyw');
const STOPS = new Set('ptkbdg');
const FRICATIVES = new Set('fvszSTXCZGhj');

/** Vowel pairs said in one breath. */
const GLIDES = new Set(['ai', 'au', 'ei', 'oi', 'ui', 'ae', 'oe', 'ou', 'eu', 'ie', 'uo', 'ea']);

export function syllables(phon: string): number {
  let n = 0;
  for (let i = 0; i < phon.length; i++) {
    if (!isVowel(phon[i])) continue;
    n++;
    if (i + 1 < phon.length && isVowel(phon[i + 1])) {
      if (phon[i] === phon[i + 1] || GLIDES.has(phon[i] + phon[i + 1])) i++;
    }
  }
  return n;
}

export interface Spelling {
  /** Sounds to letters where the default will not do; applied to the whole word in order. */
  rules: readonly (readonly [RegExp, string])[];
}

const DEFAULTS: Readonly<Record<string, string>> = {
  S: 'sh',
  C: 'ch',
  T: 'th',
  X: 'kh',
  Z: 'zh',
  G: 'gh',
  Y: 'y',
};
const DOUBLE = /(.)\1/;
/** What the default letters of a long consonant would misspell. */
const LONG_PAIRS: readonly (readonly [RegExp, string])[] = [
  [/SS/g, 'S'], [/CC/g, 'C'], [/TT/g, 'T'], [/XX/g, 'X'], [/ZZ/g, 'Z'],
  [/ii/g, 'i'], [/uu/g, 'u'], [/YY/g, 'Y'], [/ww/g, 'w'], [/yy/g, 'y'], [/hh/g, 'h'], [/jj/g, 'j'],
]; // prettier-ignore

/** A word's letters, in lower case. */
export function spell(phon: string, spelling: Spelling): string {
  let w = phon;
  if (DOUBLE.test(w)) for (const [from, to] of LONG_PAIRS) w = w.replace(from, to);
  for (const [from, to] of spelling.rules) w = w.replace(from, to);
  return /[A-Z]/.test(w) ? w.replace(/[A-Z]/g, (c) => DEFAULTS[c]) : w;
}

/** The run of consonants at a word's end or start. */
const tail = (w: string): string => /[^aeiouY]*$/.exec(w)![0];
const head = (w: string): string => /^[^aeiouY]*/.exec(w)![0];

export interface SeamHabits {
  /** A vowel put between two words that would clash; '' where the language would rather lose a sound. */
  bridge: string;
  /** Put between two vowels; '' drops the first vowel instead. */
  glide: string;
  /** Whether unlike stops may stand together, as in "tk". */
  stops: boolean;
}

/** Whether a run of consonants inside a word is easy to say. */
function easyRun(run: string, stops: boolean): boolean {
  if (run.length <= 1) return true;
  const single = run.replace(/(.)\1/g, '$1');
  if (single.length !== run.length) {
    // A long consonant may come before one more sound, or stand alone.
    return (
      single.length === 1 || (single.length === 2 && run[0] === run[1] && easyPair(single, stops))
    );
  }
  if (run.length === 2) return easyPair(run, stops);
  if (run.length > 3) return false;
  const [a, b, c] = run;
  if (SONORANTS.has(a) && a !== 'y' && a !== 'w') return easyPair(a + b, stops) && easyOnset(b + c);
  return (a === 's' || a === 'S') && STOPS.has(b) && (c === 'r' || c === 'l') && b + c !== 'tl';
}

function easyOnset(pair: string): boolean {
  return /^([ptkbdgfT][r]|[pkbgf]l|s[ptkmnlv]|[kg]v|[ktsdS]v|S[lmnr])$/.test(pair);
}

function easyPair(pair: string, stops: boolean): boolean {
  const [a, b] = pair;
  if (a === b) return true;
  if (b === 'h') return a === 'r' || a === 'l' || a === 'n';
  if (a === 'h') return SONORANTS.has(b) || b === 't' || b === 'k' || b === 'v';
  if (b === 'y') return !FRICATIVES.has(a) || a === 'v' || a === 's';
  if (a === 'y' || a === 'w') return !FRICATIVES.has(b);
  if (STOPS.has(a) && STOPS.has(b)) return stops || pair === 'kt' || pair === 'pt';
  if (a === 'n' && /[bpmf]/.test(b)) return false;
  if (a === 'm' && /[kgdtTrSX]/.test(b)) return false;
  if (SONORANTS.has(a)) return pair !== 'lr' && pair !== 'rw' && pair !== 'mw';
  if (FRICATIVES.has(a) && FRICATIVES.has(b)) return pair === 'sv' || pair === 'Sv';
  if (FRICATIVES.has(a) && STOPS.has(b)) return 'sSf'.includes(a) && 'ptk'.includes(b);
  if (STOPS.has(a) && FRICATIVES.has(b))
    return pair === 'ks' || pair === 'ps' || pair === 'ts' || pair === 'dz' || b === 'v';
  if (b === 'n' || b === 'm') return !(a === 'b' || a === 'p' || a === 'd' || a === 't');
  return pair !== 'tl' && pair !== 'dl';
}

/** One sound taking on the next: n before b is m, and unlike stops become a long one. */
function assimilate(run: string, stops: boolean): string {
  let r = run.replace(/n(?=[bpm])/, 'm').replace(/m(?=[kgdt])/, 'n');
  if (!stops) {
    r = r.replace(/([ptkbdg])([ptkbdg])/, (all, a: string, b: string) =>
      all === 'kt' || all === 'pt' || a === b ? all : b + b,
    );
  }
  return r;
}

/** Joins two morphemes as the language joins them, easing the seam until it can be said. */
export function join(a: string, b: string, habits: SeamHabits): string {
  if (a === '') return b;
  if (b === '') return a;
  const lastVowel = isVowel(a[a.length - 1]);
  if (lastVowel && isVowel(b[0])) {
    if (habits.glide !== '') return a + habits.glide + b;
    const cut = a.replace(/[aeiouY]+$/, '');
    return /[aeiouY]/.test(cut) ? join(cut, b, habits) : a + 'n' + b;
  }
  if (lastVowel || isVowel(b[0])) return a + b;
  let left = tail(a);
  const stem = a.slice(0, a.length - left.length);
  const right = head(b);
  const rest = b.slice(right.length);
  // One sound met by itself is one sound; a long one stays long only before a vowel or one more.
  const join1 = (l: string): string => (l.endsWith(right[0]) ? l.slice(0, -1) + right : l + right);
  // A breath is lost after any hard sound: kess and heem make "kesseem".
  if (right === 'h' && !SONORANTS.has(left[left.length - 1])) return a + rest;
  let run = assimilate(join1(left), habits.stops);
  if (easyRun(run, habits.stops)) return stem + run + rest;
  if (habits.bridge !== '') return a + habits.bridge + b;
  while (left.length > 0) {
    // The middle consonant goes first, then the last of the first word.
    left = left.length > 1 ? left.slice(0, -1) : '';
    run = left === '' ? right : assimilate(join1(left), habits.stops);
    if (easyRun(run, habits.stops)) return stem + run + rest;
  }
  return stem + right + rest;
}

const UNTIDY = /(.)\1|h/;
/** Repairs what a law or a suffix may leave: three of a letter, or a sound before h. */
export function tidy(phon: string): string {
  if (!UNTIDY.test(phon)) return phon;
  return phon
    .replace(/(.)\1\1+/g, '$1$1')
    .replace(/([ptkbdgszfSTCXZ])h/g, '$1')
    .replace(/([^aeiouY])\1(?=[^aeiouY]{2})/g, '$1');
}

const START =
  /^([^aeiouY]?|[ptkbdgfTvsS]r|[pkbgfsS]l|s[ptkmnv]|s[ptk]r|spl|[kgtdhS]v|[kg]n|hl|S[mn]|[kgtsdmnl]y|[zZvm][dlnr]|gw|ts|dz)$/;
const END =
  /^([^aeiouY]?|(.)\2|[lrnmy][ptkbdgfsSTCX]|r[nmlv]|l[mnv]|s[ptk]|[hX]t|kt|ks|ps|[lrn]st|[lrn]k[s]?|ng)$/;

/** Whether an English speaker can say a word: its edges, its inner runs and its vowels. */
export function sayable(phon: string, stops: boolean): boolean {
  if (!START.test(head(phon)) || !END.test(tail(phon))) return false;
  if (/[aeiouY]{4}|(.)\1\1|uY|Yu|Yi|iY|uo[aeiou]|[aeiou]Y|Y[aeiou]/.test(phon)) return false;
  for (const m of phon.slice(head(phon).length).matchAll(/[^aeiouY]{2,}(?=[aeiouY])/g)) {
    if (!easyRun(m[0], stops)) return false;
  }
  return true;
}

const HARD = /[SCZXGT]/g;
const HISSING = /[sSzZC](?!$)/g;
const THROATY = /[XG]/g;
const DOUBLED = /(.)\1/g;
/** Whether a word has more sh, ch, zh, kh, gh and th than a player can keep apart. */
export function knotted(phon: string): boolean {
  const w = phon.replace(DOUBLED, '$1');
  const count = (kind: RegExp): number => w.match(kind)?.length ?? 0;
  return count(HARD) >= 3 || count(HISSING) >= 3 || (count(THROATY) >= 2 && w.length > 5);
}

export const MIN_LETTERS = 3;
export const MAX_LETTERS = 11;
/** A compound longer than this is written as two words. */
export const JOINED_LETTERS = 10;
export const MAX_SYLLABLES = 4;

/** A word called short: its first syllable and the vowel after, "Sunio" as "Suni". */
export function clip(phon: string): string {
  return /^[^aeiouY]*[aeiouY]{1,2}[^aeiouY]+[aeiouY]/.exec(phon)?.[0] ?? phon;
}

export function capital(word: string): string {
  return word === '' ? word : word[0].toUpperCase() + word.slice(1);
}
