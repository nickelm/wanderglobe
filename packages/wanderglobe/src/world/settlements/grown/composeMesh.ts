/**
 * From a composed house to one bent mesh (P-065, stage 4), for the renderer, the tools and the
 * tests alike. The caller hands in each part's geometry; a part it does not have is drawn as the
 * plain box the grammar laid it out by. Every vertex goes through the house's one warp, so parts
 * that met straight still meet.
 */
import { cos as exactCos, sin as exactSin } from '../../../core/exact';
import { partOf } from './grammarParts';
import { rgbOf } from './composeColors';
import {
  FAR,
  SLOTS,
  type BoxPiece,
  type Face,
  type HouseBuild,
  type PartPlacement,
  type V3,
} from './composeTypes';
import type { KitManifest } from './kitManifest';
import type { RoofMaterial, Slot } from './stylePack';
import type { House } from './types';
import { WEAR, type Weathering } from './weathering';
import { rotate, unit, warpNormal, warpRigid, wave, type Quat } from './warp';

/** A part's triangles in its own frame: a kit's `KitMesh` is one. */
export interface PartGeometry {
  position: Float32Array;
  normal: Float32Array;
  /** Linear rgb, a factor on the slot's tint: 1 leaves it as it is. */
  color: Float32Array;
  /** Meters; u along the face, v up it. */
  uv: Float32Array;
  /** `SLOTS` index per vertex. */
  slot: Uint8Array;
  index: Uint32Array;
}

/** A part's geometry at a level, or null for none there. `undefined`: the kit lacks the part. */
export type GeometryOf = (part: string, lod: number) => PartGeometry | null | undefined;

/** A house's triangles in the build frame, bent. */
export interface HouseMesh extends PartGeometry {
  /** sRGB of each vertex's slot in this house. */
  tint: Uint8Array;
  /** A byte per vertex that is the same over one part: which panes light up, how a board wears. */
  hash: Uint8Array;
  /** What the weather left at each vertex (`WEAR`), where it was asked for. */
  wear?: Float32Array;
  /** `INSIDE` per vertex; absent where the mesh has nothing under a roof one can walk beneath. */
  inside?: Uint8Array;
}

/** Where a vertex is: in the open, in a room or a niche no snow or rain reaches, or a flame in one. */
export const INSIDE = { none: 0, room: 1, flame: 2 } as const;

/** Parts that are open rooms: what lies this far behind their face (m, the part's −z) is inside. */
const NICHE = { part: 'arcade-', deep: 0.3 } as const;

export interface MeshOptions {
  /** The house's weathering, for a pack whose material shows it. */
  weathering?: Weathering;
  /** Merge the rigid details (doors, windows, chimneys, signs) as well. Default true. */
  details?: boolean;
  /** Draw the inside of an enterable house. Default false. */
  interior?: boolean;
  /** The kit, for the sizes of doors and windows in the far shell. */
  kit?: KitManifest | null;
}

const SLOT_NUMBER = Object.fromEntries(SLOTS.map((s, i) => [s, i])) as Record<Slot, number>;

const EARTH = SLOT_NUMBER.earth;

/** Growing vertex and index lists. */
class Writer {
  position = new Float32Array(3 * 4096);
  normal = new Float32Array(3 * 4096);
  color = new Float32Array(3 * 4096);
  uv = new Float32Array(2 * 4096);
  slot = new Uint8Array(4096);
  tint = new Uint8Array(3 * 4096);
  hash = new Uint8Array(4096);
  wear: Float32Array | null;
  inside: Uint8Array | null = null;
  index = new Uint32Array(3 * 4096);
  n = 0;
  t = 0;

  constructor(readonly weathering: Weathering | null = null) {
    this.wear = weathering ? new Float32Array(WEAR.stride * 4096) : null;
  }

