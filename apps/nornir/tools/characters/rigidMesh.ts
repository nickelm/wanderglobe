/**
 * Meshes of rigid parts between their source and the GLB: normals from flat triangles, welding,
 * the coarse level of a pack's mesh, and the file itself.
 */
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { glb } from './glbFile';
import { boxOf, cross, dot, sub } from './vec';
import type { V3 } from './vec';

export interface RigidGeometry {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint32Array;
}

export interface Corner {
  p: readonly [number, number, number];
  uv: readonly [number, number];
}
/** Triangles with nothing shared. Normals are smoothed within a solid, under its crease angle. */
export type Soup = { corners: [Corner, Corner, Corner]; crease: number; solid: number }[];

export const triangleCount = (g: RigidGeometry): number => g.index.length / 3;

const SAME_NORMAL = Math.cos((14 * Math.PI) / 180);

/** Smooth normals weighted by area and angle, so that a bevel takes the look of its big faces. */
export function finishMesh(soup: Soup): RigidGeometry {
  interface Face {
    n: [number, number, number];
    area: number;
    angle: [number, number, number];
    cos: number;
    keys: [string, string, string];
    corners: [Corner, Corner, Corner];
  }
  const at = new Map<string, { face: Face; k: number }[]>();
  const faces: Face[] = [];
  for (const { corners, crease, solid } of soup) {
    const [a, b, c] = corners.map((q) => q.p);
    const u = sub(b, a);
    const v = sub(c, a);
    const x = cross(u, v);
    const l = Math.hypot(...x);
    if (l < 1e-10) continue;
    const angle = [0, 1, 2].map((k) => {
      const o = corners[k].p;
      const p = sub(corners[(k + 1) % 3].p, o);
      const q = sub(corners[(k + 2) % 3].p, o);
      return Math.acos(
        Math.max(-1, Math.min(1, dot(p, q) / (Math.hypot(...p) * Math.hypot(...q) || 1))),
      );
    }) as [number, number, number];
    const face: Face = {
      n: [x[0] / l, x[1] / l, x[2] / l],
      area: l / 2,
      angle,
      cos: Math.cos((crease * Math.PI) / 180),
      keys: corners.map(
        (q) => `${solid}:${q.p.map((t) => Math.round(t * 1e5)).join()}`,
      ) as Face['keys'],
      corners,
    };
    faces.push(face);
    face.keys.forEach((key, k) => {
      const list = at.get(key);
      if (list) list.push({ face, k });
      else at.set(key, [{ face, k }]);
    });
  }
  const vertices = new Map<string, number[]>();
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  for (const face of faces)
    face.corners.forEach((corner, k) => {
      const n = [0, 0, 0];
      for (const other of at.get(face.keys[k])!) {
        if (dot(other.face.n, face.n) < face.cos - 1e-6) continue;
        const w = other.face.area * other.face.angle[other.k];
        for (let i = 0; i < 3; i++) n[i] += other.face.n[i] * w;
      }
      const l = Math.hypot(...n) || 1;
      const nn = n.map((x) => x / l);
      // Corners of one place on the sheet whose normals nearly agree become one vertex.
      const key = [face.keys[k], ...corner.uv.map((x) => Math.round(x * 8192))].join();
      const there = vertices.get(key) ?? [];
      let i = there.find(
        (q) =>
          dot(nn as unknown as V3, normal.slice(q * 3, q * 3 + 3) as unknown as V3) > SAME_NORMAL,
      );
      if (i === undefined) {
        i = position.length / 3;
        vertices.set(key, [...there, i]);
        position.push(...corner.p);
        normal.push(...nn);
        uv.push(...corner.uv);
      }
      index.push(i);
    });
  return nearUv({
    position: Float32Array.from(position),
    normal: Float32Array.from(normal),
    uv: Float32Array.from(uv),
    index: Uint32Array.from(index),
  });
}

/**
 * Moves each connected patch by whole repeats so that its u starts in 0..1. The sheets repeat
 * along u, so nothing changes to the eye and the numbers stay small.
 */
export function nearUv(g: RigidGeometry): RigidGeometry {
  const n = g.uv.length / 2;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  for (let t = 0; t < g.index.length; t += 3)
    for (const k of [1, 2]) parent[find(g.index[t + k])] = find(g.index[t]);
  const low = new Float64Array(n).fill(Infinity);
  for (let i = 0; i < n; i++) low[find(i)] = Math.min(low[find(i)], g.uv[i * 2]);
  const uv = g.uv.slice();
  for (let i = 0; i < n; i++) uv[i * 2] = Math.max(0, uv[i * 2] - Math.floor(low[find(i)] + 1e-6));
  return { ...g, uv };
}

