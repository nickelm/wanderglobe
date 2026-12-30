/**
 * Old ways (P-079, WP-3.8b): roads nobody keeps up any more, which a host lays on a world by the
 * places they led through. The world finds their line over the ground: a coarse way between two
 * places over the global grid, round lakes and steep land, cut at anchors into pieces that a
 * `PathLayer` of their own lays as it lays the tracks, nearest first and by the workers
 * (`OpenedWorld.oldWays`). They are no link of the graph: nobody plans a journey by them, the map does
 * not show them, and no stored record holds them.
 *
 * Ways that run together are one until they part: a later way keeps to an earlier one where that costs
 * it little, the stretch they share is the earlier one's, and both have an anchor where they meet.
 * Every piece depends on its anchors and the ground alone, so an old way is the same wherever the
 * player came from. An end at a settlement of today is its edge. An end at something the host puts
 * on the ground itself, such as a ruin, is named, and the host says where that came to stand when
 * the piece is laid (`endAt`).
 */
import { cubeFaceUvToDirection, directionToCubeFace } from '../../core/coords';
import type { CubeFace } from '../../core/coords';
import { MinHeap } from '../../core/heap';
import { KM } from '../../core/units';
import { Vec3d } from '../../core/vec3d';
import type { WorldGraph } from '../graph/graph';
import { builtUpRadius } from '../graph/urban';
import { NETWORK } from './link';
import type { LinkTask } from './link';
import { edgeToward } from './trackEnds';

/** An old road between two places it led to, as the host knows it. */
export interface OldWay {
  /** Where it began and where it ended, unit directions, good to a few kilometers. */
  from: readonly [number, number, number];
  to: readonly [number, number, number];
  /** The host's name for what stands at either end, whose place it says later; null where nothing does. */
  ends: readonly [string | null, string | null];
}

/** One piece of an old way, a link of its own; its number is its task's `id` and `line`. */
export interface OldWayPiece {
  task: LinkTask;
  /** Index into the host's ways, and which piece of it this is. */
  way: number;
  piece: number;
  /** What the host places at its first and its last anchor. */
  ends: readonly [string | null, string | null];
}

/** The global grid's land (`GlobalWorld`), `n` cells an edge of a cube face, in `CubeGrid`'s order. */
export interface OldWayLand {
  n: number;
  height: ArrayLike<number>;
  discharge: ArrayLike<number>;
  lakeDepth: ArrayLike<number>;
}

export const OLD_WAYS = {
  /** A piece is so long along the coarse way, and its last anchor is picked this far to either side (m). */
  piece: 8 * KM,
  pick: 2.5 * KM,
  /** A place the host names only roughly is moved to the best ground so near (m). */
  snap: 2.5 * KM,
  /** What a meter of way costs besides: per unit of slope, in a river's cell, by a settlement. */
  slope: 12,
  river: 3,
  town: 20,
  /** What a meter costs a way on the line of one before it, as a share of the open land's. */
  shared: 0.6,
  /** The discharge from which a cell is a river's (m³/s): narrower water is a ford (`BRIDGE_MIN_DISCHARGE`). */
  wide: 40,
  /** An end this near to a settlement's middle is that settlement (m). */
  same: 1.5 * KM,
  /** The pieces this near to the player are laid (m), by at most so many workers. */
  round: 20 * KM,
  workers: 2,
  /** The ways are found so long at a time, with so long a rest between (ms). */
  sliceMs: 3,
  restMs: 12,
} as const;

/**
 * The cells of a `CubeGrid` as a search comes to them: the whole global grid with its neighbors takes
 * 125 MB, and the ways of a world see a tenth of it.
 */
class Cells {
  private readonly known = new Map<number, { at: Vec3d; around: number[] | null }>();
  constructor(readonly n: number) {}

