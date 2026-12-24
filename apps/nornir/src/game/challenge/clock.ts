/**
 * The attempt's clock (D-696): how long the way takes, how long before nightfall the attempt starts,
 * and when night falls. Time runs at one second a second; the start is chosen instead. Nightfall is
 * the engine's `night` (`WorldEvents`): the sun 6° under the apparent horizon at the eyes of whoever
 * asks, so a climber keeps the light a little longer than the village does.
 */
import type { WorldTime } from '@nickelm/wanderglobe/core';
import type { EventPlace, WorldEvents } from '@nickelm/wanderglobe/query';
import { CHARACTER_TUNING, uphillShare } from '../character/movement';
import { CHALLENGE } from './numbers';

/** The time a run takes over heights `step` m apart (s), slowed uphill as the character is. */
export function runTime(heights: readonly number[], step: number): number {
  let t = 0;
  for (let i = 1; i < heights.length; i++)
    t += step / (CHARACTER_TUNING.run * uphillShare((heights[i]! - heights[i - 1]!) / step));
  return t;
}

/** The time an attempt has (s) for a way estimated at `estimate` s. */
export function budgetOf(estimate: number): number {
  const c = CHALLENGE.clock;
  return Math.min(c.most, Math.max(c.least, (estimate + c.fights) * c.slack + c.extra));
}

/** What the clock asks of the world's events. */
export type SunClock = Pick<WorldEvents, 'next' | 'phase'>;

/** An attempt's start and the nightfall in the village it runs to. */
export interface AttemptTimes {
  start: WorldTime;
  nightfall: WorldTime;
}

/**
 * The first start at or after `after` that lies `budget` s before a nightfall in the village. Where a
 * day has none (a high latitude's summer) it is the first day that has one; at a pole, where no
 * day of the year has one, the attempt runs without a night.
 */
export function attemptTimes(
  sun: SunClock,
  village: EventPlace,
  budget: number,
  after: WorldTime,
): AttemptTimes {
  let from = after + budget;
  // Near a polar night a day may be shorter than the attempt: those days are passed over too.
  for (let day = 0; day < 400; day++) {
    const nightfall = sun.next('night', from, village);
    if (nightfall === null) break;
    const start = nightfall - budget;
    if (sun.phase(start, village) !== 'night') return { start, nightfall };
    from = nightfall + 60;
  }
  return { start: after, nightfall: Infinity };
}

/** Whether night has fallen for eyes at `place`. */
export const isNight = (sun: SunClock, t: WorldTime, place: EventPlace): boolean =>
  sun.phase(t, place) === 'night';
