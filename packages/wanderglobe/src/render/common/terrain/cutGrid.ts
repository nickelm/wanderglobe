/**
 * The shared grid of the CDLOD terrain (P-017 package 4, WP-2.13c): what the CPU prepares for
 * the vertex shader that draws every leaf of the cut (lodCut.ts) with one mesh.
 *
 * **Vertex data.** Each drawn tile has a slot in one GPU pool (slotPool.ts) holding
 * CUT_VERTEX_WORDS words for each of its (TILE_SEGMENTS + 1)² grid vertices (no skirts):
 * `CUT_LAYOUT`'s values, placed by `CUT_PLACES`. The mesh kernel writes a slot from pages; a mesh built on the CPU uploads
 * `packCutVertices`. Where `packTileVertices` (tileMesh.ts) carries the morph target as a
 * displacement, a slot carries the displayed heights themselves, the tile's own and its
 * parent's, from which the shader makes every position.
 *
 * **Positions, bit for bit.** The shader computes a vertex's position from its tile key alone,
 * as the anchor of its face minus the eye (float64 on the CPU, written as float32, `FaceFrame`)
 * plus the vertex's offset from that anchor on the sphere (`cutLocal`, float32, from the angle
 * differences, so it is precise near the anchor), plus its height along its direction. A
 * vertex on a face's edge is computed on the lowest-numbered face it lies on (`seamTable`).
 * Every tile sharing a vertex, of any level, so computes the same float32 numbers from the same
 * inputs: face coordinates are dyadic fractions (index / 2^k), exact in float32 and the same at
 * every level. Shared vertices coincide exactly and the rasterizer leaves no gap between them.
 */
import { CUBE_FACES, cubeFaceUvToDirection, directionToFace } from '../../../core/coords';
import type { CubeFace } from '../../../core/coords';
import { Vec3d } from '../../../core/vec3d';
import { TILE_SEGMENTS } from './quadtree';
import type { TileMeshData } from './tileMesh';
import { packGround, unpackGround } from '../../../world/groundBits';
import type { GroundBits } from '../../../world/groundBits';
import { toHalf } from '../../../world/gpu/tileSynth';

/** Vertices per grid edge, and per grid. */
export const CUT_EDGE = TILE_SEGMENTS + 1;
export const CUT_VERTICES = CUT_EDGE * CUT_EDGE;
/**
 * 32-bit words per vertex in a slot (WP-2.40b, D-177, D-190): the three heights the positions
 * come from as float32, the other values as half floats in pairs (`CUT_PLACES`), the ground's bits in
 * a word and a half (`CUT_GROUND`), and in the word and a half WP-2.40b kept free, P-029's smooth normals (WP-2.42, D-226): the vertex's
 * own and, at an even vertex, its parent's, octahedral at 12 bits a coordinate (`CUT_NORMALS`).
 * Sixteen float32 words before WP-2.40; the twelfth, the strata (`CUT_STRATA`), since WP-2.74.
 */
export const CUT_VERTEX_WORDS = 12;
/**
 * The word holding the vertex's strata word as the tile kernel writes it (tileSynth.ts,
 * `encodeStrata`; WP-2.74, D-419): the stratigraphic coordinate at the drawn surface and the rock
 * code, which the ground shader bands by. Written after `storeCut` (which zeroes it).
 */
export const CUT_STRATA = 11;
/** Bytes per slot. */
export const SLOT_BYTES = CUT_VERTICES * CUT_VERTEX_WORDS * 4;
/**
 * A vertex's values, by index: the `surface` vec4 (raw height, signed lake depth, coast
 * distance, forest density), `canopyEdge`, the displayed height `shown` (the sea flat at 0, a
 * lake at its level), the parent's displayed height at an even vertex `parentShown` (0 at odd
 * ones), `slope` (`slopePair`, two values and a third's room for the parent's, `CUT_SLOPE_GAP`),
 * and `color`. The landform's masks lie in bits of their own (`CUT_GROUND`).
 */
export const CUT_LAYOUT = {
  surface: 0,
  canopyEdge: 4,
  shown: 5,
  parentShown: 6,
  slope: 7,
  color: 10,
} as const;
/** Values per vertex (`CUT_LAYOUT`). */
export const CUT_VALUES = 13;
/**
 * Where each value of `CUT_LAYOUT` lies among a vertex's words: [word, half], half −1 for a
 * float32 word, 0 or 1 for the low or high half float of a word. The positions' heights keep
 * 32 bits (a half float's step is 4 m at 8 km); slopes, colors, masks, densities, the lake's
 * depth and the coast's distance lose nothing visible at a half float's 11 bits. The canopy's
 * edge has a word of its own, since a second pass writes it after the rest, which keeps the
 * word's high half: there and in word 10 lie the smooth normals (`CUT_NORMALS`).
 */
