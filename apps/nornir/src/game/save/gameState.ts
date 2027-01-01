/**
 * The game's part of a save (WP-2.130, D-712, D-866): the versioned `game` field of Nornir's
 * `SaveRecord`, holding only what the record lacks (position, heading, world time and weather
 * are the record's own).
 *
 * The field is a set of optional sub-records, each with its own version (`v`), so a package that
 * adds one (as WP-2.125a the challenge's state; the exploration chunks with WP-2.129, the
 * director's clocks with WP-2.128) adds a key beside the others and migrates nothing already
 * written: a save without it reads as that sub-record's default. A sub-record whose own shape
 * changes bumps its `v`, and its reader brings the older ones up or drops them with a note. The
 * field's own `version` changes only if the container itself does (a key renamed, a sub-record
 * split), which no planned package needs.
 *
 * Reading never throws: what cannot be read is left out with a note in words, and the caller
 * loads the rest or refuses the save with the reason.
 */
import { defaultCharacter, readCharacter } from '../character/record';
import type { CharacterReadOptions, CharacterRecord } from '../character/record';
import { readChallenge } from '../challenge/record';
import type { ChallengeRecord } from '../challenge/record';
import { COMBAT } from '../combat/numbers';

/** The field's own version: the container's shape. */
export const GAME_STATE_VERSION = 1;
/** Each sub-record's current version. */
export const VITALS_VERSION = 1;
export const ATTEMPT_VERSION = 1;

/** Health and vigor (points), the player's (WP-2.126). */
export interface VitalsRecord {
  v: 1;
  health: number;
  vigor: number;
}

/** How an attempt stands: under way, or ended by the player's fall. */
export type AttemptOutcome = 'open' | 'failed';

/**
 * The attempt the save is the slot of (D-712: one slot per attempt, overwritten at failure).
 * Attempts number from 1; the combat's rolls and the wolves' decisions are forked by the number
 * (D-710).
 */
export interface AttemptRecord {
  v: 1;
  number: number;
  outcome: AttemptOutcome;
  /** When the attempt began and, once failed, when it ended: seconds since the Unix epoch. */
  startedAt: number;
  endedAt?: number;
  /** Fights won in it (each a success, autosaved). */
  wins: number;
}

/**
 * The `game` field. Every sub-record is optional; the ones still to come are named here so their
 * keys are taken: `exploration` (WP-2.129, compressed chunks) and
 * `director` (WP-2.128), each `{ v: number, … }`.
 */
export interface GameState {
  version: 1;
  vitals?: VitalsRecord;
  attempt?: AttemptRecord;
  /** The challenge, its attempt, the count and the best time (WP-2.125a). */
  challenge?: ChallengeRecord;
  /** How the player's character looks and what it wears (P-051); absent, `characterOf` answers. */
  character?: CharacterRecord;
}

/** Health and vigor in full: the player's numbers (`COMBAT.player.health`, `COMBAT.vigor.max`). */
export function fullVitals(): VitalsRecord {
  return { v: VITALS_VERSION, health: COMBAT.player.health, vigor: COMBAT.vigor.max };
}

/**
 * The field of a save that has no game in it (the shell's walk, which has no combat, and a save
 * migrated from format 1): health and vigor in full, no attempt.
 */
export function defaultGameState(): GameState {
  return { version: GAME_STATE_VERSION, vitals: fullVitals() };
}

/** The field's character: the default one for a save without it. */
export function characterOf(game: GameState): CharacterRecord {
  return game.character ?? defaultCharacter();
}

/** A read field and what was left out of it, in words. */
export interface GameStateRead {
  game: GameState;
  notes: string[];
}

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/**
 * Reads a stored `game` field. A missing field reads as the default; a field of a newer
 * container version is read for the sub-records this build knows; a sub-record of an unknown
 * version or a broken shape is left out (its default holds) with a note. `character` gives the
 * readers of what the character's record names but does not know. Never throws.
 */
export function readGameState(raw: unknown, character?: CharacterReadOptions): GameStateRead {
  const notes: string[] = [];
  if (raw === undefined) return { game: defaultGameState(), notes };
  if (!isObject(raw)) {
    notes.push('its game state was unreadable; health and vigor start full');
    return { game: defaultGameState(), notes };
  }
  if (!finite(raw.version) || raw.version < 1)
    notes.push('its game state had no version; read as version 1');
  else if (raw.version > GAME_STATE_VERSION)
    notes.push(
      `its game state is of a newer version (${raw.version}); only what this build knows was read`,
    );
  const game: GameState = { version: GAME_STATE_VERSION };
  const vitals = readVitals(raw.vitals, notes);
  game.vitals = vitals ?? fullVitals();
  const attempt = readAttempt(raw.attempt, notes);
  if (attempt) game.attempt = attempt;
  const challenge = readChallenge(raw.challenge, notes);
  if (challenge) game.challenge = challenge;
  const looks = readCharacter(raw.character, notes, character);
  if (looks) game.character = looks;
  return { game, notes };
}

function readVitals(raw: unknown, notes: string[]): VitalsRecord | null {
  if (raw === undefined) return null;
  if (!isObject(raw) || !finite(raw.v)) {
    notes.push('its health and vigor were unreadable; they start full');
    return null;
  }
  if (raw.v !== VITALS_VERSION) {
    notes.push(`its health and vigor are of another version (${raw.v}); they start full`);
    return null;
  }
  if (!finite(raw.health) || !finite(raw.vigor)) {
    notes.push('its health and vigor were unreadable; they start full');
    return null;
  }
  const full = fullVitals();
  return {
    v: VITALS_VERSION,
    // How much health one can have depends on the class and the level, which whoever takes it knows.
    health: Math.max(0, raw.health),
    vigor: Math.max(0, Math.min(full.vigor, raw.vigor)),
  };
}

function readAttempt(raw: unknown, notes: string[]): AttemptRecord | null {
  if (raw === undefined) return null;
  if (!isObject(raw) || !finite(raw.v)) {
    notes.push('its attempt was unreadable');
    return null;
  }
  if (raw.v !== ATTEMPT_VERSION) {
    notes.push(`its attempt is of another version (${raw.v})`);
    return null;
  }
  const n = raw.number;
  if (
    !finite(n) ||
    n < 1 ||
    Math.floor(n) !== n ||
    (raw.outcome !== 'open' && raw.outcome !== 'failed')
  ) {
    notes.push('its attempt was unreadable');
    return null;
  }
  const rec: AttemptRecord = {
    v: ATTEMPT_VERSION,
    number: n,
    outcome: raw.outcome,
    startedAt: finite(raw.startedAt) ? raw.startedAt : 0,
    wins: finite(raw.wins) ? Math.max(0, Math.floor(raw.wins)) : 0,
  };
  if (finite(raw.endedAt)) rec.endedAt = raw.endedAt;
  return rec;
}
