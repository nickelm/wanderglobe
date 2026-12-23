/**
 * Writes skinned meshes of one frame as a GLB: one skin, no textures, meshopt-compressed.
 *
 * Positions are floats on a fixed step: a skin has one bind pose for all its meshes, so no mesh
 * may carry a scale of its own, which integer positions would need. All meshes share a few packed
 * streams, as in `rigidMesh.ts`: a view for each accessor would add 4 kB of header to each of them.
 */
import { NodeIO } from '@gltf-transform/core';
import type { Accessor, Document } from '@gltf-transform/core';
import { EXTMeshoptCompression, KHRMeshQuantization } from '@gltf-transform/extensions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import type { Rig } from '../../src/game/animation';
import type { CharacterManifest } from '../../src/game/character/manifest';
import type { BodyFrame } from '../../src/game/character/peoples';
import { assetFile, readPacked } from './files';
import { glb } from './glbFile';
import type { MeshData } from './skinMesh';
import { boxOf } from './vec';

/** The steps of positions, of the build's shifts (m) and of uvs (an eighth of a texel). */
const STEP = 1 / 8192;
const SHIFT_STEP = 1 / 4096;
const UV_STEPS = 8191;

/** The levels of one mesh, finest first; the coarser ones are named `<id>.lod1` and so on. */
export interface NamedMesh {
  id: string;
  levels: readonly MeshData[];
}

/** A packed stream: rows of one kind from all meshes, one after the other. */
interface Stream {
  stride: number;
  kind: { componentType: number; type: string; normalized?: boolean };
  /** Bytes of the rows; floats that lie on a step are packed as whole numbers of it. */
  rows: Uint8Array[];
  count: number;
  filter?: 'OCTAHEDRAL' | 'EXPONENTIAL';
  pack?: (raw: Uint8Array, count: number) => Uint8Array;
  triangles?: boolean;
}

const FLOAT = 5126;
const BYTE = 5120;
const UBYTE = 5121;
const USHORT = 5123;

/** Packs floats that are whole numbers of `step`, all with its exponent. */
const onStep = (step: number) => (raw: Uint8Array) => {
  const values = new Float32Array(raw.slice().buffer);
  const exponent = Math.log2(step);
  return new Uint8Array(
    Int32Array.from(values, (v) => {
      const n = Math.round(v / step);
      if (Math.abs(n) >= 1 << 23) throw new Error('a position too far out to pack');
      return (exponent << 24) | (n & 0xffffff);
    }).buffer,
  );
};

const toNormals = (raw: Uint8Array, count: number) =>
  MeshoptEncoder.encodeFilterOct(new Float32Array(raw.slice().buffer), count, 4, 8);

