/**
 * The way of an aqueduct over the ground (WP-3.14): from a town back to a spring in a hillside,
 * always a little higher, in long straight runs. The channel's height follows from how far the
 * water still has to run, so it falls all the way by construction; the search only looks for land
 * that suits it. Where the land is lower the channel will stand on arches, where it is higher it
 * runs under the ground, and it begins where it comes out of a hill for the last time.
 */
import { MinHeap } from '@nickelm/wanderglobe/core';
import { clamp } from '../maths';

export const LINE_TUNING = {
  /** How far from the town the search goes, and its step (m). */
  reach: 12_000,
  step: 200,
  /** What the channel falls (m per m), the gentlest first, and how high over the ground it comes in (m). */
  falls: [0.002, 0.004, 0.007, 0.011],
  lift: [13, 9],
  /** The way it should have at least, and the length wished for, from the hero's side of it (m). */
  least: 2400,
  wish: [3000, 6500],
  /** What a meter less than that costs. */
  short: 1.7,
  /** The tallest arches, and the deepest that a channel is dug (m). */
  tall: 40,
  deep: 70,
  /** How deep the last hill must stand over the channel behind the spring (m), and how near (m). */
  hill: 12,
  behind: 500,
  /** What a meter costs: arches over so high, digging, and so much more for each meter of depth, water, and what is in the way. */
  high: 22,
  dug: 1.45,
  depth: 0.03,
  water: 2.5,
  barred: 12,
  /** A road under it costs little; one that runs along with it keeps on costing. */
  way: 2,
  /** What a bend is worth (m), and the step by which a run is looked at (m). */
  bend: 260,
  look: 50,
} as const;

/** The land round a town, in meters east and north of it. */
export interface LineLand {
  /** The height over the sea (m), to a few meters, and whether the sea or a lake lies there. */
  land(x: number, y: number): { height: number; wet: boolean };
  /** Whether something stands there that no channel is led over, and whether a road runs there. */
  barred(x: number, y: number): boolean;
  way(x: number, y: number): boolean;
}

/** The line, from the town to the spring: x, y (m) of its bends, and the channel at its lower end (m). */
export interface WaterLine {
  points: [x: number, y: number][];
  low: number;
  fall: number;
  /** Its length (m). */
  length: number;
}

const T = LINE_TUNING;
const dist = (x: number, y: number): number => Math.sqrt(x * x + y * y);

/** What a meter costs where the channel stands `d` m over the ground, Infinity where it cannot be. */
function price(d: number): number {
  if (d > T.tall || d < -T.deep) return Infinity;
  return d >= 0 ? 1 + Math.max(0, d - T.high) / T.high : T.dug - T.depth * d;
}

interface Found {
  points: [number, number][];
  low: number;
  fall: number;
  worth: number;
}

/**
 * The line to a town whose houses reach `edge` m from its middle; null where no hill within reach
 * stands high enough. `wish` is the length to look for, 0 to 1 between the bounds. In steps.
 */
export function* waterLine(
  land: LineLand,
  edge: number,
  wish: number,
): Generator<void, WaterLine | null> {
  const n = Math.round(T.reach / T.step);
  const w = 2 * n + 1;
  const height = new Float64Array(w * w);
  // 1 water, 2 barred
  const kind = new Uint8Array(w * w);
  for (let j = -n, k = 0; j <= n; j++) {
    for (let i = -n; i <= n; i++, k++) {
      const [x, y] = [i * T.step, j * T.step];
      const at = land.land(x, y);
      height[k] = at.height;
      kind[k] = (at.wet ? 1 : 0) + (land.barred(x, y) ? 2 : 0);
      if (k % 40 === 0) yield;
    }
  }
  const long = T.wish[0] + (T.wish[1] - T.wish[0]) * wish;
  let best: Found | null = null;
  for (const lift of T.lift)
    for (const [f, fall] of T.falls.entries()) {
      const found = yield* search(height, kind, n, edge, lift, fall, long);
      if (!found) continue;
      // The gentler the better, all else being nearly the same.
      found.worth += 300 * f + (lift === T.lift[0] ? 0 : 200);
      if (!best || found.worth < best.worth) best = found;
    }
  if (!best) return null;
  return yield* straightened(land, best);
}

const WAYS = [
  [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1],
  [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1],
] as const; // prettier-ignore

