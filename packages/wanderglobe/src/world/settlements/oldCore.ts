/**
 * Organic cores, in the spirit of Watabou's Medieval Fantasy City Generator: every plan
 * grows from wards, the cells of a relaxed Voronoi diagram over the settlement's extent,
 * smaller near the center and larger toward the edge.
 *
 * - **The square.** The center cell, held small by a ring of seeds round it: the market
 *   square of a town, the green of a village.
 * - **Rows along the roads.** Where a road runs through the extent, seeds stand in pairs
 *   either side of it, so the wards' edges follow the road and houses front it.
 * - **Radial streets** from the square to where each road arrives: the cheapest path
 *   along ward edges (length, grade, water), reusing streets already laid, so radials
 *   merge toward the center as in an old town.
 * - **The ring**: the edges between the wards inside `ringRadius` (the core) and those
 *   outside it, where a town's wall would stand.
 * - **States.** Core wards are built throughout; outside the ring a ward is built (a
 *   suburb) when it lies near a radial street or a road, with a chance that falls toward
 *   the edge; the rest are fields, and wards on water or steep ground stay empty.
 *
 * Pure in its inputs and the stream it is given.
 */
import * as exact from '../../core/exact';
import type { Rng } from '../../core/rng';
import { clipHalfPlane, polyCentroid, segDist, SpatialHash } from './geom';
import type { Poly } from './geom';

export const WardState = { Square: 0, Core: 1, Suburb: 2, Field: 3, Water: 4 } as const;
export type WardState = (typeof WardState)[keyof typeof WardState];

export interface Ward {
  x: number;
  y: number;
  polygon: Poly;
  /** Per edge (leaving vertex k): the ward across it, or −1 at the extent's boundary. */
  across: number[];
  state: WardState;
  /** The road this ward's seed was paired along (index into `roads`), or −1, and its side (±1). */
  road: number;
  side: number;
}

export interface WardEdge {
  /** The wards on either side (b = −1 at the boundary). */
  a: number;
  b: number;
  points: [number, number, number, number];
  /** Laid as a radial street. */
  radial: boolean;
}

export interface OrganicCore {
  wards: Ward[];
  edges: WardEdge[];
  /** Indices into `edges`: the ring between the core and the rest (empty without a ring). */
  ring: number[];
  /** The radial streets as polylines, square to gate. */
  radials: number[][];
  ringRadius: number;
}

export interface CoreOptions {
  /** The extent's radius (m) toward bearing `a` (rad, counterclockwise from east). */
  extent: (a: number) => number;
  /** The core's radius (m); 0 for none (villages). */
  ringRadius: number;
  /** Ward spacing (m) at the center and at the extent's edge. */
  spacing: [number, number];
  /** Inradius (m) of the square, and its center (default the settlement's). */
  square: number;
  center?: [number, number];
  /** Roads through the extent, local polylines. */
  roads: number[][];
  /** Gates without a road (unit bearings, rad): radials run to the extent there. */
  bearings: number[];
  water: (x: number, y: number) => boolean;
  slope: (x: number, y: number) => number;
  height: (x: number, y: number) => number;
  /** Share of suburb wards kept near the ring and at the edge. */
  suburbs: [number, number];
}

const BOUNDARY_SIDES = 48;

/** The extent as a polygon, a little inside the outline so wards stay within it. */
function boundaryPolygon(extent: (a: number) => number): Poly {
  const p: Poly = [];
  for (let k = 0; k < BOUNDARY_SIDES; k++) {
    const a = (k / BOUNDARY_SIDES) * 2 * Math.PI;
    const r = extent(a);
    p.push(r * exact.cos(a), r * exact.sin(a));
  }
  return p;
}

/**
 * Voronoi cells clipped to `boundary`, each edge flagged with the cell across it
 * (index + 1; 0 on the boundary). Neighbors are clipped nearest first, stopping once no
 * farther seed can cut the cell.
 */
