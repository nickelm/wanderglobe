/**
 * How well one of a class defends itself (WP-2.196; P-066, part B): the ranks that a class has by a
 * level, and with what is in the hands and on the body the guard the rules read (`../rules`).
 */
import type { ArmorId, Guard, WeaponTypeId } from '../rules';
import { build } from './build';
import type { Build } from './build';
import { checkLevel, LEVELS, lineCost, pointsAt } from './levels';
import { LINE_IDS, LINES, WEAPON_LINE } from './lines';
import type { LineId } from './lines';
import { CLASSES } from './sheets';
import type { ClassId } from './sheets';

/** The lines a caster chooses one of: none for a class whose lines are more than spells. */
export function trainable(id: ClassId): readonly LineId[] {
  const { lines } = CLASSES[id];
  return lines.every((l) => LINES[l].kind === 'spells') ? lines : [];
}

/**
 * The ranks one has until a player spends points: those the sheet promises (`reaches`), in the
 * share its level is of the last, and what is left of the points in parrying where the class has it,
 * or else in its weapon where its sheet names none (the Shadowblade).
 */
export function ranksAt({ class: id, level, trains }: Build): Partial<Record<LineId, number>> {
  checkLevel(level);
  const { lines, points } = CLASSES[id];
  const chosen = trains && trainable(id).includes(trains) ? trains : null;
  const reaches = chosen ? { [chosen]: LEVELS.most } : CLASSES[id].reaches;
  const ranks: Partial<Record<LineId, number>> = {};
  let left = pointsAt(level, points);
  for (const line of LINE_IDS) {
    const last = reaches[line];
    if (!last) continue;
    ranks[line] = Math.max(1, Math.floor((last * level) / LEVELS.most));
    left -= lineCost(ranks[line]);
  }
  const weapon = lines.find((l) => WEAPON_LINES.includes(l));
  const rest = lines.includes('parry')
    ? 'parry'
    : weapon && !WEAPON_LINES.some((l) => ranks[l])
      ? weapon
      : null;
  if (rest) {
    let rank = 1;
    while (rank < level && lineCost(rank + 1) <= left) rank++;
    ranks[rest] = rank;
  }
  return ranks;
}

/** The lines of what is swung with a hand. */
const WEAPON_LINES: readonly LineId[] = ['sword', 'axe', 'hammer', 'spear'];

/**
 * The rank one has with a weapon: until a player spends points, any weapon has that of its class's
 * best weapon line (D-1244). 0 for a class that trains none.
 */
export function weaponRank(of: Build): number {
  const ranks = ranksAt(of);
  return Math.max(0, ...WEAPON_LINES.map((l) => ranks[l] ?? 0));
}

/**
 * How far one is trained with what is in its hands, as a share of its level (WP-2.215). Two weapons
 * count as the better of the weapon's line and the line of fighting with two, ours until there are
 * points to spend.
 */
export function trainingWith(of: Build, weapons: readonly WeaponTypeId[]): number {
  const { bow = 0, twoWeapons = 0 } = ranksAt(of);
  if (weapons.length > 0 && WEAPON_LINE[weapons[0]] === 'bow') return bow / of.level;
  return Math.max(weaponRank(of), weapons.length > 1 ? twoWeapons : 0) / of.level;
}

/**
 * Whether a class fights with this weapon in its left hand (D-1600): an axe and nothing else, by those who
 * train the left axe.
 */
export const fightsLeft = (id: ClassId, type: string): boolean =>
  type === 'axe' && CLASSES[id].lines.includes('twoWeapons');

/** How many ranks of evasion a class has by a level. */
export const evasionAt = ({ class: id, level }: Build): number =>
  CLASSES[id].abilities.find((a) => a.id === 'evasion')?.at.filter((l) => l <= level).length ?? 0;

/** Whether it evades from every side by a level, not only from before (D-1247). */
export const evadesAround = ({ class: id, level }: Build): boolean =>
  CLASSES[id].abilities.some((a) => a.id === 'advancedEvasion' && a.at[0] <= level);

/** How many attackers its shield stops: a large one three, a medium one two, a small one one. */
const attackersAt = ({ class: id, level }: Build): number =>
  !CLASSES[id].lines.includes('shield') ? 1 : level >= 10 ? 3 : 2;

const WEIGHTS: readonly ArmorId[] = ['cloth', 'leather', 'mail', 'plate'];

/** What one does for a friend beside it (P-066, part D). */
export const CARES = ['guard', 'protect', 'intercept'] as const;
export type Care = (typeof CARES)[number];

/** The rank a class has of each by a level, 0 for none. */
export function caresAt({ class: id, level }: Build): Record<Care, number> {
  const rank = (care: Care) =>
    CLASSES[id].abilities.find((a) => a.id === care)?.at.filter((l) => l <= level).length ?? 0;
  return { guard: rank('guard'), protect: rank('protect'), intercept: rank('intercept') };
}

/** The rank a class has of _Charge_ by a level, 0 for none (WP-2.205). */
export const surgeAt = ({ class: id, level }: Build): number =>
  CLASSES[id].abilities.find((a) => a.id === 'charge')?.at.filter((l) => l <= level).length ?? 0;

/** The heaviest armor a class may wear by a level. */
export const heaviestAt = ({ class: id, level }: Build): ArmorId =>
  CLASSES[id].armor.findLast(([from]) => level >= from)?.[1] ?? 'cloth';

/**
 * What a class counts as wearing until the game gives out armor (D-1244, ours): in plain clothes the
 * heaviest it may, in armor that armor, and no heavier than it may.
 */
export function armorWorn(of: Build, chest?: ArmorId): ArmorId {
  const most = heaviestAt(of);
  if (!chest || chest === 'cloth') return most;
  return WEIGHTS[Math.min(WEIGHTS.indexOf(chest), WEIGHTS.indexOf(most))];
}

export interface Worn {
  weapons: readonly WeaponTypeId[];
  shield: boolean;
  /** The weight of what is on its chest; cloth where nothing is. */
  armor?: ArmorId;
}

/** The guard of one of a class, level and people with that in its hands and on its body. */
export function guardOf(of: Build, { weapons, shield, armor = 'cloth' }: Worn): Guard {
  const ranks = ranksAt(of);
  const { dexterity, quickness } = build(of).attributes;
  const armed = weapons.some((w) => w !== 'bow');
  return {
    dexterity,
    quickness,
    evade: evasionAt(of),
    ...(evadesAround(of) ? { evadesAround: true } : {}),
    ...(armed && ranks.parry !== undefined ? { parry: ranks.parry } : {}),
    ...(shield ? { block: { rank: ranks.shield ?? 0, attackers: attackersAt(of) } } : {}),
    armor: { weight: armor, level: of.level },
  };
}
