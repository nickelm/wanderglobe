/**
 * Settlement tiers from the graph's kinds (D-067, `settlementKind`): cities from
 * 10,000 people, towns from 1,000, villages below. Hamlets (under 100 people) are not
 * planned here: their clusters come with WP-2.4. Farmsteads are not settlements of the
 * graph: villages and towns scatter them on the farmland round them (`village.ts`).
 */
import { CITY_MIN_POPULATION, TOWN_MIN_POPULATION } from '../graph/graph';
import { Tier } from './types';

export const CITY_POPULATION = CITY_MIN_POPULATION;
export const TOWN_POPULATION = TOWN_MIN_POPULATION;

export function tierOf(population: number): Tier {
  return population >= CITY_POPULATION
    ? Tier.City
    : population >= TOWN_POPULATION
      ? Tier.Town
      : Tier.Village;
}