export function voronoi(
  seeds: number[][],
  boundary: Poly,
  hash: SpatialHash<number>,
  reach: number,
): { polygon: Poly; across: number[] }[] {
  return seeds.map(([x, y], i) => {
    let poly = boundary.slice();
    let flags = new Array<number>(poly.length / 2).fill(0);
    const near: [number, number][] = [];
    hash.near(x!, y!, reach, (j) => {
      if (j !== i) near.push([exact.hypot(seeds[j]![0]! - x!, seeds[j]![1]! - y!), j]);
    });
    near.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    for (const [d, j] of near) {
      if (poly.length < 6) break;
      // No seed farther than twice the cell's farthest corner can cut it.
      let far = 0;
      for (let k = 0; k < poly.length; k += 2)
        far = Math.max(far, exact.hypot(poly[k]! - x!, poly[k + 1]! - y!));
      if (d > 2 * far) break;
      const [qx, qy] = seeds[j]!;
      const r = clipHalfPlane(
        poly,
        flags,
        (x! + qx!) / 2,
        (y! + qy!) / 2,
        x! - qx!,
        y! - qy!,
        j + 1,
      );
      poly = r.poly;
      flags = r.flags;
    }
    return { polygon: poly, across: flags.map((f) => f - 1) };
  });
}

/** Whether segment a–b crosses polyline `l`. */
function crosses(ax: number, ay: number, bx: number, by: number, l: number[]): boolean {
  for (let i = 0; i + 3 < l.length; i += 2) {
    const d1 = (bx - ax) * (l[i + 1]! - ay) - (by - ay) * (l[i]! - ax);
    const d2 = (bx - ax) * (l[i + 3]! - ay) - (by - ay) * (l[i + 2]! - ax);
    const d3 = (l[i + 2]! - l[i]!) * (ay - l[i + 1]!) - (l[i + 3]! - l[i + 1]!) * (ax - l[i]!);
    const d4 = (l[i + 2]! - l[i]!) * (by - l[i + 1]!) - (l[i + 3]! - l[i + 1]!) * (bx - l[i]!);
    if (d1 * d2 < 0 && d3 * d4 < 0) return true;
  }
  return false;
}

/** Unit-free key of a point for joining ward corners into a graph (0.5 m cells). */
const vkey = (x: number, y: number) => `${Math.round(x * 2)},${Math.round(y * 2)}`;

