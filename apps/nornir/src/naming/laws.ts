/**
 * The sound laws (P-053, Section 1): ordered rewrites with a context, of kinds common in real
 * languages. A law applies to every word of its language without exception; where a word must be
 * spared, as a word of one syllable is spared the loss of its vowel, the sparing is part of the law.
 */
import type { PaletteId } from './types';

export interface Law {
  id: string;
  /** For the viewer: "k becomes ch before e and i". */
  text: string;
  rules: readonly (readonly [RegExp, string | ((all: string, ...parts: string[]) => string)])[];
  weight: number;
}

const V = '[aeiouY]';
const K = '[^aeiouY]';
const law = (id: string, weight: number, text: string, ...rules: Law['rules'][number][]): Law => ({
  id,
  text,
  rules,
  weight,
});
const change =
  (pairs: Readonly<Record<string, string>>) =>
  (all: string): string =>
    pairs[all] ?? all;
/** Consonants a word can end in once the vowel after them is gone. */
const CLOSES = '(?:[lrnmskptgdvfSTCX]|rk|rn|rt|rm|rv|st|nd|nt|ld|lt|lm|sk|ss|ll|nn|tt|kk|rr|mm|pp)';

export const LAWS: readonly Law[] = [
  law('palatal-k', 3, 'k becomes ch before e and i', [/kk?(?=[ei])/g, 'C']),
  law('palatal-g', 2, 'g becomes y before e and i', [/(?<!^)gg?(?=[ei])/g, 'y'], [/^g(?=[ei])/, 'y']),
  law('assibilation', 2, 't becomes s before i', [/tt?(?=i)/g, 's']),
  law('sh-from-s', 1.5, 's becomes sh before i', [/ss?(?=i)/g, 'S']),
  law('st-sh', 2, 'st becomes sh', [/st/g, 'S']),
  law('st-ss', 2, 'st becomes ss inside a word', [new RegExp(`(?<=${V})st(?=${V}|$)`, 'g'), 'ss']),
  law('sk-sh', 2, 'sk becomes sh', [/sk/g, 'S']),
  law(
    'apocope',
    4,
    'a short vowel at the end of a longer word is lost',
    [new RegExp(`(?<=${V}${CLOSES})(?<!${V}{2}[^aeiouY]{2,})${V}$`), ''],
  ),
  law(
    'syncope',
    2,
    'the middle vowel of a long word is lost between l, r, n, m or s and one more consonant',
    [new RegExp(`(?<=^${K}*${V}+[lrnms])${V}(?=[ptkbdgszfvST]${V})`), ''],
  ),
  law(
    'voicing',
    3,
    'p, t and k become b, d and g between vowels',
    [new RegExp(`(?<=${V})[ptk](?=${V})`, 'g'), change({ p: 'b', t: 'd', k: 'g' })],
  ),
  law(
    'softening',
    2.5,
    'b, d and g become v, th and y between vowels',
    [new RegExp(`(?<=${V})[bdg](?=${V})`, 'g'), change({ b: 'v', d: 'T', g: 'y' })],
  ),
  law('final-devoicing', 2, 'b, d and g become p, t and k at the end of a word',
    [/(?<!n)[bdg]$/, change({ b: 'p', d: 't', g: 'k' })]),
  law('final-spirant', 1.5, 'k and t become kh and th at the end of a word after a vowel',
    [new RegExp(`(?<=${V})[kt]$`), change({ k: 'X', t: 'T' })]),
  law('long-o', 2.5, 'long o becomes u', [/oo/g, 'u']),
  law('long-a', 2, 'long a becomes o', [/aa/g, 'o']),
  law('long-e', 1.5, 'long e becomes i', [/ee/g, 'i']),
  law('smoothing', 3, 'ai and au become e and o', [/ai/g, 'e'], [/au/g, 'o']),
  law('ei-i', 1.5, 'ei and ie become i', [/ei|ie/g, 'i']),
  law('nasal-raising', 2, 'e and o become i and u before n and m',
    [/(?<![aeiouY])[eo](?=[nm])/g, change({ e: 'i', o: 'u' })]),
  law('umlaut', 2.5, 'a becomes e when the next syllable has i',
    [new RegExp(`(?<!${V})a(?=${K}{1,2}i)`, 'g'), 'e']),
  law('u-harmony', 1.5, 'a becomes o when the next syllable has u',
    [new RegExp(`(?<!${V})a(?=${K}{1,2}u)`, 'g'), 'o']),
  law('final-a', 1.5, 'a becomes e at the end of a word', [/(?<![aeiouY])a$/, 'e']),
  law('final-o', 1.5, 'o becomes u at the end of a word', [/(?<![aeiouY])o$/, 'u']),
  law('h-loss', 2, 'h is lost at the start of a word', [/^h(?=[aeiourlnmv])/, '']),
  law('k-h', 1.5, 'k becomes h at the start of a word before a vowel', [/^k(?=[aou])/, 'h']),
  law('p-f', 2, 'p becomes f, but not after s or beside itself', [/(?<![sp])p(?!p)/g, 'f']),
  law('t-th', 1.5, 't becomes th at the start of a word', [/^t(?![sS])/, 'T']),
  law('th-d', 1.5, 'th becomes d', [/T/g, 'd']),
  law('kh-h', 1.5, 'kh becomes h, and is lost at the end of a word', [/(?<=[aeiouY]{1})X$/, ''], [/X/g, 'h']),
  law('rhotacism', 2, 's becomes r between vowels', [new RegExp(`(?<=${V})s(?=${V})`, 'g'), 'r']),
  law('s-h', 1, 's becomes h at the start of a word before a vowel', [new RegExp(`^s(?=${V})`), 'h']),
  law('final-n', 1.5, 'n is lost at the end of a longer word',
    [new RegExp(`(?<=${V}${K}+${V})n$`), '']),
  law('final-s', 1.5, 's is lost at the end of a longer word',
    [new RegExp(`(?<=${V}${K}+${V})s$`), '']),
  law('nd-nn', 2, 'nd and mb become nn and mm', [/nd(?!r)/g, 'nn'], [/mb(?![rl])/g, 'mm']),
  law('ld-ll', 1.5, 'ld and lt become ll', [/l[dt](?!r)/g, 'll']),
  law('l-vocal', 1.5, 'al becomes au before a consonant', [/al(?=[ptkbdgsmnvfTS])/g, 'au']),
  law('degemination', 2, 'long consonants become short', [/([^aeiouY])\1/g, '$1']),
  law('rs-sh', 1.5, 'rs becomes sh', [/rs(?![ptk])/g, 'S']),
  law('cluster-kt', 1.5, 'kt and pt become tt, and ks becomes ss', [/[kp]t/g, 'tt'], [/ks/g, 'ss']),
  law('hr-loss', 1, 'h is lost before r and l', [/h(?=[rl])/g, '']),
  law('m-v', 1.5, 'm becomes v between vowels', [new RegExp(`(?<=${V})m(?=${V})`, 'g'), 'v']),
  law('breaking', 2, 'e becomes ie in a first syllable before one consonant',
    [new RegExp(`(?<=^[^aeiouYy])e(?=[lrnmtdksvg](?:${V}|$))`), 'ie']),
  law('breaking-o', 0.7, 'o becomes ua in a first syllable before l, r and n',
    [/(?<=^[^aeiouYw])o(?=[lrn])/, 'ua']),
  law('w-v', 1.5, 'w becomes v', [/w/g, 'v']),
  law('v-w', 1, 'v becomes w before a vowel at the start of a word', [new RegExp(`^v(?=${V})`), 'w']),
  law('y-i', 1.5, 'y becomes i', [/Y/g, 'i']),
  law('prothesis', 1.5, 'a word that begins with s and a consonant takes an e before it',
    [/^s(?=[ptkmnlv])/, 'es']),
  law('z-s', 1.5, 'z becomes s, and zh becomes sh', [/z/g, 's'], [/Z/g, 'S']),
  law('ts-s', 1.5, 'ts becomes s', [/ts/g, 's']),
  law('sh-s', 1, 'sh becomes s', [/S/g, 's']),
  law('a-o', 2.5, 'short a becomes o before l, m and n',
    [/(?<![aeiouY])a(?=[lmn])/g, 'o']),
  law('o-a', 2.5, 'short o becomes a', [/(?<![aeiouY])o(?![aeiouY])/g, 'a']),
  law('u-o', 2, 'short u becomes o', [/(?<![aeiouY])u(?![aeiouY])/g, 'o']),
  law('e-a', 2, 'short e becomes a before r and l', [/(?<![aeiouY])e(?=[rl])/g, 'a']),
  law('i-e', 2, 'short i becomes e', [/(?<![aeiouY])i(?![aeiouY])/g, 'e']),
  law('devoicing', 2, 'b, d and g become p, t and k', [/[bdg]/g, change({ b: 'p', d: 't', g: 'k' })]),
  law('spirants', 2.5, 'single p, t and k become f, th and kh after a vowel',
    [new RegExp(`(?<=${V})[ptk](?=${V}|$)`, 'g'), change({ p: 'f', t: 'T', k: 'X' })]),
  law('s-z', 1.5, 's becomes z between vowels', [new RegExp(`(?<=${V})s(?=${V})`, 'g'), 'z']),
  law('v-b', 1.5, 'v becomes b at the start of a word', [/^v/, 'b']),
  law('ch-sh', 1.5, 'ch becomes sh', [/C/g, 'S']),
]; // prettier-ignore

