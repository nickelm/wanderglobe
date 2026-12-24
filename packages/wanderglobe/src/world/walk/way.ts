/**
 * The search over a walkability field (WP-2.123): A* for the quickest walk between two cells, by
 * Tobler's hiking function on the grade along each move, not on the slope of the ground, so a way
 * climbs a slope that is too steep to walk up at a slant and turns back and forth on it.
 *
 * **What a cell allows.** Ground a body slides off is not closed but dear (`WAY.slide`, `cliff`): a
 * cell is read at one place, and 16 m of rough hillside hold ways that place does not show. The
 * refined search over the drawn ground (`refine.ts`) finds them or says there is none. Deep water
 * is closed to a walker that does not swim, and so is a cell that is all blocked.
 *
 * **What a move allows**: a mean grade up to the climb limit, and down to the stand limit, as a
 * body's step does; and no slip between two closed cells that touch at a corner.
 *
 * **Refusals** name the ground that stopped the search where it came nearest to the goal, and that
 * place. A goal shut in on all sides is found from its own side, so a hopeless search ends early.
 *
 * The search's state lies in pages made as they are touched. Same field, same way: ties go by the
 * cell's number.
 */
import { MinHeap } from '../../core/heap';
import { MOVES } from '../networks/router';
import { BLOCKED_SHARES, SLOPE_CLASS, WalkField, WATER_CLASS } from './field';
import type { WalkFieldData, WalkLink } from './field';

/** How a walker's speed goes: figures of its game. */
export interface WalkGait {
  /** Speed on flat ground, and in water over the wading depth (m/s); 0 where it does not swim. */
  speed: number;
  swim: number;
  /** The least share of its speed it keeps uphill (Nornir's `uphillMin`), 0.4 where absent. */
  least?: number;
}

/** Why there is no way. `outside`: a place off the region, or ground not known. */
export type WayBlock = 'slope' | 'water' | 'obstacle' | 'outside' | 'effort';

export const WAY = {
  /** Tobler's falloff per unit of grade. */
  tobler: 3.5,
  /** How much longer a cell takes whose middle a body slides off, and one steeper than 60°. */
  slide: 4,
  cliff: 10,
  /** The cells a search closes at most before it gives up. */
  most: 3_000_000,
  /** The cells looked at from the goal's side first, and the search's most once those are all there are. */
  goalSide: 3000,
  shutIn: 200_000,
  /** How far from a place asked its cell may be, in cells: a village's well, a peak's top. */
  snap: 3,
} as const;

/** The time a meter takes on a grade (rise over run along the move), over a flat meter's. */
export function gradeTime(grade: number, least = 0.4): number {
  return grade > 0 ? 1 / Math.max(least, Math.exp(-WAY.tobler * grade)) : 1;
}

/** What trees and houses add to a cell's time: the way round them. */
export const blockedTime = (share: number): number => 1 / (1 - share) ** 2;

export interface CellWay {
  /** The cells from the start to the goal, or to the place nearest the goal that was reached. */
  cells: Int32Array;
  /** Per step between two cells, the link taken, −1 on the ground. */
  links: Int32Array;
  found: boolean;
  reason: WayBlock | null;
  /** The time it takes (s), slow cells counted. */
  time: number;
  /** Cells the search closed. */
  closed: number;
}

const PAGE = 64;
interface Page {
  g: Float32Array;
  /** The move that led here plus 1; 0 for none, 254 the start, 255 a link (`viaLink`). */
  from: Uint8Array;
  done: Uint8Array;
}

/** The search's reading of a field for one walker. */
class Costs {
  readonly field: WalkField;
  private readonly slow: Float32Array;

  constructor(
    readonly data: WalkFieldData,
    readonly gait: WalkGait,
    /** Cells a refined search found no way through: closed. */
    shut: readonly number[],
  ) {
    this.field = new WalkField(data);
    this.closedCells = new Set(shut);
    // The factor on a cell's time by its code.
    this.slow = new Float32Array(256);
    for (let c = 0; c < 256; c++) {
      const slope = c & 7;
      const water = (c >> 3) & 3;
      const share = BLOCKED_SHARES[c >> 5]!;
      let f = share >= 1 ? Infinity : blockedTime(share);
      if (slope === SLOPE_CLASS.unknown) f = Infinity;
      if (water >= WATER_CLASS.deep) f *= gait.swim > 0 ? gait.speed / gait.swim : Infinity;
      else if (slope === SLOPE_CLASS.cliff) f *= WAY.cliff;
      else if (slope === SLOPE_CLASS.slide) f *= WAY.slide;
      this.slow[c] = f;
    }
  }
  private readonly closedCells: ReadonlySet<number>;

