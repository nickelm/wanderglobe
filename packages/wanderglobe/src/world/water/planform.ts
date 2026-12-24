/**
 * The planform of the rivers: each polyline of the network from its cells to a smooth centerline.
 * The cells' staircase is smoothed and rounded, every river wanders a little, and lowland reaches
 * meander (`meanders.ts`). Ends stay in place, so confluences and mouths do not move.
 *
 * A point is [x, y, z, width (m), u, a]: `u` is its place among the points of `Rivers`, through
 * which every attribute planned per cell is read back, and `a` its place among its axis' sections
 * (`axis.ts`), for the ground and the room there. A line that has migrated holds a seventh field,
 * the ground it lately crossed (`MeanderResult`).
 */
import { chaikin, smoothPlanform } from '../riverIndex';
import type { Rivers } from '../rivers';
import { hash3, noise1 } from './hash';
import { hypot as hypot3 } from '../../core/exact';

export type PlanPoint = number[];

/** Angle-length (m) between two points. */
export function gap(a: readonly number[], b: readonly number[], radius: number): number {
  return hypot3(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) * radius;
}

/** Cumulative lengths (m) along a line. */
export function stationsOf(line: readonly number[][], radius: number): Float64Array {
  const s = new Float64Array(line.length);
  for (let i = 1; i < line.length; i++) s[i] = s[i - 1]! + gap(line[i - 1]!, line[i]!, radius);
  return s;
}

/** The median distance (m) between consecutive points of the network. */
export function networkSpacing(rivers: Rivers, radius: number): number {
  const gaps: number[] = [];
  const p = rivers.points;
  for (let k = 0; k < rivers.count; k++)
    for (let i = rivers.offsets[k]! + 1; i < rivers.offsets[k + 1]!; i++)
      gaps.push(
        hypot3(
          p[i * 3]! - p[i * 3 - 3]!,
          p[i * 3 + 1]! - p[i * 3 - 2]!,
          p[i * 3 + 2]! - p[i * 3 - 1]!,
        ) * radius,
      );
  gaps.sort((a, b) => a - b);
  return gaps.length ? gaps[gaps.length >> 1]! : 0;
}

/** Polyline k smoothed and rounded: the line its valley's axis is looked for along. */
export function smoothLine(
  rivers: Rivers,
  width: Float32Array,
  k: number,
  radius: number,
  spacing: number,
): PlanPoint[] {
  const pts: PlanPoint[] = [];
  for (let p = rivers.offsets[k]!; p < rivers.offsets[k + 1]!; p++)
    pts.push([
      rivers.points[p * 3]!,
      rivers.points[p * 3 + 1]!,
      rivers.points[p * 3 + 2]!,
      width[p]!,
      p,
    ]);
  return chaikin(smoothPlanform(pts, 0.7 * spacing, radius), 2);
}

/**
 * A line resampled along a Catmull–Rom curve through its points at about `step(width)` meters,
 * with a finer wander of its own: up to `swing(p)` m sideways at 9 and 4 widths' wavelength, and up
 * to `wander(p)` m over half a kilometer and less, whatever the width, so a valley winds between
 * spurs. The ends keep their places.
 */
export function resampleCurve(
  line: readonly PlanPoint[],
  id: number,
  radius: number,
  step: (width: number) => number,
  swing: (p: PlanPoint) => number,
  salt: number,
  wander: ((p: PlanPoint) => number) | null = null,
): PlanPoint[] {
  const n = line.length;
  if (n < 2) return line.map((p) => [...p]);
  const out: PlanPoint[] = [];
  let s = 0;
  // The span before each point, with none before the first and after the last.
  const spans = new Float64Array(n + 1);
  let total = 0;
  for (let i = 1; i < n; i++) total += spans[i] = gap(line[i - 1]!, line[i]!, radius);
  for (let i = 0; i + 1 < n; i++) {
    const p0 = line[Math.max(0, i - 1)]!;
    const p1 = line[i]!;
    const p2 = line[i + 1]!;
    const p3 = line[Math.min(n - 1, i + 2)]!;
    const len = spans[i + 1]!;
    const cuts = Math.max(1, Math.ceil(len / step(0.5 * (p1[3]! + p2[3]!))));
    // Centripetal-like tangents scaled to the span, so uneven spacing makes no loops.
    const la = Math.max(spans[i]!, 1e-6);
    const lb = Math.max(spans[i + 2]!, 1e-6);
    const ka = i === 0 ? 1 : len / (la + len);
    const kb = i + 2 >= n ? 1 : len / (lb + len);
    for (let c = i === 0 ? 0 : 1; c <= cuts; c++) {
      const t = c / cuts;
      const t2 = t * t;
      const t3 = t2 * t;
      const h1 = 2 * t3 - 3 * t2 + 1;
      const h2 = -2 * t3 + 3 * t2;
      const m1 = t3 - 2 * t2 + t;
      const m2 = t3 - t2;
      const q: PlanPoint = [0, 0, 0, 0, 0, 0];
      for (let d = 0; d < 3; d++)
        q[d] =
          h1 * p1[d]! +
          h2 * p2[d]! +
          m1 * ka * (i === 0 ? p2[d]! - p1[d]! : p2[d]! - p0[d]!) +
          m2 * kb * (i + 2 >= n ? p2[d]! - p1[d]! : p3[d]! - p1[d]!);
      q[3] = p1[3]! + (p2[3]! - p1[3]!) * t;
      q[4] = p1[4]! + (p2[4]! - p1[4]!) * t;
      // The section and, where the line has it, the ground lately crossed (`meanders.ts`).
      for (let d = 5; d < p1.length; d++) q[d] = p1[d]! + (p2[d]! - p1[d]!) * t;
      const l = hypot3(q[0]!, q[1]!, q[2]!);
      q[0]! /= l;
      q[1]! /= l;
      q[2]! /= l;
      const w = q[3]!;
      const at = s + t * len;
      const ends = Math.min(at, total - at);
      const amount = swing(q) * Math.min(1, Math.max(0, ends) / (8 * w));
      const broad = wander ? wander(q) * Math.min(1, Math.max(0, ends) / 700) : 0;
      if ((amount > 0 || broad > 0) && ends > 0) {
        // Sideways: across the span, in the tangent plane.
        const tx = p2[0]! - p1[0]!;
        const ty = p2[1]! - p1[1]!;
        const tz = p2[2]! - p1[2]!;
        let nx = q[1]! * tz - q[2]! * ty;
        let ny = q[2]! * tx - q[0]! * tz;
        let nz = q[0]! * ty - q[1]! * tx;
        const nl = hypot3(nx, ny, nz) || 1;
        nx /= nl;
        ny /= nl;
        nz /= nl;
        const y =
          (amount *
            (noise1(at / (9 * w), id, salt) + 0.45 * noise1(at / (4 * w), id, salt ^ 0x51ed)) +
            broad *
              (noise1(at / 560, id, salt ^ 0x2c9) + 0.5 * noise1(at / 240, id, salt ^ 0x6b3))) /
          radius;
        q[0]! += y * nx;
        q[1]! += y * ny;
        q[2]! += y * nz;
      }
      out.push(q);
    }
    s += len;
  }
  out[0] = [...line[0]!];
  out[out.length - 1] = [...line[n - 1]!];
  return out;
}

/** A number per river in [0, 1), for its patterns' phases. */
export function riverPhase(id: number, salt: number): number {
  return hash3(id, 77, salt);
}
