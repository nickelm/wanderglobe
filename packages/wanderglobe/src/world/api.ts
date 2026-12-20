/**
 * `wanderglobe/world`: building and loading a world (P-047, Section 2). The coarse pass with its
 * graph (`buildWorld`), the worldgen client that runs the whole pipeline in a worker, the
 * browser's world cache (`WorldStore`) and `GENERATOR_VERSION`. The saves (`SaveStore`) stay
 * in the world store until WP-2.116 moves them into Nornir (D-685).
 */
export { buildWorld } from './worldBuild';
export type { BuiltWorld } from './worldBuild';
export { DEFAULT_PLANET_PARAMS } from './params';
export type { PlanetParams } from './params';
export { GENERATOR_VERSION, WorldStore, worldKey } from './worldStore';
export type { StoredWorld } from './worldStore';
export { GenerationCancelled, WorldgenClient } from '../workers/worldgenClient';
export type { GeneratedWorld } from '../workers/worldgenClient';
