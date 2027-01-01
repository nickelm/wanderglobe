/**
 * The slice's combat (WP-2.126, P-048 section 5, D-706, D-707, D-710, D-716): headless rules
 * with their numbers in one table, the events their host draws, and the refusals' words.
 */
export { Combat, Fighter, slotOf, STYLE_SLOTS } from './combat';
export type {
  Charging,
  CombatOptions,
  FighterSpec,
  StyleSlot,
  Side,
  StyleAccount,
  SwingState,
} from './combat';
export { castsBy, explainAttribute, explainHealth, explainMana } from './account';
export type { Account, Part, PartFrom } from './account';
export type { Held } from './strengths';
export { allSpells, arm } from './arm';
export { classSwing, playerSwing } from './weapon';
export type { Avoided, Guard, SwingAccount, SwingSpec } from '../rules';
export {
  IN_SHAPE,
  NO_SHAPE,
  SHAPE_GIFTS,
  shapeGift,
  SHAPE_RULE,
  ShapeClock,
  STAG_HEALTH,
  STAG_RULE,
} from './shapeClock';
export type { ShapeBearer, ShapeGift, ShapeRule } from './shapeClock';
export { querySight, SIGHT } from './sight';
export { conTo, isGray } from './conTo';
export { isAvoided, refusalText } from './events';
export type { Cast } from './casting';
export { CHARM_SLOTS, charmOffered, charmSlotOf, charmUntil } from './charms';
export type { CharmSlot } from './charms';
export { wanting } from './strengths';
export { isCharm } from './charms';
export type { Wanting } from './strengths';
export type {
  CastEnd,
  ChargeEnd,
  CombatAction,
  CombatEvent,
  HeldHow,
  HoldEnd,
  HeldStyle,
  MissReason,
  Refusal,
  RefusalReason,
  SprintEnd,
  TargetHow,
  Undone,
} from './events';
export { ABILITY_IDS, COMBAT, isStyle } from './numbers';
export type { AbilityId, AttackId, CombatNumbers, StyleId, StyleMode } from './numbers';
export {
  CHARGE_TRACE,
  arrowTrace,
  charmBurst,
  CRITICAL_COLORS,
  CRITICAL_TRACE,
  shapeMark,
  SPELL_COLORS,
  spellBurst,
  STYLE_TRACES,
  traceOf,
} from './traces';
export type {
  ChargeTrace,
  ClawTrace,
  EdgeTrace,
  ShapeMark,
  StyleTrace,
  TraceBurst,
  TraceColors,
  TraceSign,
  TraceWisp,
  TuskTrace,
} from './traces';