export const CUT_PLACES: readonly (readonly [number, -1 | 0 | 1])[] = [
  [0, -1], // raw height
  [3, 0], // signed lake depth
  [3, 1], // coast distance
  [4, 0], // forest density
  [9, 0], // canopy edge
  [1, -1], // shown
  [2, -1], // parent's shown
  [5, 0], // slope
  [5, 1],
  [6, 0], // the parent's slope less the own (CUT_SLOPE_GAP); 0 as a value
  [6, 1], // color
  [7, 0],
  [7, 1],
];

/**
 * The ground's bits (WP-2.15a; world/groundBits.ts): the landform masks, the farmable bit, the
 * hollows and the talus fans' share, in a word and the high half of the forest's.
 */
export const CUT_GROUND = { word: 8, half: 4 } as const;

/** Writes a vertex's ground bits into its words at `o` (after `packCutVertex`). */
export function packCutGround(g: GroundBits, words: Uint32Array, o: number): void {
  const [word, half] = packGround(g);
  words[o + CUT_GROUND.word] = word;
  const hi = o + CUT_GROUND.half;
  words[hi] = ((words[hi]! & 0xffff) | (half << 16)) >>> 0;
}

/** A vertex's ground bits from its words at `o`. */
export const unpackCutGround = (words: Uint32Array, o: number): GroundBits =>
  unpackGround(words[o + CUT_GROUND.word]!, words[o + CUT_GROUND.half]! >>> 16);

/** WGSL: `storeGround(o, g)` writes `packGround`'s two words from `o` of `out` (after `storeCut`). */
export const CUT_GROUND_STORE_WGSL = `
fn storeGround(o: u32, g: vec2u) {
  out[o + ${CUT_GROUND.word}u] = g.x;
  out[o + ${CUT_GROUND.half}u] = (out[o + ${CUT_GROUND.half}u] & 0xffffu) | (g.y << 16u);
}
`;

/**
 * The slope (WP-2.15a) lies in the ground's tangent plane, so two of its parts give the third: a
 * slot holds the two across the cube face's normal axis (`slopePair`), and in the third's half
 * word how much steeper or gentler the parent's level draws the vertex's gullies and fans, at an
 * even vertex, in 8 bits a part up to `CUT_SLOPE_GAP`. The shading's slope morphs by it as the
 * heights do: the rock's edge, which it decides, stands still when a tile splits.
 */
export const CUT_SLOPE_GAP = 2;
const GAP_WORD = 6;

/** The two axes a slot's slope is held on, of a cube face (0, 1: ±x; 2, 3: ±y; 4, 5: ±z). */
const pairAxes = (face: number): readonly [number, number] =>
  face < 2 ? [1, 2] : face < 4 ? [0, 2] : [0, 1];

/** Writes the parent's slope less the own (axes of `slopePair`) after `packCutVertex`. */
export function packSlopeGap(a: number, b: number, words: Uint32Array, o: number): void {
  const q = (x: number) =>
    Math.floor(0.5 + 127 * Math.min(1, Math.max(-1, x / CUT_SLOPE_GAP))) & 0xff;
  words[o + GAP_WORD] = ((words[o + GAP_WORD]! & 0xffff0000) | q(a) | (q(b) << 8)) >>> 0;
}

/** The parent's slope less the own, from a vertex's words at `o`. */
export function unpackSlopeGap(words: Uint32Array, o: number): [number, number] {
  const w = words[o + GAP_WORD]!;
  const x = (q: number) => (Math.max(-127, (q << 24) >> 24) / 127) * CUT_SLOPE_GAP;
  return [x(w & 0xff), x((w >>> 8) & 0xff)];
}

/**
 * WGSL: `slopePair(face, s)`, the two parts of a slope a slot holds; `storeSlopeGap(o, d)` writes
 * the parent's less the own into the words from `o` of `out` (after `storeCut`).
 */
export const CUT_SLOPE_STORE_WGSL = `
fn slopePair(face: i32, s: vec3f) -> vec2f {
  if (face < 2) { return s.yz; }
  if (face < 4) { return s.xz; }
  return s.xy;
}
fn storeSlopeGap(o: u32, d: vec2f) {
  let bits = pack4x8snorm(vec4f(d / ${CUT_SLOPE_GAP}.0, 0.0, 0.0)) & 0xffffu;
  out[o + ${GAP_WORD}u] = (out[o + ${GAP_WORD}u] & 0xffff0000u) | bits;
}
`;

/**
 * WGSL: `cutSlopeGap(word)`, the parent's slope less the own from word `CUT_SLOPE_WORD`, and
 * `cutSlope(face, pair, up)`, the slope in the plane across `up`.
 */
export const CUT_SLOPE_WORD = GAP_WORD;
export const CUT_SLOPE_GAP_WGSL = `
fn cutSlopeGap(word: u32) -> vec2f {
  return unpack4x8snorm(word).xy * ${CUT_SLOPE_GAP}.0;
}`;
export const CUT_SLOPE_WGSL = `
fn cutSlope(face: i32, s: vec2f, up: vec3f) -> vec3f {
  if (face < 2) { return vec3f(-dot(s, up.yz) / up.x, s.x, s.y); }
  if (face < 4) { return vec3f(s.x, -dot(s, up.xz) / up.y, s.y); }
  return vec3f(s.x, s.y, -dot(s, up.xy) / up.z);
}`;