  /** How many times a flat meter's time a meter in the cell takes; Infinity where it is closed. */
  factor(c: number): number {
    return this.closedCells.has(c) ? Infinity : this.slow[this.data.cells[c]!]!;
  }

  why(c: number): WayBlock {
    const f = this.field;
    if (this.closedCells.has(c)) return 'slope';
    if (f.slope(c) === SLOPE_CLASS.unknown) return 'outside';
    if (f.water(c) >= WATER_CLASS.deep) return 'water';
    return f.blocked(c) >= 1 ? 'obstacle' : 'slope';
  }
}

/** The open cell nearest `c` within `WAY.snap` cells, −1 for none; the flattest of the nearest first. */
export function openCell(data: WalkFieldData, gait: WalkGait, c: number): number {
  const costs = new Costs(data, gait, []);
  let best = -1;
  let bestAt = Infinity;
  const i0 = c % data.w;
  const j0 = Math.floor(c / data.w);
  for (let dj = -WAY.snap; dj <= WAY.snap; dj++)
    for (let di = -WAY.snap; di <= WAY.snap; di++) {
      const i = i0 + di;
      const j = j0 + dj;
      if (i < 0 || j < 0 || i >= data.w || j >= data.h) continue;
      const n = j * data.w + i;
      const f = costs.factor(n);
      if (f === Infinity) continue;
      const at = Math.hypot(di, dj) + 0.5 * (f - 1);
      if (at < bestAt) {
        bestAt = at;
        best = n;
      }
    }
  return best;
}

