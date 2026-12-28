/**
 * The regions' borders as lines. The snapshot gives regions as cells of a cube grid; here the
 * edges between cells of different regions are strung into **arcs** that run from one meeting of
 * three regions to the next, smoothed, and given a finer, slightly uneven course, so that borders
 * and coasts look drawn. Two neighbors share an arc, so a border has no gap whatever is done to it.
 */
import type { CubeGrid } from '@nickelm/wanderglobe/core';
import { CUBE_FACES } from '@nickelm/wanderglobe/core';

export interface Mesh {
  /** Unit directions of the points, xyz interleaved. */
  points: Float32Array;
  /** Points of arc k: [offsets[k], offsets[k + 1]). */
  offsets: Uint32Array;
  /** The region to the left and to the right of each arc, going forward, seen from above; −1 sea. */
  left: Int16Array;
  right: Int16Array;
}

/** Deterministic −1..1 from an index. */
function jitter(i: number): number {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (((h ^ (h >>> 16)) >>> 0) / 0xffffffff) * 2 - 1;
}

export function buildMesh(grid: CubeGrid, region: ArrayLike<number>): Mesh {
  const { n } = grid;
  // Corner points, one per place however many faces meet there.
  const verts: number[] = [];
  const ids = new Map<number, number>();
  const tan = Float64Array.from({ length: n + 1 }, (_, i) =>
    Math.tan((Math.PI / 4) * ((2 * i) / n - 1)),
  );
  const corner = (face: number, i: number, j: number): number => {
    const f = CUBE_FACES[face];
    const x = f.normal.x + tan[i] * f.uAxis.x + tan[j] * f.vAxis.x;
    const y = f.normal.y + tan[i] * f.uAxis.y + tan[j] * f.vAxis.y;
    const z = f.normal.z + tan[i] * f.uAxis.z + tan[j] * f.vAxis.z;
    const l = Math.hypot(x, y, z);
    const q = (v: number): number => Math.floor((v / l + 1.00000137) * 5e5);
    const side = Math.abs(z / l) < 1e-7 ? 0 : z > 0 ? 1 : 2;
    const key = (q(x) * 1_048_576 + q(y)) * 3 + side;
    let id = ids.get(key);
    if (id === undefined) {
      id = verts.length / 3;
      ids.set(key, id);
      verts.push(x / l, y / l, z / l);
    }
    return id;
  };

  // Edges between cells of different regions, each once, the cell's own region on the left.
  const from: number[] = [];
  const to: number[] = [];
  const own: number[] = [];
  const other: number[] = [];
  const { neighbors4, centers } = grid;
  for (let cell = 0; cell < grid.cellCount; cell++) {
    for (let k = 0; k < 4; k++) {
      const next = neighbors4[cell * 4 + k];
      if (next <= cell || region[next] === region[cell]) continue;
      const face = grid.faceOf(cell);
      const i = grid.iOf(cell);
      const j = grid.jOf(cell);
      let a = k === 0 ? corner(face, i + 1, j) : corner(face, i, k === 2 ? j + 1 : j);
      let b = k === 1 ? corner(face, i, j + 1) : corner(face, i + 1, k === 3 ? j : j + 1);
      const [ax, ay, az] = [verts[3 * a], verts[3 * a + 1], verts[3 * a + 2]];
      const [bx, by, bz] = [verts[3 * b], verts[3 * b + 1], verts[3 * b + 2]];
      const side =
        (ay * bz - az * by) * centers[3 * cell] +
        (az * bx - ax * bz) * centers[3 * cell + 1] +
        (ax * by - ay * bx) * centers[3 * cell + 2];
      if (side < 0) [a, b] = [b, a];
      from.push(a);
      to.push(b);
      own.push(region[cell]);
      other.push(region[next]);
    }
  }

  // Edges at each corner.
  const count = verts.length / 3;
  const starts = new Uint32Array(count + 1);
  for (let e = 0; e < from.length; e++) {
    starts[from[e] + 1]++;
    starts[to[e] + 1]++;
  }
  for (let v = 0; v < count; v++) starts[v + 1] += starts[v];
  const fill = starts.slice();
  const at = new Uint32Array(from.length * 2);
  for (let e = 0; e < from.length; e++) {
    at[fill[from[e]]++] = e;
    at[fill[to[e]]++] = e;
  }

  smooth(verts, starts, at, from, to);

  // Strings of edges between corners where other than two meet, then the closed rings.
  const used = new Uint8Array(from.length);
  const points: number[] = [];
  const offsets: number[] = [0];
  const left: number[] = [];
  const right: number[] = [];
  const degree = (v: number): number => starts[v + 1] - starts[v];
  const walk = (first: number, v0: number): void => {
    const chain = [v0];
    let e = first;
    let v = v0;
    const forward = from[e] === v0;
    left.push(forward ? own[e] : other[e]);
    right.push(forward ? other[e] : own[e]);
    for (;;) {
      used[e] = 1;
      v = from[e] === v ? to[e] : from[e];
      chain.push(v);
      if (degree(v) !== 2) break;
      const next = at[starts[v]] === e ? at[starts[v] + 1] : at[starts[v]];
      if (used[next]) break;
      e = next;
    }
    refine(verts, chain, points);
    offsets.push(points.length / 3);
  };
  for (let v = 0; v < count; v++) {
    if (degree(v) === 2) continue;
    for (let k = starts[v]; k < starts[v + 1]; k++) if (!used[at[k]]) walk(at[k], v);
  }
  for (let e = 0; e < from.length; e++) if (!used[e]) walk(e, from[e]);

  return {
    points: Float32Array.from(points),
    offsets: Uint32Array.from(offsets),
    left: Int16Array.from(left),
    right: Int16Array.from(right),
  };
}

