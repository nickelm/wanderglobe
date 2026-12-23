/**
 * The wolves (WP-2.127, P-048 section 6, D-708): headless pack rules over WP-2.126's combat,
 * each wolf on its own character controller, their numbers in one table (`numbers.ts`).
 */
export { Wolf, WolfPack, Wolves } from './wolves';
export type { RestActivity, WolfEvent, WolfObstacles, WolfState, WolvesOptions } from './wolves';
export { WOLVES } from './numbers';
export type { WolfNumbers } from './numbers';
export { followNight } from './night';
