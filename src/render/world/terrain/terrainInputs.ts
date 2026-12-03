/**
 * What the terrain's materials (the ground, the canopy shell, the depth pre-pass) read of a
 * tile: one interface over the two ways the terrain is drawn.
 *
 * - **Meshes** (`meshInputs`): a mesh per tile with its own vertex buffers (tileMesh.ts) and
 *   per-object uniforms set from its userData; positions relative to the mesh's origin, the
 *   mesh placed at origin − eye. Today's way, behind `?cdlod=0` until WP-2.13 is signed off.
 * - **The shared grid** (`cutInputs`, WP-2.13c): one grid drawn instanced for every leaf of the
 *   CDLOD cut (lodCut.ts), per-instance data in a storage buffer, per-vertex data read from the
 *   tile's slot in a pool (cutGrid.ts), positions made in the vertex shader relative to the
 *   camera, bit for bit the same wherever tiles share a vertex.
 *
 * `position()` is called once inside a material's position node: it returns the vertex's
 * position (object space, which for the shared grid is camera-relative) and writes the
 * varyings the fragment stage reads (`grid`, `wrapped`).
 */
import { InterpolationSamplingType, Vector3, Vector4 } from 'three/webgpu';
import type { Mesh, Node, StorageBufferAttribute } from 'three/webgpu';
import {
  attribute,
  float,
  instanceIndex,
  int,
  mix,
  positionLocal,
  storage,
  uint,
  uintBitsToFloat,
  uniform,
  unpackHalf2x16,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  vertexIndex,
  wgslFn,
} from 'three/tsl';
import {
  CUT_CANON_WGSL,
  CUT_DIR_WGSL,
  CUT_EDGE,
  CUT_LAYOUT,
  CUT_NORMAL_WGSL,
  CUT_NORMALS,
  CUT_PLACES,
  CUT_VERTEX_WORDS,
  CUT_VERTICES,
  cutLocalWgsl,
} from '../../common/terrain/cutGrid';
import { TILE_SEGMENTS } from '../../common/terrain/quadtree';
import { tileGridCoordinate } from './faceShading';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type I = Node<'int'>;

export interface TerrainInputs {
  /** The vertex's position, object space; writes `grid` and `wrapped`. Call once per position node. */
  position(exaggeration: F): V3;
  /** Unit radial direction. */
  up: V3;
  /** Raw height, signed lake depth, coast distance, forest density. */
  surface: V4;
  canopyEdge: F;
  slope: V3;
  /**
   * The smooth normal (WP-2.42), unit before exaggeration and before interpolation: the drawn
   * surface's, morphed toward the parent's as the position is; from the slope on meshes.
   */
  normal: V3;
  color: V3;
  landform: V3;
  /** The tile as (cube face, level, x, y). */
  tile: V4;
  /** The tile's morph (FaceSampler's evaluation point). */
  morph: F;
  /** The vertex's grid coordinate (i, j, skirt), a varying `position` writes. */
  grid: V3;
  /** A small, precise coordinate for periodic shading (the planet position modulo the period). */
  wrapped: V3;
  riverStart: F;
  riverCount: F;
  roadStart: F;
  roadCount: F;
  tunnelStart: F;
  tunnelCount: F;
  lightStart: F;
  lightCount: F;
}

const ZERO = new Vector3();
const NO_TILE = new Vector4();

