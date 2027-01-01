/**
 * The ways as their roads are laid (WP-3.22c). The graph knows a road by the cells it passes, and the
 * laid road winds between them, often hundreds of meters aside. Whoever is to stand in sight of the road
 * needs the line a hero walks on.
 */
import type { WorldGraph } from '@nickelm/wanderglobe/contract';
import { span } from './near';
import type { Way } from './types';

/** The laid roads as the engine keeps them (its `Alignments`): each link a road of the graph, in meters. */
export interface LaidRoads {
  radius: number;
  count: number;
  /** Per link: what it belongs to (0 the roads), and which of those it is. */
  network: ArrayLike<number>;
  line: ArrayLike<number>;
  /** Per link: the range of its points, and the first of them; each point is told from that one. */
  offsets: ArrayLike<number>;
  origin: ArrayLike<number>;
  offset: ArrayLike<number>;
}

export type WayLine = Pick<Way, 'points' | 'at' | 'length'>;

const ROADS = 0;
const DRAWN = {
  /** The line keeps a point this often (m). */
  every: 20,
  /** A laid road farther than this (m) from the cells it should pass, or so many times as long, is not followed. */
  off: 4_000,
  longer: 3,
};

/** Each way along its laid roads; where one is not laid, or is a track, the graph's line. */
export function drawnWays(
  ways: readonly WayLine[],
  roads: Pick<WorldGraph['roads'], 'count' | 'offsets' | 'cells' | 'points'>,
  laid: LaidRoads,
): WayLine[] {
  const { radius } = laid;
  const links = new Map<number, number>();
  for (let l = 0; l < laid.count; l++) if (laid.network[l] === ROADS) links.set(laid.line[l]!, l);

  // A way keeps the points of its bends but not their cells: a cell is known by its first road's point.
  const key = (p: ArrayLike<number>, i: number): string =>
    `${p[3 * i]} ${p[3 * i + 1]} ${p[3 * i + 2]}`;
  const cells = new Map<number, number>();
  const bends = new Map<string, number>();
  /** Of two cells in a row: the roads that pass them, and where. */
  const steps = new Map<string, { road: number; from: number; to: number }[]>();
  for (let road = 0; road < roads.count; road++)
    for (let p = roads.offsets[road]!; p < roads.offsets[road + 1]!; p++) {
      const cell = roads.cells[p]!;
      if (!cells.has(cell)) {
        cells.set(cell, p);
        bends.set(key(roads.points, p), cell);
      }
      if (p === roads.offsets[road]) continue;
      const last = roads.cells[p - 1]!;
      for (const [a, b, from, to] of [
        [last, cell, p - 1, p],
        [cell, last, p, p - 1],
      ] as const) {
        const k = `${a} ${b}`;
        const list = steps.get(k);
        if (list) list.push({ road, from, to });
        else steps.set(k, [{ road, from, to }]);
      }
    }

  /** The laid points of a link, in directions. */
  const point = (l: number, i: number): [number, number, number] => {
    const x = laid.origin[3 * l]! + laid.offset[3 * i]!;
    const y = laid.origin[3 * l + 1]! + laid.offset[3 * i + 1]!;
    const z = laid.origin[3 * l + 2]! + laid.offset[3 * i + 2]!;
    const r = Math.sqrt(x * x + y * y + z * z);
    return [x / r, y / r, z / r];
  };
  const graphPoint = (p: number): [number, number, number] => [
    roads.points[3 * p]!,
    roads.points[3 * p + 1]!,
    roads.points[3 * p + 2]!,
  ];

  /** The laid stretch of a road between two of its cells; null where it is not laid, or goes elsewhere. */
  const stretch = (road: number, from: number, to: number): [number, number, number][] | null => {
    const l = links.get(road);
    if (l === undefined) return null;
    const first = laid.offsets[l]!;
    const last = laid.offsets[l + 1]! - 1;
    if (last <= first) return null;
    const ends = [from, to].map((p) => {
      if (p === roads.offsets[road]) return { i: first, off: 0 };
      if (p === roads.offsets[road + 1]! - 1) return { i: last, off: 0 };
      const g = graphPoint(p);
      let best = { i: first, off: Infinity };
      for (let i = first; i <= last; i++) {
        const off = span(...point(l, i), ...g) * radius;
        if (off < best.off) best = { i, off };
      }
      return best;
    });
    const [a, b] = ends as [(typeof ends)[number], (typeof ends)[number]];
    if (a.off > DRAWN.off || b.off > DRAWN.off || a.i === b.i) return null;
    const out: [number, number, number][] = [];
    const by = a.i < b.i ? 1 : -1;
    let run = 0;
    for (let i = a.i; ; i += by) {
      const p = point(l, i);
      const before = out[out.length - 1];
      const gap = before ? span(...before, ...p) * radius : Infinity;
      if (gap >= DRAWN.every || i === b.i) {
        if (before) run += gap;
        out.push(p);
      }
      if (i === b.i) break;
    }
    let told = 0;
    const on = from < to ? 1 : -1;
    for (let p = from; p !== to; p += on)
      told += span(...graphPoint(p), ...graphPoint(p + on)) * radius;
    return run > DRAWN.longer * told ? null : out;
  };

  return ways.map((way) => {
    const n = way.at.length;
    const own = (i: number): [number, number, number] => [
      way.points[3 * i]!,
      way.points[3 * i + 1]!,
      way.points[3 * i + 2]!,
    ];
    const at = Array.from({ length: n }, (_, i) => bends.get(key(way.points, i)));
    const line: [number, number, number][] = [];
    for (let i = 0; i < n;) {
      // As far as one road goes on along the way.
      let best: { road: number; from: number; to: number; end: number } | null = null;
      for (const s of (at[i] !== undefined && steps.get(`${at[i]} ${at[i + 1]}`)) || []) {
        const by = s.to - s.from;
        let to = s.to;
        let end = i + 1;
        while (
          end + 1 < n &&
          to + by >= roads.offsets[s.road]! &&
          to + by < roads.offsets[s.road + 1]! &&
          roads.cells[to + by] === at[end + 1]
        ) {
          to += by;
          end++;
        }
        if (!best || end > best.end) best = { road: s.road, from: s.from, to, end };
      }
      const pieces = best && stretch(best.road, best.from, best.to);
      if (best && pieces) {
        line.push(...pieces);
        // The last bend begins the next stretch, or the line goes on from the laid road's end.
        i = steps.has(`${at[best.end]} ${at[best.end + 1]}`) ? best.end : best.end + 1;
      } else {
        line.push(own(i));
        i++;
      }
    }
    const points: number[] = [];
    const lengths: number[] = [];
    for (const p of line) {
      const k = lengths.length;
      const gap = k
        ? span(points[3 * k - 3]!, points[3 * k - 2]!, points[3 * k - 1]!, ...p) * radius
        : 0;
      if (k && gap < 1) continue;
      points.push(...p);
      lengths.push(k ? lengths[k - 1]! + gap : 0);
    }
    return {
      points: Float64Array.from(points),
      at: Float64Array.from(lengths),
      length: lengths[lengths.length - 1]!,
    };
  });
}
