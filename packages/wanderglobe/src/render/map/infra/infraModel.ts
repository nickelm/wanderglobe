/**
 * What the map draws of settlements and infrastructure besides the urban fill and the
 * city glyphs (visual-style, Settlements and Infrastructure): roads and bridges, as lines and marks for the overlay layer
 * (overlays/mapOverlayLayer.ts). Pure TypeScript: tests run it without a GPU.
 *
 * - **Roads.** Screen-space ribbons with a darker casing, colored and sized by class
 *   (main roads wider and a warm brown, local roads thinner and paler), in the Region
 *   band. There a road that is laid (the aligned record) goes as it winds in the world, at
 *   its own heights (`laidRoads`, WP-2.295). One that is not laid, and every main road in the
 *   Continent band, runs through coarse-cell centers, so its polyline is smoothed (two
 *   rounds of Chaikin corner cutting, ends kept) before it is densified for draping.
 * - **Tracks** to the smaller villages and the hamlets (`WorldGraph.tracks`): thin
 *   dashed lines in the local roads' ink, under the roads, Region band. Each is a
 *   straight link, drawn as it is.
 * - **Bridges.** Two bars along the road either side of it, Region band, in the
 *   symbol layer (`sites`).
 */
import { RoadClass, polylinePoint, roadPolyline } from '../../../world/graph/graph';
import type { BridgeList, Point, RoadNetwork, WorldGraph } from '../../../world/graph/graph';
import { densify } from '../overlays/mapOverlayModel';
import type {
  LineStyle,
  MarkShape,
  MapOverlays,
  OverlayLine,
  OverlayMark,
} from '../overlays/mapOverlayModel';
import type { ZoomBand } from '../zoomBands';
import type { Alignments } from '../../../world/networks/alignments';
import { laidBridges, laidRoads } from './roadLines';
import type { RoadLine } from './roadLines';

export type InfraLayer = 'roads' | 'sites';
/** Draw order: roads, symbols on top. */
export const INFRA_LAYERS: readonly InfraLayer[] = ['roads', 'sites'];
export type InfraOverlays = MapOverlays<InfraLayer>;

/** Part II's road colors and casings (sRGB), by RoadClass: main road, local road. */
export const ROAD_COLORS: readonly { ink: number; casing: number }[] = [
  { ink: 0xb27a48, casing: 0x5a3e2b },
  { ink: 0xeadbb8, casing: 0x8a7b62 },
];
/** Ink width and casing (CSS px) per RoadClass in the Region band. */
export const ROAD_WIDTHS: readonly { width: number; casing: number }[] = [
  { width: 2.6, casing: 0.75 },
  { width: 1.4, casing: 0.55 },
];
/** Bridge marks and symbols (CSS px). */
export const BRIDGE_SIZE = 13;
export const BRIDGE_COLOR = 0x2a2a2a;

const REGION: readonly ZoomBand[] = ['region'];
const CONTINENT: readonly ZoomBand[] = ['continent'];
/** Main roads at the Continent band: a thin line, so the way between towns shows from afar. */
export const CONTINENT_MAIN_ROAD = { width: 1.3, casing: 0.4 };
type V = Point;
const add = (a: V, b: V, s = 1): V => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Two rounds of Chaikin corner cutting on unit directions, ends kept. */
export function smoothPolyline(points: Float64Array, rounds = 2): Float64Array {
  let pts: V[] = [];
  for (let i = 0; i < points.length / 3; i++) pts.push(polylinePoint(points, i));
  for (let r = 0; r < rounds && pts.length > 2; r++) {
    const next: V[] = [pts[0]!];
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      if (i > 0) next.push(unit(add(add([0, 0, 0], a, 0.75), b, 0.25)));
      if (i + 2 < pts.length) next.push(unit(add(add([0, 0, 0], a, 0.25), b, 0.75)));
    }
    next.push(pts[pts.length - 1]!);
    pts = next;
  }
  return Float64Array.from(pts.flat());
}

function roadStyle(cls: number, w: { width: number; casing: number }): LineStyle {
  const c = ROAD_COLORS[cls] ?? ROAD_COLORS[RoadClass.Local]!;
  return {
    color: c.ink,
    width: w.width,
    casing: w.casing,
    casingOpacity: 1,
    casingColor: c.casing,
    dash: 0,
    duty: 1,
    roundEnds: true,
    teeth: null,
  };
}