  reserve(vertices: number, indices: number): void {
    const need = this.n + vertices;
    if (need > this.slot.length) {
      const size = Math.max(need, this.slot.length * 2);
      const grow = <T extends Float32Array | Uint8Array>(a: T, to: number): T => {
        const b = new (a.constructor as new (n: number) => T)(to);
        b.set(a);
        return b;
      };
      this.position = grow(this.position, size * 3);
      this.normal = grow(this.normal, size * 3);
      this.color = grow(this.color, size * 3);
      this.uv = grow(this.uv, size * 2);
      this.slot = grow(this.slot, size);
      this.tint = grow(this.tint, size * 3);
      this.hash = grow(this.hash, size);
      if (this.wear) this.wear = grow(this.wear, size * WEAR.stride);
      if (this.inside) this.inside = grow(this.inside, size);
    }
    if (this.t + indices > this.index.length) {
      const b = new Uint32Array(Math.max(this.t + indices, this.index.length * 2));
      b.set(this.index);
      this.index = b;
    }
  }

  /** Marks the vertices written since `from` as inside, or those `where` picks out. */
  mark(from: number, as: number, where?: (vertex: number) => boolean): void {
    this.inside ??= new Uint8Array(this.slot.length);
    for (let i = from; i < this.n; i++) if (!where || where(i)) this.inside[i] = as;
  }

  finish(): HouseMesh {
    const { n, t } = this;
    return {
      position: this.position.slice(0, n * 3),
      normal: this.normal.slice(0, n * 3),
      color: this.color.slice(0, n * 3),
      uv: this.uv.slice(0, n * 2),
      slot: this.slot.slice(0, n),
      tint: this.tint.slice(0, n * 3),
      hash: this.hash.slice(0, n),
      index: this.index.slice(0, t),
      ...(this.wear ? { wear: this.wear.slice(0, n * WEAR.stride) } : {}),
      ...(this.inside ? { inside: this.inside.slice(0, n) } : {}),
    };
  }
}

/** Triangles in the straight build frame, waiting to be cut and bent: 11 numbers a vertex. */
interface Loose {
  /** x y z, nx ny nz, r g b, u v per vertex. */
  v: number[];
  slot: number[];
  index: number[];
}
const STRIDE = 11;

const P: V3 = [0, 0, 0];
const N: V3 = [0, 0, 0];
const OP: V3 = [0, 0, 0];
const ON: V3 = [0, 0, 0];

/** One part, scaled, turned and moved, in the straight frame. */
function loosen(g: PartGeometry, p: PartPlacement): Loose {
  const n = g.slot.length;
  const v = new Array<number>(n * STRIDE);
  const [sx, sy, sz] = p.scale;
  for (let i = 0; i < n; i++) {
    P[0] = g.position[i * 3]! * sx;
    P[1] = g.position[i * 3 + 1]! * sy;
    P[2] = g.position[i * 3 + 2]! * sz;
    rotate(p.turn, P, P);
    N[0] = g.normal[i * 3]! / sx;
    N[1] = g.normal[i * 3 + 1]! / sy;
    N[2] = g.normal[i * 3 + 2]! / sz;
    const l = 1 / (Math.sqrt(N[0] * N[0] + N[1] * N[1] + N[2] * N[2]) || 1);
    N[0] *= l;
    N[1] *= l;
    N[2] *= l;
    rotate(p.turn, N, N);
    const o = i * STRIDE;
    v[o] = P[0] + p.at[0];
    v[o + 1] = P[1] + p.at[1];
    v[o + 2] = P[2] + p.at[2];
    v[o + 3] = N[0];
    v[o + 4] = N[1];
    v[o + 5] = N[2];
    v[o + 6] = g.color[i * 3]!;
    v[o + 7] = g.color[i * 3 + 1]!;
    v[o + 8] = g.color[i * 3 + 2]!;
    v[o + 9] = g.uv[i * 2]!;
    v[o + 10] = g.uv[i * 2 + 1]!;
  }
  const index = Array.from(g.index);
  if (sx * sy * sz < 0)
    for (let i = 0; i < index.length; i += 3)
      [index[i + 1], index[i + 2]] = [index[i + 2]!, index[i + 1]!];
  return { v, slot: Array.from(g.slot), index };
}

