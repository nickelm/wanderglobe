/**
 * What a level is worth (P-066, part A): the original's formulas over its 50 levels, which are ours too
 * (D-1240). Pure functions.
 */
import type { AttributeId, Attributes } from '../rules';

export const LEVELS = {
  /** The last (design.md, Section 9). */
  most: 50,
  /** The level at which a character of a base class becomes one of a class (D-1149). */
  classAt: 5,
  /**
   * From level 6 on the first of a class's three attributes grows at every level, the second at every other and the third at every third: 45, 23 and 15 points at the end.
   */
  growth: { after: 5, every: [1, 2, 3] as const },
  /** A weapon's damage a second for one of a level (points): base + growth × level. */
  weapon: { base: 1.2, growth: 0.3 },
  /**
   * What stands in for the original's attribute against armor until armor has its rules (P-066, part
   * B): the same for every enemy. Ours: with it a fight between two of a level lasts as long as it
   * did before health was the original's (WP-2.203).
   */
  against: 2.3,
  /**
   * Health (points): `base` + level × the class's value × (`body` + constitution) /
   * `per` (D-1239). Of the constitution one has without items and spells, a point under 50 counts
   * double, and one over 50 only with the next; what items and spells add counts whole. A heavy
   * tank has 1% more for each level over `heavy`.
   */
  /** `plain`: the points a plain constitution stands for in health, by which one more is reckoned. */
  health: { base: 20, body: 150, per: 250, heavy: 40, plain: 210 },
  /**
   * The most that items may add for each level: to one attribute, and to health, as OpenDAoC has it
   * (D-1441). At 50 that is 75 points and 200 health. And the
   * share they take off a cast at the most.
   */
  items: { attribute: 1.5, health: 4, casting: 0.1 },
} as const;

export function checkLevel(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > LEVELS.most)
    throw new RangeError(`classes: there is no level ${level}`);
  return level;
}

/** Points that the first, second and third attribute of a class have gained by a level. */
export function growthAt(level: number): readonly [number, number, number] {
  const { after, every } = LEVELS.growth;
  const over = Math.max(0, level - after);
  // The first of every two and every three counts: 45 levels give 23 and 15.
  return every.map((n) => Math.ceil(over / n)) as unknown as readonly [number, number, number];
}

/** The attributes of one who began with `start` and has grown by `grows`, first to third. */
export function grown(start: Attributes, grows: readonly AttributeId[], level: number): Attributes {
  const by = growthAt(level);
  const out: Record<AttributeId, number> = { ...start };
  grows.forEach((id, i) => (out[id] += by[i]));
  return out;
}

/** The damage a second of a weapon fit for a level, before class, attribute and speed. */
export const weaponPerSecond = (level: number): number =>
  LEVELS.weapon.base + LEVELS.weapon.growth * level;

/** What one has beyond its own constitution: `heavy` a tank, `added` by items and spells, `items` health. */
export interface HealthWith {
  heavy?: boolean;
  /** Constitution from items and spells (points). */
  added?: number;
  /** Health from items (points). */
  items?: number;
}

/** Health at a level, in whole points as the original's: rounded down at each step. */
export function healthAt(
  level: number,
  value: number,
  constitution: number,
  { heavy = false, added = 0, items = 0 }: HealthWith = {},
): number {
  const { base, body, per, heavy: from } = LEVELS.health;
  const own = constitution < 50 ? 2 * constitution - 50 : 2 * Math.floor(constitution / 2);
  const health = Math.floor(base + (level * value * (body + own + added)) / per + 1e-9);
  const percent = heavy ? Math.max(0, level - from) : 0;
  return Math.floor((health * (100 + percent)) / 100 + 1e-9) + items;
}

/** What rank `n` of a line costs beyond the rank before it. */
export const rankCost = (rank: number): number => rank;

/** What a line costs from nothing to a rank: the rank n costs n points, and the first is given. */
export const lineCost = (rank: number): number => (rank * (rank + 1)) / 2 - (rank > 0 ? 1 : 0);

/**
 * All the points one of a level has had, at `figure` × the level for each level from 2 on. The whole
 * at once, so that nothing is lost of what the first four levels gave when the class comes.
 */
export const pointsAt = (level: number, figure: number): number =>
  Math.floor(figure * (lineCost(level) + 1e-9));