export function organicCore(o: CoreOptions, r: Rng): OrganicCore {
  const boundary = boundaryPolygon((a) => o.extent(a) * 0.98);
  const inside = (x: number, y: number) => {
    const a = exact.atan2(y, x);
    return exact.hypot(x, y) < o.extent(a) * 0.96;
  };
  const rMax = Math.max(...Array.from({ length: 24 }, (_, k) => o.extent((k / 24) * 2 * Math.PI)));
  const spacingAt = (x: number, y: number) => {
    const d = exact.hypot(x, y);
    const edge = Math.max(1, o.extent(exact.atan2(y, x)));
    const t = Math.min(1, Math.max(0, (d - o.ringRadius) / Math.max(1, edge - o.ringRadius)));
    return o.spacing[0] + (o.spacing[1] - o.spacing[0]) * t;
  };
  const seeds: number[][] = [];
  const road: number[] = [];
  const side: number[] = [];
  const hash = new SpatialHash<number>(Math.max(20, o.spacing[1]));
  const free = (x: number, y: number, min: number) =>
    !hash.near(x, y, min, (j) => exact.hypot(seeds[j]![0]! - x, seeds[j]![1]! - y) < min);
  const add = (x: number, y: number, line = -1, s = 0) => {
    hash.add(x, y, seeds.length);
    seeds.push([x, y]);
    road.push(line);
    side.push(s);
  };
  // The square: its seed at the center, held by a ring of seeds round it.
  const [sx, sy] = o.center ?? [0, 0];
  add(sx, sy);
  const around = 7;
  const a0 = r.nextFloat() * 2 * Math.PI;
  for (let k = 0; k < around; k++) {
    const a = a0 + ((k + (r.nextFloat() - 0.5) * 0.3) / around) * 2 * Math.PI;
    const d = 2 * o.square * (1 + (r.nextFloat() - 0.5) * 0.2);
    const x = sx + d * exact.cos(a);
    const y = sy + d * exact.sin(a);
    // None across a road from the square: the road's rows stand there.
    if (o.roads.some((l) => crosses(sx, sy, x, y, l))) continue;
    if (inside(x, y)) add(x, y);
  }
  // Rows of paired seeds along the roads, so ward edges run on them.
  o.roads.forEach((line, li) => {
    let carry = 0;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const ax = line[i]!;
      const ay = line[i + 1]!;
      const L = exact.hypot(line[i + 2]! - ax, line[i + 3]! - ay);
      if (L < 1e-6) continue;
      const ux = (line[i + 2]! - ax) / L;
      const uy = (line[i + 3]! - ay) / L;
      let t = carry;
      for (; t < L;) {
        const x = ax + ux * t;
        const y = ay + uy * t;
        const s = spacingAt(x, y);
        if (exact.hypot(x - sx, y - sy) > 2.5 * o.square && inside(x, y)) {
          const off = s * 0.5;
          for (const sd of [1, -1]) {
            const px = x - uy * off * sd;
            const py = y + ux * off * sd;
            if (inside(px, py) && !o.water(px, py) && free(px, py, s * 0.7)) add(px, py, li, sd);
          }
        }
        t += s;
      }
      carry = t - L;
    }
  });
  // The rest by dart throwing, denser toward the center.
  const area = Math.PI * rMax * rMax;
  const tries = Math.ceil((area / (o.spacing[0] * o.spacing[0])) * 6) + 200;
  for (let k = 0; k < tries; k++) {
    const a = r.nextFloat() * 2 * Math.PI;
    const d = rMax * Math.sqrt(r.nextFloat());
    const x = d * exact.cos(a);
    const y = d * exact.sin(a);
    if (!inside(x, y)) continue;
    if (free(x, y, spacingAt(x, y) * 0.85)) add(x, y);
  }
  // One round of Lloyd relaxation, half a step, for all but the square and the road rows.
  const reach = 3 * o.spacing[1];
  let cells = voronoi(seeds, boundary, hash, reach);
  const moved = new SpatialHash<number>(hash.size);
  for (let i = 0; i < seeds.length; i++) {
    if (i > 0 && road[i]! < 0 && cells[i]!.polygon.length >= 6) {
      const [cx, cy] = polyCentroid(cells[i]!.polygon);
      seeds[i] = [(seeds[i]![0]! + cx) / 2, (seeds[i]![1]! + cy) / 2];
    }
    moved.add(seeds[i]![0]!, seeds[i]![1]!, i);
  }
  cells = voronoi(seeds, boundary, moved, reach);
  const wards: Ward[] = cells.map((c, i) => {
    const [x, y] = seeds[i] as [number, number];
    const state: WardState =
      i === 0
        ? WardState.Square
        : o.water(x, y)
          ? WardState.Water
          : exact.hypot(x, y) < o.ringRadius
            ? WardState.Core
            : WardState.Field;
    return { x, y, polygon: c.polygon, across: c.across, state, road: road[i]!, side: side[i]! };
  });
  // Edges, each once.
  const edges: WardEdge[] = [];
  wards.forEach((w, i) => {
    const n = w.polygon.length / 2;
    for (let k = 0; k < n; k++) {
      const j = w.across[k]!;
      if (j >= 0 && j < i) continue;
      const kk = (k + 1) % n;
      const pts: [number, number, number, number] = [
        w.polygon[k * 2]!,
        w.polygon[k * 2 + 1]!,
        w.polygon[kk * 2]!,
        w.polygon[kk * 2 + 1]!,
      ];
      if (exact.hypot(pts[2] - pts[0], pts[3] - pts[1]) < 0.5) continue;
      edges.push({ a: i, b: j, points: pts, radial: false });
    }
  });
  // Steep wards stay empty.
  for (const w of wards)
    if (w.state === WardState.Core && o.slope(w.x, w.y) > 0.35) w.state = WardState.Field;
  // The corner graph for the radials.
  const nodeOf = new Map<string, number>();
  const nodes: [number, number][] = [];
  const node = (x: number, y: number) => {
    const k = vkey(x, y);
    let v = nodeOf.get(k);
    if (v === undefined) {
      v = nodes.length;
      nodeOf.set(k, v);
      nodes.push([x, y]);
    }
    return v;
  };
  const adj: [number, number][][] = [];
  edges.forEach((e, ei) => {
    const u = node(e.points[0], e.points[1]);
    const v = node(e.points[2], e.points[3]);
    while (adj.length < nodes.length) adj.push([]);
    if (u === v) return;
    adj[u]!.push([v, ei]);
    adj[v]!.push([u, ei]);
  });
  while (adj.length < nodes.length) adj.push([]);
  const wet = (ei: number) => {
    const e = edges[ei]!;
    const sa = wards[e.a]!.state;
    const sb = e.b >= 0 ? wards[e.b]!.state : WardState.Field;
    const mx = (e.points[0] + e.points[2]) / 2;
    const my = (e.points[1] + e.points[3]) / 2;
    return (sa === WardState.Water && sb === WardState.Water) || o.water(mx, my);
  };
  const cost = (ei: number) => {
    const e = edges[ei]!;
    const L = exact.hypot(e.points[2] - e.points[0], e.points[3] - e.points[1]);
    const grade =
      Math.abs(o.height(e.points[2], e.points[3]) - o.height(e.points[0], e.points[1])) /
      Math.max(1, L);
    // On a ward edge shared with a road row, the road itself serves.
    const wa = wards[e.a]!;
    const wb = e.b >= 0 ? wards[e.b]! : null;
    const onRoad = wb && wa.road >= 0 && wa.road === wb.road && wa.side !== wb.side ? 3 : 1;
    return L * (1 + 8 * grade) * (e.radial ? 0.5 : 1) * (wet(ei) ? 50 : 1) * onRoad;
  };
  // The square's corners are the sources.
  const sources = new Set<number>();
  const sq = wards[0]!.polygon;
  for (let k = 0; k < sq.length; k += 2) {
    const v = nodeOf.get(vkey(sq[k]!, sq[k + 1]!));
    if (v !== undefined) sources.add(v);
  }
  // Gates: where a road comes nearest the center (unless it crosses the square), and
  // the bearings without a road at the extent.
  const gates: [number, number][] = [];
  for (const line of o.roads) {
    let best: [number, number] | null = null;
    let bd = Infinity;
    for (let i = 0; i + 3 < line.length; i += 2) {
      const s = segDist(sx, sy, line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!);
      if (s.d < bd) {
        bd = s.d;
        const t = s.t;
        best = [
          line[i]! + (line[i + 2]! - line[i]!) * t,
          line[i + 1]! + (line[i + 3]! - line[i + 1]!) * t,
        ];
      }
    }
    if (best && bd > 2.5 * o.square && bd < rMax) gates.push(best);
  }
  for (const a of o.bearings) {
    const d = o.extent(a) * 0.95;
    gates.push([d * exact.cos(a), d * exact.sin(a)]);
  }
  const radials: number[][] = [];
  for (const [gx, gy] of gates) {
    let target = -1;
    let td = Infinity;
    nodes.forEach(([x, y], v) => {
      const d = exact.hypot(x - gx, y - gy);
      if (d < td && adj[v]!.length > 0) {
        td = d;
        target = v;
      }
    });
    if (target < 0 || sources.has(target)) continue;
    // Dijkstra over the corners (a binary heap would pay off only for the largest cities).
    const dist = new Float64Array(nodes.length).fill(Infinity);
    const via = new Int32Array(nodes.length).fill(-1);
    const done = new Uint8Array(nodes.length);
    const open: number[] = [];
    for (const s of sources) {
      dist[s] = 0;
      open.push(s);
    }
    while (open.length) {
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (dist[open[k]!]! < dist[open[bi]!]!) bi = k;
      const u = open[bi]!;
      open[bi] = open[open.length - 1]!;
      open.pop();
      if (done[u]) continue;
      done[u] = 1;
      if (u === target) break;
      for (const [v, ei] of adj[u]!) {
        if (done[v]) continue;
        const nd = dist[u]! + cost(ei);
        if (nd < dist[v]!) {
          dist[v] = nd;
          via[v] = ei;
          open.push(v);
        }
      }
    }
    if (!Number.isFinite(dist[target]!)) continue;
    const pts: number[] = [];
    let v = target;
    pts.push(...nodes[v]!);
    while (!sources.has(v) && via[v]! >= 0) {
      const e = edges[via[v]!]!;
      e.radial = true;
      const u0 = nodeOf.get(vkey(e.points[0], e.points[1]))!;
      v = u0 === v ? nodeOf.get(vkey(e.points[2], e.points[3]))! : u0;
      pts.push(...nodes[v]!);
    }
    // Square to gate, then on to the gate itself.
    const line: number[] = [];
    for (let k = pts.length - 2; k >= 0; k -= 2) line.push(pts[k]!, pts[k + 1]!);
    if (td > 1) line.push(gx, gy);
    radials.push(line);
  }
  // Suburbs: wards outside the ring near a radial street or a road.
  const near = (x: number, y: number, reach: number) => {
    for (const l of [...radials, ...o.roads])
      for (let i = 0; i + 3 < l.length; i += 2)
        if (segDist(x, y, l[i]!, l[i + 1]!, l[i + 2]!, l[i + 3]!).d < reach) return true;
    return false;
  };
  for (const w of wards) {
    if (w.state !== WardState.Field) continue;
    if (o.slope(w.x, w.y) > 0.3) continue;
    const edge = Math.max(1, o.extent(exact.atan2(w.y, w.x)));
    const t = Math.min(
      1,
      Math.max(0, (exact.hypot(w.x, w.y) - o.ringRadius) / Math.max(1, edge - o.ringRadius)),
    );
    const keep = o.suburbs[0] + (o.suburbs[1] - o.suburbs[0]) * t;
    const u = r.nextFloat();
    if (!near(w.x, w.y, spacingAt(w.x, w.y) * 1.1)) continue;
    if (u < keep) w.state = WardState.Suburb;
  }
  // Without a ring, the wards round the square and those within the inner half are the core.
  if (o.ringRadius <= 0) {
    wards.forEach((w, i) => {
      if (w.state !== WardState.Field && w.state !== WardState.Suburb) return;
      const inner = exact.hypot(w.x - sx, w.y - sy) < 0.55 * o.extent(exact.atan2(w.y, w.x));
      if ((inner || wards[0]!.across.includes(i)) && o.slope(w.x, w.y) < 0.3)
        w.state = WardState.Core;
    });
  }
  const ring: number[] = [];
  if (o.ringRadius > 0)
    edges.forEach((e, ei) => {
      const inner = (s: WardState) => s === WardState.Core || s === WardState.Square;
      const sa = wards[e.a]!.state;
      const sb = e.b >= 0 ? wards[e.b]!.state : WardState.Field;
      if (inner(sa) !== inner(sb) && !wet(ei)) ring.push(ei);
    });
  return { wards, edges, ring, radials, ringRadius: o.ringRadius };
}

/** The ward (index) nearest local (x, y): the Voronoi cell holding it. */
export function wardAt(core: OrganicCore, x: number, y: number): number {
  let best = 0;
  let bd = Infinity;
  core.wards.forEach((w, i) => {
    const d = exact.pow(w.x - x, 2) + exact.pow(w.y - y, 2);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}
