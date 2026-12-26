/**
 * Lines and boxes in a settlement's plane: arc lengths along streets, smoothing, nearest points
 * and the overlap of houses. Polylines are flat [x0, y0, x1, y1, …] arrays in meters.
 */
import * as exact from '../../../core/exact';
import type { Poly } from '../geom';

/** A number times itself. */
export const sq = (v: number): number => v * v;

/** A place on a line: the point, the unit tangent and the arc length from the line's start (m). */
export interface OnLine {
  x: number;
  y: number;
  tx: number;
  ty: number;
  a: number;
}

/** Arc length (m) at each point of a polyline; the last is its length. */
export function arcs(p: ArrayLike<number>): number[] {
  const out = [0];
  for (let i = 2; i + 1 < p.length; i += 2)
    out.push(out[out.length - 1]! + exact.hypot(p[i]! - p[i - 2]!, p[i + 1]! - p[i - 1]!));
  return out;
}

/** The segment of a line that holds arc length `a`. */
function segmentAt(s: readonly number[], a: number): number {
  let lo = 0;
  let hi = s.length - 2;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (s[m]! <= a) lo = m;
    else hi = m - 1;
  }
  return Math.max(0, lo);
}

/** The point at arc length `a`, with the tangent smoothed over the bend at a vertex. */
export function onLine(p: readonly number[], s: readonly number[], a: number): OnLine {
  const n = s.length;
  const L = s[n - 1]!;
  const at = Math.max(0, Math.min(L, a));
  const i = segmentAt(s, at);
  const d = Math.max(1e-9, s[i + 1]! - s[i]!);
  const t = (at - s[i]!) / d;
  const x = p[i * 2]! + (p[i * 2 + 2]! - p[i * 2]!) * t;
  const y = p[i * 2 + 1]! + (p[i * 2 + 3]! - p[i * 2 + 1]!) * t;
  // Vertex tangents average their two segments; along a segment they blend.
  const w0 = 0.5 * Math.max(0, 1 - 2 * t);
  const w1 = 0.5 * Math.max(0, 2 * t - 1);
  const near = i > 0 && w0 > 0 ? i - 1 : i + 2 < n && w1 > 0 ? i + 1 : i;
  const w = w0 + w1;
  const e = Math.max(1e-9, s[near + 1]! - s[near]!);
  let tx =
    ((p[i * 2 + 2]! - p[i * 2]!) / d) * (1 - w) + ((p[near * 2 + 2]! - p[near * 2]!) / e) * w;
  let ty =
    ((p[i * 2 + 3]! - p[i * 2 + 1]!) / d) * (1 - w) +
    ((p[near * 2 + 3]! - p[near * 2 + 1]!) / e) * w;
  const l = exact.hypot(tx, ty) || 1;
  tx /= l;
  ty /= l;
  return { x, y, tx, ty, a: at };
}

/** The same line with points every `step` m or so, its ends kept. */
export function resample(p: readonly number[], step: number): number[] {
  const s = arcs(p);
  const L = s[s.length - 1]!;
  const n = Math.max(1, Math.round(L / step));
  const out: number[] = [];
  for (let k = 0; k <= n; k++) {
    const a = (L * k) / n;
    const i = segmentAt(s, a);
    const t = (a - s[i]!) / Math.max(1e-9, s[i + 1]! - s[i]!);
    out.push(
      p[i * 2]! + (p[i * 2 + 2]! - p[i * 2]!) * t,
      p[i * 2 + 1]! + (p[i * 2 + 3]! - p[i * 2 + 1]!) * t,
    );
  }
  return out;
}

/** Pulls every inner point toward its neighbors' middle, `times` over; the ends stay. */
export function relax(p: readonly number[], times: number): number[] {
  let q = p.slice();
  for (let k = 0; k < times; k++) {
    const r = q.slice();
    for (let i = 2; i + 3 < q.length; i++) r[i] = 0.5 * q[i]! + 0.25 * (q[i - 2]! + q[i + 2]!);
    q = r;
  }
  return q;
}

