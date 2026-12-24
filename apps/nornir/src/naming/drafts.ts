/**
 * From a meaning to a name in one language (P-053, Section 3): the native words, the gloss and the
 * English come from the same tree here, so they cannot drift apart. Nothing in this file draws a
 * meaning or knows what other names there are; `service.ts` does.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import { canModify, concept, goTogether, HEADS } from './concepts';
import { CONCEPT_IDS, type ConceptId } from './conceptIds';
import { glossAffixed, title, translateCompound } from './english';
import { unlikeness, type AffixRole, type Tongue } from './language';
import { capital, clip, MAX_LETTERS, MAX_SYLLABLES, MIN_LETTERS, syllables, tidy } from './sounds';
import type { Morpheme, NameId, NameType } from './types';

/** The types whose English may run its words together where the name leads with its native form. */
const VILLAGE_LIKE: ReadonlySet<NameType> = new Set(['settlement', 'ruin']);

/** What a name is made of, kept so that another people can translate it. */
export type Tree =
  | { kind: 'compound'; modifiers: readonly ConceptId[]; head: ConceptId }
  | { kind: 'single'; concept: ConceptId }
  | { kind: 'affixed'; concept: ConceptId; role: AffixRole }
  | { kind: 'person'; parts: readonly ConceptId[]; role: 'female' | 'male' }
  | { kind: 'after'; base: NameId; head: ConceptId | null; role: AffixRole | null }
  /** A founder nobody recorded: a given name, and what he or she built. */
  | { kind: 'founder'; parts: readonly ConceptId[]; role: 'female' | 'male'; head: ConceptId }
  | { kind: 'composed' };

export interface Draft {
  /** The native words, as sounds. The first is the name proper where `main` does not say. */
  words: string[];
  main?: number;
  gloss: string;
  translation: string;
  pattern: string;
  tree: Tree;
  morphemes: Morpheme[];
  /** Added to tell the name from another: "Lower". */
  qualifier?: ConceptId;
}

/** The concepts a name is made of. */
export function uses(tree: Tree): readonly ConceptId[] {
  switch (tree.kind) {
    case 'compound':
      return [...tree.modifiers, tree.head];
    case 'single':
    case 'affixed':
      return [tree.concept];
    case 'person':
      return tree.parts;
    case 'founder':
      return [...tree.parts, tree.head];
    case 'after':
      return tree.head === null ? [] : [tree.head];
    default:
      return [];
  }
}

export function morpheme(t: Tongue, id: ConceptId): Morpheme {
  return { concept: id, form: t.spell(t.free[concept(id).index]), language: t.id };
}

export function compoundOf(
  t: Tongue,
  modifiers: readonly ConceptId[],
  head: ConceptId,
  q: { type: NameType; show?: 'native' | 'english' },
): Draft {
  const inOrder =
    t.palette.order === 'modifier' ? [...modifiers, head] : [head, ...[...modifiers].reverse()];
  const label = (id: ConceptId): string =>
    id === head ? 'head' : concept(id).kind === 'quality' ? 'quality' : 'thing';
  let words = [t.compound(modifiers, head)];
  if (t.spell(words[0]).length > MAX_LETTERS || syllables(words[0]) > MAX_SYLLABLES) {
    // Too long to say in one breath, it is written as two words where each can stand alone.
    const outer = modifiers[0];
    const rest = modifiers.slice(1);
    const core = rest.length > 0 ? t.compound(rest, head) : t.free[concept(head).index];
    const other = t.free[concept(outer).index];
    words = t.palette.order === 'modifier' ? [other, core] : [core, other];
    if (words.some((w) => t.spell(w).length < MIN_LETTERS)) words = [t.compound(modifiers, head)];
  }
  const spaced = q.show === 'english' && !VILLAGE_LIKE.has(q.type);
  return {
    words,
    gloss: inOrder.join(' + '),
    translation: translateCompound(modifiers, head, q.type, spaced),
    pattern: inOrder.map(label).join('+'),
    tree: { kind: 'compound', modifiers, head },
    morphemes: inOrder.map((id) => morpheme(t, id)),
  };
}

export function single(t: Tongue, id: ConceptId, type: NameType): Draft {
  return {
    words: [t.free[concept(id).index]],
    gloss: id,
    translation: title(
      `the ${concept(id).modifier}${concept(id).kind === 'quality' ? ' one' : ''}`,
    ),
    pattern: HEADS[type].has(id) ? 'head' : 'trait',
    tree: { kind: 'single', concept: id },
    morphemes: [morpheme(t, id)],
  };
}

export function affixed(t: Tongue, id: ConceptId, role: AffixRole, type: NameType): Draft {
  const c = concept(id);
  const affixes = t.affixes[role];
  // Which of its two suffixes a word takes is the word's own habit.
  const affix = affixes[c.index % affixes.length];
  const gloss = glossAffixed(id, type);
  return {
    words: [t.attach(t.stem[c.index], affix)],
    gloss,
    translation: `the ${title(gloss)}`,
    pattern: 'trait+suffix',
    tree: { kind: 'affixed', concept: id, role },
    morphemes: [morpheme(t, id)],
  };
}

