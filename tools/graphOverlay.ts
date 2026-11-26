/** Draws the world graph onto an offline map. */
import type { RoadNetwork, WorldGraph } from '../src/world/graph/graph';
import {
  polylinePoint,
  settlementKind,
  settlementPoint,
  sitePoint,
} from '../src/world/graph/graph';
import type { MapCanvas, Rgb } from './mapCanvas';

const LANE: Rgb = [0.3, 0.85, 1];
const LANDMASS: Rgb = [1, 1, 1];
const ARCHIPELAGO: Rgb = [0.6, 1, 0.6];
const STRAIT: Rgb = [1, 0.3, 1];
const PORT: Rgb = [0.2, 0.6, 1];

const ROAD: readonly Rgb[] = [
  [1, 0.8, 0.35],
  [0.92, 0.92, 0.92],
  [0.62, 0.62, 0.62],
];
const ROAD_PX = [2, 1.3, 0.8];
const TOWN: Rgb = [1, 1, 1];
const BRIDGE: Rgb = [0.1, 0.1, 0.1];
const RAIL: Rgb = [0.24, 0.23, 0.21];

/** Roads, secondary first so motorways draw on top. */
export function drawRoads(c: MapCanvas, roads: RoadNetwork, color?: Rgb): void {
  for (const cls of [2, 1, 0]) {
    for (let k = 0; k < roads.count; k++) {
      if (roads.roadClass[k] !== cls) continue;
      const pts = roads.points.subarray(roads.offsets[k]! * 3, roads.offsets[k + 1]! * 3);
      c.polyline(pts, ROAD_PX[cls]!, () => color ?? ROAD[cls]!);
    }
  }
}

export function drawGraph(c: MapCanvas, g: WorldGraph): void {
  for (const lane of g.lanes) c.polyline(lane.points, 2, () => LANE);
  drawRoads(c, g.roads);
  // Railways: dark lines, yards as squares.
  for (let k = 0; k < g.railways.lines.count; k++) {
    const r = g.railways.lines;
    c.polyline(r.points.subarray(r.offsets[k]! * 3, r.offsets[k + 1]! * 3), 1, () => RAIL);
  }
  const yards = g.railways.yards;
  for (let i = 0; i < yards.cells.length; i++) c.square(sitePoint(yards, i), 1.5, RAIL);
  for (let i = 0; i < g.bridges.cells.length; i++) {
    c.square(
      [g.bridges.points[i * 3]!, g.bridges.points[i * 3 + 1]!, g.bridges.points[i * 3 + 2]!],
      1,
      BRIDGE,
    );
  }
  const s = g.settlements;
  for (let i = 0; i < s.cells.length; i++) {
    const kind = settlementKind(s.population[i]!);
    c.dot(settlementPoint(s, i), kind === 'city' ? 3 : kind === 'town' ? 2 : 1.2, TOWN);
  }
  for (const n of g.nodes) {
    for (let i = 0; i < n.ports.cells.length; i++) c.dot(sitePoint(n.ports, i), 2, PORT);
    c.dot(
      n.centroid,
      n.kind === 'landmass' ? 6 : 4,
      n.kind === 'landmass' ? LANDMASS : ARCHIPELAGO,
    );
  }
  for (const k of g.straits) c.square(k.point, 6, STRAIT);
  void polylinePoint;
}
