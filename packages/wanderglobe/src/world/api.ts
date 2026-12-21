/**
 * `@nickelm/wanderglobe/world`: building and loading a world (P-047, Section 2). The coarse pass with its
 * graph (`buildWorld`), the worldgen client that runs the whole pipeline in a worker, the
 * browser's world cache (`WorldStore`) and `GENERATOR_VERSION`, and the object stores a game names
 * in the cache's database (`GameStore`), where Nornir keeps its saves since WP-2.116 (D-685).
 * `WeatherPreset` names the weather a game's record keeps.
 */
export { buildWorld } from './worldBuild';
export type { BuiltWorld } from './worldBuild';
export { DEFAULT_PLANET_PARAMS } from './params';
export type { PlanetParams } from './params';
export { GameStore, GENERATOR_VERSION, WorldStore, worldKey } from './worldStore';
export type { GameStoreSpec, StoredWorld } from './worldStore';
export type { WeatherPreset } from './weather/presets';
export { GenerationCancelled, WorldgenClient } from '../workers/worldgenClient';
export type { GeneratedWorld } from '../workers/worldgenClient';
