/**
 * world: the planet generation pipeline (docs/world-design.md, "World Generation Pipeline").
 *
 * Stages, each drawing randomness only from its own named stream, rng(seed, "<stage>"):
 *   plates (unsteered seeds and types) · crust · boundaries · uplift · elevation and sea level ·
 *   climate (provisional) · biomes
 * Later stages add detail noise, GPU erosion and rivers, then the world graph with its
 * settlements, roads, railways, ports and named geography.
 *
 * May use three/webgpu and three/tsl for GPU compute. Must not import render or app.
 */
export * from './params';
export * from './pipeline';
export { Biome, BIOME_NAMES } from './biomes';
export { BoundaryType, BOUNDARY_NAMES } from './boundaries';
