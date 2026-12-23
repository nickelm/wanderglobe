/**
 * The character meshes as the merge takes them (P-051): every level of every part, decoded once
 * and kept in plain arrays. It lives in the worker; the page never sees it.
 */
import type { CharacterManifest } from '../../game/character/manifest';
import { BODY_FRAMES } from '../../game/character/peoples';
import type { BodyFrame } from '../../game/character/peoples';
import { BODY_REGIONS } from '../../game/items';
import type { BodyRegion } from '../../game/items';
import { ARROW_MESH, arrowOf, cutString, isStrung } from './bow';
import { Glb } from './glb';
import { rimOf } from './rim';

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
  /** The body's region of each triangle, on a garment the one it lies over; null for the rest. */
  region: Uint8Array | null;
  /** The shifts of the heavy build. */
  build: { position: Float32Array; normal: Float32Array } | null;
  /** Each vertex's distance to an open edge of the mesh, 255 at `EDGE_REACH` and beyond. */
  edge: Uint8Array;
  /** The way round that edge (`rim.ts`); rigid things have none. */
  ring?: Uint8Array;
}

export class MeshLibrary {
  /** By id and level: `sword.blade.arming`, `body.masculine.lod1`. */
  readonly meshes = new Map<string, LibraryMesh>();
  bytes = 0;

  /** `files` are the GLBs the manifest names, in the order masculine, feminine, rigid. */
  static async read(files: readonly ArrayBuffer[]): Promise<MeshLibrary> {
    const out = new MeshLibrary();
    for (const file of files) out.add(await Glb.open(file));
    for (const frame of BODY_FRAMES) out.placeClothes(frame);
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

  /**
   * Gives a frame's garments the regions of its body, by the planes the body is cut along, so that
   * what lies whole beneath another garment is left out like skin is. A triangle that reaches over
   * a line goes with the region that is seen more: the one nearer the hands, the feet or the head.
   */
  private placeClothes(frame: BodyFrame): void {
    const body = this.meshes.get(`body.${frame}`);
    if (!body?.region) return;
    const at = linesOf(body, body.region);
    for (const [id, m] of this.meshes) {
      if (m.region || !m.joints || !id.includes(`.${frame}`)) continue;
      m.region = Uint8Array.from({ length: m.index.length / 3 }, (_, t) => {
        let best = 0;
        let rank = -1;
        for (let k = t * 3; k < t * 3 + 3; k++) {
          const v = m.index[k] * 3;
          const r = at(m.position[v], m.position[v + 1]);
          if (OUTWARD[r] > rank) [best, rank] = [r, OUTWARD[r]];
        }
        return best;
      });
      this.bytes += m.region.byteLength;
    }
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
      let m: LibraryMesh = {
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
        ...(at.JOINTS_0 === undefined
          ? { edge: new Uint8Array(position.length / 3).fill(255) }
          : rimOf(position, index)),
      };
      if (isStrung(node.name)) {
        if (!this.meshes.has(ARROW_MESH)) this.meshes.set(ARROW_MESH, arrowOf(m));
        m = cutString(m);
      }
      this.meshes.set(node.name, m);
      for (const a of [m.position, m.normal, m.uv, m.index, m.joints, m.weights, m.region, m.edge])
        this.bytes += a?.byteLength ?? 0;
      if (m.build) this.bytes += 2 * m.position.byteLength;
    }
  }
}

const at = (r: BodyRegion) => BODY_REGIONS.indexOf(r);
/** Of two regions the further one from the middle of the body has the higher number. */
const OUTWARD = BODY_REGIONS.map((r) =>
  (
    ['torso', 'hips', 'shoulders', 'upperArms', 'forearms', 'hands', 'thighs', 'shins'] as const
  ).indexOf(r as 'torso'),
).map((i, r) => (i < 0 ? 8 + r : i));

/** Reads off a body where its regions meet and says which one a place of the bind pose is over. */
function linesOf(m: LibraryMesh, region: Uint8Array): (x: number, y: number) => number {
  const side = new Float32Array(BODY_REGIONS.length).fill(Infinity);
  const low = new Float32Array(BODY_REGIONS.length).fill(Infinity);
  for (let i = 0; i < m.index.length; i++) {
    const [r, v] = [region[(i / 3) | 0], m.index[i] * 3];
    side[r] = Math.min(side[r], Math.abs(m.position[v]));
    low[r] = Math.min(low[r], m.position[v + 1]);
  }
  const outward = (['hands', 'forearms', 'upperArms', 'shoulders'] as const).map(at);
  const down = (['neck', 'torso', 'hips', 'thighs', 'shins'] as const).map(at);
  // The neck's line is slanted, low in front: collars count from a little over its lowest point.
  low[at('neck')] += 0.03;
  return (x, y) => {
    const out = Math.abs(x);
    if (y > low[at('shoulders')]) for (const r of outward) if (out > side[r] - 1e-4) return r;
    for (const r of down) if (y > low[r] - 1e-4) return r;
    return at('feet');
  };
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

export const fileList = (m: CharacterManifest): string[] => [
  m.files.skinned.masculine,
  m.files.skinned.feminine,
  m.files.rigid,
];
