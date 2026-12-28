/**
 * Builds the world graph from the coarse pass. This module and its stages are
 * the only graph-facing code that reads world maps.
 *
 * It works in two halves (P-059). The land (`graphGround`), which nobody has made:
 *
 *   landmasses and statistics → port sites → land nodes (landmasses and
 *   archipelagos) → ocean grid, shipping routes, straits and node distances →
 *   habitability → features (geography/), still without names → the chosen wonders
 *
 * and what peoples have made of it (`graphOn`), the engine's own or as given (`given.ts`):
 *
 *   settlements (cities, towns, villages, hamlets) → movement cost, roads
 *   between the towns, cities and larger villages (with their gravity-model
 *   hierarchy) and bridges → tracks to the smaller villages and the hamlets →
 *   urban extents of towns, cities and villages → footpaths → routes
 *   (pass and coast roads) → names (names/)
 *
 * A caller may work between the two, on the land, and give the second half what it found.
 *
 * Deterministic: settlements draw from rng(seed, "settlements"), urban extents
 * from rng(seed, "urban"), names from rng(seed, "names"); every other
 * stage is free of randomness, with ties broken by cell and node index.
 */
import { labelLandmasses, landmassStats, referenceSlope } from '../landmasses';
import { hamletStart, roadStart, settlementSlice } from './graph';
import type { SaltFlatSite, WorldGraph } from './graph';
import { buildTracks } from './tracks';
import { buildPaths } from './paths';
import { CapWalker, forestDensity, steepestDescent } from './input';
import type { GraphContext, WorldGraphInput } from './input';
import { crossingNearness, crossingScores, crossingSites } from './crossings';
import { movementCost, RiverGeometry } from './movement';
import { buildNodes } from './nodes';
import type { NodeBuild } from './nodes';
import { buildRoads } from './roads';
import { buildRoutes } from './routes';
import { urbanExtents } from './urban';
import { habitability, placeSettlements, portCellsOf } from './settlements';
import { checkGiven, givenRoutes } from './given';
import type { WorldGiven } from './given';
import { buildSeaLanes } from './ocean';
import { portSites } from './sites';
import { extractFeatures } from '../geography';
import { nameWorld } from '../names';
import { selectWonders } from './wonders';

export function graphContext(input: WorldGraphInput): GraphContext {
  const { grid, height, biome, reliefScale, radius } = input;
  const labels = labelLandmasses(grid, height, radius);
  const slope = referenceSlope(grid, height, reliefScale, radius);
  const stats = landmassStats(grid, labels, height, biome, slope, reliefScale, radius);
  return {
    ...input,
    labels,
    stats,
    slope,
    forest: forestDensity(biome),
    cellSize: (radius * Math.PI) / 2 / grid.n,
    receiver: input.receiver ?? steepestDescent(grid, height),
  };
}

export function buildWorldGraph(input: WorldGraphInput): WorldGraph {
  return buildWorldGraphWithContext(input).graph;
}

/**
 * What the builder knows beyond the graph, for tools and tests that read the
 * builder's context. In-process only: not stored or transferred.
 */
export interface GraphBuild {
  graph: WorldGraph;
  ctx: GraphContext;
  nodes: NodeBuild;
  walker: CapWalker;
}

/** What the graph holds of the land before anyone has settled it; its features have no names yet. */
export type LandGraph = Pick<
  WorldGraph,
  | 'resolution'
  | 'radius'
  | 'nodes'
  | 'habitability'
  | 'crossings'
  | 'features'
  | 'lanes'
  | 'straits'
  | 'nodeDistance'
  | 'saltFlats'
  | 'wonders'
>;

/**
 * The first half with the state the second needs. In-process only, and good for one graph:
 * `graphOn` writes the flavors and the names into the land's own lists.
 */
export interface GraphGround {
  input: WorldGraphInput;
  ctx: GraphContext;
  walker: CapWalker;
  nodes: NodeBuild;
  ocean: ReturnType<typeof buildSeaLanes>;
  /** Habitability 0..1 per cell, unrounded. */
  suit: Float32Array;
  land: LandGraph;
  timings: { stage: string; ms: number }[];
}

