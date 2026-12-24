/** The English side of a name: glosses, translations and the texts the game leads with. */
import { concept, isFeature, PLACE_WORD, withArticle } from './concepts';
import type { ConceptId } from './conceptIds';
import type { NameType } from './types';

const SMALL = new Set(['the', 'of', 'and', 'a', 'in', 'by']);
/** "the old ford" as a name: "the Old Ford". */
export const title = (s: string): string =>
  s.replace(/[A-Za-z']+/g, (w) => (SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)));

/** Names an English speaker runs together: "Stonemarsh", but "the Ashen Ford". */
const JOINED: ReadonlySet<NameType> = new Set(['settlement', 'land', 'wood', 'ruin', 'mountain']);
const oneBeat = (w: string): boolean =>
  /^[^aeiou]*[aeiou]{1,2}[^aeiou]*e?$/.test(w) && w.length < 7;

export function translateCompound(
  modifiers: readonly ConceptId[],
  head: ConceptId,
  type: NameType,
  spaced: boolean,
): string {
  const h = concept(head);
  if (modifiers.length === 1 && !spaced && JOINED.has(type)) {
    const m = concept(modifiers[0]);
    const runs =
      m.kind !== 'quality' && m.modifier === m.noun && oneBeat(m.noun) && oneBeat(h.noun);
    if (runs && m.noun[m.noun.length - 1] !== h.noun[0]) return title(m.noun + h.noun);
  }
  return title(`the ${modifiers.map((m) => concept(m).modifier).join(' ')} ${h.noun}`);
}

/** What a trait and a suffix mean together: "high place", "place of wolves". */
export function glossAffixed(of: ConceptId, type: NameType): string {
  const c = concept(of);
  const word = PLACE_WORD[type] ?? 'place';
  if (type === 'people' || type === 'dynasty') {
    return c.kind === 'quality' ? `${c.modifier} ${word}` : `${word} of ${withArticle(c)}`;
  }
  if (c.kind === 'quality') return `${c.modifier} ${word}`;
  if (isFeature(of)) return `${word} ${type === 'mountain' ? 'of' : 'by'} ${withArticle(c)}`;
  return `${word} of ${c.id === 'sun' || c.id === 'moon' ? withArticle(c) : c.plural}`;
}

/** "the river" out of "the River", for a gloss. */
export const lower = (s: string): string => s.replace(/^The /, 'the ').toLowerCase();

const ORDINALS = words(`second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth
  thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth`);
function words(s: string): string[] {
  return s.trim().split(/\s+/);
}
/** "the War of the Ford" the second time: "the Second War of the Ford". `n` counts from 2. */
export function ordinal(text: string, n: number): string {
  const word = ORDINALS[n - 2];
  if (word === undefined) return `${text} (${n})`;
  const upper = word[0].toUpperCase() + word.slice(1);
  return /^the /i.test(text) ? `${text.slice(0, 4)}${upper} ${text.slice(4)}` : `${upper} ${text}`;
}
export function ordinalGloss(gloss: string, n: number): string {
  return `${ORDINALS[n - 2] ?? `${n}th`} ${gloss}`;
}
