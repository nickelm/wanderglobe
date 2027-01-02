/**
 * What makes a fighter what it is now (WP-2.291a), taken apart for an interface to print: where the
 * points of an attribute come from, and its health and its mana. From the rules' own functions, so that the parts
 * come to what is fought by; `tests/accounts.test.ts` holds them to it. Pure.
 */
import { build, isHealer, manaOf } from '../classes';
import type { Build, Gifts } from '../classes';
import { attributesOf } from '../rules';
import type { AttributeId } from '../rules';
import type { Fighter } from './combat';
import type { Held } from './strengths';

/** Where a part comes from; a `spell` says which. */
export type PartFrom =
  'people' | 'given' | 'level' | 'gear' | 'spell' | 'curse' | 'disease' | 'shape' | 'least';

export interface Part {
  from: PartFrom;
  /** Points, and under 0 for what takes some. */
  adds: number;
  held?: Held;
}

export interface Account {
  /** None of them is 0. */
  parts: Part[];
  total: number;
}

const account = (parts: readonly Part[], total: number): Account => ({
  parts: parts.filter((p) => p.adds !== 0),
  total,
});
const spells = (f: Fighter, kind: keyof Gifts): Part[] =>
  f.charmed.strengths.parts(kind).map(({ held, adds }) => ({ from: 'spell', adds, held }));
const bare = (of: Build): Build => ({ ...of, geared: false });

/** The attribute that a class's spells go by; null for one that casts none. */
export const castsBy = (of: Build): AttributeId | null =>
  manaOf(of) === 0 ? null : isHealer(of.class) ? 'piety' : 'intelligence';

/** The points a fighter has of an attribute at `now`. */
export function explainAttribute(f: Fighter, of: Build, id: AttributeId, now: number): Account {
  const start = attributesOf(of.people)[id];
  const given = of.given?.[id] ?? 0;
  const own = build(bare(of)).attributes[id];
  const geared = build(of).attributes[id];
  const parts: Part[] = [
    { from: 'people', adds: start },
    { from: 'given', adds: given },
    { from: 'level', adds: own - start - given },
    { from: 'gear', adds: geared - own },
  ];
  if (id === 'strength' || id === 'dexterity') {
    const { points, until } = f.charmed.curses[id];
    if (now < until) parts.push({ from: 'curse', adds: -points });
  }
  if (id === 'strength') parts.push({ from: 'disease', adds: -geared * f.ails.weaker(now) });
  if (id === 'strength' || id === 'constitution' || id === 'dexterity' || id === 'quickness')
    parts.push(...spells(f, id));
  if (id === castsBy(of)) parts.push(...spells(f, 'acuity'));
  const sum = parts.reduce((s, p) => s + p.adds, 0);
  // No curse takes more than there is.
  if (sum < 0) parts.push({ from: 'least', adds: -sum });
  return account(parts, Math.max(0, sum));
}

/** Its full health now. */
export function explainHealth(f: Fighter, of: Build): Account {
  const own = build(bare(of)).health;
  const shaped = f.spec.health * f.hale;
  const lent = f.full - shaped;
  const by = f.charmed.strengths.parts('constitution');
  const points = by.reduce((s, x) => s + x.adds, 0);
  return account(
    [
      { from: 'level', adds: own },
      { from: 'gear', adds: f.spec.health - own },
      { from: 'shape', adds: shaped - f.spec.health },
      ...by.map(({ held, adds }): Part => ({ from: 'spell', adds: (lent * adds) / points, held })),
    ],
    f.full,
  );
}

/** The most of its mana now; null for one without. */
export function explainMana(f: Fighter, of: Build): Account | null {
  if (!f.fullMana) return null;
  const own = manaOf(bare(of));
  return account(
    [
      { from: 'level', adds: own },
      { from: 'gear', adds: (f.spec.mana ?? 0) - own },
      ...spells(f, 'acuity'),
    ],
    f.fullMana,
  );
}