export function mergeGeometry(list: readonly RigidGeometry[]): RigidGeometry {
  const total = list.reduce((s, g) => s + g.position.length / 3, 0);
  const out: RigidGeometry = {
    position: new Float32Array(total * 3),
    normal: new Float32Array(total * 3),
    uv: new Float32Array(total * 2),
    index: new Uint32Array(list.reduce((s, g) => s + g.index.length, 0)),
  };
  let v = 0;
  let i = 0;
  for (const g of list) {
    out.position.set(g.position, v * 3);
    out.normal.set(g.normal, v * 3);
    out.uv.set(g.uv, v * 2);
    out.index.set(
      g.index.map((x) => x + v),
      i,
    );
    v += g.position.length / 3;
    i += g.index.length;
  }
  return out;
}

export function boundsOf(g: RigidGeometry): { min: V3; max: V3 } {
  const { min, max } = boxOf(g.position);
  const mm = (v: number[]) =>
    v.map((x) => Math.round(x * 1e4) / 1e4 + 0) as [number, number, number];
  return { min: mm(min), max: mm(max) };
}

/**
 * Fewer triangles for a pack's mesh, keeping its creases and paint as far as they weigh.
 * `target` is a count; the result may be a little over it where the shape resists.
 */
export async function simplify(
  g: RigidGeometry,
  target: number,
  maxError = 0.05,
): Promise<RigidGeometry> {
  if (triangleCount(g) <= target) return g;
  await MeshoptSimplifier.ready;
  const n = g.position.length / 3;
  const attributes = new Float32Array(n * 5);
  for (let i = 0; i < n; i++) {
    attributes.set(g.normal.subarray(i * 3, i * 3 + 3), i * 5);
    attributes.set(g.uv.subarray(i * 2, i * 2 + 2), i * 5 + 3);
  }
  const run = (flags: ('Permissive' | 'Prune')[]) =>
    MeshoptSimplifier.simplifyWithAttributes(
      g.index,
      g.position,
      3,
      attributes,
      5,
      [0.25, 0.25, 0.25, 0.4, 0.4],
      null,
      target * 3,
      maxError,
      flags,
    )[0];
  let index = run([]);
  // Seams hold a small mesh together too well; let it cross them if that alone is not enough.
  if (index.length > target * 3 * 1.1) index = run(['Permissive', 'Prune']);
  return compact({ ...g, index: Uint32Array.from(index) });
}

/** Drops the vertices no triangle uses. */
export function compact(g: RigidGeometry): RigidGeometry {
  const at = new Map<number, number>();
  const index = g.index.map((i) => {
    let k = at.get(i);
    if (k === undefined) at.set(i, (k = at.size));
    return k;
  });
  const pick = (a: Float32Array, size: number) => {
    const out = new Float32Array(at.size * size);
    for (const [from, to] of at) out.set(a.subarray(from * size, from * size + size), to * size);
    return out;
  };
  return { position: pick(g.position, 3), normal: pick(g.normal, 3), uv: pick(g.uv, 2), index };
}

/** Bits a coordinate of a position keeps: 1/2048 of the mesh's size. */
const POSITION_BITS = 11;

/**
 * Writes one GLB with a node for each mesh, named by its id. Positions are shares of the mesh's
 * box, which the node's scale and translation undo; normals are bytes; UVs are
 * shares of 65535, or floats where a sheet repeats along them. All
 * meshes share a few packed streams (EXT_meshopt_compression), so 170 small meshes do not carry
 * 500 buffer views in the header; for that the file is written here and not by glTF-Transform.
 */