/** Pairs of which a language has one, since the second would undo the first. */
const UNDOING = [
  'v-w w-v', 'a-o o-a', 'breaking ei-i', 'voicing devoicing', 's-z z-s', 'sh-from-s sh-s', 't-th th-d',
  'softening th-d', 'spirants th-d', 'nasal-raising i-e', 'final-spirant th-d', 'k-h kh-h',
].map((pair) => pair.split(' ')); // prettier-ignore
export const undoes = (a: string, b: string): boolean =>
  UNDOING.some((pair) => a !== b && pair.includes(a) && pair.includes(b));

/** Laws a tradition's sound would not survive: they undo what makes it itself. */
export const SPARED: Readonly<Record<PaletteId, ReadonlySet<string>>> = {
  norse: new Set(['s-z', 'o-a', 'prothesis', 'syncope', 'breaking-o', 'sh-from-s', 'palatal-k', 'sh-s']),
  finnish: new Set(['devoicing', 'spirants', 's-z', 'v-b', 'voicing', 'softening', 'apocope', 'syncope', 'final-devoicing', 'palatal-k', 'st-sh', 'sk-sh', 'degemination', 'k-h', 'p-f', 't-th', 'sh-from-s', 'breaking-o', 'final-n']),
  celtic: new Set(['s-z', 'devoicing', 'prothesis', 'final-devoicing', 'y-i', 'p-f', 'th-d', 'sh-from-s', 'k-h']),
  english: new Set(['s-z', 'o-a', 'a-o', 'prothesis', 'syncope', 'breaking-o', 'palatal-k', 'sh-s', 'final-devoicing', 'v-b', 'w-v', 'k-h', 'p-f']),
  slavic: new Set(['spirants', 'v-b', 'h-loss', 't-th', 'p-f', 'final-spirant', 'prothesis', 'z-s', 'v-w', 'syncope', 'ch-sh', 's-h', 'st-ss']),
  baltic: new Set(['spirants', 'o-a', 'v-b', 'i-e', 'smoothing', 'ei-i', 'final-s', 'apocope', 't-th', 'p-f', 'final-spirant', 'prothesis', 'z-s', 'v-w', 's-h', 'l-vocal', 'syncope']),
  mediterranean: new Set(['i-e', 'v-b', 'spirants', 'apocope', 'th-d', 'palatal-g', 'st-sh', 'sk-sh', 'final-s', 'v-w', 'syncope', 'k-h', 'breaking-o', 'sh-from-s', 'rs-sh']),
  anatolian: new Set(['a-o', 'u-o', 'i-e', 'devoicing', 'degemination', 'umlaut', 'nasal-raising', 'u-harmony', 'final-a', 'ts-s', 'z-s', 'sh-s', 'w-v', 'apocope', 'breaking', 'breaking-o', 'p-f', 't-th', 'final-o', 'smoothing']),
  steppe: new Set(['breaking', 'breaking-o', 't-th', 'palatal-g', 'umlaut', 'u-harmony', 'prothesis', 'smoothing', 'h-loss', 'softening', 'sh-s']),
  open: new Set(['devoicing', 'spirants', 'u-o', 'apocope', 'syncope', 'smoothing', 'ei-i', 'h-loss', 'breaking', 'prothesis', 'final-a', 'z-s', 'w-v']),
  clipped: new Set(['spirants', 'devoicing', 's-z', 'v-b', 'softening', 'final-spirant', 'kh-h', 'h-loss', 'apocope', 'nd-nn', 'breaking', 'breaking-o', 'ts-s', 'cluster-kt', 'prothesis', 'z-s']),
}; // prettier-ignore

export function applyLaw(l: Law, phon: string): string {
  let w = phon;
  for (const [from, to] of l.rules) {
    // A function's extra arguments are the match's parts, which `change` ignores.
    w = typeof to === 'string' ? w.replace(from, to) : w.replace(from, to);
  }
  return w;
}
