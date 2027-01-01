/**
 * Packs the proving ground's wolf (`src/app/proving/gltfWolf.ts`): from the pack's model as it
 * came (`source/wolf.glb`, 1.9 MB, nine tenths of it animation) to a GLB of plain core glTF that
 * three's `GLTFLoader` reads as it read the source, gzipped like the characters' files.
 *
 * - **The mesh, the skin, the materials and the nodes** are the source's, byte for byte; the four
 *   primitives' data lies in one buffer view for each attribute.
 * - **The clips** are those the game plays (`WOLF_KEPT`). A channel that says what the rest pose
 *   says is left out: the loader holds such a bone at rest (`holdRest`). So is a channel of a
 *   joint that moves no vertex (the four pole targets). One that holds still elsewhere keeps its
 *   first key. Every other key is kept, at its own time.
 * - **Rotations** are written as normalized 16-bit integers, times and translations as floats.
 *
 * Pure: the same bytes from the same source, with no library between.
 */
import { join } from 'node:path';
import { glb } from '../characters/glbFile';

/** The pack's model, kept out of the served assets. */
export const WOLF_SOURCE = join(import.meta.dirname, 'source/wolf.glb');
export const WOLF_SOURCE_SHA256 =
  'bdfb3064b2d6d552bc03b07e4757c4e77cfff98f8c7f1058d6341c0eabcb5d5d';
/** Where the packed file goes, as `wolf.<digest>.glbz`. */
export const WOLF_ASSETS = join(import.meta.dirname, '../../assets/models');

/** The clips kept: the ones `WOLF_CLIPS` of the loader names. */
export const WOLF_KEPT: readonly string[] = [
  'Attack',
  'Death',
  'Eating',
  'Gallop',
  'Idle',
  'Idle_2',
  'Idle_2_HeadLow',
  'Idle_HitReact1',
  'Idle_HitReact2',
  'Walk',
];

/** The wolf's length in the game (m): what the tolerances below are measured at. */
const LENGTH = 1.9;
/** A key this near the rest pose, or the channel's first key, says nothing: radians, and meters. */
const STILL_ANGLE = (0.05 * Math.PI) / 180;
const STILL_MOVE = 0.25e-3;
/** A scale this near the rest pose's is the rest pose's. */
const STILL_SCALE = 1e-4;

interface Accessor {
  bufferView: number;
  byteOffset?: number;
  componentType: number;
  normalized?: boolean;
  count: number;
  type: string;
  min?: number[];
  max?: number[];
}
interface BufferView {
  buffer: number;
  byteOffset?: number;
  byteLength: number;
  byteStride?: number;
  target?: number;
}
interface Node {
  name?: string;
  mesh?: number;
  skin?: number;
  children?: number[];
  rotation?: number[];
  scale?: number[];
  translation?: number[];
}
interface Primitive {
  attributes: Record<string, number>;
  indices: number;
  material?: number;
}
type Path = 'translation' | 'rotation' | 'scale';
interface Animation {
  name: string;
  channels: { sampler: number; target: { node: number; path: Path } }[];
  samplers: { input: number; output: number; interpolation?: string }[];
}
export interface Gltf {
  scene?: number;
  scenes: unknown[];
  nodes: Node[];
  materials: unknown[];
  meshes: { name?: string; primitives: Primitive[] }[];
  skins: { name?: string; joints: number[]; inverseBindMatrices: number }[];
  animations: Animation[];
  accessors: Accessor[];
  bufferViews: BufferView[];
  extensionsUsed?: string[];
}

const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const BYTES: Record<number, number> = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const FLOAT = 5126;
const ARRAY_BUFFER = 34962;
const ELEMENT_ARRAY_BUFFER = 34963;

/** A channel of the source: its keys' times and values, a rotation's sign made continuous. */
interface Track {
  node: number;
  path: Path;
  size: number;
  times: Float32Array;
  values: Float64Array;
}

/** What is packed of an animal of the pack, and at which length (m) its tolerances are measured. */
export interface Packing {
  name: string;
  length: number;
  kept: readonly string[];
}
const WOLF: Packing = { name: 'The wolf', length: LENGTH, kept: WOLF_KEPT };