export function personOf(
  t: Tongue,
  parts: readonly ConceptId[],
  role: 'female' | 'male',
  r: Rng,
): Draft {
  const [a, b] = parts;
  // Given names keep their parts in one order whatever the grammar: the wish, then its bearer.
  const stem =
    b === undefined
      ? t.stem[concept(a).index]
      : t.seam(t.stem[concept(a).index], t.stem[concept(b).index]);
  const x = concept(a);
  return {
    words: [t.attach(tidy(stem), r.pick(t.affixes[role]))],
    gloss: b === undefined ? a : `${a} + ${b}`,
    translation:
      b === undefined
        ? title(x.kind === 'quality' ? `the ${x.modifier} one` : x.noun)
        : title(`${x.modifier} ${concept(b).noun}`),
    pattern: b === undefined ? 'wish' : 'wish+bearer',
    tree: { kind: 'person', parts, role },
    morphemes: parts.map((id) => morpheme(t, id)),
  };
}

export function founderOf(
  t: Tongue,
  parts: readonly ConceptId[],
  role: 'female' | 'male',
  head: ConceptId,
  r: Rng,
): Draft {
  const p = personOf(t, parts, role, r);
  const who = capital(t.spell(p.words[0]));
  return {
    ...ownedBy(t, p.words[0], t.stem[concept(parts[0]).index], head),
    gloss: `${who}'s ${concept(head).noun} (${p.gloss})`,
    translation: title(`${who}'s ${concept(head).noun}`),
    pattern: 'founder+head',
    tree: { kind: 'founder', parts, role, head },
    morphemes: [...p.morphemes, morpheme(t, head)],
  };
}

/** "Hreska's hall" as a word, or as two if it runs long. */
export function ownedBy(
  t: Tongue,
  who: string,
  short: string,
  head: ConceptId,
): { words: string[] } {
  const h = concept(head).index;
  const first = t.palette.order === 'modifier';
  const genitive = t.affixes.genitive[0];
  const fits = (w: string): boolean => t.spell(w).length <= 10 && syllables(w) <= MAX_SYLLABLES;
  for (const base of [who, short, clip(short)]) {
    const word = first
      ? t.seam(t.attach(base, genitive), t.free[h])
      : t.seam(t.attach(t.stem[h], genitive), t.lenite(base));
    if (fits(word)) return { words: [tidy(word)] };
  }
  return { words: first ? [t.attach(who, genitive), t.free[h]] : [t.free[h], who] };
}

/**
 * What a people hears in another's name: pairs of its own words, the likest first, whatever they
 * mean, but not the pair the name was made of.
 */
export function mishear(
  t: Tongue,
  type: NameType,
  heard: string,
  tree: Tree,
): { modifier: ConceptId; head: ConceptId }[] {
  const heads = [...HEADS[type]].filter((id) => concept(id).kind !== 'quality');
  const first = t.palette.order === 'modifier';
  const forms = first ? t.stem : t.free;
  const headForms = heads.map((id) => [id, t.free[concept(id).index]] as const);
  const modifierForms = CONCEPT_IDS.map((id, i) => [id, forms[i]] as const).filter(([id]) =>
    canModify(id),
  );
  const before = new Set(uses(tree));
  const found: { cost: number; modifier: ConceptId; head: ConceptId }[] = [];
  for (let cut = 2; cut <= heard.length - 2; cut++) {
    const left = heard.slice(0, cut);
    const right = heard.slice(cut);
    const forHead = first ? right : left;
    const forModifier = first ? left : right;
    const modifiers = nearest(modifierForms, forModifier);
    for (const h of nearest(headForms, forHead)) {
      for (const m of modifiers) {
        if (!goTogether(m.id, h.id) || (before.has(m.id) && before.has(h.id))) continue;
        const cost = h.cost * forHead.length + m.cost * forModifier.length;
        found.push({ cost, modifier: m.id, head: h.id });
      }
    }
  }
  return found.sort(
    (a, b) =>
      a.cost - b.cost ||
      concept(a.head).index - concept(b.head).index ||
      concept(a.modifier).index - concept(b.modifier).index,
  );
}

/** The three words that sound most like what was heard, the likest first. */
function nearest(
  items: readonly (readonly [ConceptId, string])[],
  heard: string,
): { id: ConceptId; cost: number }[] {
  const best: { id: ConceptId; cost: number }[] = [];
  for (const [id, form] of items) {
    if (Math.abs(form.length - heard.length) > 2) continue;
    const cost = unlikeness(form, heard);
    if (best.length === 3 && cost >= best[2].cost) continue;
    let at = best.length;
    while (at > 0 && best[at - 1].cost > cost) at--;
    best.splice(at, 0, { id, cost });
    if (best.length > 3) best.pop();
  }
  return best;
}
