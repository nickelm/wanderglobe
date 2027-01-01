/**
 * What a hero learns and when it rises (WP-3.38, P-097): pure rules over a level and what has been learned
 * since it was reached.
 *
 * - **The measure is a fight.** A foe of one's own color, yellow, is worth 100 points, others by their
 *   color, and a level takes so many such fights. Who shared in a kill learns its share.
 * - **Not only fights.** The first sight of a place counts, and so does the first fall of who leads it.
 * - **Learned since the level**, not since the beginning, is what a hero keeps: a change of these numbers
 *   moves the next level and takes none away.
 */
import { conOf } from '../rules';
import type { Con } from '../rules';

export const CLIMB = {
  /** What a kill is worth by the foe's color (points). */
  worth: { gray: 0, green: 40, blue: 70, yellow: 100, orange: 130, red: 170, purple: 170 },
  /** How many yellow kills each level takes, from the first on; the last holds for all after it. */
  needs: [10, 20, 30, 40, 45, 50],
  /** The first visit to a place, and the first fall of its leader (points). */
  place: 200,
  leader: 1_000,
  /** The last level of the chapter that is built: nobody learns beyond it yet. */
  last: 5,
} as const satisfies { worth: Record<Con, number>; [key: string]: unknown };

/** What a hero has learned. */
export interface Learned {
  /** Points since its level. */
  into: number;
  /** What counts once and has counted: the places it has seen, the leaders it has felled. */
  done: readonly string[];
}

export const UNLEARNED: Learned = { into: 0, done: [] };

/** The points from a level to the next; 0 where there is none to rise to. */
export function needAt(level: number): number {
  const { needs, last, worth } = CLIMB;
  if (level >= last) return 0;
  return worth.yellow * needs[Math.min(needs.length, Math.max(1, level)) - 1];
}

/** What the fall of a foe teaches one who did `share` of it (points). */
export const killWorth = (own: number, foe: number, share = 1): number =>
  Math.round(CLIMB.worth[conOf(own, foe)] * Math.min(1, Math.max(0, share)));

/** The level and what is learned toward the next, after `points` more. */
export function learn(
  level: number,
  into: number,
  points: number,
): { level: number; into: number } {
  let left = Math.max(0, into) + Math.max(0, points);
  let at = level;
  for (let need = needAt(at); need > 0 && left >= need; need = needAt(at)) {
    left -= need;
    at++;
  }
  return { level: at, into: needAt(at) > 0 ? left : 0 };
}

/** How far on the way to the next level, 0 to 1; 1 where there is none. */
export function wayOn(level: number, into: number): number {
  const need = needAt(level);
  return need > 0 ? Math.min(1, into / need) : 1;
}
