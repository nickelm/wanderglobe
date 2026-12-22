/**
 * Skinned meshes as plain arrays, and their move into the canonical bind pose (P-051).
 *
 * The packs' files share their bones and not their rest poses. `rebind` skins every vertex from
 * its own rest pose into the canonical one (`bindTurns`); from then on all meshes of a frame
 * stand in one pose, and one palette bends them all.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { GLTF, Primitive } from '@gltf-transform/core';
import { createRig } from '../../src/game/animation';
import type { Rig } from '../../src/game/animation';
import { bindTurns, gltfReader, readSkeleton } from './rig';

/** One mesh. Four bones a vertex, weights that sum to one, indices into a rig's bones. */
export interface MeshData {
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  joints: Uint8Array;
  weights: Float32Array;
  index: Uint32Array;
  /** The heavy build less the regular one, where the mesh has it: positions and normals. */
  buildPosition?: Float32Array;
  buildNormal?: Float32Array;
  /** Bodies: the index into BODY_REGIONS of each vertex. */
  region?: Uint8Array;
}

/** A mesh with the rest pose it was made in. */
export interface SourceMesh {
  name: string;
  mesh: MeshData;
  rig: Rig;
}

/** Reads a file's skinned meshes. The images are left out: some are named wrongly. */
export async function readSkinned(path: string): Promise<SourceMesh[]> {
  const json = JSON.parse(readFileSync(path, 'utf8')) as GLTF.IGLTF;
  delete json.images;
  delete json.textures;
  delete json.samplers;
  delete json.materials;
  for (const m of json.meshes ?? []) for (const p of m.primitives) delete p.material;
  const resources: Record<string, Uint8Array<ArrayBuffer>> = {};
  for (const b of json.buffers ?? [])
    if (b.uri && !b.uri.startsWith('data:'))
      resources[b.uri] = new Uint8Array(readFileSync(join(dirname(path), decodeURI(b.uri))));
  const doc = await (await gltfReader()).readJSON({ json, resources });
  const out: SourceMesh[] = [];
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    const skin = node.getSkin();
    if (!mesh || !skin) continue;
    const { data, jointOf } = readSkeleton(skin);
    const prims = mesh.listPrimitives().map((p) => readPrimitive(p, jointOf));
    out.push({ name: node.getName(), mesh: mergeMeshes(prims), rig: createRig(data) });
  }
  return out;
}

/** One primitive. `loose` takes vertices without weights, and leaves them at 0. */
export function readPrimitive(prim: Primitive, jointOf: Int16Array, loose = false): MeshData {
  const read = (name: string) => {
    const a = prim.getAttribute(name);
    if (!a) throw new Error(`Skin: a mesh without ${name}`);
    return a;
  };
  const floats = (name: string, size: number) => {
    const a = read(name);
    const out = new Float32Array(a.getCount() * size);
    const v: number[] = [];
    for (let i = 0; i < a.getCount(); i++) {
      a.getElement(i, v);
      for (let k = 0; k < size; k++) out[i * size + k] = v[k];
    }
    return out;
  };
  const position = floats('POSITION', 3);
  const n = position.length / 3;
  const joints = new Uint8Array(n * 4);
  const bound = !loose || (prim.getAttribute('JOINTS_0') && prim.getAttribute('WEIGHTS_0'));
  if (bound)
    read('JOINTS_0')
      .getArray()!
      .forEach((j, i) => (joints[i] = jointOf[j]));
  const weights = bound ? floats('WEIGHTS_0', 4) : new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += weights[i * 4 + k];
    if (sum <= 0 && loose) continue;
    if (sum <= 0) throw new Error(`Skin: vertex ${i} hangs on no bone`);
    for (let k = 0; k < 4; k++) {
      weights[i * 4 + k] /= sum;
      if (weights[i * 4 + k] === 0) joints[i * 4 + k] = 0;
    }
  }
  const out: MeshData = {
    position,
    normal: floats('NORMAL', 3),
    uv: floats('TEXCOORD_0', 2),
    joints,
    weights,
    index: Uint32Array.from(prim.getIndices()!.getArray()!),
  };
  const target = prim.listTargets()[0];
  if (target) {
    // Sparse accessors come out dense.
    out.buildPosition = Float32Array.from(target.getAttribute('POSITION')!.getArray()!);
    const normal = target.getAttribute('NORMAL');
    out.buildNormal = normal ? Float32Array.from(normal.getArray()!) : new Float32Array(n * 3);
  }
  return out;
}

