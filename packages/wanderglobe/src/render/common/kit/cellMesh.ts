/**
 * The packed geometry of a cell of a grown settlement (P-065): many houses, parts and paving
 * written into one mesh, 28 bytes a vertex, as `render/world/city/kitMaterial.ts` reads it. No
 * three.js, so it also runs in tests and tools.
 *
 * A mesh stands on a `Basis`: its frame's axes (x along the wall, y up, z toward the front) in
 * the planet's axes, and its origin relative to the cell's, both taken in float64, so a cell
 * keeps its precision anywhere on the planet.
 */
import { MATERIAL } from '../../../workers/materialKit';
import type { SettlementFrame } from '../../../world/settlements/frame';
import { INSIDE } from '../../../world/settlements/grown/composeMesh';
import type { Slot } from '../../../world/settlements/grown/stylePack';
import { RUN, WEAR } from '../../../world/settlements/grown/weathering';
import type { Quat, V3 } from '../../../world/settlements/grown/warp';
import { KIT_SLOTS, SLOT_INDEX } from './kitGlb';
import type { KitMesh } from './kitGlb';

/** The painted material (`MATERIAL`) of each slot's faces. */
export const SLOT_MATERIAL: Readonly<Record<Slot, number>> = {
  post: MATERIAL.timber,
  board: MATERIAL.timber,
  plaster: MATERIAL.plaster,
  stone: MATERIAL.stone,
  thatch: MATERIAL.thatch,
  ridge: MATERIAL.thatch,
  shingle: MATERIAL.shingle,
  turf: MATERIAL.turf,
  paint: MATERIAL.timber,
  iron: MATERIAL.none,
  pane: MATERIAL.none,
  cloth: MATERIAL.none,
  canvas: MATERIAL.none,
  leaf: MATERIAL.none,
  earth: MATERIAL.earth,
};
const MATERIALS = KIT_SLOTS.map((s) => SLOT_MATERIAL[s]);
const PANE_SLOT = SLOT_INDEX.pane;
const PAINT_SLOT = SLOT_INDEX.paint;

/**
 * What a normal's fourth byte holds (−127..127, read over 127): a pane, or, under 0, what lies
 * inside a house, where neither rain nor snow falls: a surface, a window seen from the room, or a
 * flame that burns day and night.
 */
export const PANE = {
  none: 0,
  window: 64,
  lantern: 127,
  inside: -32,
  within: -64,
  flame: -127,
} as const;

/** A frame on the planet: x along, y up, z to the front, and its origin (all planet's axes). */
export interface Basis {
  x: V3;
  y: V3;
  z: V3;
  /** Relative to the cell's origin (m). */
  o: V3;
}

/** The planet-centered point (m) of a plan's (x, y) at height `z` over the sphere. */
export function planPoint(frame: SettlementFrame, x: number, y: number, z: number): V3 {
  const p = frame.toSphere(x, y);
  const r = frame.radius + z;
  return [p[0] * r, p[1] * r, p[2] * r];
}

/**
 * The basis of something standing at (x, y, z) in a plan, its +x at `angle` from east, as the
 * houses' build frame and the props' part frame have it, relative to `origin` (planet-centered).
 */
export function planBasis(
  frame: SettlementFrame,
  x: number,
  y: number,
  z: number,
  angle: number,
  origin: Readonly<V3>,
): Basis {
  const up = frame.toSphere(x, y);
  const at = planPoint(frame, x, y, z);
  const k = frame.east[0] * up[0] + frame.east[1] * up[1] + frame.east[2] * up[2];
  let e: V3 = [frame.east[0] - up[0] * k, frame.east[1] - up[1] * k, frame.east[2] - up[2] * k];
  const l = Math.sqrt(e[0] * e[0] + e[1] * e[1] + e[2] * e[2]);
  e = [e[0] / l, e[1] / l, e[2] / l];
  const n: V3 = [
    up[1] * e[2] - up[2] * e[1],
    up[2] * e[0] - up[0] * e[2],
    up[0] * e[1] - up[1] * e[0],
  ];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return {
    x: [e[0] * c + n[0] * s, e[1] * c + n[1] * s, e[2] * c + n[2] * s],
    y: [up[0], up[1], up[2]],
    z: [e[0] * s - n[0] * c, e[1] * s - n[1] * c, e[2] * s - n[2] * c],
    o: [at[0] - origin[0], at[1] - origin[1], at[2] - origin[2]],
  };
}

