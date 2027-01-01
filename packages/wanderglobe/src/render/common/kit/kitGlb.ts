/**
 * A kit's geometry, and its reader from a GLB (P-065), without three.js, so that the same code
 * serves the main thread, a worker, the Node tools and the tests. The settlement kits ship packed
 * (`kitPacked.ts`); a GLB is the trees' kit. Both are our own (Blender scripts in
 * `tools/settlementKit/` and `tools/treeKit/`), so the reader takes what they write and nothing
 * else: one binary chunk, no compression, no images, triangles.
 *
 * Each mesh node `<id>_lod0` to `_lod2` becomes a `KitMesh`: its primitives, one per material
 * slot (`mn_<slot>`), merged into one indexed list with the slot kept per vertex. Texture
 * coordinates are meters with v up the face, as the kit's own writer keeps them. The baked color
 * stands for "no change" at `KIT_NEUTRAL`, so that light wear fits a byte; it is divided by that
 * here, so 1 leaves a tint as it is.
 */
import type { Slot } from '../../../world/settlements/grown/stylePack';

/** The slots in the order their numbers have in `KitMesh.slot`. */
export const KIT_SLOTS = [
  'post',
  'board',
  'plaster',
  'stone',
  'thatch',
  'ridge',
  'shingle',
  'turf',
  'paint',
  'iron',
  'pane',
  'cloth',
  'canvas',
  'leaf',
  'earth',
] as const satisfies readonly Slot[];

/** A slot's number in `KitMesh.slot`. */
export const SLOT_INDEX = Object.fromEntries(KIT_SLOTS.map((s, i) => [s, i])) as Record<
  Slot,
  number
>;

/** The levels of detail a kit has. */
export const KIT_LODS = 3;
/** The baked vertex color (linear) that leaves a tint as it is (tools/settlementKit/README.md). */
export const KIT_NEUTRAL = 0.8;

/** One part at one level, in the part frame (kitManifest.ts), indexed triangles. */
export interface KitMesh {
  /** xyz per vertex (m). */
  position: Float32Array;
  /** Unit normals. */
  normal: Float32Array;
  /** Linear rgb per vertex, occlusion and wear baked in: a factor on the slot's tint. */
  color: Float32Array;
  /** u along the face, v up it or up the slope (m). */
  uv: Float32Array;
  /** `KIT_SLOTS` index per vertex; the three corners of a triangle agree. */
  slot: Uint8Array;
  index: Uint32Array;
}

export interface KitPart {
  id: string;
  /** By level; null where the part is dropped. */
  lods: (KitMesh | null)[];
  /** Bounds of the finest level (m): min xyz, max xyz. */
  bounds: Float32Array;
}

export type Kit = ReadonlyMap<string, KitPart>;

const MAGIC = 0x46546c67;
const CHUNK_JSON = 0x4e4f534a;
const CHUNK_BIN = 0x004e4942;
const COMPONENTS: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

interface Accessor {
  bufferView?: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: string;
}
interface GltfJson {
  nodes?: {
    name?: string;
    mesh?: number;
    rotation?: number[];
    scale?: number[];
    matrix?: number[];
  }[];
  meshes?: {
    name?: string;
    primitives: {
      attributes: Record<string, number>;
      indices?: number;
      material?: number;
      mode?: number;
    }[];
  }[];
  materials?: { name?: string }[];
  accessors?: Accessor[];
  bufferViews?: { byteOffset?: number; byteLength: number; byteStride?: number }[];
  extensionsRequired?: string[];
}

/** One component's size, reader and the divisor of its normalized form, by glTF component type. */
const TYPES: Record<
  number,
  { size: number; read: (v: DataView, o: number) => number; unit: number }
> = {
  5120: { size: 1, read: (v, o) => v.getInt8(o), unit: 127 },
  5121: { size: 1, read: (v, o) => v.getUint8(o), unit: 255 },
  5122: { size: 2, read: (v, o) => v.getInt16(o, true), unit: 32767 },
  5123: { size: 2, read: (v, o) => v.getUint16(o, true), unit: 65535 },
  5125: { size: 4, read: (v, o) => v.getUint32(o, true), unit: 1 },
  5126: { size: 4, read: (v, o) => v.getFloat32(o, true), unit: 1 },
};

/** The JSON chunk and the binary chunk of a GLB. */
export function openGlb(glb: ArrayBuffer): { json: GltfJson; bin: DataView } {
  const head = new DataView(glb);
  if (glb.byteLength < 20 || head.getUint32(0, true) !== MAGIC) throw new Error('kit: not a GLB');
  let json: GltfJson | null = null;
  let bin: DataView | null = null;
  for (let at = 12; at + 8 <= glb.byteLength;) {
    const size = head.getUint32(at, true);
    const type = head.getUint32(at + 4, true);
    if (at + 8 + size > glb.byteLength) throw new Error('kit: the GLB is cut short');
    if (type === CHUNK_JSON)
      json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, at + 8, size))) as GltfJson;
    else if (type === CHUNK_BIN && !bin) bin = new DataView(glb, at + 8, size);
    at += 8 + size;
  }
  if (!json || !bin) throw new Error('kit: the GLB lacks a chunk');
  if (json.extensionsRequired?.length)
    throw new Error(`kit: extensions ${json.extensionsRequired.join(', ')} are not read`);
  return { json, bin };
}

