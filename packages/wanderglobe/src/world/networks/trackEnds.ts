/**
 * Where the graph's tracks begin and end on the ground (WP-2.191a, D-1220). The graph draws a track
 * as a straight line from a settlement's middle to another's or to a point of a road; laid, it
 * leaves each settlement at its edge and meets the road where that road was laid.
 *
 * - **At a settlement**: the point where the graph's line leaves the built-up outline
 *   (`graph.urban`), and round a hamlet no farther out than the outline's mean, where the plan's
 *   lanes end. That is the bearing the settlement plans read for their ways out (`settlementInput`),
 *   so a gate or a lane is there or near. It comes from the graph alone.
 * - **At a road**: the point of that road's laid line nearest to the track's other end, with a
 *   little said against one on a high bank. The roads are all laid before any track.
 *
 * A track with nothing left between its ends is none: the road or the neighbor's own edge is there.
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { URBAN_VERTICES, VILLAGE_MIN_POPULATION } from '../graph/graph';
import type { WorldGraph } from '../graph/graph';
import { builtUpRadius } from '../graph/urban';
import { STRUCTURE } from './alignment';
import { alignedPoint, linksByLine } from './alignments';
import type { Alignments } from './alignments';
import { NETWORK } from './link';
import { gnomonic } from './pieces';

export const TRACK_ENDS = {
  /** A track shorter than this between its ends (m) is none. */
  least: 25,
  /** The most of the graph's line that lies inside one settlement. */
  inside: 0.45,
  /** What a meter of cut or fill at the road counts in meters of way to it. */
  bank: 25,
  /** Beyond an outline's own, the most of the built-up radius it reaches (`settlementInput`). */
  outline: 1.5,
} as const;

const keyOf = (p: ArrayLike<number>, i: number): string =>
  `${p[i * 3]!},${p[i * 3 + 1]!},${p[i * 3 + 2]!}`;

/** How far (m) settlement `i` reaches from its middle toward the unit direction `to`. */
export function edgeToward(
  graph: Pick<WorldGraph, 'settlements' | 'urban'>,
  i: number,
  to: Readonly<Vec3d>,
  radius: number,
): number {
  const { points, population } = graph.settlements;
  const r0 = builtUpRadius(population[i]!);
  const urban = graph.urban?.points;
  if (!urban || urban.length < (i + 1) * URBAN_VERTICES * 3) return r0;
  const c = new Vec3d(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!);
  const frame = gnomonic(c, radius);
  const [tx, ty] = frame.toPlane(to);
  const l = exact.hypot(tx, ty);
  if (l === 0) return 0;
  const [ux, uy] = [tx / l, ty / l];
  const v = new Vec3d();
  const ring = Array.from({ length: URBAN_VERTICES }, (_, k) => {
    const o = (i * URBAN_VERTICES + k) * 3;
    const p = frame.toPlane(v.set(urban[o]!, urban[o + 1]!, urban[o + 2]!));
    const d = exact.hypot(p[0], p[1]);
    const most = Math.min(d, TRACK_ENDS.outline * r0);
    return d > 0 ? ([(p[0] * most) / d, (p[1] * most) / d] as const) : p;
  });
  let edge = r0;
  ring.forEach((a, k) => {
    const b = ring[(k + 1) % ring.length]!;
    // Where the ray crosses the side from a to b.
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
    const den = ux * ey - uy * ex;
    if (den === 0) return;
    const t = (a[0] * ey - a[1] * ex) / den;
    const w = (a[0] * uy - a[1] * ux) / den;
    if (t > 0 && w >= 0 && w <= 1) edge = t;
  });
  if (population[i]! >= VILLAGE_MIN_POPULATION) return edge;
  const mean = ring.reduce((sum, p) => sum + exact.hypot(p[0], p[1]), 0) / ring.length;
  return Math.min(edge, mean);
}

/** The settlement at each point, by `keyOf`. */
function settlementsAt({ settlements }: Pick<WorldGraph, 'settlements'>): Map<string, number> {
  const at = new Map<string, number>();
  settlements.cells.forEach((_, i) => {
    const key = keyOf(settlements.points, i);
    if (!at.has(key)) at.set(key, i);
  });
  return at;
}

/** How far (m) the village, town or city at each end of each road reaches along it; 0 for none. */
export function roadTowns(graph: WorldGraph, radius: number): (readonly [number, number])[] {
  const { offsets, points, count } = graph.roads;
  const at = settlementsAt(graph);
  const reach = (end: number, next: number): number => {
    const i = at.get(keyOf(points, end));
    if (i === undefined || graph.settlements.population[i]! < VILLAGE_MIN_POPULATION) return 0;
    const to = new Vec3d(points[next * 3]!, points[next * 3 + 1]!, points[next * 3 + 2]!);
    return edgeToward(graph, i, to, radius);
  };
  return Array.from({ length: count }, (_, k) => {
    const [a, b] = [offsets[k]!, offsets[k + 1]! - 1];
    return b > a ? ([reach(a, a + 1), reach(b, b - 1)] as const) : ([0, 0] as const);
  });
}

