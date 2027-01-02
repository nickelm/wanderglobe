/**
 * How long a swing takes and what a blow does (WP-2.172), by Dark Age of Camelot's formulas as
 * P-057 has them, with the numbers of `numbers.ts`. Pure functions: whoever swings hands in its
 * weapons, its attributes and its haste.
 *
 *     swing = speed × (1 − (min(250, quickness) − 50) / 500) × (1 − gear) × (1 − haste),
 *             never under 1.5 s; the speed is the weapon's own, and gear is 10% at the most
 *     blow  = damage a second × speed × (0.94 + 0.03 × speed) × (1.1 + 0.005 × training, both hands)
 *             × (1 + attribute / 200), against the same at an attribute of 60
 *             × a draw by its training, against the mean of one fully trained (`training.ts`)
 *     style = (base + (training − the style's level) × growth) × swing × the same attribute and draw,
 *             on top of the blow
 *
 * Haste is in the first and not in the second: a hasted fighter strikes as hard, more often. It is a
 * fraction, and what comes from several sources adds; one that is slowed has a negative one. The style
 * (WP-2.173) takes the swing as it is after haste and the floor, so that haste brings it oftener and
 * makes it the lighter.
 */
import { RULES, WEAPONS } from './numbers';
import type { Attributes, AttributeId, WeaponRule, WeaponTypeId } from './numbers';
import { SPREAD } from './training';

/** A fighter's auto-attack, as the combat rules read it. */
export interface SwingSpec {
  /**
   * The swing (s) without haste and before the floor is laid under it: weapon and quickness, or a
   * beast's own. `hasted` makes of it the time that passes.
   */
  interval: number;
  /** The blow's least and most (points). */
  damage: readonly [number, number];
  windup: number;
  /** The arc its target must be in (rad). */
  arc: number;
  /** Its reach between the bodies' surfaces (m); the melee reach (`melee.reach`) when left out. */
  reach?: number;
  /** What it was made of; left out for one that strikes with no weapon (teeth, a dummy). */
  made?: SwingMade;
}

/** What a weapon's swing and blow are made of. */
export interface SwingMade {
  /** What it swings, the main hand's first: one weapon, or one in each hand. */
  readonly weapons: readonly WeaponTypeId[];
  /** How fast each of them is (s); the types' own speeds when left out. */
  readonly speeds?: readonly number[];
  /** What the gear worn takes off the swing: a fraction, capped by the rules. */
  readonly gear?: number;
  readonly attributes: Attributes;
  /** The weapons' damage a second, before speed, hands and attribute weigh in. */
  readonly perSecond: number;
}

/** Whether an item type's id is a weapon the rules know. */
export const isWeapon = (type: string): type is WeaponTypeId => Object.hasOwn(WEAPONS, type);

const rule = (type: WeaponTypeId): WeaponRule => WEAPONS[type];
const mean = (xs: readonly number[]): number => xs.reduce((s, x) => s + x, 0) / xs.length;

/** What a quickness makes of a weapon's speed: 1 at 50, 0.6 from 250 on. */
export function quicknessFactor(quickness: number): number {
  const { plain, most, per } = RULES.swing.quickness;
  return 1 - (Math.min(most, quickness) - plain) / per;
}

/** The time a swing takes (s) of one that is `interval` s without `haste`: never under the floor. */
export const hasted = (interval: number, haste: number): number =>
  Math.max(RULES.swing.least, interval * (1 - haste));

/** The time a swing takes (s) with a weapon of `speed`, by one of `quickness` with `haste`. */
export const swingTime = (speed: number, quickness: number, haste = 0): number =>
  hasted(speed * quicknessFactor(quickness), haste);

/**
 * The speed (s) of what is in the hands: with a weapon in each, the mean of the two, for the next
 * swing waits for both.
 */
export const speedOf = (weapons: readonly WeaponTypeId[], speeds?: readonly number[]): number =>
  mean(speeds ?? weapons.map((w) => rule(w).speed));

/** What the gear leaves of a swing: 1 without any that hastens, never under 0.9. */
export const gearFactor = (gear = 0): number => 1 - Math.max(0, Math.min(RULES.swing.gear, gear));

/** What a weapon of `speed` does in a blow (points) before its bearer's attribute counts. */
export function weaponDamage(
  perSecond: number,
  speed: number,
  bothHands = false,
  training: number = RULES.blow.training,
): number {
  const { speed: s, bothHands: b } = RULES.blow;
  const hands = bothHands ? b.base + b.growth * training : 1;
  return perSecond * speed * (s.base + s.growth * speed) * hands;
}

/** What `points` of the attribute a weapon goes by make of its blow: 1 at 60. */
export function attributeFactor(points: number): number {
  const { plain, per } = RULES.blow.attribute;
  return (1 + points / per) / (1 + plain / per);
}

