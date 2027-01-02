/**
 * The classes as data (WP-2.195; P-066, part A), headless and pure: the lines a class trains
 * (`lines.ts`), the sheets of the classes and their four bases (`sheets.ts`), the pattern of a style
 * line (`pattern.ts`), what a level is worth (`levels.ts`), and the fighter that class, level and
 * people make (`build.ts`).
 */
export { LINE_IDS, LINES, WEAPON_LINE } from './lines';
export type { LineId, LineKind } from './lines';
export {
  growthAt,
  grown,
  healthAt,
  LEVELS,
  lineCost,
  pointsAt,
  rankCost,
  weaponPerSecond,
} from './levels';
export type { HealthWith } from './levels';
export {
  BASE_IDS,
  BASES,
  callingOf,
  CLASS_IDS,
  CLASSES,
  classesOf,
  classFor,
  classNamed,
} from './sheets';
export type {
  BaseId,
  BaseSheet,
  ClassAbility,
  ClassId,
  ClassName,
  ClassSheet,
  DamageTable,
  Part,
} from './sheets';
export { allCallings, callingsOf, CLASS_PEOPLES, mayBe, peoplesFor } from './callings';
export { patternProblems, STYLE_LINES, STYLE_RANKS } from './pattern';
export type { Effect, Opening, StyleLine, StylePlace } from './pattern';
export { build, buildPerSecond, classFactor, PLAIN, shareAt } from './build';
export type { Build, Built } from './build';
export {
  armorWorn,
  evasionAt,
  fightsLeft,
  guardOf,
  heaviestAt,
  ranksAt,
  trainable,
  trainingWith,
} from './guard';
export type { Worn } from './guard';
export { GROWTH, grownStyle, LINE_STYLES, lineStyles, stylesOf } from './styles';
export type { LineStyle, LineStyleId, StyleEffect, StyleLineId, StyleOpening } from './styles';
export { CARES, caresAt, surgeAt } from './guard';
export type { Care } from './guard';
export {
  CASTING,
  concentrationFor,
  charmsOf,
  dexterityFactor,
  healsOf,
  holdsOf,
  illsOf,
  isSpell,
  manaOf,
  placed,
  spellLine,
  placedSecond,
  quickCastAt,
  spellName,
  SPELLS,
  spellsOf,
  strengthsOf,
  tending,
} from './spells';
export type { ShotId, Spell, SpellId, Strike, StrikeId } from './spells';
export { isShot, SHOT_IDS, SHOT_POINTS, SHOTS, shotsOf } from './shots';
export {
  concentrationOf,
  ONE_OF,
  readiness,
  STRENGTH_IDS,
  STRENGTHS,
  strengthsAt,
} from './strengths';
export type { Gifts, Strengthening, StrengthId } from './strengths';
export { HEAL_IDS, healRange, HEALS, healsAt, isHealer, RAISING, RENEWAL, SICKNESS } from './heals';
export type { Healing, HealId, Raising } from './heals';
export { BREAKS_FREE, HOLD_IDS, HOLD_SPELLS, HOLDS } from './holds';
export type { Hold, HoldId, Holding } from './holds';
export { DISEASE, ILL_IDS, ILLS, illsAt } from './ills';
export type { Ailing, IllId } from './ills';
export { CHARM_IDS, CHARMS, WARDS } from './charms';
export type { CharmId, Enchantment } from './charms';