/**
 * The smooth normals' bits (WP-2.42, D-226): the unit normal of the drawn surface at the vertex
 * (unexaggerated) and the parent surface's at an even vertex (the vertex's own at an odd one),
 * each two octahedral coordinates of 12 bits, q0 q1 the own normal's and q2 q3 the parent's:
 * word 10 holds q0 | q1 << 12 | (q2 & 0xff) << 24, the high half of word 9 holds q2 >> 8 | q3 << 4.
 */
export const CUT_NORMALS = { low: 10, high: 9 } as const;
/** Octahedral steps per coordinate (12 bits). */
const OCT_MAX = 4095;

/** A unit vector's two octahedral coordinates, quantized to 12 bits each. */
export function octEncode12(x: number, y: number, z: number): [number, number] {
  const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let px = x / s;
  let py = y / s;
  if (z < 0) {
    const ox = (1 - Math.abs(py)) * (px >= 0 ? 1 : -1);
    py = (1 - Math.abs(px)) * (py >= 0 ? 1 : -1);
    px = ox;
  }
  const q = (p: number) => Math.round((Math.min(1, Math.max(-1, p)) * 0.5 + 0.5) * OCT_MAX);
  return [q(px), q(py)];
}

/** The unit vector of two 12-bit octahedral coordinates. */
export function octDecode12(q0: number, q1: number, out = new Vec3d()): Vec3d {
  const px = (q0 / OCT_MAX) * 2 - 1;
  const py = (q1 / OCT_MAX) * 2 - 1;
  const z = 1 - Math.abs(px) - Math.abs(py);
  const t = Math.max(-z, 0);
  return out.set(px + (px >= 0 ? -t : t), py + (py >= 0 ? -t : t), z).normalize();
}

/** Writes a vertex's two normals into its words at `o` (after `packCutVertex`). */
export function packCutNormals(
  own: ArrayLike<number>,
  parent: ArrayLike<number>,
  words: Uint32Array,
  o: number,
  ownAt = 0,
  parentAt = 0,
): void {
  const [q0, q1] = octEncode12(own[ownAt]!, own[ownAt + 1]!, own[ownAt + 2]!);
  const [q2, q3] = octEncode12(parent[parentAt]!, parent[parentAt + 1]!, parent[parentAt + 2]!);
  words[o + CUT_NORMALS.low] = (q0 | (q1 << 12) | ((q2 & 0xff) << 24)) >>> 0;
  const hi = o + CUT_NORMALS.high;
  words[hi] = ((words[hi]! & 0xffff) | (((q2 >>> 8) | (q3 << 4)) << 16)) >>> 0;
}

/** A vertex's normals from its words at `o`: [own, parent]. */
export function unpackCutNormals(words: Uint32Array, o: number): [Vec3d, Vec3d] {
  const lo = words[o + CUT_NORMALS.low]!;
  const hi = words[o + CUT_NORMALS.high]! >>> 16;
  return [
    octDecode12(lo & 0xfff, (lo >>> 12) & 0xfff),
    octDecode12((lo >>> 24) | ((hi & 0xf) << 8), hi >>> 4),
  ];
}

/**
 * WGSL: `storeNormals(o, own, parent)` writes the two unit normals into the words from `o` of
 * `out: array<u32>` (after `storeCut`, whose word 9 low half it keeps); `octEncode12`.
 */
export const CUT_NORMALS_STORE_WGSL = `
fn octEncode12(n: vec3f) -> vec2u {
  var p = n.xy / max(abs(n.x) + abs(n.y) + abs(n.z), 1e-20);
  if (n.z < 0.0) {
    p = (1.0 - abs(p.yx)) * select(vec2f(-1.0), vec2f(1.0), p >= vec2f(0.0));
  }
  return vec2u(round((clamp(p, vec2f(-1.0), vec2f(1.0)) * 0.5 + 0.5) * ${OCT_MAX}.0));
}
fn storeNormals(o: u32, own: vec3f, parent: vec3f) {
  let a = octEncode12(own);
  let b = octEncode12(parent);
  out[o + ${CUT_NORMALS.low}u] = a.x | (a.y << 12u) | ((b.x & 0xffu) << 24u);
  let hi = o + ${CUT_NORMALS.high}u;
  out[hi] = (out[hi] & 0xffffu) | (((b.x >> 8u) | (b.y << 4u)) << 16u);
}
`;

/**
 * WGSL: `cutNormal(low, high, parent)`, the own (parent 0) or the parent's (parent 1) normal of
 * a vertex from its words 10 and 9 (`CUT_NORMALS`).
 */
