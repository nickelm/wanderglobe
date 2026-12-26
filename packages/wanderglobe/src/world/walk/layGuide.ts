/**
 * The guide of a trail (WP-2.124): the way of least cost over 16 m nodes between the village and
 * the peak, by the bare ground's height and the rivers alone. It says where the lattice search
 * looks, not where the trail goes. The bare ground's slope over a node or two is within a tenth of
 * the drawn one's, so the guide goes round the walls and the deep channels instead of into them.
 * Where a piece of the trail cannot be done, the cells it did not get into are made dear and the
 * guide is sought anew.
 */
import { MinHeap } from '../../core/heap';
import type { Vec3d } from '../../core/vec3d';
import { MOVES } from '../networks/router';
import { LAY, PATH_LIMITS } from './layGround';
import type { LayGround } from './layGround';

/** The bare ground: cheap to read, and near enough to the drawn one for the guide's nodes. */
export interface GuideGround {
  height(d: Readonly<Vec3d>): number;
  /** The level of the lake drawn here (m), null for none. */
  lake?(d: Readonly<Vec3d>): number | null;
}

const GUIDE = {
  /** The grade beyond which the guide counts a climb as hairpins. */
  hairpins: 0.4,
  /** What a meter costs at least, and more by the square of the slope over `gentle`. */
  least: 1.05,
  gentle: 0.5,
  steep: 4,
  /** Between these slopes a cell becomes a wall, first a low one, then a high one. */
  wall: [0.8, 1, 1.15] as const,
  walls: [12, 60] as const,
  /** What a meter costs more in water too deep to wade, and per meter of depth past that. */
  deep: 60,
  deeper: 40,
  /** What the way ahead costs at least, by its length: a little under what a level way costs. */
  ahead: 1.2,
};

