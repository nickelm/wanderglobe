/**
 * How a blow comes to nothing, and what armor takes from one that lands (WP-2.196; P-066, part B),
 * by Dark Age of Camelot's formulas. Pure functions.
 *
 *     evade  = 5% × rank + (dexterity + quickness − 100) / 40 %, 50% at the most
 *     parry  = 5% + rank / 2 % + (2 × dexterity − 100) / 40 %, 50% at the most; half of it against a
 *              weapon for both hands, and shared out among those who strike at one
 *     block  = 5% + rank / 2 % + (2 × dexterity − 100) / 40 %, 60% at the most; a shield stops no more
 *              attackers in a round than its size
 *     miss   = 13%
 *     armor  = (20 + its factor) / (1 − what it absorbs)
 *
 * They are asked in that order, each by a draw of its own. Against a weapon in each hand a quarter of
 * evasions and blocks fail. Only a blow from before is parried or blocked,
 * or evaded, but by one with the advanced evasion, who evades from every side.
 */
import type { SwingMade } from './swing';
import { WEAPONS } from './numbers';

export type Avoided = 'evaded' | 'parried' | 'blocked' | 'missed';

export const DEFENSE = {
  /** The arc before one in which one defends oneself (rad). */
  arc: Math.PI,
  evade: { rank: 0.05, most: 0.5 },
  parry: { base: 0.05, rank: 0.005, most: 0.5, bothHands: 0.5 },
  block: { base: 0.05, rank: 0.005, most: 0.6 },
  /** What dexterity (and quickness) over `plain` add: 1% for every 40 points. */
  attribute: { plain: 100, per: 4000 },
  /** The share of evasions and blocks that hold against a weapon in each hand. */
  twoWeapons: 0.75,
  /** A blow that nobody stops misses this often: the original's at equal bonuses of weapon and armor. */
  miss: 0.13,
} as const;

/** What one defends oneself with. All left out, it can still be missed. */
export interface Guard {
  dexterity?: number;
  quickness?: number;
  /** Ranks of evasion; none left out. */
  evade?: number;
  /** It evades from every side, as the original's light tanks do; others only from before. */
  evadesAround?: boolean;
  /** The rank of parrying, for one that can and holds a weapon to do it with. */
  parry?: number;
  /** The rank with a shield and how many attackers it stops, for one that has it in hand. */
  block?: { rank: number; attackers: number };
  /** What it wears and of what level; one without strikes and is struck as in leather of its level. */
  armor?: { weight: ArmorId; level: number };
}

/** By the items' `ArmorWeight`; mail is the original's chain. */
export type ArmorId = 'cloth' | 'leather' | 'mail' | 'plate';

/** What an armor absorbs, and its factor for each level of it. */
export const ARMOR: Readonly<Record<ArmorId, { absorbs: number; factor: number }>> = {
  cloth: { absorbs: 0, factor: 1 },
  leather: { absorbs: 0.1, factor: 2 },
  mail: { absorbs: 0.27, factor: 2 },
  plate: { absorbs: 0.34, factor: 2 },
};

const from = (points: number): number => (points - DEFENSE.attribute.plain) / DEFENSE.attribute.per;
const share = (x: number, most: number): number => Math.max(0, Math.min(most, x));

const hasTwo = (made?: SwingMade): boolean => (made?.weapons.length ?? 0) > 1;
const bothHands = (made?: SwingMade): boolean =>
  made?.weapons.length === 1 && 'bothHands' in WEAPONS[made.weapons[0]];

/** The chance to evade a blow struck with `by`; nothing for teeth. */
export function evadeChance({ evade = 0, dexterity = 50, quickness = 50 }: Guard, by?: SwingMade) {
  if (evade <= 0) return 0;
  const { rank, most } = DEFENSE.evade;
  return (
    share(rank * evade + from(dexterity + quickness), most) * (hasTwo(by) ? DEFENSE.twoWeapons : 1)
  );
}

/** The chance to parry a blow, with `attackers` at one. */
export function parryChance({ parry, dexterity = 50 }: Guard, by?: SwingMade, attackers = 1) {
  if (parry === undefined) return 0;
  const p = DEFENSE.parry;
  const chance = share(p.base + p.rank * parry + from(2 * dexterity), p.most);
  return (chance * (bothHands(by) ? p.bothHands : 1)) / Math.max(1, attackers);
}

/** The chance to block a blow of one of those the shield can stop. */
export function blockChance({ block, dexterity = 50 }: Guard, by?: SwingMade) {
  if (!block) return 0;
  const b = DEFENSE.block;
  const chance = share(b.base + b.rank * block.rank + from(2 * dexterity), b.most);
  return chance * (hasTwo(by) ? DEFENSE.twoWeapons : 1);
}

/** What an armor of a level weighs in the damage formula. */
const armorOf = (weight: ArmorId, level: number, over: ArmorOver = NONE): number =>
  (20 + ARMOR[weight].factor * level + over.factor) / (1 - ARMOR[weight].absorbs - over.absorbs);
/** What a spell lays over an armor (WP-2.213). */
export interface ArmorOver {
  factor: number;
  absorbs: number;
}
const NONE: ArmorOver = { factor: 0, absorbs: 0 };

/**
 * What armor makes of a blow of one of level `by`, against the same at leather of its own level, for
 * which our damages a second are meant (`LEVELS.against`): so heavier armor and a higher level take
 * from it what they do in the original. There the whole modifier is at most 3; `MODIFIER` is it for a
 * plain fighter, a class factor of 22 and an attribute of 60, for each level.
 */
export function armorFactor(armor: Guard['armor'], by: number, over?: ArmorOver): number {
  if (!armor) return 1;
  const own = armorOf('leather', by);
  const most = (3 * own) / (MODIFIER * by);
  return Math.min(most, own / armorOf(armor.weight, armor.level, over));
}
const MODIFIER = 2.2 * 1.3 * 1.5;