export const vertexCount = (m: MeshData): number => m.position.length / 3;
export const triangleCount = (m: MeshData): number => m.index.length / 3;

/** Several meshes as one. A mesh without the heavy build stays as it is at any build. */
export function mergeMeshes(list: readonly MeshData[]): MeshData {
  if (list.length === 1) return list[0];
  const join3 = (pick: (m: MeshData) => Float32Array) => {
    const parts = list.map(pick);
    const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  };
  const bytes = (pick: (m: MeshData) => Uint8Array) =>
    Uint8Array.from(list.flatMap((m) => Array.from(pick(m))));
  let base = 0;
  const index: number[] = [];
  for (const m of list) {
    for (const i of m.index) index.push(i + base);
    base += vertexCount(m);
  }
  const zero = (m: MeshData) => new Float32Array(m.position.length);
  const heavy = list.some((m) => m.buildPosition);
  return {
    position: join3((m) => m.position),
    normal: join3((m) => m.normal),
    uv: join3((m) => m.uv),
    joints: bytes((m) => m.joints),
    weights: join3((m) => m.weights),
    index: Uint32Array.from(index),
    ...(heavy && {
      buildPosition: join3((m) => m.buildPosition ?? zero(m)),
      buildNormal: join3((m) => m.buildNormal ?? zero(m)),
    }),
    ...(list.every((m) => m.region) && { region: bytes((m) => m.region!) }),
  };
}

/** The triangles that `keep` picks, with only the vertices they use, in their old order. */
export function subMesh(m: MeshData, keep: (triangle: number) => boolean): MeshData {
  const index: number[] = [];
  for (let t = 0; t < triangleCount(m); t++)
    if (keep(t)) index.push(m.index[t * 3], m.index[t * 3 + 1], m.index[t * 3 + 2]);
  return withIndex(m, Uint32Array.from(index));
}

/** The mesh with another index, less the vertices it does not use. */
export function withIndex(m: MeshData, index: Uint32Array): MeshData {
  const used = new Uint8Array(vertexCount(m));
  for (const i of index) used[i] = 1;
  const old: number[] = [];
  const at = new Int32Array(used.length).fill(-1);
  for (let i = 0; i < used.length; i++)
    if (used[i]) {
      at[i] = old.length;
      old.push(i);
    }
  return { ...pickVertices(m, old), index: index.map((i) => at[i]) };
}

/** The attributes of the vertices listed, in the list's order; the index is left empty. */
export function pickVertices(m: MeshData, list: readonly number[]): MeshData {
  const pick = <A extends Float32Array | Uint8Array>(a: A, size: number): A => {
    const out = new (a.constructor as new (n: number) => A)(list.length * size);
    list.forEach((v, i) => {
      for (let k = 0; k < size; k++) out[i * size + k] = a[v * size + k];
    });
    return out;
  };
  return {
    position: pick(m.position, 3),
    normal: pick(m.normal, 3),
    uv: pick(m.uv, 2),
    joints: pick(m.joints, 4),
    weights: pick(m.weights, 4),
    index: new Uint32Array(0),
    ...(m.buildPosition && { buildPosition: pick(m.buildPosition, 3) }),
    ...(m.buildNormal && { buildNormal: pick(m.buildNormal, 3) }),
    ...(m.region && { region: pick(m.region, 1) }),
  };
}

