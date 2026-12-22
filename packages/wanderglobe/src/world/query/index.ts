/**
 * `@nickelm/wanderglobe/query` (WP-2.118, D-703): what a game asks of the ground and waits for in
 * the world, headless. `WorldQuery` answers over the one height function and the layered ground;
 * `WorldEvents` tells of the day's phases, the weather, thunder and ground made ready. The renderer's
 * source of the drawn ground is `drawnGround` on `/render`.
 */
export { WorldQuery } from './worldQuery';
export type {
  GroundAnswer,
  GroundCoverKind,
  RayAnswer,
  RayHit,
  RayObstacles,
  RayOptions,
  SlopeAnswer,
  StandBlock,
  SurfaceAnswer,
  WalkableAnswer,
  WalkerShape,
  WaterAnswer,
  WaterKind,
  WorldQueryOptions,
} from './worldQuery';
export { groundOf, tileGround } from './ground';
export type { GroundRead, GroundSource, TileGroundOptions } from './ground';
/** The ground's shapes of 6 to 50 m (WP-2.145), which `tileGround` reads. */
export { fineReliefOf } from '../fineRelief';
export type { FineRelief } from '../fineRelief';
export type { RoadClass } from './roads';
/** The codes `WorldQuery.surface` answers in, and their names. */
export { Biome, BIOME_NAMES } from '../biomes';
export { ROCK_KIND_NAMES, RockKind } from '../geology/rocks';
export {
  DAY_PHASES,
  horizonDip,
  PHASE_ANGLES,
  sunAngle,
  weatherState,
  WorldEvents,
} from './worldEvents';
export type {
  DayPhase,
  EventPlace,
  PhaseAngles,
  PhaseEvent,
  ReadyEvent,
  ThunderEvent,
  WeatherEvent,
  WeatherKind,
  WeatherState,
  WorldEvent,
  WorldEventsOptions,
  WorldEventType,
} from './worldEvents';
