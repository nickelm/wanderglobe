/** Nearest points, rays and mesh neighbors for the fitting of bodies and garments (P-051). */
import type { MeshData } from './skinMesh';

export interface SurfacePoint {
  /** The triangle, −1 where nothing was within reach. */
  triangle: number;
  point: [number, number, number];
  /** Shares of the triangle's three corners. */
  weights: [number, number, number];
  distance: number;
}

export interface RayHit {
  triangle: number;
  distance: number;
  /** The cosine between the ray and the triangle's normal: above 0 the ray leaves through it. */
  facing: number;
}

const LEAF = 6;

/** Triangles in a tree of boxes: the nearest point, and what a ray meets. */
export class TriangleTree {
  private readonly box: Float64Array;
  private readonly start: Int32Array;
  private readonly size: Int32Array;
  private readonly order: Int32Array;
  private nodes = 0;

  constructor(
    readonly position: Float32Array,
    readonly index: Uint32Array,
  ) {
    const n = index.length / 3;
    this.order = Int32Array.from({ length: n }, (_, i) => i);
    this.box = new Float64Array((4 * n + 4) * 6);
    this.start = new Int32Array(4 * n + 4);
    this.size = new Int32Array(4 * n + 4);
    const mid = new Float64Array(n * 3);
    for (let i = 0; i < n * 3; i++)
      for (let k = 0; k < 3; k++) mid[((i / 3) | 0) * 3 + k] += position[index[i] * 3 + k] / 3;
    if (n > 0) this.build(0, n, mid);
  }

