/**
 * `@nickelm/wanderglobe/contract`: the frozen data contract with the game (P-046, D-601, WP-2.110d; D-680).
 *
 * What Nornir's historian and director read: the coarse fields of `WorldGraphInput`, the
 * `WorldGraph`, and the one height function for execution (`HeightService`, `LayeredGround`,
 * `lineOfSight`), with what builds them from a seed. `tests/contract.test.ts` imports only this
 * entry and pins three things: the types (through its fixtures), the surface (the names this
 * entry exports) and the values (the digests for seeds 1983, 4 and 7 at `GENERATOR_VERSION`).
 * What the game answers the land with (`WorldGiven`, P-059) enters through `buildWorld`'s `given`
 * here and `openWorld`'s `history` in the app; a world to which nothing is given keeps its digests.
 * A change to any of the three needs Niklas's approval, named in the commit.
 */
export { Vec3d } from '../core/vec3d';
export { COARSE_RESOLUTION } from '../world/coarsePass';
export type { PhysicalWorld } from '../world/coarsePass';
export {
  GroundLayers,
  HeightService,
  LayeredGround,
  lineOfSight,
  NO_INTERIORS,
  terrainEditsFor,
} from '../world/edits';
export type { GivenCulture, GivenSettlements, StyleName, WorldGiven } from '../world/graph/given';
export type { WorldGraph } from '../world/graph/graph';
export type { WorldGraphInput } from '../world/graph/input';
export { buildWorld } from '../world/worldBuild';
export type { BuiltWorld } from '../world/worldBuild';
export { DEFAULT_PLANET_PARAMS } from '../world/params';
export type { PlanetParams } from '../world/params';
export { GENERATOR_VERSION } from '../world/worldStore';
