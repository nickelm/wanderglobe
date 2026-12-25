/**
 * The walkability field, the ways over it and the way round what holds a body (WP-2.123, D-704),
 * published on `@nickelm/wanderglobe/query`. The workers that build and search (`WalkWorkers`) and
 * the host of an opened world (`walkHostOf`) are on `/world`.
 */
export {
  BLOCKED_SHARES,
  cropField,
  SLOPE_CLASS,
  SLOPE_CLASS_NAMES,
  slopeClass,
  WALK_FIELD,
  WalkField,
  walkFieldBytes,
  WATER_CLASS,
} from './field';
export type { SlopeClassName, WalkFieldData, WalkLimits, WalkLink } from './field';
export { FINER, walkFieldOf } from './fill';
export type { WalkGround } from './fill';
export { buildWalkField, WalkCancelled } from './build';
export type { WalkBuildStats, WalkHost } from './build';
export { walkInline } from './jobs';
export type { WalkRunner } from './jobs';
export { findWalk } from './route';
export type { WalkAnswer } from './route';
export type { WalkLine } from './refine';
export type { WalkGait, WayBlock } from './way';
export { nearWay } from './near';
export type { NearWay } from './near';
/** The trails up the named peaks (WP-2.124), and the limits they are laid under. */
export { PATH_LIMITS } from './lay';
export type { TrailBlock, TrailFail } from './lay';
export { layPeakTrails, TRAIL_DRAWN_UNDER, trailDrawn } from './trails';
export type { LaidTrail, PeakTrailsAsk, PeakTrailsStats } from './trails';
/** The same laid on demand over an opened world, `OpenedWorld.trails` (WP-2.124a). */
export { PeakTrailLayer, TRAIL_REACH } from './trailLayer';
export type { TrailLayerOptions, TrailProgress, TrailShelf } from './trailLayer';
export { TRAIL_VERSION } from './trailRecord';
export type { StoredTrail, TrailGroundKey } from './trailRecord';
export {
  loadWalkField,
  packWalkField,
  saveWalkField,
  unpackWalkField,
  walkFieldKey,
} from './record';
export type { WalkFieldRecord } from './record';
