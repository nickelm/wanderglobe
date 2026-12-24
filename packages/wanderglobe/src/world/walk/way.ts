/**
 * The search over a walkability field (WP-2.123): A* for the quickest walk between two cells, by
 * Tobler's hiking function on the grade along each move, not on the slope of the ground, so a way
 * climbs a slope that is too steep to walk up at a slant and turns back and forth on it.
 *
 * **What a cell allows.** Ground a body slides off is not closed but dear (`WAY.slide`, `cliff`): a
 * cell is read at one place, and 16 m of rough hillside hold ways that place does not show. The
 * refined search over the drawn ground (`refine.ts`) finds them or says there is none. In the midst
 * of a wall, with as steep cells on all but one side (`WAY.wall`), a cell is closed. Deep water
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
import * as exact from '../../core/exact';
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
  /** Of a steep cell's eight neighbors, how many as steep make it part of a wall, and closed. */
  wall: 7,
  /** What each of those adds to its time while it is open, as a share. */
  round: 0.5,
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
  return grade > 0 ? 1 / Math.max(least, exact.exp(-WAY.tobler * grade)) : 1;
}

/** What trees and houses add to a cell's time: the way round them. */
export const blockedTime = (share: number): number => 1 / exact.pow(1 - share, 2);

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

/** Whether a body slides in a cell of this code, on dry ground or in shallow water. */
const steep = (code: number): boolean =>
  ((code & 7) === SLOPE_CLASS.slide || (code & 7) === SLOPE_CLASS.cliff) &&
  ((code >> 3) & 3) < WATER_CLASS.deep;

/** The search's reading of a field for one walker. */
class Costs {
  readonly field: WalkField;
  private readonly slow: Float32Array;
  /** Per steep cell asked: 1 more than its steep neighbors. */
  private readonly walls: Uint8Array;

  constructor(
    readonly data: WalkFieldData,
    readonly gait: WalkGait,
  ) {
    this.field = new WalkField(data);
    this.walls = new Uint8Array(data.cells.length);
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
  /** Cells a refined search found no way through: closed. */
  readonly shut = new Set<number>();

  /** How many times a flat meter's time a meter in the cell takes; Infinity where it is closed. */
  factor(c: number): number {
    if (this.shut.has(c)) return Infinity;
    const code = this.data.cells[c]!;
    if (!steep(code)) return this.slow[code]!;
    const n = this.steepRound(c);
    return n >= WAY.wall ? Infinity : this.slow[code]! * (1 + WAY.round * n);
  }

  /** How many of a cell's eight neighbors are as steep as it. */
  private steepRound(c: number): number {
    const known = this.walls[c]!;
    if (known !== 0) return known - 1;
    const { w, h, cells } = this.data;
    const i = c % w;
    const j = (c - i) / w;
    let n = 0;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        const x = i + di;
        const y = j + dj;
        if ((di !== 0 || dj !== 0) && x >= 0 && y >= 0 && x < w && y < h)
          if (steep(cells[y * w + x]!)) n++;
      }
    this.walls[c] = n + 1;
    return n;
  }

  why(c: number): WayBlock {
    const f = this.field;
    if (this.shut.has(c)) return 'slope';
    if (f.slope(c) === SLOPE_CLASS.unknown) return 'outside';
    if (f.water(c) >= WATER_CLASS.deep) return 'water';
    return f.blocked(c) >= 1 ? 'obstacle' : 'slope';
  }
}

/** The open cell nearest `c` within `WAY.snap` cells, −1 for none; the flattest of the nearest first. */
export function openCell(data: WalkFieldData, gait: WalkGait, c: number): number {
  const costs = new Costs(data, gait);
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
      const at = exact.hypot(di, dj) + 0.5 * (f - 1);
      if (at < bestAt) {
        bestAt = at;
        best = n;
      }
    }
  return best;
}

/** What a search is asked. */
export interface CellAsk {
  from: number;
  to: number;
  gait: WalkGait;
  most?: number;
}