/** The nearest place on a line, its distance, and the side: 1 on the left of its direction, −1 right. */
export function nearestOn(
  p: readonly number[],
  s: readonly number[],
  x: number,
  y: number,
): { d: number; a: number; x: number; y: number; side: number } {
  let least = Infinity;
  let seg = 0;
  let at = 0;
  for (let i = 0; i + 3 < p.length; i += 2) {
    const ax = p[i]!;
    const ay = p[i + 1]!;
    const dx = p[i + 2]! - ax;
    const dy = p[i + 3]! - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
    const ex = x - ax - t * dx;
    const ey = y - ay - t * dy;
    const d2 = ex * ex + ey * ey;
    if (d2 >= least) continue;
    least = d2;
    seg = i;
    at = t;
  }
  const dx = p[seg + 2]! - p[seg]!;
  const dy = p[seg + 3]! - p[seg + 1]!;
  return {
    d: Math.sqrt(least),
    a: s[seg / 2]! + (s[seg / 2 + 1]! - s[seg / 2]!) * at,
    x: p[seg]! + dx * at,
    y: p[seg + 1]! + dy * at,
    side: dx * (y - p[seg + 1]!) - dy * (x - p[seg]!) >= 0 ? 1 : -1,
  };
}

/** The part of a line between two arc lengths. */
export function cut(p: readonly number[], s: readonly number[], a0: number, a1: number): number[] {
  const p0 = onLine(p, s, a0);
  const p1 = onLine(p, s, a1);
  const out = [p0.x, p0.y];
  for (let i = 0; i < s.length; i++)
    if (s[i]! > a0 + 0.05 && s[i]! < a1 - 0.05) out.push(p[i * 2]!, p[i * 2 + 1]!);
  out.push(p1.x, p1.y);
  return out;
}

export function reversed(p: readonly number[]): number[] {
  const out: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) out.push(p[i]!, p[i + 1]!);
  return out;
}

/** A footprint: center, unit axis u, half sizes along u and v. */
export interface Footprint {
  x: number;
  y: number;
  ux: number;
  uy: number;
  hu: number;
  hv: number;
}

export function footprint(x: number, y: number, angle: number, hu: number, hv: number): Footprint {
  return { x, y, ux: exact.cos(angle), uy: exact.sin(angle), hu, hv };
}

/** The four corners, counterclockwise from (−u, −v). */
export function footprintCorners(b: Footprint, grow = 0): Poly {
  const hu = b.hu + grow;
  const hv = b.hv + grow;
  const out: Poly = [];
  for (const [i, j] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ] as const)
    out.push(b.x + i * hu * b.ux - j * hv * b.uy, b.y + i * hu * b.uy + j * hv * b.ux);
  return out;
}

/** Whether two footprints come closer than `gap` m (along their axes; negative allows a lap). */
export function footprintsMeet(a: Footprint, b: Footprint, gap: number): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const reach = exact.hypot(a.hu, a.hv) + exact.hypot(b.hu, b.hv) + Math.max(0, gap);
  if (dx * dx + dy * dy > reach * reach) return false;
  const c = Math.abs(a.ux * b.ux + a.uy * b.uy);
  const s = Math.abs(a.ux * b.uy - a.uy * b.ux);
  if (Math.abs(dx * a.ux + dy * a.uy) >= a.hu + b.hu * c + b.hv * s + gap) return false;
  if (Math.abs(-dx * a.uy + dy * a.ux) >= a.hv + b.hu * s + b.hv * c + gap) return false;
  if (Math.abs(dx * b.ux + dy * b.uy) >= b.hu + a.hu * c + a.hv * s + gap) return false;
  if (Math.abs(-dx * b.uy + dy * b.ux) >= b.hv + a.hu * s + a.hv * c + gap) return false;
  return true;
}

/** The convex hull of points, counterclockwise. */
export function hull(p: readonly number[]): Poly {
  const pts: [number, number][] = [];
  for (let i = 0; i + 1 < p.length; i += 2) pts.push([p[i]!, p[i + 1]!]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return p.slice();
  const half = (list: [number, number][]): [number, number][] => {
    const h: [number, number][] = [];
    for (const q of list) {
      while (h.length > 1) {
        const a = h[h.length - 2]!;
        const b = h[h.length - 1]!;
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        h.pop();
      }
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(pts), ...half(pts.reverse())].flat();
}