/** `v` in a basis's frame, as a direction in the planet's axes. */
export function along(b: Basis, v: Readonly<V3>): V3 {
  return [
    b.x[0] * v[0] + b.y[0] * v[1] + b.z[0] * v[2],
    b.x[1] * v[0] + b.y[1] * v[1] + b.z[1] * v[2],
    b.x[2] * v[0] + b.y[2] * v[1] + b.z[2] * v[2],
  ];
}

/** A vector turned by a unit quaternion (x, y, z, w). */
export function turnBy(q: Readonly<Quat>, v: Readonly<V3>): V3 {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [
    v[0] + w * tx + y * tz - z * ty,
    v[1] + w * ty + z * tx - x * tz,
    v[2] + w * tz + x * ty - y * tx,
  ];
}

/** The basis of a part standing at `at`, turned by `turn`, in another basis's frame. */
export function partBasis(b: Basis, at: Readonly<V3>, turn: Readonly<Quat>): Basis {
  const o = along(b, at);
  return {
    x: along(b, turnBy(turn, [1, 0, 0])),
    y: along(b, turnBy(turn, [0, 1, 0])),
    z: along(b, turnBy(turn, [0, 0, 1])),
    o: [b.o[0] + o[0], b.o[1] + o[1], b.o[2] + o[2]],
  };
}

/** The quaternion (x, y, z, w) of a basis's rotation. */
export function basisTurn(b: Basis): Quat {
  const [m00, m10, m20] = b.x;
  const [m01, m11, m21] = b.y;
  const [m02, m12, m22] = b.z;
  const t = m00 + m11 + m22;
  if (t > 0) {
    const s = 2 * Math.sqrt(t + 1);
    return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, s / 4];
  }
  if (m00 > m11 && m00 > m22) {
    const s = 2 * Math.sqrt(1 + m00 - m11 - m22);
    return [s / 4, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  }
  if (m11 > m22) {
    const s = 2 * Math.sqrt(1 + m11 - m00 - m22);
    return [(m01 + m10) / s, s / 4, (m12 + m21) / s, (m02 - m20) / s];
  }
  const s = 2 * Math.sqrt(1 + m22 - m00 - m11);
  return [(m02 + m20) / s, (m12 + m21) / s, s / 4, (m10 - m01) / s];
}

/** A mesh whose vertices already know their tints, as `meshHouse` (composeMesh.ts) gives them. */
export interface TintedMesh extends KitMesh {
  /** sRGB bytes per vertex: the slot's tint in this house, in place of the dress's. */
  tint?: Uint8Array;
  /** A byte per vertex, one over each part: which panes light. */
  hash?: Uint8Array;
  /** What the weather left at each vertex (`WEAR`), read by a writer of earthen houses. */
  wear?: Float32Array;
  /** Which vertices are inside a house (`INSIDE`, composeMesh.ts). */
  inside?: Uint8Array;
  /** How far in from its border paving lies (paving.ts), 255 where it is whole. */
  whole?: Uint8Array;
}

/** Colors per slot, linear rgb in `KIT_SLOTS` order: a factor's tint. */
export type SlotColors = Float32Array;

/** How a mesh is dressed as it is written. */
export interface Dress {
  colors: SlotColors;
  /** Share of the panes that light after dark, and the seed that says which. */
  lit: number;
  /** What a lit pane's least level is multiplied by: under 1 it burns on as others go dark. */
  late?: number;
  seed: number;
  /** Panes are lanterns: they light first and brighter. */
  lantern?: boolean;
  soot?: number;
  moss?: number;
  /** One painted material (`MATERIAL`) for every face, in place of the slots' own. */
  material?: number;
  /** The house a piece belongs to, its hash and its neglect (0..1), where the writer is earthen. */
  earth?: { house: Basis; seed: number; neglect: number };
}