export const CUT_NORMAL_WGSL = `
fn cutNormal(low: u32, high: u32, parent: u32) -> vec3f {
  let h = high >> 16u;
  var q = vec2u(low & 0xfffu, (low >> 12u) & 0xfffu);
  if (parent != 0u) { q = vec2u((low >> 24u) | ((h & 0xfu) << 8u), h >> 4u); }
  let p = vec2f(q) / ${OCT_MAX}.0 * 2.0 - 1.0;
  let z = 1.0 - abs(p.x) - abs(p.y);
  let t = max(-z, 0.0);
  return normalize(vec3f(p.x + select(t, -t, p.x >= 0.0), p.y + select(t, -t, p.y >= 0.0), z));
}`;

/** The values each word holds: [low, high] value indices for a pair (−1 where unused), or one float. */
function wordContents(): ({ float: number } | { halves: [number, number] })[] {
  const words: ({ float: number } | { halves: [number, number] })[] = [];
  for (let w = 0; w < CUT_VERTEX_WORDS; w++) words.push({ halves: [-1, -1] });
  CUT_PLACES.forEach(([w, half], k) => {
    if (half < 0) words[w] = { float: k };
    else (words[w] as { halves: [number, number] }).halves[half as 0 | 1] = k;
  });
  return words;
}

/**
 * WGSL: `storeCut(o, x)` writes a vertex's values `x` (CUT_LAYOUT's order) into the words
 * from `o` of a storage array `out: array<u32>`; words without values are written 0.
 */
export function cutStoreWgsl(): string {
  const lines = wordContents().map((c, w) => {
    if ('float' in c) return `  out[o + ${w}u] = bitcast<u32>(x[${c.float}]);`;
    const [lo, hi] = c.halves;
    if (lo < 0 && hi < 0) return `  out[o + ${w}u] = 0u;`;
    const v = (k: number) => (k < 0 ? '0.0' : `x[${k}]`);
    return `  out[o + ${w}u] = pack2x16float(vec2f(${v(lo)}, ${v(hi)}));`;
  });
  return [`fn storeCut(o: u32, x: array<f32, ${CUT_VALUES}>) {`, ...lines, '}', ''].join('\n');
}

/** Packs a vertex's values (CUT_LAYOUT's order) into `words` from `o`. */
export function packCutVertex(values: ArrayLike<number>, words: Uint32Array, o: number): void {
  for (let w = 0; w < CUT_VERTEX_WORDS; w++) words[o + w] = 0;
  CUT_PLACES.forEach(([w, half], k) => {
    const x = values[k]!;
    if (half < 0) {
      F32[0] = x;
      words[o + w] = U32[0]!;
    } else words[o + w] = (words[o + w]! | (toHalf(x) << (16 * half))) >>> 0;
  });
}

/** A vertex's values (CUT_LAYOUT's order) from its words at `o`. */
export function unpackCutVertex(
  words: Uint32Array,
  o: number,
  out = new Float64Array(CUT_VALUES),
): Float64Array {
  CUT_PLACES.forEach(([w, half], k) => {
    const bits = words[o + w]!;
    if (half < 0) {
      U32[0] = bits;
      out[k] = F32[0]!;
    } else out[k] = fromHalf((bits >>> (16 * half)) & 0xffff);
  });
  return out;
}

const F32 = new Float32Array(1);
const U32 = new Uint32Array(F32.buffer);

/** A half float's value. */
export function fromHalf(h: number): number {
  const sign = h & 0x8000 ? -1 : 1;
  const exp = (h >>> 10) & 0x1f;
  const mant = h & 0x3ff;
  if (exp === 0) return sign * mant * 2 ** -24;
  if (exp === 31) return mant ? NaN : sign * Infinity;
  return sign * (1 + mant / 1024) * 2 ** (exp - 15);
}

/** The slot data of a mesh built on the CPU (grid vertices only; skirts are left out). */
export function packCutVertices(m: TileMeshData): Uint32Array {
  const out = new Uint32Array(CUT_VERTICES * CUT_VERTEX_WORDS);
  const x = new Float64Array(CUT_VALUES);
  const [p, q] = pairAxes(m.tile.face);
  for (let v = 0; v < CUT_VERTICES; v++) {
    x[0] = m.height[v]!;
    x[1] = m.water[v]!;
    x[2] = m.shore[v]!;
    x[3] = m.forest[v]!;
    x[4] = m.forestInner[v]!;
    x[5] = m.shown[v]!;
    x[6] = m.parentShown[v]!;
    for (let c = 0; c < 3; c++) {
      x[10 + c] = m.color[v * 3 + c]!;
    }
    x[7] = m.slope[v * 3 + p]!;
    x[8] = m.slope[v * 3 + q]!;
    packCutVertex(x, out, v * CUT_VERTEX_WORDS);
    packCutGround(
      {
        aridity: m.landform[v * 3]!,
        glaciation: m.landform[v * 3 + 1]!,
        farm: m.landform[v * 3 + 2]!,
        hollow: m.hollow[v * 2]!,
        hollowParent: m.hollow[v * 2 + 1]!,
        fan: m.fan[v * 2]!,
        fanParent: m.fan[v * 2 + 1]!,
        unit: m.fanUnit[v]!,
      },
      out,
      v * CUT_VERTEX_WORDS,
    );
    packSlopeGap(m.slopeGap[v * 3 + p]!, m.slopeGap[v * 3 + q]!, out, v * CUT_VERTEX_WORDS);
    packCutNormals(m.normal, m.parentNormal, out, v * CUT_VERTEX_WORDS, v * 3, v * 3);
    out[v * CUT_VERTEX_WORDS + CUT_STRATA] = m.strata[v]!;
  }
  return out;
}