/** Inputs from a tile mesh's attributes and its userData (`prefix` names the varyings). */
export function meshInputs(prefix: string): TerrainInputs {
  const objectUniform = (key: string) =>
    uniform(0).onObjectUpdate(
      ({ object }) => ((object as Mesh | undefined)?.userData[key] as number | undefined) ?? 0,
    );
  const morph = uniform(1).onObjectUpdate(
    ({ object }) => ((object as Mesh | undefined)?.userData.morph as number | undefined) ?? 1,
  );
  const tile = uniform(new Vector4()).onObjectUpdate(
    ({ object }) => ((object as Mesh | undefined)?.userData.tile as Vector4 | undefined) ?? NO_TILE,
  );
  const wrapOrigin = uniform(new Vector3()).onObjectUpdate(
    ({ object }) => ((object as Mesh | undefined)?.userData.wrap as Vector3 | undefined) ?? ZERO,
  );
  const up = attribute('up', 'vec3') as V3;
  const surface = attribute('surface', 'vec4') as V4;
  const local = varyingProperty('vec3', `${prefix}Local`) as V3;
  const grid = varyingProperty('vec3', `${prefix}Grid`) as V3;
  const slope = attribute('slope', 'vec3') as V3;
  return {
    position: (exaggeration) => {
      // The sea is drawn flat at 0 m and lakes flat at their level.
      const shown = surface.x.add(surface.y.max(0)).max(0);
      const own = positionLocal.add(up.mul(shown.mul(exaggeration)));
      const parent = attribute('parentBase', 'vec3').add(
        attribute('parentDisp', 'vec3').mul(exaggeration),
      );
      const p = mix(parent, own, morph) as V3;
      local.assign(p);
      grid.assign(tileGridCoordinate(vertexIndex));
      return p;
    },
    up,
    surface,
    canopyEdge: attribute('canopyEdge', 'float') as F,
    slope,
    normal: up.sub(slope).normalize() as V3,
    color: attribute('color', 'vec3') as V3,
    landform: attribute('landform', 'vec3') as V3,
    tile: tile as unknown as V4,
    morph: morph as unknown as F,
    grid,
    wrapped: wrapOrigin.add(local) as V3,
    riverStart: objectUniform('riverStart') as F,
    riverCount: objectUniform('riverCount') as F,
    roadStart: objectUniform('roadStart') as F,
    roadCount: objectUniform('roadCount') as F,
    tunnelStart: objectUniform('tunnelStart') as F,
    tunnelCount: objectUniform('tunnelCount') as F,
    lightStart: objectUniform('lightStart') as F,
    lightCount: objectUniform('lightCount') as F,
  };
}

/** vec4s per instance in the shared grid's instance buffer (`packInstance`). */
export const INSTANCE_VEC4S = 6;
/** vec4s per face in the frame buffer: anchor (u, v), anchor − eye, wave origin. */
export const FRAME_VEC4S = 3;

const S = TILE_SEGMENTS;

/** The morph a grid vertex takes (lodCut.ts, `vertexMorph`). */
/** WGSL of the shared grid's vertex functions, exported for the GPU test against the CPU's rules. */
export const CUT_MORPH_WGSL = `
fn cutMorph(i: i32, j: i32, m: f32, e: vec4f, c: vec4f) -> f32 {
  let ei = i == 0 || i == ${S};
  let ej = j == 0 || j == ${S};
  if (ei && ej) { return c[select(0, 1, i == ${S}) + select(0, 2, j == ${S})]; }
  if (j == 0) { return e.x; }
  if (j == ${S}) { return e.y; }
  if (i == 0) { return e.z; }
  if (i == ${S}) { return e.w; }
  return m;
}`;
const cutMorph = wgslFn(CUT_MORPH_WGSL);

/** The two grid vertices the morph target is the midpoint of (lodCut.ts, `morphSources`). */
export const CUT_SOURCES_WGSL = `
fn cutSources(i: i32, j: i32, x: i32, y: i32) -> vec4i {
  let oi = (i & 1) == 1;
  let oj = (j & 1) == 1;
  if (!oi && !oj) { return vec4i(i, j, i, j); }
  if (oi && (j == 0 || j == ${S})) {
    let e = select(i + 1, i - 1, ((x * ${S} + i - 1) % 4) == 0);
    return vec4i(e, j, e, j);
  }
  if (oj && (i == 0 || i == ${S})) {
    let e = select(j + 1, j - 1, ((y * ${S} + j - 1) % 4) == 0);
    return vec4i(i, e, i, e);
  }
  if (oi && !oj) { return vec4i(i - 1, j, i + 1, j); }
  if (!oi && oj) { return vec4i(i, j - 1, i, j + 1); }
  return vec4i(i - 1, j - 1, i + 1, j + 1);
}`;
const cutSources = wgslFn(CUT_SOURCES_WGSL);