/** Uncompressed (`compress` false) the file opens in Blender as well. */
export async function writeSkinnedGlb(
  rig: Rig,
  meshes: readonly NamedMesh[],
  compress = true,
): Promise<Uint8Array> {
  await MeshoptEncoder.ready;
  const stream = (
    stride: number,
    componentType: number,
    type: string,
    more: Partial<Stream> & { normalized?: boolean } = {},
  ): Stream => {
    const { normalized, ...rest } = more;
    const kind = { componentType, type, ...(normalized ? { normalized } : {}) };
    return { stride, kind, rows: [], count: 0, ...rest };
  };
  const streams = {
    index: stream(2, USHORT, 'SCALAR', { triangles: true }),
    position: stream(12, FLOAT, 'VEC3', { filter: 'EXPONENTIAL', pack: onStep(STEP) }),
    normal: stream(4, BYTE, 'VEC3', { normalized: true, filter: 'OCTAHEDRAL', pack: toNormals }),
    uv: stream(4, USHORT, 'VEC2', { normalized: true }),
    longUv: stream(8, FLOAT, 'VEC2'),
    joints: stream(4, UBYTE, 'VEC4'),
    weights: stream(4, UBYTE, 'VEC4', { normalized: true }),
    // A float: three's WebGPU backend has no vertex format for a single byte.
    region: stream(4, FLOAT, 'SCALAR'),
    shift: stream(12, FLOAT, 'VEC3', { filter: 'EXPONENTIAL', pack: onStep(SHIFT_STEP) }),
    turn: stream(4, BYTE, 'VEC3', { normalized: true }),
    bind: stream(64, FLOAT, 'MAT4'),
  };
  const used: Stream[] = [];
  const accessors: object[] = [];
  /** Adds the rows of an accessor to its stream. */
  const add = (
    s: Stream,
    data: Float32Array | Uint8Array | Uint16Array | Int8Array,
    count: number,
    bounds: object = {},
  ): number => {
    if (!used.includes(s)) used.push(s);
    s.rows.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    accessors.push({
      bufferView: used.indexOf(s),
      byteOffset: s.count * s.stride,
      count,
      ...s.kind,
      ...bounds,
    });
    s.count += count;
    return accessors.length - 1;
  };

  const bones = rig.names.length;
  const bind = add(streams.bind, Float32Array.from(rig.inverseBind), bones);
  const nodes: object[] = rig.names.map((name, i) => {
    const children = rig.names.flatMap((_, k) => (rig.parent[k] === i ? [k] : []));
    return {
      name,
      translation: Array.from(rig.restT.subarray(i * 3, i * 3 + 3), short),
      rotation: Array.from(rig.restR.subarray(i * 4, i * 4 + 4), short),
      ...(children.length > 0 ? { children } : {}),
    };
  });
  const roots = rig.names.flatMap((_, i) => (rig.parent[i] < 0 ? [i] : []));
  const records: object[] = [];
  for (const { id, levels } of meshes)
    levels.forEach((source, level) => {
      const m = ordered(source);
      const n = m.position.length / 3;
      if (n > 65535) throw new Error(`${id}: too many vertices`);
      const position = snap(m.position, STEP);
      const long = m.uv.some((v) => v < 0 || v > 1);
      const indices = add(streams.index, Uint16Array.from(m.index), m.index.length);
      const attributes = {
        POSITION: add(streams.position, position, n, boxOf(position)),
        NORMAL: add(streams.normal, widened(m.normal), n),
        // Shorts where the uvs stay within the image, else floats.
        TEXCOORD_0: long
          ? add(streams.longUv, snap(m.uv, 1 / 4096), n)
          : add(streams.uv, uvShorts(m.uv), n),
        JOINTS_0: add(streams.joints, m.joints, n),
        WEIGHTS_0: add(streams.weights, weightBytes(m.weights), n),
        ...(m.region ? { _REGION: add(streams.region, Float32Array.from(m.region), n) } : {}),
      };
      let morph = {};
      if (m.buildPosition) {
        const shift = snap(m.buildPosition, SHIFT_STEP);
        const target = {
          POSITION: add(streams.shift, shift, n, boxOf(shift)),
          NORMAL: add(streams.turn, signedBytes(m.buildNormal!), n),
        };
        morph = { targets: [target] };
      }
      records.push({
        name: id,
        primitives: [{ attributes, indices, ...morph }],
        ...(m.buildPosition ? { weights: [0], extras: { targetNames: ['build'] } } : {}),
      });
      roots.push(nodes.length);
      nodes.push({
        name: level === 0 ? id : `${id}.lod${level}`,
        mesh: records.length - 1,
        skin: 0,
      });
    });

  let from = 0;
  let plain = 0;
  const codes: Uint8Array[] = [];
  const bufferViews = used.map((s) => {
    const raw = new Uint8Array(s.count * s.stride * (s.pack === toNormals ? 4 : 1));
    let at = 0;
    for (const row of s.rows) {
      raw.set(row, at);
      at += row.length;
    }
    if (at !== raw.length) throw new Error('a stream is not of the length its rows say');
    const byteLength = s.count * s.stride;
    const bare = {
      byteLength,
      // The bind matrices are no vertices, and take neither.
      ...(s === streams.bind ? {} : { target: s.triangles ? 34963 : 34962 }),
      ...(s === streams.bind || s.triangles ? {} : { byteStride: s.stride }),
    };
    const byteOffset = from;
    const mode = s.triangles ? 'TRIANGLES' : 'ATTRIBUTES';
    const code = !compress
      ? s.pack === toNormals
        ? new Uint8Array(signedBytes(new Float32Array(raw.buffer), 4).buffer)
        : raw
      : MeshoptEncoder.encodeGltfBuffer(
          s.pack ? s.pack(raw, s.count) : raw,
          s.count,
          s.stride,
          mode,
        );
    const filled = new Uint8Array(pad(code.length));
    filled.set(code);
    codes.push(filled);
    from += filled.length;
    if (!compress) return { buffer: 0, byteOffset, ...bare };
    const packed = {
      buffer: 0,
      byteOffset,
      byteLength: code.length,
      byteStride: s.stride,
      count: s.count,
      mode,
      ...(s.filter ? { filter: s.filter } : {}),
    };
    const view = {
      buffer: 1,
      byteOffset: plain,
      ...bare,
      extensions: { EXT_meshopt_compression: packed },
    };
    plain += pad(byteLength);
    return view;
  });
  const extensions = [...(compress ? ['EXT_meshopt_compression'] : []), 'KHR_mesh_quantization'];
  const json = {
    asset: { version: '2.0', generator: 'nornir tools/characters/skinGlb.ts' },
    extensionsUsed: extensions,
    extensionsRequired: extensions,
    scene: 0,
    scenes: [{ name: 'character', nodes: roots }],
    nodes,
    skins: [
      { name: 'rig', skeleton: 0, inverseBindMatrices: bind, joints: rig.names.map((_, i) => i) },
    ],
    meshes: records,
    accessors,
    bufferViews,
    // The second buffer is where the views lie once unpacked; it holds nothing in the file.
    buffers: [
      { byteLength: from },
      ...(compress
        ? [{ byteLength: plain, extensions: { EXT_meshopt_compression: { fallback: true } } }]
        : []),
    ],
  };
  return glb(json, codes, from);
}

