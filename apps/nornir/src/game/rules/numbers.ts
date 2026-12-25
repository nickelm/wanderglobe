/**
 * The numbers of the rules of attributes and swings (WP-2.172; P-057, D-1037, D-1038), in one
 * table as `COMBAT` and `FOES` are. SI throughout (Rule 1): speeds and times in seconds, damage in
 * points; haste, spread and critical bonus are fractions.
 *
 * The formulas' constants are Dark Age of Camelot's, as its players measured them (P-057 names each
 * source); they are not for tuning. The weapons' speeds are ours, within the original's range
 * (D-1065), and so is every damage a second, which stands with whoever swings (`COMBAT.weapon`,
 * `FOES.variants`).
 */

/** The eight attributes, the original's (D-1038). */
export const ATTRIBUTE_IDS = [
  'strength',
  'constitution',
  'dexterity',
  'quickness',
  'intelligence',
  'piety',
  'empathy',
  'charisma',
] as const;
export type AttributeId = (typeof ATTRIBUTE_IDS)[number];
export type Attributes = Readonly<Record<AttributeId, number>>;

export const RULES = {
  swing: {
    /** No swing is shorter than this, whatever the weapon and the haste (s). */
    least: 1.5,
    /** Quickness over `plain` takes a share of 1/`per` a point off a swing; over `most` no more. */
    quickness: { plain: 50, most: 250, per: 500 },
  },
  blow: {
    /** A slow weapon's blow is heavier than its speed alone makes it: base + growth × speed. */
    speed: { base: 0.94, growth: 0.03 },
    /** A weapon that takes both hands: base + growth × points of training. */
    bothHands: { base: 1.1, growth: 0.005 },
    /**
     * The points of training everyone has until phase 5 brings training: none. So a weapon for both
     * hands does a tenth more, and nobody has a skill that no rule gives yet.
     */
    training: 0,
    /**
     * The attribute a weapon goes by does 1 + points / `per`, against what it does at `plain`: the
     * plain fighter's factor is 1, and a damage a second means what it says.
     */
    attribute: { plain: 60, per: 200 },
  },
  /**
   * A blow is a draw between these, against their mean: the original's for one trained as far as the
   * enemy's level. It lies within a sixth either side of the blow (it was a tenth, D-829).
   */
  spread: { least: 1.25, most: 1.75 },
  /** What a critical hit adds in the original's Berserk: a draw between these shares of the blow. */
  critical: { least: 0.1, most: 1 },
} as const;

/** The plain spread as a share of the blow either side of its mean: a sixth. */
export const SPREAD =
  (RULES.spread.most - RULES.spread.least) / (RULES.spread.most + RULES.spread.least);

/**
 * How hard a class strikes with its own weapons, all else equal: the original's damage table
 * (Warrior 23, Berserker 22, Hunter's bow 22, Shadowblade 18; D-1215). Of two fighters with the same
 * weapon and attributes, their blows are as these to each other. Runristare, besvärjare and helare
 * live by spells and get theirs with their sheets (P-066).
 */
export const CLASS_DAMAGE = { tank: 23, lightTank: 22, archer: 22, assassin: 18 } as const;

/** What the rules know of a type of weapon. */
export interface WeaponRule {
  /** Its swing (s) in the hands of one with a quickness of 50 and without haste. */
  readonly speed: number;
  /** The attributes its blow goes by, and how much of it by each: the shares sum to 1. */
  readonly by: Readonly<Partial<Record<AttributeId, number>>>;
  /** It takes both hands, and its blow is the heavier by the training with it. */
  readonly bothHands?: true;
}

const STRENGTH = { strength: 1 } as const;
const DEXTERITY = { dexterity: 1 } as const;

/**
 * Every weapon type of the items' table (`ITEM_TYPES`), by its id. There is no spear and no thrusting
 * blade yet; the original has them go by strength and dexterity in halves (`by`). A bow is not swung
 * and has no share in the bonus of both hands.
 */
export const WEAPONS = {
  dagger: { speed: 2.4, by: STRENGTH },
  sword: { speed: 3.6, by: STRENGTH },
  axe: { speed: 3.8, by: STRENGTH },
  mace: { speed: 3.9, by: STRENGTH },
  greatsword: { speed: 4.7, by: STRENGTH, bothHands: true },
  greataxe: { speed: 5.1, by: STRENGTH, bothHands: true },
  maul: { speed: 5.5, by: STRENGTH, bothHands: true },
  bow: { speed: 4.5, by: DEXTERITY },
  staff: { speed: 4.2, by: DEXTERITY, bothHands: true },
} as const satisfies Record<string, WeaponRule>;
export type WeaponTypeId = keyof typeof WEAPONS;

const attributes = (
  strength: number,
  constitution: number,
  dexterity: number,
  quickness: number,
  intelligence: number,
  piety: number,
  empathy: number,
  charisma: number,
): Attributes => ({
  strength,
  constitution,
  dexterity,
  quickness,
  intelligence,
  piety,
  empathy,
  charisma,
});

/** What a member of each people starts with, by its id (`PEOPLES`): 480 points in all (P-057). */
export const PEOPLE_ATTRIBUTES = {
  human: attributes(60, 60, 60, 60, 60, 60, 60, 60),
  dvarg: attributes(60, 80, 50, 50, 60, 60, 60, 60),
  alv: attributes(40, 40, 75, 75, 70, 60, 60, 60),
  vatte: attributes(50, 50, 70, 70, 60, 60, 60, 60),
  troll: attributes(100, 70, 35, 35, 60, 60, 60, 60),
} as const satisfies Record<string, Attributes>;

/** The attributes of a people; the plain ones, a människa's, for an id that has no row. */
export const attributesOf = (people: string | null | undefined): Attributes =>
  (PEOPLE_ATTRIBUTES as Readonly<Record<string, Attributes>>)[people ?? 'human'] ??
  PEOPLE_ATTRIBUTES.human;
