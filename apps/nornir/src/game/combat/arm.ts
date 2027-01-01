/**
 * What makes a fighter of a class (WP-2.220): its swing, health, guard, styles, cares, spells and mana
 * from its class, level and people, and from what it holds and wears. The player and the members of a
 * group are armed by it alike.
 */
import {
  BREAKS_FREE,
  build,
  caresAt,
  charmsOf,
  concentrationFor,
  guardOf,
  healsOf,
  holdsOf,
  LEVELS,
  illsOf,
  manaOf,
  quickCastAt,
  shotsOf,
  spellsOf,
  strengthsOf,
  stylesOf,
  surgeAt,
} from '../classes';
import type { Build, Spell, Worn } from '../classes';
import { RULES } from '../rules';
import type { SwingMade, WeaponTypeId } from '../rules';
import type { Combat } from './combat';
import { classSwing } from './weapon';

/** Makes the fighter `id` one of a class; told again at every change, in the middle of a fight too. */
export function arm(
  combat: Combat,
  id: string,
  of: Build,
  worn: Worn,
  made: Pick<SwingMade, 'speeds' | 'gear'> & {
    /** What its finds add to its health, as far as its level allows; the best gear has that in it. */
    health?: number;
  } = {},
): void {
  const { weapons } = worn;
  const { spec } = combat.get(id);
  spec.class = of.class;
  spec.breaksFree = of.level >= BREAKS_FREE;
  // The best gear hastens a swing as much as gear may (D-1441).
  const swing = of.geared ? { ...made, gear: RULES.swing.gear } : made;
  combat.wield(id, classSwing(weapons, of, swing));
  const finds = of.geared ? 0 : Math.min(made.health ?? 0, LEVELS.items.health * of.level);
  combat.endow(id, build(of).health + finds);
  combat.protect(id, guardOf(of, worn), of.level);
  combat.teach(id, stylesOf(of, worn), caresAt(of), surgeAt(of));
  combat.learn(id, allSpells(of, weapons), manaOf(of), quickCastAt(of), concentrationFor(of));
}

/** All the spells and shots one of a class has by its level with these weapons in hand. */
export const allSpells = (of: Build, weapons: readonly WeaponTypeId[]): Spell[] => [
  ...spellsOf(of),
  ...shotsOf(of, weapons),
  ...charmsOf(of),
  ...healsOf(of),
  ...holdsOf(of),
  ...illsOf(of),
  ...strengthsOf(of),
];
