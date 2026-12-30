/**
 * `@nickelm/wanderglobe`: the engine's façade (WP-2.136, P-049 Section 1): `Engine`, the renderer
 * with the post-`init()` backend check, the world view and the map, a world opened and shown, the
 * camera and the render loop. The parts behind it have entries of their own: `/world` (opening
 * and loading a world, its facts), `/render` (the scenes, the cameras, placement, the models),
 * `/weather`, `/edits`, `/body`, `/contract`, `/core`, `/reference`, `/dev` and `/testing`.
 * `setAssetBase` points the fonts and the workers at a copy of the package for hosts whose
 * bundler does not follow `new URL(…, import.meta.url)` (WP-2.137).
 */
export { Engine } from './engine/engine';
export type { EngineFailure, EngineOpenOptions, EngineOptions } from './engine/engine';
/** What a host says of the old ways it lays (`Engine.setOldWays`, WP-3.8b). */
export type { OldWayHost } from './render/oldWays';
export { assetBase, setAssetBase } from './core/assets';
