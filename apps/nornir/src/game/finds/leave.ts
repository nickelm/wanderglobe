/**
 * What a foe leaves when it falls (WP-3.39, P-097, D-1610): by its kind, rolled from a stream of its own.
 * Animals leave hides, horns and meat, people coins and now and then a piece of gear of their level.
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import { foeKind, isFoeKind } from '../foes';
import { isBeast } from '../wolves';
import type { GoodId } from './goods';

/** What lies where one fell. */
export interface Left {
  goods: Partial<Record<GoodId, number>>;
  /** In copper. */
  coins: number;
  /** A piece of gear of the foe's level lies there too. */
  gear: boolean;
}

/** How likely, and how many then. */
type Chance = readonly [good: GoodId, chance: number, least?: number, most?: number];

const LEAVES: Readonly<Record<string, readonly Chance[]>> = {
  rav: [['foxPelt', 0.8]],
  hind: [
    ['deerskin', 0.8],
    ['venison', 1],
  ],
  kronhjort: [
    ['deerskin', 1],
    ['venison', 1, 1, 2],
    ['antlers', 1],
  ],
  uroxe: [
    ['aurochsHide', 1],
    ['beef', 1, 2, 3],
    ['horn', 0.5, 1, 2],
  ],
  varg: [['wolfPelt', 0.8]],
  jattevarg: [['greatWolfPelt', 1]],
  backahast: [['wetMane', 1]],
  bjara: [['trollYarn', 1]],
};

export const PEOPLE_LEAVE = {
  /** Copper for each of their levels, between these. */
  coins: [3, 7],
  /** How often one of them leaves a piece of gear. */
  gear: 0.15,
} as const;

export function leaves(kind: string, level: number, stream: Rng): Left {
  const left: Left = { goods: {}, coins: 0, gear: false };
  for (const [good, chance, least = 1, most = least] of LEAVES[kind] ?? []) {
    const r = stream.fork(good);
    if (r.chance(chance)) left.goods[good] = least + r.int(most - least + 1);
  }
  // Who walks as people do carries something, the dead what they were buried with.
  const carries = !isBeast(kind) && (!isFoeKind(kind) || foeKind(kind).body === 'humanoid');
  if (carries) {
    const [least, most] = PEOPLE_LEAVE.coins;
    const r = stream.fork('coins');
    for (let l = 0; l < level; l++) left.coins += least + r.int(most - least + 1);
    left.gear = stream.fork('gear').chance(PEOPLE_LEAVE.gear);
  }
  return left;
}