/** A hash of integers as a number in [0, 1). */
export function hash01(...n: number[]): number {
  let h = 0x811c9dc5;
  for (const v of n) {
    h = Math.imul(h ^ (v >>> 0), 0x01000193);
    h ^= h >>> 15;
  }
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** An sRGB byte as linear light. */
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const v = i / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
});

/** The share of a part's seed that says whether its panes light, the same at every level. */
export const paneHash = (seed: number) => ((seed & 255) + 0.5) / 256;

/** The least lighting level at which a pane lights: over 1 it never does (kept as 1). */
export function paneThreshold(hash: number, lit: number, late = 1): number {
  return hash >= lit ? 1 : Math.max(1 / 255, (hash / lit) * late);
}

/**
 * The span of a packed texture coordinate, ± m: 16 signed bits, 2 mm a step. (Half floats were
 * tried: three's `float16x2` attribute gave a constant v on lavapipe.)
 */
export const UV_SPAN = 64;
/** Paving counts its coordinates from a whole number of these (m), which every layer divides. */
export const UV_TILE = 48;
/** A texture coordinate (m) as a signed 16-bit share of `UV_SPAN`. */
export const packUv = (v: number): number =>
  Math.max(-32767, Math.min(32767, Math.round((v / UV_SPAN) * 32767)));

const byte = (v: number) => (v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255));

/** A finished mesh's arrays, in the material's packing. */
export interface PackedMesh {
  position: Float32Array;
  kitNormal: Int8Array;
  kitColor: Uint8Array;
  kitUv: Int16Array;
  kitId: Uint8Array;
  index: Uint32Array;
  /** Of earthen houses: the place in the house's frame and the height over the floor (over `UV_SPAN`). */
  kitEarth?: Int16Array;
  /** The normal's x and z in that frame, neglect, and wear (under 0) or hands (over 0). */
  kitWear?: Int8Array;
}

/** Grows as meshes are written into it. */
export class CellWriter {
  vertices = 0;
  indices = 0;
  private position = new Float32Array(3 * 4096);
  private normal = new Int8Array(4 * 4096);
  private color = new Uint8Array(4 * 4096);
  private uv = new Int16Array(2 * 4096);
  private id = new Uint8Array(4 * 4096);
  private index = new Uint32Array(3 * 4096);
  private earth: Int16Array | null;
  private wear: Int8Array | null;
  /** Reach of the vertices about the origin (m): min xyz, max xyz. */
  readonly bounds = new Float32Array([
    Infinity,
    Infinity,
    Infinity,
    -Infinity,
    -Infinity,
    -Infinity,
  ]);

  /**
   * `earthen`: with the 12 bytes a vertex more that earthMaterial.ts and dampMaterial.ts read;
   * `mud`: its walls are mud, laid out by their place on the house and not by their own coordinates.
   */
  constructor(
    readonly earthen = false,
    readonly mud = earthen,
  ) {
    this.earth = earthen ? new Int16Array(4 * 4096) : null;
    this.wear = earthen ? new Int8Array(4 * 4096) : null;
  }

  get triangles(): number {
    return this.indices / 3;
  }