/** Rounds the stairs of the cells: each point moves toward its neighbors, then a little back. */
function smooth(
  verts: number[],
  starts: Uint32Array,
  at: Uint32Array,
  from: readonly number[],
  to: readonly number[],
): void {
  const count = verts.length / 3;
  const moved = new Float64Array(count * 3);
  for (const pull of [0.5, 0.5, -0.45, 0.4]) {
    for (let v = 0; v < count; v++) {
      const deg = starts[v + 1] - starts[v];
      let [x, y, z] = [0, 0, 0];
      for (let k = starts[v]; k < starts[v + 1]; k++) {
        const e = at[k];
        const o = from[e] === v ? to[e] : from[e];
        x += verts[3 * o];
        y += verts[3 * o + 1];
        z += verts[3 * o + 2];
      }
      moved[3 * v] = verts[3 * v] + pull * (x / deg - verts[3 * v]);
      moved[3 * v + 1] = verts[3 * v + 1] + pull * (y / deg - verts[3 * v + 1]);
      moved[3 * v + 2] = verts[3 * v + 2] + pull * (z / deg - verts[3 * v + 2]);
    }
    for (let v = 0; v < count; v++) {
      const l = Math.hypot(moved[3 * v], moved[3 * v + 1], moved[3 * v + 2]);
      for (let i = 0; i < 3; i++) verts[3 * v + i] = moved[3 * v + i] / l;
    }
  }
}

/** Puts points between a chain's corners, twice: on the curve through them and a little beside it. */
function refine(verts: readonly number[], chain: readonly number[], out: number[]): void {
  let line = new Float64Array(chain.length * 3);
  chain.forEach((v, k) => line.set([verts[3 * v], verts[3 * v + 1], verts[3 * v + 2]], 3 * k));
  for (const uneven of [0.1, 0.05]) {
    const m = line.length / 3;
    const next = new Float64Array((2 * m - 1) * 3);
    const ring = chain[0] === chain[chain.length - 1];
    const p = (k: number, i: number): number => {
      const q = ring ? (k + m - 1) % (m - 1) : Math.max(0, Math.min(m - 1, k));
      return line[3 * q + i];
    };
    for (let k = 0; k < m; k++) {
      for (let i = 0; i < 3; i++) next[6 * k + i] = line[3 * k + i];
      if (k === m - 1) break;
      const mid = [0, 1, 2].map(
        (i) => (9 * (p(k, i) + p(k + 1, i)) - p(k - 1, i) - p(k + 2, i)) / 16,
      );
      const d = [0, 1, 2].map((i) => line[3 * k + 3 + i] - line[3 * k + i]);
      const j = jitter(Math.round((mid[0] * 7 + mid[1] * 13 + mid[2] * 29) * 1e6)) * uneven;
      // Across the line, in the globe's surface.
      mid[0] += j * (mid[1] * d[2] - mid[2] * d[1]);
      mid[1] += j * (mid[2] * d[0] - mid[0] * d[2]);
      mid[2] += j * (mid[0] * d[1] - mid[1] * d[0]);
      const l = Math.hypot(mid[0], mid[1], mid[2]);
      for (let i = 0; i < 3; i++) next[6 * k + 3 + i] = mid[i] / l;
    }
    line = next;
  }
  for (const v of line) out.push(v);
}
