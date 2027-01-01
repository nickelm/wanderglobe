/**
 * The wolves (WP-2.127, P-048 section 6, D-708): headless pack rules over WP-2.126's combat,
 * each wolf on its own character controller, their numbers in one table (`numbers.ts`); and the
 * jättevarg (WP-2.161), a pack's leader with a table of its own.
 */
export { Wolf, WolfPack, Wolves } from './wolves';
export type {
  PackOptions,
  RestActivity,
  WolfEvent,
  WolfObstacles,
  WolfState,
  WolvesOptions,
} from './wolves';
export { JATTEVARG, LEADER, WOLVES } from './numbers';
export type { LeaderNumbers, WolfNumbers } from './numbers';
export { followNight } from './night';
export { BEAST_IDS, BEASTS, isBeast } from './beasts';
export type { Beast, BeastId, Temper } from './beasts';