/** Unit tangent of a polyline near point p (from its nearest vertex), in p's tangent plane. */
function tangentAt(points: Float64Array, p: V): V {
  const n = points.length / 3;
  let best = 0;
  let bestDot = -2;
  for (let i = 0; i < n; i++) {
    const d = dot(polylinePoint(points, i), p);
    if (d > bestDot) {
      bestDot = d;
      best = i;
    }
  }
  const a = polylinePoint(points, Math.max(0, best - 1));
  const b = polylinePoint(points, Math.min(n - 1, best + 1));
  const t = sub(b, a);
  return unit(sub(t, [p[0] * dot(t, p), p[1] * dot(t, p), p[2] * dot(t, p)]));
}

/** The point of some lines nearest to p, and its line. */
function nearest(lines: readonly RoadLine[], p: V): { line: Float64Array; point: V } {
  let best = -2;
  let out = { line: lines[0]!.points, point: p };
  for (const { points } of lines)
    for (let i = 0; i < points.length / 3; i++) {
      const q = polylinePoint(points, i);
      const d = dot(q, p);
      if (d > best) {
        best = d;
        out = { line: points, point: q };
      }
    }
  return out;
}

function symbol(
  shape: MarkShape,
  point: V,
  color: number,
  size: number,
  bands: readonly ZoomBand[],
  axis: V = [0, 0, 0],
): OverlayMark<InfraLayer> {
  return {
    layer: 'sites',
    shape,
    point,
    axis,
    length: size,
    width: size,
    color,
    outline: 0,
    casing: 1.8,
    bands,
  };
}

/** The roads and bridges of a graph; those that `al` has laid go by their own lines. */
export function buildInfraOverlays(graph: WorldGraph, al: Alignments | null = null): InfraOverlays {
  const laid = al ? laidRoads(al) : new Map<number, RoadLine[]>();
  const lines: OverlayLine<InfraLayer>[] = [];
  const marks: OverlayMark<InfraLayer>[] = [];
  const smooth = new Map<RoadNetwork, Float64Array[]>();
  const smoothed = (net: RoadNetwork) => {
    let list = smooth.get(net);
    if (!list) {
      list = [];
      for (let k = 0; k < net.count; k++) list.push(densify(smoothPolyline(roadPolyline(net, k))));
      smooth.set(net, list);
    }
    return list;
  };

  // Roads, local roads first so main roads draw over them.
  const nets: RoadNetwork[] = [graph.roads];
  for (const cls of [RoadClass.Local, RoadClass.Main]) {
    for (const net of nets) {
      const pts = smoothed(net);
      for (let k = 0; k < net.count; k++) {
        if (net.roadClass[k] !== cls) continue;
        const own = net === graph.roads ? laid.get(k) : undefined;
        for (const line of own ?? [{ points: pts[k]! }])
          lines.push({
            layer: 'roads',
            ...line,
            style: roadStyle(cls, ROAD_WIDTHS[cls]!),
            bands: REGION,
          });
        if (cls === RoadClass.Main) {
          lines.push({
            layer: 'roads',
            points: pts[k]!,
            style: roadStyle(cls, CONTINENT_MAIN_ROAD),
            bands: CONTINENT,
          });
        }
      }
    }
  }

  // Bridges on roads.
  const bridgeMarks = (b: BridgeList, net: RoadNetwork, color: number, list: string) => {
    const pts = smoothed(net);
    const over = al ? laidBridges(al) : new Map<number, V>();
    for (let i = 0; i < b.cells.length; i++) {
      const road = b.road[i]!;
      if (road < 0) continue;
      const own = laid.get(road);
      // On a laid road, where the road crosses; else, or where that is not known, the graph's place,
      // moved onto the road.
      let p: V = over.get(i) ?? [b.points[i * 3]!, b.points[i * 3 + 1]!, b.points[i * 3 + 2]!];
      let line = pts[road]!;
      if (own) {
        const near = nearest(own, p);
        line = near.line;
        if (!over.has(i)) p = near.point;
      }
      const axis = tangentAt(line, p);
      marks.push({
        ...symbol('bridge', p, color, BRIDGE_SIZE, REGION, axis),
        casing: 1.4,
        key: `bridge:${list}:${i}`,
      });
    }
  };
  bridgeMarks(graph.bridges, graph.roads, BRIDGE_COLOR, 'road');

  return { lines, marks };
}
