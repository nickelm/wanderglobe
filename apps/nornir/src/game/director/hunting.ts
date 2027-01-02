/**
 * Where a hero of a level finds something to fight (WP-3.41): the grounds of a sheet as an interface shows
 * them. A hero knows those it has found, and those of its own level or the next, which the village speaks
 * of; the nearest of its own color are the ones to go to, and easier ones where there are too few.
 */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { conOf } from '../rules';
import type { Temper } from '../wolves';

/** A ground on which a kind lives. */
export interface Ground {
  readonly id: string;
  /** What it is called, and who lives there, in a word. */
  readonly title: string;
  readonly who: string;
  readonly at: Readonly<Vec3d>;
  /** Its radius (m). */
  readonly over: number;
  readonly low: number;
  readonly high: number;
  /** Whether they attack unasked, always or by night. */
  readonly temper: Temper;
}

export interface GroundNear extends Ground {
  /** How far its middle is (m). */
  readonly away: number;
  readonly found: boolean;
  /** One to go to. */
  readonly next: boolean;
}

export const HUNT = {
  /** Farther than this (m) a ground is not shown. */
  reach: 4_000,
  /** The village speaks of those so many levels above one's own. */
  above: 1,
  /** So many are shown the way to. */
  next: 3,
};

export const levelsOfGround = ({ low, high }: Pick<Ground, 'low' | 'high'>): string =>
  low === high ? String(low) : `${low}–${high}`;

/** The grounds a hero of `level` at `spot` knows, the nearest first. */
export function groundsNear(
  grounds: readonly Ground[],
  spot: Readonly<Vec3d>,
  level: number,
  found: (id: string) => boolean,
  radius: number,
): GroundNear[] {
  const near = grounds
    .map((g) => ({ ...g, away: g.at.distanceTo(spot) * radius, found: found(g.id) }))
    .filter((g) => g.away <= HUNT.reach && (g.found || g.low <= level + HUNT.above))
    .sort((a, b) => a.away - b.away);
  const match = (g: Ground): number => {
    const [easy, hard] = [conOf(level, g.low), conOf(level, g.high)];
    if (easy === 'yellow' || hard === 'yellow') return 2;
    return hard === 'blue' ? 1 : 0;
  };
  // The sort keeps the nearer first among those that match as well.
  const next = new Set(
    near
      .filter((g) => match(g) > 0)
      .sort((a, b) => match(b) - match(a))
      .slice(0, HUNT.next),
  );
  return near.map((g) => ({ ...g, next: next.has(g) }));
}
