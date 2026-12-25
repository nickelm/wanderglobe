/**
 * The player's auto-attack from what it holds and what people it is of (WP-2.172): the rules' swing
 * and blow (`../rules`) with the player's damage a second and wind-up (`COMBAT.weapon`). Whoever
 * knows what is in its hands (`heldWeapons`, `../items`) makes the swing and hands it to
 * `Combat.wield`.
 */
import { attributesOf, weaponSwing } from '../rules';
import type { SwingSpec, WeaponTypeId } from '../rules';
import { COMBAT } from './numbers';
import type { CombatNumbers } from './numbers';

/**
 * The swing of a player of `people` with `weapons`, the main hand's first. Empty hands strike as the
 * plain weapon does, a sword, until phase 5 says what a fist is worth; so does whoever has no
 * weapon named. Without a people it is a plain person, a människa.
 */
export function playerSwing(
  weapons: readonly WeaponTypeId[] = [],
  people: string | null = null,
  numbers: CombatNumbers = COMBAT,
): SwingSpec {
  const { perSecond, plain, windup, spread } = numbers.weapon;
  return weaponSwing(
    {
      weapons: weapons.length > 0 ? weapons : [plain],
      attributes: attributesOf(people),
      perSecond,
    },
    { windup, arc: numbers.melee.arc, spread },
  );
}
