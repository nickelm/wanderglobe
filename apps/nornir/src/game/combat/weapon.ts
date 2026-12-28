/**
 * The player's auto-attack from what it holds and what people it is of (WP-2.172): the rules' swing
 * and blow (`../rules`) with the player's damage a second and wind-up (`COMBAT.weapon`). Whoever
 * knows what is in its hands (`heldWeapons`, `../items`) makes the swing and hands it to
 * `Combat.wield`.
 */
import { build, buildPerSecond, trainingWith } from '../classes';
import type { Build } from '../classes';
import { attributesOf, trainedRange, weaponSwing } from '../rules';
import type { SwingMade, SwingSpec, WeaponTypeId } from '../rules';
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

/**
 * The swing of a player of a class and a level (WP-2.195), by its people's attributes as grown, and as
 * steady as its training with what it holds makes it (WP-2.215). `speeds` are those of the very
 * weapons, and `gear` what is worn takes off the swing (WP-2.218).
 */
export function classSwing(
  weapons: readonly WeaponTypeId[],
  of: Build,
  { speeds, gear }: Pick<SwingMade, 'speeds' | 'gear'> = {},
  numbers: CombatNumbers = COMBAT,
): SwingSpec {
  const { plain, windup } = numbers.weapon;
  const held = weapons.length > 0 ? weapons : [plain];
  return weaponSwing(
    {
      weapons: held,
      ...(speeds && speeds.length === weapons.length && speeds.length > 0 ? { speeds } : {}),
      ...(gear ? { gear } : {}),
      attributes: build(of).attributes,
      perSecond: buildPerSecond(of, held),
    },
    { windup, arc: numbers.melee.arc, range: trainedRange(trainingWith(of, held)) },
  );
}
