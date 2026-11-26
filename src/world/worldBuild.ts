/**
 * The whole world from a seed: the coarse pass (tectonics to biomes on the
 * 256² grid, drainage, the world graph with settlements, roads, railways,
 * bridges, named geography and the chosen wonders). The world is a function of
 * the seed alone; nothing here steers it toward any geography.
 */
import type { WorldSeed } from '../core/rng';
import { coarsePass } from './coarsePass';
import type { CoarseOptions, CoarseWorld } from './coarsePass';
import type { PlanetParams } from './params';
import type { StageTiming } from './pipeline';
import type { WorldGraph } from './graph/graph';
import { graphBuffers } from './graph/graph';

export interface BuiltWorld extends CoarseWorld {
  /** The seed generated. */
  seed: WorldSeed;
}

export function buildWorld(params: PlanetParams, options: CoarseOptions = {}): BuiltWorld {
  const coarse = coarsePass(params, options);
  return { ...coarse, seed: params.seed };
}

/**
 * What the app keeps of a world besides its maps: the seed, the graph and the
 * stage timings. Stored with the world (worldStore.ts).
 */
export interface GraphWorld {
  seed: WorldSeed;
  graph: WorldGraph;
  timings: StageTiming[];
}

export function graphWorld(w: BuiltWorld): GraphWorld {
  return { seed: w.seed, graph: w.graph, timings: w.timings };
}

/** Typed arrays of a GraphWorld, for a transfer list. */
export function graphWorldBuffers(s: GraphWorld): ArrayBuffer[] {
  return graphBuffers(s.graph);
}
