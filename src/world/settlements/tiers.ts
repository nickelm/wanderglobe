/**
 * Settlement tiers from the graph's kinds (D-067, `settlementKind`): cities from
 * 10,000 people, towns from 1,000, villages from 100, hamlets below (a cluster, D-142).
 * Farmsteads are not settlements of the graph: villages and towns scatter them on the
 * farmland round them (`village.ts`) until the zone tier takes them (D-069).
 */
import { CITY_MIN_POPULATION, TOWN_MIN_POPULATION, VILLAGE_MIN_POPULATION } from '../graph/graph';
import { Tier } from './types';

export const CITY_POPULATION = CITY_MIN_POPULATION;
export const TOWN_POPULATION = TOWN_MIN_POPULATION;

export function tierOf(population: number): Tier {
  return population >= CITY_POPULATION
    ? Tier.City
    : population >= TOWN_POPULATION
      ? Tier.Town
      : population >= VILLAGE_MIN_POPULATION
        ? Tier.Village
        : Tier.Hamlet;
}
