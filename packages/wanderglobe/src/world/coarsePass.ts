/**
 * The coarse pass: pipeline stages on a 256² tectonic grid, enough to read the
 * world and build its graph.
 *
 *   tectonic pipeline (plates … biomes) → drainage on the tectonic grid →
 *   world graph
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
import { buildWorldGraphWithContext } from './graph/builder';
import type { GraphBuild } from './graph/builder';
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
  onProgress?: ProgressCallback;
}

export function coarsePass(params: PlanetParams, options: CoarseOptions = {}): CoarseWorld {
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
  const build = buildWorldGraphWithContext({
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
  const graph = build.graph;
  timings.push(...graph.timings.map((t) => ({ stage: `graph: ${t.stage}`, ms: t.ms })));
  return { world, graph, build, timings };
}
