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
  uniform,
  varying,
  varyingProperty,
  vec2,
  vec3,
  vec4,
  vertexIndex,
  wgslFn,
} from 'three/tsl';
import { CUBE_FACES } from '../../../core/coords';
import {
  CUT_EDGE,
  CUT_LAYOUT,
  CUT_VERTEX_FLOATS,
  CUT_VERTICES,
  seamTable,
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
    slope: attribute('slope', 'vec3') as V3,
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

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const v3 = (c: { x: number; y: number; z: number }) => `vec3f(${f(c.x)}, ${f(c.y)}, ${f(c.z)})`;
const faceArrays = () => `
  var N = array<vec3f, 6>(${CUBE_FACES.map((c) => v3(c.normal)).join(', ')});
  var U = array<vec3f, 6>(${CUBE_FACES.map((c) => v3(c.uAxis)).join(', ')});
  var V = array<vec3f, 6>(${CUBE_FACES.map((c) => v3(c.vAxis)).join(', ')});`;

const S = TILE_SEGMENTS;
const seam = seamTable();
const seamRows = Array.from({ length: 24 }, (_, k) => seam.slice(k * 6, k * 6 + 6));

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
const cutCanon = wgslFn(CUT_CANON_WGSL);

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
const cutDir = wgslFn(CUT_DIR_WGSL);

/** R · (dir − dir(anchor)) on a face, precise near the anchor (cutGrid.ts, `cutLocal`). */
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
  let dtu = sin(2.0 * q * (u - a.x)) / (cos(au) * cos(aua));
  let dtv = sin(2.0 * q * (v - a.y)) / (cos(av) * cos(ava));
  let len = sqrt(1.0 + tu * tu + tv * tv);
  let lena = sqrt(1.0 + tua * tua + tva * tva);
  let d2 = dtu * (tu + tua) + dtv * (tv + tva);
  let dInv = -d2 / ((len + lena) * len * lena);
  let dF = dtu * U[face] + dtv * V[face];
  let fa = N[face] + tua * U[face] + tva * V[face];
  return ${f(radius)} * (dF / len + fa * dInv);
}`;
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
  const pool = storage(b.pool, 'float', b.pool.count).toReadOnly();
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
  const slotBase = int(meta.x).mul(CUT_VERTICES * CUT_VERTEX_FLOATS);
  const datum = (v: I, k: number) =>
    pool.element(slotBase.add(v.mul(CUT_VERTEX_FLOATS)).add(k)) as F;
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
  const rangesA = flat(ranges, 'RangesA');
  const rangesB = flat(ranges2, 'RangesB');
  return {
    position: (exaggeration) => {
      const own = point(i, j);
      const ownAt = own.at.add(own.dir.mul(here(CUT_LAYOUT.shown).mul(exaggeration)));
      const src = cutSources(i, j, tx, ty) as unknown as Node<'ivec4'>;
      const a = point(src.x, src.y);
      const b = point(src.z, src.w);
      const shownAt = (si: I, sj: I) =>
        datum(sj.mul(CUT_EDGE).add(si), CUT_LAYOUT.parentShown).mul(exaggeration);
      const parent = a.at
        .add(a.dir.mul(shownAt(src.x, src.y)))
        .add(b.at.add(b.dir.mul(shownAt(src.z, src.w))))
        .mul(0.5);
      const mu = cutMorph(i, j, meta.y, inst(2), inst(3)) as unknown as F;
      const p = mix(parent, ownAt, mu) as V3;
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
    canopyEdge: varying(here(CUT_LAYOUT.canopyEdge), `${prefix}CanopyEdge`) as F,
    slope: varying(vec(CUT_LAYOUT.slope), `${prefix}Slope`) as V3,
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
