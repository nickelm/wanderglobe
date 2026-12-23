/**
 * What a game draws its figures with (WP-2.120, P-051): the layer that places and culls them,
 * the material that lights them as the engine's own, and the skeleton a pose core writes.
 */
export { EntityLayer } from './entityLayer';
export type { Entity, EntityOptions } from './entityLayer';
export { entityMaterial } from './entityMaterial';
export type { EntityMaterialOptions } from './entityMaterial';
export { EntitySkeleton } from './entitySkeleton';
