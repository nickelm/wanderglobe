/**
 * The world graph: the world in the terms a traveller or a game would use. Land
 * nodes, settlements, roads, bridges, shipping routes and named
 * geography, built once from the coarse pass and read by everything that plans
 * over the world rather than over its tiles.
 *
 * Everything here is plain data: numbers, strings, arrays and typed arrays.
 * It survives structured cloning (postMessage, IndexedDB), and
 * `graphBuffers` lists the typed arrays a worker can transfer.
 *
 * Positions are unit directions from the planet center ([x, y, z] or
 * xyz-interleaved Float64Array). Distances are great-circle meters on the
 * planet's surface. Cell indices refer to the coarse grid the graph was built
 * on (`resolution` cells per face edge); readers treat them as opaque ids.
 */
import * as exact from '../../core/exact';
import { PLANET_SCALE } from '../../core/units';
import type { WorldForms } from '../forms/bigForms';
import type { WaterFeature } from '../water/features';

export type Point = [number, number, number];

/** Candidate sites (ports), struct-of-arrays, best first. */
export interface SiteList {
  /** Coarse-grid cell of each site. */
  cells: Int32Array;
  /** Unit direction of each site, xyz interleaved. */
  points: Float64Array;
  /** Suitability 0..1. */
  scores: Float32Array;
}

/** Area fractions by terrain class (see worldgen/landmasses.ts). */
export interface TerrainMix {
  plains: number;
  hills: number;
  mountains: number;
  forest: number;
  desert: number;
  ice: number;
}

export type NodeKind = 'landmass' | 'archipelago';

/**
 * A landmass of at least LANDMASS_MIN_AREA, or a cluster of smaller islands
 * within ARCHIPELAGO_LINK of each other (single linkage, coast to coast).
 */
export interface LandNode {
  id: number;
  kind: NodeKind;
  /** Land area (m²); for an archipelago, the sum over its islands. */
  area: number;
  centroid: Point;
  coastlineLength: number;
  latMin: number;
  latMax: number;
  terrain: TerrainMix;
  /** Number of islands (1 for a landmass). */
  islandCount: number;
  /** Radius of the smallest cap around the centroid that holds all of the node's land (m). */
  extent: number;
  /** Candidate port sites: sheltered coast with deep water close inshore. */
  ports: SiteList;
  /** The node's named feature (continent, island or archipelago) in `WorldGraph.features`. */
  feature: number;
  /** Naming flavor of the node's region (names/flavors.ts). */
  flavor: number;
}

/** A shipping route: the least-cost path over the coarse ocean grid between port sites of two nodes. */
export interface SeaLane {
  id: number;
  /** Node ids, a < b. */
  a: number;
  b: number;
  /** Port site index within each node's `ports`. */
  portA: number;
  portB: number;
  /** Route from port A to port B, xyz interleaved unit directions. */
  points: Float64Array;
  length: number;
  /** Narrowest water along the route away from its ends (m); Infinity in open ocean. */
  minWidth: number;
  /** Where the route is narrowest. */
  narrowest: Point;
  /** Fraction of the route through sea ice. */
  ice: number;
}

/** A strait narrower than STRAIT_MAX_WIDTH on a sea lane. */
export interface Strait {
  id: number;
  point: Point;
  /** Strait width (m). */
  width: number;
  /** Sea lanes through the strait. */
  lanes: number[];
}

/**
 * Settlements of every kind, struct-of-arrays, by population, largest first (ties in
 * placement order), so the kinds follow each other: cities, towns, villages, then
 * hamlets (`hamletStart`), and the settlements on the network of `WorldGraph.roads`
 * come first (`roadStart`). The coarse pass puts towns, cities and villages on coarse-cell
 * centers, at most one to a cell, and hamlets anywhere inside a cell, several to a cell. Once the
 * ground is drawn, those that lie in the water and the ports far from theirs move to dry land or
 * to the shore (`settlements/ashoreGraph.ts`): their points change, their cells, order and names do
 * not.
 */
