/**
 * One piece of a trail (WP-2.124), about 1.2 km: A* over the 8 m lattice in a corridor round the
 * guide, by a goat path's cost: level ground, an even grade up to 45%, wide turns. What it finds is
 * read every 2 m on the drawn ground, the places that fail are closed, and it is sought again.
 */
import * as exact from '../../core/exact';
import { MinHeap } from '../../core/heap';
import { LAY, NODE, nodeAt, nodeI, nodeId, nodeJ, PASS, slotOf } from './layGround';
import type { BadPlace, LayGround } from './layGround';
import type { Guide } from './layGuide';

/** The moves: up to 3 nodes on, by angle; opposite moves are half the list apart. */
const REACH = 3;
export const LAY_MOVES: readonly (readonly [number, number])[] = (() => {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const out: [number, number][] = [];
  for (let y = -REACH; y <= REACH; y++)
    for (let x = -REACH; x <= REACH; x++)
      if ((x !== 0 || y !== 0) && gcd(Math.abs(x), Math.abs(y)) === 1) out.push([x, y]);
  return out.sort((a, b) => exact.atan2(a[1], a[0]) - exact.atan2(b[1], b[0]));
})();
export const COUNT = LAY_MOVES.length;
export const LENGTH = LAY_MOVES.map(([x, y]) => Math.sqrt(x * x + y * y) * LAY.lattice);
/** Per pair of moves, one after the other: the turn between them (rad). */
export const TURN = LAY_MOVES.flatMap(([ax, ay]) =>
  LAY_MOVES.map(([bx, by]) => Math.abs(exact.atan2(ax * by - ay * bx, ax * bx + ay * by))),
);
/** The sharpest turn: about 157°, a hairpin (rad). */
export const SHARPEST = 2.75;

/** What a meter costs more by its grade (rise over run). */
export function gradeCost(grade: number): number {
  const share = grade / LAY.grade;
  const climb = Math.min(1, Math.max(0, share - 0.25) / 0.75);
  return climb * climb + (share > 1 ? 3 + 6 * (share - 1) : 0);
}

/**
 * What a turn costs at a node by its slope (m, times the turn's square): 5, and more from a slope of
 * 0.7 on, 25 at 0.8. A hairpin leads straight up the slope for a step, which nobody climbs where
 * that is steeper than a walker's limit: hairpins stand where the ground is gentler.
 */
const bendCost = (slope: number): number => 5 + 200 * Math.max(0, Math.min(1.2, slope) - 0.7);

export interface Piece {
  /** The nodes from the start to the end; null where there is no way. */
  nodes: number[] | null;
  /** The move it ended by, −1 for none. */
  last: number;
  /** The guide's cells it did not get into, or that hold the places that failed. */
  stuck: number[];
  /** Times it was sought again. */
  fixes: number;
}

/** What the searches of one trail remember. */
export class PieceSearch {
  /** The moves that were read and pass, as node × `COUNT` + move. */
  private readonly passed = new Set<number>();

  constructor(
    private readonly ground: LayGround,
    private readonly guide: Guide,
  ) {}

  /** The way from node `a`, come to by move `into`, to node `b`, in the corridor round `cells`. */
  find(cells: readonly number[], a: number, b: number, into: number): Piece {
    const corridor = new Corridor(this.guide, cells, [a, b]);
    // The cells of every place that failed: a wall is found place by place.
    const failed = new Set<number>();
    for (let fixes = 0; ; fixes++) {
      const got = this.search(corridor, a, b, into);
      if (!got.nodes) return { nodes: null, last: -1, stuck: got.stuck, fixes };
      const bad = this.read(got.nodes);
      if (bad.length === 0) {
        const n = got.nodes.length;
        const last = n > 1 ? moveOf(got.nodes[n - 2]!, got.nodes[n - 1]!) : into;
        return { nodes: got.nodes, last, stuck: [], fixes };
      }
      for (const p of bad) {
        this.close(p);
        failed.add(this.guide.cellAt(p.x, p.y));
      }
      if (fixes >= LAY.fixes)
        return { nodes: null, last: -1, stuck: this.guide.about(failed), fixes };
    }
  }