/** The quickest walk from cell `from` to cell `to`, with the cells `shut` closed besides the field's own. */
export function cellWay(data: WalkFieldData, o: CellAsk & { shut?: readonly number[] }): CellWay {
  return waySearch(data, o)(o.shut ?? []);
}

/**
 * A search that can be asked again with more cells closed. Closing cells makes no way quicker, so
 * what it knew stays true but for the ways that led through them: those are taken back, and the
 * search goes on from the rest. Each call is given every cell closed so far.
 */
export function waySearch(data: WalkFieldData, o: CellAsk): (shut: readonly number[]) => CellWay {
  const { from, to, gait } = o;
  const costs = new Costs(data, gait);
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
  const lengths = MOVES.map(([x, y]) => exact.hypot(x, y) * cell);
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
    (exact.hypot(i - gi, j - gj) * cell + k * Math.max(0, goalZ - z)) / best;

  let open = new MinHeap(1 << 12);
  /** Offers `n` a way of `g` s that comes by `by` (a move plus 1, or 255 for link `l`). */
  const offer = (n: number, g: number, by: number, l = -1): void => {
    const i = n % w;
    const j = (n - i) / w;
    const p = page(i, j);
    const q = slot(i, j);
    if (p.done[q] || g >= p.g[q]!) return;
    p.g[q] = g;
    p.from[q] = by;
    if (by === 255) viaLink.set(n, l);
    open.push(g + left(i, j, field.height(n)), n);
  };
  /** Offers the cell move `m` leads to from `c` the way over `c`. */
  const step = (c: number, i: number, j: number, g: number, z: number, m: number): void => {
    const ni = i + MOVES[m]![0];
    const nj = j + MOVES[m]![1];
    if (ni < 0 || nj < 0 || ni >= w || nj >= h) return;
    if (page(ni, nj).done[slot(ni, nj)]) return;
    const n = nj * w + ni;
    const t = moveCost(c, i, j, z, m, n);
    if (t < Infinity) offer(n, g + (t * lengths[m]!) / gait.speed, m + 1);
  };
  const cross = (c: number, g: number, l: number): void => {
    const link = data.links[l]!;
    const n = link.a === c ? link.b : link.a;
    if (costs.factor(n) < Infinity) offer(n, g + linkTime(link, link.a === c, gait), 255, l);
  };
  /** The cell a cell was come to from, −1 for the start. */
  const before = (c: number): number => {
    const i = c % w;
    const j = (c - i) / w;
    const f = page(i, j).from[slot(i, j)]!;
    if (f === 254) return -1;
    if (f === 255) {
      const l = data.links[viaLink.get(c)!]!;
      return l.a === c ? l.b : l.a;
    }
    return (j - MOVES[f - 1]![1]) * w + i - MOVES[f - 1]![0];
  };
  const eachTouched = (f: (c: number, p: Page, q: number, at: number) => void): void =>
    pages.forEach((p, at) => {
      if (!p) return;
      const i0 = (at % pw) * PAGE;
      const j0 = Math.floor(at / pw) * PAGE;
      for (let q = 0; q < PAGE * PAGE; q++)
        if (p.from[q] !== 0) f((j0 + (q >> 6)) * w + i0 + (q & 63), p, q, at);
    });

  /** Closes `shut` and takes back every way that led through or close by one of them. */
  const close = (shut: readonly number[]): void => {
    const fresh = shut.filter((c) => !costs.shut.has(c));
    for (const c of fresh) costs.shut.add(c);
    if (fresh.length === 0) return;
    const news = new Set(fresh);
    /** Whether the last move to `c` is closed now. */
    const cut = (c: number): boolean => {
      if (news.has(c)) return true;
      const i = c % w;
      const j = (c - i) / w;
      const f = page(i, j).from[slot(i, j)]!;
      if (f >= 254) return false;
      const [mx, my] = MOVES[f - 1]!;
      const b = before(c);
      const bi = i - mx;
      const bj = j - my;
      if (!passed[f - 1]!.some(([x, y]) => news.has((bj + y) * w + bi + x))) return false;
      return moveCost(b, bi, bj, field.height(b), f - 1, c) === Infinity;
    };
    // 1 holds, 2 taken back; each cell as the one before it.
    const marks: (Uint8Array | undefined)[] = [];
    const markOf = (c: number): [Uint8Array, number] => {
      const i = c % w;
      const j = (c - i) / w;
      const at = (j >> 6) * pw + (i >> 6);
      return [(marks[at] ??= new Uint8Array(PAGE * PAGE)), slot(i, j)];
    };
    const chain: number[] = [];
    const gone: number[] = [];
    eachTouched((c0) => {
      let mark = 1;
      for (let c = c0; c >= 0; c = before(c)) {
        const [m, q] = markOf(c);
        if (m[q] !== 0) {
          mark = m[q]!;
          break;
        }
        chain.push(c);
      }
      for (let c = chain.pop(); c !== undefined; c = chain.pop()) {
        if (mark === 1 && cut(c)) mark = 2;
        const [m, q] = markOf(c);
        m[q] = mark;
        if (mark === 2) gone.push(c);
      }
    });
    for (const c of gone) {
      const p = page(c % w, Math.floor(c / w));
      const q = slot(c % w, Math.floor(c / w));
      p.g[q] = Infinity;
      p.from[q] = 0;
      p.done[q] = 0;
    }
    open = new MinHeap(1 << 12);
    eachTouched((c, p, q) => {
      if (!p.done[q]) open.push(p.g[q]! + left(c % w, Math.floor(c / w), field.height(c)), c);
    });
    // The cells taken back, offered what still stands beside them.
    for (const n of gone) {
      if (costs.factor(n) === Infinity) continue;
      const ni = n % w;
      const nj = Math.floor(n / w);
      for (let m = 0; m < MOVES.length; m++) {
        const i = ni - MOVES[m]![0];
        const j = nj - MOVES[m]![1];
        if (i < 0 || j < 0 || i >= w || j >= h) continue;
        const p = pages[(j >> 6) * pw + (i >> 6)];
        if (!p?.done[slot(i, j)]) continue;
        const c = j * w + i;
        step(c, i, j, p.g[slot(i, j)]!, field.height(c), m);
      }
      for (const l of linksAt.get(n) ?? []) {
        const link = data.links[l]!;
        const c = link.a === n ? link.b : link.a;
        const p = page(c % w, Math.floor(c / w));
        const q = slot(c % w, Math.floor(c / w));
        if (p.done[q]) cross(c, p.g[q]!, l);
      }
    }
  };

  let begun = false;
  return (shut) => {
    if (!begun) {
      begun = true;
      for (const c of shut) costs.shut.add(c);
      offer(from, 0, 254);
    } else close(shut);
    return search();
  };

  function search(): CellWay {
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
    let closed = 0;
    let found = page(gi, gj).done[slot(gi, gj)] === 1;
    while (!found && open.size > 0 && closed < most) {
      const c = open.pop();
      const i = c % w;
      const j = (c - i) / w;
      const p = page(i, j);
      const q = slot(i, j);
      if (p.done[q]) continue;
      p.done[q] = 1;
      closed++;
      if (c === to) {
        found = true;
        break;
      }
      const g = p.g[q]!;
      const z = field.height(c);
      for (let m = 0; m < MOVES.length; m++) step(c, i, j, g, z, m);
      for (const l of linksAt.get(c) ?? []) cross(c, g, l);
    }
    let near = from;
    let nearAt = Infinity;
    if (!found)
      eachTouched((c, p, q) => {
        const away = exact.hypot((c % w) - gi, Math.floor(c / w) - gj);
        if (p.done[q] && away < nearAt) {
          nearAt = away;
          near = c;
        }
      });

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
            if (exact.hypot(ni - gi, nj - gj) >= exact.hypot(i - gi, j - gj)) continue;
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
    for (let c = end; c >= 0; c = before(c)) {
      cells.push(c);
      const f = page(c % w, Math.floor(c / w)).from[slot(c % w, Math.floor(c / w))]!;
      if (f !== 254) links.push(f === 255 ? viaLink.get(c)! : -1);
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