/** Reads one of our own GLBs back: it is quantized, which `gltfReader` does not take. */
export async function readSkinnedGlb(path: string): Promise<Document> {
  await MeshoptDecoder.ready;
  return new NodeIO()
    .registerExtensions([EXTMeshoptCompression, KHRMeshQuantization])
    .registerDependencies({ 'meshopt.decoder': MeshoptDecoder })
    .readBinary(readPacked(path));
}

/** The skinned meshes of a frame by name, from all files the manifest names for it. */
export async function readFrame(
  m: CharacterManifest,
  frame: BodyFrame,
): Promise<Map<string, MeshData>> {
  const files = new Set(m.skinned.filter((s) => s.frame === frame).map((s) => s.file));
  const out = new Map<string, MeshData>();
  for (const f of files)
    for (const [id, mesh] of meshesOf(await readSkinnedGlb(assetFile(m, f)))) out.set(id, mesh);
  return out;
}

/** The meshes of such a document by name, levels as `<id>.lod1` and `<id>.lod2`. */
export function meshesOf(doc: Document): Map<string, MeshData> {
  const out = new Map<string, MeshData>();
  for (const node of doc.getRoot().listNodes()) {
    const prim = node.getMesh()?.listPrimitives()[0];
    if (!prim) continue;
    const floats = (a: Accessor): Float32Array => {
      const size = a.getElementSize();
      const all = new Float32Array(a.getCount() * size);
      const v: number[] = [];
      for (let i = 0; i < a.getCount(); i++) all.set(a.getElement(i, v), i * size);
      return all;
    };
    const target = prim.listTargets()[0];
    const region = prim.getAttribute('_REGION');
    out.set(node.getName(), {
      position: floats(prim.getAttribute('POSITION')!),
      normal: floats(prim.getAttribute('NORMAL')!),
      uv: floats(prim.getAttribute('TEXCOORD_0')!),
      joints: Uint8Array.from(prim.getAttribute('JOINTS_0')!.getArray()!),
      weights: floats(prim.getAttribute('WEIGHTS_0')!),
      index: Uint32Array.from(prim.getIndices()!.getArray()!),
      ...(target && {
        buildPosition: floats(target.getAttribute('POSITION')!),
        buildNormal: floats(target.getAttribute('NORMAL')!),
      }),
      ...(region && { region: Uint8Array.from(region.getArray()!) }),
    });
  }
  return out;
}

const snap = (a: Float32Array, step: number) => a.map((v) => Math.round(v / step) * step + 0);
const pad = (n: number) => (n + 3) & ~3;
/** A float as short as its precision allows. */
const short = (x: number): number => Number(x.toPrecision(7)) + 0;

/** Threes as fours, which rows of four bytes need. */
function widened(a: Float32Array): Float32Array {
  const out = new Float32Array((a.length / 3) * 4);
  for (let i = 0; i < a.length / 3; i++) out.set(a.subarray(i * 3, i * 3 + 3), i * 4);
  return out;
}

const uvShorts = (uv: Float32Array) =>
  Uint16Array.from(uv, (v) => Math.round((Math.round(v * UV_STEPS) / UV_STEPS) * 65535));

/** −1 to 1 in signed bytes; a shift of a normal beyond that is cut. */
const signedBytes = (a: Float32Array, size: 3 | 4 = 3) =>
  Int8Array.from(size === 3 ? widened(a) : a, (v) =>
    Math.round(Math.max(-1, Math.min(1, v)) * 127),
  );

/** Weights in 255ths that sum to 255 exactly; the largest takes the rounding. */
function weightBytes(weights: Float32Array): Uint8Array {
  const out = new Uint8Array(weights.length);
  for (let i = 0; i < weights.length; i += 4) {
    let sum = 0;
    let top = i;
    for (let k = i; k < i + 4; k++) {
      out[k] = Math.round(weights[k] * 255);
      sum += out[k];
      if (weights[k] > weights[top]) top = k;
    }
    out[top] += 255 - sum;
  }
  return out;
}

/** Triangles in cache order and vertices in the order of their first use: smaller and faster. */
function ordered(m: MeshData): MeshData {
  const index = Uint32Array.from(m.index);
  const [remap, unique] = MeshoptEncoder.reorderMesh(index, true, true);
  const move = <A extends Float32Array | Uint8Array>(a: A, size: number): A => {
    const out = new (a.constructor as new (n: number) => A)(unique * size);
    for (let i = 0; i < a.length / size; i++)
      if (remap[i] !== 0xffffffff)
        for (let k = 0; k < size; k++) out[remap[i] * size + k] = a[i * size + k];
    return out;
  };
  return {
    position: move(m.position, 3),
    normal: move(m.normal, 3),
    uv: move(m.uv, 2),
    joints: move(m.joints, 4),
    weights: move(m.weights, 4),
    index,
    ...(m.buildPosition && { buildPosition: move(m.buildPosition, 3) }),
    ...(m.buildNormal && { buildNormal: move(m.buildNormal, 3) }),
    ...(m.region && { region: move(m.region, 1) }),
  };
}
