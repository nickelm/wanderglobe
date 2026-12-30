/**
 * What stands on the ground, for bodies, rays and sight (WP-2.119, D-703), headless: the solids
 * (`solid.ts`), the world's placed things as solids (`solids.ts`), and the field that keeps them
 * round the bodies a game names (`field.ts`) from its sources (`sources.ts`).
 */
export { BLOCK_LEVEL, FIELD, inBlock, ObstacleField } from './field';
export type { FollowedBody, ObstacleSource } from './field';
export { box, gapTo, planOf, raySolid, reachOf, round, sweepDisc, topAt } from './solid';
export type { Solid, SolidClass } from './solid';
export {
  bridgeSolids,
  COVER_OBSTACLES,
  coverSolid,
  kerbSolids,
  OBSTACLE,
  retainingSolids,
  townSolids,
  treeSolids,
} from './solids';
export type { PutSolid } from './solids';
export {
  coverSource,
  plantedCover,
  plantedFloor,
  plantedTrees,
  structureSource,
  townSource,
  treeSource,
} from './sources';
export type { PlacedItems, PlacedTrees, StructureItem, TownPlace } from './sources';