/** Keeps what lies on the kept side of a plane, cutting the triangles that cross it. */
function cutBy(m: Loose, n: Readonly<V3>, d: number): Loose {
  const count = m.slot.length;
  const side = new Float64Array(count);
  let above = 0;
  for (let i = 0; i < count; i++) {
    const o = i * STRIDE;
    side[i] = n[0] * m.v[o]! + n[1] * m.v[o + 1]! + n[2] * m.v[o + 2]! - d;
    if (side[i]! > 1e-6) above++;
  }
  if (above === 0) return m;
  if (above === count) return { v: [], slot: [], index: [] };
  const index: number[] = [];
  const cuts = new Map<number, number>();
  const cross = (a: number, b: number): number => {
    const key = a < b ? a * count + b : b * count + a;
    const known = cuts.get(key);
    if (known !== undefined) return known;
    const t = side[a]! / (side[a]! - side[b]!);
    const k = m.slot.length;
    for (let c = 0; c < STRIDE; c++) {
      const va = m.v[a * STRIDE + c]!;
      m.v.push(va + (m.v[b * STRIDE + c]! - va) * t);
    }
    m.slot.push(m.slot[a]!);
    cuts.set(key, k);
    return k;
  };
  for (let i = 0; i < m.index.length; i += 3) {
    const t = [m.index[i]!, m.index[i + 1]!, m.index[i + 2]!];
    const poly: number[] = [];
    for (let k = 0; k < 3; k++) {
      const a = t[k]!;
      const b = t[(k + 1) % 3]!;
      const ina = side[a]! <= 1e-6;
      const inb = side[b]! <= 1e-6;
      if (ina) poly.push(a);
      if (ina !== inb) poly.push(cross(a, b));
    }
    for (let k = 2; k < poly.length; k++) index.push(poly[0]!, poly[k - 1]!, poly[k]!);
  }
  return compact({ v: m.v, slot: m.slot, index });
}

/** Drops the vertices no triangle uses. */
function compact(m: Loose): Loose {
  const to = new Map<number, number>();
  const v: number[] = [];
  const slot: number[] = [];
  const index = m.index.map((i) => {
    let k = to.get(i);
    if (k === undefined) {
      to.set(i, (k = slot.length));
      for (let c = 0; c < STRIDE; c++) v.push(m.v[i * STRIDE + c]!);
      slot.push(m.slot[i]!);
    }
    return k;
  });
  return { v, slot, index };
}

/** What soot leaves of a color at a point of the build frame, 0..1: licked upward, in patches. */
function sootAt(b: HouseBuild, x: number, y: number, z: number): number {
  const s = b.soot!;
  const t = Math.max(0, Math.min(1, (x - s.from) / (s.to - s.from)));
  const patch = 0.75 + 0.35 * wave(x * 0.9 + z * 0.5 + y * 0.3, b.seed + 5);
  const k = s.all + s.amount * t * Math.min(1, 0.55 + 0.12 * Math.max(0, y)) * patch;
  return 1 - 0.86 * Math.max(0, Math.min(1, k));
}

