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
 * varying the fragment stage reads (`wrapped`).
 */
import {
  InterpolationSamplingMode,
  InterpolationSamplingType,
  Vector3,
  Vector4,
} from 'three/webgpu';
import type { Mesh, Node, StorageBufferAttribute, VaryingNode } from 'three/webgpu';
import {
  attribute,
  dot,
  max,
  min,
  select,
  smoothstep,
  float,
  If,
  instanceIndex,
  int,
  length,
  mix,
  modelWorldMatrix,
  positionLocal,
  step,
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
import { TableNodes } from '../../common/tableNodes';
import {
  fanNode,
  fanParentNode,
  fanUnitNode,
  hollowNode,
  landformNode,
} from '../../common/groundBitsNode';
import {
  CUT_CANON_WGSL,
  CUT_DIR_WGSL,
  CUT_EDGE,
  CUT_GROUND,
  CUT_LAYOUT,
  CUT_NORMAL_WGSL,
  CUT_SLOPE_GAP_WGSL,
  CUT_SLOPE_WGSL,
  CUT_SLOPE_WORD,
  CUT_NORMALS,
  CUT_PLACES,
  CUT_STRATA,
  CUT_VERTEX_WORDS,
  CUT_VERTICES,
  cutLocalWgsl,
} from '../../common/terrain/cutGrid';
import { TILE_SEGMENTS } from '../../common/terrain/quadtree';
import { STRATA_S_BITS, STRATA_SCALE } from '../../../world/gpu/tileSynth';
import { FAN_RUBBLE } from './landShading';
import { FLOOD_BITS } from '../water/seaLevel';
import type { LowSea } from '../water/seaLevel';

const STRATA_S_MASK = 2 ** STRATA_S_BITS - 1;
const STRATA_S_HALF = 2 ** (STRATA_S_BITS - 1);

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type I = Node<'int'>;

export interface TerrainInputs {
  /** The vertex's position, object space; writes `wrapped`. Call once per position node. */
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
  /** How far the ground lies in a hollow, −1 (a rib) to 1 (groundHollow.ts, WP-2.15a). */
  hollow: F;
  /** The talus fans' share of the ground, 0 to 1 (fineStamps.ts, `FAN_PAINT`). */
  fan: F;
  /**
   * The rock at the drawn surface (WP-2.74, D-419): the stratigraphic coordinate s (m, smooth;
   * morphed with the position) and the rock code (flat: 0 none, the domain + 1, or
   * `STRATA_INTRUSION` plus an intrusion's rock; tileSynth.ts, `decodeStrata`).
   */
  strata: Node<'vec2'>;
  /**
   * Where rock codes meet (WP-2.88, D-450): the other code round the triangle's first vertex
   * (flat; its own where none differs) and the vertex's code interpolated over the triangle, so a
   * pixel finds how far it lies toward each of the two; absent on meshes.
   */
  contact?: Node<'vec2'>;
  /** The tile as (cube face, level, x, y). */
  tile: V4;
  /** The tile's morph (0 the parent's surface, 1 its own). */
  morph: F;
  /** A small, precise coordinate for periodic shading (the planet position modulo the period). */
  wrapped: V3;
  /** The level (m over the mean sea) up to which the painted sea covers the ground (`FloodReach`). */
  flood: F;
  riverStart: F;
  riverCount: F;
  /** The spacing (m) of a tile's vertices where they may carry a river's channel, else 0. */
  riverSpacing: F;
  roadStart: F;
  roadCount: F;
  /** The tile's path list (WP-2.6): the marks' own tables, beside the roads'. */
  pathStart: F;
  pathCount: F;
  tunnelStart: F;
  tunnelCount: F;
  lightStart: F;
  lightCount: F;
}

/**
 * What a lift of the drawn surface reads at a grid point (WP-2.45: the snow's depth): the
 * point's ground relative to the camera, its direction, displayed height (m, true scale) and
 * unit normal (true scale), its biome color, its wrapped coordinate, and the tile's road list.
 */
export interface LiftPoint {
  at: V3;
  dir: V3;
  height: F;
  normal: V3;
  color: V3;
  wrapped: V3;
  /** How far it lies in a hollow, −1 to 1 (WP-2.15a). */
  hollow: F;
  roadStart: F;
  roadCount: F;
  /** The level the point's vertex is drawn at: the tile's, or its parent's while it morphs. */
  level: Node<'int'>;
  /** The vertex's raw height (m, before the sea and lakes flatten it; the tile's own vertices). */
  raw: F;
}

/** A lift of the drawn surface along the up (m), a function of its point alone. */
export type SurfaceLift = (p: LiftPoint) => F;

const ZERO = new Vector3();
const NO_TILE = new Vector4();

/**
 * Inputs from a tile mesh's attributes and its userData (`prefix` names the varyings). With `low`,
 * the water's vertices sink at low tide, as `cutInputs` has it.
 */
export function meshInputs(prefix: string, low?: LowSea): TerrainInputs {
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
      if (!low) return p;
      // A vertex that morphs sinks by its own depth, not its parent's: the skirts hide the rest.
      const distance = length(modelWorldMatrix.mul(vec4(p, 1)).xyz) as F;
      return p.sub(up.mul(low.sink(shown as F, surface.x as F, distance))) as V3;
    },
    up,
    surface,
    canopyEdge: attribute('canopyEdge', 'float') as F,
    slope,
    normal: up.sub(slope).normalize() as V3,
    color: attribute('color', 'vec3') as V3,
    landform: attribute('landform', 'vec3') as V3,
    // A mesh per tile (CDLOD=0) draws the snow without the hollows, and the fans unpainted.
    hollow: float(0) as F,
    fan: float(0) as F,
    strata: vec2(
      attribute('strata', 'vec2').x,
      varying(attribute('strata', 'vec2').y, `${prefix}Code`).setInterpolation(
        InterpolationSamplingType.FLAT,
      ),
    ) as unknown as Node<'vec2'>,
    tile: tile as unknown as V4,
    morph: morph as unknown as F,
    wrapped: wrapOrigin.add(local) as V3,
    // A mesh per tile (CDLOD=0) keeps its dry ground dry at high tide.
    flood: float(0) as F,
    riverStart: objectUniform('riverStart') as F,
    riverCount: objectUniform('riverCount') as F,
    riverSpacing: objectUniform('riverSpacing') as F,
    roadStart: objectUniform('roadStart') as F,
    roadCount: objectUniform('roadCount') as F,
    pathStart: objectUniform('pathStart') as F,
    pathCount: objectUniform('pathCount') as F,
    tunnelStart: objectUniform('tunnelStart') as F,
    tunnelCount: objectUniform('tunnelCount') as F,
    lightStart: objectUniform('lightStart') as F,
    lightCount: objectUniform('lightCount') as F,
  };
}

