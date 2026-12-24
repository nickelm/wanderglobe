/**
 * The refined way (WP-2.123): a way over the field's cells walked again over the drawn ground, read
 * every 4 m in a corridor round it. Here the limits are closed: a place steeper than the stand
 * limit, water too deep and a climb over the limit are no way. What comes out is the line to walk,
 * its length, its climb and its time; or how far it came, and the cell it could not pass, which
 * `route.ts` closes for the next search.
 *
 * The ground is read as the search asks for it, so an easy way costs little and a refused one the
 * whole corridor.
 */
import * as exact from '../../core/exact';
import { MinHeap } from '../../core/heap';
import { Vec3d } from '../../core/vec3d';
import { MOVES } from '../networks/router';
import { WALK_FIELD, WalkField } from './field';
import type { WalkFieldData, WalkLink } from './field';
import { newWalkSample, sampleWalk } from './fill';
import type { WalkGround } from './fill';
import { blockedTime, gradeTime, linkTime } from './way';
import type { CellWay, WalkGait, WayBlock } from './way';

export const REFINE = {
  /** The corridor: cells to either side of the way. */
  reach: 2,
  /** Where the way ends short, the corridor is this wide about the place, at most so often. */
  wide: 10,
  detours: 8,
  /** What of the way is left as it is once a stretch goes on: all but the last so many cells. */
  back: 24,
  /** How far from a place asked for the refined line may end (m). */
  end: 40,
  /** A turn this small (m off the straight line) is left out of the line. */
  slack: 0.5,
  /**
   * Moves steeper than this share of the climb limit are read again every `probe` m, as a body
   * reads the rise ahead of it; none of these may take more than `spare` of the limit.
   */
  look: 0.5,
  probe: 0.6,
  spare: 0.95,
  /** Cells kept between two tries (about 500 bytes each). */
  kept: 60_000,
} as const;

/** A way as it is walked: unit directions and heights, with what it takes. */
export interface WalkLine {
  points: Float64Array;
  heights: Float32Array;
  /** Along the ground (m), the rises summed (m) and the time (s). */
  length: number;
  climb: number;
  time: number;
}

export interface RefinedWay {
  line: WalkLine;
  /** Whether it goes all the way. */
  done: boolean;
  reason: WayBlock | null;
  /** The cells it could not pass, to close. */
  stuck: number[];
  /** Places read on the drawn ground. */
  reads: number;
}

const F = WALK_FIELD.cell / WALK_FIELD.fine;
const FF = F * F;

/** What was read of a cell's sixteen places. */
interface Known {
  /** State, height and slowness of each, state 0 for not read. */
  places: Float32Array;
  /** Per place, a bit for each of `MOVES`: whether its climb was looked at, and whether it holds. */
  looked: Uint16Array;
  holds: Uint16Array;
}

/** What was read of some cells, kept from one try to the next. */
export class WalkMemory {
  private readonly cells = new Map<string, Known>();

  of(i: number, j: number): Known {
    const key = `${i},${j}`;
    let got = this.cells.get(key);
    if (!got) {
      // A new way elsewhere: what was kept is of no more use.
      if (this.cells.size >= REFINE.kept) this.cells.clear();
      got = {
        places: new Float32Array(FF * 3),
        looked: new Uint16Array(FF),
        holds: new Uint16Array(FF),
      };
      this.cells.set(key, got);
    }
    return got;
  }
}

/** Walks the cells of `way` again on `ground`, from `from` to `to` (unit directions). */
export function refineWay(
  ground: WalkGround,
  data: WalkFieldData,
  way: Pick<CellWay, 'cells' | 'links'>,
  gait: WalkGait,
  from: Readonly<Vec3d>,
  to: Readonly<Vec3d>,
  memory: WalkMemory = new WalkMemory(),
): RefinedWay {
  const field = new WalkField(data);
  const out = new LineMaker(gait);
  let reads = 0;
  let start = field.frame.toPlane(from.x, from.y, from.z);
  let a = 0;
  const { cells, links } = way;
  for (let b = 0; b < cells.length; b++) {
    const link = b < links.length ? links[b]! : -1;
    if (b < cells.length - 1 && link < 0) continue;
    // The stretch on the ground from cell a to cell b, then the link.
    const last = b === cells.length - 1;
    const l = last ? null : data.links[link]!;
    const forward = l !== null && l.a === cells[b]!;
    const goal: [number, number] = last
      ? field.frame.toPlane(to.x, to.y, to.z)
      : linkEnd(field, l!, forward);
    const got = stretch(ground, field, cells.subarray(a, b + 1), gait, start, goal, memory);
    reads += got.reads;
    out.add(field, got);
    if (!got.done)
      return { line: out.line(), done: false, reason: got.reason, stuck: got.stuck, reads };
    if (l) {
      out.link(l, forward);
      start = linkEnd(field, l, !forward);
      a = b + 1;
    }
  }
  return { line: out.line(), done: true, reason: null, stuck: [], reads };
}

