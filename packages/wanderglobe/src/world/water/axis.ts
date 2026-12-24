/**
 * The valley's axis: each river's line laid along the lowest ground near its cells. The network's
 * lines run through cell centers 1.5 km apart, and smoothing such a line cuts its corners, so a
 * river would climb the spurs its valley bends round. Here the smoothed line is sampled with a
 * cross-section of the global ground at every step, and the axis takes the cheapest way along the
 * sections' floors (dynamic programming over the offsets, so the choice is the best one, the same
 * on every machine). The sections also give the room a river has to swing in.
 */
import * as exact from '../../core/exact';
import type { Vec3d } from '../../core/vec3d';
import { Vec3d as Vec } from '../../core/vec3d';
import { hypot as hypot3 } from '../../core/exact';
import { gap } from './planform';
import type { PlanPoint } from './planform';

export const AXIS_TUNING = {
  /** Distance between sections along the line (m). */
  step: 230,
  /** Offsets either side, and the spacing between them: base + perWidth · width (m). */
  offsets: 6,
  spacing: 130,
  spacingPerWidth: 0.4,
  /** Rise (m) that costs as much as one offset of sideways step per section. */
  rise: 2.5,
  /** Rise (m) that costs as much as lying the whole reach off the line. */
  stray: 3,
  /** A river's valley floor ends where the ground stands this high over its axis (m). */
  wall: 5,
};

export interface ValleyAxis {
  /** [x, y, z, width, u] per section, laid on the floor. */
  points: PlanPoint[];
  /** Distance along the axis (m). */
  s: Float64Array;
  /** The global ground on the axis (m). */
  ground: Float32Array;
  /** Room to the left and to the right before the valley's side (m). */
  left: Float32Array;
  right: Float32Array;
}

export function fitAxis(
  line: readonly PlanPoint[],
  radius: number,
  ground: (d: Readonly<Vec3d>) => number,
): ValleyAxis {
  const t = AXIS_TUNING;
  // Even sections along the line.
  const sec: PlanPoint[] = [];
  const total = line.reduce((a, p, i) => (i ? a + gap(line[i - 1]!, p, radius) : 0), 0);
  const n = Math.max(3, Math.round(total / t.step) + 1);
  const step = total / (n - 1);
  let i = 1;
  let at = 0;
  let len = gap(line[0]!, line[1]!, radius);
  for (let k = 0; k < n; k++) {
    const x = Math.min(total, k * step);
    while (i < line.length - 1 && at + len < x) {
      at += len;
      i++;
      len = gap(line[i - 1]!, line[i]!, radius);
    }
    const f = len > 0 ? Math.min(1, (x - at) / len) : 0;
    const a = line[i - 1]!;
    const b = line[i]!;
    const q = a.map((v, j) => v + (b[j]! - v) * f);
    const l = hypot3(q[0]!, q[1]!, q[2]!);
    q[0]! /= l;
    q[1]! /= l;
    q[2]! /= l;
    sec.push(q);
  }
  sec[n - 1] = [...line[line.length - 1]!];
  const m = 2 * t.offsets + 1;
  const h = new Float64Array(n * m);
  const normal: Vec3d[] = [];
  const gapOf = new Float64Array(n);
  const p = new Vec();
  for (let k = 0; k < n; k++) {
    const a = sec[Math.max(0, k - 1)]!;
    const b = sec[Math.min(n - 1, k + 1)]!;
    const c = sec[k]!;
    const nn = new Vec(c[0]!, c[1]!, c[2]!)
      .cross(new Vec(b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!))
      .normalize();
    normal.push(nn);
    gapOf[k] = t.spacing + t.spacingPerWidth * c[3]!;
    for (let j = 0; j < m; j++) {
      const y = ((j - t.offsets) * gapOf[k]!) / radius;
      p.set(c[0]! + y * nn.x, c[1]! + y * nn.y, c[2]! + y * nn.z).normalize();
      h[k * m + j] = Math.max(0, ground(p));
    }
  }
  // The cheapest way along the floors, both ends on the line.
  const cost = new Float64Array(n * m).fill(Infinity);
  const from = new Int8Array(n * m);
  cost[t.offsets] = 0;
  for (let k = 1; k < n; k++) {
    let low = Infinity;
    for (let j = 0; j < m; j++) low = Math.min(low, h[k * m + j]!);
    for (let j = 0; j < m; j++) {
      if (k === n - 1 && j !== t.offsets) continue;
      const own =
        (h[k * m + j]! - low) / t.rise +
        exact.pow((j - t.offsets) / t.offsets, 2) * (t.stray / t.rise);
      let best = Infinity;
      let who = j;
      for (let q = Math.max(0, j - 3); q <= Math.min(m - 1, j + 3); q++) {
        const c = cost[(k - 1) * m + q]! + exact.pow(j - q, 2);
        if (c < best) {
          best = c;
          who = q;
        }
      }
      cost[k * m + j] = best + own;
      from[k * m + j] = who;
    }
  }
  const y = new Float64Array(n);
  let j = t.offsets;
  if (!Number.isFinite(cost[(n - 1) * m + j]!)) return plain(sec, h, m, gapOf, radius);
  for (let k = n - 1; k >= 0; k--) {
    y[k] = j - t.offsets;
    j = from[k * m + j]!;
  }
  // The choice is in whole offsets: smooth it to a curve, ends held.
  for (let pass = 0; pass < 4; pass++) {
    let prev = y[0]!;
    for (let k = 1; k + 1 < n; k++) {
      const here = y[k]!;
      y[k] = 0.25 * prev + 0.5 * here + 0.25 * y[k + 1]!;
      prev = here;
    }
  }
  return lay(sec, y, h, m, gapOf, normal, radius);
}

