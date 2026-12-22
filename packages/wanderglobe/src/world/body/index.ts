/**
 * `@nickelm/wanderglobe/body`: the kinematic body (WP-2.115, P-047, D-700 to D-703), a capsule moved by
 * a displacement over the one ground function, which reports its contacts, whether it stands
 * and its falls. Headless: a game's controllers and the engine's reference body move on it.
 */
export { BODY_RADIUS, KinematicBody } from './kinematicBody';
export type {
  BodyBlock,
  BodyColumn,
  BodyFall,
  BodyGate,
  BodyGround,
  BodySlope,
  BodySpec,
  BodyStep,
} from './kinematicBody';
export type {
  BodyContact,
  BodyObstacles,
  BodyShape,
  BodySlide,
  BodySupport,
} from './obstacles';