/** The positions at a build from 0 to 1. */
export function positionsAt(m: MeshData, build: number): Float32Array {
  if (!m.buildPosition || build === 0) return Float32Array.from(m.position);
  return m.position.map((v, i) => v + build * m.buildPosition![i]);
}

/** Where each bone's flesh runs to: the joint at its other end. */
export const BONE_END: Readonly<Record<string, string>> = {
  pelvis: 'spine_01',
  spine_01: 'spine_02',
  spine_02: 'spine_03',
  spine_03: 'neck_01',
  neck_01: 'Head',
  ...Object.fromEntries(
    ['l', 'r'].flatMap((s) =>
      [
        ['clavicle', 'upperarm'],
        ['upperarm', 'lowerarm'],
        ['lowerarm', 'hand'],
        ['hand', 'middle_01'],
        ['thigh', 'calf'],
        ['calf', 'foot'],
        ['foot', 'ball'],
        ['ball', 'ball_leaf'],
        ...['thumb', 'index', 'middle', 'ring', 'pinky'].flatMap((f) => [
          [`${f}_01`, `${f}_02`],
          [`${f}_02`, `${f}_03`],
          [`${f}_03`, `${f}_04_leaf`],
        ]),
      ].map(([a, b]) => [`${a}_${s}`, `${b}_${s}`]),
    ),
  ),
};

/**
 * What moves each of `from`'s bones, and the flesh on it, into the bind pose of `to`: 16 numbers
 * a bone of `from`, column-major. `turns` stands in for `bindTurns` where a mesh needs its own.
 * Where the bones differ in length, the flesh stretches along them.
 */
export function rebindMatrices(from: Rig, to: Rig, turns = bindTurns(from, to)): Float64Array {
  const out = new Float64Array(from.count * 16);
  for (let b = 0; b < from.count; b++) {
    const at = to.index(from.names[b]);
    if (at < 0) throw new Error(`Skin: the rig has no bone "${from.names[b]}"`);
    const [x, y, z, w] = turns.subarray(b * 4, b * 4 + 4);
    const m = [
      1 - 2 * (y * y + z * z),
      2 * (x * y + z * w),
      2 * (x * z - y * w),
      0,
      2 * (x * y - z * w),
      1 - 2 * (x * x + z * z),
      2 * (y * z + x * w),
      0,
      2 * (x * z + y * w),
      2 * (y * z - x * w),
      1 - 2 * (x * x + y * y),
      0,
      0,
      0,
      0,
      1,
    ];
    const t = from.restModelT.subarray(b * 3, b * 3 + 3);
    const end = BONE_END[from.names[b]];
    if (end) stretch(m, bone(from, from.names[b], end), bone(to, from.names[b], end));
    for (let k = 0; k < 3; k++)
      m[12 + k] = to.restModelT[at * 3 + k] - (m[k] * t[0] + m[4 + k] * t[1] + m[8 + k] * t[2]);
    out.set(m, b * 16);
  }
  return out;
}

function bone(rig: Rig, from: string, to: string): number[] {
  const [a, b] = [rig.index(from) * 3, rig.index(to) * 3];
  return [0, 1, 2].map((k) => rig.restModelT[b + k] - rig.restModelT[a + k]);
}

/** Lengthens a turn along the bone `own` by the share the bone `other` is longer. */
function stretch(m: number[], own: readonly number[], other: readonly number[]): void {
  const size = (v: readonly number[]) => Math.sqrt(v[0] ** 2 + v[1] ** 2 + v[2] ** 2);
  const l = size(own);
  if (l < 1e-4) return;
  const more = size(other) / l - 1;
  const u = own.map((v) => v / l);
  for (let r = 0; r < 3; r++) {
    const d = m[r] * u[0] + m[4 + r] * u[1] + m[8 + r] * u[2];
    for (let c = 0; c < 3; c++) m[c * 4 + r] += more * d * u[c];
  }
}

