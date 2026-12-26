/**
 * What a level is worth (P-066, part A): the original's formulas over its 50 levels, on Nornir's 100.
 * Two of ours are one of its (D-1201), so a formula takes `level / 2`. Pure functions.
 */
import type { AttributeId, Attributes } from '../rules';

export const LEVELS = {
  most: 100,
  /** The level at which a character of a base class becomes one of a class (D-1149). */
  classAt: 5,
  /** Our levels to one of the original's (D-1201). */
  perOriginal: 2,
  /**
   * From the original's level 6 on the first of a class's three attributes grows at every level of
   * its, the second at every other and the third at every third: 45, 23 and 15 points at the end.
   */
  growth: { after: 5, every: [1, 2, 3] as const },
  /** A weapon's damage a second for one of a level (points): base + growth × the original's level. */
  weapon: { base: 1.2, growth: 0.3 },
  /**
   * The share of a blow that gets through to an enemy of any level and armor, until armor has its
   * rules (P-066, part B). Ours: with it a bärsärk of level 60 of the människor strikes as hard as
   * the player did before there were classes (D-707, `COMBAT.weapon`).
   */
  through: 0.7665,
  /** Health (points): base + the original's level × the class's value × constitution / `per`. */
  health: { base: 20, per: 250 },
} as const;

/** The original's level, in halves too, of one of ours. */
export const originalLevel = (level: number): number => level / LEVELS.perOriginal;

export function checkLevel(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > LEVELS.most)
    throw new RangeError(`classes: there is no level ${level}`);
  return level;
}

/** Points that the first, second and third attribute of a class have gained by a level. */
export function growthAt(level: number): readonly [number, number, number] {
  const { after, every } = LEVELS.growth;
  const over = Math.max(0, Math.floor(originalLevel(level)) - after);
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
  LEVELS.weapon.base + LEVELS.weapon.growth * originalLevel(level);

/** Health at a level, to a whole point. */
export const healthAt = (level: number, value: number, constitution: number): number =>
  Math.round(
    LEVELS.health.base + (originalLevel(level) * value * constitution) / LEVELS.health.per,
  );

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
