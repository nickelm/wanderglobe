/** Which texels a pack's meshes use, and which UV island each belongs to (P-051). */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** A mesh's triangles in texture space, three corners each, u and v interleaved. */
export interface UvMesh {
  /** The file's name without its folder and ending. */
  part: string;
  /** Six numbers per triangle. */
  uv: Float32Array;
  /** The connected piece of the mesh each triangle belongs to. */
  piece: Int32Array;
  pieces: number;
}

interface Gltf {
  buffers: { uri: string }[];
  bufferViews: { buffer: number; byteOffset?: number; byteStride?: number }[];
  accessors: {
    bufferView: number;
    byteOffset?: number;
    componentType: number;
    count: number;
    sparse?: unknown;
  }[];
  materials: { name: string }[];
  meshes: {
    primitives: { attributes: Record<string, number>; indices: number; material: number }[];
  }[];
}

/** A triangle over this much of the texture is a leftover without area in space, not a surface. */
const STRAY = 0.02;

/** Reads the UVs of the primitives of one material. */
export function readUvs(file: string, material: string): UvMesh {
  const gltf = JSON.parse(readFileSync(file, 'utf8')) as Gltf;
  const buffers = gltf.buffers.map((b) => readFileSync(join(dirname(file), decodeURI(b.uri))));
  const read = (index: number, width: number): Float64Array => {
    const a = gltf.accessors[index];
    if (a.sparse) throw new Error(`${file}: sparse accessor ${index}`);
    const view = gltf.bufferViews[a.bufferView];
    const buffer = buffers[view.buffer];
    const size = a.componentType === 5123 ? 2 : 4;
    const stride = view.byteStride ?? size * width;
    const base = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const out = new Float64Array(a.count * width);
    for (let i = 0; i < a.count; i++)
      for (let c = 0; c < width; c++) {
        const at = base + i * stride + c * size;
        out[i * width + c] =
          a.componentType === 5126
            ? buffer.readFloatLE(at)
            : a.componentType === 5123
              ? buffer.readUInt16LE(at)
              : buffer.readUInt32LE(at);
      }
    return out;
  };
  const uv: number[] = [];
  const piece: number[] = [];
  let pieces = 0;
  for (const mesh of gltf.meshes)
    for (const prim of mesh.primitives) {
      if (gltf.materials[prim.material].name !== material) continue;
      const coords = read(prim.attributes.TEXCOORD_0, 2);
      const index = read(prim.indices, 1);
      // Corners at one place in the texture are one corner: a hard edge splits vertices, not islands.
      const join = new Finder(coords.length / 2);
      const at = new Map<string, number>();
      for (let v = 0; v < coords.length / 2; v++) {
        const key = `${coords[2 * v].toFixed(5)},${coords[2 * v + 1].toFixed(5)}`;
        const first = at.get(key);
        if (first === undefined) at.set(key, v);
        else join.union(first, v);
      }
      for (let i = 0; i < index.length; i += 3) {
        join.union(index[i], index[i + 1]);
        join.union(index[i], index[i + 2]);
      }
      const ids = new Map<number, number>();
      for (let i = 0; i < index.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => 2 * index[i + k]);
        const turn =
          (coords[b] - coords[a]) * (coords[c + 1] - coords[a + 1]) -
          (coords[c] - coords[a]) * (coords[b + 1] - coords[a + 1]);
        if (Math.abs(turn) / 2 > STRAY) continue;
        const root = join.find(index[i]);
        let id = ids.get(root);
        if (id === undefined) ids.set(root, (id = pieces++));
        piece.push(id);
        for (let k = 0; k < 3; k++) uv.push(coords[2 * index[i + k]], coords[2 * index[i + k] + 1]);
      }
    }
  const part = file.slice(file.lastIndexOf('/') + 1).replace(/\.gltf$/, '');
  if (pieces === 0) throw new Error(`${file}: nothing is of ${material}`);
  return { part, uv: Float32Array.from(uv), piece: Int32Array.from(piece), pieces };
}

/** Disjoint sets. */
class Finder {
  private readonly parent: Int32Array;
  constructor(n: number) {
    this.parent = Int32Array.from({ length: n }, (_, i) => i);
  }
  find(i: number): number {
    while (this.parent[i] !== i) i = this.parent[i] = this.parent[this.parent[i]];
    return i;
  }
  union(a: number, b: number): void {
    const x = this.find(a);
    const y = this.find(b);
    if (x !== y) this.parent[Math.max(x, y)] = Math.min(x, y);
  }
}

