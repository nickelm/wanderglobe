/**
 * What the world's peoples have made of it, given to the graph builder as plain data (P-059,
 * D-1141): the settlements that stand, the roads between them that are still walked, how each
 * culture builds and names, and what the land's features are called. The engine knows nothing
 * of where it comes from: a game's history, a map drawn by hand, a test. Without it the builder
 * places and names its own, to the byte as before.
 *
 * It is made between the two halves of the coarse pass (`coarseLand`, `coarseGraph`), from the
 * land alone, and crosses to the worker by structured clone.
 */
import type { CubeGrid } from '../../core/cubeGrid';
import { Vec3d } from '../../core/vec3d';
import { isPackId, PACK_IDS } from '../settlements/packIds';
import type { STYLE_NAMES } from '../settlements/types';
import type { GraphContext } from './input';

/** A style of building by name (`Style`, settlements/types.ts). */
export type StyleName = (typeof STYLE_NAMES)[number];

/** `SettlementList.style` where the engine's own rule decides. */
export const NO_STYLE = 255;

export interface GivenCulture {
  /** How its people build and part their fields; absent, the engine's rule for the place. */
  style?: StyleName;
  /**
   * The style pack its settlements are built in, by its id (`PACK_IDS`), wherever they stand;
   * absent, the pack of the region they lie in.
   */
  pack?: string;
  /**
   * Names in its language for the hamlets the engine adds round its settlements, taken in order
   * and from the start again when they run out; absent, the engine's syllables.
   */
  names?: readonly string[];
  /**
   * Names for the country round its settlements: the engine calls the zones and the heights it
   * finds there after them ("the Varden Moors", "Mount Varden"), each once; when they run out,
   * its own syllables.
   */
  country?: readonly string[];
}

export interface GivenSettlements {
  /** Unit directions, xyz interleaved. Each stands on the center of its coarse cell, one to a cell. */
  points: Float64Array;
  /** People above the ground; the kind follows from it (`settlementKind`). */
  population: Float32Array;
  /** Empty or absent: the engine names it. */
  names?: readonly string[];
  /** Index into `WorldGiven.cultures`, −1 for none. */
  culture?: Int16Array;
}

export interface WorldGiven {
  /** All towns and villages of the world; the engine adds the hamlets between them. */
  settlements?: GivenSettlements;
  cultures?: readonly GivenCulture[];
  /**
   * Roads that exist, each one line of waypoints (unit directions, xyz interleaved); the road
   * builder finds the way from each to the next, and then joins the places still without a road.
   */
  links?: readonly Float64Array[];
  /** Names by coarse feature id (`WorldGraph.features`); where absent the engine's stands. */
  featureNames?: readonly (string | undefined)[];
}

const cellsOf = (grid: CubeGrid, points: ArrayLike<number>): number[] => {
  const d = new Vec3d();
  return Array.from({ length: points.length / 3 }, (_, i) =>
    grid.cellOfDirection(d.set(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!)),
  );
};

/** The coarse cell of each given settlement. */
export const givenCells = (grid: CubeGrid, given: GivenSettlements): number[] =>
  cellsOf(grid, given.points);

/** The cells each given road passes, without repeats in a row. */
export const givenRoutes = (grid: CubeGrid, given: WorldGiven): number[][] =>
  (given.links ?? [])
    .map((points) => cellsOf(grid, points).filter((c, i, all) => c !== all[i - 1]))
    .filter((cells) => cells.length > 1);

/** Throws, naming the entry at fault, when what is given cannot stand on this land. */
export function checkGiven(ctx: GraphContext, given: WorldGiven): void {
  const wrong = (what: string): never => {
    throw new RangeError(`given: ${what}`);
  };
  const unit = (points: Float64Array, what: string) => {
    if (points.length % 3 !== 0) wrong(`${what} has ${points.length} numbers, not triples`);
    for (let i = 0; i < points.length; i += 3) {
      const [x, y, z] = [points[i]!, points[i + 1]!, points[i + 2]!];
      if (!(Math.abs(x * x + y * y + z * z - 1) < 1e-6))
        wrong(`${what}, point ${i / 3}, is not a unit direction`);
    }
  };
  given.cultures?.forEach(({ pack }, k) => {
    if (pack !== undefined && !isPackId(pack))
      wrong(`culture ${k} builds in the unknown pack '${pack}'; there are ${PACK_IDS.join(', ')}`);
  });
  given.links?.forEach((points, k) => unit(points, `link ${k}`));
  const names = given.featureNames?.filter(Boolean) as string[] | undefined;
  if (names && new Set(names).size !== names.length) wrong('two features share a name');
  const s = given.settlements;
  if (!s) return;
  unit(s.points, 'settlements');
  const count = s.points.length / 3;
  for (const [what, list] of [
    ['population', s.population],
    ['names', s.names],
    ['culture', s.culture],
  ] as const)
    if (list && list.length !== count)
      wrong(`${count} settlements and ${list.length} entries of ${what}`);
  const at = new Map<number, number>();
  givenCells(ctx.grid, s).forEach((c, i) => {
    const who = `settlement ${i}${s.names?.[i] ? ` (${s.names[i]})` : ''}`;
    if (!(s.population[i]! >= 1 && s.population[i]! < Infinity))
      wrong(`${who} has ${s.population[i]} people`);
    if (ctx.labels.label[c]! < 0) wrong(`${who} stands in the sea`);
    if (ctx.lakeDepth[c]! > 0) wrong(`${who} stands in a lake`);
    if (at.has(c)) wrong(`${who} shares its cell with settlement ${at.get(c)}`);
    at.set(c, i);
    const culture = s.culture?.[i] ?? -1;
    if (culture >= (given.cultures?.length ?? 0))
      wrong(`${who} has the unknown culture ${culture}`);
  });
}