/** The shared grid's triangles: quads split along (i, j)–(i+1, j+1), counterclockwise from outside. */
export function cutIndex(): Uint32Array {
  const idx = new Uint32Array(TILE_SEGMENTS * TILE_SEGMENTS * 6);
  let k = 0;
  for (let j = 0; j < TILE_SEGMENTS; j++) {
    for (let i = 0; i < TILE_SEGMENTS; i++) {
      const a = j * CUT_EDGE + i;
      idx.set([a, a + 1, a + CUT_EDGE + 1, a, a + CUT_EDGE + 1, a + CUT_EDGE], k);
      k += 6;
    }
  }
  return idx;
}

/** (u, v) of a direction on a face's plane, outside [0, 1] beyond its edges. */
function projectToFace(d: Readonly<Vec3d>, face: number): [number, number] {
  const f = CUBE_FACES[face]!;
  const dn = d.dot(f.normal);
  const su = d.dot(f.uAxis) / dn;
  const sv = d.dot(f.vAxis) / dn;
  return [(Math.atan(su) / (Math.PI / 4) + 1) / 2, (Math.atan(sv) / (Math.PI / 4) + 1) / 2];
}

/**
 * How a point on each face's edge maps onto the face across it: for face f and edge e (0 v = 0,
 * 1 v = 1, 2 u = 0, 3 u = 1; the along coordinate t is u on edges 0 and 1, v on 2 and 3), the
 * neighbor face and (u', v') = (ou + su · t, ov + sv · t). Six numbers per entry, 24 entries.
 */
export function seamTable(): number[] {
  const out: number[] = [];
  const d = new Vec3d();
  for (let f = 0; f < 6; f++) {
    for (let e = 0; e < 4; e++) {
      const at = (t: number, past = 0): [number, number] =>
        e === 0 ? [t, -past] : e === 1 ? [t, 1 + past] : e === 2 ? [-past, t] : [1 + past, t];
      const [pu, pv] = at(0.5, 0.01);
      const g = directionToFace(cubeFaceUvToDirection(f as CubeFace, pu, pv, d));
      const ends = [0, 1].map((t) => {
        const [u, v] = at(t);
        return projectToFace(cubeFaceUvToDirection(f as CubeFace, u, v, d), g).map(Math.round);
      });
      const [u0, v0] = ends[0]!;
      const [u1, v1] = ends[1]!;
      out.push(g, u0!, u1! - u0!, v0!, v1! - v0!, 0);
    }
  }
  return out;
}

const SEAM = seamTable();

/**
 * Face point (gx, gy) of n per face edge on the lowest-numbered face it lies on when it is on a
 * face's edge, as `CUT_CANON_WGSL` picks it: [face, x, y].
 */
export function canonicalPoint(
  face: number,
  gx: number,
  gy: number,
  n: number,
): [number, number, number] {
  let f = face;
  let x = gx;
  let y = gy;
  for (let e = 0; e < 4; e++) {
    const on = e === 0 ? gy === 0 : e === 1 ? gy === n : e === 2 ? gx === 0 : gx === n;
    if (!on) continue;
    const t = e < 2 ? gx : gy;
    const [g, ou, su, ov, sv] = SEAM.slice((face * 4 + e) * 6, (face * 4 + e) * 6 + 5) as number[];
    if (g! < f) {
      f = g!;
      x = ou! * n + su! * t;
      y = ov! * n + sv! * t;
    }
  }
  return [f, x, y];
}

/**
 * The unit direction of face point (gx, gy) of n per face edge, computed on the lowest-numbered
 * face the point lies on when it is on a face's edge (as `CUT_CANON_WGSL` picks it), so the two
 * faces of a seam get the same float64 vector for a point they share.
 */
export function seamDirection(
  face: number,
  gx: number,
  gy: number,
  n: number,
  out = new Vec3d(),
): Vec3d {
  const [f, x, y] = canonicalPoint(face, gx, gy, n);
  return cubeFaceUvToDirection(f as CubeFace, x / n, y / n, out);
}

/** A face's anchor for a frame: its face coordinates, its position minus the eye, its wave origin. */
export interface FaceFrame {
  u: number;
  v: number;
  /** Anchor − eye (m, float64; written as float32). */
  rel: Vec3d;
  /** The anchor modulo the wave period (m), for periodic shading on small coordinates. */
  wrap: Vec3d;
}

/**
 * The six faces' anchors for an eye: the point of each face nearest the eye's direction, at
 * float32-exact face coordinates, on the sphere of `radius`; the face's center where the eye is
 * on the far side of it.
 */
