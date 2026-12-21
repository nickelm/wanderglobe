/**
 * `@nickelm/wanderglobe`: the engine's façade (WP-2.136, P-049 Section 1): `Engine`, the renderer
 * with the post-`init()` backend check, the world view and the map, a world opened and shown, the
 * camera and the render loop. The parts behind it have entries of their own: `/world` (opening
 * and loading a world, its facts), `/render` (the scenes, the cameras, placement, the models),
 * `/weather`, `/edits`, `/body`, `/contract`, `/core`, `/reference`, `/dev` and `/testing`.
 */
export { Engine } from './engine/engine';
export type { EngineFailure, EngineOpenOptions, EngineOptions } from './engine/engine';