  of(d: Readonly<Vec3d>): number {
    const { face, u, v } = directionToCubeFace(d);
    const along = (t: number) => Math.min(this.n - 1, Math.max(0, Math.floor(t * this.n)));
    return (face * this.n + along(v)) * this.n + along(u);
  }

  private cell(c: number): { at: Vec3d; around: number[] | null } {
    let v = this.known.get(c);
    if (!v) this.known.set(c, (v = { at: this.point(c, 0, 0), around: null }));
    return v;
  }

  private point(c: number, di: number, dj: number): Vec3d {
    const { n } = this;
    const [face, j, i] = [Math.floor(c / (n * n)), Math.floor(c / n) % n, c % n];
    return cubeFaceUvToDirection(face as CubeFace, (i + di + 0.5) / n, (j + dj + 0.5) / n);
  }

  center(c: number): Readonly<Vec3d> {
    return this.cell(c).at;
  }

  /** The cells round `c`: eight, and seven at a corner of the cube. */
  around(c: number): readonly number[] {
    const cell = this.cell(c);
    if (cell.around) return cell.around;
    const out: number[] = [];
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const x = this.of(this.point(c, di, dj));
        if (x !== c && !out.includes(x)) out.push(x);
      }
    return (cell.around = out);
  }
}

/** How many cells a search looks at before it lets the caller rest. */
const REST_CELLS = 200;

