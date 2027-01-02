/**
 * The hand that draws the parchment map (WP-2.295): smooth noise, the quiver of a line, strokes
 * whose weight swells and thins like a quill's, and contours out of a grid. Plain Canvas 2D paths;
 * runs in a worker.
 */
import type { Rng } from '../../../core/rng';

export type Ctx = OffscreenCanvasRenderingContext2D;
export type XY = ArrayLike<number>;

/** Value noise in the plane, in [−1, 1], smooth everywhere. */
export class SoftNoise {
  private readonly table = new Float32Array(1024);
  constructor(r: Rng) {
    for (let i = 0; i < 1024; i++) this.table[i] = r.range(-1, 1);
  }
  private at(i: number, j: number): number {
    return this.table[(Math.imul(i, 73) + Math.imul(j, 179) + ((i >> 5) ^ (j >> 4)) * 31) & 1023]!;
  }
  value(x: number, y: number): number {
    const i = Math.floor(x);
    const j = Math.floor(y);
    let u = x - i;
    let v = y - j;
    u = u * u * u * (u * (u * 6 - 15) + 10);
    v = v * v * v * (v * (v * 6 - 15) + 10);
    return (
      (this.at(i, j) * (1 - u) + this.at(i + 1, j) * u) * (1 - v) +
      (this.at(i, j + 1) * (1 - u) + this.at(i + 1, j + 1) * u) * v
    );
  }
}

/** The points of `line` about `step` apart along it, on a smooth curve through its own. */
export function smoothLine(line: XY, step: number, closed = false): number[] {
  const n = line.length / 2;
  if (n < 2) return Array.from(line);
  const out: number[] = [];
  const P = (i: number, c: 0 | 1): number => {
    const k = closed ? (i + n) % n : Math.min(n - 1, Math.max(0, i));
    return line[k * 2 + c]!;
  };
  const spans = closed ? n : n - 1;
  for (let i = 0; i < spans; i++) {
    const [x0, y0, x1, y1] = [P(i, 0), P(i, 1), P(i + 1, 0), P(i + 1, 1)];
    const long = Math.hypot(x1 - x0, y1 - y0);
    const m = Math.max(1, Math.round(long / step));
    for (let s = 0; s < m; s++) {
      const t = s / m;
      const t2 = t * t;
      const t3 = t2 * t;
      const a = -0.5 * t3 + t2 - 0.5 * t;
      const b = 1.5 * t3 - 2.5 * t2 + 1;
      const c = -1.5 * t3 + 2 * t2 + 0.5 * t;
      const d = 0.5 * t3 - 0.5 * t2;
      out.push(
        P(i - 1, 0) * a + x0 * b + x1 * c + P(i + 2, 0) * d,
        P(i - 1, 1) * a + y0 * b + y1 * c + P(i + 2, 1) * d,
      );
    }
  }
  if (!closed) out.push(line[2 * n - 2]!, line[2 * n - 1]!);
  return out;
}

/** Drops points nearer than `least` to the one before; the ends stay. */
export function thinLine(line: XY, least: number): number[] {
  const out: number[] = [];
  const n = line.length / 2;
  let lx = Infinity;
  let ly = Infinity;
  for (let i = 0; i < n; i++) {
    const x = line[i * 2]!;
    const y = line[i * 2 + 1]!;
    if (i > 0 && i < n - 1 && Math.hypot(x - lx, y - ly) < least) continue;
    out.push(x, y);
    lx = x;
    ly = y;
  }
  return out;
}

/** `line` with its corners eased, `passes` times over its neighbors; the ends stay. */
export function easeLine(line: number[], passes: number): number[] {
  let a = line;
  for (let p = 0; p < passes; p++) {
    const b = a.slice();
    for (let i = 2; i + 3 < a.length; i++) b[i] = 0.25 * a[i - 2]! + 0.5 * a[i]! + 0.25 * a[i + 2]!;
    a = b;
  }
  return a;
}

export const lengthOf = (line: XY): number => {
  let s = 0;
  for (let i = 2; i + 1 < line.length; i += 2)
    s += Math.hypot(line[i]! - line[i - 2]!, line[i + 1]! - line[i - 1]!);
  return s;
};

export interface StrokeLook {
  /** How much the weight swells and thins, 0..1. */
  swell?: number;
  /** The share of the length over which each end thins to a point. */
  taper?: number;
}

/** A pen over one canvas; `u` is the picture's unit: 1 on a sheet of 1024 pixels. */
export class Pen {
  constructor(
    readonly ctx: Ctx,
    readonly noise: SoftNoise,
    readonly u: number,
  ) {}

  /** The hand's quiver: the same for everything drawn at a place, so what touches still does. */
  quiver(x: number, y: number): [number, number] {
    const k = 1 / (34 * this.u);
    const a = 0.85 * this.u;
    return [
      x + a * this.noise.value(x * k, y * k),
      y + a * this.noise.value(x * k + 57.3, y * k + 11.9),
    ];
  }

  /** Adds `line` to `path`, quivering. */
  trace(path: Path2D, line: XY, closed = false): void {
    for (let i = 0; i + 1 < line.length; i += 2) {
      const [x, y] = this.quiver(line[i]!, line[i + 1]!);
      if (i === 0) path.moveTo(x, y);
      else path.lineTo(x, y);
    }
    if (closed) path.closePath();
  }

