/**
 * The director's first piece (phase 3, P-089): which ground is for which level. It reads the world's
 * graph and zones and what the history says of the realms, picks each realm's start, lays its way from
 * level 1 to 50 along the roads, and cuts the land into named areas with a band of levels each. A
 * deterministic stage of the world: the same seed gives the same map.
 */
import { NO_ZONE } from '@nickelm/wanderglobe/contract';
import { areasBeside, areasOn } from './areas';
import { Danger } from './ground';
import { nameAreas } from './names';
import type { Named } from './names';
import type { DirectorWorld, LevelMap, Way } from './types';
import { cellAt, pointAt, WayFinder } from './way';
import { Web } from './web';

export { areaCells, AreaIndex, bandOf } from './areas';
export { ARRIVAL, Arrivals } from './arrivals';
export { checkLevels, titlesOn } from './check';
export { checkHaunts, seenOn, SIGHT } from './haunted';
export { Country, housesReach } from './country';
export { Haunts } from './haunts';
export type { Haunt, HauntBy } from './haunts';
export type { LevelReport, Told } from './check';
export { along, DIRECTOR_VERSION, HAUNTS, LEVELS, NO_AREA, RUN, START, WAY } from './numbers';
export type * from './types';
export { drawnWays } from './drawn';
export type { LaidRoads, WayLine } from './drawn';
export { placeAt } from './beat';
export { groundsNear, HUNT, levelsOfGround } from './hunting';
export type { Ground, GroundNear } from './hunting';
export { LAIRS, lairOf } from './lairs';
export type { Landmark, Landmarks } from './lairs';
export { LAND, Land } from './land';
export { FREKSOLM, SHEET, SheetHaunts, sheetOf } from './sheet';
export type { Sheet, SheetPlace } from './sheet';
export { campOn } from './camp';
export type { CampGround } from './camp';
export { Wake, WAKE } from './wake';
export { Wild, WILD } from './wild';
export type { Unmade, WakeHost } from './wake';
export { cellAt, pointAt, wayLevel } from './way';

type Triple = [number, number, number];
const VILLAGE = 100;

/** `FeatureKind` of what an area can be named after, and how readily. */
const FEATURES: Readonly<Record<number, number>> = {
  7: 1.6, // lake
  8: 1.2, // range
  9: 1.8, // peak
  10: 1.6, // hills
  11: 1.2, // plain
  12: 1.4, // plateau
  13: 1.2, // desert
  14: 1.7, // forest
  15: 1.7, // wetland
  17: 1.9, // salt flat
  18: 2.6, // wonder
};
/** Those of them one goes to see. */
const SEEN = new Set([9, 18]);

export function levelMap(world: DirectorWorld): LevelMap {
  const { graph, radius, zones } = world;
  const { settlements: s, features: f } = graph;
  const placeOf = (i: number): Triple => [
    s.points[3 * i]!,
    s.points[3 * i + 1]!,
    s.points[3 * i + 2]!,
  ];
  const named: Named[] = [];
  for (let index = 0; index < s.population.length; index++) {
    const people = s.population[index]!;
    named.push({
      dir: placeOf(index),
      by: { kind: 'settlement', index },
      name: s.names[index]!,
      whole: false,
      rank: people >= VILLAGE ? 1.5 + Math.min(1, people / 5_000) : 0.8,
    });
  }
  const seen: Triple[] = world.sights.map((x) => x.dir);
  world.sights.forEach((x, index) =>
    named.push({ dir: x.dir, by: { kind: 'sight', index }, name: x.name, whole: true, rank: 1.9 }),
  );
  for (let index = 0; index < f.count; index++) {
    const rank = FEATURES[f.kind[index]!];
    if (rank === undefined || !f.names[index]) continue;
    const dir: Triple = [f.anchor[3 * index]!, f.anchor[3 * index + 1]!, f.anchor[3 * index + 2]!];
    named.push({
      dir,
      by: { kind: 'feature', index },
      name: f.names[index]!,
      whole: true,
      rank: rank + 0.5 * f.importance[index]!,
    });
    if (SEEN.has(f.kind[index]!)) seen.push(dir);
  }

  const web = new Web(graph, radius);
  const danger = new Danger(world);
  const finder = new WayFinder(world, web, (x, y, z) => danger.wild(x, y, z), seen);
  const byGiven = new Map<number, number>();
  s.given?.forEach((g, i) => {
    if (g >= 0) byGiven.set(g, i);
  });
  const without: LevelMap['without'] = [];
  const ways: Way[] = [];
  world.homes.homes.forEach((_, home) => {
    const way = finder.find(home, (given) => byGiven.get(given) ?? -1);
    if (typeof way === 'string') without.push({ home, because: way });
    else ways.push(way);
  });

  const n = Math.round(Math.sqrt(zones.zone.length / 6));
  const zoneOf = (d: readonly [number, number, number]): number => {
    const here = zones.zone[cellAt(n, ...d)]!;
    if (here !== NO_ZONE) return here;
    // A village on the shore can stand in a cell whose middle is sea.
    const p = 1_600 / radius;
    for (const [dx, dy, dz] of ROUND) {
      const z = zones.zone[cellAt(n, d[0] + p * dx, d[1] + p * dy, d[2] + p * dz)]!;
      if (z !== NO_ZONE) return z;
    }
    return NO_ZONE;
  };
  const drafts = [];
  for (const [i, way] of ways.entries()) {
    const own = areasOn(way, i, zoneOf, drafts.length);
    way.areas = own.map((a) => a.id);
    drafts.push(...own);
    const step = 1_000;
    const line = Array.from({ length: Math.floor(way.length / step) + 1 }, (_, k) =>
      pointAt(way, k * step),
    );
    danger.add(way, line, step);
  }
  const byRank = [...named].sort((a, b) => b.rank - a.rank);
  drafts.push(
    ...areasBeside(
      world,
      danger,
      zoneOf,
      drafts,
      byRank.map((x) => x.dir as Triple),
    ),
  );
  const names = nameAreas(world, drafts, named);
  return { areas: drafts.map((a, i) => ({ ...a, ...names[i]! })), ways, without };
}

/** The eight corners and six sides of a cube, to look round a place. */
const ROUND: readonly Triple[] = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
  [1, 1, 1],
  [-1, 1, 1],
  [1, -1, 1],
  [1, 1, -1],
  [-1, -1, 1],
  [-1, 1, -1],
  [1, -1, -1],
  [-1, -1, -1],
];