  /** A node of leaf size, or one whose children are `start` and the node before it. */
  private build(from: number, to: number, mid: Float64Array): number {
    const node = this.nodes++;
    const b = this.box.subarray(node * 6, node * 6 + 6).fill(Infinity);
    b.fill(-Infinity, 3);
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = from; i < to; i++) {
      const t = this.order[i];
      for (let k = 0; k < 3; k++) {
        lo[k] = Math.min(lo[k], mid[t * 3 + k]);
        hi[k] = Math.max(hi[k], mid[t * 3 + k]);
        for (let c = 0; c < 3; c++) {
          const v = this.position[this.index[t * 3 + c] * 3 + k];
          b[k] = Math.min(b[k], v);
          b[3 + k] = Math.max(b[3 + k], v);
        }
      }
    }
    if (to - from <= LEAF) {
      this.start[node] = from;
      this.size[node] = to - from;
      return node;
    }
    let axis = 0;
    for (let k = 1; k < 3; k++) if (hi[k] - lo[k] > hi[axis] - lo[axis]) axis = k;
    this.order.subarray(from, to).sort((p, q) => mid[p * 3 + axis] - mid[q * 3 + axis] || p - q);
    const half = (from + to) >> 1;
    this.build(from, half, mid);
    this.start[node] = this.build(half, to, mid);
    return node;
  }

  private boxDistance(node: number, x: number, y: number, z: number): number {
    const b = this.box;
    const o = node * 6;
    const dx = Math.max(b[o] - x, 0, x - b[o + 3]);
    const dy = Math.max(b[o + 1] - y, 0, y - b[o + 4]);
    const dz = Math.max(b[o + 2] - z, 0, z - b[o + 5]);
    return dx * dx + dy * dy + dz * dz;
  }

  /** The nearest point of the surface to a point, among the triangles that `allow` admits. */
  nearest(
    x: number,
    y: number,
    z: number,
    reach = Infinity,
    allow?: (triangle: number) => boolean,
  ): SurfacePoint {
    const best: SurfacePoint = {
      triangle: -1,
      point: [x, y, z],
      weights: [1, 0, 0],
      distance: reach,
    };
    let limit = reach * reach;
    const stack = this.nodes > 0 ? [0] : [];
    while (stack.length > 0) {
      const node = stack.pop()!;
      if (this.boxDistance(node, x, y, z) >= limit) continue;
      if (this.size[node] === 0) {
        const [a, b] = [node + 1, this.start[node]];
        if (this.boxDistance(a, x, y, z) < this.boxDistance(b, x, y, z)) stack.push(b, a);
        else stack.push(a, b);
        continue;
      }
      for (let i = this.start[node]; i < this.start[node] + this.size[node]; i++) {
        const t = this.order[i];
        if (allow && !allow(t)) continue;
        const w = this.closest(t, x, y, z);
        const p = this.at(t, w);
        const d = (p[0] - x) ** 2 + (p[1] - y) ** 2 + (p[2] - z) ** 2;
        if (d < limit) {
          limit = d;
          best.triangle = t;
          best.point = p;
          best.weights = w;
        }
      }
    }
    best.distance = Math.sqrt(limit);
    return best;
  }

  /** The point of a triangle at the shares of its corners. */
  at(t: number, w: readonly [number, number, number]): [number, number, number] {
    const p = this.position;
    const [a, b, c] = [this.index[t * 3] * 3, this.index[t * 3 + 1] * 3, this.index[t * 3 + 2] * 3];
    const k = (i: number) => w[0] * p[a + i] + w[1] * p[b + i] + w[2] * p[c + i];
    return [k(0), k(1), k(2)];
  }

  /** The unit normal of a triangle. */
  normal(t: number): [number, number, number] {
    const p = this.position;
    const [a, b, c] = [this.index[t * 3] * 3, this.index[t * 3 + 1] * 3, this.index[t * 3 + 2] * 3];
    const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
    const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2]) || 1;
    return [n[0] / l, n[1] / l, n[2] / l];
  }

  private closest(t: number, x: number, y: number, z: number): [number, number, number] {
    const p = this.position;
    const [a, b, c] = [this.index[t * 3] * 3, this.index[t * 3 + 1] * 3, this.index[t * 3 + 2] * 3];
    const dot = (i: number, j: number, k: number, l: number) =>
      (p[i] - p[j]) * (p[k] - p[l]) +
      (p[i + 1] - p[j + 1]) * (p[k + 1] - p[l + 1]) +
      (p[i + 2] - p[j + 2]) * (p[k + 2] - p[l + 2]);
    const to = (i: number, j: number, k: number) =>
      (p[i] - p[j]) * (x - p[k]) +
      (p[i + 1] - p[j + 1]) * (y - p[k + 1]) +
      (p[i + 2] - p[j + 2]) * (z - p[k + 2]);
    const d1 = to(b, a, a);
    const d2 = to(c, a, a);
    if (d1 <= 0 && d2 <= 0) return [1, 0, 0];
    const d3 = to(b, a, b);
    const d4 = to(c, a, b);
    if (d3 >= 0 && d4 <= d3) return [0, 1, 0];
    const vc = d1 * d4 - d3 * d2;
    if (vc <= 0 && d1 >= 0 && d3 <= 0) {
      const v = d1 / (d1 - d3 || 1);
      return [1 - v, v, 0];
    }
    const d5 = to(b, a, c);
    const d6 = to(c, a, c);
    if (d6 >= 0 && d5 <= d6) return [0, 0, 1];
    const vb = d5 * d2 - d1 * d6;
    if (vb <= 0 && d2 >= 0 && d6 <= 0) {
      const w = d2 / (d2 - d6 || 1);
      return [1 - w, 0, w];
    }
    const va = d3 * d6 - d5 * d4;
    if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      const w = (d4 - d3) / (d4 - d3 + (d5 - d6) || 1);
      return [0, 1 - w, w];
    }
    const s = va + vb + vc;
    if (!(s > 0)) return dot(a, b, a, b) > 0 ? [1, 0, 0] : [0, 0, 1];
    return [va / s, vb / s, vc / s];
  }

  /** What a ray (unit direction) meets between two distances, nearest first. */
  ray(
    o: ArrayLike<number>,
    d: ArrayLike<number>,
    from = 0,
    to = Infinity,
    allow?: (triangle: number) => boolean,
  ): RayHit[] {
    const hits: RayHit[] = [];
    const p = this.position;
    const inverse = [1 / d[0], 1 / d[1], 1 / d[2]];
    const stack = this.nodes > 0 ? [0] : [];
    while (stack.length > 0) {
      const node = stack.pop()!;
      let near = from;
      let far = to;
      for (let k = 0; k < 3; k++) {
        const lo = this.box[node * 6 + k] - 1e-9;
        const hi = this.box[node * 6 + 3 + k] + 1e-9;
        if (d[k] === 0) {
          if (o[k] < lo || o[k] > hi) far = -1;
          continue;
        }
        const t0 = (lo - o[k]) * inverse[k];
        const t1 = (hi - o[k]) * inverse[k];
        near = Math.max(near, Math.min(t0, t1));
        far = Math.min(far, Math.max(t0, t1));
      }
      if (near > far) continue;
      if (this.size[node] === 0) {
        stack.push(node + 1, this.start[node]);
        continue;
      }
      for (let i = this.start[node]; i < this.start[node] + this.size[node]; i++) {
        const t = this.order[i];
        if (allow && !allow(t)) continue;
        const [a, b, c] = [
          this.index[t * 3] * 3,
          this.index[t * 3 + 1] * 3,
          this.index[t * 3 + 2] * 3,
        ];
        const [ux, uy, uz] = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
        const [vx, vy, vz] = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
        const [hx, hy, hz] = [d[1] * vz - d[2] * vy, d[2] * vx - d[0] * vz, d[0] * vy - d[1] * vx];
        const det = ux * hx + uy * hy + uz * hz;
        if (Math.abs(det) < 1e-14) continue;
        const [sx, sy, sz] = [o[0] - p[a], o[1] - p[a + 1], o[2] - p[a + 2]];
        const u = (sx * hx + sy * hy + sz * hz) / det;
        if (u < -1e-6 || u > 1 + 1e-6) continue;
        const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux];
        const v = (d[0] * qx + d[1] * qy + d[2] * qz) / det;
        if (v < -1e-6 || u + v > 1 + 1e-6) continue;
        const s = (vx * qx + vy * qy + vz * qz) / det;
        if (s < from || s > to) continue;
        const n = this.normal(t);
        hits.push({ triangle: t, distance: s, facing: n[0] * d[0] + n[1] * d[1] + n[2] * d[2] });
      }
    }
    return hits.sort((q, r) => q.distance - r.distance || q.triangle - r.triangle);
  }
}

