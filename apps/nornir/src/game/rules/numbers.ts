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
    /** The most that what is worn takes off a swing, however much of it there is. */
    gear: 0.1,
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
   * The least and the most a blow does, as shares of its number, by how far one is trained with what
   * one strikes with: the training against one's own level. The maker's (grab bag of March 28, 2008),
   * and straight between: whoever is trained the better strikes the steadier, and the harder.
   */
  training: [
    { share: 0, least: 0.25, most: 1 },
    { share: 1 / 3, least: 0.5, most: 1 },
    { share: 2 / 3, least: 0.75, most: 1 },
    { share: 1, least: 1, most: 1.5 },
  ],
  /** What a critical hit adds in the original's Berserk: a draw between these shares of the blow. */
  critical: { least: 0.1, most: 1 },
} as const;

/** What the rules know of a type of weapon. */
export interface WeaponRule {
  /**
   * The swing (s) of a plain one in the hands of one with a quickness of 50 and without haste. Each
   * weapon has a speed of its own (`Item.speed`); this is that of one without.
   */
  readonly speed: number;
  /** The least and the most (s) that a weapon of the type is made with. */
  readonly speeds: readonly [number, number];
  /** The attributes its blow goes by, and how much of it by each: the shares sum to 1. */
  readonly by: Readonly<Partial<Record<AttributeId, number>>>;
  /** It takes both hands, and its blow is the heavier by the training with it. */
  readonly bothHands?: true;
}

const STRENGTH = { strength: 1 } as const;
const DEXTERITY = { dexterity: 1 } as const;
const THRUST = { strength: 0.5, dexterity: 0.5 } as const;

/**
 * Every weapon type of the items' table (`ITEM_TYPES`), by its id. There is no thrusting
 * blade yet; what thrusts goes by strength and dexterity in halves, as in the original. A bow is not
 * swung and has no share in the bonus of both hands. The ranges hold nine in ten of the original's
 * weapons of the kind, and the spear's own speed is the middle one of its (D-1344).
 */
export const WEAPONS = {
  dagger: { speed: 2.4, speeds: [2.2, 3.5], by: STRENGTH },
  sword: { speed: 3.6, speeds: [2.3, 4.3], by: STRENGTH },
  axe: { speed: 3.8, speeds: [2.7, 4.8], by: STRENGTH },
  mace: { speed: 3.9, speeds: [2.8, 4.3], by: STRENGTH },
  greatsword: { speed: 4.7, speeds: [4.5, 5.7], by: STRENGTH, bothHands: true },
  greataxe: { speed: 5.1, speeds: [4.6, 5.7], by: STRENGTH, bothHands: true },
  maul: { speed: 5.5, speeds: [4.5, 5.7], by: STRENGTH, bothHands: true },
  spear: { speed: 4.7, speeds: [3.9, 5.4], by: THRUST, bothHands: true },
  bow: { speed: 4.5, speeds: [4, 5.9], by: DEXTERITY },
  staff: { speed: 4.2, speeds: [3, 5], by: DEXTERITY, bothHands: true },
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
  firbolg: attributes(90, 60, 40, 40, 60, 60, 70, 60),
  troll: attributes(100, 70, 35, 35, 60, 60, 60, 60),
} as const satisfies Record<string, Attributes>;

/** The attributes of a people; the plain ones, a människa's, for an id that has no row. */
export const attributesOf = (people: string | null | undefined): Attributes =>
  (PEOPLE_ATTRIBUTES as Readonly<Record<string, Attributes>>)[people ?? 'human'] ??
  PEOPLE_ATTRIBUTES.human;
