/**
 * The roads as they are laid, for the map's nearest band (WP-2.295): the aligned record's lines,
 * simplified to what the round map can show. Pure TypeScript.
 */
import { CROSSING_FIELDS, NETWORK } from '../../../world/networks/link';
import type { Alignments } from '../../../world/networks/alignments';
import { MAX_STEP } from '../overlays/mapOverlayModel';

/** A laid road: unit directions, and the road's height at each (m). */
export interface RoadLine {
  points: Float64Array;
  heights: Float32Array;
}

/**
 * Simplification error (m). The round map at its closest shows some 36 m to the pixel, from a
 * picture of 80 m to the pixel.
 */
export const ROAD_SIMPLIFY = 40;

/** Marks in `keep` the points of a..b that stay (Ramer–Douglas–Peucker, in the link's own frame). */
function mark(o: Float32Array, a: number, b: number, error: number, keep: Uint8Array): void {
  const todo = [a, b];
  const most = error * error;
  keep[0] = keep[b - a] = 1;
  while (todo.length > 0) {
    const hi = todo.pop()!;
    const lo = todo.pop()!;
    if (hi - lo < 2) continue;
    const [ax, ay, az] = [o[3 * lo]!, o[3 * lo + 1]!, o[3 * lo + 2]!];
    const [bx, by, bz] = [o[3 * hi]! - ax, o[3 * hi + 1]! - ay, o[3 * hi + 2]! - az];
    const long = bx * bx + by * by + bz * bz || 1;
    let worst = -1;
    let off = most;
    for (let i = lo + 1; i < hi; i++) {
      const px = o[3 * i]! - ax;
      const py = o[3 * i + 1]! - ay;
      const pz = o[3 * i + 2]! - az;
      const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / long));
      const dx = px - t * bx;
      const dy = py - t * by;
      const dz = pz - t * bz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d > off) {
        off = d;
        worst = i;
      }
    }
    if (worst < 0) continue;
    keep[worst - a] = 1;
    todo.push(lo, worst, worst, hi);
  }
}

/** The laid roads of a record by their index in the graph's road network, a line a link. */
export function laidRoads(al: Alignments): Map<number, RoadLine[]> {
  const out = new Map<number, RoadLine[]>();
  const R = al.radius;
  const o = al.offset;
  const step = MAX_STEP * R;
  for (let k = 0; k < al.count; k++) {
    if (al.network[k] !== NETWORK.Road) continue;
    const a = al.offsets[k]!;
    const b = al.offsets[k + 1]! - 1;
    if (b <= a) continue;
    const keep = new Uint8Array(b - a + 1);
    mark(o, a, b, ROAD_SIMPLIFY, keep);
    const points: number[] = [];
    const heights: number[] = [];
    let last = a;
    for (let i = a; i <= b; i++) {
      // A long straight keeps points of its own, to lie on the ground between its ends.
      const next = Math.min(b, i + 1);
      const far = Math.hypot(
        o[3 * next]! - o[3 * last]!,
        o[3 * next + 1]! - o[3 * last + 1]!,
        o[3 * next + 2]! - o[3 * last + 2]!,
      );
      if (!keep[i - a] && (far < step || i === last)) continue;
      last = i;
      const x = al.origin[3 * k]! + o[3 * i]!;
      const y = al.origin[3 * k + 1]! + o[3 * i + 1]!;
      const z = al.origin[3 * k + 2]! + o[3 * i + 2]!;
      const l = Math.hypot(x, y, z);
      points.push(x / l, y / l, z / l);
      heights.push(Math.max(0, al.design[i]!));
    }
    const line = { points: Float64Array.from(points), heights: Float32Array.from(heights) };
    const own = out.get(al.line[k]!);
    if (own) own.push(line);
    else out.set(al.line[k]!, [line]);
  }
  return out;
}

/** Where the laid roads cross water on a bridge of the graph's, by the bridge's index. */
export function laidBridges(al: Alignments): Map<number, [number, number, number]> {
  const out = new Map<number, [number, number, number]>();
  for (let c = 0; c < al.crossingBridge.length; c++) {
    const b = al.crossingBridge[c]!;
    if (b < 0 || al.network[al.crossingLink[c]!] !== NETWORK.Road) continue;
    const at = c * CROSSING_FIELDS + 1;
    const [x, y, z] = [al.crossings[at]!, al.crossings[at + 1]!, al.crossings[at + 2]!];
    const l = Math.hypot(x, y, z) || 1;
    out.set(b, [x / l, y / l, z / l]);
  }
  return out;
}
