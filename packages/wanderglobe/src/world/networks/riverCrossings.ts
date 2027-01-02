/**
 * Rivers in the alignment tier: the rendered rivers' segments
 * under a task's tiles, sent to its worker, projected into each piece's plane
 * for the router, and the crossings a link makes, from which its bridges come.
 *
 * - **Cost.** A move that crosses a river pays a bridge: `base` plus
 *   `perMeter` × the span, which is the river's width over the sine of the
 *   crossing angle (at most four widths) plus the abutments. Square crossings
 *   of narrow reaches are cheapest, so roads seek them out; a road never runs
 *   along inside a channel (nodes there cost as much as open water).
 * - **Records.** After a link is assembled, each crossing its routed pieces
 *   made is found again on the final plan: where, at what angle, how wide, and
 *   the deck's elevation, the water surface plus a clearance by class or the
 *   banks' height, whichever is higher; over the drawn ground the water is held
 *   to the drawn bed under the span (WP-2.111, D-666).
 * - **Banks.** A road beside a river it does not cross keeps its bed off the bank and its design
 *   over the water, by the nearest water's edge (`PlaneRivers.nearest`, `banks.ts`, WP-2.296).
 */
import * as exact from '../../core/exact';
import { Vec3d } from '../../core/vec3d';
import { tileKeyString } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import type { RiverIndex } from '../riverIndex';
import { NO_SURFACE, RIVER_SEGMENT_FIELDS } from '../riverIndex';
import type { gnomonic } from './pieces';
import type { ClassKey } from './link';

/**
 * Values per river segment sent to a worker, the index's own: a.xyz, b.xyz, widthA, widthB, surfaceA,
 * surfaceB, and the surface stepped into pools and falls, which is the one drawn, at a and b.
 */
export const TASK_RIVER_FIELDS = 12;

export interface TaskRivers {
  /** River index segment ids. */
  ids: Int32Array;
  data: Float64Array;
}

export const CROSSING_TUNING = {
  /** Cost of any bridge (as meters of road), and per meter of span. */
  base: 400,
  perMeter: 30,
  /** Span beyond the water: abutments either side (m). */
  abutments: 10,
  /** The span counted for an oblique crossing is at most this many widths. */
  maxSkew: 4,
  /** Bucket size of the plane index (m). */
  cell: 250,
  /**
   * Over the drawn ground, a crossing's water stands at most this far (m) over the drawn bed
   * plus the carved channel's depth (`crossingDeck`, WP-2.111, D-666).
   */
  waterSlack: 1,
  /** Height of the deck over the water by class (m). */
  clearance: {
    main: 5,
    local: 4.5,
    mountainRoad: 3.5,
    track: 2.5,
    footpath: 1.5,
    trail: 1,
  },
  /**
   * The paths' crossings (WP-2.6, P-016): a footpath wades a stream up to
   * `fordWidth` m wide on stepping stones and crosses a wider one on a
   * footbridge, which costs `pathBase` plus `pathPerMeter` of span; a trail
   * wades anything. A track fords and bridges as a footpath does (D-1220).
   * A wading crossing still prefers the square, narrow
   * reaches a bridge does (`wadePerMeter` of span), so paths cross where the
   * water is easy, not where the line happens to run.
   */
  fordWidth: 24,
  pathBase: 120,
  pathPerMeter: 12,
  wadePerMeter: 3,
};

/** How far beyond a tile its rivers are looked for (m). */
const RIVER_REACH = 500;

/**
 * The river segments within reach of a task's tiles, for its worker. The tiles' own lists are
 * looked up once and kept, since neighboring links share tiles (WP-2.174a): `forTile` gives the
 * global rivers alone, whose numbers never change, whichever small streams the water plan has
 * built or let go meanwhile. The records are read from the index at every call, for its storage
 * moves as it grows.
 */
export class TaskRiverLookup {
  private readonly byTile = new Map<string, Int32Array>();

  constructor(
    private readonly index: RiverIndex,
    private readonly radius: number,
  ) {}

  /** Tiles looked up so far. */
  get tiles(): number {
    return this.byTile.size;
  }

  private tile(k: TileKey): Int32Array {
    const name = tileKeyString(k);
    let ids = this.byTile.get(name);
    if (!ids) {
      ids = Int32Array.from(this.index.forTile(k, RIVER_REACH, this.radius));
      this.byTile.set(name, ids);
    }
    return ids;
  }

