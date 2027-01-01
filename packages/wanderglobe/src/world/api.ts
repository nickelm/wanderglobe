/**
 * `@nickelm/wanderglobe/world`: building, opening and loading a world (P-047, Section 2; P-049,
 * Section 1). `openWorld` (WP-2.136) assembles a world as the app needs it, from the browser's
 * cache or generated: the global pass, the alignments and their pool, the edits, the seams, the
 * settle pass (a kernel the caller passes), the checks and the timings; `worldSwitches` reads its
 * switches from the app's URL. The coarse pass with its graph (`buildWorld`), the worldgen client
 * that runs the pipeline in a worker, the browser's world cache (`WorldStore`) and
 * `GENERATOR_VERSION`, and the object stores a game names in the cache's database (`GameStore`),
 * where Nornir keeps its saves (D-685). The world facts a game plans with beside the graph: the
 * settlement tiers, the zones' settlements, the rivers' index, the arches' names, the highest
 * summit and the layered rock's landforms; the water of a tile for a renderer or a game that asks
 * about water, and the tide (`docs/water/water-data.md`). The weather, `WeatherPreset` included, is on
 * `/weather` (D-805).
 */
export { buildWorld } from './worldBuild';
export type { BuiltWorld, GraphWorld } from './worldBuild';
export { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from './params';
export type { PlanetParams } from './params';
export { COARSE_RESOLUTION } from './coarsePass';
export type { StageTiming, World } from './pipeline';
export type { TimingPhase } from './timingReport';
export type { GlobalWorld } from './globalPipeline';
/** What a host puts on the world by its own rules, near the eye (`WorldScene.sites`, P-079). */
export type {
  LaidSite,
  Site,
  SiteGround,
  SiteField,
  SiteLook,
  SiteStone,
  SiteTown,
} from './sites/site';
/** Roads nobody keeps up, by the places they led through (`Engine.setOldWays`, WP-3.8b). */
export type { EndAt, OldWay, OldWayPiece } from './networks/oldWays';
export { GameStore, GENERATOR_VERSION, WorldStore, worldKey } from './worldStore';
export type { GameStoreSpec, StoredWorld } from './worldStore';
export { GenerationCancelled, WorldgenClient } from '../workers/worldgenClient';
export type { GeneratedWorld, SettleLand } from '../workers/worldgenClient';
export {
  BUILD_STEPS,
  buildCancelled,
  endAlignmentWorkers,
  openWorld,
  worldSwitches,
} from './open/openWorld';
export type {
  BuildStep,
  OldWaysLaid,
  OpenedWorld,
  OpenWorldOptions,
  SettleInput,
  WorldReport,
  WorldTimings,
  WorldSwitches,
} from './open/openWorld';
/** The walkability field of an opened world and the workers that build it (`buildWalkField`, `/query`). */
export { walkHostOf } from './open/walkHost';
export type { WalkedWorld } from './open/walkHost';
/** The trails up the peaks laid on demand (`OpenedWorld.trails` is one), over a world a tool opened. */
export { trailLayerOf } from './open/worldTrails';
export { WalkWorkers } from '../workers/walkPool';
export { groundSlopes } from './gpu/groundSlopes';
export type { Alignments } from './networks/alignments';
export type { OrganicSwitches } from './networks/organicRoads';
export { CITY_POPULATION } from './settlements/tiers';
export { zoneSettlements } from './zones';
export { RiverIndex } from './riverIndex';
export { nameArches } from './names';
export { namedSummit } from './geography/finalRelief';
export { findLandformSites } from './geology/landformSites';
export type { LandformSite, Summit } from './geology/landformSites';
/** The planned rivers, and the water of any tile as cells and as texture layers, with the tide. */
export { WaterIndex } from './water/waterIndex';
export {
  cellDirection,
  cellIndex,
  makeWaterCells,
  NO_WATER,
  sedimentOf,
  turbidityOf,
  waterCells,
  waterDataInput,
  WaterKind,
} from './water/waterData';
export type { WaterCells, WaterDataInput } from './water/waterData';
export { packWaterCells, packWaterFloats } from './water/waterPack';
export type { PackedWater } from './water/waterPack';
export { tideLevel, tidePhase, tideShare } from './water/tides';