/** The packed GLB of the wolf's source GLB. */
export const packWolf = (source: Uint8Array): Uint8Array => packAnimal(readGlb(source), WOLF);

/** The packed GLB of an animal of the pack. Meshes without a skin hang from a bone (the stag's antlers). */
export function packAnimal(
  { json, bin }: { json: Gltf; bin: Uint8Array },
  of: Packing,
): Uint8Array {
  const { name: who, kept } = of;
  if (json.extensionsUsed?.length) throw new Error(`${who}: the source uses extensions`);
  if (json.skins.length !== 1) throw new Error(`${who}: one skin is expected`);
  const [skin] = json.skins;

  /** An accessor's bytes as they lie in the source. */
  const bytesOf = (index: number): Uint8Array => {
    const a = json.accessors[index];
    const view = json.bufferViews[a.bufferView];
    const each = SIZE[a.type] * BYTES[a.componentType];
    if (view.byteStride !== undefined && view.byteStride !== each)
      throw new Error(`${who}: accessor ${index} is interleaved`);
    const at = (view.byteOffset ?? 0) + (a.byteOffset ?? 0);
    return bin.slice(at, at + a.count * each);
  };
  const floats = (index: number): Float32Array => {
    if (json.accessors[index].componentType !== FLOAT)
      throw new Error(`${who}: accessor ${index} holds no floats`);
    return new Float32Array(bytesOf(index).buffer);
  };

  // ---- What is written: the buffer's parts, each a multiple of 4 bytes long, and their views.
  const parts: Uint8Array[] = [];
  const views: BufferView[] = [];
  const accessors: Accessor[] = [];
  let length = 0;
  const addView = (bytes: Uint8Array, more: Partial<BufferView> = {}): number => {
    const part = new Uint8Array(Math.ceil(bytes.length / 4) * 4);
    part.set(bytes);
    views.push({ buffer: 0, byteOffset: length, byteLength: bytes.length, ...more });
    parts.push(part);
    length += part.length;
    return views.length - 1;
  };
  const offset = (bytes: number) => (bytes ? { byteOffset: bytes } : {});

  // ---- The meshes: every primitive's data unchanged, one view for each attribute and the indices.
  // Vertex colors, which the game does not read, are left out.
  const meshes = json.meshes.map((mesh) => {
    const names = Object.keys(mesh.primitives[0].attributes).filter((n) => !n.startsWith('COLOR'));
    for (const p of mesh.primitives)
      if (names.some((n) => p.attributes[n] === undefined))
        throw new Error(`${who}: the primitives differ in their attributes`);
    const kinds = [
      ...names.map((name) => ({ of: (p: Primitive) => p.attributes[name], index: false })),
      { of: (p: Primitive) => p.indices, index: true },
    ];
    const written = kinds.map(({ of, index }) => {
      const first = json.accessors[of(mesh.primitives[0])];
      const each = SIZE[first.type] * BYTES[first.componentType];
      const data = concat(mesh.primitives.map((p) => bytesOf(of(p))));
      // Vertex accessors that share a view must name its stride.
      return addView(
        data,
        index ? { target: ELEMENT_ARRAY_BUFFER } : { byteStride: each, target: ARRAY_BUFFER },
      );
    });
    const at = kinds.map(() => 0);
    const primitives = mesh.primitives.map((p) => {
      const put = kinds.map(({ of }, k) => {
        const a = json.accessors[of(p)];
        const { byteOffset: _, ...rest } = a;
        accessors.push({ ...rest, bufferView: written[k], ...offset(at[k]) });
        at[k] += a.count * SIZE[a.type] * BYTES[a.componentType];
        return accessors.length - 1;
      });
      const attributes = Object.fromEntries(names.map((name, k) => [name, put[k]]));
      return { ...p, attributes, indices: put[names.length] };
    });
    return { ...mesh, primitives };
  });
  {
    const { byteOffset: _, ...rest } = json.accessors[skin.inverseBindMatrices];
    accessors.push({ ...rest, bufferView: addView(bytesOf(skin.inverseBindMatrices)) });
  }
  const inverseBindMatrices = accessors.length - 1;

  // ---- The nodes that move a vertex: the weighted joints and all above them.
  const parent = json.nodes.map(() => -1);
  json.nodes.forEach((n, i) => n.children?.forEach((c) => (parent[c] = i)));
  const moves = new Set<number>();
  const carries = (node: number): void => {
    for (let n = node; n >= 0 && !moves.has(n); n = parent[n]) moves.add(n);
  };
  let lo = Infinity;
  let hi = -Infinity;
  json.nodes.forEach((n, i) => {
    if (n.mesh !== undefined && n.skin === undefined) carries(i);
  });
  for (const p of json.meshes.flatMap((m) => m.primitives)) {
    if (p.attributes.JOINTS_0 === undefined) continue;
    const joints = bytesOf(p.attributes.JOINTS_0);
    if (json.accessors[p.attributes.JOINTS_0].componentType !== 5121)
      throw new Error(`${who}: the joints are expected as bytes`);
    const weights = floats(p.attributes.WEIGHTS_0);
    for (let i = 0; i < joints.length; i++) if (weights[i] > 0) carries(skin.joints[joints[i]]);
    const position = json.accessors[p.attributes.POSITION];
    lo = Math.min(lo, position.min![2]);
    hi = Math.max(hi, position.max![2]);
  }
  /** Meters in one of the model's units: its bind pose is `LENGTH` long, along z. */
  const unit = of.length / (hi - lo);

  // ---- The clips.
  const times: number[] = [];
  const rotations: number[] = [];
  const translations: number[] = [];
  const timeView = views.length;
  const rotationView = timeView + 1;
  const translationView = timeView + 2;
  /** The accessor of a row of times, by the row: clips of one length share theirs. */
  const timeAccessors = new Map<string, number>();
  const timesOf = (row: number[]): number => {
    const key = row.join();
    let a = timeAccessors.get(key);
    if (a === undefined) {
      a = accessors.length;
      accessors.push({
        bufferView: timeView,
        ...offset(4 * times.length),
        componentType: FLOAT,
        count: row.length,
        type: 'SCALAR',
        min: [row[0]],
        max: [row[row.length - 1]],
      });
      times.push(...row);
      timeAccessors.set(key, a);
    }
    return a;
  };

  const missing = kept.filter((name) => !json.animations.some((a) => a.name === name));
  if (missing.length) throw new Error(`${who}: the source lacks the clips ${missing.join(', ')}`);
  const animations = json.animations
    .filter((a) => kept.includes(a.name))
    .map((animation) => {
      const all = animation.channels.map(({ sampler, target }): Track => {
        const s = animation.samplers[sampler];
        if ((s.interpolation ?? 'LINEAR') !== 'LINEAR')
          throw new Error(`${who}: ${animation.name} is not linear`);
        const size = target.path === 'rotation' ? 4 : 3;
        const values = Float64Array.from(floats(s.output));
        if (size === 4)
          for (let f = 4; f < values.length; f += 4) {
            let dot = 0;
            for (let k = 0; k < 4; k++) dot += values[f + k] * values[f - 4 + k];
            if (dot < 0) for (let k = 0; k < 4; k++) values[f + k] *= -1;
          }
        return { node: target.node, path: target.path, size, times: floats(s.input), values };
      });
      const end = Math.max(...all.map((t) => t.times[t.times.length - 1]));

      /** Whether every key from `from` on is within the tolerance of `value`. */
      const stays = (t: Track, value: ArrayLike<number>, from: number): boolean => {
        for (let f = from; f < t.times.length; f++) {
          const away =
            t.path === 'rotation'
              ? angle(t.values, f * 4, value)
              : distance(t.values, f * 3, value) * (t.path === 'scale' ? 1 : unit);
          const most =
            t.path === 'rotation' ? STILL_ANGLE : t.path === 'scale' ? STILL_SCALE : STILL_MOVE;
          if (away > most) return false;
        }
        return true;
      };
      const tracks = all.filter((t) => {
        const rest = stays(t, restOf(json.nodes[t.node], t.path), 0);
        if (t.path === 'scale') {
          if (!rest) throw new Error(`${who}: ${animation.name} scales a joint`);
          return false;
        }
        return moves.has(t.node) && !rest;
      });
      if (!tracks.length) throw new Error(`${who}: nothing moves in ${animation.name}`);
      // The keys kept, by their number: of a channel that holds still, the first.
      const keys = tracks.map((t) =>
        stays(t, t.values.subarray(0, t.size), 1) ? [0] : [...t.times.keys()],
      );
      // A clip is as long as its last key is late.
      if (keys.every((k) => k.length === 1)) keys[0] = [0, tracks[0].times.length - 1];
      if (Math.max(...tracks.map((t, i) => t.times[keys[i][keys[i].length - 1]])) !== end)
        throw new Error(`${who}: ${animation.name} would end early`);

      const samplers = tracks.map((t, i) => {
        const input = timesOf(keys[i].map((f) => t.times[f]));
        const store = t.path === 'rotation' ? rotations : translations;
        accessors.push(
          t.path === 'rotation'
            ? {
                bufferView: rotationView,
                ...offset(2 * rotations.length),
                componentType: 5122,
                normalized: true,
                count: keys[i].length,
                type: 'VEC4',
              }
            : {
                bufferView: translationView,
                ...offset(4 * translations.length),
                componentType: FLOAT,
                count: keys[i].length,
                type: 'VEC3',
              },
        );
        for (const f of keys[i])
          for (let k = 0; k < t.size; k++) store.push(t.values[f * t.size + k]);
        return { input, output: accessors.length - 1, interpolation: 'LINEAR' };
      });
      const channels = tracks.map((t, i) => ({
        sampler: i,
        target: { node: t.node, path: t.path },
      }));
      return { name: animation.name, channels, samplers };
    });

  const view = (data: ArrayBufferView) =>
    addView(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  const quantized = Int16Array.from(rotations, (x) =>
    Math.max(-32767, Math.min(32767, Math.round(x * 32767))),
  );
  if (
    view(Float32Array.from(times)) !== timeView ||
    view(quantized) !== rotationView ||
    view(Float32Array.from(translations)) !== translationView
  )
    throw new Error(`${who}: the views are out of order`);

  return glb(
    {
      asset: { version: '2.0', generator: 'nornir tools/models/wolf.ts' },
      scene: json.scene ?? 0,
      scenes: json.scenes,
      nodes: json.nodes,
      materials: json.materials,
      meshes,
      skins: [{ ...skin, inverseBindMatrices }],
      animations,
      accessors,
      bufferViews: views,
      buffers: [{ byteLength: length }],
    },
    parts,
    length,
  );
}

/** A GLB's JSON and its binary chunk. */
export function readGlb(file: Uint8Array): { json: Gltf; bin: Uint8Array } {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (v.getUint32(0, true) !== 0x46546c67 || v.getUint32(16, true) !== 0x4e4f534a)
    throw new Error('Not a GLB');
  const head = v.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + head))) as Gltf;
  if (v.getUint32(24 + head, true) !== 0x004e4942) throw new Error('A GLB without a binary chunk');
  return { json, bin: file.subarray(28 + head, 28 + head + v.getUint32(20 + head, true)) };
}

function concat(all: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let at = 0;
  for (const a of all) {
    out.set(a, at);
    at += a.length;
  }
  return out;
}

/** What a node's rest pose says of `path`. */
function restOf(node: Node, path: Path): number[] {
  return (
    node[path] ?? (path === 'rotation' ? [0, 0, 0, 1] : path === 'scale' ? [1, 1, 1] : [0, 0, 0])
  );
}

/** The angle (radians) between the rotation at `at` in `values` and the rotation `to`. */
function angle(values: ArrayLike<number>, at: number, to: ArrayLike<number>): number {
  let dot = 0;
  let a = 0;
  let b = 0;
  for (let k = 0; k < 4; k++) {
    dot += values[at + k] * to[k];
    a += values[at + k] ** 2;
    b += to[k] ** 2;
  }
  return 2 * Math.acos(Math.min(1, Math.abs(dot) / Math.sqrt(a * b)));
}

/** The distance between the vector at `at` in `values` and `to`. */
function distance(values: ArrayLike<number>, at: number, to: ArrayLike<number>): number {
  return Math.hypot(values[at] - to[0], values[at + 1] - to[1], values[at + 2] - to[2]);
}