/** Per track of the graph whether it begins (1) and whether it ends (2) at a settlement, summed. */
export function tracksAtSettlements(graph: Pick<WorldGraph, 'tracks' | 'settlements'>): Uint8Array {
  const { tracks } = graph;
  const at = settlementsAt(graph);
  return Uint8Array.from({ length: tracks.count }, (_, k) => {
    const [a, b] = [tracks.offsets[k]!, tracks.offsets[k + 1]! - 1];
    return (at.has(keyOf(tracks.points, a)) ? 1 : 0) + (at.has(keyOf(tracks.points, b)) ? 2 : 0);
  });
}

/**
 * The two ends (unit directions) of each of the graph's tracks, null for one with nothing left
 * between them. Without the roads' record the ends at roads are the graph's.
 */
export function trackEnds(
  graph: WorldGraph,
  roads: Alignments | null,
  radius: number,
): ([Vec3d, Vec3d] | null)[] {
  const { tracks } = graph;
  const at = settlementsAt(graph);
  // The roads through each point of the road network that a track ends at.
  const wanted = new Map<string, number[]>();
  for (let k = 0; k < tracks.count; k++)
    for (const p of [tracks.offsets[k]!, tracks.offsets[k + 1]! - 1]) {
      const key = keyOf(tracks.points, p);
      if (!at.has(key)) wanted.set(key, []);
    }
  if (roads && wanted.size > 0)
    for (let r = 0; r < graph.roads.count; r++)
      for (let p = graph.roads.offsets[r]!; p < graph.roads.offsets[r + 1]!; p++)
        wanted.get(keyOf(graph.roads.points, p))?.push(r);
  const laid = roads && linksByLine(roads, NETWORK.Road);

  /** The best point to meet the roads `lines` from `from`; null where none was laid on the ground. */
  const meet = (lines: readonly number[], from: Readonly<Vec3d>): Vec3d | null => {
    let best: Vec3d | null = null;
    let least = Infinity;
    const p = new Vec3d();
    const last = new Vec3d();
    for (const line of lines) {
      const k = laid?.get(line);
      if (k === undefined) continue;
      let on = false;
      for (let i = roads!.offsets[k]!; i < roads!.offsets[k + 1]!; i++) {
        const ground = roads!.structure[i] === STRUCTURE.Corridor;
        alignedPoint(roads!, k, i, p);
        if (ground) {
          // The nearest point of the stretch, which can be hundreds of meters long.
          let t = 1;
          if (on) {
            const [ex, ey, ez] = [p.x - last.x, p.y - last.y, p.z - last.z];
            const l2 = ex * ex + ey * ey + ez * ez;
            const [fx, fy, fz] = [from.x - last.x, from.y - last.y, from.z - last.z];
            if (l2 > 0) t = Math.min(1, Math.max(0, (fx * ex + fy * ey + fz * ez) / l2));
          }
          const bank = Math.abs(roads!.design[i]! - roads!.ground[i]!);
          const before = on ? Math.abs(roads!.design[i - 1]! - roads!.ground[i - 1]!) : bank;
          const q = on
            ? new Vec3d(
                last.x + (p.x - last.x) * t,
                last.y + (p.y - last.y) * t,
                last.z + (p.z - last.z) * t,
              ).normalize()
            : p;
          const cost =
            q.distanceTo(from) * radius + TRACK_ENDS.bank * (before + (bank - before) * t);
          if (cost < least) {
            least = cost;
            best = new Vec3d(q.x, q.y, q.z);
          }
        }
        on = ground;
        last.copy(p);
      }
    }
    return best;
  };

  return Array.from({ length: tracks.count }, (_, k) => {
    const [a, b] = [tracks.offsets[k]!, tracks.offsets[k + 1]! - 1];
    if (b <= a) return null;
    const ends = [a, b].map(
      (p) => new Vec3d(tracks.points[p * 3]!, tracks.points[p * 3 + 1]!, tracks.points[p * 3 + 2]!),
    ) as [Vec3d, Vec3d];
    const chord = ends[0].distanceTo(ends[1]) * radius;
    if (chord < TRACK_ENDS.least) return null;
    const keys = [keyOf(tracks.points, a), keyOf(tracks.points, b)];
    // The settlements' edges first: a road is met from there.
    const out = ends.map((p, e) => {
      const i = at.get(keys[e]!);
      if (i === undefined) return null;
      const other = ends[1 - e]!;
      const share = Math.min(TRACK_ENDS.inside, edgeToward(graph, i, other, radius) / chord);
      return new Vec3d(
        p.x + (other.x - p.x) * share,
        p.y + (other.y - p.y) * share,
        p.z + (other.z - p.z) * share,
      ).normalize();
    });
    for (const e of [0, 1])
      out[e] ??= meet(wanted.get(keys[e]!) ?? [], out[1 - e] ?? ends[1 - e]!) ?? ends[e]!;
    const [from, to] = out as [Vec3d, Vec3d];
    return from.distanceTo(to) * radius < TRACK_ENDS.least ? null : [from, to];
  });
}
