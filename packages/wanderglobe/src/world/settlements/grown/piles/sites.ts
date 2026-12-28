/**
 * Which settlements stand on piles over the water (P-068), and how large such a village is built.
 * The graph says it of a settlement (`SETTLEMENT_PILES`, set where the world is founded ashore,
 * `../../ashore.ts`), and its input carries it on; every other one is planned on land.
 */
import type { SettlementInput } from '../../types';

/** Houses of a village on piles, its hall among them; tuning values. */
export const PILE_HOUSES = {
  /** People to a house, and the most and least houses. */
  household: 11.6,
  least: 5,
  most: 60,
  /** The village the layout's lengths are for. */
  usual: 30,
} as const;

/** How far round its middle the ground is read (m): past the shore its walkway starts from. */
export const PILE_REACH = 640;

export const onPiles = (s: Partial<Pick<SettlementInput, 'piles'>>): boolean => s.piles === true;

/** How many houses so many people have on piles. */
export const pileHouses = (people: number): number =>
  Math.max(
    PILE_HOUSES.least,
    Math.min(PILE_HOUSES.most, Math.round(people / PILE_HOUSES.household)),
  );

/** The walkways' lengths, as a share of the usual village's: a hamlet's are short. */
export const pileScale = (people: number): number =>
  Math.min(1.45, Math.max(0.45, Math.sqrt(pileHouses(people) / PILE_HOUSES.usual)));
