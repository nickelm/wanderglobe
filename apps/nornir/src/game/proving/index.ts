/**
 * The proving ground (WP-2.143, P-050, D-813): a test level of analytic pieces in a JSON layout
 * and the headless ground that answers the engine's `BodyGround` on it, for Node tests and for
 * its page (`apps/nornir/proving.html`, `src/app/proving/`). Later packages add to it: the
 * training dummies (WP-2.126), what stands on it as obstacles (`provingObstacles`) and the world
 * queries over it (`provingQuery`), WP-2.122, and where the first foes stand (`foes.ts`,
 * WP-2.161).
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
export { ARENA_LAYOUT } from './arena';
export { parseLayout, PROVING_LAYOUT } from './layout';
export { addProvingDummies, provingDummies } from './dummies';
export type { ProvingDummy } from './dummies';
export { provingObstacles } from './obstacles';
export { provingQuery, provingSight } from './sight';
export {
  PROVING_BARSARK,
  PROVING_DOZEN,
  PROVING_FOE_SPOTS,
  PROVING_GALTBARSARK,
  PROVING_HUSKARL,
  PROVING_ROVARE,
  PROVING_ULVHEDIN,
  provingFoeCount,
} from './foes';
export type { ProvingFoeSpot } from './foes';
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
