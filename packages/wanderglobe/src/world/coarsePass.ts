/**
 * The coarse pass: pipeline stages on a 256² tectonic grid, enough to read the
 * world and build its graph.
 *
 *   tectonic pipeline (plates … biomes) → drainage on the tectonic grid →
 *   world graph
 *
 * Its two halves (`coarseLand`, `coarseGraph`) part where the land ends and what peoples made
 * of it begins, so that a history can be simulated between them (P-059).
 *
 * The coarse pass skips GPU erosion: drainage runs on the tectonic heights,
 * which is enough for the rivers that set crossings and port scores. It runs on
 * the CPU, in the world worker, in Node tools and in tests.
 */
import { CubeGrid } from '../core/cubeGrid';
import { computeDrainage } from './drainage';
import type { PlanetParams } from './params';
import { generateWorld } from './pipeline';
import type { ProgressCallback, StageTiming, World } from './pipeline';
import { graphGround, graphOn } from './graph/builder';
import type { GraphBuild, GraphGround, LandGraph } from './graph/builder';
import type { WorldGiven } from './graph/given';
import type { WorldSeed } from '../core/rng';
import type { WorldGraph } from './graph/graph';

/** The coarse grid's cells per face edge: about 6 km cells on the default radius (D-086). */
export const COARSE_RESOLUTION = 128;

export interface CoarseWorld {
  world: World;
  graph: WorldGraph;
  /** Builder state for tools and tests; in-process only. */
  build: GraphBuild;
  timings: StageTiming[];
}

export interface CoarseOptions {
  resolution?: number;
  grid?: CubeGrid;
  /** What the peoples have made of the land (P-059), or what works it out from the land. */
  given?: WorldGiven | ((land: PhysicalWorld) => WorldGiven | undefined);
  onProgress?: ProgressCallback;
}

/** The world before anyone has settled it: plain data, which a structured clone carries. */
export interface PhysicalWorld {
  seed: WorldSeed;
  world: World;
  graph: LandGraph;
}
/** The first half of the coarse pass, with the state the second needs (in-process only, for one use). */
export interface CoarseStart {
  land: PhysicalWorld;
  ground: GraphGround;
  timings: StageTiming[];
}
/** Tectonics to drainage, and the graph's land. */
export function coarseLand(params: PlanetParams, options: CoarseOptions = {}): CoarseStart {
  const resolution = options.grid?.n ?? options.resolution ?? COARSE_RESOLUTION;
  const grid =
    options.grid && options.grid.n === resolution ? options.grid : new CubeGrid(resolution);
  const world = generateWorld(params, {
    resolution,
    grid,
    onProgress: (stage, f) => options.onProgress?.(stage, f * 0.8),
  });
  const timings = [...world.info.timings];
  const t0 = performance.now();
  options.onProgress?.('drainage', 0.8);
  const m = world.maps;
  // Closed basins keep their water where evaporation beats inflow.
  const drainage = computeDrainage(resolution, m.height, m.runoff, params.radius, {
    temperature: m.temperature,
    precipitation: m.precipitation,
  });
  m.discharge = drainage.discharge;
  m.lakeDepth = drainage.lakeDepth;
  timings.push({ stage: 'coarse drainage', ms: performance.now() - t0 });
  options.onProgress?.('world graph', 0.85);
  const ground = graphGround({
    grid,
    height: m.height,
    biome: m.biome,
    uplift: m.uplift,
    discharge: drainage.discharge,
    lakeDepth: drainage.lakeDepth,
    receiver: drainage.receiver,
    basinCell: drainage.basinCell,
    province: m.province,
    lithology: m.lithology,
    reliefScale: params.reliefScale,
    radius: params.radius,
    seed: params.seed,
  });
  return { land: { seed: params.seed, world, graph: ground.land }, ground, timings };
}

/** The graph on that land, with the settlements, roads and names given or the engine's own. */
export function coarseGraph(start: CoarseStart, given?: WorldGiven): CoarseWorld {
  const build = graphOn(start.ground, given);
  const timings = [
    ...start.timings,
    ...build.graph.timings.map((t) => ({ stage: `graph: ${t.stage}`, ms: t.ms })),
  ];
  return { world: start.land.world, graph: build.graph, build, timings };
}

export function coarsePass(params: PlanetParams, options: CoarseOptions = {}): CoarseWorld {
  const start = coarseLand(params, options);
  const { given } = options;
  return coarseGraph(start, typeof given === 'function' ? given(start.land) : given);
}