export interface Islands {
  /** The island of each texel, −1 where no mesh goes. */
  id: Int32Array;
  count: number;
  /** The parts that use each island. */
  parts: Set<string>[];
}

/** Draws the meshes' triangles into a square of `size` texels and joins what lies on one another. */
export function islands(meshes: readonly UvMesh[], size: number): Islands {
  const total = meshes.reduce((n, m) => n + m.pieces, 0);
  const id = new Int32Array(size * size).fill(-1);
  const finder = new Finder(total);
  const area = new Int32Array(total);
  const owner: string[] = [];
  const shared = new Map<number, number>();
  let base = 0;
  for (const mesh of meshes) {
    const seen = new Int32Array(size * size).fill(-1);
    for (let t = 0; t < mesh.piece.length; t++) {
      const piece = base + mesh.piece[t];
      fill(mesh.uv, t * 6, size, (at) => {
        if (seen[at] === piece) return;
        seen[at] = piece;
        area[piece]++;
        if (id[at] < 0) id[at] = piece;
        else if (id[at] !== piece) {
          const key = id[at] * total + piece;
          shared.set(key, (shared.get(key) ?? 0) + 1);
        }
      });
    }
    for (let p = 0; p < mesh.pieces; p++) owner[base + p] = mesh.part;
    base += mesh.pieces;
  }
  for (const [key, n] of shared) {
    const a = Math.floor(key / total);
    const b = key % total;
    if (n > 0.5 * Math.min(area[a], area[b])) finder.union(a, b);
  }
  const compact = new Map<number, number>();
  const parts: Set<string>[] = [];
  const of = Array.from({ length: total }, (_, p) => {
    const root = finder.find(p);
    let n = compact.get(root);
    if (n === undefined) {
      compact.set(root, (n = parts.length));
      parts.push(new Set());
    }
    parts[n].add(owner[p]);
    return n;
  });
  for (let i = 0; i < id.length; i++) if (id[i] >= 0) id[i] = of[id[i]];
  return { id, count: parts.length, parts };
}

/** Every texel a triangle touches with its center, or with half a texel to spare. */
function fill(uv: Float32Array, at: number, size: number, hit: (texel: number) => void): void {
  const x = [0, 2, 4].map((k) => uv[at + k] * size - 0.5);
  const y = [1, 3, 5].map((k) => uv[at + k] * size - 0.5);
  const turn = (x[1] - x[0]) * (y[2] - y[0]) - (x[2] - x[0]) * (y[1] - y[0]);
  if (turn === 0) return;
  const s = Math.sign(turn);
  const edges = [0, 1, 2].map((k) => {
    const n = (k + 1) % 3;
    const dx = (x[n] - x[k]) * s;
    const dy = (y[n] - y[k]) * s;
    const len = Math.hypot(dx, dy) || 1;
    return [-dy / len, dx / len, (dy * x[k] - dx * y[k]) / len];
  });
  const lo = (v: number[]) => Math.ceil(Math.min(...v) - 0.5);
  const hi = (v: number[]) => Math.floor(Math.max(...v) + 0.5);
  const wrap = (n: number) => ((n % size) + size) % size;
  for (let j = lo(y); j <= hi(y); j++)
    for (let i = lo(x); i <= hi(x); i++)
      if (edges.every(([a, b, c]) => a * i + b * j + c >= -0.5)) hit(wrap(j) * size + wrap(i));
}

/**
 * For each texel the nearest one that is used, within `reach` steps, else −1. The bake copies
 * from there, so that a texel beside an island's edge continues the island.
 */
export function nearestUsed(id: Int32Array, size: number, reach: number): Int32Array {
  const from = Int32Array.from(id, (v, i) => (v >= 0 ? i : -1));
  let front: number[] = [];
  for (let i = 0; i < from.length; i++) if (from[i] >= 0) front.push(i);
  for (let step = 0; step < reach; step++) {
    const next: number[] = [];
    for (const i of front) {
      const x = i % size;
      const y = (i / size) | 0;
      for (const [dx, dy] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]) {
        const u = x + dx;
        const v = y + dy;
        if (u < 0 || v < 0 || u >= size || v >= size) continue;
        const n = v * size + u;
        if (from[n] >= 0) continue;
        from[n] = from[i];
        next.push(n);
      }
    }
    front = next;
  }
  return from;
}