  /**
   * Writes a mesh standing on `b`, stretched by `scale` along its own axes and, with `grade`,
   * sheared up its x (rise over run). Vertices at its foot sink by `sink` m.
   */
  add(
    mesh: TintedMesh,
    b: Basis,
    dress: Dress,
    scale: Readonly<V3> = [1, 1, 1],
    grade = 0,
    sink = 0,
  ): void {
    const n = mesh.slot.length;
    if (n === 0) return;
    this.reserve(n, mesh.index.length);
    const first = this.vertices;
    const soot = byte(dress.soot ?? 0);
    const moss = byte(dress.moss ?? 0);
    const glass = dress.lantern ? PANE.lantern : PANE.window;
    const [sx, sy, sz] = scale;
    for (let i = 0; i < n; i++) {
      const px = mesh.position[i * 3]! * sx;
      const y0 = mesh.position[i * 3 + 1]!;
      const py = y0 * sy + px * grade - (y0 < 0.05 ? sink : 0);
      const pz = mesh.position[i * 3 + 2]! * sz;
      this.vertex(
        b.o[0] + b.x[0] * px + b.y[0] * py + b.z[0] * pz,
        b.o[1] + b.x[1] * px + b.y[1] * py + b.z[1] * pz,
        b.o[2] + b.x[2] * px + b.y[2] * py + b.z[2] * pz,
      );
      // By the inverse transpose of stretch and shear.
      const my = mesh.normal[i * 3 + 1]! / sy;
      const mx = mesh.normal[i * 3]! / sx - my * grade;
      const mz = mesh.normal[i * 3 + 2]! / sz;
      const k = 127 / (Math.sqrt(mx * mx + my * my + mz * mz) || 1);
      const slot = mesh.slot[i]!;
      const pane = slot === PANE_SLOT;
      const o = (this.vertices - 1) * 4;
      this.normal[o] = Math.round((b.x[0] * mx + b.y[0] * my + b.z[0] * mz) * k);
      this.normal[o + 1] = Math.round((b.x[1] * mx + b.y[1] * my + b.z[1] * mz) * k);
      this.normal[o + 2] = Math.round((b.x[2] * mx + b.y[2] * my + b.z[2] * mz) * k);
      const inside = mesh.inside?.[i];
      this.normal[o + 3] = inside
        ? inside === INSIDE.flame
          ? PANE.flame
          : pane
            ? PANE.within
            : PANE.inside
        : pane
          ? glass
          : PANE.none;
      for (let c = 0; c < 3; c++) {
        const tint = mesh.tint ? LINEAR[mesh.tint[i * 3 + c]!]! : dress.colors[slot * 3 + c]!;
        this.color[o + c] = byte(Math.sqrt(Math.max(0, mesh.color[i * 3 + c]! * tint)));
      }
      this.color[o + 3] = mesh.whole?.[i] ?? 255;
      this.uv[o / 2] = packUv(mesh.uv[i * 2]!);
      this.uv[o / 2 + 1] = packUv(mesh.uv[i * 2 + 1]!);
      this.id[o] = dress.material ?? MATERIALS[slot]!;
      const seed = mesh.hash?.[i] ?? dress.seed;
      this.id[o + 1] = pane
        ? dress.lantern
          ? 1
          : byte(paneThreshold(paneHash(seed), dress.lit, dress.late))
        : byte(paneHash(seed));
      this.id[o + 2] = soot;
      this.id[o + 3] = moss;
      if (this.earthen) this.weather(mesh, i, slot, pane, dress, b);
    }
    // A mirrored part's triangles are turned round, so that every face winds outward.
    const flip = sx * sy * sz < 0;
    for (let t = 0; t < mesh.index.length; t += 3) {
      this.index[this.indices] = mesh.index[t]! + first;
      this.index[this.indices + 1] = mesh.index[t + (flip ? 2 : 1)]! + first;
      this.index[this.indices + 2] = mesh.index[t + (flip ? 1 : 2)]! + first;
      this.indices += 3;
    }
  }