function linkEnd(field: WalkField, l: WalkLink, first: boolean): [number, number] {
  const o = first ? 0 : l.points.length - 3;
  return field.frame.toPlane(l.points[o]!, l.points[o + 1]!, l.points[o + 2]!);
}

interface Stretch {
  /** Places in the plane (m) with their heights, x, y, z each. */
  places: number[];
  time: number;
  done: boolean;
  reason: WayBlock | null;
  stuck: number[];
  /** How far along the stretch's cells it came, −1 where it did not begin. */
  at: number;
  /** Per place, the stretch's cell nearest it and the time to it (s). */
  along: number[];
  times: number[];
  reads: number;
}

/**
 * One stretch: over the corridor, and where that ends short over a wider one round the place,
 * again and again while that brings it on. What lies well behind such a place is kept as it is.
 */
function stretch(
  ground: WalkGround,
  field: WalkField,
  cells: Int32Array,
  gait: WalkGait,
  start: readonly [number, number],
  goal: readonly [number, number],
  memory: WalkMemory,
): Stretch {
  const wide: number[] = [];
  const places: number[] = [];
  let from = start;
  let base = 0;
  let time = 0;
  let reads = 0;
  for (;;) {
    const got = corridor(
      ground,
      field,
      cells.subarray(base),
      gait,
      from,
      goal,
      memory,
      wide.map((k) => k - base),
    );
    reads += got.reads;
    const at = got.at + base;
    if (got.done || got.at < 0 || wide.includes(at) || wide.length >= REFINE.detours) {
      for (const v of got.places) places.push(v);
      return { ...got, places, time: time + got.time, at, reads };
    }
    wide.push(at);
    // The last place at least `back` cells behind.
    let k = got.along.length - 1;
    while (k > 0 && got.along[k]! > got.at - REFINE.back) k--;
    if (k > 0) {
      for (let i = 0; i < k * 3; i++) places.push(got.places[i]!);
      time += got.times[k]!;
      from = [got.places[k * 3]!, got.places[k * 3 + 1]!];
      base += got.along[k]!;
    }
  }
}

