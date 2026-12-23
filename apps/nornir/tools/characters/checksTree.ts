/**
 * A tree of boxes over a mesh that is posed again and again (P-051): the boxes are fitted anew to
 * each pose and the tree is kept, which takes a millisecond where a new tree takes thirty.
 */
const LEAF = 5;

export class PosedTree {
  private readonly box: Float32Array;
  /** A leaf's first triangle in `order`, or the second child of a node; the first follows it. */
  private readonly start: Int32Array;
  private readonly size: Int32Array;
  private readonly order: Int32Array;
  private readonly stack = new Int32Array(64);
  private nodes = 0;
  /** Of the last ray that hit: the triangle, the way to it, and the cosine to its normal. */
  triangle = -1;
  distance = 0;
  facing = 0;

  constructor(
    private position: Float32Array,
    private readonly index: ArrayLike<number>,
    /** For each triangle a number that a ray may ask for (a rank, a piece). */
    private readonly mark: ArrayLike<number>,
  ) {
    const n = index.length / 3;
    this.order = Int32Array.from({ length: n }, (_, i) => i);
    this.box = new Float32Array((2 * n + 2) * 6);
    this.start = new Int32Array(2 * n + 2);
    this.size = new Int32Array(2 * n + 2);
    const mid = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i++)
      for (let k = 0; k < 3; k++) mid[((i / 3) | 0) * 3 + k] += position[index[i] * 3 + k] / 3;
    if (n > 0) this.build(0, n, mid);
    this.refit(position);
  }

  private build(from: number, to: number, mid: Float32Array): number {
    const node = this.nodes++;
    if (to - from <= LEAF) {
      this.start[node] = from;
      this.size[node] = to - from;
      return node;
    }
    let [axis, widest] = [0, -1];
    for (let k = 0; k < 3; k++) {
      let [lo, hi] = [Infinity, -Infinity];
      for (let i = from; i < to; i++) {
        const v = mid[this.order[i] * 3 + k];
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
      if (hi - lo > widest) [axis, widest] = [k, hi - lo];
    }
    this.order.subarray(from, to).sort((p, q) => mid[p * 3 + axis] - mid[q * 3 + axis] || p - q);
    const half = (from + to) >> 1;
    this.build(from, half, mid);
    this.start[node] = this.build(half, to, mid);
    return node;
  }

  /** Takes the mesh in another pose. */
  refit(position: Float32Array): void {
    this.position = position;
    const { box, start, size, order, index } = this;
    for (let node = this.nodes - 1; node >= 0; node--) {
      const o = node * 6;
      if (size[node] === 0) {
        const [a, b] = [o + 6, start[node] * 6];
        for (let k = 0; k < 3; k++) {
          box[o + k] = Math.min(box[a + k], box[b + k]);
          box[o + 3 + k] = Math.max(box[a + 3 + k], box[b + 3 + k]);
        }
        continue;
      }
      for (let k = 0; k < 3; k++) {
        let [lo, hi] = [Infinity, -Infinity];
        for (let i = start[node]; i < start[node] + size[node]; i++)
          for (let c = 0; c < 3; c++) {
            const v = position[index[order[i] * 3 + c] * 3 + k];
            if (v < lo) lo = v;
            if (v > hi) hi = v;
          }
        box[o + k] = lo;
        box[o + 3 + k] = hi;
      }
    }
  }

  /**
   * The nearest triangle a ray of unit direction meets within `reach` whose mark is `from` to
   * `to`; with `side` −1 only one it enters from outside, with 1 only one it leaves by.
   */
  ray(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    reach: number,
    from: number,
    to: number,
    side: -1 | 0 | 1 = 0,
  ): boolean {
    const { box, start, size, order, index, mark, position: p, stack } = this;
    const [ix, iy, iz] = [1 / (dx || 1e-12), 1 / (dy || 1e-12), 1 / (dz || 1e-12)];
    let limit = reach;
    this.triangle = -1;
    let top = 0;
    if (this.nodes > 0) stack[top++] = 0;
    while (top > 0) {
      const node = stack[--top];
      const o = node * 6;
      let [lo, hi] = [0, limit];
      const x0 = (box[o] - ox) * ix;
      const x1 = (box[o + 3] - ox) * ix;
      lo = Math.max(lo, Math.min(x0, x1));
      hi = Math.min(hi, Math.max(x0, x1));
      const y0 = (box[o + 1] - oy) * iy;
      const y1 = (box[o + 4] - oy) * iy;
      lo = Math.max(lo, Math.min(y0, y1));
      hi = Math.min(hi, Math.max(y0, y1));
      const z0 = (box[o + 2] - oz) * iz;
      const z1 = (box[o + 5] - oz) * iz;
      lo = Math.max(lo, Math.min(z0, z1));
      hi = Math.min(hi, Math.max(z0, z1));
      if (lo > hi) continue;
      if (size[node] === 0) {
        stack[top++] = start[node];
        stack[top++] = node + 1;
        continue;
      }
      for (let i = start[node]; i < start[node] + size[node]; i++) {
        const t = order[i];
        if (mark[t] < from || mark[t] > to) continue;
        const a = index[t * 3] * 3;
        const b = index[t * 3 + 1] * 3;
        const c = index[t * 3 + 2] * 3;
        const ux = p[b] - p[a];
        const uy = p[b + 1] - p[a + 1];
        const uz = p[b + 2] - p[a + 2];
        const vx = p[c] - p[a];
        const vy = p[c + 1] - p[a + 1];
        const vz = p[c + 2] - p[a + 2];
        const qx = dy * vz - dz * vy;
        const qy = dz * vx - dx * vz;
        const qz = dx * vy - dy * vx;
        const det = ux * qx + uy * qy + uz * qz;
        // With counterclockwise faces a positive one is entered from outside.
        if (det > -1e-14 && det < 1e-14) continue;
        if (side !== 0 && det > 0 !== side < 0) continue;
        const inv = 1 / det;
        const sx = ox - p[a];
        const sy = oy - p[a + 1];
        const sz = oz - p[a + 2];
        const u = (sx * qx + sy * qy + sz * qz) * inv;
        if (u < 0 || u > 1) continue;
        const rx = sy * uz - sz * uy;
        const ry = sz * ux - sx * uz;
        const rz = sx * uy - sy * ux;
        const v = (dx * rx + dy * ry + dz * rz) * inv;
        if (v < 0 || u + v > 1) continue;
        const d = (vx * rx + vy * ry + vz * rz) * inv;
        if (d < 0 || d > limit) continue;
        limit = d;
        this.triangle = t;
        this.distance = d;
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        this.facing = (dx * nx + dy * ny + dz * nz) / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      }
    }
    return this.triangle >= 0;
  }
}