export async function writeRigidGlb(
  meshes: readonly { name: string; geometry: RigidGeometry }[],
): Promise<Uint8Array> {
  await MeshoptEncoder.ready;
  const packed = meshes.map(({ name, geometry: g }) => {
    const triangles = g.index.slice();
    const [remap, count] = MeshoptEncoder.reorderMesh(triangles, true, true);
    if (count > 65535) throw new Error(`${name}: too many vertices`);
    const move = (from: Float32Array, size: number) => {
      const out = new Float32Array(count * size);
      for (let i = 0; i < remap.length; i++)
        if (remap[i] < count) out.set(from.subarray(i * size, i * size + size), remap[i] * size);
      return out;
    };
    return {
      name,
      count,
      triangles,
      position: move(g.position, 3),
      normal: move(g.normal, 3),
      uv: move(g.uv, 2),
    };
  });
  const vertices = packed.reduce((s, m) => s + m.count, 0);
  const position = new Int16Array(vertices * 4);
  const normal = new Float32Array(vertices * 4);
  const uv = new Uint16Array(vertices * 2);
  const index = new Uint16Array(packed.reduce((s, m) => s + m.triangles.length, 0));
  /** UVs of the meshes on which a sheet repeats: floats, in a stream of their own. */
  const longUv: number[] = [];
  const accessors: object[] = [];
  const nodes: object[] = [];
  let v = 0;
  let k = 0;
  for (const m of packed) {
    const { min, max } = boxOf(m.position);
    const middle = [0, 1, 2].map((a) => Math.fround((min[a] + max[a]) / 2));
    const scale = Math.fround(Math.max(...[0, 1, 2].map((a) => (max[a] - min[a]) / 2)) || 1);
    const steps = 2 ** (POSITION_BITS - 1) - 1;
    const long = m.uv.some((x) => x < 0 || x > 1.001);
    const longFrom = longUv.length / 2;
    const low = [Infinity, Infinity, Infinity];
    const high = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < m.count; i++) {
      for (let a = 0; a < 3; a++) {
        const share = Math.round(((m.position[i * 3 + a] - middle[a]) / scale) * steps) / steps;
        const q = Math.round(Math.max(-1, Math.min(1, share)) * 32767);
        position[(v + i) * 4 + a] = q;
        low[a] = Math.min(low[a], q);
        high[a] = Math.max(high[a], q);
      }
      normal.set(m.normal.subarray(i * 3, i * 3 + 3), (v + i) * 4);
      for (let a = 0; a < 2; a++) {
        const x = m.uv[i * 2 + a];
        if (long) {
          longUv.push(Math.round(x * 4096) / 4096);
          continue;
        }
        uv[(v + i) * 2 + a] = Math.round(
          (Math.round(Math.max(0, Math.min(1, x)) * 2047) / 2047) * 65535,
        );
      }
    }
    index.set(m.triangles, k);
    const at = accessors.length;
    accessors.push(
      {
        bufferView: 0,
        byteOffset: v * 8,
        componentType: 5122,
        normalized: true,
        count: m.count,
        type: 'VEC3',
        min: low,
        max: high,
      },
      {
        bufferView: 1,
        byteOffset: v * 4,
        componentType: 5120,
        normalized: true,
        count: m.count,
        type: 'VEC3',
      },
      long
        ? {
            bufferView: 4,
            byteOffset: longFrom * 8,
            componentType: 5126,
            count: m.count,
            type: 'VEC2',
          }
        : {
            bufferView: 2,
            byteOffset: v * 4,
            componentType: 5123,
            normalized: true,
            count: m.count,
            type: 'VEC2',
          },
      {
        bufferView: 3,
        byteOffset: k * 2,
        componentType: 5123,
        count: m.triangles.length,
        type: 'SCALAR',
      },
    );
    nodes.push({
      name: m.name,
      mesh: nodes.length,
      translation: middle.map(short),
      scale: [scale, scale, scale].map(short),
      at,
    });
    v += m.count;
    k += m.triangles.length;
  }
  const streams = [
    { data: position, stride: 8, count: vertices, mode: 'ATTRIBUTES', target: 34962 },
    {
      data: MeshoptEncoder.encodeFilterOct(normal, vertices, 4, 8),
      stride: 4,
      count: vertices,
      mode: 'ATTRIBUTES',
      filter: 'OCTAHEDRAL',
      target: 34962,
    },
    { data: uv, stride: 4, count: vertices, mode: 'ATTRIBUTES', target: 34962 },
    { data: index, stride: 2, count: index.length, mode: 'TRIANGLES', target: 34963 },
    ...(longUv.length > 0
      ? [
          {
            data: Float32Array.from(longUv),
            stride: 8,
            count: longUv.length / 2,
            mode: 'ATTRIBUTES',
            target: 34962,
          },
        ]
      : []),
  ].map((s) => {
    const bytes = new Uint8Array(s.data.buffer, s.data.byteOffset, s.data.byteLength);
    return { ...s, code: MeshoptEncoder.encodeGltfBuffer(bytes, s.count, s.stride, s.mode) };
  });
  const pad = (n: number) => (n + 3) & ~3;
  let from = 0;
  let raw = 0;
  const bufferViews = streams.map((s) => {
    const view = {
      buffer: 1,
      byteOffset: raw,
      byteLength: s.count * s.stride,
      ...(s.mode === 'ATTRIBUTES' ? { byteStride: s.stride } : {}),
      target: s.target,
      extensions: {
        EXT_meshopt_compression: {
          buffer: 0,
          byteOffset: from,
          byteLength: s.code.length,
          byteStride: s.stride,
          count: s.count,
          mode: s.mode,
          ...(s.filter ? { filter: s.filter } : {}),
        },
      },
    };
    from += pad(s.code.length);
    raw += pad(s.count * s.stride);
    return view;
  });
  const extensions = ['EXT_meshopt_compression', 'KHR_mesh_quantization'];
  const json = {
    asset: { version: '2.0', generator: 'nornir rigid parts' },
    extensionsUsed: extensions,
    extensionsRequired: extensions,
    scene: 0,
    scenes: [{ nodes: nodes.map((_, i) => i) }],
    nodes: nodes.map((n) => ({ ...n, at: undefined })),
    meshes: nodes.map((n) => {
      const { at } = n as { at: number };
      return {
        primitives: [
          { attributes: { POSITION: at, NORMAL: at + 1, TEXCOORD_0: at + 2 }, indices: at + 3 },
        ],
      };
    }),
    accessors,
    bufferViews,
    buffers: [
      { byteLength: from },
      { byteLength: raw, extensions: { EXT_meshopt_compression: { fallback: true } } },
    ],
  };
  const codes = streams.map(({ code }) => {
    const whole = new Uint8Array(pad(code.length));
    whole.set(code);
    return whole;
  });
  return glb(json, codes, from);
}

/** A float as short as its precision allows. */
const short = (x: number): number => Number(x.toPrecision(6));