/** A* over the corridor of one stretch, `wide` the places of the way where it is wider. */
function corridor(
  ground: WalkGround,
  field: WalkField,
  cells: Int32Array,
  gait: WalkGait,
  start: readonly [number, number],
  goal: readonly [number, number],
  memory: WalkMemory,
  wide: readonly number[],
): Stretch {
  const f = field.data;
  const { limits, radius } = f;
  const fine = WALK_FIELD.fine;
  // The corridor's cells, and how far along the way each lies.
  const slotOf = new Map<number, number>();
  const slotCell: number[] = [];
  const along: number[] = [];
  // A cell counts for the place of the way nearest it.
  const off: number[] = [];
  cells.forEach((c, k) => {
    const i0 = c % f.w;
    const j0 = Math.floor(c / f.w);
    let reach: number = REFINE.reach;
    for (const at of wide) if (Math.abs(at - k) <= REFINE.wide / 2) reach = REFINE.wide;
    for (let dj = -reach; dj <= reach; dj++)
      for (let di = -reach; di <= reach; di++) {
        const i = i0 + di;
        const j = j0 + dj;
        if (i < 0 || j < 0 || i >= f.w || j >= f.h) continue;
        const n = j * f.w + i;
        const far = exact.hypot(di, dj);
        const sl = slotOf.get(n);
        if (sl !== undefined) {
          if (far <= off[sl]!) {
            off[sl] = far;
            along[sl] = k;
          }
          continue;
        }
        slotOf.set(n, slotCell.length);
        slotCell.push(n);
        along.push(k);
        off.push(far);
      }
  });
  const N = slotCell.length * FF;
  const height = new Float32Array(N).fill(NaN);
  /** 0 not read, 1 open, 2 a body slides, 3 too deep, 4 all blocked, 5 not known. */
  const state = new Uint8Array(N);
  const slow = new Float32Array(N);
  const g = new Float32Array(N).fill(Infinity);
  const back = new Int32Array(N).fill(-1);
  const done = new Uint8Array(N);
  let reads = 0;
  const s = newWalkSample();
  const p: [number, number, number] = [0, 0, 0];
  const d = new Vec3d();
  // A node's place in the lattice of fine cells.
  const nodeX = (n: number) => (slotCell[Math.floor(n / FF)]! % f.w) * F + ((n % FF) % F);
  const nodeY = (n: number) =>
    Math.floor(slotCell[Math.floor(n / FF)]! / f.w) * F + Math.floor((n % FF) / F);
  const planeX = (ix: number) => (f.ox * F + ix + 0.5) * fine;
  const planeY = (iy: number) => (f.oy * F + iy + 0.5) * fine;
  const nodeAt = (ix: number, iy: number): number => {
    if (ix < 0 || iy < 0 || ix >= f.w * F || iy >= f.h * F) return -1;
    const sl = slotOf.get(Math.floor(iy / F) * f.w + Math.floor(ix / F));
    return sl === undefined ? -1 : sl * FF + (iy % F) * F + (ix % F);
  };
  const read = (n: number): number => {
    if (state[n] !== 0) return state[n]!;
    const c = slotCell[Math.floor(n / FF)]!;
    const kept = memory.of(f.ox + (c % f.w), f.oy + Math.floor(c / f.w)).places;
    const m = (n % FF) * 3;
    if (kept[m] !== 0) {
      height[n] = kept[m + 1]!;
      slow[n] = kept[m + 2]!;
      return (state[n] = kept[m]!);
    }
    reads++;
    field.frame.toSphere(planeX(nodeX(n)), planeY(nodeY(n)), p);
    d.set(p[0], p[1], p[2]);
    sampleWalk(ground, d, radius, limits.footprint, s);
    height[n] = s.height;
    const share = ground.blocked?.(d) ?? 0;
    const deep = s.depth > limits.wade;
    slow[n] =
      blockedTime(Math.min(0.9, share)) * (deep ? gait.speed / Math.max(1e-6, gait.swim) : 1);
    state[n] = Number.isNaN(s.slope)
      ? 5
      : deep
        ? gait.swim > 0
          ? 1
          : 3
        : s.slope > limits.stand
          ? 2
          : share >= 1
            ? 4
            : 1;
    // Ground a tile was missing for may be there the next time.
    if (state[n] !== 5) {
      kept[m] = state[n]!;
      kept[m + 1] = height[n]!;
      kept[m + 2] = slow[n]!;
    }
    return state[n]!;
  };
  /** Whether steep move `m` climbs no steeper on its way: a body reads the rise just ahead of it. */
  const steady = (from: number, ix: number, iy: number, m: number, run: number): boolean => {
    const c = slotCell[Math.floor(from / FF)]!;
    const kept = memory.of(f.ox + (c % f.w), f.oy + Math.floor(c / f.w));
    const at = from % FF;
    if ((kept.looked[at]! & (1 << m)) === 0) {
      kept.looked[at]! |= 1 << m;
      if (climbs(height[from]!, ix, iy, MOVES[m]![0], MOVES[m]![1], run)) kept.holds[at]! |= 1 << m;
    }
    return (kept.holds[at]! & (1 << m)) !== 0;
  };
  const climbs = (z: number, ix: number, iy: number, mx: number, my: number, run: number) => {
    const n = Math.round(run / REFINE.probe);
    const rise = (REFINE.spare * limits.climb * run) / n;
    let last = z;
    for (let i = 1; i <= n; i++) {
      field.frame.toSphere(planeX(ix + (mx * i) / n), planeY(iy + (my * i) / n), p);
      const h = ground.height(d.set(p[0], p[1], p[2])) ?? Infinity;
      if (h - last > rise) return false;
      last = h;
    }
    return true;
  };
  /** The open node nearest a place, within `REFINE.end`. */
  const nearest = (q: readonly [number, number]): number => {
    const ix = Math.floor(q[0] / fine) - f.ox * F;
    const iy = Math.floor(q[1] / fine) - f.oy * F;
    const m = Math.ceil(REFINE.end / fine);
    for (let r = 0; r <= m; r++) {
      let best = -1;
      let bestAt = Infinity;
      for (let dy = -r; dy <= r; dy++)
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
          const n = nodeAt(ix + dx, iy + dy);
          const at = exact.hypot(dx, dy);
          if (n < 0 || at >= bestAt || read(n) !== 1) continue;
          best = n;
          bestAt = at;
        }
      if (best >= 0) return best;
    }
    return -1;
  };
  const line = (nodes: number[]) => ({
    places: nodes.flatMap((n) => [planeX(nodeX(n)), planeY(nodeY(n)), height[n]!]),
    along: nodes.map((n) => along[Math.floor(n / FF)]!),
    times: nodes.map((n) => g[n]!),
    time: nodes.length > 0 ? g[nodes[nodes.length - 1]!]! : 0,
  });
  const fail = (k: number, reason: WayBlock, nodes: number[]): Stretch => {
    // The corridor's cells just past where it came that it did not get into, and those it found shut.
    const stuck: number[] = [];
    slotCell.forEach((c, sl) => {
      let open = 0;
      let seen = 0;
      let into = false;
      for (let n = sl * FF; n < (sl + 1) * FF; n++) {
        if (state[n] !== 0) seen++;
        if (state[n] === 1) open++;
        into ||= done[n] === 1;
      }
      const next = along[sl]! >= k && along[sl]! < k + 3;
      if (!into && (next || (seen >= FF / 2 && open * 4 < seen))) stuck.push(c);
    });
    return { ...line(nodes), done: false, reason, stuck, at: k - 1, reads };
  };
  const why = (st: number): WayBlock =>
    st === 3 ? 'water' : st === 4 ? 'obstacle' : st === 5 ? 'outside' : 'slope';
  const a = nearest(start);
  if (a < 0) return fail(0, why(read(Math.max(0, nodeAt(...lattice(f, start))))), []);
  const b = nearest(goal);
  const target = b >= 0 ? b : a;
  const gx = nodeX(target);
  const gy = nodeY(target);
  const least = gait.least ?? 0.4;
  const best = Math.max(gait.speed, gait.swim);
  const left = (ix: number, iy: number) => (exact.hypot(ix - gx, iy - gy) * fine) / best;
  const open = new MinHeap(1 << 10);
  g[a] = 0;
  open.push(b >= 0 ? left(nodeX(a), nodeY(a)) : 0, a);
  let far = a;
  let farAt = -1;
  let farNear = Infinity;
  let found = false;
  while (open.size > 0) {
    const n = open.pop();
    if (done[n]) continue;
    done[n] = 1;
    const k = along[Math.floor(n / FF)]!;
    const ix = nodeX(n);
    const iy = nodeY(n);
    const near = exact.hypot(ix - gx, iy - gy);
    if (k > farAt || (k === farAt && near < farNear)) {
      farAt = k;
      farNear = near;
      far = n;
    }
    if (n === b) {
      found = true;
      break;
    }
    const z = height[n]!;
    for (let m = 0; m < MOVES.length; m++) {
      const [mx, my] = MOVES[m]!;
      const q = nodeAt(ix + mx, iy + my);
      if (q < 0 || done[q] || read(q) !== 1) continue;
      const run = exact.hypot(mx, my) * fine;
      const grade = (height[q]! - z) / run;
      if (grade > limits.climb || grade < -limits.stand) continue;
      if (Math.abs(mx) + Math.abs(my) > 1) {
        // Both places beside the move are open too, and no step up to them stands in the way.
        const long = Math.abs(mx) + Math.abs(my) > 2;
        const u = nodeAt(
          ix + (long ? Math.trunc(mx / 2) : mx),
          iy + (long ? Math.trunc(my / 2) : 0),
        );
        const v = nodeAt(
          ix + (long ? mx - Math.trunc(mx / 2) : 0),
          iy + (long ? my - Math.trunc(my / 2) : my),
        );
        if (u < 0 || v < 0 || read(u) !== 1 || read(v) !== 1) continue;
        const mid = 0.5 * (height[u]! + height[v]!);
        if (Math.max((mid - z) / (run / 2), (height[q]! - mid) / (run / 2)) > limits.climb)
          continue;
      }
      const t = (run * gradeTime(grade, least) * 0.5 * (slow[n]! + slow[q]!)) / gait.speed;
      const ng = g[n]! + t;
      if (ng >= g[q]!) continue;
      if (grade > REFINE.look * limits.climb && !steady(n, ix, iy, m, run)) continue;
      g[q] = ng;
      back[q] = n;
      open.push(ng + (b >= 0 ? left(ix + mx, iy + my) : 0), q);
    }
  }
  const end = found ? b : far;
  const nodes: number[] = [];
  for (let n = end; n >= 0; n = back[n]!) nodes.push(n);
  nodes.reverse();
  if (found) return { ...line(nodes), done: true, reason: null, stuck: [], at: 0, reads };
  // What closed the corridor: the most of the places about where it came to.
  const tally = [0, 0, 0, 0, 0, 0];
  for (let dy = -4; dy <= 4; dy++)
    for (let dx = -4; dx <= 4; dx++) {
      const n = nodeAt(nodeX(far) + dx, nodeY(far) + dy);
      if (n >= 0) tally[state[n]!]!++;
    }
  let worst = 2;
  for (const st of [3, 4, 5]) if (tally[st]! > tally[worst]!) worst = st;
  return fail(farAt + 1, why(worst), nodes);
}

