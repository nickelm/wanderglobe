/**
 * Reads the character GLBs in a worker (P-051): the few parts of glTF our import writes (meshopt
 * streams, quantized attributes, node names), without three, whose loader would bring the whole
 * library into the worker for this.
 */
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

interface MeshoptView {
  byteOffset?: number;
  byteLength: number;
  byteStride: number;
  count: number;
  mode: string;
  filter?: string;
}
interface Accessor {
  bufferView: number;
  byteOffset?: number;
  count: number;
  componentType: number;
  normalized?: boolean;
  type: string;
}
interface Json {
  nodes: {
    name: string;
    mesh?: number;
    children?: number[];
    translation?: number[];
    rotation?: number[];
    scale?: number[];
  }[];
  meshes?: {
    primitives: {
      attributes: Record<string, number>;
      indices: number;
      targets?: Record<string, number>[];
    }[];
  }[];
  animations?: {
    name: string;
    channels: { sampler: number; target: { node: number; path: string } }[];
    samplers: { input: number; output: number }[];
  }[];
  accessors: Accessor[];
  bufferViews: {
    byteOffset?: number;
    byteLength: number;
    byteStride?: number;
    extensions?: { EXT_meshopt_compression?: MeshoptView };
  }[];
}

const SIZES: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
/** By glTF's component type: bytes, and what a normalized value is divided by. */
const COMPONENTS: Record<number, readonly [number, number]> = {
  5120: [1, 127],
  5121: [1, 255],
  5122: [2, 32767],
  5123: [2, 65535],
  5125: [4, 1],
  5126: [4, 1],
};

export class Glb {
  readonly json: Json;
  private readonly bin: Uint8Array;
  private readonly views = new Map<number, Uint8Array>();

  /** Resolves once the decoder is there, which `new Glb` needs. */
  static async open(file: ArrayBuffer): Promise<Glb> {
    await MeshoptDecoder.ready;
    return new Glb(file);
  }

  private constructor(file: ArrayBuffer) {
    const v = new DataView(file);
    if (v.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
    const length = v.getUint32(12, true);
    this.json = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, length))) as Json;
    this.bin = new Uint8Array(file, 28 + length, v.getUint32(20 + length, true));
  }

  private view(i: number): Uint8Array {
    let out = this.views.get(i);
    if (out) return out;
    const v = this.json.bufferViews[i];
    const m = v.extensions?.EXT_meshopt_compression;
    if (m) {
      out = new Uint8Array(m.count * m.byteStride);
      const from = m.byteOffset ?? 0;
      MeshoptDecoder.decodeGltfBuffer(
        out,
        m.count,
        m.byteStride,
        this.bin.subarray(from, from + m.byteLength),
        m.mode,
        m.filter,
      );
    } else out = this.bin.slice(v.byteOffset ?? 0, (v.byteOffset ?? 0) + v.byteLength);
    this.views.set(i, out);
    return out;
  }

  /** An accessor's numbers, tightly packed, normalized ones as −1 to 1. */
  read(index: number): Float32Array {
    const a = this.json.accessors[index];
    const n = SIZES[a.type];
    const [bytes, unit] = COMPONENTS[a.componentType];
    const raw = this.view(a.bufferView);
    const v = this.json.bufferViews[a.bufferView];
    const stride = v.extensions?.EXT_meshopt_compression?.byteStride ?? v.byteStride ?? n * bytes;
    const data = new DataView(raw.buffer, raw.byteOffset + (a.byteOffset ?? 0));
    const out = new Float32Array(a.count * n);
    const k = a.normalized ? 1 / unit : 1;
    for (let i = 0, o = 0; i < a.count; i++)
      for (let c = 0; c < n; c++, o++) {
        const at = i * stride + c * bytes;
        let x: number;
        switch (a.componentType) {
          case 5120:
            x = data.getInt8(at);
            break;
          case 5121:
            x = data.getUint8(at);
            break;
          case 5122:
            x = data.getInt16(at, true);
            break;
          case 5123:
            x = data.getUint16(at, true);
            break;
          case 5125:
            x = data.getUint32(at, true);
            break;
          default:
            x = data.getFloat32(at, true);
        }
        out[o] = x * k;
      }
    return out;
  }
}