export function faceFrames(eye: Readonly<Vec3d>, radius: number, period: number): FaceFrame[] {
  const out: FaceFrame[] = [];
  const dir = eye.clone().normalize();
  const p = new Vec3d();
  const wrap = (x: number) => ((x % period) + period) % period;
  for (let f = 0; f < 6; f++) {
    const n = CUBE_FACES[f]!.normal;
    let u = 0.5;
    let v = 0.5;
    if (dir.dot(n) > 1e-3) [u, v] = projectToFace(dir, f);
    u = Math.fround(Math.min(1, Math.max(0, u)));
    v = Math.fround(Math.min(1, Math.max(0, v)));
    cubeFaceUvToDirection(f as CubeFace, u, v, p).scale(radius);
    out.push({
      u,
      v,
      rel: p.clone().sub(eye),
      wrap: new Vec3d(wrap(p.x), wrap(p.y), wrap(p.z)),
    });
  }
  return out;
}

/**
 * The sine's series, 1 − y/3! + y²/5! − … in y = x², as `cutLocal` takes it: exact to 4e-8 of itself
 * up to a right angle, the widest angle between two points of a face.
 */
const SINE_SERIES = [1, -1 / 6, 1 / 120, -1 / 5040, 1 / 362880, -1 / 39916800] as const;

/**
 * The shader's offset of face point (u, v) from anchor (ua, va) on the sphere of `radius`, in
 * float64 (for tests: the shader computes the same in float32): R · (dir − dir(anchor)), from
 * the angle differences, as `cutLocalWgsl`'s cutLocal (the vertex shader's form). Each rounding
 * is a share of the offset, so a vertex near the eye keeps its place as the anchor follows the eye.
 */
export function cutLocal(
  face: number,
  u: number,
  v: number,
  ua: number,
  va: number,
  radius: number,
  f = (x: number) => x,
): Vec3d {
  const q = Math.PI / 4;
  const tan = (s: number) => f(Math.tan(f(q * f(2 * s - 1))));
  const au = f(q * f(2 * u - 1));
  const av = f(q * f(2 * v - 1));
  const aua = f(q * f(2 * ua - 1));
  const ava = f(q * f(2 * va - 1));
  const tu = tan(u);
  const tv = tan(v);
  const tua = tan(ua);
  const tva = tan(va);
  const sine = (x: number) => {
    const y = f(x * x);
    return f(x * SINE_SERIES.reduceRight((sum, k) => f(f(sum * y) + f(k)), 0));
  };
  const dtu = f(sine(f(2 * q * f(u - ua))) / f(f(Math.cos(au)) * f(Math.cos(aua))));
  const dtv = f(sine(f(2 * q * f(v - va))) / f(f(Math.cos(av)) * f(Math.cos(ava))));
  const c = CUBE_FACES[face]!;
  const n2 = f(1 + f(f(tu * tu) + f(tv * tv)));
  const na2 = f(1 + f(f(tua * tua) + f(tva * tva)));
  const len = f(Math.sqrt(n2));
  const lena = f(Math.sqrt(na2));
  // |F|² − |F_a|², from the differences.
  const d2 = f(f(dtu * f(tu + tua)) + f(dtv * f(tv + tva)));
  const dInv = f(-d2 / f(f(f(len + lena) * len) * lena));
  const inv = f(1 / len);
  const out = new Vec3d();
  for (const k of ['x', 'y', 'z'] as const) {
    const dF = f(f(dtu * c.uAxis[k]) + f(dtv * c.vAxis[k]));
    const fa = f(f(c.normal[k] + f(tua * c.uAxis[k])) + f(tva * c.vAxis[k]));
    out[k] = f(radius * f(f(dF * inv) + f(fa * dInv)));
  }
  return out;
}

/**
 * `cutLocalNearWgsl`'s twin, the detail kernel's form of the same offset (D-432): the tangent
 * addition tan(a + d) − tan(a) = tan d · (1 + tan²a) / (1 − tan a · tan d), with tan d to two
 * terms, x · (1 + x²/3), exact to 2e-11 of itself where the kernel's anchors sit (an angle of
 * at most about 3e-2 rad), and the anchor's two tangents as the kernel's job packs them (the
 * float32 of the float64 value, `detailJob`): no builtin sine, whose small-angle relative error
 * the WGSL spec does not bound, enters the offset. `f` rounds to float32 to mirror the shader;
 * without it this is the reference the GPU must hold.
 */