  /** The last vertex as an earthen house's: where it is on the house, and its wear. */
  private weather(
    mesh: TintedMesh,
    i: number,
    slot: number,
    pane: boolean,
    dress: Dress,
    own: Basis,
  ): void {
    const v = this.vertices - 1;
    const o = v * 4;
    const h = dress.earth?.house ?? own;
    const d: V3 = [0, 1, 2].map((c) => this.position[v * 3 + c]! - h.o[c]!) as V3;
    const n: V3 = [0, 1, 2].map((c) => this.normal[o + c]!) as V3;
    const by = (a: Readonly<V3>, q: Readonly<V3>) => a[0] * q[0] + a[1] * q[1] + a[2] * q[2];
    const w = mesh.wear;
    const k = i * WEAR.stride;
    const y = by(d, h.y);
    this.earth![o] = packUv(by(d, h.x));
    this.earth![o + 1] = packUv(y);
    this.earth![o + 2] = packUv(by(d, h.z));
    this.earth![o + 3] = packUv(w ? w[k + WEAR.over]! : y + 0.3);
    const sign = (x: number) => Math.max(-127, Math.min(127, Math.round(x)));
    this.wear![o] = sign(by(n, h.x));
    this.wear![o + 1] = sign(by(n, h.z));
    this.wear![o + 2] = sign((dress.earth?.neglect ?? 0.4) * 127);
    this.wear![o + 3] = sign((w ? w[k + WEAR.stain]! : 0) * 127);
    if (pane) return;
    const mud = MATERIALS[slot] === MATERIAL.plaster || MATERIALS[slot] === MATERIAL.earth;
    if (mud && this.mud) {
      // Mud is laid out by its place on the house: its coordinates say where rain runs from.
      this.uv[o / 2] = packUv(w ? w[k + WEAR.runU]! : 0);
      this.uv[o / 2 + 1] = packUv(w ? w[k + WEAR.runV]! : RUN.none);
      this.id[o + 1] = byte(dress.earth?.seed ?? 0.5);
      this.id[o + 3] = byte(w ? w[k + WEAR.bare]! : 0);
    } else this.id[o + 3] = slot === PAINT_SLOT ? 255 : 0;
    if (w) this.id[o + 2] = Math.max(this.id[o + 2]!, byte(w[k + WEAR.soot]!));
  }

  private vertex(x: number, y: number, z: number): void {
    const o = this.vertices * 3;
    this.position[o] = x;
    this.position[o + 1] = y;
    this.position[o + 2] = z;
    const b = this.bounds;
    if (x < b[0]!) b[0] = x;
    if (y < b[1]!) b[1] = y;
    if (z < b[2]!) b[2] = z;
    if (x > b[3]!) b[3] = x;
    if (y > b[4]!) b[4] = y;
    if (z > b[5]!) b[5] = z;
    this.vertices++;
  }

  private reserve(vertices: number, indices: number): void {
    const v = this.vertices + vertices;
    if (v * 3 > this.position.length) {
      const cap = Math.max(v, (this.position.length / 3) * 2);
      this.position = grown(this.position, cap * 3);
      this.normal = grown(this.normal, cap * 4);
      this.color = grown(this.color, cap * 4);
      this.uv = grown(this.uv, cap * 2);
      this.id = grown(this.id, cap * 4);
      if (this.earth) this.earth = grown(this.earth, cap * 4);
      if (this.wear) this.wear = grown(this.wear, cap * 4);
    }
    const i = this.indices + indices;
    if (i > this.index.length) this.index = grown(this.index, Math.max(i, this.index.length * 2));
  }

  /** The arrays, cut to what was written. */
  finish(): PackedMesh {
    const v = this.vertices;
    return {
      position: this.position.slice(0, v * 3),
      kitNormal: this.normal.slice(0, v * 4),
      kitColor: this.color.slice(0, v * 4),
      kitUv: this.uv.slice(0, v * 2),
      kitId: this.id.slice(0, v * 4),
      index: this.index.slice(0, this.indices),
      ...(this.earth && this.wear
        ? { kitEarth: this.earth.slice(0, v * 4), kitWear: this.wear.slice(0, v * 4) }
        : {}),
    };
  }
}

type Grows = Float32Array | Int8Array | Uint8Array | Int16Array | Uint32Array;
function grown<T extends Grows>(a: T, length: number): T {
  const out = new (a.constructor as new (n: number) => T)(length);
  out.set(a);
  return out;
}
