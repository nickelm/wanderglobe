/**
 * Which village's trail leads to which named peak (WP-2.124): one path link per peak with a
 * village within reach, from the village that is cheapest to walk from, not the nearest one: a
 * wall between the two can make the nearest the farthest.
 *
 * The pairs join the graph once its peaks stand on the tiles (`peaksOnTiles`), after the coarse
 * pass, as the last links of `WorldGraph.paths`; every link before them stays as it was. They are
 * topology, two points each: whether a trail reaches the top is for the search that lays it.
 *
 * A peak's costs come from one search outward from its top over 384 m nodes, the drawn ground's
 * own spacing (`water/drawnGround.ts`). That ground comes from the exact kernel and the arithmetic
 * from `core/exact`, so every machine finds the same pairs (Rule 5).
 */
import * as exact from '../../core/exact';
import { directionToCubeFace } from '../../core/coords';
import { MinHeap } from '../../core/heap';
import { Vec3d } from '../../core/vec3d';
import { MOVES } from '../networks/router';
import { SettlementFrame } from '../settlements/frame';
import { planGround } from '../water/drawnGround';
import type { DrawnGround } from '../water/drawnGround';
import { cellSurface } from '../water/reaches';
import { FeatureKind, hamletStart, PathClass, polylinePoint, settlementPoint } from './graph';
import type { PathNetwork, PeakTrails, Point, WorldGraph } from './graph';

export const PEAK_TRAILS = {
  /** A peak's trail starts at a village at most this far off, as the crow flies (m). */
  reach: 15e3,
  /** Spacing of the search's nodes (m). */
  spacing: 384,
  /** Nodes on each side of the peak's: 18.4 km, so that a way may lead round beyond a village. */
  half: 48,
  /** A steeper way takes hairpins: its length is its climb over this grade. */
  grade: 0.42,
  /** From this slope on a node costs more, by `steep` × (slope − this)². */
  slope: 0.6,
  steep: 32,
  /** A lake's node costs this many times the ground's: the way leads round it. */
  lake: 20,
} as const;

/** The bare ground the pairs are found on. */
export interface PairGround {
  /** Its height (m); at 0 and below it is the sea. */
  height(d: Readonly<Vec3d>): number;
  /** The surface of the lake whose cell this is (m); −Infinity without one. */
  lake(d: Readonly<Vec3d>): number;
}

/** The pairs' ground from the world's: the drawn one, and the lakes of the global grid. */
export function pairGround(
  drawn: DrawnGround,
  global: {
    n: number;
    height: Float32Array;
    finish: { drainage: { lakeDepth: Float32Array } };
  },
): PairGround {
  const { n, height } = global;
  const { lakeDepth } = global.finish.drainage;
  return {
    height: planGround(height, n, drawn),
    lake: (d) => {
      const c = cellOf(d, n);
      return lakeDepth[c]! > 0 ? cellSurface(height, lakeDepth, c) : -Infinity;
    },
  };
}

/** The cell of a cube grid of `n` cells a face edge at a direction. */
function cellOf(d: Readonly<Vec3d>, n: number): number {
  const { face, u, v } = directionToCubeFace(d);
  const at = (t: number) => Math.min(n - 1, Math.max(0, Math.floor(t * n)));
  return (face * n + at(v)) * n + at(u);
}

/**
 * The walking cost (m of level walking) from a peak to each place in its plane; Infinity where no
 * way leads there. A place counts as its nearest node, open even where that lies under the sea:
 * a village on the shore can be walked to.
 */
export function walkingCosts(
  top: Readonly<Point>,
  height: number,
  places: readonly Readonly<Point>[],
  ground: PairGround,
  radius: number,
): number[] {
  const { spacing, half, grade, slope: gentle, steep, lake } = PEAK_TRAILS;
  const n = 2 * half + 1;
  const frame = new SettlementFrame(top, radius);
  const h = new Float64Array(n * n);
  const wet = new Uint8Array(n * n);
  const p: Point = [0, 0, 0];
  const d = new Vec3d();
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      frame.toSphere((i - half) * spacing, (j - half) * spacing, p);
      d.set(p[0], p[1], p[2]);
      h[j * n + i] = ground.height(d);
      wet[j * n + i] = h[j * n + i]! < ground.lake(d) ? 1 : 0;
    }
  const start = half * n + half;
  // The way ends at the top itself, not on the ground of the nearest sample beside it.
  h[start] = Math.max(h[start]!, height);
  const nodes = places.map((q) => {
    const [x, y] = frame.toPlane(q[0], q[1], q[2]);
    const i = Math.round(x / spacing) + half;
    const j = Math.round(y / spacing) + half;
    return i < 0 || j < 0 || i >= n || j >= n ? -1 : j * n + i;
  });
  const wanted = new Set(nodes.filter((v) => v >= 0));
  /** What a meter at a node costs, by the slope between its neighbors and the lakes. */
  const factor = (i: number, j: number): number => {
    const x = h[j * n + Math.min(n - 1, i + 1)]! - h[j * n + Math.max(0, i - 1)]!;
    const y = h[Math.min(n - 1, j + 1) * n + i]! - h[Math.max(0, j - 1) * n + i]!;
    const over = Math.max(0, Math.sqrt(x * x + y * y) / (2 * spacing) - gentle);
    return (1 + steep * over * over) * (wet[j * n + i] ? lake : 1);
  };
  const cost = new Float64Array(n * n).fill(Infinity);
  const done = new Uint8Array(n * n);
  const heap = new MinHeap();
  cost[start] = 0;
  heap.push(0, start);
  let left = wanted.size;
  while (heap.size > 0 && left > 0) {
    const a = heap.pop();
    if (done[a]) continue;
    done[a] = 1;
    if (wanted.has(a)) left--;
    const ai = a % n;
    const aj = (a - ai) / n;
    for (const [dx, dy] of MOVES) {
      const i = ai + dx;
      const j = aj + dy;
      if (i < 0 || j < 0 || i >= n || j >= n) continue;
      const b = j * n + i;
      if (done[b] || (h[b]! <= 0 && !wanted.has(b))) continue;
      const flat = Math.sqrt(dx * dx + dy * dy) * spacing;
      const c = cost[a]! + Math.max(flat, Math.abs(h[b]! - h[a]!) / grade) * factor(i, j);
      if (c >= cost[b]!) continue;
      cost[b] = c;
      heap.push(c, b);
    }
  }
  return nodes.map((v) => (v < 0 ? Infinity : cost[v]!));
}