export interface SettlementList {
  /** Coarse-grid cell of each settlement. */
  cells: Int32Array;
  /** Unit direction, xyz interleaved. */
  points: Float64Array;
  /** People; the kind follows from it (`settlementKind`). */
  population: Float32Array;
  /** Land node, or −1 for islands in no node. */
  node: Int32Array;
  /** SETTLEMENT_PORT | SETTLEMENT_RIVER | SETTLEMENT_COAST | SETTLEMENT_PILES. */
  flags: Uint8Array;
  names: string[];
  /**
   * Index into the given settlements (`WorldGiven`), −1 for the hamlets and outlying villages the
   * engine added; absent, as `style` is, in a world to which nothing was given.
   */
  given?: Int32Array;
  /** Index into the given cultures, the nearest given settlement's for those the engine added; −1 for none. */
  culture?: Int16Array;
  /** `Style` of that culture, `NO_STYLE` where the engine's rule decides. */
  style?: Uint8Array;
  /**
   * The style pack of each given culture that names one (`GivenCulture.pack`), by `culture`; null
   * where the region decides, and absent where none names any.
   */
  packs?: readonly (string | null)[];
}

export const SETTLEMENT_PORT = 1;
export const SETTLEMENT_RIVER = 2;
export const SETTLEMENT_COAST = 4;
/** Stands over shallow, calm water on piles: told once the ground is drawn (`settlements/ashore.ts`). */
export const SETTLEMENT_PILES = 8;

/**
 * Kinds of settlement at pre-industrial scale (D-067): a city above 10,000 people, a
 * town 1,000–10,000, a village 100–1,000, a hamlet under 100. Farmsteads, one household
 * each, belong to the zone tier (D-069), not the graph.
 */
export type SettlementKind = 'city' | 'town' | 'village' | 'hamlet';
/** Map classes of a settlement. */
export type SettlementClass = SettlementKind;
/** The kinds, largest first. */
export const SETTLEMENT_KINDS: readonly SettlementKind[] = ['city', 'town', 'village', 'hamlet'];
/** The least population of a city, a town and a village. */
export const CITY_MIN_POPULATION = 10_000;
export const TOWN_MIN_POPULATION = 1_000;
export const VILLAGE_MIN_POPULATION = 100;

export function settlementKind(population: number): SettlementKind {
  return population >= CITY_MIN_POPULATION
    ? 'city'
    : population >= TOWN_MIN_POPULATION
      ? 'town'
      : population >= VILLAGE_MIN_POPULATION
        ? 'village'
        : 'hamlet';
}

/**
 * Settlements of at least this many people stand on the network of `WorldGraph.roads`,
 * which is aligned with the world; smaller villages and the hamlets have tracks
 * (`WorldGraph.tracks`, D-140).
 */
export const ROAD_MIN_POPULATION = 650;

