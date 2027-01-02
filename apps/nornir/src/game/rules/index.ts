/**
 * The rules of attributes and swings (WP-2.172; P-057, D-1037, D-1038), headless and pure: their
 * numbers in one table (`numbers.ts`), the swing and the blow (`swing.ts`), and a swing taken apart
 * for an interface (`explain.ts`). They know no fighter, no foe and no item but by the id of its type.
 */
export { ATTRIBUTE_IDS, attributesOf, PEOPLE_ATTRIBUTES, RULES, WEAPONS } from './numbers';
export type { AttributeId, Attributes, WeaponRule, WeaponTypeId } from './numbers';
export {
  attributeFactor,
  attributeFor,
  attributeShare,
  criticalFactor,
  hasted,
  isWeapon,
  meanBlow,
  quicknessFactor,
  gearFactor,
  speedOf,
  styleDamage,
  styleVigor,
  swingTime,
  weaponDamage,
  secondShare,
  weaponSeconds,
  weaponSwing,
  weakened,
} from './swing';
export type { StyleRule, SwingMade, SwingSpec } from './swing';
export {
  ARMOR,
  armorFactor,
  blockChance,
  DEFENSE,
  evadeChance,
  explainDefense,
  parryChance,
} from './defense';
export type { ArmorId, ArmorOver, Avoided, DefenseAccount, Guard } from './defense';
export { conOf, CONS } from './conOf';
export type { Con } from './conOf';
export { explainSwing } from './explain';
export type { SwingAccount, SwingMood } from './explain';
export {
  evenly,
  give,
  POINTS,
  pointsLeft,
  priceAfter,
  priceOf,
  readGiven,
  withGiven,
} from './points';
export type { Given } from './points';
export { along, SPREAD, trainedRange } from './training';