/** Bends loose triangles into the writer. `bend` false keeps them where they are. */
function emit(
  w: Writer,
  b: HouseBuild,
  m: Loose,
  tints: readonly (readonly number[])[],
  hash: number,
  bend: boolean,
  part: PartPlacement | null = null,
): void {
  const n = m.slot.length;
  if (n === 0) return;
  w.reserve(n, m.index.length);
  for (let i = 0; i < n; i++) {
    const o = i * STRIDE;
    N[0] = m.v[o + 3]!;
    N[1] = m.v[o + 4]!;
    N[2] = m.v[o + 5]!;
    if (w.weathering) {
      P[0] = m.v[o]!;
      P[1] = m.v[o + 1]!;
      P[2] = m.v[o + 2]!;
      w.weathering.at(part, P, N, m.v[o + 6]!, w.wear!, (w.n + i) * WEAR.stride);
    }
    if (bend) warpNormal(b.warp, m.v[o]!, m.v[o + 1]!, m.v[o + 2]!, N, OP, ON);
    const k = w.n + i;
    for (let c = 0; c < 3; c++) {
      w.position[k * 3 + c] = bend ? OP[c]! : m.v[o + c]!;
      w.normal[k * 3 + c] = bend ? ON[c]! : N[c]!;
      w.color[k * 3 + c] = m.v[o + 6 + c]!;
    }
    if (b.soot && m.slot[i] !== EARTH) {
      const c = sootAt(b, m.v[o]!, m.v[o + 1]!, m.v[o + 2]!);
      w.color[k * 3] = w.color[k * 3]! * c;
      w.color[k * 3 + 1] = w.color[k * 3 + 1]! * c;
      w.color[k * 3 + 2] = w.color[k * 3 + 2]! * c;
    }
    w.uv[k * 2] = m.v[o + 9]!;
    w.uv[k * 2 + 1] = m.v[o + 10]!;
    const s = m.slot[i]!;
    w.slot[k] = s;
    const t = tints[s]!;
    w.tint[k * 3] = t[0]!;
    w.tint[k * 3 + 1] = t[1]!;
    w.tint[k * 3 + 2] = t[2]!;
    w.hash[k] = hash;
  }
  for (let i = 0; i < m.index.length; i++) w.index[w.t + i] = m.index[i]! + w.n;
  w.t += m.index.length;
  w.n += n;
}

/** Merges a house at a level (0, 1, or 2 for the far shell) into one bent mesh. */
export function meshHouse(
  b: HouseBuild,
  geometryOf: GeometryOf,
  lod: number,
  o: MeshOptions = {},
): HouseMesh {
  const w = new Writer(o.weathering ?? null);
  const bit = 1 << lod;
  const colors = SLOTS.map((s) => rgbOf(b.colors[s]));
  const part = (p: PartPlacement, details = o.details): void => {
    if (p.cls !== 'shell' && details === false) return;
    const tints = p.tint
      ? SLOTS.map((s, i) => (p.tint![s] ? rgbOf(p.tint![s]) : colors[i]!))
      : colors;
    const hash = p.seed & 255;
    if (lod >= 2 && !(p.lods & FAR)) {
      const far = farDetail(p, o.kit ?? null);
      if (far) emit(w, b, far, tints, hash, true, p);
      return;
    }
    if (!(p.lods & bit)) return;
    const g = geometryOf(p.part, lod);
    if (g === null) return;
    const geometry = g ?? fallbackPart(p.part);
    if (p.cls !== 'shell') {
      // A door or a chimney turns with the house and stays square.
      const at = warpRigid(b.warp, p.at, p.turn, p.about);
      emit(w, b, loosen(geometry, { ...p, at: at.at, turn: at.turn }), tints, hash, false);
      return;
    }
    let m = loosen(geometry, p);
    for (const c of p.clip ?? []) m = cutBy(m, b.clips[c]!.n, b.clips[c]!.d);
    const from = w.n;
    emit(w, b, m, tints, hash, true, p);
    if (!p.part.startsWith(NICHE.part)) return;
    // How far behind the part's face each vertex lay before the house was bent.
    const back = rotate(p.turn, [0, 0, -1]);
    w.mark(from, INSIDE.room, (i) => {
      const o = (i - from) * STRIDE;
      const deep =
        (m.v[o]! - p.at[0]) * back[0] +
        (m.v[o + 1]! - p.at[1]) * back[1] +
        (m.v[o + 2]! - p.at[2]) * back[2];
      return deep > NICHE.deep;
    });
  };
  for (const p of b.parts) part(p);
  for (const f of b.faces) if (f.lods & bit) emitFace(w, b, f, colors);
  for (const x of b.boxes) if (x.lods & bit) emitBox(w, b, x, colors, lod);
  if (o.interior && b.interior) {
    const from = w.n;
    for (const f of b.interior.faces) if (f.lods & bit) emitFace(w, b, f, colors);
    const boxes = w.n;
    for (const x of b.interior.boxes) if (x.lods & bit) emitBox(w, b, x, colors, lod);
    const flames: [number, number][] = [[boxes, w.n]];
    // What stands in a room is merged with it.
    for (const p of b.interior.parts) {
      const at = w.n;
      part(p, true);
      if (p.glow) flames.push([at, w.n]);
    }
    w.mark(from, INSIDE.room);
    // The panes among the boxes are embers, candles and lanterns.
    for (const [a, z] of flames)
      w.mark(a, INSIDE.flame, (i) => i < z && w.slot[i] === SLOT_NUMBER.pane);
  }
  return w.finish();
}

