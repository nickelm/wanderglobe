/**
 * Saving (WP-2.130, D-712, D-866): the game's versioned part of a save, and the rules of when a
 * game may be saved and when it saves itself.
 */
export {
  ATTEMPT_VERSION,
  characterOf,
  defaultGameState,
  fullVitals,
  GAME_STATE_VERSION,
  readGameState,
  VITALS_VERSION,
} from './gameState';
export type {
  AttemptOutcome,
  AttemptRecord,
  GameState,
  GameStateRead,
  VitalsRecord,
} from './gameState';
export { fightState, newAttempt, SAVE_RULES, SaveKeeper, saveRefusal } from './keeper';
export type { FightState, Hunters, SaveWhy } from './keeper';