const lattice = (f: WalkFieldData, q: readonly [number, number]): [number, number] => [
  Math.floor(q[0] / WALK_FIELD.fine) - f.ox * F,
  Math.floor(q[1] / WALK_FIELD.fine) - f.oy * F,
];

/** Gathers the stretches and links into one line. */
class LineMaker {
  private readonly points: number[] = [];
  private readonly heights: number[] = [];
  private length = 0;
  private climb = 0;
  private time = 0;

  constructor(private readonly gait: WalkGait) {}

  add(field: WalkField, s: Stretch): void {
    const P = s.places;
    this.time += s.time;
    const p: [number, number, number] = [0, 0, 0];
    let kept = -1;
    for (let i = 0; i < P.length; i += 3) {
      if (i > 0) {
        this.length += exact.hypot(P[i]! - P[i - 3]!, P[i + 1]! - P[i - 2]!);
        this.climb += Math.max(0, P[i + 2]! - P[i - 1]!);
      }
      // A place on the straight line between the last kept and the next adds nothing.
      if (i > 0 && i + 3 < P.length && straight(P, kept, i)) continue;
      kept = i;
      field.frame.toSphere(P[i]!, P[i + 1]!, p);
      this.points.push(...p);
      this.heights.push(P[i + 2]!);
    }
  }

