/** The English side of a name: glosses, translations and the texts the game leads with. */
import { concept, isFeature, PLACE_WORD, withArticle } from './concepts';
import type { ConceptId } from './conceptIds';
import { nativeRefusal } from './filter';
import type { NameType } from './types';

const SMALL = new Set(['the', 'of', 'and', 'a', 'in', 'by']);
/** "the old ford" as a name: "the Old Ford". */
export const title = (s: string): string =>
  s.replace(/[A-Za-z']+/g, (w) => (SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)));

/** Names an English speaker runs together: "Stonemarsh", but "the Ashen Ford". */
const JOINED: ReadonlySet<NameType> = new Set(['settlement', 'land', 'wood', 'ruin', 'mountain']);
const oneBeat = (w: string): boolean =>
  /^[^aeiou]*[aeiou]{1,2}[^aeiou]*e?$/.test(w) && w.length < 7;

const runTogether = new Map<string, boolean>();
/** Whether two words may be written as one: "Seaford" and "Windmill" are taken, "the Sea Ford" is not. */
function joins(word: string): boolean {
  let free = runTogether.get(word);
  if (free === undefined) {
    free = nativeRefusal(word) === null;
    runTogether.set(word, free);
  }
  return free;
}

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
    if (runs && m.noun[m.noun.length - 1] !== h.noun[0] && joins(m.noun + h.noun)) {
      return title(m.noun + h.noun);
    }
  }
  if (modifiers.includes('god')) {
    // There is one god: "the Light of the God", not "the God's Light".
    const others = modifiers.filter((id) => id !== 'god').map((id) => `${concept(id).modifier} `);
    return title(`the ${others.join('')}${h.noun} of the god`);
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

const ORDINALS = `first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth
  thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth`.split(
  /\s+/,
);
const TENS = 'twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
/** 1 as "first", 21 as "twenty-first", 40 as "fortieth", 101 as "101st". */
export function ordinalWord(n: number): string {
  if (n <= 20) return ORDINALS[n - 1];
  const ones = n % 10;
  if (n < 100) {
    const ten = TENS[Math.floor(n / 10) - 2];
    return ones === 0 ? `${ten.slice(0, -1)}ieth` : `${ten}-${ORDINALS[ones - 1]}`;
  }
  const teen = Math.floor(n / 10) % 10 === 1;
  return `${n}${teen ? 'th' : (['th', 'st', 'nd', 'rd'][ones] ?? 'th')}`;
}
const NUMBERS = new Map(Array.from({ length: 98 }, (_, i) => [ordinalWord(i + 2), i + 2]));

/** "the War of the Ford" the second time: "the Second War of the Ford"; the time after, the third. */
export function again(text: string): string {
  const [, article, rest] = /^(the )?(.*)$/i.exec(text)!;
  const [word] = rest.split(' ', 1);
  const n = NUMBERS.get(word.toLowerCase());
  const next = ordinalWord((n ?? 1) + 1);
  const upper = rest[0] === rest[0].toUpperCase() ? next[0].toUpperCase() + next.slice(1) : next;
  return `${article ?? ''}${upper} ${n === undefined ? rest : rest.slice(word.length + 1)}`;
}

const CONNECTORS = 'of and by to from in at for with against between under near over on';
const AFTER_CONNECTOR = new RegExp(`\\b(?:${CONNECTORS.replace(/ /g, '|')}) (?:the )?$`);
const NEW_PHRASE = new RegExp(`^ (?:${CONNECTORS.replace(/ /g, '|')})\\b`);

/** A name in a composed one: what it is called, and what that means ('' where that says it all). */
export interface Slot {
  /** "the old ford", "Hreska". */
  said: string;
  /** "Garress", "wolf + gift". */
  aside: string;
  /** "Garress", for a slot that stands before a noun, as in "the {0} War". */
  name: string;
  /** "the old ford", what `name` means. */
  means: string;
}

/**
 * The meaning of "the War of {0}": "war of the old ford (Garress)", and of "the Second {0} War":
 * "second Garress war (Garress: the old ford)".
 */
export function glossTemplate(template: string, slots: readonly (Slot | string)[]): string {
  const asides: string[] = [];
  const text = lower(template)
    .replace(/^the /, '')
    .replace(/\{(\d+)\}/g, (all, i: string, at: number, whole: string) => {
      const slot = slots[Number(i)];
      if (typeof slot === 'string') return slot;
      const rest = whole.slice(at + all.length);
      const before = whole.slice(0, at);
      const alone =
        (rest === '' || !/^['\s]/.test(rest) || NEW_PHRASE.test(rest)) &&
        (before === '' || AFTER_CONNECTOR.test(before));
      if (alone) return slot.aside === '' ? slot.said : `${slot.said} (${slot.aside})`;
      if (slot.means !== '') asides.push(`${slot.name}: ${slot.means}`);
      return slot.name;
    })
    .replace(/\bthe the\b/g, 'the');
  return asides.length === 0 ? text : `${text} (${asides.join('; ')})`;
}

/** A gloss inside another's brackets: "children of Lare (joy)" as "children of Lare, joy". */
export const flat = (gloss: string): string => gloss.replace(/ \(/g, ', ').replace(/\)/g, '');