/** The points of the attributes that what is in the hands goes by; with two weapons, their mean. */
export const attributeFor = (weapons: readonly WeaponTypeId[], attributes: Attributes): number =>
  mean(
    weapons.map((w) =>
      (Object.entries(rule(w).by) as [AttributeId, number][]).reduce(
        (sum, [id, share]) => sum + share * attributes[id],
        0,
      ),
    ),
  );

/**
 * The mean blow (points) of what is in the hands. With a weapon in each, one hit has both hands'
 * damage in it, as if of one weapon of their mean speed: the event stays one hit a swing, as it is
 * drawn, until phase 5 gives each hand its own.
 */
export function meanBlow({ weapons, speeds, attributes, perSecond }: SwingMade): number {
  const bothHands = weapons.length === 1 && rule(weapons[0]).bothHands === true;
  return (
    weaponDamage(perSecond, speedOf(weapons, speeds), bothHands) *
    attributeFactor(attributeFor(weapons, attributes))
  );
}

/**
 * How much of a plain blow the weapon in the left hand does, 0 without one there: the two hands' parts
 * are as what each weapon would do alone.
 */
export function secondShare({ made }: Pick<SwingSpec, 'made'>): number {
  if (made?.weapons.length !== 2) return 0;
  const [right, left] = made.weapons.map((w, i) =>
    weaponDamage(1, made.speeds?.[i] ?? rule(w).speed),
  );
  return left / (left + right);
}

/**
 * The auto-attack of one that swings weapons, its blow drawn from `range` against the mean
 * (`trainedRange`), or a `spread` either side of it.
 */
export function weaponSwing(
  made: SwingMade,
  how: {
    windup: number;
    arc: number;
    reach?: number;
    spread?: number;
    range?: readonly [number, number];
  },
): SwingSpec {
  const { spread = SPREAD, range = [1 - spread, 1 + spread], ...rest } = how;
  const blow = meanBlow(made);
  return {
    ...rest,
    interval:
      speedOf(made.weapons, made.speeds) *
      quicknessFactor(made.attributes.quickness) *
      gearFactor(made.gear),
    damage: [blow * range[0], blow * range[1]],
    made,
  };
}

/**
 * What `seconds` of a fighter's weapon are worth (points): the damage of an ability that goes beside
 * the swing. The weapon's speed is not in it, so that a slow one gains nothing by it.
 */
export function weaponSeconds(swing: SwingSpec, seconds: number): number {
  const { made } = swing;
  if (!made) return (seconds * mean(swing.damage)) / swing.interval;
  return seconds * made.perSecond * attributeShare(swing);
}

/** What the attributes make of whatever `swing` strikes with: 1 for one without a weapon. */
export const attributeShare = ({ made }: SwingSpec): number =>
  made ? attributeFactor(attributeFor(made.weapons, made.attributes)) : 1;

/** The share of its blow that is left to a fighter with `less` points of its attributes. */
export function weakened(swing: SwingSpec, less: Partial<Attributes>): number {
  const { made } = swing;
  const left = (id: AttributeId, points: number) => Math.max(0, points - (less[id] ?? 0));
  // Teeth go by strength, as a plain body's.
  if (!made) return attributeFactor(left('strength', RULES.blow.attribute.plain));
  const attributes = Object.fromEntries(
    Object.entries(made.attributes).map(([id, points]) => [id, left(id as AttributeId, points)]),
  ) as unknown as Attributes;
  return attributeFactor(attributeFor(made.weapons, attributes)) / attributeShare(swing);
}

/** What a style adds to the blow of the swing it goes with. */
export interface StyleRule {
  /**
   * Points for each second of the swing. The original's own scale, a tenth of level and class, is in
   * it, as it is in our weapons' damage a second.
   */
  readonly base: number;
  /** The points of training it is learned at, and what each further point adds to `base`. */
  readonly level?: number;
  readonly growth?: number;
}

/**
 * What a style adds (points) to a blow whose swing takes `every` s after haste and the floor.
 * `modifier` is what the blow has too: its attribute's share and its draw against the mean.
 */
export function styleDamage(
  { base, level = 0, growth = 0 }: StyleRule,
  every: number,
  modifier: number,
  training: number = RULES.blow.training,
): number {
  return (base + (training - level) * growth) * every * modifier;
}

/**
 * What a style costs (whole points of vigor) with a swing that takes `every` s after haste and the
 * floor, at `perSecond` for each second of it. This is the one place where it is rounded, and it is
 * rounded down: at no more a second than comes back, a style on every swing pays for itself, however
 * short the swing.
 */
export const styleVigor = (perSecond: number, every: number): number =>
  Math.floor(perSecond * every + 1e-6);

/** What a critical hit does to a blow, for a draw from 0 to 1: 1.1 to 2 times. */
export function criticalFactor(draw: number): number {
  const { least, most } = RULES.critical;
  return 1 + least + draw * (most - least);
}
