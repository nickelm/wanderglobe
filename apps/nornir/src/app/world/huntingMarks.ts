/** The grounds a hero knows of (WP-3.41) in the interface's words: marks for the compass and the round map, and where to go. */
import type { Vec3d } from '@nickelm/wanderglobe/core';
import { levelsOfGround } from '../../game/director';
import type { GroundNear } from '../../game/director';
import { conOf } from '../../game/rules';
import { distanceText, windOf, WINDS } from '../challenge/words';
import type { MarkView } from '../interface/view';
import { bearingOf } from './placeNames';

const TEMPER = { hostile: 'attack on sight', night: 'attack at night', neutral: '' } as const;

const levelText = (g: GroundNear): string =>
  `level${g.low === g.high ? '' : 's'} ${levelsOfGround(g)}`;

/** Each ground's mark; those to go to stand on the compass too. */
export const groundMarks = (
  grounds: readonly GroundNear[],
  spot: Readonly<Vec3d>,
  own: number,
): MarkView[] =>
  grounds.map((g) => ({
    kind: 'ground',
    bearing: bearingOf(spot, g.at),
    away: g.away,
    // On it one needs no way to it.
    target: g.next && g.away > g.over,
    tag: `${g.who} ${levelsOfGround(g)}`,
    label: [g.title, levelText(g), TEMPER[g.temper], distanceText(g.away)]
      .filter(Boolean)
      .join(' · '),
    ground: { over: g.over, level: g.low, con: conOf(own, g.low), found: g.found },
  }));

/** Where one of this level finds a fight, or nothing where nobody is known. */
export function whereTo(
  grounds: readonly GroundNear[],
  spot: Readonly<Vec3d>,
  own: number,
): string | null {
  const ways = grounds
    .filter((g) => g.next)
    .map(
      (g) =>
        `${g.title} (${levelText(g)}), ${distanceText(g.away)} ${WINDS[windOf(bearingOf(spot, g.at))]}`,
    );
  return ways.length ? `A match for level ${own}: ${ways.join('; ')}.` : null;
}
