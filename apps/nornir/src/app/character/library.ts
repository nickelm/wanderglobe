/**
 * The character meshes as the merge takes them (P-051): every level of the parts in use, in plain
 * arrays, a file at a time. Past a number of bytes the files used longest ago go. It lives in the
 * worker; the page never sees it.
 */
import type { BodyLines } from '../../game/character/manifest';
import { BODY_REGIONS } from '../../game/items';
import { regionAt } from './bodyLines';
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
  /** What came from each file, the one used last at the end. */
  private readonly files = new Map<string, { ids: string[]; bytes: number }>();

  constructor(private readonly limit = Infinity) {}

  /** Whether a file's meshes are here; it counts as used. */
  use(file: string): boolean {
    const f = this.files.get(file);
    if (!f) return false;
    this.files.delete(file);
    this.files.set(file, f);
    return true;
  }

  /**
   * Takes in a file. `lines` are those of the frame its garments are made for: they get the
   * regions of its body, so that what lies whole beneath another garment is left out like skin is.
   */
  add(file: string, glb: Glb, lines: BodyLines | null): void {
    const before = this.bytes;
    const at = lines && regionAt(lines);
    const ids = this.read(glb, at);
    this.files.set(file, { ids, bytes: this.bytes - before });
  }

  /** Lets go of the files used longest ago until the rest is under the limit; `kept` stay. */
  trim(kept: ReadonlySet<string>): void {
    for (const [file, { ids, bytes }] of this.files) {
      if (this.bytes <= this.limit) return;
      if (kept.has(file)) continue;
      for (const id of ids) this.meshes.delete(id);
      this.files.delete(file);
      this.bytes -= bytes;
    }
  }

  /** The finest level there is at or below `level`: a rigid part has two. */
  get(id: string, level: number): LibraryMesh | undefined {
    for (let l = level; l > 0; l--) {
      const m = this.meshes.get(`${id}.lod${l}`);
      if (m) return m;
    }
    return this.meshes.get(id);
  }

  private read(glb: Glb, over: ((x: number, y: number) => number) | null): string[] {
    const ids: string[] = [];
    const take = (id: string, m: LibraryMesh) => {
      this.meshes.set(id, m);
      ids.push(id);
      for (const a of [m.position, m.normal, m.uv, m.index, m.joints, m.weights, m.region, m.edge])
        this.bytes += a?.byteLength ?? 0;
      if (m.build) this.bytes += 2 * m.position.byteLength;
    };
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
        if (!this.meshes.has(ARROW_MESH)) take(ARROW_MESH, arrowOf(m));
        m = cutString(m);
      }
      if (over && m.joints && !m.region) m.region = regionsOf(m, over);
      take(node.name, m);
    }
    return ids;
  }
}

/** Of two regions the further one from the middle of the body has the higher number. */
const OUTWARD = BODY_REGIONS.map((r) =>
  (
    ['torso', 'hips', 'shoulders', 'upperArms', 'forearms', 'hands', 'thighs', 'shins'] as const
  ).indexOf(r as 'torso'),
).map((i, r) => (i < 0 ? 8 + r : i));

/**
 * The region each triangle of a garment lies over. One that reaches over a line goes with the
 * region that is seen more: the one nearer the hands, the feet or the head.
 */
function regionsOf(m: LibraryMesh, at: (x: number, y: number) => number): Uint8Array {
  return Uint8Array.from({ length: m.index.length / 3 }, (_, t) => {
    let best = 0;
    let rank = -1;
    for (let k = t * 3; k < t * 3 + 3; k++) {
      const v = m.index[k] * 3;
      const r = at(m.position[v], m.position[v + 1]);
      if (OUTWARD[r] > rank) [best, rank] = [r, OUTWARD[r]];
    }
    return best;
  });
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
