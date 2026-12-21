/**
 * The proving ground (WP-2.143, P-050, D-813): a test level of analytic pieces in a JSON layout
 * and the headless ground that answers the engine's `BodyGround` on it, for Node tests and for
 * its page (`apps/nornir/proving.html`, `src/app/proving/`). Later packages add to it: the
 * training dummy (WP-2.126), `WorldQuery` (WP-2.118) and the obstacles' collision (WP-2.119).
 */
export { ProvingGround } from './provingGround';
export {
  boxHeight,
  bumpHeight,
  ledgeHeight,
  ledgeRampRun,
  poolBed,
  rampHeight,
  rampRun,
} from './provingGround';
export { parseLayout, PROVING_LAYOUT } from './layout';
export { addProvingDummies, provingDummies } from './dummies';
export type { ProvingDummy } from './dummies';
export { provingSight } from './sight';
export type {
  BoulderPiece,
  BoxPiece,
  DummyPiece,
  BumpPiece,
  DenPiece,
  LedgePiece,
  PoolPiece,
  ProvingLayout,
  ProvingPiece,
  RampPiece,
  TrunkPiece,
} from './layout';
