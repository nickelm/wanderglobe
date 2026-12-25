/**
 * The guide of a trail (WP-2.124): the way of least cost over 32 m nodes from the village to the
 * peak, by the bare ground's height alone. It says where the lattice search looks, not where the
 * trail goes. Where a piece of the trail cannot be done, the cells it did not get into are made
 * dear and the guide is sought anew.
 */
import { MinHeap } from '../../core/heap';
import type { Vec3d } from '../../core/vec3d';
import { MOVES } from '../networks/router';
import { LAY, PATH_LIMITS } from './layGround';
import type { LayGround } from './layGround';

/** The bare ground: cheap to read, and near enough to the drawn one for 32 m nodes. */
export interface GuideGround {
  height(d: Readonly<Vec3d>): number;
  /** The level of the lake drawn here (m), null for none. */
  lake?(d: Readonly<Vec3d>): number | null;
}

const LENGTH = MOVES.map(([x, y]) => Math.sqrt(x * x + y * y) * LAY.guide);
/** The grade beyond which the guide counts a climb as hairpins. */
const HAIRPINS = 0.4;

export class Guide {
  /** The first node's place in the plane, in steps of `LAY.guide`, and the nodes per row and rows. */
  readonly i0: number;
  readonly j0: number;
  readonly w: number;
  readonly h: number;
  private readonly heights: Float32Array;
  private readonly factors: Float32Array;
  private readonly dear: Float32Array;

  constructor(
    private readonly ground: LayGround,
    private readonly bare: GuideGround,
    box: readonly [number, number, number, number],
  ) {
    const s = LAY.guide;
    this.i0 = Math.floor(box[0] / s);
    this.j0 = Math.floor(box[1] / s);
    this.w = Math.ceil(box[2] / s) - this.i0 + 1;
    this.h = Math.ceil(box[3] / s) - this.j0 + 1;
    this.heights = new Float32Array(this.w * this.h).fill(NaN);
    this.factors = new Float32Array(this.w * this.h).fill(NaN);
    this.dear = new Float32Array(this.w * this.h);
  }

  /** The cell nearest a place, held inside the box. */
  cellAt(x: number, y: number): number {
    const i = Math.min(this.w - 1, Math.max(0, Math.round(x / LAY.guide) - this.i0));
    const j = Math.min(this.h - 1, Math.max(0, Math.round(y / LAY.guide) - this.j0));
    return j * this.w + i;
  }
  x(c: number): number {
    return (this.i0 + (c % this.w)) * LAY.guide;
  }
  y(c: number): number {
    return (this.j0 + Math.floor(c / this.w)) * LAY.guide;
  }

  /** Some cells and those beside them: the guide's longer moves would step over a single one. */
  about(cells: Iterable<number>): number[] {
    const out = new Set<number>();
    for (const c of cells) {
      const i = c % this.w;
      for (let dj = -this.w; dj <= this.w; dj += this.w)
        for (let di = -1; di <= 1; di++) {
          const n = c + dj + di;
          if (i + di >= 0 && i + di < this.w && n >= 0 && n < this.dear.length) out.add(n);
        }
    }
    return [...out];
  }

  makeDear(cells: Iterable<number>): void {
    for (const c of cells) this.dear[c]! += LAY.dear;
  }

  private height(c: number): number {
    if (Number.isNaN(this.heights[c]!))
      this.heights[c] = this.bare.height(this.ground.direction(this.x(c), this.y(c)));
    return this.heights[c]!;
  }

  /** What a meter costs at a cell off the box's edge; Infinity where the guide does not go. */
  private factor(c: number): number {
    if (Number.isNaN(this.factors[c]!)) this.factors[c] = this.readFactor(c);
    return this.factors[c]! + this.dear[c]!;
  }

  private readFactor(c: number): number {
    const { w } = this;
    const gx = this.height(c + 1) - this.height(c - 1);
    const gy = this.height(c + w) - this.height(c - w);
    const slope = Math.sqrt(gx * gx + gy * gy) / (2 * LAY.guide);
    const x = this.x(c);
    const y = this.y(c);
    const z = this.height(c);
    const lake = this.bare.lake?.(this.ground.direction(x, y)) ?? null;
    if (slope > 1.9 || Math.max(0, lake ?? 0) - z > PATH_LIMITS.wade) return Infinity;
    const over = Math.max(0, slope - 0.5);
    const f = 1 + 10 * over * over + 0.25 * (this.ground.noise.noise(x / 900, y / 900, 9) + 1);
    const wall = slope > 0.97 * PATH_LIMITS.stand ? 6 : 1;
    return f * wall * (this.ground.rails.through(x, y) ? 0.8 : 1);
  }

  /** The cells of the cheapest way from cell `a` to cell `b`, or null where none leads there. */
  find(a: number, b: number): number[] | null {
    const { w, h } = this;
    const best = new Float64Array(w * h).fill(Infinity);
    const from = new Int32Array(w * h).fill(-1);
    const done = new Uint8Array(w * h);
    const bi = b % w;
    const bj = (b - bi) / w;
    const zb = this.height(b);
    const left = (i: number, j: number, z: number): number => {
      const flat = Math.sqrt((i - bi) * (i - bi) + (j - bj) * (j - bj)) * LAY.guide;
      return Math.max(flat, Math.abs(z - zb) / HAIRPINS);
    };
    // The two ends are open whatever their cells are.
    const factor = (c: number) => (c === a || c === b ? 1 : this.factor(c));
    const open = new MinHeap(1 << 12);
    best[a] = 0;
    open.push(0, a);
    while (open.size > 0) {
      const c = open.pop();
      if (done[c]) continue;
      done[c] = 1;
      if (c === b) break;
      const i = c % w;
      const j = (c - i) / w;
      const z = this.height(c);
      const f = factor(c);
      for (let m = 0; m < MOVES.length; m++) {
        const ni = i + MOVES[m]![0];
        const nj = j + MOVES[m]![1];
        if (ni < 1 || nj < 1 || ni > w - 2 || nj > h - 2) continue;
        const n = nj * w + ni;
        if (done[n]) continue;
        const nz = this.height(n);
        const long = Math.max(LENGTH[m]!, Math.abs(nz - z) / HAIRPINS);
        const g = best[c]! + long * 0.5 * (f + factor(n));
        if (g >= best[n]!) continue;
        best[n] = g;
        from[n] = c;
        open.push(g + left(ni, nj, nz), n);
      }
    }
    if (!done[b]) return null;
    const cells: number[] = [];
    for (let c = b; c >= 0; c = from[c]!) cells.push(c);
    return cells.reverse();
  }

  /** The cells along a line of the plane (x, y pairs), one after another. */
  along(line: ArrayLike<number>): number[] {
    const cells: number[] = [];
    const put = (x: number, y: number) => {
      const c = this.cellAt(x, y);
      if (c !== cells[cells.length - 1]) cells.push(c);
    };
    for (let k = 0; k + 1 < line.length; k += 2) {
      if (k > 0) {
        const dx = line[k]! - line[k - 2]!;
        const dy = line[k + 1]! - line[k - 1]!;
        const n = Math.ceil(Math.sqrt(dx * dx + dy * dy) / (LAY.guide / 2));
        for (let q = 1; q < n; q++) put(line[k - 2]! + (dx * q) / n, line[k - 1]! + (dy * q) / n);
      }
      put(line[k]!, line[k + 1]!);
    }
    return cells;
  }
}