  of(keys: readonly TileKey[]): TaskRivers {
    const lists = keys.map((k) => this.tile(k));
    const all = new Int32Array(lists.reduce((n, l) => n + l.length, 0));
    let n = 0;
    for (const l of lists) {
      all.set(l, n);
      n += l.length;
    }
    all.sort();
    // Neighboring tiles hold some of the same segments: each once.
    n = 0;
    for (let i = 0; i < all.length; i++) if (i === 0 || all[i] !== all[i - 1]) all[n++] = all[i]!;
    const sorted = all.slice(0, n);
    const data = new Float64Array(sorted.length * TASK_RIVER_FIELDS);
    const src = this.index.segments.data;
    sorted.forEach((s, i) => {
      for (let f = 0; f < TASK_RIVER_FIELDS; f++)
        data[i * TASK_RIVER_FIELDS + f] = src[s * RIVER_SEGMENT_FIELDS + f]!;
    });
    return { ids: sorted, data };
  }
}

/** The river segments within reach of `keys`, looked up for one task alone. */
export function taskRivers(
  index: RiverIndex,
  keys: readonly TileKey[],
  radius: number,
): TaskRivers {
  return new TaskRiverLookup(index, radius).of(keys);
}

export interface PlaneCrossing {
  /** Index into the task's rivers. */
  river: number;
  /** Where along the move (0..1) and along the river segment (0..1). */
  t: number;
  u: number;
  /** River width there (m) and |sin| of the crossing angle. */
  width: number;
  sin: number;
  /** The span a bridge needs (m). */
  span: number;
}

/** The river whose edge lies nearest a point of the plane. */
export interface PlaneBank {
  /** Index into the task's rivers, and where along that segment (0..1). */
  river: number;
  u: number;
  /** The river's width there (m), and the meters from the water's edge, negative in the channel. */
  width: number;
  edge: number;
  /** The unit direction from the channel's middle to the point. */
  x: number;
  y: number;
}

/** A task's rivers in one piece's gnomonic plane, bucketed for the router. */
export class PlaneRivers {
  private readonly ax: Float64Array;
  private readonly ay: Float64Array;
  private readonly bx: Float64Array;
  private readonly by: Float64Array;
  private readonly buckets = new Map<number, number[]>();