const tintsWith = (colors: number[][], slot: Slot, tint: string | undefined): number[][] => {
  if (!tint) return colors;
  const out = colors.slice();
  out[SLOT_NUMBER[slot]] = rgbOf(tint);
  return out;
};

const distance = (a: Readonly<V3>, b: Readonly<V3>): number => {
  const [x, y, z] = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  return Math.sqrt(x * x + y * y + z * z);
};

/** A flat face, cut into cells no longer than `cut` so that it bends. */
function emitFace(w: Writer, b: HouseBuild, f: Face, colors: number[][]): void {
  const n = f.points.length / 3;
  const at = (i: number): V3 => [f.points[i * 3]!, f.points[i * 3 + 1]!, f.points[i * 3 + 2]!];
  const p0 = at(0);
  const last = at(n - 1);
  // Newell's sum, which a doubled corner does not upset; u runs along the first real edge.
  const sum: V3 = [0, 0, 0];
  let e1: V3 = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const [a, c] = [at(i), at((i + 1) % n)];
    sum[0] += (a[1] - c[1]) * (a[2] + c[2]);
    sum[1] += (a[2] - c[2]) * (a[0] + c[0]);
    sum[2] += (a[0] - c[0]) * (a[1] + c[1]);
    if (distance(e1, [0, 0, 0]) < 1e-3) e1 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  }
  const normal = unit(sum);
  const u = unit(e1);
  const v: V3 = [
    normal[1] * u[2] - normal[2] * u[1],
    normal[2] * u[0] - normal[0] * u[2],
    normal[0] * u[1] - normal[1] * u[0],
  ];
  const shade = f.shade ?? 1;
  const slot = SLOT_NUMBER[f.slot];
  // Boards run their grain along u: up a wall.
  const upright = f.slot === 'board' && Math.abs(normal[1]) < 0.5;
  const m: Loose = { v: [], slot: [], index: [] };
  const put = (p: V3, own?: number[]): number => {
    const du = (p[0] - p0[0]) * u[0] + (p[1] - p0[1]) * u[1] + (p[2] - p0[2]) * u[2];
    const dv = (p[0] - p0[0]) * v[0] + (p[1] - p0[1]) * v[1] + (p[2] - p0[2]) * v[2];
    const at = own ? [own[0]!, own[1]!, own[2]!] : normal;
    m.v.push(...p, ...at, shade, shade, shade, upright ? dv : du, upright ? du : dv);
    m.slot.push(slot);
    return m.slot.length - 1;
  };
  if (n === 4 && f.cut > 0) {
    const [p1, p2] = [at(1), at(2)];
    const nu = Math.max(
      1,
      Math.ceil(Math.max(distance(p0, p1), distance(p2, last)) / f.cut - 1e-6),
    );
    const nv = Math.max(
      1,
      Math.ceil(Math.max(distance(p1, p2), distance(last, p0)) / f.cut - 1e-6),
    );
    const mix = (a: V3, c: V3, t: number): V3 => [
      a[0] + (c[0] - a[0]) * t,
      a[1] + (c[1] - a[1]) * t,
      a[2] + (c[2] - a[2]) * t,
    ];
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) put(mix(mix(p0, p1, i / nu), mix(last, p2, i / nu), j / nv));
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const k = j * (nu + 1) + i;
        m.index.push(k, k + 1, k + nu + 2, k, k + nu + 2, k + nu + 1);
      }
  } else {
    for (let i = 0; i < n; i++) put(at(i), f.normals?.slice(i * 3, i * 3 + 3));
    for (let i = 2; i < n; i++) m.index.push(0, i - 1, i);
  }
  if (f.both) {
    const front = m.index.slice();
    const count = m.slot.length;
    for (let i = 0; i < count; i++) {
      for (let c = 0; c < STRIDE; c++) {
        const q = m.v[i * STRIDE + c]!;
        m.v.push(c >= 3 && c < 6 ? -q : q);
      }
      m.slot.push(slot);
    }
    for (let i = 0; i < front.length; i += 3)
      m.index.push(front[i]! + count, front[i + 2]! + count, front[i + 1]! + count);
  }
  let cut = m;
  for (const c of f.clip ?? []) cut = cutBy(cut, b.clips[c]!.n, b.clips[c]!.d);
  emit(w, b, cut, tintsWith(colors, f.slot, f.tint), (f.points.length * 37) & 255, true);
}

