/**
 * An independent reading of the filter's rules (P-053, Section 4), for the soak of a million names.
 * It was written from the proposal's text before its author had read `src/naming/filter.ts`, and it
 * shares nothing with the filter but the lists. It is slow and plain on purpose.
 */
import { LISTS, WHOLE_ONLY } from '../../src/naming/lists';
import type { ListId } from '../../src/naming/lists';

/** Spellings that sound alike, as one: c, k and q; ph and f; y and i; doubled letters. */
export function sound(word: string): string {
  const w = word.toLowerCase().replaceAll('ph', 'f').replaceAll('ck', 'k');
  let out = '';
  for (const c of w) {
    const s = c === 'c' || c === 'q' ? 'k' : c === 'y' ? 'i' : c;
    if (s !== out.at(-1)) out += s;
  }
  return out;
}

/** Whether one letter more, less or other makes one word of the other. */
export function isOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let from = 0;
  while (from < a.length && a[from] === b[from]) from++;
  let end = 0;
  while (end < Math.min(a.length, b.length) - from && a.at(-1 - end) === b.at(-1 - end)) end++;
  return Math.max(a.length, b.length) - from - end <= 1;
}

export interface Hit {
  list: ListId;
  /** The listed word. */
  word: string;
  how: 'whole' | 'inside' | 'near';
}

/** Lists whose words are refused with one letter changed too, from so many letters by sound (D-1333). */
const NEAR_FROM: Partial<Record<ListId, number>> = { offensive: 5, myth: 6, franchise: 6 };

interface Listed {
  list: ListId;
  word: string;
  sound: string;
}
const WHOLE: Listed[] = (Object.keys(LISTS) as ListId[]).flatMap((list) =>
  LISTS[list]
    .filter((word) => list !== 'endings' || word.length >= 3)
    .map((word) => ({ list, word, sound: sound(word) })),
);
const LONG: Listed[] = (['places', 'persons', 'myth', 'franchise'] as const).flatMap((list) =>
  WHOLE_ONLY[list].map((word) => ({ list, word, sound: sound(word) })),
);
const WHOLE_BY_SOUND = new Map([...LONG, ...WHOLE].map((l) => [l.sound, l]));
const INSIDE = WHOLE.filter((l) => l.list === 'offensive' && l.word.length >= 4);
const NEARBY = WHOLE.filter((l) => l.sound.length >= (NEAR_FROM[l.list] ?? Infinity));

/** Every reason to refuse one word of a name. */
export function hits(word: string): Hit[] {
  const w = word.toLowerCase();
  const s = sound(w);
  const out: Hit[] = [];
  const whole = WHOLE_BY_SOUND.get(s);
  if (whole) out.push({ list: whole.list, word: whole.word, how: 'whole' });
  for (const l of INSIDE)
    if (w.includes(l.word) || (l.sound.length >= 4 && s.includes(l.sound)))
      out.push({ list: l.list, word: l.word, how: 'inside' });
  for (const l of NEARBY)
    if (l.sound !== s && isOneEdit(l.sound, s))
      out.push({ list: l.list, word: l.word, how: 'near' });
  return out;
}
