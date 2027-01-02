/** What the rules for who lives where read of a place (WP-3.22, WP-3.43): its level, its biome, the nearest houses. */
import { NO_ZONE } from '@nickelm/wanderglobe/contract';
import type { Rng } from '@nickelm/wanderglobe/core';
import type { Triple } from '../../history/homes';
import type { AreaIndex } from './areas';
import { Near, span } from './near';
import { along, HAUNTS, LEVELS } from './numbers';
import type { DirectorWorld, LevelMap } from './types';
import { cellAt, pointAt } from './way';

export class Country {
  private readonly houses: Near;
  private readonly reach: number[] = [];
  private readonly widest: number;
  private readonly zoneN: number;

  constructor(
    private readonly world: Pick<DirectorWorld, 'radius' | 'graph' | 'zones'>,
    private readonly map: Pick<LevelMap, 'areas' | 'ways'>,
    private readonly index: Pick<AreaIndex, 'at'>,
  ) {
    const { radius, graph, zones } = world;
    this.zoneN = Math.round(Math.sqrt(zones.zone.length / 6));
    const { points, population } = graph.settlements;
    this.houses = new Near(1_500, radius);
    let widest = 0;
    for (let i = 0; i < population.length; i++) {
      this.houses.add(points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!);
      const reach = housesReach(population[i]!);
      this.reach.push(reach);
      widest = Math.max(widest, reach);
    }
    this.widest = widest;
  }

  /** How far (m) a place is from the edge of the nearest village; endless where none is near. */
  outside(x: number, y: number, z: number): number {
    let least = Infinity;
    const reach = this.widest + HAUNTS.fields;
    this.houses.each(x, y, z, reach, (i, d) => {
      least = Math.min(least, d - this.reach[i]!);
    });
    return least;
  }

  /** The biome of a place's zone, null out at sea. */
  biomeAt(x: number, y: number, z: number): number | null {
    const zone = this.world.zones.zone[cellAt(this.zoneN, x, y, z)]!;
    return zone === NO_ZONE ? null : this.world.zones.records[zone]!.biome;
  }

  /** A level for one who lives at a place, null where no area is: near a start it rises with the distance. */
  levelAt(dir: Triple, r: Rng): number | null {
    const area = this.index.at(...dir);
    if (area < 0) return null;
    const { low, high } = this.map.areas[area]!;
    if (low > HAUNTS.gentle) return low + r.int(high - low + 1);
    let top = high;
    for (const way of this.map.ways) {
      const d = span(...pointAt(way, 0), ...dir) * this.world.radius;
      if (d < 8_000) top = Math.min(top, Math.max(low, Math.round(along(LEVELS.curve, d))));
    }
    return Math.max(low, top - r.int(2));
  }
}

/** How far (m) a settlement's houses reach from its middle at most; a town's along the roads that leave it. */
export const housesReach = (people: number): number => {
  const root = Math.sqrt(Math.max(0, people));
  const { houses } = HAUNTS;
  return people < 1_000 ? houses.base + houses.root * root : houses.town * root;
};