/** The quickest walk from cell `from` to cell `to`. */
export function cellWay(
  data: WalkFieldData,
  o: {
    from: number;
    to: number;
    gait: WalkGait;
    /** Cells closed besides the field's own. */
    shut?: readonly number[];
    most?: number;
  },
): CellWay {
  const { from, to, gait } = o;
  const costs = new Costs(data, gait, o.shut ?? []);
  const { w, h, cell, limits } = data;
  const field = costs.field;
  const least = gait.least ?? 0.4;
  const best = Math.max(gait.speed, gait.swim);
  const linksAt = new Map<number, number[]>();
  data.links.forEach((l, k) => {
    for (const c of [l.a, l.b]) linksAt.set(c, [...(linksAt.get(c) ?? []), k]);
  });
  const pw = Math.ceil(w / PAGE);
  const pages: (Page | undefined)[] = new Array<Page | undefined>(pw * Math.ceil(h / PAGE));
  const page = (i: number, j: number): Page =>
    (pages[(j >> 6) * pw + (i >> 6)] ??= {
      g: new Float32Array(PAGE * PAGE).fill(Infinity),
      from: new Uint8Array(PAGE * PAGE),
      done: new Uint8Array(PAGE * PAGE),
    });
  const viaLink = new Map<number, number>();
  const lengths = MOVES.map(([x, y]) => Math.hypot(x, y) * cell);
  // What a move passes between its ends: the two cells beside a diagonal, those under a long move.
  const passed = MOVES.map(([x, y]): [number, number][] => {
    if (Math.abs(x) + Math.abs(y) < 2) return [];
    if (Math.abs(x) === 1 && Math.abs(y) === 1)
      return [
        [x, 0],
        [0, y],
      ];
    return Math.abs(x) === 2
      ? [
          [x / 2, 0],
          [x / 2, y],
        ]
      : [
          [0, y / 2],
          [x, y / 2],
        ];
  });

  // A meter's time on move `m` from cell `c` (height `z`) to `n` over a flat meter's; Infinity where
  // the move is closed, with why in `refused`.
  let refused: WayBlock = 'slope';
  const moveCost = (c: number, i: number, j: number, z: number, m: number, n: number): number => {
    const f = costs.factor(n);
    if (f === Infinity) {
      refused = costs.why(n);
      return Infinity;
    }
    const over = passed[m]!;
    let slow = 0.5 * (costs.factor(c) + f);
    if (over.length > 0) {
      const p = costs.factor((j + over[0]![1]) * w + i + over[0]![0]);
      const q = costs.factor((j + over[1]![1]) * w + i + over[1]![0]);
      const long = Math.abs(MOVES[m]![0]) + Math.abs(MOVES[m]![1]) > 2;
      if (long ? p === Infinity || q === Infinity : p === Infinity && q === Infinity) {
        const o0 = over[p === Infinity ? 0 : 1]!;
        refused = costs.why((j + o0[1]) * w + i + o0[0]);
        return Infinity;
      }
      if (long) slow = 0.5 * slow + 0.25 * (p + q);
    }
    const grade = (field.height(n) - z) / lengths[m]!;
    if (grade > limits.climb || grade < -limits.stand) {
      refused = 'slope';
      return Infinity;
    }
    return slow * gradeTime(grade, least);
  };

  const gi = to % w;
  const gj = Math.floor(to / w);
  const goalZ = field.height(to);
  // The least a rise adds: a meter at grade s takes at least 1 + k s flat meters, for s up to the climb.
  const k = Math.min(WAY.tobler, (1 / least - 1) / limits.climb);
  const left = (i: number, j: number, z: number): number =>
    (Math.hypot(i - gi, j - gj) * cell + k * Math.max(0, goalZ - z)) / best;

  const reasons: Record<WayBlock, number> = {
    slope: 0,
    water: 0,
    obstacle: 0,
    outside: 0,
    effort: 0,
  };
  let most = o.most ?? WAY.most;
  if (from !== to && shutIn(costs, data, to, from, moveCost, linksAt))
    most = Math.min(most, WAY.shutIn);

  const open = new MinHeap(1 << 12);
  {
    const p = page(from % w, Math.floor(from / w));
    const q = slot(from % w, Math.floor(from / w));
    p.g[q] = 0;
    p.from[q] = 254;
    open.push(left(from % w, Math.floor(from / w), field.height(from)), from);
  }
  let near = from;
  let nearAt = Infinity;
  let closed = 0;
  let found = false;
  while (open.size > 0 && closed < most) {
    const c = open.pop();
    const i = c % w;
    const j = (c - i) / w;
    const p = page(i, j);
    const q = slot(i, j);
    if (p.done[q]) continue;
    p.done[q] = 1;
    closed++;
    const away = Math.hypot(i - gi, j - gj);
    if (away < nearAt) {
      nearAt = away;
      near = c;
    }
    if (c === to) {
      found = true;
      break;
    }
    const g = p.g[q]!;
    const z = field.height(c);
    for (let m = 0; m < MOVES.length; m++) {
      const ni = i + MOVES[m]![0];
      const nj = j + MOVES[m]![1];
      if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
      const np = page(ni, nj);
      const nq = slot(ni, nj);
      if (np.done[nq]) continue;
      const n = nj * w + ni;
      const t = moveCost(c, i, j, z, m, n);
      if (t === Infinity) continue;
      const ng = g + (t * lengths[m]!) / gait.speed;
      if (ng >= np.g[nq]!) continue;
      np.g[nq] = ng;
      np.from[nq] = m + 1;
      open.push(ng + left(ni, nj, field.height(n)), n);
    }
    for (const l of linksAt.get(c) ?? []) {
      const link = data.links[l]!;
      const n = link.a === c ? link.b : link.a;
      const ni = n % w;
      const nj = Math.floor(n / w);
      const np = page(ni, nj);
      const nq = slot(ni, nj);
      if (np.done[nq] || costs.factor(n) === Infinity) continue;
      const ng = g + linkTime(link, link.a === c, gait);
      if (ng >= np.g[nq]!) continue;
      np.g[nq] = ng;
      np.from[nq] = 255;
      viaLink.set(n, l);
      open.push(ng + left(ni, nj, field.height(n)), n);
    }
  }

  let reason: WayBlock | null = null;
  if (!found) {
    // What stands in the way about the nearest place: the closed moves of the cells round it.
    const ci = near % w;
    const cj = Math.floor(near / w);
    for (let dj = -2; dj <= 2; dj++)
      for (let di = -2; di <= 2; di++) {
        const i = ci + di;
        const j = cj + dj;
        if (i < 0 || j < 0 || i >= w || j >= h || !page(i, j).done[slot(i, j)]) continue;
        const c = j * w + i;
        for (let m = 0; m < MOVES.length; m++) {
          const ni = i + MOVES[m]![0];
          const nj = j + MOVES[m]![1];
          if (Math.hypot(ni - gi, nj - gj) >= Math.hypot(i - gi, j - gj)) continue;
          if (ni < 0 || nj < 0 || ni >= w || nj >= h) reasons.outside++;
          else if (moveCost(c, i, j, field.height(c), m, nj * w + ni) === Infinity)
            reasons[refused]++;
        }
      }
    reason = open.size > 0 && closed >= (o.most ?? WAY.most) ? 'effort' : 'slope';
    let n = 0;
    for (const r of ['slope', 'water', 'obstacle', 'outside'] as const)
      if (reason !== 'effort' && reasons[r] > n) {
        n = reasons[r];
        reason = r;
      }
  }
  // Back from the goal, or from the nearest place.
  const cells: number[] = [];
  const links: number[] = [];
  const end = found ? to : near;
  for (let c = end; ;) {
    cells.push(c);
    const i = c % w;
    const j = Math.floor(c / w);
    const f = page(i, j).from[slot(i, j)]!;
    if (f === 254 || f === 0) break;
    if (f === 255) {
      const l = viaLink.get(c)!;
      links.push(l);
      c = data.links[l]!.a === c ? data.links[l]!.b : data.links[l]!.a;
    } else {
      links.push(-1);
      c = (j - MOVES[f - 1]![1]) * w + i - MOVES[f - 1]![0];
    }
  }
  return {
    cells: Int32Array.from(cells.reverse()),
    links: Int32Array.from(links.reverse()),
    found,
    reason,
    time: page(end % w, Math.floor(end / w)).g[slot(end % w, Math.floor(end / w))]!,
    closed,
  };
}