/** A box, its edges broken near by, cut along its length so that long beams bend. */
function emitBox(w: Writer, b: HouseBuild, x: BoxPiece, colors: number[][], lod: number): void {
  const m = boxShape(
    x.half,
    lod === 0 ? Math.min(x.chamfer ?? 0, ...x.half.map((h) => h * 0.6)) : 0,
  );
  const slot = SLOT_NUMBER[x.slot];
  const shade = x.shade ?? 1;
  const out: Loose = { v: [], slot: [], index: m.index };
  for (let i = 0; i < m.at.length; i++) {
    const p = rotate(x.turn, m.at[i]!);
    const n = rotate(x.turn, m.normal[i]!);
    const [u, v] = m.uv[i]!;
    out.v.push(p[0] + x.at[0], p[1] + x.at[1], p[2] + x.at[2], ...n, shade, shade, shade, u, v);
    out.slot.push(slot);
  }
  const hash = Math.floor(Math.abs(x.at[0] * 37 + x.at[1] * 17 + x.at[2] * 59) * 16) & 255;
  emit(w, b, out, tintsWith(colors, x.slot, x.tint), hash, true);
}

interface Shape {
  at: V3[];
  normal: V3[];
  uv: [number, number][];
  index: number[];
}

/** A box about the origin; `c` cuts its edges and corners. */
function boxShape(half: Readonly<V3>, c: number): Shape {
  const s: Shape = { at: [], normal: [], uv: [], index: [] };
  const face = (ps: V3[], n: V3) => {
    const k = s.at.length;
    const normal = unit(n);
    // The grain runs along the box's longest edge.
    const long = half[0] >= half[1] && half[0] >= half[2] ? 0 : half[1] >= half[2] ? 1 : 2;
    const other = [0, 1, 2].filter((q) => q !== long);
    const across =
      Math.abs(normal[other[0]!]!) > Math.abs(normal[other[1]!]!) ? other[1]! : other[0]!;
    for (const p of ps) {
      s.at.push(p);
      s.normal.push(normal);
      s.uv.push([p[long]!, p[across]!]);
    }
    for (let i = 2; i < ps.length; i++) s.index.push(k, k + i - 1, k + i);
  };
  const vec = (a: number, va: number, b: number, vb: number, d: number, vd: number): V3 => {
    const v: V3 = [0, 0, 0];
    v[a] = va;
    v[b] = vb;
    v[d] = vd;
    return v;
  };
  for (let a = 0; a < 3; a++) {
    const p = (a + 1) % 3;
    const q = (a + 2) % 3;
    for (const g of [-1, 1]) {
      const hp = half[p]! - c;
      const hq = half[q]! - c;
      const ring = [
        vec(a, g * half[a]!, p, -hp, q, -hq),
        vec(a, g * half[a]!, p, hp, q, -hq),
        vec(a, g * half[a]!, p, hp, q, hq),
        vec(a, g * half[a]!, p, -hp, q, hq),
      ];
      face(g > 0 ? ring : ring.reverse(), vec(a, g, p, 0, q, 0));
    }
    if (c <= 0) continue;
    // The four edges along axis a.
    for (const gp of [-1, 1])
      for (const gq of [-1, 1]) {
        const ha = half[a]! - c;
        const o0 = vec(a, -ha, p, gp * half[p]!, q, gq * (half[q]! - c));
        const o1 = vec(a, ha, p, gp * half[p]!, q, gq * (half[q]! - c));
        const i0 = vec(a, -ha, p, gp * (half[p]! - c), q, gq * half[q]!);
        const i1 = vec(a, ha, p, gp * (half[p]! - c), q, gq * half[q]!);
        const ring = [o0, i0, i1, o1];
        face(gp * gq > 0 ? ring.reverse() : ring, vec(a, 0, p, gp, q, gq));
      }
  }
  if (c > 0)
    for (const x of [-1, 1])
      for (const y of [-1, 1])
        for (const z of [-1, 1]) {
          const ring: V3[] = [
            [x * half[0], y * (half[1] - c), z * (half[2] - c)],
            [x * (half[0] - c), y * half[1], z * (half[2] - c)],
            [x * (half[0] - c), y * (half[1] - c), z * half[2]],
          ];
          face(x * y * z > 0 ? ring : ring.reverse(), [x, y, z]);
        }
  return s;
}