/** The land half of the graph. */
export function graphGround(input: WorldGraphInput): GraphGround {
  const timings: { stage: string; ms: number }[] = [];
  let t0 = performance.now();
  const lap = (stage: string) => {
    const now = performance.now();
    timings.push({ stage, ms: now - t0 });
    t0 = now;
  };
  const ctx = graphContext(input);
  // Crossing sites before settlements and roads, which both use them.
  const crossingRivers = new RiverGeometry(ctx);
  const crossingScore = crossingScores(ctx, crossingRivers);
  const crossings = crossingSites(ctx, crossingRivers, crossingScore);
  ctx.crossing = new Float32Array(ctx.grid.cellCount);
  crossings.cells.forEach((c, i) => (ctx.crossing![c] = crossings.score[i]!));
  ctx.crossingNear = crossingNearness(ctx, crossings);
  const walker = new CapWalker(ctx.grid);
  lap('landmasses');
  const ports = portSites(ctx, walker);
  lap('sites');
  const nb = buildNodes(ctx, ports);
  lap('nodes');
  const ocean = buildSeaLanes(ctx, nb);
  lap('sea lanes');
  const suit = habitability(ctx, portCellsOf(nb.nodes));
  lap('habitability');
  const geo: { saltFlats?: SaltFlatSite[] } = {};
  const features = extractFeatures(
    {
      ctx,
      nodes: nb.nodes,
      nodeOfLandmass: nb.nodeOfLandmass,
      members: nb.members,
      straits: ocean.straits,
      timings,
    },
    geo,
  );
  lap('features');
  const wonders = selectWonders({ features, radius: ctx.radius }, input.seed ?? 0);
  lap('wonders');
  return {
    input,
    ctx,
    walker,
    nodes: nb,
    ocean,
    suit,
    timings,
    land: {
      resolution: ctx.grid.n,
      radius: ctx.radius,
      nodes: nb.nodes,
      habitability: Uint8Array.from(suit, (h) => Math.round(h * 255)),
      crossings,
      features,
      lanes: ocean.lanes,
      straits: ocean.straits,
      nodeDistance: ocean.nodeDistance,
      saltFlats: geo.saltFlats,
      wonders,
    },
  };
}

/** The peoples' half of the graph, on its land: the engine's own, or as given. */
export function graphOn(g: GraphGround, given?: WorldGiven): GraphBuild {
  const { ctx, walker, nodes: nb, land } = g;
  if (given) checkGiven(ctx, given);
  const seed = g.input.seed ?? 0;
  const timings = [...g.timings];
  let t0 = performance.now();
  const lap = (stage: string) => {
    const now = performance.now();
    timings.push({ stage, ms: now - t0 });
    t0 = now;
  };
  const settlements = placeSettlements(
    ctx,
    nb.nodes,
    nb.nodeOfLandmass,
    walker,
    seed,
    g.suit,
    given,
  );
  lap('settlements');
  // Towns, cities and the larger villages share the aligned network; the rest have tracks.
  const onRoads = settlementSlice(settlements, roadStart(settlements));
  const cost = movementCost(ctx);
  const roads = buildRoads(ctx, onRoads, cost, given ? givenRoutes(ctx.grid, given) : []);
  lap('roads');
  const tracks = buildTracks(ctx, settlements, onRoads.cells.length, roads.network, cost);
  lap('tracks');
  const urban = urbanExtents(
    ctx,
    settlementSlice(settlements, hamletStart(settlements)),
    roads.network,
    seed,
  );
  lap('urban extents');
  // Footpaths and trails grow from the settlements, the network and the
  // drainage (WP-2.6): after the urban extents, whose area sizes the mill spurs.
  const { paths, mills } = buildPaths(ctx, settlements, roads.network, tracks, cost, urban);
  lap('paths');
  const routes = buildRoutes(ctx, roads.network, land.features, nb.nodeOfLandmass);
  lap('routes');
  const graph: WorldGraph = {
    resolution: land.resolution,
    radius: land.radius,
    // Named below: the land keeps its own, without names.
    nodes: land.nodes.map((n) => ({ ...n })),
    settlements,
    habitability: land.habitability,
    roads: roads.network,
    tracks,
    paths,
    mills,
    bridges: roads.bridges,
    crossings: land.crossings,
    routes,
    urban,
    features: { ...land.features, names: [...land.features.names] },
    lanes: land.lanes,
    straits: land.straits,
    nodeDistance: land.nodeDistance,
    saltFlats: land.saltFlats,
    wonders: land.wonders,
    water: [],
    timings,
  };
  nameWorld(graph, seed, given);
  lap('names');
  return { graph, ctx, nodes: nb, walker };
}

export function buildWorldGraphWithContext(input: WorldGraphInput): GraphBuild {
  return graphOn(graphGround(input));
}