/** The number of settlements with at least `population` people: they come first. */
export function settlementsAtLeast(s: SettlementList, population: number): number {
  const p = s.population;
  let lo = 0;
  let hi = p.length;
  // Ordered by population, so a binary search finds the boundary.
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (p[mid]! < population) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

/** Index of the first hamlet (the count of towns, cities and villages): hamlets come last. */
export function hamletStart(s: SettlementList): number {
  return settlementsAtLeast(s, VILLAGE_MIN_POPULATION);
}

/** Index of the first settlement off the road network (on tracks): those before it are on roads. */
export function roadStart(s: SettlementList): number {
  return settlementsAtLeast(s, ROAD_MIN_POPULATION);
}

/** The first `count` settlements as a list of their own, sharing the arrays (views). */
export function settlementSlice(s: SettlementList, count: number): SettlementList {
  return {
    cells: s.cells.subarray(0, count),
    points: s.points.subarray(0, count * 3),
    population: s.population.subarray(0, count),
    node: s.node.subarray(0, count),
    flags: s.flags.subarray(0, count),
    names: s.names.slice(0, count),
    ...(s.given ? { given: s.given.subarray(0, count) } : {}),
    ...(s.culture ? { culture: s.culture.subarray(0, count) } : {}),
    ...(s.style ? { style: s.style.subarray(0, count) } : {}),
    ...(s.packs ? { packs: s.packs } : {}),
  };
}

/**
 * Road classes, widest first: set by the gravity-model traffic each
 * road carries (roads.ts `classifyRoads`). In-world, a main road is a king's
 * road and a local road a road or a track (D-043, D-066).
 */
export const RoadClass = { Main: 0, Local: 1 } as const;
export type RoadClass = (typeof RoadClass)[keyof typeof RoadClass];
export const ROAD_CLASS_NAMES: readonly string[] = ['main road', 'local road'];
/** Width of the road's surface per road class (m). */
export const ROAD_WIDTH: readonly number[] = [8, 5];

/**
 * Road surfaces. Between towns (`RoadNetwork.surface`, set with the class) main roads are
 * packed gravel and local roads dirt, both in the color of the soil they cross; `Paved` is
 * cobbles, laid by the renderer on the stretches near towns and cities. `Footpath` and
 * `Trail` (WP-2.6) are no road's: a path's mark in the terrain shader carries its class as
 * its surface, worn earth for a footpath and a faint, broken streak for a trail.
 */
export const RoadSurface = { Paved: 0, Gravel: 1, Dirt: 2, Footpath: 3, Trail: 4 } as const;
export type RoadSurface = (typeof RoadSurface)[keyof typeof RoadSurface];
export const ROAD_SURFACE_NAMES: readonly string[] = [
  'paved',
  'gravel',
  'dirt',
  'footpath',
  'trail',
];

/**
 * A road network as polylines through coarse-cell centers. Polylines meet at
 * shared end cells (junctions, settlements), so the network is connected
 * wherever the roads are.
 */
export interface RoadNetwork {
  count: number;
  /** Point range of polyline k: [offsets[k], offsets[k + 1]). */
  offsets: Uint32Array;
  cells: Int32Array;
  /** Unit directions, xyz interleaved. */
  points: Float64Array;
  /** RoadClass per polyline. */
  roadClass: Uint8Array;
  /** RoadSurface per polyline. */
  surface: Uint8Array;
  /**
   * Gravity-model traffic over each polyline: the summed flows
   * P_a · P_b / d² (people², d in km, at least TRAFFIC_MIN_DISTANCE) between pairs of
   * hub settlements (roads.ts) whose shortest road path uses it. 0 on spurs.
   */
  traffic: Float32Array;
  /** Route (index into `WorldGraph.routes`) each polyline belongs to, or −1. */
  route: Int32Array;
}

/**
 * Kinds of path (D-066): the footpath, walked earth a person made, and the game
 * trail, the track animals keep. Both edit no terrain: they are surface marks.
 */
export const PathClass = { Footpath: 0, Trail: 1 } as const;
export type PathClass = (typeof PathClass)[keyof typeof PathClass];
export const PATH_CLASS_NAMES: readonly string[] = ['footpath', 'game trail'];

/**
 * The path network (paths.ts): footpaths and game trails as two-point
 * polylines, like the tracks — topology until aligned, so its points are its
 * ends and need not be cell centers.
 */
export interface PathNetwork {
  count: number;
  /** Point range of link k: always exactly [2k, 2k + 2). */
  offsets: Uint32Array;
  cells: Int32Array;
  points: Float64Array;
  /** PathClass per link. */
  pathClass: Uint8Array;
}

/**
 * The trails to named peaks (peakTrails.ts, WP-2.124): each is a link of `WorldGraph.paths` of two
 * points, the settlement's and the peak's, and the last `count` links there are these. Whether a
 * trail reaches the top is told by the alignments, which lay it.
 */
export interface PeakTrails {
  count: number;
  /** The link in `WorldGraph.paths`. */
  path: Int32Array;
  /** The peak, an index in `WorldGraph.features`. */
  peak: Int32Array;
  /** The settlement it leaves from, an index in `WorldGraph.settlements`. */
  settlement: Int32Array;
}

/** Mill sites (D-581): where a settlement's plan would put its mill. */
export interface MillSites {
  count: number;
  /** Unit direction of each site, xyz interleaved. */
  points: Float64Array;
  /** The settlement each mill serves. */
  settlement: Int32Array;
}

/** Kinds of route: named pass and coast roads. */
export const RouteKind = { Pass: 0, Coast: 1 } as const;
export type RouteKind = (typeof RouteKind)[keyof typeof RouteKind];

/**
 * Routes: chains of road polylines that read as one road. Notable chains through
 * mountain passes or along coasts get names ("the Kessar Pass Road"), whatever
 * their class; roads carry no numbers (D-043).
 */
export interface RouteList {
  count: number;
  /** Road polylines of route k, in order along it: roads[offsets[k], offsets[k + 1]). */
  offsets: Uint32Array;
  roads: Int32Array;
  /** Widest class on the route. */
  roadClass: Uint8Array;
  kind: Uint8Array;
  /** Length along the route (m). */
  length: Float32Array;
  /** Naming region (land node) of the route, −1 if none. */
  region: Int32Array;
  /** "the Kessar Pass Road", from the toponymy stage ("" until it runs). */
  names: string[];
}

/**
 * Urban extents: one polygon per settlement, `URBAN_VERTICES` unit
 * directions around it in counterclockwise order seen from above, grown from the
 * settlement's built-up area along its roads and held back by water and steep ground.
 */
export interface UrbanExtents {
  /** xyz interleaved, URBAN_VERTICES points per settlement in settlement order. */
  points: Float64Array;
  /** Built-up area of each polygon (m²). */
  area: Float32Array;
}

export const URBAN_VERTICES = 24;

/**
 * Crossing sites: the best place to bridge each reach of a river
 * that needs a bridge, on the coarse grid, with its score (0..1).
 */
export interface CrossingList {
  cells: Int32Array;
  points: Float64Array;
  score: Float32Array;
  /** Width of the river there (m): the water plan's, once there is one (`water/onGraph.ts`). */
  riverWidth: Float32Array;
}

/**
 * Kinds of bridge (D-102). Codes in `BridgeList.kind`: timber for short spans,
 * local roads and wooded or cold land; stone arches otherwise, several of them
 * for a long span; rope where a local road crosses a deep, narrow gorge, which
 * only the aligned crossing knows (`bridgeKind` in bridges.ts).
 */
export const BridgeKind = { Timber: 0, Stone: 1, Rope: 2 } as const;
export type BridgeKind = (typeof BridgeKind)[keyof typeof BridgeKind];
export const BRIDGE_KIND_NAMES: readonly string[] = ['timber', 'stone', 'rope'];
/** `BridgeList.detour` when no way round is found within reach. */
export const DETOUR_NONE = -1;

/**
 * Bridges where roads cross rivers that need one (BRIDGE_MIN_WIDTH
 * and wider): every one a place a route depends on.
 */
export interface BridgeList {
  cells: Int32Array;
  points: Float64Array;
  /** Width of the river spanned (m): the water plan's, once there is one (`water/onGraph.ts`). */
  riverWidth: Float32Array;
  /** Polyline of the road carried (in the network the bridge belongs to). */
  road: Int32Array;
  roadClass: Uint8Array;
  /** Kind (BridgeKind), from the span, the land and what it carries. */
  kind: Uint8Array;
  /** Span (m). */
  span: Float32Array;
  /** Traffic of the road carried (the network's units). */
  traffic: Float32Array;
  /**
   * Extra distance (m) the way round on the same network takes if the bridge
   * falls, or DETOUR_NONE when none is found within reach.
   */
  detour: Float32Array;
  /** Names ("Brann Bridge", "Oskel Bridge II"), set by the naming stage. */
  names: string[];
}

// ---- Named features (design pipeline steps 7 and 8) ----

/** Kinds of named feature. Codes are stored in `FeatureList.kind`. */
export const FeatureKind = {
  Continent: 0,
  Island: 1,
  Archipelago: 2,
  Ocean: 3,
  Sea: 4,
  Bay: 5,
  Strait: 6,
  Lake: 7,
  Range: 8,
  Peak: 9,
  Hills: 10,
  Plain: 11,
  Plateau: 12,
  Desert: 13,
  Forest: 14,
  Wetland: 15,
  River: 16,
  /** A playa of a closed basin: a long, flat, open run of salt. */
  SaltFlat: 17,
  /** A natural wonder candidate; its `measure` is the `WonderKind`. */
  Wonder: 18,
} as const;
export type FeatureKind = (typeof FeatureKind)[keyof typeof FeatureKind];
export const FEATURE_KIND_COUNT = 19;
export const FEATURE_KIND_NAMES: readonly string[] = [
  'continent',
  'island',
  'archipelago',
  'ocean',
  'sea',
  'bay',
  'strait',
  'lake',
  'range',
  'peak',
  'hills',
  'plain',
  'plateau',
  'desert',
  'forest',
  'wetland',
  'river',
  'salt flat',
  'wonder',
];

export type FeatureGeometry = 'point' | 'polyline' | 'polygon';

/**
 * Geometry per kind. Polygons are rasters on the coarse grid: a feature's cells are
 * those whose entry in its layer (`FEATURE_LAYER`) holds its id; an archipelago is
 * the union of its islands (features whose `parent` is the archipelago). Their
 * polyline (`offsets`, `points`) is a label axis: the longest chord through the
 * anchor along the feature's principal direction. Points have no polyline.
 */
export const FEATURE_GEOMETRY: readonly FeatureGeometry[] = [
  'polygon', // continent
  'polygon', // island
  'polygon', // archipelago (union of its islands)
  'polygon', // ocean
  'polygon', // sea
  'polygon', // bay
  'point', // strait
  'polygon', // lake
  'polygon', // range (with its ridge line as the polyline)
  'point', // peak
  'polygon', // hills
  'polygon', // plain
  'polygon', // plateau
  'polygon', // desert
  'polygon', // forest
  'polygon', // wetland
  'polyline', // river
  'point', // salt flat
  'point', // wonder
];

/** Raster layers of polygon features; each cell belongs to at most one feature per layer. */
export type FeatureLayer = 'land' | 'water' | 'relief' | 'cover';
export const FEATURE_LAYER: readonly (FeatureLayer | null)[] = [
  'land',
  'land',
  null,
  'water',
  'water',
  'water',
  null,
  'water',
  'relief',
  null,
  'relief',
  'relief',
  'relief',
  'cover',
  'cover',
  'cover',
  null,
  null,
  null,
];

/**
 * The world's named geography, struct-of-arrays in id order.
 *
 * Per-kind meaning of `height` and `measure`:
 *
 * | Kind | height (m, physical) | measure |
 * |---|---|---|
 * | peak | summit height | prominence (m, physical) |
 * | range, hills, plateau | highest point | mean height (m) |
 * | river | source height | discharge at the mouth (m³/s) |
 * | strait | 0 | width of water (m) |
 * | sea, bay, ocean | 0 | greatest distance from land (m) |
 * | lake | surface height | greatest depth (m) |
 * | desert | highest point | hot (sand) share of its cells, 0..1 |
 * | others | highest point | 0 |
 */
export interface FeatureList {
  count: number;
  kind: Uint8Array;
  /** 0..1, comparable across kinds: labels rank by it. */
  importance: Float32Array;
  /** Label anchor, xyz interleaved unit directions: a point inside the feature. */
  anchor: Float64Array;
  /** Radius of a cap around the anchor that holds the feature (m). */
  extent: Float32Array;
  /** Area (m²) of polygons, length (m) of rivers, 0 for points. */
  size: Float32Array;
  height: Float32Array;
  measure: Float32Array;
  /** Enclosing feature: a peak's range, an island's archipelago; −1 if none. */
  parent: Int32Array;
  /** Naming region: the land node the feature lies on or next to (−1 if none). */
  region: Int32Array;
  /** Polyline of feature k: points [offsets[k], offsets[k + 1]). */
  offsets: Uint32Array;
  /** Unit directions, xyz interleaved. */
  points: Float64Array;
  /** Feature id per coarse cell in each raster layer, −1 for none. */
  layers: Record<FeatureLayer, Int16Array>;
  names: string[];
}

/** Kinds of natural wonder, heightened versions of Earth features. */
export const WonderKind = {
  Tepui: 0,
  GiantFalls: 1,
  KarstBay: 2,
  PillarForest: 3,
  SaltLake: 4,
  Travertine: 5,
  CraterLake: 6,
  CalvingGlacier: 7,
  MineralHills: 8,
  Monolith: 9,
  BlueHole: 10,
  BasaltCauseway: 11,
} as const;
export type WonderKind = (typeof WonderKind)[keyof typeof WonderKind];
export const WONDER_KIND_NAMES: readonly string[] = [
  'tepui',
  'giant waterfall',
  'drowned karst bay',
  'sandstone pillar forest',
  'salt lake on a playa',
  'travertine terraces',
  'caldera crater lake',
  'calving glacier',
  'rainbow mineral hills',
  'monolith',
  'blue hole',
  'basalt causeway',
];

/** A salt flat: a closed basin's playa. */
export interface SaltFlatSite {
  /** Feature id of the salt flat. */
  feature: number;
  /** Coarse cell nearest its middle. */
  cell: number;
  /** Area (m²). */
  area: number;
  /** True if a straight run of at least SALT_FLAT_MIN_RUN fits: a natural racing ground. */
  longRun: boolean;
}

export interface WorldGraph {
  /** Coarse grid cells per face edge the graph was built on. */
  resolution: number;
  radius: number;
  nodes: LandNode[];
  settlements: SettlementList;
  /**
   * Habitability 0..255 per coarse cell (fertile, flat, watered lowland
   * high): where people live outside towns. Drives rural night lights.
   */
  habitability: Uint8Array;
  /**
   * Roads between the towns, cities and larger villages (`roadStart`), aligned with the
   * world (src/world/networks/): polylines through coarse-cell centers.
   */
  roads: RoadNetwork;
  /**
   * Tracks: the local roads to the smaller villages and the hamlets (tracks.ts), two-point
   * polylines from each to a neighbor or to the network of `roads`, topology only until the
   * zone tier aligns them (D-069, D-140). Their cells are the cells of their ends; their
   * points need not be cell centers.
   */
  tracks: RoadNetwork;
  /**
   * Footpaths and game trails (paths.ts, WP-2.6, D-066): two-point polylines,
   * topology only, for the fine routing to align where the player walks and
   * the map's closest band to draw. They edit no terrain (D-066); their
   * crossings are fords and footbridges, decided when they are aligned.
   */
  paths: PathNetwork;
  /**
   * The trails to named peaks, among `paths` (WP-2.124). Absent from the coarse pass: the peaks
   * move until the relief is final.
   */
  peakTrails?: PeakTrails;
  /**
   * The big forms, mesas, buttes and fins, with their countries (`forms/bigForms.ts`, WP-2.155).
   * Absent from the coarse pass: they are placed on the finest ground, clear of what the graph has.
   */
  forms?: WorldForms;
  /**
   * Mill sites (D-581): the streamside spot each spur ends at, one per
   * settlement on a stream (two for a city), where the plan's own rule
   * would place its mill.
   */
  mills: MillSites;
  bridges: BridgeList;
  /** Crossing sites on the rivers that need bridges. */
  crossings: CrossingList;
  /** Named roads: pass and coast roads. */
  routes: RouteList;
  /** Urban extent polygons per settlement. */
  urban: UrbanExtents;
  /** Named geography. */
  features: FeatureList;
  lanes: SeaLane[];
  straits: Strait[];
  /**
   * Coast-to-coast sea distance between nodes (m), row-major nodes × nodes;
   * Infinity where no sea route exists, 0 on the diagonal.
   */
  nodeDistance: Float32Array;
  /** Salt flats of closed basins. */
  saltFlats?: SaltFlatSite[];
  /** Feature ids of the world's chosen natural wonders (graph/wonders.ts), sorted. */
  wonders: number[];
  /**
   * The water's places in a fixed order: falls, rapids, deltas, estuaries, fans and dams along the
   * rivers, then lakes, oxbows, crater lakes and hot springs (D-1003). Empty from the coarse pass
   * alone: the water plan, made on the eroded world, fills it (`water/onGraph.ts`). Places with the
   * same `river` lie on one river.
   */
  water: WaterFeature[];
  timings: { stage: string; ms: number }[];
}

// ---- Tuning ----

/** Minimum distance between candidate port sites (m). */
export const PORT_SPACING = 120e3;
/** Islands closer than this, coast to coast, merge into one archipelago (m; follows the planet). */
export const ARCHIPELAGO_LINK = 300e3 * PLANET_SCALE;
/** Straits narrower than this are recorded on the shipping routes (m; follows the planet). */
export const STRAIT_MAX_WIDTH = 150e3 * PLANET_SCALE;

// ---- Helpers ----

export function sitePoint(list: SiteList, i: number): Point {
  return [list.points[i * 3]!, list.points[i * 3 + 1]!, list.points[i * 3 + 2]!];
}

export function siteCount(list: SiteList): number {
  return list.cells.length;
}

export function polylinePoint(points: Float64Array, i: number): Point {
  return [points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!];
}

/** Great-circle distance between unit directions (m). */
export function surfaceDistance(a: Readonly<Point>, b: Readonly<Point>, radius: number): number {
  const cx = a[1] * b[2] - a[2] * b[1];
  const cy = a[2] * b[0] - a[0] * b[2];
  const cz = a[0] * b[1] - a[1] * b[0];
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return radius * exact.atan2(Math.sqrt(cx * cx + cy * cy + cz * cz), dot);
}

/** Latitude and longitude (rad) of a unit direction (+Y north, +Z lon 0, +X lon 90° E). */
export function pointLatLon(p: Readonly<Point>): { lat: number; lon: number } {
  return { lat: exact.asin(Math.max(-1, Math.min(1, p[1]))), lon: exact.atan2(p[0], p[2]) };
}

/** Shortest surface distance from a point to a polyline (m), by sampling segments. */
export function distanceToPolyline(
  p: Readonly<Point>,
  points: Float64Array,
  radius: number,
): number {
  let best = Infinity;
  const count = points.length / 3;
  for (let i = 0; i < count; i++) {
    best = Math.min(best, surfaceDistance(p, polylinePoint(points, i), radius));
  }
  return best;
}

export function nodeDistance(g: WorldGraph, a: number, b: number): number {
  return g.nodeDistance[a * g.nodes.length + b]!;
}

/** Every typed array in the graph, for a postMessage transfer list. */
export function graphBuffers(g: WorldGraph): ArrayBuffer[] {
  const out: ArrayBufferLike[] = [g.nodeDistance.buffer];
  for (const n of g.nodes)
    out.push(n.ports.cells.buffer, n.ports.points.buffer, n.ports.scores.buffer);
  for (const l of g.lanes) out.push(l.points.buffer);
  const s = g.settlements;
  out.push(s.cells.buffer, s.points.buffer, s.population.buffer, s.node.buffer, s.flags.buffer);
  out.push(g.habitability.buffer);
  out.push(...roadBuffers(g.roads), ...bridgeBuffers(g.bridges), ...featureBuffers(g.features));
  out.push(...roadBuffers(g.tracks));
  out.push(
    g.paths.offsets.buffer,
    g.paths.cells.buffer,
    g.paths.points.buffer,
    g.paths.pathClass.buffer,
  );
  const pt = g.peakTrails;
  if (pt) out.push(pt.path.buffer, pt.peak.buffer, pt.settlement.buffer);
  out.push(g.mills.points.buffer, g.mills.settlement.buffer);
  const cr = g.crossings;
  out.push(cr.cells.buffer, cr.points.buffer, cr.score.buffer, cr.riverWidth.buffer);
  const rt = g.routes;
  out.push(rt.offsets.buffer, rt.roads.buffer, rt.roadClass.buffer, rt.kind.buffer);
  out.push(rt.length.buffer, rt.region.buffer);
  out.push(g.urban.points.buffer, g.urban.area.buffer);
  // A buffer may appear only once in a transfer list.
  return [...new Set(out)] as ArrayBuffer[];
}

export function roadBuffers(r: RoadNetwork): ArrayBufferLike[] {
  return [
    r.offsets.buffer,
    r.cells.buffer,
    r.points.buffer,
    r.roadClass.buffer,
    r.surface.buffer,
    r.traffic.buffer,
    r.route.buffer,
  ];
}

export function bridgeBuffers(b: BridgeList): ArrayBufferLike[] {
  return [
    b.cells.buffer,
    b.points.buffer,
    b.riverWidth.buffer,
    b.road.buffer,
    b.roadClass.buffer,
    b.kind.buffer,
    b.span.buffer,
    b.traffic.buffer,
    b.detour.buffer,
  ];
}

export function settlementPoint(s: SettlementList, i: number): Point {
  return [s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!];
}

export function settlementCount(s: SettlementList): number {
  return s.cells.length;
}

export function featureBuffers(f: FeatureList): ArrayBufferLike[] {
  return [
    f.kind.buffer,
    f.importance.buffer,
    f.anchor.buffer,
    f.extent.buffer,
    f.size.buffer,
    f.height.buffer,
    f.measure.buffer,
    f.parent.buffer,
    f.region.buffer,
    f.offsets.buffer,
    f.points.buffer,
    f.layers.land.buffer,
    f.layers.water.buffer,
    f.layers.relief.buffer,
    f.layers.cover.buffer,
  ];
}

export function featureAnchor(f: FeatureList, i: number): Point {
  return [f.anchor[i * 3]!, f.anchor[i * 3 + 1]!, f.anchor[i * 3 + 2]!];
}

/** The polyline of feature i (a subarray view, xyz interleaved). */
export function featurePolyline(f: FeatureList, i: number): Float64Array {
  return f.points.subarray(f.offsets[i]! * 3, f.offsets[i + 1]! * 3);
}

/** Feature ids of the given kinds. */
export function featuresOfKind(f: FeatureList, ...kinds: FeatureKind[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < f.count; i++) if (kinds.includes(f.kind[i] as FeatureKind)) out.push(i);
  return out;
}

/** The feature of a layer at a coarse cell, or −1. */
export function featureAt(f: FeatureList, layer: FeatureLayer, cell: number): number {
  return f.layers[layer][cell]!;
}

/** Display text of a name on the map: cartographic labels drop the leading article. */
export function labelText(name: string): string {
  return name.startsWith('the ') ? name.slice(4) : name;
}

/** The feature of the given kinds whose anchor is nearest to `p`, within `within` (m), or −1. */
export function nearestFeature(
  g: WorldGraph,
  p: Readonly<Point>,
  kinds: readonly FeatureKind[],
  within = Infinity,
): number {
  const f = g.features;
  let best = -1;
  let bestD = within;
  for (let i = 0; i < f.count; i++) {
    if (!kinds.includes(f.kind[i] as FeatureKind)) continue;
    const d = surfaceDistance(p, featureAnchor(f, i), g.radius);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

/**
 * Features of the given kinds that run along a polyline: at least `share` of the
 * feature's own polyline (its anchor, for points) lies within `within` (m) of the
 * line. Most important first.
 */
export function featuresAlong(
  g: WorldGraph,
  line: Float64Array,
  kinds: readonly FeatureKind[],
  within: number,
  share = 0.3,
): number[] {
  const f = g.features;
  const out: number[] = [];
  for (let i = 0; i < f.count; i++) {
    if (!kinds.includes(f.kind[i] as FeatureKind)) continue;
    const own = featurePolyline(f, i);
    const pts = own.length > 0 ? own : f.anchor.subarray(i * 3, i * 3 + 3);
    const n = pts.length / 3;
    let near = 0;
    for (let k = 0; k < n; k++) {
      if (distanceToPolyline(polylinePoint(pts, k), line, g.radius) <= within) near++;
    }
    if (near >= share * n) out.push(i);
  }
  return out.sort((a, b) => f.importance[b]! - f.importance[a]! || a - b);
}

/** The urban extent polygon of settlement i (a subarray view, xyz interleaved). */
export function urbanPolygon(u: UrbanExtents, i: number): Float64Array {
  return u.points.subarray(i * URBAN_VERTICES * 3, (i + 1) * URBAN_VERTICES * 3);
}

/** The points of road polyline k (a subarray view, xyz interleaved). */
export function roadPolyline(r: RoadNetwork, k: number): Float64Array {
  return r.points.subarray(r.offsets[k]! * 3, r.offsets[k + 1]! * 3);
}