export function cutLocalNear(
  face: number,
  u: number,
  v: number,
  ua: number,
  va: number,
  radius: number,
  f: (x: number) => number = (x) => x,
): Vec3d {
  const q = Math.PI / 4;
  const tan = (s: number) => f(Math.tan(f(q * f(2 * s - 1))));
  const tu = tan(u);
  const tv = tan(v);
  const tua = f(Math.tan(q * (2 * ua - 1)));
  const tva = f(Math.tan(q * (2 * va - 1)));
  const dt = (s: number, sa: number, t: number) => {
    const d = f(f(2 * q) * f(s - sa));
    const td = f(f(d) * f(1 + f(f(d * d) / 3)));
    return f(f(td * f(1 + f(t * t))) / f(1 - f(t * td)));
  };
  const dtu = dt(u, ua, tua);
  const dtv = dt(v, va, tva);
  const c = CUBE_FACES[face]!;
  const n2 = f(1 + f(f(tu * tu) + f(tv * tv)));
  const na2 = f(1 + f(f(tua * tua) + f(tva * tva)));
  const len = f(Math.sqrt(n2));
  const lena = f(Math.sqrt(na2));
  // |F|² − |F_a|², from the differences.
  const d2 = f(f(dtu * f(tu + tua)) + f(dtv * f(tv + tva)));
  const dInv = f(-d2 / f(f(f(len + lena) * len) * lena));
  const inv = f(1 / len);
  const out = new Vec3d();
  for (const k of ['x', 'y', 'z'] as const) {
    const dF = f(f(dtu * c.uAxis[k]) + f(dtv * c.vAxis[k]));
    const fa = f(f(c.normal[k] + f(tua * c.uAxis[k])) + f(tva * c.vAxis[k]));
    out[k] = f(radius * f(f(dF * inv) + f(fa * dInv)));
  }
  return out;
}

// WGSL of the shared grid's geometry, for its vertex shader (terrainInputs.ts) and the kernels
// that evaluate the surface at its vertices (detailKernel.ts).
const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const v3 = (c: { x: number; y: number; z: number }) => `vec3f(${f(c.x)}, ${f(c.y)}, ${f(c.z)})`;
/** The cube faces' frames as WGSL arrays N, U, V (declared inside a function). */
export const faceArrays = () => `
  var N = array<vec3f, 6>(${CUBE_FACES.map((c) => v3(c.normal)).join(', ')});
  var U = array<vec3f, 6>(${CUBE_FACES.map((c) => v3(c.uAxis)).join(', ')});
  var V = array<vec3f, 6>(${CUBE_FACES.map((c) => v3(c.vAxis)).join(', ')});`;

const seam = seamTable();
const seamRows = Array.from({ length: 24 }, (_, k) => seam.slice(k * 6, k * 6 + 6));

/** A face point on an edge, on the lowest-numbered face it lies on (cutGrid.ts, `seamTable`). */
export const CUT_CANON_WGSL = `
fn cutCanon(face: i32, gx: i32, gy: i32, n: i32) -> vec3i {
  var seam = array<vec4i, 24>(${seamRows.map((r) => `vec4i(${r[0]}, ${r[1]}, ${r[2]}, ${r[3]})`).join(', ')});
  var seamV = array<i32, 24>(${seamRows.map((r) => r[4]).join(', ')});
  var best = vec3i(face, gx, gy);
  for (var e = 0; e < 4; e++) {
    let on = (e == 0 && gy == 0) || (e == 1 && gy == n) || (e == 2 && gx == 0) || (e == 3 && gx == n);
    if (!on) { continue; }
    let t = select(gy, gx, e < 2);
    let s = seam[face * 4 + e];
    if (s.x < best.x) {
      best = vec3i(s.x, s.y * n + s.z * t, s.w * n + seamV[face * 4 + e] * t);
    }
  }
  return best;
}`;

/** The unit direction of face point (gx, gy) of n per edge, exactly ±1 on an edge (tileSampleDir). */
export const CUT_DIR_WGSL = `
fn cutDir(face: i32, gx: i32, gy: i32, n: i32) -> vec3f {
  ${faceArrays()}
  let su = f32(2 * gx - n) / f32(n);
  let sv = f32(2 * gy - n) / f32(n);
  let wu = sign(su) * select(tan(0.78539816339744830962 * abs(su)), 1.0, abs(su) == 1.0);
  let wv = sign(sv) * select(tan(0.78539816339744830962 * abs(sv)), 1.0, abs(sv) == 1.0);
  return normalize(N[face] + wu * U[face] + wv * V[face]);
}`;

/** The tail both cutLocal forms share: the lengths, the difference of the squares, the offset. */
const cutLocalTailWgsl = (radius: number) => `
  let len = sqrt(1.0 + tu * tu + tv * tv);
  let lena = sqrt(1.0 + tua * tua + tva * tva);
  let d2 = dtu * (tu + tua) + dtv * (tv + tva);
  let dInv = -d2 / ((len + lena) * len * lena);
  let dF = dtu * U[face] + dtv * V[face];
  let fa = N[face] + tua * U[face] + tva * V[face];
  return ${f(radius)} * (dF / len + fa * dInv);
`;

/** `SINE_SERIES` at the angle named `x`, for WGSL. */
const sineWgsl = (x: string) =>
  `${x} * ${SINE_SERIES.reduceRight((sum, k) => (sum ? `(${k} + ${x} * ${x} * ${sum})` : `(${k})`), '')}`;

