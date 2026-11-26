/**
 * What the map draws of settlements and infrastructure besides the urban fill and the
 * city glyphs (visual-style, Settlements and Infrastructure): roads, railways, bridges
 * and site symbols, as lines and marks for the overlay layer
 * (overlays/mapOverlayLayer.ts). Pure TypeScript: tests run it without a GPU.
 *
 * - **Roads.** Screen-space ribbons with a darker casing, colored and sized by class:
 *   motorways from the Continent band down (thin there), trunk and secondary roads in the
 *   Region band. Roads run through coarse-cell centers, so their polylines are
 *   smoothed (two rounds of Chaikin corner cutting, ends kept) before they are
 *   densified for draping.
 * - **Railways.** A thin dark line with cross-ticks (a wider line dashed to short
 *   ticks), in the Region band.
 * - **Bridges.** Two bars along the road or track either side of it, Region band.
 * - **Sites.** The railways' yards as symbols in the rail color, in the Region band.
 *   Symbols at a town stand on its edge (1.5 built-up radii out, spread round it), not
 *   on its glyph.
 */
import { RoadClass, polylinePoint, roadPolyline } from '../../../world/graph/graph';
import type { BridgeList, Point, RoadNetwork, WorldGraph } from '../../../world/graph/graph';
import { builtUpRadius } from '../../../world/graph/urban';
import { densify, siteBadge, SYMBOL_SHARE } from '../overlays/mapOverlayModel';
import type {
  LineStyle,
  MarkShape,
  MapOverlays,
  OverlayLine,
  OverlayMark,
} from '../overlays/mapOverlayModel';
import type { ZoomBand } from '../zoomBands';

export type InfraLayer = 'railways' | 'roads' | 'sites';
/** Draw order: railways under roads, symbols on top. */
export const INFRA_LAYERS: readonly InfraLayer[] = ['railways', 'roads', 'sites'];
export type InfraOverlays = MapOverlays<InfraLayer>;

/** Part II's road colors and casings (sRGB), widest class first. */
export const ROAD_COLORS: readonly { ink: number; casing: number }[] = [
  { ink: 0xc0563a, casing: 0x6a2e20 },
  { ink: 0xd99a4e, casing: 0x7a5428 },
  { ink: 0xf2e6c8, casing: 0x8a7b62 },
];
/** Ink width and casing (CSS px) per class in the Region band; motorways at the Continent band. */
export const ROAD_WIDTHS: readonly { width: number; casing: number }[] = [
  { width: 3, casing: 0.8 },
  { width: 2.3, casing: 0.7 },
  { width: 1.4, casing: 0.55 },
];
export const CONTINENT_MOTORWAY = { width: 1.5, casing: 0.5 } as const;
export const RAIL_COLOR = 0x3e3a36;
export const RAIL = { width: 1.2, casing: 0.6, tickLength: 6, tickPeriod: 9, tickWidth: 1.5 };
/** Bridge marks and symbols (CSS px). */
export const BRIDGE_SIZE = 13;
export const BRIDGE_COLOR = 0x2a2a2a;
/** Site badges: tile sizes; the symbol inside is SYMBOL_SHARE.site of it. */
export const SYMBOL_SIZE = 22;

const REGION: readonly ZoomBand[] = ['region'];
const CONTINENT: readonly ZoomBand[] = ['continent'];

type V = Point;
const add = (a: V, b: V, s = 1): V => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V): V => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

/** Local east and north at a unit direction. */
function frame(p: V): { east: V; north: V } {
  let east = cross([0, 1, 0], p);
  if (Math.hypot(...east) < 1e-9) east = [1, 0, 0];
  east = unit(east);
  return { east, north: cross(p, east) };
}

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
  const c = ROAD_COLORS[cls] ?? ROAD_COLORS[RoadClass.Secondary]!;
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