/** The places of a mesh and their neighbors, for fields that must run smoothly over its seams. */
export interface PlaceGraph {
  /** The place of each vertex. */
  of: Int32Array;
  count: number;
  /** One vertex of each place. */
  vertex: Int32Array;
  /** Neighbors of place i: `next[start[i] .. start[i + 1]]`, with weights of one over length. */
  start: Int32Array;
  next: Int32Array;
  weight: Float64Array;
}

export function placeGraph(m: MeshData, places: { id: Int32Array; count: number }): PlaceGraph {
  const { id: of, count } = places;
  const vertex = new Int32Array(count).fill(-1);
  of.forEach((p, v) => {
    if (vertex[p] < 0) vertex[p] = v;
  });
  const near = Array.from({ length: count }, () => new Set<number>());
  for (let t = 0; t < m.index.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = of[m.index[t + k]];
      const b = of[m.index[t + ((k + 1) % 3)]];
      if (a === b) continue;
      near[a].add(b);
      near[b].add(a);
    }
  const start = new Int32Array(count + 1);
  near.forEach((s, i) => (start[i + 1] = start[i] + s.size));
  const next = new Int32Array(start[count]);
  const weight = new Float64Array(start[count]);
  near.forEach((s, i) => {
    let at = start[i];
    for (const j of [...s].sort((a, b) => a - b)) {
      let d = 0;
      for (let k = 0; k < 3; k++)
        d += (m.position[vertex[i] * 3 + k] - m.position[vertex[j] * 3 + k]) ** 2;
      next[at] = j;
      weight[at++] = 1 / Math.max(Math.sqrt(d), 1e-3);
    }
  });
  return { of, count, vertex, start, next, weight };
}

/** Averages a field over the neighbors, `rounds` times; `size` numbers a place. */
export function smoothField(
  g: PlaceGraph,
  field: Float64Array,
  rounds: number,
  size = 1,
  keep?: (place: number) => boolean,
): Float64Array {
  let a = Float64Array.from(field);
  let b = Float64Array.from(field);
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < g.count; i++) {
      if (keep?.(i) || g.start[i] === g.start[i + 1]) continue;
      let total = 0;
      for (let e = g.start[i]; e < g.start[i + 1]; e++) total += g.weight[e];
      for (let k = 0; k < size; k++) {
        let s = 0;
        for (let e = g.start[i]; e < g.start[i + 1]; e++)
          s += g.weight[e] * a[g.next[e] * size + k];
        b[i * size + k] = 0.5 * a[i * size + k] + (0.5 * s) / total;
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/** The least value of a field within `rings` neighbors. */
export function lowestWithin(g: PlaceGraph, field: Float64Array, rings: number): Float64Array {
  let a = Float64Array.from(field);
  for (let r = 0; r < rings; r++) {
    const b = Float64Array.from(a);
    for (let i = 0; i < g.count; i++)
      for (let e = g.start[i]; e < g.start[i + 1]; e++) b[i] = Math.min(b[i], a[g.next[e]]);
    a = b;
  }
  return a;
}
