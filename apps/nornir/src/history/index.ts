/**
 * The history simulation (phase 3, docs/build-order.md): shards, peoples, realms, faiths, wars and
 * ruins over three simulated millennia, written to a record that can be asked who did what,
 * where, when and why (D-046, D-062). The sundering of the god is its first event.
 *
 *   const record = simulateHistory(decodeSnapshot(text), { seed: 7 });
 *   new Chronicle(record).ask({ kinds: ['realm-falls'], from: 1000, to: 1500 });
 *
 * Layering (eslint.config.js): a deterministic stage under the same rule as the physical
 * pipeline, with randomness only from rng(seed, "stream-name") and arithmetic from `maths.ts`. It
 * reads the world through a snapshot (`snapshot/`), which `buildSnapshot` makes of the world
 * graph's side of the engine; it imports nothing of the renderer, the app pages, the workers or
 * the game, and it changes nothing: what it would change in the ground it proposes, as traces.
 */
export * from './chronicle/chronicle';
export * from './chronicle/prose';
export { worldGiven } from './given';
export { homesOf, NO_HOME } from './homes';
export type { Home, Homes, HomeStart } from './homes';
export { HISTORY_VERSION, historyKey } from './version';
export { settlementPlan } from './plan';
export type {
  PlannedDeepRoad,
  PlannedDungeon,
  PlannedRoad,
  PlannedSettlement,
  SettlementPlan,
} from './plan';
export * from './record/timeline';
export { MARK_TUNING, markOf, marksOf, seatsOf } from './writer/marks';
export type { DeadTree, Mark, SiteEdit } from './writer/marks';
export { OLD_ROAD_TUNING, oldRoadsOf, roadHost, roadLeft, roadSites } from './writer/oldRoads';
export type { OldRoad, RoadLeft, RoadSite } from './writer/oldRoads';
export { AQUEDUCT, aqueductKey, aqueductsIn, aqueductSites, findCourse } from './writer/aqueducts';
export type { Aqueduct, AqueductLaid, AqueductSite } from './writer/aqueducts';
export { graveyardNear, sitesOf } from './writer/sites';
export { oldLandOf, OLD_LAND_TUNING } from './writer/oldLand';
export type { OldLand, Tenure } from './writer/oldLand';
export { REMAINS, REMAINS_TUNING, RemainsField, remainsOn } from './writer/remains';
export type { Remain, RemainKind } from './writer/remains';
export type { GraveyardAt, MarkSite } from './writer/sites';
export { finish, writeMark, writeTrace, WRITER_TUNING } from './writer/writer';
export type { Graveyard, RoadLine, Stone, Tree, Written } from './writer/writer';
export type { Ground } from './writer/site';
export * from './record/types';
export { simulateHistory } from './sim/simulate';
export { SCHOOL_TUNING, schoolsOf } from './sim/schools';
export type { Field } from './sim/schools';
export { checkRecord } from './verify/check';
export { drift, driftOf, driftOfLargest } from './verify/drift';
export type { Drift } from './verify/drift';
export { empireReport, empiresOf } from './chronicle/empires';
export type { EmpireArc } from './chronicle/empires';
export { CRITERIA, judgeWorld } from './verify/worlds';
export type { Criterion, Verdict } from './verify/worlds';
export { livesOf } from './verify/lives';
export type { Lives } from './verify/lives';
export { quantile, statsOf } from './verify/stats';
export type { HistoryStats } from './verify/stats';
export { decodeSnapshot, encodeSnapshot, snapshotDigest } from './snapshot/format';
export type { HistorySnapshot } from './snapshot/format';