/** Finds the ways' lines over the global grid and cuts them into pieces, in short steps. */
export function* findOldWays(
  ways: readonly OldWay[],
  land: OldWayLand,
  graph: Pick<WorldGraph, 'settlements' | 'urban'>,
  radius: number,
): Generator<void, OldWayPiece[]> {
  const { n: N, height, discharge, lakeDepth } = land;
  const T = OLD_WAYS;
  const cells = new Cells(N);
  const cellSize = (Math.sqrt((4 * Math.PI) / 6) / N) * radius;
  const gap = (a: number, b: number): number =>
    radius * cells.center(a).distanceTo(cells.center(b));
  const dry = (c: number): boolean => height[c]! > 0 && !(lakeDepth[c]! > 0);
  const { points, population } = graph.settlements;
  const towns = Array.from(population, (people, i) => ({
    at: new Vec3d(points[i * 3]!, points[i * 3 + 1]!, points[i * 3 + 2]!),
    reach: builtUpRadius(people),
  }));
  const built = new Set<number>();
  for (const { at, reach } of towns) {
    const c = cells.of(at);
    built.add(c);
    if (reach > 0.4 * cellSize) for (const x of cells.around(c)) built.add(x);
  }
  /** What a meter in cell `c` costs, by its steepest side: Infinity in water. */
  const known = new Map<number, number>();
  const cost = (c: number): number => {
    let v = known.get(c);
    if (v !== undefined) return v;
    if (!dry(c)) v = Infinity;
    else {
      let steep = 0;
      for (const x of cells.around(c))
        steep = Math.max(steep, Math.abs(height[x]! - height[c]!) / gap(c, x));
      v =
        1 + T.slope * steep + (discharge[c]! >= T.wide ? T.river : 0) + (built.has(c) ? T.town : 0);
    }
    known.set(c, v);
    return v;
  };
  const townAt = (d: Readonly<Vec3d>): number => {
    let best = -1;
    let least: number = T.same;
    towns.forEach(({ at }, i) => {
      const off = at.distanceTo(d) * radius;
      if (off < least) [best, least] = [i, off];
    });
    return best;
  };
  /** The best cell to pass near `c`, by its own cost and how far it is; `c` itself where all is water. */
  const settle = (c: number): number => {
    let best = c;
    let least = Infinity;
    const seen = new Set([c]);
    for (const x of seen) {
      const off = gap(c, x);
      if (off > T.snap) continue;
      const v = cost(x) + off / T.snap;
      if (v < least || (v === least && x < best)) [best, least] = [x, v];
      for (const y of cells.around(x)) seen.add(y);
    }
    return best;
  };
  /** The cells of the ways found so far: the next one is drawn to them. */
  const used = new Set<number>();
  const wayCost = (c: number): number => cost(c) * (used.has(c) ? T.shared : 1);
  /** The cheapest cells from `a` to `b`; null where water parts them. */
  const search = function* (a: number, b: number): Generator<void, number[] | null> {
    const g = new Map<number, number>([[a, 0]]);
    const from = new Map<number, number>();
    const closed = new Set<number>();
    const heap = new MinHeap();
    heap.push(T.shared * gap(a, b), a);
    // Not all of a continent for a way that lakes or the sea have cut off.
    const far = 2.5 * gap(a, b) + 20 * KM;
    while (heap.size > 0) {
      const c = heap.pop();
      if (closed.has(c)) continue;
      closed.add(c);
      if (closed.size % REST_CELLS === 0) yield;
      if (c === b) {
        const out = [b];
        for (let x = b; x !== a;) out.push((x = from.get(x)!));
        return out.reverse();
      }
      for (const n of cells.around(c)) {
        if (closed.has(n)) continue;
        const w = n === b ? 1 : wayCost(n);
        if (w === Infinity || gap(a, n) + gap(n, b) > far) continue;
        const own = c === a ? 1 : wayCost(c);
        const v = g.get(c)! + gap(c, n) * 0.5 * (w + own);
        if (v >= (g.get(n) ?? Infinity)) continue;
        g.set(n, v);
        from.set(n, c);
        heap.push(v + T.shared * gap(n, b), n);
      }
    }
    return null;
  };

  // Every way's cells, and which way each step between two of them belongs to: the first that takes it.
  const found: { w: number; town: number[]; path: number[] }[] = [];
  const owner = new Map<number, number>();
  const step = (a: number, b: number): number => Math.min(a, b) * (6 * N * N) + Math.max(a, b);
  for (const [w, way] of ways.entries()) {
    yield;
    const ends = [new Vec3d(...way.from), new Vec3d(...way.to)] as const;
    const town = ends.map(townAt);
    // What the host names stands somewhere round its place and says where; a town stands where it is.
    const [first, last] = ends.map((d, e) => {
      const c = cells.of(d);
      return town[e]! >= 0 ? c : settle(c);
    });
    if (first === last) continue;
    const path = yield* search(first!, last!);
    if (!path) continue;
    found.push({ w, town, path });
    for (const c of path) used.add(c);
    for (let i = 1; i < path.length; i++) {
      const e = step(path[i - 1]!, path[i]!);
      if (!owner.has(e)) owner.set(e, w);
    }
  }
  /** The stretches of its path that are a way's own, as the first and the last index of each. */
  const runsOf = ({ w, path }: (typeof found)[0]): [number, number][] => {
    const runs: [number, number][] = [];
    for (let i = 1; i < path.length; i++) {
      if (owner.get(step(path[i - 1]!, path[i]!)) !== w) continue;
      const last = runs.at(-1);
      if (last?.[1] === i - 1) last[1] = i;
      else runs.push([i - 1, i]);
    }
    return runs;
  };
  // Where a way joins another one or leaves it, both have an anchor.
  const meets = new Set<number>();
  for (const f of found)
    for (const [a, b] of runsOf(f)) {
      if (a > 0) meets.add(f.path[a]!);
      if (b < f.path.length - 1) meets.add(f.path[b]!);
    }

  const out: OldWayPiece[] = [];
  for (const f of found) {
    yield;
    const { w, town, path } = f;
    const s = [0];
    for (let i = 1; i < path.length; i++) s.push(s[i - 1]! + gap(path[i - 1]!, path[i]!));
    /** Cuts from index `a` to `b` in as many even pieces as fit, each cut moved to the best cell near it. */
    const cuts = (a: number, b: number): number[] => {
      const long = s[b]! - s[a]!;
      const n = Math.max(1, Math.round(long / T.piece));
      const at = [a];
      for (let k = 1; k < n; k++) {
        const want = s[a]! + (k * long) / n;
        let best = -1;
        let least = Infinity;
        for (let i = at.at(-1)! + 1; i < b; i++) {
          const off = Math.abs(s[i]! - want);
          if (off > T.pick) continue;
          const v = cost(path[i]!) + off / T.pick;
          if (v < least) [best, least] = [i, v];
        }
        if (best > 0) at.push(best);
      }
      return [...at, b];
    };
    /** Where the way is at index `i`: an end at a settlement is the settlement's edge toward `next`. */
    const anchor = (i: number, next: number): Readonly<Vec3d> => {
      const own = i === 0 ? town[0]! : i === path.length - 1 ? town[1]! : -1;
      if (own < 0) return cells.center(path[i]!);
      const { at: middle } = towns[own]!;
      const to = cells.center(path[next]!);
      const long = middle.distanceTo(to) * radius;
      const share = Math.min(0.45, edgeToward(graph, own, to, radius) / long);
      return middle
        .clone()
        .scale(1 - share)
        .addScaled(to, share)
        .normalize();
    };
    const { ends } = ways[w]!;
    let piece = 0;
    for (const [from, to] of runsOf(f)) {
      const stops = [from];
      for (let i = from + 1; i < to; i++) if (meets.has(path[i]!)) stops.push(i);
      stops.push(to);
      const at = stops.slice(1).flatMap((b, k) => cuts(stops[k]!, b).slice(k === 0 ? 0 : 1));
      for (let k = 1; k < at.length; k++) {
        const [i, j] = [at[k - 1]!, at[k]!];
        const [a, b] = [anchor(i, j), anchor(j, i)];
        const id = out.length;
        out.push({
          task: {
            id,
            network: NETWORK.Old,
            line: id,
            anchors: Float64Array.of(a.x, a.y, a.z, b.x, b.y, b.z),
            cls: 'track',
            fallback: [],
          },
          way: w,
          piece: piece++,
          ends: [
            i === 0 && town[0]! < 0 ? ends[0] : null,
            j === path.length - 1 && town[1]! < 0 ? ends[1] : null,
          ],
        });
      }
    }
  }
  return out;
}