  link(l: WalkLink, forward: boolean): void {
    const n = l.heights.length;
    for (let k = 0; k < n; k++) {
      const i = forward ? k : n - 1 - k;
      this.points.push(l.points[i * 3]!, l.points[i * 3 + 1]!, l.points[i * 3 + 2]!);
      this.heights.push(l.heights[i]!);
    }
    this.length += l.length;
    this.climb += forward ? l.up : l.down;
    this.time += linkTime(l, forward, this.gait);
  }

  line(): WalkLine {
    return {
      points: Float64Array.from(this.points),
      heights: Float32Array.from(this.heights),
      length: this.length,
      climb: this.climb,
      time: this.time,
    };
  }
}

/** Whether place `i` lies on the line from place `a` to the one after `i`, in plan and in height. */
function straight(P: readonly number[], a: number, i: number): boolean {
  const ux = P[i + 3]! - P[a]!;
  const uy = P[i + 4]! - P[a + 1]!;
  const run = exact.hypot(ux, uy);
  if (run === 0 || i - a > 3 * 6) return false;
  const vx = P[i]! - P[a]!;
  const vy = P[i + 1]! - P[a + 1]!;
  const t = (vx * ux + vy * uy) / (run * run);
  const off = Math.abs(vx * uy - vy * ux) / run;
  const rise = P[i + 2]! - (P[a + 2]! + (P[i + 5]! - P[a + 2]!) * t);
  return off < 1e-6 && Math.abs(rise) < REFINE.slack;
}
