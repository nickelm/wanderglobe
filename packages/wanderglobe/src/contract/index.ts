/**
 * `@nickelm/wanderglobe/contract`: the frozen data contract with the game (P-046, D-601, WP-2.110d; D-680).
 *
 * What Nornir's historian and director read: the coarse fields of `WorldGraphInput`, the
 * `WorldGraph`, and the one height function for execution (`HeightService`, `LayeredGround`,
 * `lineOfSight`), with what builds them from a seed; and what the historian writes for a
 * settlement, its `SettlementPast` (D-1176), with the rock kinds its building stone is named by. `tests/contract.test.ts` imports only this
 * entry and pins three things: the types (through its fixtures), the surface (the names this
 * entry exports) and the values (the digests for seeds 1983, 4 and 7 at `GENERATOR_VERSION`).
 * The mesas, buttes and fins with their countries (`WorldGraph.forms`, D-969) are there in an opened
 * world alone: `buildWorld` leaves them out, as it does the trails to the peaks.
 * The zones (`Zones`, D-1550, approved by Niklas on 2026-12-31) are read-only: the finish stage cuts
 * them, and the game's director plans on them.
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
export type { BigForm, BigFormKind, FormCountry, WorldForms } from '../world/forms/bigForms';
export type { GivenCulture, GivenSettlements, StyleName, WorldGiven } from '../world/graph/given';
export { RockKind } from '../world/geology/rocks';
export type { WorldGraph } from '../world/graph/graph';
export type { WorldGraphInput } from '../world/graph/input';
export type {
  FoundingKind,
  PastEvent,
  PastEventKind,
  SettlementPast,
} from '../world/settlements/grown/types';
export { buildWorld } from '../world/worldBuild';
export type { BuiltWorld } from '../world/worldBuild';
export { DEFAULT_PLANET_PARAMS } from '../world/params';
export type { PlanetParams } from '../world/params';
export { GENERATOR_VERSION } from '../world/worldStore';
export { NO_ZONE } from '../world/zones';
export type { ZoneRecord, Zones } from '../world/zones';
