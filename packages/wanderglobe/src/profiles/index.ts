/**
 * `@nickelm/wanderglobe/profiles` (WP-2.138, P-049 Section 9, P-050; D-784, D-794, D-814):
 * engine profiles as data. `EngineProfile`, the module registry, the budget types, the ground
 * detail's named layers and the ground profile; `defineProfile` makes a game's own from a
 * published one. Renderer-free: it imports nothing of the engine, and `core` and `world` never
 * import it (lint), so no profile can change a world record.
 */
export { DEVICE_PROFILE } from './device';
export { GROUND_PROFILE } from './ground';
export { LAYER_ALIASES, LAYER_NAMES, isLayerName, layerNamed, parseLayerList } from './layers';
export type { LayerBudget, LayerName, LayerPatch, ProfileLayers } from './layers';
export { defineProfile } from './profile';
export type {
  EngineBudgets,
  EngineProfile,
  GovernorStep,
  LodBudget,
  MemoryBudget,
  PrefetchBudget,
  ProfileDefaults,
  ProfilePatch,
} from './profile';
export { ENGINE_MODULES, MODULE_IDS, isModuleId } from './registry';
export type { ModuleId, ModuleInfo } from './registry';