/**
 * R · (dir − dir(anchor)) on a face, precise near the anchor (cutGrid.ts, `cutLocal`): the
 * vertex shader's form (terrainInputs.ts), whose anchor is a face's, the point nearest the eye,
 * and can lie half a face away, where the kernel's form below does not hold. The sine of the angle
 * difference is a series, never the builtin: a card's sine of a small angle is right to an absolute
 * error only (1.5e-7 on the one D-432 measured, 8 cm here), and as the anchor follows the eye, that
 * error was another for every vertex in every frame, so cuts, banks and pads trembled (WP-2.228a).
 * The difference itself is taken in grid steps, where both terms are exact, for the same reason.
 */
export const cutLocalWgsl = (radius: number) => `
fn cutLocal(face: i32, gx: i32, gy: i32, n: i32, a: vec2f) -> vec3f {
  ${faceArrays()}
  let q = 0.78539816339744830962;
  let u = f32(gx) / f32(n);
  let v = f32(gy) / f32(n);
  let au = q * (2.0 * u - 1.0);
  let av = q * (2.0 * v - 1.0);
  let aua = q * (2.0 * a.x - 1.0);
  let ava = q * (2.0 * a.y - 1.0);
  let tu = tan(au);
  let tv = tan(av);
  let tua = tan(aua);
  let tva = tan(ava);
  let du = 2.0 * q * ((f32(gx) - a.x * f32(n)) / f32(n));
  let dv = 2.0 * q * ((f32(gy) - a.y * f32(n)) / f32(n));
  let dtu = ${sineWgsl('du')} / (cos(au) * cos(aua));
  let dtv = ${sineWgsl('dv')} / (cos(av) * cos(ava));
  ${cutLocalTailWgsl(radius)}
}`;

/**
 * R · (dir − dir(anchor)) within one anchor cell (cutGrid.ts, `cutLocalNear`; D-432): the
 * detail kernel's form (detailKernel.ts), whose anchors are the lattice's, whose cells are
 * about 3 km and the angle difference at most about 3e-2 rad with the stencils. A builtin
 * sine of so small an argument keeps only its absolute error (the WGSL spec promises 2^-11 of
 * it; this machine's adapters give about 1.5e-7), which is a relative error of 1e-4 and more
 * at the offset it scales; the tangent addition with tan d to two terms, exact to 2e-11 of
 * itself there, and the anchor's two tangents packed beside its uv hold the offset to about
 * 3e-7 of itself.
 */
export const cutLocalNearWgsl = (radius: number) => `
fn cutLocalNear(face: i32, gx: i32, gy: i32, n: i32, a: vec2f, ta: vec2f) -> vec3f {
  ${faceArrays()}
  let q = 0.78539816339744830962;
  let u = f32(gx) / f32(n);
  let v = f32(gy) / f32(n);
  let au = q * (2.0 * u - 1.0);
  let av = q * (2.0 * v - 1.0);
  let tu = tan(au);
  let tv = tan(av);
  // The anchor's tangents arrive packed, exact to float32 (D-432).
  let tua = ta.x;
  let tva = ta.y;
  // tan(a + d) - tan(a) = tan d (1 + tan a squared) / (1 - tan a * tan d), tan d to two terms.
  let du = 2.0 * q * (u - a.x);
  let dv = 2.0 * q * (v - a.y);
  let tdu = du * (1.0 + du * du / 3.0);
  let tdv = dv * (1.0 + dv * dv / 3.0);
  let dtu = tdu * (1.0 + tua * tua) / (1.0 - tua * tdu);
  let dtv = tdv * (1.0 + tva * tva) / (1.0 - tva * tdv);
  ${cutLocalTailWgsl(radius)}
}`;

/**
 * `cutLocalNear` for a node (i, j) of a lattice of `n` per face edge that need not be a power of
 * two (the settle pass's raster, settle.ts: 3 · 2^18), whose quotient i / n float32 does not hold
 * exactly: the offset from the anchor at node (ia, ja) is taken from the integers' difference,
 * exact, before it is divided (D-432's precision kept for the raster).
 */
export const cutLocalRasterWgsl = (radius: number) => `
fn cutLocalRaster(face: i32, i: i32, j: i32, n: i32, ia: i32, ja: i32, ta: vec2f) -> vec3f {
  ${faceArrays()}
  let q = 0.78539816339744830962;
  let u = f32(i) / f32(n);
  let v = f32(j) / f32(n);
  let tu = tan(q * (2.0 * u - 1.0));
  let tv = tan(q * (2.0 * v - 1.0));
  let tua = ta.x;
  let tva = ta.y;
  let du = 2.0 * q * (f32(i - ia) / f32(n));
  let dv = 2.0 * q * (f32(j - ja) / f32(n));
  let tdu = du * (1.0 + du * du / 3.0);
  let tdv = dv * (1.0 + dv * dv / 3.0);
  let dtu = tdu * (1.0 + tua * tua) / (1.0 - tua * tdu);
  let dtv = tdv * (1.0 + tva * tva) / (1.0 - tva * tdv);
  ${cutLocalTailWgsl(radius)}
}`;