const LENGTH = MOVES.map(([x, y]) => Math.sqrt(x * x + y * y) * LAY.guide);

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
  /** Whether a place lies in the box, off its edge. */
  holds(x: number, y: number): boolean {
    const i = x / LAY.guide - this.i0;
    const j = y / LAY.guide - this.j0;
    return i >= 1 && j >= 1 && i <= this.w - 2 && j <= this.h - 2;
  }

  /** Some cells and those within two of them: the guide's longer moves would step over fewer. */
  about(cells: Iterable<number>): number[] {
    const out = new Set<number>();
    for (const c of cells) {
      const i = c % this.w;
      for (let dj = -2; dj <= 2; dj++)
        for (let di = -2; di <= 2; di++) {
          const n = c + dj * this.w + di;
          if (i + di >= 0 && i + di < this.w && n >= 0 && n < this.dear.length) out.add(n);
        }
    }
    return [...out];
  }

  makeDear(cells: Iterable<number>): void {
    for (const c of cells) this.dear[c]! += LAY.dear;
  }

  height(c: number): number {
    if (Number.isNaN(this.heights[c]!))
      this.heights[c] = this.bare.height(this.ground.direction(this.x(c), this.y(c)));
    return this.heights[c]!;
  }

  /** What a meter costs at a cell off the box's edge. */
  factor(c: number): number {
    if (Number.isNaN(this.factors[c]!)) this.factors[c] = this.readFactor(c);
    return this.factors[c]! + this.dear[c]!;
  }

  private readFactor(c: number): number {
    const { w, ground } = this;
    const gx = this.height(c + 1) - this.height(c - 1);
    const gy = this.height(c + w) - this.height(c - w);
    const slope = Math.sqrt(gx * gx + gy * gy) / (2 * LAY.guide);
    const x = this.x(c);
    const y = this.y(c);
    const over = Math.max(0, slope - GUIDE.gentle);
    const [low, high, top] = GUIDE.wall;
    const share = (a: number, b: number) => Math.min(1, Math.max(0, (slope - a) / (b - a)));
    const walls = GUIDE.walls[0] * share(low, high) + GUIDE.walls[1] * share(high, top);
    const lake = this.bare.lake?.(ground.direction(x, y)) ?? null;
    const depth = Math.max(
      Math.max(0, lake ?? 0) - this.height(c),
      ground.plane?.deepNear(x, y, 0.75 * LAY.guide) ?? 0,
    );
    const past = depth - PATH_LIMITS.wade;
    const water = past > 0 ? GUIDE.deep + GUIDE.deeper * Math.min(4, past) : 0;
    const wander = 0.25 * (ground.noise.noise(x / 900, y / 900, 9) + 1);
    const f = GUIDE.least + GUIDE.steep * over * over + wander + walls + water;
    return f * (ground.rails.through(x, y) ? 0.8 : 1);
  }

  /** What a meter of move `m` from cell `c` costs: a long one passes two cells more. */
  over(c: number, m: number, here: number, there: number): number {
    const [dx, dy] = MOVES[m]!;
    const mean = 0.5 * (here + there);
    if (Math.abs(dx) + Math.abs(dy) < 3) return mean;
    const p = c + (dy >> 1) * this.w + (dx >> 1);
    const q = c + (dy - (dy >> 1)) * this.w + dx - (dx >> 1);
    return Math.max(mean, 0.8 * this.factor(p), 0.8 * this.factor(q));
  }

  /** The cells of the cheapest way from cell `a` to cell `b`, or null where none leads there. */
  find(a: number, b: number): number[] | null {
    return new ToGo(this, b, a).way();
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

/**
 * What the way to cell `b` costs by the guide: sought from `b` toward `a` first, and on from there
 * only as far as it is asked.
 */
export class ToGo {
  private readonly best: Float64Array;
  private readonly next: Int32Array;
  private readonly done: Uint8Array;
  private readonly open = new MinHeap(1 << 12);
  private last = 0;

  constructor(
    private readonly guide: Guide,
    private readonly b: number,
    private readonly a: number,
  ) {
    const n = guide.w * guide.h;
    this.best = new Float64Array(n).fill(Infinity);
    this.next = new Int32Array(n).fill(-1);
    this.done = new Uint8Array(n);
    this.best[b] = 0;
    this.open.push(0, b);
  }

  /** The cells from `a` to `b`; null where none leads there. */
  way(): number[] | null {
    if (!(this.cost(this.a) < Infinity)) return null;
    const cells: number[] = [];
    for (let c = this.a; c >= 0; c = this.next[c]!) cells.push(c);
    return cells;
  }

  /** The two ends are open whatever their cells are. */
  private factor(c: number): number {
    return c === this.a || c === this.b ? 1 : this.guide.factor(c);
  }

  /** The cost from cell `c`; Infinity where no way leads from it. */
  cost(c: number): number {
    const { guide, best, next, done, open } = this;
    const { w, h } = guide;
    const ai = this.a % w;
    const aj = (this.a - ai) / w;
    const za = guide.height(this.a);
    while (!done[c] && open.size > 0) {
      const n = open.pop();
      if (done[n]) continue;
      done[n] = 1;
      this.last = Math.max(this.last, best[n]!);
      const i = n % w;
      const j = (n - i) / w;
      const z = guide.height(n);
      const f = this.factor(n);
      for (let m = 0; m < MOVES.length; m++) {
        const ni = i + MOVES[m]![0];
        const nj = j + MOVES[m]![1];
        if (ni < 1 || nj < 1 || ni > w - 2 || nj > h - 2) continue;
        const t = nj * w + ni;
        if (done[t]) continue;
        const nz = guide.height(t);
        const long = Math.max(LENGTH[m]!, Math.abs(nz - z) / GUIDE.hairpins);
        const g = best[n]! + long * guide.over(n, m, f, this.factor(t));
        if (g >= best[t]!) continue;
        best[t] = g;
        next[t] = n;
        const flat = Math.sqrt((ni - ai) * (ni - ai) + (nj - aj) * (nj - aj)) * LAY.guide;
        open.push(g + GUIDE.ahead * Math.max(flat, Math.abs(nz - za) / GUIDE.hairpins), t);
      }
    }
    return done[c] ? best[c]! : Infinity;
  }

  /** The cost from a place of the plane, bilinear between the cells. */
  from(x: number, y: number): number {
    const { w, h, i0, j0 } = this.guide;
    const fx = Math.min(w - 2.001, Math.max(1, x / LAY.guide - i0));
    const fy = Math.min(h - 2.001, Math.max(1, y / LAY.guide - j0));
    const i = Math.floor(fx);
    const j = Math.floor(fy);
    const u = fx - i;
    const v = fy - j;
    const c = j * w + i;
    const at = (n: number) => Math.min(this.cost(n), this.last);
    return (
      (1 - v) * ((1 - u) * at(c) + u * at(c + 1)) + v * ((1 - u) * at(c + w) + u * at(c + w + 1))
    );
  }
}
