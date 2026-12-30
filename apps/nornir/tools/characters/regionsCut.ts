/** Cuts a mesh along a line, so that a region or a garment can end there (P-051). */
import { weld } from './skinMesh';
import type { MeshData } from './skinMesh';

/** A height over a cutting surface at a point of the regular build: the cut runs where it is 0. */
export type Field = (x: number, y: number, z: number) => number;

/** A plane through a point, positive on the side its normal points to. */
export const plane =
  (point: readonly number[], normal: readonly number[]): Field =>
  (x, y, z) =>
    normal[0] * (x - point[0]) + normal[1] * (y - point[1]) + normal[2] * (z - point[2]);

/** Corners nearer to the line than this are taken to lie on it (m): no slivers. */
const NEAR = 0.0025;

/**
 * Splits every triangle the line crosses, so that none lies on both sides. New vertices blend
 * all that their edge's ends have. The surface does not change.
 */
export function cutAlong(m: MeshData, field: Field, near = NEAR): MeshData {
  const n = m.position.length / 3;
  const f = new Float64Array(n);
  const { id } = weld(m.position);
  for (let i = 0; i < n; i++) {
    const v = field(m.position[i * 3], m.position[i * 3 + 1], m.position[i * 3 + 2]);
    f[i] = Math.abs(v) < near ? 0 : v;
  }
  const made = new Map<string, number>();
  const ends: [number, number, number][] = [];
  const between = (a: number, b: number): number => {
    // From the lower place to the higher, so that both sides of a uv seam give one point.
    const [p, q] = id[a] < id[b] ? [a, b] : [b, a];
    const key = `${p},${q}`;
    let v = made.get(key);
    if (v === undefined) {
      made.set(key, (v = n + ends.length));
      ends.push([p, q, f[p] / (f[p] - f[q])]);
    }
    return v;
  };
  const index: number[] = [];
  for (let t = 0; t < m.index.length; t += 3) {
    const c = [m.index[t], m.index[t + 1], m.index[t + 2]];
    const crossed = [0, 1, 2].filter((k) => f[c[k]] * f[c[(k + 1) % 3]] < 0);
    if (crossed.length === 0) {
      index.push(...c);
    } else if (crossed.length === 1) {
      // The line runs through one corner and the edge across from it.
      const k = crossed[0];
      const [a, b, o] = [c[k], c[(k + 1) % 3], c[(k + 2) % 3]];
      const e = between(a, b);
      index.push(a, e, o, e, b, o);
    } else {
      const k = [0, 1, 2].find((i) => !crossed.includes(i))!;
      const [a, b, o] = [c[k], c[(k + 1) % 3], c[(k + 2) % 3]];
      const e = between(b, o);
      const g = between(o, a);
      index.push(o, g, e);
      index.push(a, b, e, a, e, g);
    }
  }
  return { ...addBetween(m, ends), index: Uint32Array.from(index) };
}

/** The mesh with a vertex more for each edge: its two ends and the share of the second. */
function addBetween(m: MeshData, ends: readonly [number, number, number][]): MeshData {
  const blend = (a: Float32Array, size: number, unit = false): Float32Array => {
    const out = new Float32Array(a.length + ends.length * size);
    out.set(a);
    ends.forEach(([p, q, s], i) => {
      const o = a.length + i * size;
      let l = 0;
      for (let k = 0; k < size; k++) {
        out[o + k] = a[p * size + k] * (1 - s) + a[q * size + k] * s;
        l += out[o + k] ** 2;
      }
      if (unit) for (let k = 0; k < size; k++) out[o + k] /= Math.sqrt(l) || 1;
    });
    return out;
  };
  const n = m.position.length / 3;
  const joints = new Uint8Array((n + ends.length) * 4);
  const weights = new Float32Array((n + ends.length) * 4);
  joints.set(m.joints);
  weights.set(m.weights);
  ends.forEach(([p, q, s], i) => {
    const sum = new Map<number, number>();
    for (const [v, w] of [
      [p, 1 - s],
      [q, s],
    ])
      for (let k = 0; k < 4; k++)
        if (m.weights[v * 4 + k] > 0)
          sum.set(
            m.joints[v * 4 + k],
            (sum.get(m.joints[v * 4 + k]) ?? 0) + w * m.weights[v * 4 + k],
          );
    const top = [...sum].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, 4);
    const total = top.reduce((t, [, w]) => t + w, 0);
    top.forEach(([b, w], k) => {
      joints[(n + i) * 4 + k] = b;
      weights[(n + i) * 4 + k] = w / total;
    });
  });
  return {
    position: blend(m.position, 3),
    normal: blend(m.normal, 3, true),
    uv: blend(m.uv, 2),
    joints,
    weights,
    index: m.index,
    // The two ends of an edge are of one region: a border between two has vertices for each.
    ...(m.region && { region: Uint8Array.from([...m.region, ...ends.map(([p]) => m.region![p])]) }),
    ...(m.buildPosition && {
      buildPosition: blend(m.buildPosition, 3),
      buildNormal: blend(m.buildNormal!, 3),
    }),
  };
}