  /**
   * A stroke of weight `width` (one for the whole line or one a point) as a filled shape, added to
   * `path`: fill it with the nonzero rule.
   */
  stroke(path: Path2D, line: XY, width: number | ArrayLike<number>, look: StrokeLook = {}): void {
    const n = line.length / 2;
    if (n < 2) return;
    const { swell = 0.35, taper = 0 } = look;
    const total = taper > 0 ? lengthOf(line) : 1;
    const k = 1 / (26 * this.u);
    const left: number[] = [];
    const right: number[] = [];
    let s = 0;
    for (let i = 0; i < n; i++) {
      const x = line[i * 2]!;
      const y = line[i * 2 + 1]!;
      const a = Math.max(0, i - 1) * 2;
      const b = Math.min(n - 1, i + 1) * 2;
      let dx = line[b]! - line[a]!;
      let dy = line[b + 1]! - line[a + 1]!;
      const l = Math.hypot(dx, dy) || 1;
      dx /= l;
      dy /= l;
      if (i > 0) s += Math.hypot(x - line[i * 2 - 2]!, y - line[i * 2 - 1]!);
      let w = (typeof width === 'number' ? width : width[i]!) / 2;
      // A broad stroke swells by no more than a middling one: its edges stay lines.
      if (swell > 0)
        w += swell * Math.min(w, 2.5 * this.u) * this.noise.value(x * k + 3.1, y * k - 8.7);
      if (taper > 0) {
        const t = Math.min(s, total - s) / (taper * total);
        if (t < 1) w *= 0.15 + 0.85 * Math.sqrt(Math.max(0, t));
      }
      const [qx, qy] = this.quiver(x, y);
      left.push(qx - dy * w, qy + dx * w);
      right.push(qx + dy * w, qy - dx * w);
    }
    path.moveTo(left[0]!, left[1]!);
    for (let i = 2; i < left.length; i += 2) path.lineTo(left[i]!, left[i + 1]!);
    for (let i = right.length - 2; i >= 0; i -= 2) path.lineTo(right[i]!, right[i + 1]!);
    path.closePath();
  }

  /** Draws `line` at once in `color`. */
  ink(line: XY, width: number | ArrayLike<number>, color: string, look: StrokeLook = {}): void {
    const p = new Path2D();
    this.stroke(p, line, width, look);
    this.ctx.fillStyle = color;
    this.ctx.fill(p);
  }
}

/**
 * The level `level` of a grid as lines, in the grid's coordinates (x along a row): closed where
 * they close, the higher side on the left of their way.
 */
export function contours(
  g: Float32Array,
  n: number,
  level: number,
): { points: number[]; closed: boolean }[] {
  // A crossing lies on a grid edge: 2 · index for the edge to the right of a sample, +1 upward.
  const next = new Map<number, number>();
  const starts = new Set<number>();
  const link = (a: number, b: number) => {
    next.set(a, b);
    starts.add(a);
  };
  for (let j = 0; j + 1 < n; j++)
    for (let i = 0; i + 1 < n; i++) {
      const o = j * n + i;
      const a = g[o]! > level;
      const b = g[o + 1]! > level;
      const c = g[o + n + 1]! > level;
      const d = g[o + n]! > level;
      const code = (a ? 1 : 0) | (b ? 2 : 0) | (c ? 4 : 0) | (d ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const S = 2 * o;
      const E = 2 * (o + 1) + 1;
      const N = 2 * (o + n);
      const W = 2 * o + 1;
      switch (code) {
        case 1:
          link(S, W);
          break;
        case 2:
          link(E, S);
          break;
        case 3:
          link(E, W);
          break;
        case 4:
          link(N, E);
          break;
        case 6:
          link(N, S);
          break;
        case 7:
          link(N, W);
          break;
        case 8:
          link(W, N);
          break;
        case 9:
          link(S, N);
          break;
        case 11:
          link(E, N);
          break;
        case 12:
          link(W, E);
          break;
        case 13:
          link(S, E);
          break;
        case 14:
          link(W, S);
          break;
        case 5:
        case 10: {
          const mid = (g[o]! + g[o + 1]! + g[o + n]! + g[o + n + 1]!) / 4 > level;
          if (code === 5) {
            if (mid) {
              link(S, E);
              link(N, W);
            } else {
              link(S, W);
              link(N, E);
            }
          } else if (mid) {
            link(W, S);
            link(E, N);
          } else {
            link(E, S);
            link(W, N);
          }
          break;
        }
      }
    }
  const ended = new Set(next.values());
  const out: { points: number[]; closed: boolean }[] = [];
  const at = (e: number, pts: number[]) => {
    const o = e >> 1;
    const i = o % n;
    const j = (o - i) / n;
    const other = e & 1 ? o + n : o + 1;
    const t = (level - g[o]!) / (g[other]! - g[o]!);
    if (e & 1) pts.push(i, j + t);
    else pts.push(i + t, j);
  };
  const follow = (from: number) => {
    const points: number[] = [];
    let e: number | undefined = from;
    let closed = false;
    while (e !== undefined && starts.has(e)) {
      starts.delete(e);
      at(e, points);
      e = next.get(e);
      if (e === from) closed = true;
    }
    if (!closed && e !== undefined) at(e, points);
    if (points.length >= 4) out.push({ points, closed });
  };
  for (const e of [...starts]) if (!ended.has(e)) follow(e);
  for (const e of [...starts]) if (starts.has(e)) follow(e);
  return out;
}

/** Bilinear value of a grid of n × n at (x, y) in its coordinates, clamped. */
export function gridAt(g: ArrayLike<number>, n: number, x: number, y: number): number {
  const i = Math.min(n - 2, Math.max(0, Math.floor(x)));
  const j = Math.min(n - 2, Math.max(0, Math.floor(y)));
  const u = Math.min(1, Math.max(0, x - i));
  const v = Math.min(1, Math.max(0, y - j));
  const o = j * n + i;
  return (
    (g[o]! * (1 - u) + g[o + 1]! * u) * (1 - v) + (g[o + n]! * (1 - u) + g[o + n + 1]! * u) * v
  );
}
