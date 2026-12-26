/**
 * `@nickelm/wanderglobe/query` (WP-2.118, D-703): what a game asks of the ground and waits for in
 * the world, headless. `WorldQuery` answers over the one height function and the layered ground;
 * `WorldEvents` tells of the day's phases, the weather, thunder and ground made ready. The renderer's
 * source of the drawn ground is `drawnGround` on `/render`. `ObstacleField` keeps what stands on
 * the ground round the bodies a game names (WP-2.119), for `KinematicBody.obstacles` (`/body`) and
 * `WorldQueryOptions.obstacles`: the world view has one over what it draws (`WorldScene.obstacles`), and a
 * game without the view, a test or a proving ground, makes its own over an `ObstacleSource`.
 */
export { WorldQuery } from './worldQuery';
export type {
  GroundAnswer,
  GroundCoverKind,
  QueryObstacles,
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
export type { QueryTide, TideCoast } from './tide';
export { groundOf, tileGround } from './ground';
export type { GroundRead, GroundSource, TileGroundOptions } from './ground';
/** The ground's shapes of 6 to 50 m (WP-2.145), which `tileGround` reads. */
export { fineReliefOf } from '../fineRelief';
export type { FineRelief } from '../fineRelief';
export type { RoadClass } from './roads';
export { inBlock, ObstacleField } from '../obstacles/field';
export type { FollowedBody, ObstacleSource } from '../obstacles/field';
export { box as solidBox, round as solidDisc } from '../obstacles/solid';
export type { Solid, SolidClass } from '../obstacles/solid';
export type { PutSolid } from '../obstacles/solids';
/** Where a walker can go over a region, and by which way (WP-2.123, D-704). */
export * from '../walk';
/** The trail up a named peak, laid or not yet (WP-2.124a). */
export { peakTrailOf } from './peakTrail';
export type { PeakTrailAnswer, PeakTrailRecord } from './peakTrail';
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