/** The unit direction `d` m from p on a heading (rad clockwise from north). */
function offsetOnHeading(p: V, heading: number, d: number, radius: number): V {
  const { east, north } = frame(p);
  const s = d / radius;
  return unit(add(add(p, east, Math.sin(heading) * s), north, Math.cos(heading) * s));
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

/** A site's symbol on its badge tile: `size` is the tile. */
function site(
  shape: MarkShape,
  point: V,
  color: number,
  size: number,
  bands: readonly ZoomBand[],
  axis: V = [0, 0, 0],
): OverlayMark<InfraLayer> {
  const inner = Math.round(size * SYMBOL_SHARE.site);
  return {
    ...symbol(shape, point, color, inner, bands, axis),
    casing: 1.5,
    badge: siteBadge(color, size),
  };
}

export function buildInfraOverlays(graph: WorldGraph): InfraOverlays {
  const lines: OverlayLine<InfraLayer>[] = [];
  const marks: OverlayMark<InfraLayer>[] = [];
  const R = graph.radius;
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

  // Railways: the track, then its ticks.
  const rails = smoothed(graph.railways.lines);
  for (const points of rails) {
    lines.push({
      layer: 'railways',
      points,
      style: {
        color: RAIL_COLOR,
        width: RAIL.width,
        casing: RAIL.casing,
        casingOpacity: 0.6,
        dash: 0,
        duty: 1,
        roundEnds: true,
        teeth: null,
      },
      bands: REGION,
    });
  }
  for (const points of rails) {
    lines.push({
      layer: 'railways',
      points,
      style: {
        color: RAIL_COLOR,
        width: RAIL.tickLength,
        casing: 0,
        casingOpacity: 0,
        dash: RAIL.tickPeriod,
        duty: RAIL.tickWidth / RAIL.tickPeriod,
        roundEnds: false,
        teeth: null,
      },
      bands: REGION,
    });
  }

  // Roads, secondary first so wider classes draw over them.
  const nets: RoadNetwork[] = [graph.roads];
  for (const cls of [RoadClass.Secondary, RoadClass.Trunk, RoadClass.Motorway]) {
    for (const net of nets) {
      const pts = smoothed(net);
      for (let k = 0; k < net.count; k++) {
        if (net.roadClass[k] !== cls) continue;
        lines.push({
          layer: 'roads',
          points: pts[k]!,
          style: roadStyle(cls, ROAD_WIDTHS[cls]!),
          bands: REGION,
        });
        if (cls === RoadClass.Motorway) {
          lines.push({
            layer: 'roads',
            points: pts[k]!,
            style: roadStyle(cls, CONTINENT_MOTORWAY),
            bands: CONTINENT,
          });
        }
      }
    }
  }

  // Bridges on roads and railways.
  const bridgeMarks = (b: BridgeList, net: RoadNetwork, color: number, list: string) => {
    const pts = smoothed(net);
    for (let i = 0; i < b.cells.length; i++) {
      const p: V = [b.points[i * 3]!, b.points[i * 3 + 1]!, b.points[i * 3 + 2]!];
      const road = b.road[i]!;
      if (road < 0) continue;
      const axis = tangentAt(pts[road]!, p);
      marks.push({
        ...symbol('bridge', p, color, BRIDGE_SIZE, REGION, axis),
        casing: 1.4,
        key: `bridge:${list}:${i}`,
      });
    }
  };
  bridgeMarks(graph.bridges, graph.roads, BRIDGE_COLOR, 'road');
  bridgeMarks(graph.railways.bridges, graph.railways.lines, RAIL_COLOR, 'rail');

  // Symbols at a town stand on its edge, spread round it (east first).
  const s = graph.settlements;
  const atTown = new Map<number, number>();
  const edgeOf = (settlement: number, p: V): V => {
    if (settlement < 0) return p;
    const k = atTown.get(settlement) ?? 0;
    atTown.set(settlement, k + 1);
    const r = 1.5 * builtUpRadius(s.population[settlement]!);
    return offsetOnHeading(p, Math.PI / 2 + k * (Math.PI / 3), r, R);
  };
  const yards = graph.railways.yards;
  for (let i = 0; i < yards.cells.length; i++) {
    const town = graph.railways.yardSettlement[i]!;
    const p: V = [yards.points[i * 3]!, yards.points[i * 3 + 1]!, yards.points[i * 3 + 2]!];
    marks.push(site('rail-yard', edgeOf(town, p), RAIL_COLOR, SYMBOL_SIZE - 2, REGION));
  }
  return { lines, marks };
}