const plain = new Map<string, PartGeometry>();

/** The plain box, or the gable's triangle, that stands for a part no kit has. */
export function fallbackPart(id: string): PartGeometry {
  let g = plain.get(id);
  if (g) return g;
  const { info, slot } = partOf(null, id);
  const [lo, hi] = [info.min, info.max];
  const half: V3 = [(hi[0] - lo[0]) / 2, (hi[1] - lo[1]) / 2, (hi[2] - lo[2]) / 2];
  const mid: V3 = [(hi[0] + lo[0]) / 2, (hi[1] + lo[1]) / 2, (hi[2] + lo[2]) / 2];
  const s = id === 'gable-field' ? prism(half) : boxShape(half, 0);
  const n = s.at.length;
  g = {
    position: Float32Array.from(s.at.flatMap((p) => p.map((v, i) => v + mid[i]!))),
    normal: Float32Array.from(s.normal.flat()),
    color: new Float32Array(n * 3).fill(1),
    uv: Float32Array.from(s.uv.flat()),
    slot: new Uint8Array(n).fill(SLOT_NUMBER[slot]),
    index: Uint32Array.from(s.index),
  };
  plain.set(id, g);
  return g;
}

/** An upright triangle with its base down, `half` its box. */
function prism(half: V3): Shape {
  const [x, y, z] = half;
  const at: V3[] = [
    [-x, -y, z],
    [x, -y, z],
    [0, y, z],
    [x, -y, -z],
    [-x, -y, -z],
    [0, y, -z],
  ];
  return {
    at,
    normal: at.map((p) => [0, 0, Math.sign(p[2])]),
    uv: at.map((p) => [p[1], p[0]]),
    index: [0, 1, 2, 3, 4, 5],
  };
}