/** An accessor's values, `width` a row, normalized integers as numbers in 0..1 or −1..1. */
export function readAccessor(
  json: GltfJson,
  bin: DataView,
  index: number,
  width: number,
): Float64Array {
  const a = json.accessors?.[index];
  const type = a && TYPES[a.componentType];
  const n = a ? COMPONENTS[a.type] : undefined;
  const view = a?.bufferView === undefined ? undefined : json.bufferViews?.[a.bufferView];
  if (!a || !type || !n || !view) throw new Error(`kit: accessor ${index} cannot be read`);
  const stride = view.byteStride || type.size * n;
  const start = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const out = new Float64Array(a.count * width);
  const k = a.normalized ? 1 / type.unit : 1;
  for (let i = 0; i < a.count; i++)
    for (let c = 0; c < Math.min(n, width); c++)
      out[i * width + c] = type.read(bin, start + i * stride + c * type.size) * k;
  return out;
}

const NODE = /^(.+)_lod([0-2])$/;

/** The parts of a kit's GLB by id. Throws on a file that breaks the kit's conventions. */
export function parseKit(glb: ArrayBuffer): Map<string, KitPart> {
  const { json, bin } = openGlb(glb);
  const parts = new Map<string, KitPart>();
  for (const node of json.nodes ?? []) {
    const name = NODE.exec(node.name ?? '');
    if (!name || node.mesh === undefined) continue;
    if (!plain(node)) throw new Error(`kit: node ${node.name} is turned or scaled`);
    const id = name[1]!;
    let part = parts.get(id);
    if (!part)
      parts.set(id, (part = { id, lods: [null, null, null], bounds: new Float32Array(6) }));
    part.lods[Number(name[2])] = readMesh(json, bin, node.mesh, node.name!);
  }
  if (parts.size === 0) throw new Error('kit: the GLB holds no part');
  for (const p of parts.values()) p.bounds = meshBounds(p.lods.find((m) => m !== null) ?? null);
  return parts;
}

/** Whether a node stands as its mesh was written: a move is a contact sheet's, and is ignored. */
function plain(node: { rotation?: number[]; scale?: number[]; matrix?: number[] }): boolean {
  if (node.matrix) return false;
  const { rotation: r, scale: s } = node;
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-5;
  return (!r || near(Math.abs(r[3]!), 1)) && (!s || s.every((v) => near(v, 1)));
}

function readMesh(json: GltfJson, bin: DataView, mesh: number, name: string): KitMesh {
  const chunks: KitMesh[] = [];
  for (const p of json.meshes?.[mesh]?.primitives ?? []) {
    if ((p.mode ?? 4) !== 4) throw new Error(`kit: ${name} is not made of triangles`);
    const material = json.materials?.[p.material ?? -1]?.name ?? '';
    // Blender numbers a material it had to copy: mn_post.001.
    const slot = SLOT_INDEX[material.replace(/^mn_/, '').replace(/\.\d+$/, '') as Slot];
    if (slot === undefined) throw new Error(`kit: ${name}: material "${material}" is no slot`);
    const { POSITION, NORMAL, COLOR_0, TEXCOORD_0 } = p.attributes;
    if (POSITION === undefined || NORMAL === undefined)
      throw new Error(`kit: ${name} lacks positions or normals`);
    const position = Float32Array.from(readAccessor(json, bin, POSITION, 3));
    const n = position.length / 3;
    const color = COLOR_0 === undefined ? null : readAccessor(json, bin, COLOR_0, 3);
    const uv = TEXCOORD_0 === undefined ? null : readAccessor(json, bin, TEXCOORD_0, 2);
    chunks.push({
      position,
      normal: Float32Array.from(readAccessor(json, bin, NORMAL, 3)),
      color: color
        ? Float32Array.from(color, (v) => v / KIT_NEUTRAL)
        : new Float32Array(n * 3).fill(1),
      uv: uv ? Float32Array.from(uv) : new Float32Array(n * 2),
      slot: new Uint8Array(n).fill(slot),
      index:
        p.indices === undefined
          ? Uint32Array.from({ length: n }, (_, i) => i)
          : Uint32Array.from(readAccessor(json, bin, p.indices, 1)),
    });
  }
  if (chunks.length === 0) throw new Error(`kit: ${name} is empty`);
  return joinMeshes(chunks);
}

/** Meshes joined into one, in order. */
export function joinMeshes(list: readonly KitMesh[]): KitMesh {
  if (list.length === 1) return list[0]!;
  const vertices = list.reduce((n, m) => n + m.slot.length, 0);
  const out: KitMesh = {
    position: new Float32Array(vertices * 3),
    normal: new Float32Array(vertices * 3),
    color: new Float32Array(vertices * 3),
    uv: new Float32Array(vertices * 2),
    slot: new Uint8Array(vertices),
    index: new Uint32Array(list.reduce((n, m) => n + m.index.length, 0)),
  };
  let v = 0;
  let t = 0;
  for (const m of list) {
    out.position.set(m.position, v * 3);
    out.normal.set(m.normal, v * 3);
    out.color.set(m.color, v * 3);
    out.uv.set(m.uv, v * 2);
    out.slot.set(m.slot, v);
    for (let i = 0; i < m.index.length; i++) out.index[t + i] = m.index[i]! + v;
    v += m.slot.length;
    t += m.index.length;
  }
  return out;
}

/** A mesh's bounds (m): min xyz, max xyz; zeros without one. */
export function meshBounds(m: KitMesh | null): Float32Array {
  const b = new Float32Array(6);
  if (!m || m.position.length === 0) return b;
  b.fill(Infinity, 0, 3);
  b.fill(-Infinity, 3);
  for (let i = 0; i < m.position.length; i++) {
    const c = i % 3;
    b[c] = Math.min(b[c]!, m.position[i]!);
    b[c + 3] = Math.max(b[c + 3]!, m.position[i]!);
  }
  return b;
}