  constructor(
    readonly rivers: TaskRivers,
    frame: ReturnType<typeof gnomonic>,
    center: Readonly<Vec3d>,
    reachM: number,
    radius: number,
  ) {
    const n = rivers.ids.length;
    this.ax = new Float64Array(n);
    this.ay = new Float64Array(n);
    this.bx = new Float64Array(n);
    this.by = new Float64Array(n);
    const d = rivers.data;
    const a = new Vec3d();
    const b = new Vec3d();
    const near = exact.cos(reachM / radius);
    const C = CROSSING_TUNING.cell;
    for (let i = 0; i < n; i++) {
      const o = i * TASK_RIVER_FIELDS;
      a.set(d[o]!, d[o + 1]!, d[o + 2]!);
      b.set(d[o + 3]!, d[o + 4]!, d[o + 5]!);
      if (a.dot(center) < near && b.dot(center) < near) continue;
      [this.ax[i], this.ay[i]] = frame.toPlane(a);
      [this.bx[i], this.by[i]] = frame.toPlane(b);
      const w = 0.5 * Math.max(d[o + 6]!, d[o + 7]!) + C;
      const x0 = Math.floor((Math.min(this.ax[i]!, this.bx[i]!) - w) / C);
      const x1 = Math.floor((Math.max(this.ax[i]!, this.bx[i]!) + w) / C);
      const y0 = Math.floor((Math.min(this.ay[i]!, this.by[i]!) - w) / C);
      const y1 = Math.floor((Math.max(this.ay[i]!, this.by[i]!) + w) / C);
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const key = x * 73856093 + y * 19349663;
          let l = this.buckets.get(key);
          if (!l) this.buckets.set(key, (l = []));
          l.push(i);
        }
    }
  }

  private cellOf(x: number, y: number): number[] | undefined {
    const C = CROSSING_TUNING.cell;
    return this.buckets.get(Math.floor(x / C) * 73856093 + Math.floor(y / C) * 19349663);
  }

  get empty(): boolean {
    return this.buckets.size === 0;
  }

  /** Whether (x, y) lies in a channel. */
  inside(x: number, y: number): boolean {
    const l = this.cellOf(x, y);
    if (!l) return false;
    const d = this.rivers.data;
    for (const i of l) {
      const ex = this.bx[i]! - this.ax[i]!;
      const ey = this.by[i]! - this.ay[i]!;
      const L2 = ex * ex + ey * ey;
      const u =
        L2 > 0
          ? Math.min(1, Math.max(0, ((x - this.ax[i]!) * ex + (y - this.ay[i]!) * ey) / L2))
          : 0;
      const w =
        d[i * TASK_RIVER_FIELDS + 6]! +
        (d[i * TASK_RIVER_FIELDS + 7]! - d[i * TASK_RIVER_FIELDS + 6]!) * u;
      if (exact.hypot(x - this.ax[i]! - u * ex, y - this.ay[i]! - u * ey) < 0.5 * w) return true;
    }
    return false;
  }

  /**
   * The river with a surface whose edge lies nearest (x, y), or null with none in the point's bucket:
   * every river within `CROSSING_TUNING.cell` m of the point is.
   */
  nearest(x: number, y: number): PlaneBank | null {
    const l = this.cellOf(x, y);
    if (!l) return null;
    const d = this.rivers.data;
    let best: PlaneBank | null = null;
    for (const i of l) {
      const o = i * TASK_RIVER_FIELDS;
      if (d[o + 8]! >= NO_SURFACE || d[o + 9]! >= NO_SURFACE) continue;
      const ex = this.bx[i]! - this.ax[i]!;
      const ey = this.by[i]! - this.ay[i]!;
      const px = x - this.ax[i]!;
      const py = y - this.ay[i]!;
      const l2 = ex * ex + ey * ey;
      const u = l2 > 0 ? Math.min(1, Math.max(0, (px * ex + py * ey) / l2)) : 0;
      const ox = px - u * ex;
      const oy = py - u * ey;
      const off = Math.sqrt(ox * ox + oy * oy);
      const width = d[o + 6]! + (d[o + 7]! - d[o + 6]!) * u;
      const edge = off - 0.5 * width;
      if (best && edge >= best.edge) continue;
      best = { river: i, u, width, edge, x: off > 0 ? ox / off : 0, y: off > 0 ? oy / off : 0 };
    }
    return best;
  }

  /** The first river the move from (x0, y0) to (x1, y1) crosses, or null. */
  crossing(x0: number, y0: number, x1: number, y1: number): PlaneCrossing | null {
    const l0 = this.cellOf(x0, y0);
    const l1 = this.cellOf(x1, y1);
    if (!l0 && !l1) return null;
    let best: PlaneCrossing | null = null;
    const mx = x1 - x0;
    const my = y1 - y0;
    const d = this.rivers.data;
    for (const list of l0 === l1 ? [l0] : [l0, l1]) {
      if (!list) continue;
      for (const i of list) {
        const ex = this.bx[i]! - this.ax[i]!;
        const ey = this.by[i]! - this.ay[i]!;
        const den = mx * ey - my * ex;
        if (den === 0) continue;
        const qx = this.ax[i]! - x0;
        const qy = this.ay[i]! - y0;
        const t = (qx * ey - qy * ex) / den;
        const u = (qx * my - qy * mx) / den;
        if (t < 0 || t > 1 || u < 0 || u > 1) continue;
        if (best && t >= best.t) continue;
        const o = i * TASK_RIVER_FIELDS;
        const width = d[o + 6]! + (d[o + 7]! - d[o + 6]!) * u;
        const sin = Math.abs(den) / (exact.hypot(mx, my) * exact.hypot(ex, ey));
        best = { river: i, t, u, width, sin, span: spanOf(width, sin) };
      }
    }
    return best;
  }
}

/** The span a bridge needs over a river `width` m wide crossed at |sin| `sin` (m). */
export function spanOf(width: number, sin: number): number {
  const T = CROSSING_TUNING;
  return width / Math.max(sin, 1 / T.maxSkew) + 2 * T.abutments;
}

/** The cost of crossing (as meters of route), by the class crossing. */
export function crossingCost(cls: ClassKey, c: PlaneCrossing): number {
  const T = CROSSING_TUNING;
  if (cls === 'footpath' || cls === 'track') {
    // Stepping stones over a narrow stream, a footbridge over a wide one.
    return c.width <= T.fordWidth
      ? T.wadePerMeter * c.span + 30
      : T.pathBase + T.pathPerMeter * c.span;
  }
  if (cls === 'trail') return T.wadePerMeter * c.span + 15;
  return T.base + T.perMeter * c.span;
}

/** The water surface of task river `i` at `u` along it (m), or null where it has none. */
export function riverSurface(rivers: TaskRivers, i: number, u: number): number | null {
  const o = i * TASK_RIVER_FIELDS;
  const a = rivers.data[o + 8]!;
  const b = rivers.data[o + 9]!;
  if (a >= NO_SURFACE || b >= NO_SURFACE) return null;
  return a + (b - a) * u;
}

/** The level task river `i`'s water is drawn at, at `u` along it (m): its surface in pools and falls. */
export function drawnSurface(rivers: TaskRivers, i: number, u: number): number {
  const o = i * TASK_RIVER_FIELDS;
  const a = rivers.data[o + 10]!;
  return a + (rivers.data[o + 11]! - a) * u;
}
