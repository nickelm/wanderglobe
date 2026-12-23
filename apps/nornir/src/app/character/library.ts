/**
 * The character meshes as the merge takes them (P-051): every level of every part, decoded once
 * and kept in plain arrays. It lives in the worker; the page never sees it.
 */
import type { CharacterManifest } from '../../game/character/manifest';
import { Glb } from './glb';

export interface LibraryMesh {
  vertices: number;
  position: Float32Array;
  normal: Float32Array;
  uv: Float32Array;
  index: Uint16Array;
  /** Null for a rigid mesh. */
  joints: Uint8Array | null;
  /** Whole numbers that sum to 255. */
  weights: Uint8Array | null;
  /** The body's region of each triangle; null where there are none. */
  region: Uint8Array | null;
  /** The shifts of the heavy build. */
  build: { position: Float32Array; normal: Float32Array } | null;
  /** Each vertex's distance to an open edge of the mesh, 255 at `EDGE_REACH` and beyond. */
  edge: Uint8Array;
}

/** How far from its edge a piece still knows of it (m). */
export const EDGE_REACH = 0.064;

export class MeshLibrary {
  /** By id and level: `sword.blade.arming`, `body.masculine.lod1`. */
  readonly meshes = new Map<string, LibraryMesh>();
  bytes = 0;

  /** `files` are the GLBs the manifest names, in the order masculine, feminine, rigid. */
  static async read(files: readonly ArrayBuffer[]): Promise<MeshLibrary> {
    const out = new MeshLibrary();
    for (const file of files) out.add(await Glb.open(file));
    return out;
  }

  /** The finest level there is at or below `level`: a rigid part has two. */
  get(id: string, level: number): LibraryMesh | undefined {
    for (let l = level; l > 0; l--) {
      const m = this.meshes.get(`${id}.lod${l}`);
      if (m) return m;
    }
    return this.meshes.get(id);
  }

  private add(glb: Glb): void {
    for (const node of glb.json.nodes) {
      if (node.mesh === undefined) continue;
      const [p] = glb.json.meshes![node.mesh].primitives;
      const at = p.attributes;
      const position = glb.read(at.POSITION);
      const [t, s] = [node.translation ?? [0, 0, 0], node.scale ?? [1, 1, 1]];
      for (let i = 0; i < position.length; i++) position[i] = position[i] * s[i % 3] + t[i % 3];
      const index = Uint16Array.from(glb.read(p.indices));
      const target = p.targets?.[0];
      const region = at._REGION === undefined ? null : glb.read(at._REGION);
      const m: LibraryMesh = {
        vertices: position.length / 3,
        position,
        normal: glb.read(at.NORMAL),
        uv: glb.read(at.TEXCOORD_0),
        index,
        joints: at.JOINTS_0 === undefined ? null : Uint8Array.from(glb.read(at.JOINTS_0)),
        weights: at.WEIGHTS_0 === undefined ? null : wholeWeights(glb.read(at.WEIGHTS_0)),
        region:
          region && Uint8Array.from({ length: index.length / 3 }, (_, i) => region[index[i * 3]]),
        build: target
          ? { position: glb.read(target.POSITION), normal: glb.read(target.NORMAL) }
          : null,
        edge: edgeDistance(position, index),
      };
      this.meshes.set(node.name, m);
      for (const a of [m.position, m.normal, m.uv, m.index, m.joints, m.weights, m.region, m.edge])
        this.bytes += a?.byteLength ?? 0;
      if (m.build) this.bytes += 2 * m.position.byteLength;
    }
  }
}

/** Weights as bytes whose sum is 255, so that a vertex is not scaled by a rounding. */
function wholeWeights(w: Float32Array): Uint8Array {
  const out = new Uint8Array(w.length);
  for (let i = 0; i < w.length; i += 4) {
    let sum = 0;
    let most = i;
    for (let k = i; k < i + 4; k++) {
      sum += out[k] = Math.round(w[k] * 255);
      if (out[k] > out[most]) most = k;
    }
    out[most] += 255 - sum;
  }
  return out;
}

/**
 * Each vertex's way along the mesh to its nearest open edge (an edge of one triangle only), in
 * 255ths of `EDGE_REACH`. Vertices split by a seam count as one.
 */
export function edgeDistance(position: Float32Array, index: Uint16Array): Uint8Array {
  const n = position.length / 3;
  const weld = new Int32Array(n);
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = [0, 1, 2].map((k) => Math.round(position[i * 3 + k] * 4096)).join();
    const first = seen.get(key);
    if (first === undefined) seen.set(key, i);
    weld[i] = first ?? i;
  }
  const uses = new Map<number, number>();
  const pair = (a: number, b: number) => (a < b ? a * n + b : b * n + a);
  for (let i = 0; i < index.length; i += 3)
    for (let k = 0; k < 3; k++) {
      const a = weld[index[i + k]];
      const b = weld[index[i + ((k + 1) % 3)]];
      if (a !== b) uses.set(pair(a, b), (uses.get(pair(a, b)) ?? 0) + 1);
    }
  const d = new Float32Array(n).fill(EDGE_REACH);
  let open = false;
  for (const [key, count] of uses)
    if (count === 1) {
      d[Math.floor(key / n)] = d[key % n] = 0;
      open = true;
    }
  // Lengths are relaxed over the edges until nothing gets shorter: a few rounds within the reach.
  for (let more = open; more;) {
    more = false;
    for (const key of uses.keys()) {
      const a = Math.floor(key / n);
      const b = key % n;
      if (d[a] >= EDGE_REACH && d[b] >= EDGE_REACH) continue;
      // A hair more than the length, so that a rounding cannot make a circle shorter forever.
      const l =
        1e-6 +
        Math.hypot(
          position[a * 3] - position[b * 3],
          position[a * 3 + 1] - position[b * 3 + 1],
          position[a * 3 + 2] - position[b * 3 + 2],
        );
      if (d[a] + l < d[b] - 1e-7) {
        d[b] = d[a] + l;
        more = true;
      } else if (d[b] + l < d[a] - 1e-7) {
        d[a] = d[b] + l;
        more = true;
      }
    }
  }
  return Uint8Array.from({ length: n }, (_, i) => Math.round((255 * d[weld[i]]) / EDGE_REACH));
}

export const fileList = (m: CharacterManifest): string[] => [
  m.files.skinned.masculine,
  m.files.skinned.feminine,
  m.files.rigid,
];
