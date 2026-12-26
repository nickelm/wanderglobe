/**
 * What a class, a level and a people make of a fighter (P-066, part A; D-1216): its attributes, its
 * health and how hard its weapons strike. The player and the foes go by the same rule, and nothing
 * else about a people counts.
 */
import { attributesOf } from '../rules';
import type { Attributes, WeaponTypeId } from '../rules';
import { checkLevel, grown, healthAt, LEVELS, weaponPerSecond } from './levels';
import { CLASSES } from './sheets';
import type { ClassId } from './sheets';

export interface Build {
  readonly class: ClassId;
  readonly level: number;
  /** Its people's id; a människa without one. */
  readonly people?: string | null;
}

export interface Built {
  readonly attributes: Attributes;
  readonly health: number;
}

export function build({ class: id, level, people }: Build): Built {
  checkLevel(level);
  const sheet = CLASSES[id];
  const attributes = grown(attributesOf(people), sheet.grows, level);
  return { attributes, health: healthAt(level, sheet.health, attributes.constitution) };
}

/** The class whose blow with its own weapons is the measure of the others': 22 in the table. */
const PLAIN_DAMAGE = CLASSES.lightTank.damage.with.sword!;

/** How hard a class strikes with a weapon against how hard a bärsärk does with an axe. */
export function classFactor(id: ClassId, weapon: WeaponTypeId): number {
  const { damage } = CLASSES[id];
  return (damage.with[weapon] ?? damage.other) / PLAIN_DAMAGE;
}

/**
 * The damage a second of the weapons in one's hands (points), as the rules' swing takes it
 * (`SwingMade.perSecond`): of a weapon fit for the level, by the class's table; two weapons' mean.
 */
export function buildPerSecond(
  { class: id, level }: Build,
  weapons: readonly WeaponTypeId[],
): number {
  checkLevel(level);
  const factor = weapons.reduce((sum, w) => sum + classFactor(id, w), 0) / weapons.length;
  return weaponPerSecond(level) * LEVELS.through * factor;
}