/** Bends a mesh by one matrix a bone (16 numbers, column-major), normals and build included. */
export function skinMesh(m: MeshData, matrices: ArrayLike<number>): MeshData {
  const n = vertexCount(m);
  const out: MeshData = {
    ...m,
    position: new Float32Array(n * 3),
    normal: new Float32Array(n * 3),
    ...(m.buildPosition && {
      buildPosition: new Float32Array(n * 3),
      buildNormal: new Float32Array(n * 3),
    }),
  };
  const a = new Float64Array(16);
  const turn = (v: ArrayLike<number>, i: number, k: number) =>
    a[k] * v[i] + a[4 + k] * v[i + 1] + a[8 + k] * v[i + 2];
  for (let i = 0; i < n; i++) {
    a.fill(0);
    for (let k = 0; k < 4; k++) {
      const w = m.weights[i * 4 + k];
      if (w === 0) continue;
      const b = m.joints[i * 4 + k] * 16;
      for (let c = 0; c < 16; c++) a[c] += w * matrices[b + c];
    }
    const unit = (x: number, y: number, z: number) => {
      const v = [x, y, z];
      const d = [turn(v, 0, 0), turn(v, 0, 1), turn(v, 0, 2)];
      const l = Math.sqrt(d[0] * d[0] + d[1] * d[1] + d[2] * d[2]) || 1;
      return [d[0] / l, d[1] / l, d[2] / l];
    };
    const o = i * 3;
    const normal = unit(m.normal[o], m.normal[o + 1], m.normal[o + 2]);
    for (let k = 0; k < 3; k++) {
      out.position[o + k] = turn(m.position, o, k) + a[12 + k];
      out.normal[o + k] = normal[k];
      if (m.buildPosition) out.buildPosition![o + k] = turn(m.buildPosition, o, k);
    }
    if (m.buildNormal) {
      const [x, y, z] = [0, 1, 2].map((k) => m.normal[o + k] + m.buildNormal![o + k]);
      const heavy = unit(x, y, z);
      for (let k = 0; k < 3; k++) out.buildNormal![o + k] = heavy[k] - normal[k];
    }
  }
  return out;
}

/** The mesh in the canonical bind pose, its joint indices in the canonical rig's order. */
export function rebind(source: SourceMesh, to: Rig, turns?: Float64Array): MeshData {
  const bent = skinMesh(source.mesh, rebindMatrices(source.rig, to, turns));
  const map = source.rig.names.map((name) => to.index(name));
  return { ...bent, joints: bent.joints.map((j) => map[j]) };
}

/** One id per place: vertices that differ only in uv or normal get the same. */
export function weld(position: Float32Array, step = 1e-5): { id: Int32Array; count: number } {
  const at = new Map<string, number>();
  const id = new Int32Array(position.length / 3);
  for (let i = 0; i < id.length; i++) {
    const key = [0, 1, 2].map((k) => Math.round(position[i * 3 + k] / step)).join();
    let v = at.get(key);
    if (v === undefined) at.set(key, (v = at.size));
    id[i] = v;
  }
  return { id, count: at.size };
}

/** Smooth normals from the triangles, one a place; `of` gives each vertex its place. */
export function smoothNormals(
  position: Float32Array,
  index: Uint32Array,
  of: Int32Array,
): Float32Array {
  const sum = new Float64Array(position.length);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t] * 3, index[t + 1] * 3, index[t + 2] * 3];
    const u = [0, 1, 2].map((k) => position[b + k] - position[a + k]);
    const v = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [a, b, c]) for (let k = 0; k < 3; k++) sum[of[i / 3] * 3 + k] += n[k];
  }
  const out = new Float32Array(position.length);
  for (let i = 0; i < of.length; i++) {
    const o = of[i] * 3;
    const l = Math.sqrt(sum[o] ** 2 + sum[o + 1] ** 2 + sum[o + 2] ** 2) || 1;
    for (let k = 0; k < 3; k++) out[i * 3 + k] = sum[o + k] / l;
  }
  return out;
}