function plain(
  sec: PlanPoint[],
  h: Float64Array,
  m: number,
  gapOf: Float64Array,
  radius: number,
): ValleyAxis {
  return lay(sec, new Float64Array(sec.length), h, m, gapOf, null, radius);
}

function lay(
  sec: PlanPoint[],
  y: Float64Array,
  h: Float64Array,
  m: number,
  gapOf: Float64Array,
  normal: Vec3d[] | null,
  radius: number,
): ValleyAxis {
  const n = sec.length;
  const c = (m - 1) / 2;
  const ground = new Float32Array(n);
  const left = new Float32Array(n);
  const right = new Float32Array(n);
  const s = new Float64Array(n);
  const points: PlanPoint[] = [];
  const read = (k: number, x: number) => {
    const q = Math.min(m - 1.001, Math.max(0, x + c));
    const i = Math.floor(q);
    return h[k * m + i]! + (h[k * m + i + 1]! - h[k * m + i]!) * (q - i);
  };
  for (let k = 0; k < n; k++) {
    const g = read(k, y[k]!);
    ground[k] = g;
    const side = (sign: number) => {
      const reach = c - sign * y[k]!;
      for (let d = 0.5; d <= reach; d += 0.5)
        if (read(k, y[k]! + sign * d) > g + AXIS_TUNING.wall) return (d - 0.5) * gapOf[k]!;
      return Math.max(0, reach) * gapOf[k]!;
    };
    left[k] = side(1);
    right[k] = side(-1);
    const q = [...sec[k]!];
    if (normal && y[k] !== 0) {
      const o = (y[k]! * gapOf[k]!) / radius;
      q[0]! += o * normal[k]!.x;
      q[1]! += o * normal[k]!.y;
      q[2]! += o * normal[k]!.z;
      const l = hypot3(q[0]!, q[1]!, q[2]!);
      q[0]! /= l;
      q[1]! /= l;
      q[2]! /= l;
    }
    points.push(q);
    if (k > 0) s[k] = s[k - 1]! + gap(points[k - 1]!, q, radius);
  }
  return { points, s, ground, left, right };
}