function* search(
  height: Float64Array,
  kind: Uint8Array,
  n: number,
  edge: number,
  lift: number,
  fall: number,
  long: number,
): Generator<void, Found | null> {
  const w = 2 * n + 1;
  const size = w * w;
  const cost = new Float64Array(size).fill(Infinity);
  const way = new Float64Array(size);
  const low = new Float64Array(size);
  const from = new Int32Array(size).fill(-1);
  const done = new Uint8Array(size);
  const heap = new MinHeap();
  for (let j = -n, k = 0; j <= n; j++)
    for (let i = -n; i <= n; i++, k++) {
      const r = dist(i, j) * T.step;
      if (r < edge || r >= edge + 1.5 * T.step || kind[k] > 0) continue;
      cost[k] = 0;
      low[k] = height[k] + lift;
      heap.push(0, k);
    }
  let best = -1;
  let worth = Infinity;
  for (let steps = 1; heap.size > 0; steps++) {
    if (steps % 100 === 0) yield;
    const k = heap.pop();
    if (done[k]) continue;
    done[k] = 1;
    // No spring farther on can be better than the best found.
    if (cost[k] > worth) break;
    const i = (k % w) - n;
    const j = Math.floor(k / w) - n;
    const z = low[k] + fall * way[k];
    if (way[k] >= T.least && height[k] >= z && kind[k] === 0 && hillBehind(height, n, i, j, z)) {
      const value = cost[k] + T.short * Math.max(0, long - way[k]);
      if (value < worth) [worth, best] = [value, k];
    }
    for (const [di, dj] of WAYS) {
      const [a, b] = [i + di, j + dj];
      if (a < -n || a > n || b < -n || b > n) continue;
      const m = (b + n) * w + a + n;
      if (done[m] || dist(a, b) * T.step < edge) continue;
      const far = dist(di, dj) * T.step;
      const zm = z + fall * far;
      let each = price(zm - height[m]);
      if (di !== dj && Math.abs(di) + Math.abs(dj) === 3) {
        // A long step passes between two nodes.
        const p = (j + n + Math.trunc(dj / 2)) * w + i + n + Math.trunc(di / 2);
        const q = (j + n + Math.trunc((2 * dj) / 3)) * w + i + n + Math.trunc((2 * di) / 3);
        each = Math.max(each, price(z + (fall * far) / 2 - (height[p] + height[q]) / 2));
      }
      if (each === Infinity) continue;
      if (kind[m] & 1) each += T.water;
      if (kind[m] & 2) each += T.barred;
      const c = cost[k] + each * far;
      if (c >= cost[m]) continue;
      cost[m] = c;
      way[m] = way[k] + far;
      low[m] = low[k];
      from[m] = k;
      heap.push(c, m);
    }
  }
  if (best < 0) return null;
  const points: [number, number][] = [];
  for (let k = best; k >= 0; k = from[k])
    points.push([((k % w) - n) * T.step, (Math.floor(k / w) - n) * T.step]);
  return { points: points.reverse(), low: low[best], fall, worth };
}

/** Whether a hill stands over a channel at height `z` near node i, j: a spring needs one. */
function hillBehind(height: Float64Array, n: number, i: number, j: number, z: number): boolean {
  const w = 2 * n + 1;
  const m = Math.ceil(T.behind / T.step);
  for (let b = Math.max(-n, j - m); b <= Math.min(n, j + m); b++)
    for (let a = Math.max(-n, i - m); a <= Math.min(n, i + m); a++)
      if (height[(b + n) * w + a + n] > z + T.hill) return true;
  return false;
}

/** As few bends as the land allows: the cheapest way through some of the line's points. */
function* straightened(land: LineLand, { points, low, fall }: Found): Generator<void, WaterLine> {
  const n = points.length;
  const cost = new Float64Array(n).fill(Infinity);
  const way = new Float64Array(n);
  const from = new Int32Array(n).fill(-1);
  cost[0] = 0;
  for (let b = 1; b < n; b++) {
    for (let a = 0; a < b; a++) {
      const [ax, ay] = points[a];
      const [bx, by] = points[b];
      const far = dist(bx - ax, by - ay);
      const steps = Math.max(1, Math.round(far / T.look));
      let c = cost[a] + T.bend;
      for (let s = 1; s <= steps && c < cost[b]; s++) {
        const t = s / steps;
        const [x, y] = [ax + t * (bx - ax), ay + t * (by - ay)];
        const at = land.land(x, y);
        const d = low + fall * (way[a] + t * far) - at.height;
        // Neighbors of the search's line hold whatever lies between them, dear as it is.
        let each = price(clamp(d, -T.deep, T.tall));
        if (d > T.tall) each += (d - T.tall) * (b === a + 1 ? 0.2 : 2);
        if (d < -T.deep) each -= (d + T.deep) * (b === a + 1 ? 0.2 : 2);
        if (at.wet) each += T.water;
        if (land.barred(x, y)) each += T.barred;
        if (land.way(x, y)) each += T.way;
        c += (each * far) / steps;
      }
      if (c < cost[b]) [cost[b], way[b], from[b]] = [c, way[a] + far, a];
      if (a % 2 === 0) yield;
    }
  }
  const kept: [number, number][] = [];
  for (let k = n - 1; k >= 0; k = from[k]) kept.push(points[k]);
  return { points: kept.reverse(), low, fall, length: way[n - 1] };
}