/** `findOldWays` in one go. */
export function oldWayPieces(...of: Parameters<typeof findOldWays>): OldWayPiece[] {
  const run = findOldWays(...of);
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

/** `findOldWays` on the page's thread, a few milliseconds at a time between the frames. */
export async function oldWaysBetweenFrames(
  ...of: Parameters<typeof findOldWays>
): Promise<OldWayPiece[]> {
  const run = findOldWays(...of);
  for (;;) {
    const until = performance.now() + OLD_WAYS.sliceMs;
    while (performance.now() < until) {
      const step = run.next();
      if (step.done) return step.value;
    }
    await new Promise((next) => setTimeout(next, OLD_WAYS.restMs));
  }
}

/**
 * Where the host put what stands at an end (a unit direction), asked with the way's other anchor
 * there: a town has several gates. Null where it stands nowhere: the way ends at its anchor.
 */
export type EndAt = (key: string, toward: Readonly<Vec3d>) => Promise<Readonly<Vec3d> | null>;

/** A piece's task with its ends where the host has put them. */
export async function placedPiece(p: OldWayPiece, endAt: EndAt): Promise<LinkTask> {
  const anchors = p.task.anchors.slice();
  const last = anchors.length - 3;
  for (const e of [0, 1] as const) {
    const key = p.ends[e];
    if (key === null) continue;
    const [own, other] = e === 0 ? [0, 3] : [last, last - 3];
    const toward = new Vec3d(
      p.task.anchors[other]!,
      p.task.anchors[other + 1]!,
      p.task.anchors[other + 2]!,
    );
    const d = await endAt(key, toward);
    if (d) anchors.set([d.x, d.y, d.z], own);
  }
  return { ...p.task, anchors };
}
