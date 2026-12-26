/**
 * What lies near a place in a trail's plane (WP-2.124): discs that are closed, and the lines laid
 * before, both looked up by square bins.
 */

/** The way from a to b in the plane (m). */
export function planeDistance(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  return Math.sqrt(dx * dx + dy * dy);
}

/** How far a place lies off the straight way from a to b (m). */
export function offWay(
  [x, y]: readonly [number, number],
  [ax, ay]: readonly [number, number],
  [bx, by]: readonly [number, number],
): number {
  const [dx, dy] = [bx - ax, by - ay];
  const l2 = dx * dx + dy * dy;
  const s = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2));
  return planeDistance(ax + dx * s, ay + dy * s, x, y);
}

/** A bin's number; the plane reaches 32 768 bins either way. */
const binOf = (i: number, j: number): number => (j + 32768) * 65536 + i + 32768;

/** Closed discs. */
export class DiscIndex {
  size = 0;
  private readonly bins = new Map<number, [number, number, number][]>();

  constructor(private readonly bin: number) {}

  add(x: number, y: number, r: number): void {
    this.size++;
    // `hits` looks every 4 m along a way, so 2 m off its nearest place at most.
    const reach = r + 2;
    const at = (v: number) => Math.floor(v / this.bin);
    for (let j = at(y - reach); j <= at(y + reach); j++)
      for (let i = at(x - reach); i <= at(x + reach); i++) {
        const k = binOf(i, j);
        const list = this.bins.get(k);
        if (list) list.push([x, y, r]);
        else this.bins.set(k, [[x, y, r]]);
      }
  }

  /** Whether the straight way from a to b comes into a disc. */
  hits(ax: number, ay: number, bx: number, by: number): boolean {
    if (this.size === 0) return false;
    const dx = bx - ax;
    const dy = by - ay;
    const l2 = dx * dx + dy * dy;
    const n = Math.ceil(Math.sqrt(l2) / 4);
    let last = -1;
    for (let q = 0; q <= n; q++) {
      const t = n === 0 ? 0 : q / n;
      const k = binOf(Math.floor((ax + dx * t) / this.bin), Math.floor((ay + dy * t) / this.bin));
      if (k === last) continue;
      last = k;
      for (const [x, y, r] of this.bins.get(k) ?? []) {
        const s = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2));
        const ox = ax + dx * s - x;
        const oy = ay + dy * s - y;
        if (ox * ox + oy * oy < r * r) return true;
      }
    }
    return false;
  }
}

/** A place on a rail: which line, how far along it (m), and how far off it the place asked is (m). */
export interface RailSpot {
  line: number;
  s: number;
  off: number;
  x: number;
  y: number;
}

/** The lines laid before, roads and paths on the ground: a trail takes to one that lies near. */
export class RailIndex {
  /** How near a place counts as on a rail (m), and the bins' side. */
  static readonly near = 6;
  private static readonly bin = 32;
  /** Per segment: ax, ay, bx, by, the line, and the length along the line to a. */
  private readonly segments: number[] = [];
  private readonly bins = new Map<number, number[]>();

  /** `points`: x, y pairs in the plane, NaN between two lines. */
  constructor(points: Float32Array) {
    let line = 0;
    let s = 0;
    const b = RailIndex.bin;
    for (let k = 2; k + 1 < points.length; k += 2) {
      const [ax, ay, bx, by] = [points[k - 2]!, points[k - 1]!, points[k]!, points[k + 1]!];
      if (Number.isNaN(bx) || Number.isNaN(ax)) {
        if (Number.isNaN(bx)) line++;
        s = 0;
        continue;
      }
      const id = this.segments.length / 6;
      this.segments.push(ax, ay, bx, by, line, s);
      const length = planeDistance(ax, ay, bx, by);
      s += length;
      const n = Math.max(1, Math.ceil((2 * length) / b));
      const seen = new Set<number>();
      for (let q = 0; q <= n; q++) {
        const i = Math.floor((ax + ((bx - ax) * q) / n) / b);
        const j = Math.floor((ay + ((by - ay) * q) / n) / b);
        // Every bin round it, so a place's own bin holds all that is near it.
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) seen.add(binOf(i + di, j + dj));
      }
      for (const key of seen) {
        const list = this.bins.get(key);
        if (list) list.push(id);
        else this.bins.set(key, [id]);
      }
    }
  }

  get empty(): boolean {
    return this.segments.length === 0;
  }

  /** The nearest place on a rail within `within` m (at most 32); of one line only, where given. */
  spot(x: number, y: number, within: number = RailIndex.near, only = -1): RailSpot | null {
    const b = RailIndex.bin;
    const list = this.bins.get(binOf(Math.floor(x / b), Math.floor(y / b)));
    let best: RailSpot | null = null;
    for (const id of list ?? []) {
      const S = this.segments;
      const line = S[id * 6 + 4]!;
      if (only >= 0 && line !== only) continue;
      const ax = S[id * 6]!;
      const ay = S[id * 6 + 1]!;
      const dx = S[id * 6 + 2]! - ax;
      const dy = S[id * 6 + 3]! - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2));
      const px = ax + dx * t;
      const py = ay + dy * t;
      const off = planeDistance(px, py, x, y);
      if (off > within || (best && off >= best.off)) continue;
      best = { line, s: S[id * 6 + 5]! + t * Math.sqrt(l2), off, x: px, y: py };
    }
    return best;
  }

  /** The place `s` m along a line, one of `spot`'s. */
  at(line: number, s: number): readonly [number, number] {
    const S = this.segments;
    // The last segment of the line that begins at `s` or before.
    let lo = 0;
    let hi = S.length / 6 - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      const l = S[mid * 6 + 4]!;
      if (l < line || (l === line && S[mid * 6 + 5]! <= s)) lo = mid;
      else hi = mid - 1;
    }
    const [ax, ay, bx, by] = [S[lo * 6]!, S[lo * 6 + 1]!, S[lo * 6 + 2]!, S[lo * 6 + 3]!];
    const length = planeDistance(ax, ay, bx, by);
    const t = length === 0 ? 0 : Math.min(1, Math.max(0, (s - S[lo * 6 + 5]!) / length));
    return [ax + (bx - ax) * t, ay + (by - ay) * t];
  }

  near(x: number, y: number): boolean {
    return !this.empty && this.spot(x, y) !== null;
  }

  /** Whether a rail passes through the bin of `bin` m side at a place: the guide's nodes. */
  through(x: number, y: number): boolean {
    return !this.empty && this.spot(x, y, RailIndex.bin * 0.7) !== null;
  }
}
