/**
 * `@nickelm/wanderglobe/dev`: the explorer's tools (P-047, Section 1; D-684; P-049, Section 1):
 * the browser benchmark (loaded on demand, `loadBrowserBench`) and the paths and counters it
 * shares with the headless runner, the places list, the review places and a world's places and
 * stations (`worldPlaces`), the edits overlay, the frame-time overlay and the atmosphere
 * settings; the checks and diagnostics (the GPU self-tests, the compute smoke test, the detail
 * kernel's probes) and the saga study's switch; the debug panel's lists of the view's modes,
 * the map's layers and the paint's parts, and its parsers of their URL switches (moved from
 * `/render`, WP-2.137, D-810; the types they list stay on `/render`). The model viewer and the
 * effects sandbox are pages of their own (`/dev/viewer`, `/dev/sandbox`), and the pages' styles
 * `/dev/style.css`.
 */
export * from './atmosphereSettings';
export * from './editsDebugView';
export * from './frameTimeOverlay';
export * from './places';
export * from './placeTrip';
export * from './reviewPlaces';
export * from './bench/adapter';
export * from './bench/benchStats';
export * from './bench/path';
export { GpuMemoryMeter, meterGpuMemory, typedArrayParts } from './memoryInventory';
export type { MemoryPart } from './memoryInventory';
export { townStop } from './townStops';
export type { TownSight } from './townStops';
export { worldPlaces } from './worldPlaces';
export type { WorldPlaces } from './worldPlaces';
export { GPU_SELF_TESTS, runSelfTest } from '../world/gpu/selfTests';
export type { GpuSelfTest } from '../world/gpu/selfTests';
export { runComputeSmokeTest } from '../render/common/computeSmokeTest';
export { DETAIL_PROBES, parseDetailProbes } from '../render/common/terrain/detailKernel';
export type { DetailProbe } from '../render/common/terrain/detailKernel';
export { enableSagaStudy, SAGA_TRIAL_NAMES, sagaTrialNames } from '../render/world/sagaStudy';
export type { SagaTrial } from '../render/world/sagaStudy';
export { VIEW_MODES } from '../render/common/globeMesh';
export { GRASS_MODES } from '../render/world/ground/grassLayer';
export { INFRA_LAYERS } from '../render/map/infra/infraModel';
export { PATH_LAYERS } from '../render/map/infra/pathModel';
export { FOREST_PAINT_PARTS, parseForestPaint } from '../render/world/forest/forestPaint';
export { PAINT_COVER_PARTS, parseCoverPaint } from '../render/world/ground/coverPaint';
export { OBJECT_PAINT_PARTS, parseObjectPaint } from '../render/common/models/materialPaint';
/** The fine relief's scales (D-895): the kinds the panel lists and the parser of `?fineScale=`. */
export { FINE_SCALE_KINDS, FINE_SCALE_MAX, parseFineScales } from '../world/fineRelief';
export type { FineScaleKind, FineScales } from '../world/fineRelief';
export { parseSoftForms } from '../render/common/models/softForms';

/** The browser benchmark (P-017), as its own chunk: loaded only when the URL asks for it. */
export function loadBrowserBench(): Promise<typeof import('./bench/browserBench')> {
  return import('./bench/browserBench');
}
