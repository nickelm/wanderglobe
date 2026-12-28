/**
 * The foes (WP-2.161, P-054): the kinds as data, with their Swedish names in four forms
 * (`kinds.ts`); the numbers in one table (`numbers.ts`); headless rules over WP-2.126's combat for
 * the foes on two legs and the bjära, each on its own character controller (`foes.ts`), with a
 * kind's own rules as an overlay (`overlays.ts`: the bärsärk's, the ulvhedin's and the
 * galtbärsärk's in `berserk.ts`, the huskarl's in `huskarl.ts`, the draug's in `draug.ts`, the bjära's in `bjara.ts`); the events
 * their host draws (`events.ts`); what a foe of a people looks like and carries (`looks.ts`); and
 * the steering they share (`steer.ts`). The varg's and the jättevarg's rules are the wolves'
 * (`../wolves`).
 */
export { FOE_KIND_IDS, FOE_KINDS, foeKind, isFoeKind, kindLabel } from './kinds';
export type { FoeKind, FoeKindId, Gender, KindId, KindLore, KindName } from './kinds';
export type { FoeEvent, FoeMood, FoeState } from './events';
export { atLevel, foeBuild, foeRow, FOES, foeVariant } from './numbers';
export type { FoeBuild, FoeGear, FoeNumbers, FoeVariant, TeethBlow, WeaponBlow } from './numbers';
export { Foe, FoeGroup, Foes, foeSwing } from './foes';
export type { FoeActivity, FoeObstacles, FoeOverlay, FoesOptions, SpawnOptions } from './foes';
export { isMember, MEMBER_KINDS } from './members';
export { FOE_OVERLAYS } from './overlays';
export { BERSERK } from './berserk';
export { DRAUG } from './draug';
export { BJARA } from './bjara';
export {
  foeAppearance,
  foeGear,
  foeKilt,
  foeOutfit,
  foeShape,
  foeStyle,
  foeWeapons,
} from './looks';
export { drive, offset, toward, towardDir, turnTo } from './steer';
export type { Offset } from './steer';