/** What is left of a part in the far shell: a door or a window as a quad, a chimney as a shaft. */
function farDetail(p: PartPlacement, kit: KitManifest | null): Loose | null {
  const { info, slot } = partOf(kit, p.part);
  const quadOf = (w: number, h: number, z: number, s: Slot, y = 0): Loose => {
    const g: PartGeometry = {
      position: Float32Array.from([-w / 2, y, z, w / 2, y, z, w / 2, y + h, z, -w / 2, y + h, z]),
      normal: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]),
      color: new Float32Array(12).fill(1),
      uv: Float32Array.from([0, 0, w, 0, w, h, 0, h]),
      slot: new Uint8Array(4).fill(SLOT_NUMBER[s]),
      index: Uint32Array.from([0, 1, 2, 0, 2, 3]),
    };
    return loosen(g, p);
  };
  // A massive wall's opening is a hole in its bay: its own size, at its own foot.
  const far = info.anchors.far;
  if (far && info.opening)
    return quadOf(
      info.opening[0],
      info.opening[1],
      0.03,
      /door/.test(p.part) ? 'paint' : 'pane',
      far[1],
    );
  if (slot === 'pane') return quadOf(info.size[0] * 0.85, info.size[1] * 0.9, 0.05, 'pane');
  if (p.part.startsWith('door')) return quadOf(info.size[0] * 0.8, info.size[1] * 0.93, 0.05, slot);
  if (p.part.startsWith('chimney')) {
    const [w, , depth] = info.size;
    const s = boxShape([w * 0.42, (info.max[1] + 0.6) / 2, depth * 0.42], 0);
    const drop = 0.6;
    // Four sides and the top; its foot is in the roof.
    const v: number[] = [];
    const y = (info.max[1] - drop) / 2;
    s.at.forEach((at, i) => v.push(at[0], at[1] + y, at[2], ...s.normal[i]!, 1, 1, 1, ...s.uv[i]!));
    const g: PartGeometry = {
      position: Float32Array.from(s.at.flatMap((at) => [at[0], at[1] + y, at[2]])),
      normal: Float32Array.from(s.normal.flat()),
      color: new Float32Array(s.at.length * 3).fill(1),
      uv: Float32Array.from(s.uv.flat()),
      slot: new Uint8Array(s.at.length).fill(SLOT_NUMBER.stone),
      index: Uint32Array.from(s.index).filter((_, i) => s.normal[s.index[i - (i % 3)]!]![1] > -0.5),
    };
    return loosen(g, p);
  }
  return null;
}

/** One mass as the city layer's box level draws it: plan frame, meters. */
export interface FarBox {
  /** Its middle in the settlement's frame and the direction of its ridge (rad). */
  x: number;
  y: number;
  angle: number;
  halfLength: number;
  halfWidth: number;
  /** Heights over the sphere: wall foot, eaves, ridge. */
  foot: number;
  eaves: number;
  ridge: number;
  wall: string;
  roof: string;
}

const ROOF_SLOT: Partial<Record<RoofMaterial, Slot>> = {
  thatch: 'thatch',
  turf: 'turf',
  earth: 'plaster',
  horned: 'plaster',
};

/** The numbers of the box level (beyond about 600 m), one per mass. */
export function houseBoxes(house: House, b: HouseBuild): FarBox[] {
  const roofSlot: Slot = (b.roof && ROOF_SLOT[b.roof]) ?? 'shingle';
  const boxes = b.masses.map((m): FarBox => {
    const x = (m.x0 + m.x1) / 2;
    const z = (m.z0 + m.z1) / 2;
    const p = planOf(house, x, z);
    const lx = (m.x1 - m.x0) / 2;
    const lz = (m.z1 - m.z0) / 2;
    return {
      ...p,
      angle: m.ridge === 'x' ? house.angle : house.angle - Math.PI / 2,
      halfLength: m.ridge === 'x' ? lx : lz,
      halfWidth: m.ridge === 'x' ? lz : lx,
      foot: house.floorZ + m.y0,
      eaves: house.floorZ + m.y1,
      ridge: house.floorZ + m.top,
      wall: b.colors[m.wall],
      roof: b.roof ? b.colors[roofSlot] : b.colors.earth,
    };
  });
  const { tower: t } = b;
  if (t)
    boxes.push({
      ...planOf(house, t.x, t.z),
      angle: house.angle,
      halfLength: t.half,
      halfWidth: t.half,
      foot: house.floorZ + t.foot,
      eaves: house.floorZ + t.eaves,
      ridge: house.floorZ + t.top,
      wall: b.colors[b.masses[0]!.wall === 'plaster' ? 'plaster' : 'board'],
      roof: b.roof ? b.colors[roofSlot] : b.colors.earth,
    });
  return boxes;
}

/** A point of the build frame in the settlement's plan (m). */
export function planOf(house: House, x: number, z: number): { x: number; y: number } {
  const c = exactCos(house.angle);
  const s = exactSin(house.angle);
  return { x: house.x + c * x + s * z, y: house.y + s * x - c * z };
}

export type { Quat };