const cutCanon = wgslFn(CUT_CANON_WGSL);
const cutNormal = wgslFn(CUT_NORMAL_WGSL);
const cutDir = wgslFn(CUT_DIR_WGSL);
const cutLocalFn = (radius: number) => wgslFn(cutLocalWgsl(radius));

/** The shared grid's GPU-side buffers, which `cutInputs` reads. */
export interface CutBuffers {
  /** INSTANCE_VEC4S vec4s per drawn instance (`packInstance`). */
  instances: StorageBufferAttribute;
  /** FRAME_VEC4S vec4s per face (`packFrames`). */
  frames: StorageBufferAttribute;
  /** The slot pool's floats; its GPU buffer is the pool's own (adopted). */
  pool: StorageBufferAttribute;
}

/** Inputs from the shared grid's storage buffers (`prefix` names the varyings). */
export function cutInputs(prefix: string, b: CutBuffers, radius: number): TerrainInputs {
  const instances = storage(b.instances, 'vec4', b.instances.count).toReadOnly();
  const frames = storage(b.frames, 'vec4', b.frames.count).toReadOnly();
  const pool = storage(b.pool, 'uint', b.pool.count).toReadOnly();
  const inst = (k: number) => instances.element(instanceIndex.mul(INSTANCE_VEC4S).add(k)) as V4;
  const key = inst(0);
  const meta = inst(1);
  const ranges = inst(4);
  const ranges2 = inst(5);
  const flat = <T extends Node>(n: T, name: string) =>
    varying(n, `${prefix}${name}`).setInterpolation(InterpolationSamplingType.FLAT) as unknown as T;
  const face = int(key.x);
  const level = int(key.y);
  const tx = int(key.z);
  const ty = int(key.w);
  const vid = int(vertexIndex);
  const i = vid.mod(CUT_EDGE);
  const j = vid.div(CUT_EDGE);
  const n = int(S).shiftLeft(level);
  const slotBase = int(meta.x).mul(CUT_VERTICES * CUT_VERTEX_WORDS);
  // Value k of CUT_LAYOUT: a float32 word, or a half of a word (CUT_PLACES; WP-2.40b).
  const datum = (v: I, k: number): F => {
    const [w, half] = CUT_PLACES[k]!;
    const word = uint(pool.element(slotBase.add(v.mul(CUT_VERTEX_WORDS)).add(w)));
    if (half < 0) return uintBitsToFloat(word) as unknown as F;
    const pair = unpackHalf2x16(word) as unknown as Node<'vec2'>;
    return (half === 0 ? pair.x : pair.y) as F;
  };
  const here = (k: number) => datum(vid, k);
  const canonOf = (gi: I, gj: I) =>
    cutCanon(face, tx.mul(S).add(gi), ty.mul(S).add(gj), n) as unknown as Node<'ivec3'>;
  const cutLocal = cutLocalFn(radius);
  /** A grid vertex on the sphere: camera-relative, and its unit direction. */
  const point = (gi: I, gj: I) => {
    const c = canonOf(gi, gj);
    const anchor = frames.element(c.x.mul(FRAME_VEC4S)) as V4;
    const rel = frames.element(c.x.mul(FRAME_VEC4S).add(1)) as V4;
    const local = cutLocal(c.x, c.y, c.z, n, vec2(anchor.x, anchor.y)) as unknown as V3;
    return { at: rel.xyz.add(local) as V3, dir: cutDir(c.x, c.y, c.z, n) as unknown as V3 };
  };
  const up = varying(point(i, j).dir, `${prefix}Up`) as V3;
  const grid = varyingProperty('vec3', `${prefix}Grid`) as V3;
  const wrapped = varyingProperty('vec3', `${prefix}Wrapped`) as V3;
  const vec = (k: number) => vec3(here(k), here(k + 1), here(k + 2));
  // The smooth normals (CUT_NORMALS; WP-2.42): the vertex's own, morphed toward the parent
  // surface's as the position is, the parent's at the two even vertices the morph target lies
  // between (the vertex's own where they coincide).
  const word = (v: I, w: number) =>
    uint(pool.element(slotBase.add(v.mul(CUT_VERTEX_WORDS)).add(w)));
  const normalOf = (v: I, parent: number) =>
    cutNormal(word(v, CUT_NORMALS.low), word(v, CUT_NORMALS.high), uint(parent)) as unknown as V3;
  const sources = cutSources(i, j, tx, ty) as unknown as Node<'ivec4'>;
  const morphAt = cutMorph(i, j, meta.y, inst(2), inst(3)) as unknown as F;
  const target = normalOf(sources.y.mul(CUT_EDGE).add(sources.x), 1)
    .add(normalOf(sources.w.mul(CUT_EDGE).add(sources.z), 1))
    .normalize();
  const normal = varying(
    mix(target, normalOf(vid, 0), morphAt).normalize(),
    `${prefix}Normal`,
  ) as V3;
  // The slope and the canopy's edge in one varying: a pipeline has 16 locations between stages.
  const slopeEdge = varying(
    vec4(
      here(CUT_LAYOUT.slope),
      here(CUT_LAYOUT.slope + 1),
      here(CUT_LAYOUT.slope + 2),
      here(CUT_LAYOUT.canopyEdge),
    ),
    `${prefix}SlopeEdge`,
  ) as V4;
  const rangesA = flat(ranges, 'RangesA');
  const rangesB = flat(ranges2, 'RangesB');
  return {
    position: (exaggeration) => {
      const own = point(i, j);
      const ownAt = own.at.add(own.dir.mul(here(CUT_LAYOUT.shown).mul(exaggeration)));
      const src = sources;
      const a = point(src.x, src.y);
      const b = point(src.z, src.w);
      const shownAt = (si: I, sj: I) =>
        datum(sj.mul(CUT_EDGE).add(si), CUT_LAYOUT.parentShown).mul(exaggeration);
      const parent = a.at
        .add(a.dir.mul(shownAt(src.x, src.y)))
        .add(b.at.add(b.dir.mul(shownAt(src.z, src.w))))
        .mul(0.5);
      const p = mix(parent, ownAt, morphAt) as V3;
      grid.assign(vec3(float(i), float(j), 0));
      // The position relative to the tile's face's anchor, plus the anchor's wave origin.
      const frame = face.mul(FRAME_VEC4S);
      const rel = (frames.element(frame.add(1)) as V4).xyz;
      const origin = (frames.element(frame.add(2)) as V4).xyz;
      wrapped.assign(origin.add(p.sub(rel)));
      return p;
    },
    up,
    surface: varying(vec4Of(here, CUT_LAYOUT.surface), `${prefix}Surface`) as V4,
    canopyEdge: slopeEdge.w as F,
    slope: slopeEdge.xyz as V3,
    normal,
    color: varying(vec(CUT_LAYOUT.color), `${prefix}Color`) as V3,
    landform: varying(vec(CUT_LAYOUT.landform), `${prefix}Landform`) as V3,
    tile: flat(key, 'Tile'),
    morph: flat(meta.y, 'Morph') as F,
    grid,
    wrapped,
    // Two flat vec4s, not eight scalars: a pipeline has 16 locations between its stages.
    riverStart: rangesA.x as F,
    riverCount: rangesA.y as F,
    roadStart: rangesA.z as F,
    roadCount: rangesA.w as F,
    tunnelStart: rangesB.x as F,
    tunnelCount: rangesB.y as F,
    lightStart: rangesB.z as F,
    lightCount: rangesB.w as F,
  };
}

const vec4Of = (here: (k: number) => F, k: number) =>
  vec4(here(k), here(k + 1), here(k + 2), here(k + 3)) as unknown as V4;
