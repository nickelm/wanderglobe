/**
 * What a class, a level and a people make of a fighter (P-066, part A; D-1216): its attributes, its
 * health and how hard its weapons strike. The player and the foes go by the same rule, and nothing
 * else about a people counts.
 */
import { attributesOf, withGiven } from '../rules';
import type { Attributes, Given, WeaponTypeId } from '../rules';
import { checkLevel, grown, healthAt, LEVELS, weaponPerSecond } from './levels';
import type { LineId } from './lines';
import { CLASSES } from './sheets';
import type { ClassId } from './sheets';

export interface Build {
  readonly class: ClassId;
  readonly level: number;
  /** Its people's id; a människa without one. */
  readonly people?: string | null;
  /**
   * The line a caster's points go to, which are enough for one (WP-2.206); left out, or of another
   * class, the one its sheet names.
   */
  readonly trains?: LineId;
  /**
   * It wears the best a level allows (D-1441): items that give the most to what its class grows by,
   * constitution, dexterity and quickness, and to its health. Without it, items that give nothing.
   */
  readonly geared?: boolean;
  /** The points its player gave out at the beginning (D-1704); none for a foe. */
  readonly given?: Given;
}

const FOR_ALL = ['constitution', 'dexterity', 'quickness'] as const;

export interface Built {
  readonly attributes: Attributes;
  readonly health: number;
}

export function build({ class: id, level, people, geared, given }: Build): Built {
  checkLevel(level);
  const sheet = CLASSES[id];
  const attributes = grown(withGiven(attributesOf(people), given), sheet.grows, level);
  const { heavy } = sheet;
  if (!geared)
    return {
      attributes,
      health: healthAt(level, sheet.health, attributes.constitution, { heavy }),
    };
  const added = Math.floor(LEVELS.items.attribute * level);
  const items = LEVELS.items.health * level;
  const more = { ...attributes };
  for (const a of new Set([...sheet.grows, ...FOR_ALL])) more[a] += added;
  const health = healthAt(level, sheet.health, attributes.constitution, { heavy, added, items });
  return { attributes: more, health };
}

/** The class whose blow with its own weapons is the measure of the others': 22 in the table. */
const PLAIN_DAMAGE = CLASSES.lightTank.damage.with.sword!;

/**
 * The one the figures in points of the tables are for: those of the beasts, the dead and the styles,
 * which have no class. Ours, as `COMBAT.player` and its weapon are.
 */
export const PLAIN = { class: 'lightTank', level: 30 } as const satisfies Build;

/**
 * What a figure of the tables is at a level, as a share (D-1238): health and blows grow for a wolf as
 * they do for a bärsärk of the människor, so that the two are as well matched at every level.
 */
export function shareAt(level: number): { health: number; blow: number } {
  checkLevel(level);
  return {
    health: build({ ...PLAIN, level }).health / build(PLAIN).health,
    blow: weaponPerSecond(level) / weaponPerSecond(PLAIN.level),
  };
}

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
  return weaponPerSecond(level) * LEVELS.against * factor;
}
