/** Draws the world graph onto an offline map. */
import type { RoadNetwork, WorldGraph } from '../src/world/graph/graph';
import {
  RoadClass,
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

/** Per RoadClass: main road, local road. */
const ROAD: readonly Rgb[] = [
  [1, 0.8, 0.35],
  [0.75, 0.75, 0.75],
];
const ROAD_PX = [1.6, 0.8];
const TOWN: Rgb = [1, 1, 1];
const TRACK: Rgb = [0.55, 0.5, 0.42];
const BRIDGE: Rgb = [0.1, 0.1, 0.1];

/** Roads, local roads first so main roads draw on top. */
export function drawRoads(c: MapCanvas, roads: RoadNetwork, color?: Rgb): void {
  for (const cls of [RoadClass.Local, RoadClass.Main]) {
    for (let k = 0; k < roads.count; k++) {
      if (roads.roadClass[k] !== cls) continue;
      const pts = roads.points.subarray(roads.offsets[k]! * 3, roads.offsets[k + 1]! * 3);
      c.polyline(pts, ROAD_PX[cls]!, () => color ?? ROAD[cls]!);
    }
  }
}

export function drawGraph(c: MapCanvas, g: WorldGraph): void {
  for (const lane of g.lanes) c.polyline(lane.points, 2, () => LANE);
  const t = g.tracks;
  for (let k = 0; k < (t?.count ?? 0); k++)
    c.polyline(t.points.subarray(t.offsets[k]! * 3, t.offsets[k + 1]! * 3), 0.5, () => TRACK);
  drawRoads(c, g.roads);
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
    const r = kind === 'city' ? 3 : kind === 'town' ? 2 : kind === 'village' ? 1.2 : 0.6;
    c.dot(settlementPoint(s, i), r, TOWN);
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