  /** The places of the nodes' moves that fail; a move that passes is not read again. */
  private read(nodes: readonly number[]): BadPlace[] {
    const bad: BadPlace[] = [];
    const s = LAY.lattice;
    for (let k = 1; k < nodes.length; k++) {
      const [a, b] = [nodes[k - 1]!, nodes[k]!];
      const key = a * COUNT + moveOf(a, b);
      if (this.passed.has(key)) continue;
      if (this.ground.passes(nodeI(a) * s, nodeJ(a) * s, nodeI(b) * s, nodeJ(b) * s, PASS, bad))
        this.passed.add(key);
    }
    return bad;
  }

  /**
   * Closes a disc about a place that fails, smaller beside a node: a disc that held the node would
   * shut the ways that turn off there before the place.
   */
  close(p: BadPlace): void {
    const s = LAY.lattice;
    const node = nodeAt(p.x, p.y);
    const dx = nodeI(node) * s - p.x;
    const dy = nodeJ(node) * s - p.y;
    const off = Math.sqrt(dx * dx + dy * dy);
    this.ground.discs.add(p.x, p.y, Math.max(0.5, Math.min(LAY.disc, 0.8 * off)));
  }

  private search(
    corridor: Corridor,
    a: number,
    b: number,
    into: number,
  ): { nodes: number[] | null; stuck: number[] } {
    const { ground } = this;
    const { discs, shut } = ground;
    const { i0, j0, w, h } = corridor;
    const N = w * h;
    const best = new Float64Array(N).fill(Infinity);
    const from = new Int32Array(N).fill(-1);
    const by = new Int8Array(N).fill(-1);
    const done = new Uint8Array(N);
    /** 0 not asked, 1 open, 2 closed. */
    const state = new Uint8Array(N);
    const height = new Float64Array(N);
    const cost = new Float32Array(N);
    const bend = new Float32Array(N);
    const at = (id: number) => (nodeJ(id) - j0) * w + nodeI(id) - i0;
    const na = at(a);
    const nb = at(b);
    const open = (n: number, i: number, j: number): boolean => {
      if (state[n] === 0) {
        state[n] = 2;
        // The two ends are open whatever they are: what is wrong there, the read tells.
        const end = n === na || n === nb;
        if (end || corridor.along(i, j) >= 0) {
          const id = nodeId(i0 + i, j0 + j);
          const page = ground.page(id);
          const slot = slotOf(id);
          if (end || page.state[slot] === NODE.open) {
            state[n] = 1;
            height[n] = page.height[slot]!;
            cost[n] = page.cost[slot]!;
            bend[n] = bendCost(page.slope[slot]!);
          }
        }
      }
      return state[n] === 1;
    };
    const bi = nb % w;
    const bj = (nb - bi) / w;
    open(na, na % w, Math.floor(na / w));
    open(nb, bi, bj);
    const zb = height[nb]!;
    const s = LAY.lattice;
    const left = (i: number, j: number, z: number): number => {
      const flat = Math.sqrt((i - bi) * (i - bi) + (j - bj) * (j - bj)) * s;
      return 1.1 * Math.max(flat, Math.abs(z - zb) / LAY.grade);
    };
    const heap = new MinHeap(1 << 12);
    best[na] = 0;
    by[na] = into;
    heap.push(0, na);
    let far = 0;
    while (heap.size > 0) {
      const n = heap.pop();
      if (done[n]) continue;
      done[n] = 1;
      if (n === nb) break;
      const i = n % w;
      const j = (n - i) / w;
      const z = height[n]!;
      const came = by[n]!;
      far = Math.max(far, corridor.along(i, j));
      for (let m = 0; m < COUNT; m++) {
        const turn = came >= 0 ? TURN[came * COUNT + m]! : 0;
        if (turn > SHARPEST) continue;
        const [dx, dy] = LAY_MOVES[m]!;
        const ni = i + dx;
        const nj = j + dy;
        if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
        const q = nj * w + ni;
        if (done[q] || !open(q, ni, nj)) continue;
        const length = LENGTH[m]!;
        const grade = Math.abs(height[q]! - z) / length;
        if (!(grade <= LAY.scramble)) continue;
        const g =
          best[n]! +
          length * (0.5 * (cost[n]! + cost[q]!) + gradeCost(grade)) +
          bend[n]! * turn * turn;
        if (g >= best[q]!) continue;
        const [x, y] = [(i0 + i) * s, (j0 + j) * s];
        const [x1, y1] = [x + dx * s, y + dy * s];
        if (discs.hits(x, y, x1, y1) || shut.hits(x, y, x1, y1)) continue;
        best[q] = g;
        from[q] = n;
        by[q] = m;
        heap.push(g + left(ni, nj, height[q]!), q);
      }
    }
    if (!done[nb]) return { nodes: null, stuck: corridor.missed(done, far) };
    const nodes: number[] = [];
    for (let n = nb; n >= 0; n = from[n]!) nodes.push(nodeId(i0 + (n % w), j0 + Math.floor(n / w)));
    return { nodes: nodes.reverse(), stuck: [] };
  }
}