const slot = (i: number, j: number): number => (j & (PAGE - 1)) * PAGE + (i & (PAGE - 1));

/** The time a link takes (s), from its first end or its last: its mean grade's. */
export function linkTime(l: WalkLink, forward: boolean, gait: WalkGait): number {
  const run = Math.max(1, l.length);
  const net = (forward ? l.up - l.down : l.down - l.up) / run;
  return (run * gradeTime(net, gait.least ?? 0.4)) / gait.speed;
}

/** Whether the goal lies in a pocket without the start: a flood from the goal, against the moves. */
function shutIn(
  costs: Costs,
  data: WalkFieldData,
  goal: number,
  start: number,
  moveCost: (c: number, i: number, j: number, z: number, m: number, n: number) => number,
  linksAt: ReadonlyMap<number, readonly number[]>,
): boolean {
  if (costs.factor(goal) === Infinity) return true;
  const { w, h } = data;
  const seen = new Set<number>([goal]);
  const queue = [goal];
  for (let q = 0; q < queue.length; q++) {
    if (seen.size > WAY.goalSide) return false;
    const n = queue[q]!;
    const ni = n % w;
    const nj = Math.floor(n / w);
    const add = (c: number) => {
      if (seen.has(c)) return;
      seen.add(c);
      queue.push(c);
    };
    for (let m = 0; m < MOVES.length; m++) {
      const i = ni - MOVES[m]![0];
      const j = nj - MOVES[m]![1];
      if (i < 0 || j < 0 || i >= w || j >= h) continue;
      const c = j * w + i;
      if (seen.has(c) || costs.factor(c) === Infinity) continue;
      if (moveCost(c, i, j, costs.field.height(c), m, n) < Infinity) add(c);
    }
    for (const l of linksAt.get(n) ?? [])
      add(data.links[l]!.a === n ? data.links[l]!.b : data.links[l]!.a);
    if (seen.has(start)) return false;
  }
  return !seen.has(start);
}
