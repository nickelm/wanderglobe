/**
 * `@nickelm/wanderglobe/dev`: the explorer's tools (P-047, Section 1; D-684; P-049, Section 1):
 * the browser benchmark (loaded on demand, `loadBrowserBench`) and the paths and counters it
 * shares with the headless runner, the places list, the review places and a world's places and
 * stations (`worldPlaces`), the edits overlay, the frame-time overlay and the atmosphere
 * settings; the checks and diagnostics (the GPU self-tests, the compute smoke test, the detail
 * kernel's probes) and the saga study's switch. The model viewer and the effects sandbox are
 * pages of their own (`/dev/viewer`, `/dev/sandbox`), and the pages' styles `/dev/style.css`.
 */
export * from './atmosphereSettings';
export * from './editsDebugView';
export * from './frameTimeOverlay';
export * from './places';
export * from './reviewPlaces';
export * from './bench/adapter';
export * from './bench/benchStats';
export * from './bench/path';
export { worldPlaces } from './worldPlaces';
export type { WorldPlaces } from './worldPlaces';
export { GPU_SELF_TESTS, runSelfTest } from '../world/gpu/selfTests';
export type { GpuSelfTest } from '../world/gpu/selfTests';
export { runComputeSmokeTest } from '../render/common/computeSmokeTest';
export { DETAIL_PROBES, parseDetailProbes } from '../render/common/terrain/detailKernel';
export type { DetailProbe } from '../render/common/terrain/detailKernel';
export { enableSagaStudy, SAGA_TRIAL_NAMES, sagaTrialNames } from '../render/world/sagaStudy';
export type { SagaTrial } from '../render/world/sagaStudy';

/** The browser benchmark (P-017), as its own chunk: loaded only when the URL asks for it. */
export function loadBrowserBench(): Promise<typeof import('./bench/browserBench')> {
  return import('./bench/browserBench');
}
