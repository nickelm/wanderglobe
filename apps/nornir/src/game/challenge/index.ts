/**
 * The challenge (WP-2.125a, D-694 to D-696, D-712): from a village to a peak before nightfall.
 * Which village and peak (`pickChallenge`, a stand-in for WP-2.125b's generator behind
 * `ChallengePick`), the clock, the attempt's state machine, and its part of a save.
 */
export { Attempt, bearingTo, spotOf, villageEye } from './attempt';
export type { Climber, ToGoal } from './attempt';
export { attemptTimes, budgetOf, isNight, runTime } from './clock';
export type { AttemptTimes, SunClock } from './clock';
export { CHALLENGE } from './numbers';
export type { ChallengeBands } from './numbers';
export { pickChallenge } from './pick';
export { CHALLENGE_VERSION, readChallenge } from './record';
export type { AttemptStatus, ChallengeRecord, FailureCause } from './record';
export { RULE_TEXT } from './types';
export type {
  Challenge,
  ChallengeFacts,
  ChallengePeak,
  ChallengePick,
  ChallengeRule,
  ChallengeVillage,
  ChallengeWorld,
  HeightAt,
  Picked,
} from './types';