/** The move from node `a` to node `b`. */
export function moveOf(a: number, b: number): number {
  const dx = nodeI(b) - nodeI(a);
  const dy = nodeJ(b) - nodeJ(a);
  return LAY_MOVES.findIndex(([x, y]) => x === dx && y === dy);
}

/** The nodes within `LAY.corridor` of some of the guide's cells, each with how far along it lies. */
class Corridor {
  readonly i0: number;
  readonly j0: number;
  readonly w: number;
  readonly h: number;
  /** The guide's cells about the piece: their first and their number per row. */
  private readonly ci: number;
  private readonly cj: number;
  private readonly cw: number;
  private readonly ch: number;
  /** Per cell: the last of the piece's cells near it, −1 outside. */
  private readonly far: Int32Array;

  constructor(
    private readonly guide: Guide,
    cells: readonly number[],
    ends: readonly number[],
  ) {
    const ratio = LAY.guide / LAY.lattice;
    const all = [
      ...cells.map((c) => [guide.i0 + (c % guide.w), guide.j0 + Math.floor(c / guide.w)] as const),
      ...ends.map((n) => [Math.round(nodeI(n) / ratio), Math.round(nodeJ(n) / ratio)] as const),
    ];
    const r = Math.ceil(LAY.corridor / LAY.guide);
    let [i1, j1] = [-Infinity, -Infinity];
    this.ci = Infinity;
    this.cj = Infinity;
    for (const [i, j] of all) {
      this.ci = Math.min(this.ci, i - r);
      this.cj = Math.min(this.cj, j - r);
      i1 = Math.max(i1, i + r);
      j1 = Math.max(j1, j + r);
    }
    this.cw = i1 - this.ci + 1;
    this.ch = j1 - this.cj + 1;
    this.far = new Int32Array(this.cw * this.ch).fill(-1);
    const reach = LAY.corridor / LAY.guide + 0.5;
    cells.forEach((_, k) => {
      const [i, j] = all[k]!;
      for (let dj = -r; dj <= r; dj++)
        for (let di = -r; di <= r; di++)
          if (di * di + dj * dj <= reach * reach)
            this.far[(j + dj - this.cj) * this.cw + i + di - this.ci] = k;
    });
    this.i0 = this.ci * ratio;
    this.j0 = this.cj * ratio;
    this.w = (this.cw - 1) * ratio + 1;
    this.h = (this.ch - 1) * ratio + 1;
  }

  private cell(i: number, j: number): number {
    const ratio = LAY.guide / LAY.lattice;
    return Math.floor((j + ratio / 2) / ratio) * this.cw + Math.floor((i + ratio / 2) / ratio);
  }

  /** How far along the piece the node (i, j) of the corridor's box lies, −1 outside. */
  along(i: number, j: number): number {
    return this.far[this.cell(i, j)]!;
  }

  /** The guide's cells the search got into none of, about the place farthest along it. */
  missed(done: Uint8Array, far: number): number[] {
    const into = new Uint8Array(this.far.length);
    for (let n = 0; n < done.length; n++)
      if (done[n]) into[this.cell(n % this.w, Math.floor(n / this.w))] = 1;
    const ahead = Math.ceil(LAY.ahead / LAY.guide);
    const out: number[] = [];
    this.far.forEach((k, c) => {
      if (into[c] || k < 0 || k < far - 1 || k > far + ahead) return;
      const i = this.ci + (c % this.cw) - this.guide.i0;
      const j = this.cj + Math.floor(c / this.cw) - this.guide.j0;
      if (i >= 0 && j >= 0 && i < this.guide.w && j < this.guide.h) out.push(j * this.guide.w + i);
    });
    return out;
  }
}
