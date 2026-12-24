/**
 * The challenge in a save (WP-2.125a, D-712): the `challenge` part of the save's `game` field, with
 * its own version. It holds the choice itself, so a loaded attempt runs to the same peak whatever
 * a later build would choose, and what stays between attempts: their count and the best time.
 * There is one slot a challenge, overwritten at every save, so a failure cannot be loaded away.
 */
import type { WorldTime } from '@nickelm/wanderglobe/core';
import { RULE_TEXT } from './types';
import type { Challenge, ChallengePeak, ChallengeRule, ChallengeVillage, Triple } from './types';

export const CHALLENGE_VERSION = 1;

export type AttemptStatus = 'open' | 'reached' | 'failed';
export type FailureCause = 'nightfall' | 'death';

export interface ChallengeRecord {
  v: 1;
  challenge: Challenge;
  /** The attempt's number, from 1, and how it stands. */
  attempt: number;
  status: AttemptStatus;
  cause?: FailureCause;
  /** World times (s): the attempt's start, nightfall in the village, and its end. */
  start: WorldTime;
  nightfall: WorldTime;
  end?: WorldTime;
  /** The fastest way to the top so far (s). */
  best?: number;
}

type Raw = Record<string, unknown>;
const isObject = (x: unknown): x is Raw => typeof x === 'object' && x !== null && !Array.isArray(x);
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isSpot = (x: unknown): x is Triple =>
  Array.isArray(x) && x.length === 3 && x.every(finite) && Math.abs(Math.hypot(...x) - 1) < 1e-6;

function readSpot<T extends ChallengeVillage | ChallengePeak>(
  raw: unknown,
  index: 'settlement' | 'feature',
): T | null {
  if (!isObject(raw) || !isSpot(raw.spot)) return null;
  if (!finite(raw.height) || !finite(raw[index]) || typeof raw.name !== 'string') return null;
  return { ...raw, spot: [...raw.spot] } as unknown as T;
}

function readChoice(raw: unknown): Challenge | null {
  if (!isObject(raw) || typeof raw.rule !== 'string' || !(raw.rule in RULE_TEXT)) return null;
  const village = readSpot<ChallengeVillage>(raw.village, 'settlement');
  const peak = readSpot<ChallengePeak>(raw.peak, 'feature');
  const { distance, climb, estimate, budget } = raw;
  if (!village || !peak) return null;
  if (!finite(distance) || !finite(climb) || !finite(estimate) || !finite(budget)) return null;
  return { rule: raw.rule as ChallengeRule, village, peak, distance, climb, estimate, budget };
}

/** Reads a stored `challenge` part; what cannot be read is left out with a note. Never throws. */
export function readChallenge(raw: unknown, notes: string[]): ChallengeRecord | null {
  if (raw === undefined) return null;
  if (isObject(raw) && finite(raw.v) && raw.v !== CHALLENGE_VERSION) {
    notes.push(`its challenge is of another version (${raw.v})`);
    return null;
  }
  const broken = () => {
    notes.push('its challenge was unreadable');
    return null;
  };
  if (!isObject(raw) || raw.v !== CHALLENGE_VERSION) return broken();
  const challenge = readChoice(raw.challenge);
  const { attempt, status, cause, start, end, best } = raw;
  // JSON has no Infinity: a pole's attempt without a night reads back from null.
  const nightfall = raw.nightfall === null ? Infinity : raw.nightfall;
  if (!challenge || !finite(attempt) || attempt < 1 || !Number.isInteger(attempt)) return broken();
  if (status !== 'open' && status !== 'reached' && status !== 'failed') return broken();
  if (!finite(start) || typeof nightfall !== 'number' || Number.isNaN(nightfall)) return broken();
  const out: ChallengeRecord = {
    v: CHALLENGE_VERSION,
    challenge,
    attempt,
    status,
    start,
    nightfall,
  };
  if (status === 'failed') out.cause = cause === 'death' ? 'death' : 'nightfall';
  if (finite(end)) out.end = end;
  if (finite(best) && best >= 0) out.best = best;
  return out;
}