/** vec4s per instance in the shared grid's instance buffer (`packInstance`). */
export const INSTANCE_VEC4S = 7;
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
const cutSlopeGap = wgslFn(CUT_SLOPE_GAP_WGSL);
const cutSlope = wgslFn(CUT_SLOPE_WGSL);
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

/**
 * Inputs from the shared grid's storage buffers (`prefix` names the varyings). With `lift`, the
 * drawn surface rises by it (WP-2.45: the snow's depth): evaluated at the vertex with its own
 * height and normal and, while it morphs, at the two vertices its morph target lies between with
 * the parent's, and morphed as the heights are, so tiles that share a vertex agree on it as they
 * do on the heights. `wrapped` stays on the unlifted ground. With `low`, vertices under water sink
 * toward their bed at low tide (`LowSea.sink`), each by its own height and depth, which a tile and
 * its parent share at sea: the bed there is the data's alone. At high tide low ground the sea gets to
 * rises to the sea's level (`LowSea.risenAt`, `FloodReach`). With `rubble`, the ground's color goes
 * over to a talus fan's tone (`RockPaint.rubble`) where one lies.
 */
export function cutInputs(
  prefix: string,
  b: CutBuffers,
  radius: number,
  lift?: SurfaceLift,
  low?: LowSea,
  rubble?: (code: F, unit: F, aridity: F) => V3,
  walls = false,
  nodes = new TableNodes(),
  /** Whose instances: the draws of the shared grid differ in nothing else. */
  name = prefix,
): TerrainInputs {
  // A world of big forms has walls whose triangles are a pixel wide from the side: read outside
  // one, the strata and the normal run away and draw pale and dark specks along the rims.
  const inside = (v: V4): V4 =>
    walls
      ? ((v as unknown as VaryingNode<'vec4'>).setInterpolation(
          InterpolationSamplingType.PERSPECTIVE,
          InterpolationSamplingMode.CENTROID,
        ) as unknown as V4)
      : v;
  const instances = nodes.table(`${name} instances`, b.instances, 'vec4');
  const frames = nodes.table('tile frames', b.frames, 'vec4');
  const pool = nodes.table('tile slots', b.pool, 'uint');
  const inst = (k: number) => instances.element(instanceIndex.mul(INSTANCE_VEC4S).add(k)) as V4;
  const key = inst(0);
  const meta = inst(1);
  const ranges = inst(4);
  const ranges2 = inst(5);
  const ranges3 = inst(6);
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
  // The wrapped coordinate, and the flood's level: a pipeline has 16 locations between stages.
  const wrappedFlood = varyingProperty('vec4', `${prefix}Wrapped`) as V4;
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
  // How far the ground lies in a hollow (groundHollow.ts) and the talus fans' share of it
  // (fineStamps.ts), from the ground's bits (CUT_GROUND). Both morph as the heights do.
  const morphed = (of: (v: I, parent: number) => F) =>
    mix(
      of(sources.y.mul(CUT_EDGE).add(sources.x) as I, 1)
        .add(of(sources.w.mul(CUT_EDGE).add(sources.z) as I, 1))
        .mul(0.5),
      of(vid, 0),
      morphAt,
    );
  const hollowOf = (v: I, parent: number): F =>
    hollowNode(word(v, CUT_GROUND.word) as Node<'uint'>, parent === 1);
  const fanOf = (v: I, parent: number): F =>
    parent === 1
      ? fanParentNode(
          word(v, CUT_GROUND.word) as Node<'uint'>,
          word(v, CUT_GROUND.half) as Node<'uint'>,
        )
      : fanNode(word(v, CUT_GROUND.word) as Node<'uint'>);
  const hollowMorphed = morphed(hollowOf);
  const fanMorphed = morphed(fanOf);
  const normalFan = inside(
    varying(
      vec4(mix(target, normalOf(vid, 0), morphAt).normalize(), fanMorphed),
      `${prefix}Normal`,
    ) as V4,
  );
  const upHollow = varying(vec4(point(i, j).dir, hollowMorphed), `${prefix}Up`) as V4;
  const up = upHollow.xyz as V3;
  // The slope morphs as the heights do too (CUT_SLOPE_GAP), so the rock's edge it decides does.
  const pairAt = (v: I) =>
    vec2(datum(v, CUT_LAYOUT.slope), datum(v, CUT_LAYOUT.slope + 1)) as unknown as Node<'vec2'>;
  const parentPairAt = (v: I) =>
    pairAt(v).add(cutSlopeGap(word(v, CUT_SLOPE_WORD)) as unknown as Node<'vec2'>);
  const slopePairMorphed = mix(
    parentPairAt(sources.y.mul(CUT_EDGE).add(sources.x) as I)
      .add(parentPairAt(sources.w.mul(CUT_EDGE).add(sources.z) as I))
      .mul(0.5),
    pairAt(vid),
    morphAt,
  );
  // The slope and the canopy's edge in one varying: a pipeline has 16 locations between stages.
  const slopeEdge = varying(
    vec4(
      cutSlope(face, slopePairMorphed, point(i, j).dir) as unknown as V3,
      here(CUT_LAYOUT.canopyEdge),
    ),
    `${prefix}SlopeEdge`,
  ) as V4;
  const rangesA = flat(ranges, 'RangesA');
  const rangesB = flat(ranges2, 'RangesB');
  // The paths' list (WP-2.6) rides a third flat vec4, with the vertices' spacing for the
  // planned rivers; its w stays spare.
  const rangesC = flat(ranges3, 'RangesC');
  // The strata word (CUT_STRATA; WP-2.74): s as a signed fixed point in 23 bits, the code above.
  const strataWord = (v: I) => word(v, CUT_STRATA);
  const strataS = (w: Node<'uint'>) => {
    const q = float(w.bitAnd(uint(STRATA_S_MASK)));
    return q.sub(step(STRATA_S_HALF, q).mul(STRATA_S_MASK + 1)).div(STRATA_SCALE) as F;
  };
  // s morphs toward the mean of the two vertices the morph target lies between, as the position.
  // The parent draws a big form's wall softer than the tile does (`FORM_SHAPE.soft`): there its s
  // is its own height's, or the bands would swim as the wall morphs.
  const sOwn = strataS(strataWord(vid));
  const sParent = (v: I) => {
    const onForm = datum(v, CUT_LAYOUT.surface + 3).lessThan(0);
    const rise = datum(v, CUT_LAYOUT.parentShown).sub(datum(v, CUT_LAYOUT.shown));
    return strataS(strataWord(v)).add(select(onForm, rise, float(0)));
  };
  const sMorphed = mix(
    sParent(sources.y.mul(CUT_EDGE).add(sources.x) as I)
      .add(sParent(sources.w.mul(CUT_EDGE).add(sources.z) as I))
      .mul(0.5),
    sOwn,
    morphAt,
  );
  // One varying with the landform masks, one flat with the morph: 16 locations between stages.
  const landformS = inside(
    varying(
      vec4(landformNode(word(vid, CUT_GROUND.half) as Node<'uint'>), sMorphed),
      `${prefix}Landform`,
    ) as V4,
  );
  // The rock code, and the other code among the eight grid neighbors (WP-2.88, D-450): the
  // highest that differs, else the lowest, else its own. A triangle's vertices are all
  // neighbors of its first, so a triangle of two codes holds the first's code and this one.
  const codeAt = (v: I) => float(strataWord(v).shiftRight(uint(STRATA_S_BITS)));
  const ownCode = codeAt(vid);
  const clampEdge = (k: I, d: number) =>
    (d < 0
      ? select(k.add(d).lessThan(0), int(0), k.add(d))
      : d > 0
        ? select(k.add(d).greaterThan(S), int(S), k.add(d))
        : k) as I;
  // Pure expressions: this runs outside a shader function, where assignments do not record.
  let lo: F = ownCode as F;
  let hi: F = ownCode as F;
  for (const [di, dj] of [
    [-1, -1],
    [0, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [0, 1],
    [1, 1],
  ] as const) {
    const c = codeAt(clampEdge(j, dj).mul(CUT_EDGE).add(clampEdge(i, di)) as I);
    lo = min(lo, c) as F;
    hi = max(hi, c) as F;
  }
  const otherCode = select(hi.greaterThan(ownCode), hi, lo);
  const morphCode = flat(vec3(meta.y, ownCode, otherCode), 'MorphCode') as unknown as V3;
  // A talus fan's rubble in the ground color's place (`FAN_RUBBLE`).
  const beside = word(vid, CUT_GROUND.half) as Node<'uint'>;
  const ground = vec(CUT_LAYOUT.color) as V3;
  let color: V3 = ground;
  if (rubble) {
    const bed = rubble(ownCode as F, fanUnitNode(beside), landformNode(beside).x as F);
    const { lift: gain, light, tone } = FAN_RUBBLE;
    const lum = dot(bed, vec3(0.2126, 0.7152, 0.0722));
    const lifted = bed.mul(
      mix(float(gain[0]), float(gain[1]), smoothstep(light[0], light[1], lum)),
    );
    color = mix(ground, lifted, smoothstep(tone[0], tone[1], fanMorphed)) as V3;
  }
  const colorCode = varying(vec4(color, ownCode), `${prefix}Color`) as V4;
  return {
    position: (exaggeration) => {
      const frame = face.mul(FRAME_VEC4S);
      const rel = (frames.element(frame.add(1)) as V4).xyz;
      const origin = (frames.element(frame.add(2)) as V4).xyz;
      const own = point(i, j);
      const ownGround = own.at.add(own.dir.mul(here(CUT_LAYOUT.shown).mul(exaggeration)));
      const src = sources;
      const a = point(src.x, src.y);
      const b = point(src.z, src.w);
      const va = src.y.mul(CUT_EDGE).add(src.x);
      const vb = src.w.mul(CUT_EDGE).add(src.z);
      const shownAt = (v: I) => datum(v, CUT_LAYOUT.parentShown);
      const aGround = a.at.add(a.dir.mul(shownAt(va).mul(exaggeration)));
      const bGround = b.at.add(b.dir.mul(shownAt(vb).mul(exaggeration)));
      const ground = mix(aGround.add(bGround).mul(0.5), ownGround, morphAt) as V3;
      // The position relative to the tile's face's anchor, plus the anchor's wave origin.
      const wrapped = origin.add(ground.sub(rel));
      if (!lift && !low) {
        wrappedFlood.assign(vec4(wrapped, 0));
        return ground;
      }
      // The sea's level at high tide over a grid vertex, by the share of it that gets there: even
      // between the tile's corners.
      const packed = int(meta.w);
      const corner = (k: number) =>
        float(packed.shiftRight(int(FLOOD_BITS * k)).bitAnd(int(2 ** FLOOD_BITS - 1)));
      const floodAt = (gi: I, gj: I, at: V3): F => {
        const [x, y] = [float(gi).div(S), float(gj).div(S)];
        const share = mix(mix(corner(0), corner(1), x), mix(corner(2), corner(3), x), y);
        return low!.risenAt(length(at) as F).mul(share.div(16)) as F;
      };
      // The lift at a grid point, less what it sinks by at low tide: its own data, or the parent's
      // at an even vertex.
      const colorAt = (v: I) =>
        vec3(
          datum(v, CUT_LAYOUT.color),
          datum(v, CUT_LAYOUT.color + 1),
          datum(v, CUT_LAYOUT.color + 2),
        ) as V3;
      const liftAt = (v: I, at: V3, dir: V3, height: F, parent: number, flood: F): F => {
        const rise = lift
          ? lift({
              at,
              dir,
              height,
              normal: normalOf(v, parent) as V3,
              color: colorAt(v),
              wrapped: origin.add(at.sub(rel)) as V3,
              hollow: hollowOf(v, parent),
              roadStart: ranges.z as F,
              roadCount: ranges.w as F,
              level: (parent ? level.sub(1) : level) as Node<'int'>,
              raw: (parent ? height : datum(v, CUT_LAYOUT.surface)) as F,
            })
          : (float(0) as F);
        if (!low) return rise;
        const [shown, raw] = [datum(v, CUT_LAYOUT.shown), datum(v, CUT_LAYOUT.surface)];
        const moved = rise.sub(low.sink(shown, raw, length(at) as F));
        const over = max(moved, flood.sub(height.mul(exaggeration)));
        return select(flood.greaterThan(0), over, moved) as F;
      };
      const none = float(0) as F;
      const ownFlood = low ? floodAt(i, j, ownGround as V3).toVar() : none;
      wrappedFlood.assign(vec4(wrapped, ownFlood));
      const ownLift = liftAt(vid, ownGround as V3, own.dir, here(CUT_LAYOUT.shown), 0, ownFlood);
      // The parent's lifts only while the vertex morphs; the same sums as the unlifted heights'.
      const la = float(0).toVar();
      const lb = float(0).toVar();
      If(morphAt.lessThan(1), () => {
        const floodA = low ? floodAt(src.x, src.y, aGround as V3) : none;
        const floodB = low ? floodAt(src.z, src.w, bGround as V3) : none;
        la.assign(liftAt(va, aGround as V3, a.dir, shownAt(va), 1, floodA));
        lb.assign(liftAt(vb, bGround as V3, b.dir, shownAt(vb), 1, floodB));
      });
      const parent = aGround
        .add(a.dir.mul(la))
        .add(bGround.add(b.dir.mul(lb)))
        .mul(0.5);
      return mix(parent, ownGround.add(own.dir.mul(ownLift)), morphAt) as V3;
    },
    up,
    // Sampled inside the triangle: a pixel's center can lie outside it under MSAA, and from "no
    // lake" at one vertex to a level just under the ground at the next, a step past the edge
    // reads as water.
    surface: varying(vec4Of(here, CUT_LAYOUT.surface), `${prefix}Surface`).setInterpolation(
      InterpolationSamplingType.PERSPECTIVE,
      InterpolationSamplingMode.CENTROID,
    ) as unknown as V4,
    canopyEdge: slopeEdge.w as F,
    slope: slopeEdge.xyz as V3,
    normal: normalFan.xyz as V3,
    // The color with the vertex's rock code (one location; WP-2.88).
    color: colorCode.xyz as V3,
    landform: landformS.xyz as V3,
    hollow: upHollow.w as F,
    fan: normalFan.w as F,
    strata: vec2(landformS.w, morphCode.y) as unknown as Node<'vec2'>,
    contact: vec2(morphCode.z, colorCode.w) as unknown as Node<'vec2'>,
    tile: flat(key, 'Tile'),
    morph: morphCode.x as F,
    wrapped: wrappedFlood.xyz as V3,
    flood: wrappedFlood.w as F,
    // Two flat vec4s, not eight scalars: a pipeline has 16 locations between its stages.
    riverStart: rangesA.x as F,
    riverCount: rangesA.y as F,
    riverSpacing: rangesC.z as F,
    roadStart: rangesA.z as F,
    roadCount: rangesA.w as F,
    pathStart: rangesC.x as F,
    pathCount: rangesC.y as F,
    tunnelStart: rangesB.x as F,
    tunnelCount: rangesB.y as F,
    lightStart: rangesB.z as F,
    lightCount: rangesB.w as F,
  };
}

const vec4Of = (here: (k: number) => F, k: number) =>
  vec4(here(k), here(k + 1), here(k + 2), here(k + 3)) as unknown as V4;
