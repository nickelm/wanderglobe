/**
 * The alignment stage's work list: one task per polyline of the network tier
 * (roads), its anchors fixed so every piece depends only on
 * them.
 *
 * Anchors are the polyline's ends (settlements and junctions, shared by every
 * link meeting there) and the first coarse-cell center after each
 * `pieceLength` m of the polyline, so pieces are 12–20 km long. Classes map
 * from the network: roads keep their class and fall back to the mountain road.
 * With `paths`, the graph's footpaths and game trails join the list (WP-2.6),
 * each a two-point link of its own class with no fallback — a path follows the
 * ground or is not drawn. The trails to named peaks are not among them: they read the ground with
 * the roads in it, so they are laid afterwards (WP-2.124).
 *
 * With `tracks`, the graph's tracks follow (WP-2.191a, D-1220), each one piece of its own class
 * between the ends `trackEnds` gives it, which read the laid roads: give the roads' record.
 *
 * Tasks are ordered along a space-filling curve, so consecutive tasks share
 * tiles (the stage's tile cache): all roads first, then all paths, which read
 * tiles of another level (WP-2.112), then all tracks. A task's id is its place in that order and
 * its link's place in the record, whatever order the links are laid in. So a
 * road's number, from which its banks and surface draw their variation, does
 * not depend on the paths (WP-2.174a, D-1122), nor a path's on the tracks.
 */
import * as exact from '../../core/exact';
import { directionToCubeFace } from '../../core/coords';
import { Vec3d } from '../../core/vec3d';
import type { RoadNetwork, WorldGraph } from '../graph/graph';
import { PathClass, RoadClass } from '../graph/graph';
import type { Alignments } from './alignments';
import type { ClassKey, LinkTask, Network } from './link';
import { LINK_TUNING, NETWORK } from './link';
import { roadTowns, trackEnds } from './trackEnds';

/** Classes a road falls back to where its own finds no route: a pass road keeps its rank but climbs in hairpins. */
const ROAD_FALLBACK: Partial<Record<ClassKey, readonly ClassKey[]>> = {
  main: ['mountainRoad'],
  local: ['mountainRoad'],
};

export const TASK_TUNING = {
  /** Polyline length between interior anchors (m). */
  pieceLength: 12_000,
};

/** A path link's route class, by its PathClass code. */
const PATH_CLS: Record<number, ClassKey> = {
  [PathClass.Footpath]: 'footpath',
  [PathClass.Trail]: 'trail',
};

function anchorsOf(
  net: Pick<RoadNetwork, 'count' | 'offsets' | 'points'>,
  k: number,
  radius: number,
): Float64Array {
  const out: number[] = [];
  const p0 = net.offsets[k]!;
  const p1 = net.offsets[k + 1]!;
  let run = 0;
  for (let p = p0; p < p1; p++) {
    const x = net.points[p * 3]!;
    const y = net.points[p * 3 + 1]!;
    const z = net.points[p * 3 + 2]!;
    if (p > p0)
      run +=
        exact.hypot(
          x - net.points[p * 3 - 3]!,
          y - net.points[p * 3 - 2]!,
          z - net.points[p * 3 - 1]!,
        ) * radius;
    if (p === p0 || p === p1 - 1 || run >= TASK_TUNING.pieceLength) {
      out.push(x, y, z);
      run = 0;
    }
  }
  return Float64Array.from(out);
}

/** A 2D Hilbert index of (x, y) on a 2^order grid. */
function hilbert(x: number, y: number, order: number): number {
  let d = 0;
  for (let s = 1 << (order - 1); s > 0; s >>= 1) {
    const rx = (x & s) > 0 ? 1 : 0;
    const ry = (y & s) > 0 ? 1 : 0;
    d += s * s * ((3 * rx) ^ ry);
    if (ry === 0) {
      if (rx === 1) {
        x = s - 1 - x;
        y = s - 1 - y;
      }
      [x, y] = [y, x];
    }
  }
  return d;
}

/**
 * The tasks for the graph's roads, in curve order; with `paths`, its footpaths and game trails after
 * them; with `tracks`, the record of the roads (its other links are not read), its tracks after
 * those, or with null there the tracks as the graph has them.
 */
export function linkTasks(
  graph: WorldGraph,
  radius: number,
  opts?: { paths?: boolean; tracks?: Alignments | null },
): LinkTask[] {
  const tasks: Omit<LinkTask, 'id'>[] = [];
  const add = (
    net: Pick<RoadNetwork, 'count' | 'offsets' | 'points'>,
    network: Network,
    cls: (k: number) => ClassKey,
    fallback: (k: number) => readonly ClassKey[],
    minM = 0,
    count = net.count,
  ) => {
    for (let k = 0; k < count; k++) {
      if (net.offsets[k + 1]! - net.offsets[k]! < 2) continue;
      // A path shorter than a couple of plan steps (a mill spur to the bank it
      // sits on, a lane to a point round the corner) is topology the map can
      // draw but the aligner cannot walk: there is nothing to route.
      if (minM > 0) {
        const a = net.offsets[k]! * 3;
        const chord =
          exact.hypot(
            net.points[a]! - net.points[a + 3]!,
            net.points[a + 1]! - net.points[a + 4]!,
            net.points[a + 2]! - net.points[a + 5]!,
          ) * radius;
        if (chord < minM) continue;
      }
      tasks.push({
        network,
        line: k,
        anchors: anchorsOf(net, k, radius),
        cls: cls(k),
        fallback: fallback(k),
      });
    }
  };
  const roadCls = (c: number): ClassKey => (c === RoadClass.Main ? 'main' : 'local');
  add(
    graph.roads,
    NETWORK.Road,
    (k) => roadCls(graph.roads.roadClass[k]!),
    (k) => ROAD_FALLBACK[roadCls(graph.roads.roadClass[k]!)]!,
  );
  const towns = roadTowns(graph, radius);
  for (const t of tasks) t.towns = towns[t.line]!;
  if (opts?.paths)
    add(
      graph.paths,
      NETWORK.Path,
      (k) => PATH_CLS[graph.paths.pathClass[k]!]!,
      () => [],
      2.5 * LINK_TUNING.step,
      // The peaks' trails are the last links.
      graph.paths.count - (graph.peakTrails?.count ?? 0),
    );
  if (opts?.tracks !== undefined)
    trackEnds(graph, opts.tracks, radius).forEach((ends, k) => {
      if (!ends) return;
      const [a, b] = ends;
      tasks.push({
        network: NETWORK.Track,
        line: k,
        anchors: Float64Array.of(a.x, a.y, a.z, b.x, b.y, b.z),
        cls: 'track',
        fallback: [],
      });
    });
  const ORDER = 10;
  const key = (t: Omit<LinkTask, 'id'>) => {
    const m = (t.anchors.length / 3) >> 1;
    const uv = directionToCubeFace(
      new Vec3d(t.anchors[m * 3]!, t.anchors[m * 3 + 1]!, t.anchors[m * 3 + 2]!),
    );
    const n = 1 << ORDER;
    const x = Math.min(n - 1, Math.floor(uv.u * n));
    const y = Math.min(n - 1, Math.floor(uv.v * n));
    return uv.face * n * n + hilbert(x, y, ORDER);
  };
  const keyed = tasks.map((t, i) => ({ t, i, k: key(t) }));
  keyed.sort((a, b) => a.t.network - b.t.network || a.k - b.k || a.i - b.i);
  return keyed.map(({ t }, id) => ({ ...t, id }));
}