/** A named peak and the settlement its trail leaves from. */
export interface PeakPair {
  /** Index in `WorldGraph.features`. */
  peak: number;
  /** Index in `WorldGraph.settlements`. */
  settlement: number;
}

/**
 * The pairs in feature order: per named peak the settlement of a village's size or more within
 * `PEAK_TRAILS.reach` that costs least to walk from, the lower index of two equal ones. The
 * nearest where no way leads to any, or without a ground. A peak with no village has no pair.
 */
export function peakPairs(
  graph: Pick<WorldGraph, 'features' | 'settlements'>,
  ground: PairGround | null,
  radius: number,
): PeakPair[] {
  const { features: f, settlements: s } = graph;
  const villages = hamletStart(s);
  const chord = 2 * exact.sin(PEAK_TRAILS.reach / radius / 2);
  const out: PeakPair[] = [];
  for (let peak = 0; peak < f.count; peak++) {
    if (f.kind[peak] !== FeatureKind.Peak) continue;
    const top = polylinePoint(f.anchor, peak);
    const near: number[] = [];
    let nearest = -1;
    let least = Infinity;
    for (let i = 0; i < villages; i++) {
      const x = s.points[i * 3]! - top[0];
      const y = s.points[i * 3 + 1]! - top[1];
      const z = s.points[i * 3 + 2]! - top[2];
      const d2 = x * x + y * y + z * z;
      if (d2 > chord * chord) continue;
      near.push(i);
      if (d2 >= least) continue;
      least = d2;
      nearest = i;
    }
    if (nearest < 0) continue;
    let settlement = nearest;
    if (ground && near.length > 1) {
      const places = near.map((i) => settlementPoint(s, i));
      const costs = walkingCosts(top, f.height[peak]!, places, ground, radius);
      let cheapest = Infinity;
      costs.forEach((c, k) => {
        if (c >= cheapest) return;
        cheapest = c;
        settlement = near[k]!;
      });
    }
    out.push({ peak, settlement });
  }
  return out;
}

/**
 * Finds the pairs and writes them into the graph: `peakTrails`, and the links at the end of
 * `paths`. A graph that has them already gets them anew.
 */
export function peakTrails(
  graph: WorldGraph,
  ground: PairGround | null,
  radius: number,
): PeakTrails {
  const pairs = peakPairs(graph, ground, radius);
  const count = pairs.length;
  const old = graph.paths;
  const first = old.count - (graph.peakTrails?.count ?? 0);
  const total = first + count;
  const paths: PathNetwork = {
    count: total,
    offsets: new Uint32Array(total + 1),
    cells: new Int32Array(total * 2),
    points: new Float64Array(total * 6),
    pathClass: new Uint8Array(total).fill(PathClass.Trail),
  };
  paths.offsets.set(old.offsets.subarray(0, first + 1));
  paths.cells.set(old.cells.subarray(0, first * 2));
  paths.points.set(old.points.subarray(0, first * 6));
  paths.pathClass.set(old.pathClass.subarray(0, first));
  const trails: PeakTrails = {
    count,
    path: new Int32Array(count),
    peak: new Int32Array(count),
    settlement: new Int32Array(count),
  };
  const n = graph.resolution;
  const cell = (p: Readonly<Point>) => cellOf(new Vec3d(p[0], p[1], p[2]), n);
  pairs.forEach(({ peak, settlement }, k) => {
    const link = first + k;
    const from = settlementPoint(graph.settlements, settlement);
    const to = polylinePoint(graph.features.anchor, peak);
    paths.offsets[link + 1] = (link + 1) * 2;
    paths.points.set([...from, ...to], link * 6);
    paths.cells.set([cell(from), cell(to)], link * 2);
    trails.path[k] = link;
    trails.peak[k] = peak;
    trails.settlement[k] = settlement;
  });
  graph.paths = paths;
  graph.peakTrails = trails;
  return trails;
}
