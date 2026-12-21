/**
 * Ground cover near a low camera: the kit of
 *  placed by `worldgen/groundCover.ts`, in a ring around the eye.
 *
 * - **Chunks.** A level-9 tile is cut into COVER_SPLIT² chunks of 32 samples
 *   (about 190 m). A chunk's cells are placed once, on the CPU, when the
 *   chunk comes within reach, and kept while it stays near.
 * - **On the drawn triangle.** Each item sits on the plane of the level-9
 *   mesh triangle under it, interpolated from the mesh's own vertex heights on
 *   its own diagonal (tileMesh.ts), so a 0.4 m tuft neither floats over a facet
 *   nor sinks into it. The item stores that point as a base and a
 *   displacement per unit of exaggeration, so the vertex shader follows the
 *   terrain's exaggeration as the mesh does.
 * - **Masks.** No cover in the sea, lakes or river water (the river index's
 *   stretches), on roads, pads or in towns (the infrastructure's
 *   clearings), or under closed forest (the placement function).
 * - **Color from the ground.** Each item carries the open ground's color at its
 *   cell (the tile vertex color with the land shader's moisture tint); green
 *   parts of plants take it under the model's own light and dark shades, so a
 *   tuft matches its meadow, its desert or its tundra. The season browns them
 *   with the grass, snow hides plants and lies on rocks' tops, rain darkens all.
 * - **Drawing.** One instanced mesh per kind (at most 15 draws). When the eye
 *   has moved or turned far enough, the items within each kind's range and in
 *   front of the camera are copied into the meshes, relative to an anchor at
 *   the eye (float64 first). Items shrink into the ground over the last
 *   30% of their range. Above every kind's range, the layer draws nothing.
 */
import {
  BufferAttribute,
  FrontSide,
  StorageBufferAttribute,
  Group,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  MeshBasicNodeMaterial,
} from 'three/webgpu';
import type { ComputeNode, Node, StorageBufferNode } from 'three/webgpu';
import {
  attribute,
  clamp,
  cos,
  cross,
  dot,
  float,
  Fn,
  If,
  instanceIndex,
  int,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  select,
  sin,
  smoothstep,
  storage,
  uniform,
  varying,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { Color, Vector3 } from 'three/webgpu';
import { placeCameraRelative } from '../../common/cameraRelative';
import { BuildScheduler, layerLease } from '../../common/buildScheduler';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../../core/coords';
import { MAX_TILE_LEVEL, tileForDirection, tileKeyString, TILE_TEXELS } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { earthElevation, LAPSE_RATE } from '../../../world/climate';
import { FARMABLE_BIOMES, srgbToLinear } from '../../common/palette';
import { NO_LAKE } from '../../../world/gpu/tileSynth';
import type { TileData } from '../../../world/gpu/tileSynth';
import {
  COVER_HEIGHT,
  COVER_KINDS,
  coverInCell,
  coverSeed,
  ROCK_KINDS,
  SOLID_KINDS,
} from '../../../world/groundCover';
import type { CoverItem, CoverKind, CoverSite } from '../../../world/groundCover';
import { buildModel } from '../../common/models/builder';
import type { BuiltModel } from '../../common/models/builder';
import { soften } from '../../common/models/softForms';
import { MODEL_SPECS } from '../../common/models/library';
import { habitabilityAt } from '../../common/habitabilityTexture';
import type { ClimateTexture } from '../../common/climateTexture';
import {
  colorFor,
  facetSampler,
  lakeSampler,
  mapSample,
  materialAt,
  organicMaterialAt,
  sampleWarp,
  surfaceSampler,
} from '../../common/terrain/tileMesh';
import type { MeshOptions } from '../../common/terrain/tileMesh';
import { TILE_SEGMENTS } from '../../common/terrain/quadtree';
import { sphereOutsideView } from '../../common/terrain/quadtree';
import type { CullView } from '../../common/terrain/quadtree';
import { WARMEST_PHASE } from '../../common/seasons';
import type { InfraScene } from '../infra/infraScene';
import { RAMP } from '../lighting/planetLighting';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { LandShading } from '../terrain/landShading';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { riverGap, riverStretches, treeDataTile } from '../forest/forestLayer';
import { canopySeed, fieldAt } from '../../../world/canopy';
import { airVelocity } from '../../../world/weather/wind';
import type { WeatherView } from '../../../world/weather/frame';
import type { RiverStretch } from '../forest/forestLayer';
import { coverClass } from '../infra/roadProfile';
import type { CoverClass } from '../infra/roadProfile';
import { canopyLight } from '../forest/canopyPaint';
import { BARK_LOOK, leanedNormal, pixelFootprint, switched } from '../forest/forestPaint';
import { wrapWave } from '../terrain/snowDepth';
import {
  BUSH_CELL,
  BUSH_LIGHT,
  BUSH_LOOK,
  BUSH_ROUND,
  bushTone,
  COVER_LOOK,
  COVER_PLACEMENT,
  COVER_PART,
  coverPartOf,
  mushroomTone,
  PAINT_COVER,
  ROCK_LOOK,
  rockTone,
  ROOTS,
  TUFT_SWAY,
  UPRIGHT,
  woodTone,
} from './coverPaint';
import { CARPET_WATER, groundFacts, groundRootNode, ROOT_INPUTS } from './groundRoots';
import type { FactsTile, RootInput } from './groundRoots';
import { castShadows } from '../lighting/objectShadow';

type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type F = Node<'float'>;

/** Kinds whose green parts take the ground's albedo at their roots (WP-2.54b). */
export const ROOTED_KINDS: ReadonlySet<CoverKind> = new Set(
  COVER_KINDS.filter((k) => !ROCK_KINDS.has(k) && !SOLID_KINDS.has(k)),
);
/** Grass-like kinds lit like the ground (WP-2.54b): all rooted kinds but the bushes. */
const UPRIGHT_KINDS: ReadonlySet<CoverKind> = new Set(
  [...ROOTED_KINDS].filter((k) => k !== 'cover-bush' && k !== 'cover-bush-dry'),
);
/** Bushes lit as clumps (WP-2.54b). */
const BUSH_KINDS: ReadonlySet<CoverKind> = new Set(['cover-bush', 'cover-bush-dry']);
/** Logs, whose axis runs along the model's x (WP-2.54b). */
const LOG_KINDS: ReadonlySet<CoverKind> = new Set(['cover-log-3', 'cover-log-6']);
/** The facts a rooted item carries per its root: color, landform, slope (four floats each). */
export const ROOT_FACTS = 12;
/** The most rooted items drawn with roots at once; beyond it a kind draws its own color. */
export const ROOT_CAP = 32768;
/** How often the roots are evaluated again with the items unchanged (s): wetness, season. */
const ROOT_EVERY = 0.5;

/** How far (mesh quads, about 24 m each) a cell looks for a cliff above it. */
const TALUS_REACH = 2;

/** Chunks: the level-9 tiles, cut COVER_SPLIT ways along each axis. */
export const COVER_TILE_LEVEL = 9;
export const COVER_SPLIT = 8;
/** Floats per item: base (3), displacement per exaggeration (3), up (3), scale, angle, mean T, half-range, color (3). */
export const COVER_FLOATS = 16;

/** Each kind's range (m): full size to 70% of it, gone at it; nothing above it either. */
export const COVER_RANGE: Readonly<Record<CoverKind, number>> = {
  'cover-tuft': 150,
  'cover-tuft-dry': 150,
  'cover-flowers-cream': 140,
  'cover-flowers-yellow': 140,
  'cover-flowers-violet': 140,
  'cover-pebbles': 120,
  'cover-tussock': 220,
  'cover-reeds': 260,
  'cover-bush': 450,
  'cover-bush-dry': 450,
  'cover-boulder-small': 300,
  'cover-boulder': 650,
  'cover-boulder-lichen': 650,
  'cover-slab': 700,
  'cover-boulder-large': 800,
  // The understory (WP-2.54b).
  'cover-fern': 120,
  'cover-fern-tall': 160,
  'cover-stump': 250,
  'cover-log-3': 300,
  'cover-log-6': 350,
  'cover-mushrooms-brown': 45,
  'cover-mushrooms-red': 45,
  'cover-stone': 60,
};

/** How far each plant bends in the wind (1: a grass tuft; rocks do not). */
const STIFFNESS: Partial<Record<CoverKind, number>> = {
  'cover-tuft': 1,
  'cover-tuft-dry': 1,
  'cover-flowers-cream': 0.9,
  'cover-flowers-yellow': 0.9,
  'cover-flowers-violet': 0.9,
  'cover-tussock': 0.8,
  'cover-reeds': 1.1,
  'cover-bush': 0.2,
  'cover-bush-dry': 0.2,
  'cover-fern': 0.5,
  'cover-fern-tall': 0.45,
};

/** Tip lean (fraction of the plant's height) per m/s of wind across it, and its most. */
const LEAN_PER_SPEED = 0.05;
const MAX_LEAN = 0.85;
/** Length (m) of the waves a wind drives across a meadow. */
const WIND_WAVE = 9;

/** What the layer needs from the air each frame. */
export interface CoverAir {
  /** The weather (null: still air). */
  view: WeatherView | null;
  gameTime: number;
  /** Real seconds since the last frame (0 while paused). */
  dt: number;
}

/** Part I's middle grassland shade (linear): green parts of the kit are drawn relative to it. */
const GRASS_REFERENCE = new Color().setHex(0x7a8c4a);

/** How far the shading normal bends toward the vertical (0: the face's own normal). */
const BEND = 0.45;

/** Groups of the kit that take the ground's color (the rest keep their own: flowers, rock). */
const TINTED_GROUPS = new Set(['dark', 'mid', 'light']);

/** What placement needs beyond the tile's data. */
export interface CoverContext {
  /** Climate at a direction: (sea-level °C, half-range K, moisture, valley floor m). */
  climate: (d: Readonly<Vec3d>, out: Float32Array) => Float32Array;
  /**
   * Directions where nothing may stand (towns, pads, roads), widened by `extra` m; with `cover`,
   * a road keeps that class of cover off by its profile (`profileKeepsOff`, WP-2.30).
   */
  clear?: (d: Readonly<Vec3d>, extra?: number, cover?: CoverClass) => boolean;
  /**
   * `clear` for the directions within `reach` m of `center`, with the clearings near it
   * gathered once; used per chunk when given.
   */
  clearNear?: (
    center: Readonly<Vec3d>,
    reach: number,
  ) => (d: Readonly<Vec3d>, extra?: number, cover?: CoverClass) => boolean;
  /** Habitability 0..1: fields on settled, farmable, flat land. */
  habitability?: (d: Readonly<Vec3d>) => number;
  /** River stretches near a level-9 tile. */
  rivers?: (tile: TileKey) => readonly RiverStretch[];
  /** The world's canopy seed, for the fields' boundaries (verges). */
  fieldSeed?: number;
  /** More bushes and the understory (WP-2.54b, `CoverSite.understory`): 0 (absent) the mix before. */
  understory?: number;
}

/** The items of one chunk, by kind, relative to its origin. */
export interface CoverChunk {
  tile: TileKey;
  part: { i: number; j: number };
  origin: Vec3d;
  /** Mean height of its ground (m, before exaggeration), to place its bounds. */
  lift: number;
  lists: Map<CoverKind, Float32Array>;
  /**
   * Per plant item of `lists` (the kinds of `ROOTED_KINDS`), the ground's facts at its cell for
   * its roots (WP-2.54b, `groundRoots.ts`): ROOT_FACTS floats each, the biome's color and the
   * forest's density, the landform, the slope.
   */
  roots: Map<CoverKind, Float32Array>;
  /**
   * Per cell of the chunk (row by row, `span` a side): FIELD_CELL_FIELD inside a field,
   * FIELD_CELL_VERGE on its verge near a boundary, else 0; for the ground metrics (D-135).
   */
  fields: Uint8Array;
}

/** A cell inside a field (farmland at least half, away from the field's boundary). */
export const FIELD_CELL_FIELD = 1;
/** A cell of farmland on a field's verge, near its boundary. */
export const FIELD_CELL_VERGE = 2;

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Places chunk (part.i, part.j) of level-9 tile `t`. Pure: no GPU. `seed` is
 * the world's `coverSeed`.
 */
export function placeCoverChunk(
  t: TileKey,
  part: { i: number; j: number },
  data: TileData,
  opts: MeshOptions,
  seed: number,
  ctx: CoverContext,
): CoverChunk {
  const it = coverPlacer(t, part, data, opts, seed, ctx);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/** Rows of cells `coverPlacer` places between yields. */
const PLACER_ROWS = 1;

/**
 * `placeCoverChunk` a few rows at a time: yields after every PLACER_ROWS rows of
 * cells, so a caller can spread a chunk over frames; returns the chunk.
 */
export function* coverPlacer(
  t: TileKey,
  part: { i: number; j: number },
  data: TileData,
  opts: MeshOptions,
  seed: number,
  ctx: CoverContext,
): Generator<void, CoverChunk, void> {
  const R = opts.radius;
  const size = TILE_TEXELS * (1 << t.level);
  const sampleM = ((Math.PI / 2) * R) / size;
  const span = TILE_TEXELS / COVER_SPLIT;
  const step = TILE_TEXELS / TILE_SEGMENTS;
  const x0 = part.i * span;
  const y0 = part.j * span;
  const dirAt = (sx: number, sy: number, out: Vec3d) =>
    cubeFaceUvToDirection(
      t.face,
      (t.x * TILE_TEXELS + sx) / size,
      (t.y * TILE_TEXELS + sy) / size,
      out,
    );
  const origin = dirAt(x0 + span / 2, y0 + span / 2, new Vec3d()).scale(R);

  // The mesh's vertices over the chunk (the same samples and heights as tileMesh.ts).
  const ground = surfaceSampler(t, t.level, data, opts);
  const moved = sampleWarp(t, opts);
  const lake = lakeSampler(t, data);
  const q0 = Math.floor(x0 / step);
  const r0 = Math.floor(y0 / step);
  const nq = span / step + 1;
  const vh = new Float64Array(nq * nq);
  const vd = new Float64Array(nq * nq * 3);
  const d = new Vec3d();
  for (let b = 0; b < nq; b++) {
    for (let a = 0; a < nq; a++) {
      const sx = (q0 + a) * step;
      const sy = (r0 + b) * step;
      dirAt(sx, sy, d);
      const k = b * nq + a;
      // Displayed height before exaggeration: the sea flat at 0 (cover never stands in water).
      vh[k] = Math.max(0, ground(sx, sy, d));
      vd[k * 3] = d.x;
      vd[k * 3 + 1] = d.y;
      vd[k * 3 + 2] = d.z;
    }
  }
  /** The finest mesh's surface under a direction in this chunk (facetSampler, per finest tile). */
  const facets = new Map<string, (dir: Readonly<Vec3d>) => number>();
  const facetAt = (dir: Readonly<Vec3d>): number => {
    const ft = tileForDirection(dir, MAX_TILE_LEVEL);
    const key = tileKeyString(ft);
    let f = facets.get(key);
    if (!f) facets.set(key, (f = facetSampler(ft, data, opts)));
    return f(dir);
  };
  /** Weights of the three vertices of the drawn triangle under (sx, sy), and their indices. */
  const tri = { k: [0, 0, 0], w: [0, 0, 0] };
  const triangleAt = (sx: number, sy: number) => {
    const fx = sx / step - q0;
    const fy = sy / step - r0;
    const a = Math.min(nq - 2, Math.max(0, Math.floor(fx)));
    const b = Math.min(nq - 2, Math.max(0, Math.floor(fy)));
    const u = fx - a;
    const v = fy - b;
    const k00 = b * nq + a;
    const k10 = k00 + 1;
    const k11 = k00 + nq + 1;
    const k01 = k00 + nq;
    // Split along (i, j)–(i+1, j+1), as buildTileIndex.
    if (u >= v) {
      tri.k = [k00, k10, k11];
      tri.w = [1 - u, u - v, v];
    } else {
      tri.k = [k00, k11, k01];
      tri.w = [1 - v, u, v - u];
    }
    return tri;
  };

  // Cliffs just above: the mesh's quads over the chunk and MARGIN quads round
  // it, each with its steepness and mean height, so a cell below a cliff takes its talus.
  const M = TALUS_REACH;
  const nx = nq + 2 * M;
  const eh = new Float64Array(nx * nx);
  for (let b = 0; b < nx; b++) {
    for (let a = 0; a < nx; a++) {
      const sx = (q0 + a - M) * step;
      const sy = (r0 + b - M) * step;
      eh[b * nx + a] = Math.max(0, ground(sx, sy, dirAt(sx, sy, d)));
    }
  }
  const quadM = step * sampleM;
  const nqx = nx - 1;
  const qSteep = new Float64Array(nqx * nqx);
  const qMean = new Float64Array(nqx * nqx);
  for (let b = 0; b < nqx; b++) {
    for (let a = 0; a < nqx; a++) {
      const h00 = eh[b * nx + a]!;
      const h10 = eh[b * nx + a + 1]!;
      const h01 = eh[(b + 1) * nx + a]!;
      const h11 = eh[(b + 1) * nx + a + 1]!;
      qSteep[b * nqx + a] = Math.hypot(h10 - h00 + h11 - h01, h01 - h00 + h11 - h10) / (2 * quadM);
      qMean[b * nqx + a] = (h00 + h10 + h01 + h11) / 4;
    }
  }
  /** Talus 0..1 at (cx, cy) of height h: steep quads nearby that stand above it. */
  const talusAt = (cx: number, cy: number, h: number): number => {
    const qa = Math.floor(cx / step) - q0 + M;
    const qb = Math.floor(cy / step) - r0 + M;
    let best = 0;
    for (let db = -M; db <= M; db++) {
      for (let da = -M; da <= M; da++) {
        const dist = Math.hypot(da, db);
        if (dist > M + 0.5) continue;
        const a = qa + da;
        const b = qb + db;
        if (a < 0 || b < 0 || a >= nqx || b >= nqx) continue;
        const k = b * nqx + a;
        if (qMean[k]! < h + 2) continue;
        const cliff = smooth(0.7, 1.2, qSteep[k]!) * (1 - dist / (M + 1));
        if (cliff > best) best = cliff;
      }
    }
    return best;
  };

  // The clearings near the chunk, gathered once: a level-6 tile's list holds every road and
  // road segment for about 12 km.
  const half = (span * sampleM) / Math.SQRT2 + 2 * sampleM;
  const clear = ctx.clearNear ? ctx.clearNear(origin.clone().normalize(), half) : ctx.clear;
  const stretches = ctx.rivers?.(t) ?? [];
  /** Distance (m) from unit direction `p` to the nearest river's water, or Infinity. */
  const waterGap = (p: Vec3d): number => riverGap(stretches, p, R);
  const inWater = (p: Vec3d, margin: number): boolean => {
    for (const o of stretches) {
      const ab = o.b.clone().sub(o.a);
      const k = Math.min(1, Math.max(0, p.clone().sub(o.a).dot(ab) / Math.max(ab.dot(ab), 1e-30)));
      if (o.a.clone().addScaled(ab, k).distanceTo(p) * R < o.width / 2 + margin) return true;
    }
    return false;
  };

  const out = new Map<CoverKind, number[]>();
  const rootOut = new Map<CoverKind, number[]>();
  // The ground's facts at a cell, for its plants' roots (WP-2.54b), once a cell.
  const facts = {
    slope: new Float32Array(4),
    color: new Float32Array(4),
    landform: new Float32Array(4),
  };
  const grades = new Map<string, FactsTile['grade']>();
  const factsAt = (dir: Readonly<Vec3d>, h: number, hab: number) => {
    const ft = tileForDirection(dir, MAX_TILE_LEVEL);
    const key = tileKeyString(ft);
    let grade = grades.get(key);
    if (grade === undefined) grades.set(key, (grade = opts.edits?.forTile(ft) ?? null));
    groundFacts(dir, h, { t: ft, dk: data.key, data, grade }, opts, R, hab, facts, 0);
  };
  const fields = new Uint8Array(span * span);
  const climate = new Float32Array(4);
  const items: CoverItem[] = [];
  const p = new Vec3d();
  const cellM = sampleM;
  for (let b = 0; b < span; b++) {
    for (let a = 0; a < span; a++) {
      const sx = x0 + a;
      const sy = y0 + b;
      const cx = sx + 0.5;
      const cy = sy + 0.5;
      dirAt(cx, cy, d);
      // The drawn surface's height here (the triangle's, as the items stand on it).
      const tc = triangleAt(cx, cy);
      const h = tc.w[0]! * vh[tc.k[0]!]! + tc.w[1]! * vh[tc.k[1]!]! + tc.w[2]! * vh[tc.k[2]!]!;
      if (h <= 0) continue;
      const level = lake(cx, cy);
      if (level > NO_LAKE / 2 && level > h) continue;
      // Where the ground came from (layer 0, WP-2.101b): the cover goes with a pushed bank.
      const [mx, my] = moved ? moved(cx, cy) : [cx, cy];
      const [fx, fy] = mapSample(t, data.key, mx, my);
      // The material as the ground draws it: warped below the finest bake (D-245).
      const mat = organicMaterialAt(data, t, sx, sy, fx, fy);
      const cover = mat & 0xff;
      // The forest's density as the trees and the canopy take it: the nearest sample.
      const own = materialAt(data, fx, fy);
      ctx.climate(d, climate);
      const meanT = climate[0]! - earthElevation(h, climate[3]!, opts.reliefScale) * LAPSE_RATE;
      // The drawn triangle's slope: k = [00, 10, 11] below the diagonal, [00, 11, 01] above.
      const tr = triangleAt(cx, cy);
      const [ka, kb, kc] = tr.k as [number, number, number];
      const below = kb === ka + 1;
      const hu = below ? vh[kb]! - vh[ka]! : vh[kb]! - vh[kc]!;
      const hv = below ? vh[kc]! - vh[kb]! : vh[kc]! - vh[ka]!;
      const steep = Math.hypot(hu, hv) / (step * sampleM);
      const hab = ctx.habitability?.(d) ?? 0;
      const farmland =
        smooth(0.25, 0.45, hab) * (FARMABLE_BIOMES.has(cover) ? 1 : 0) * smooth(0.16, 0.08, steep);
      // Verges: near a field's boundary (hedgerows' fields).
      const verge =
        farmland > 0 && ctx.fieldSeed !== undefined
          ? smooth(5, 1.5, fieldAt(d.x * R, d.y * R, d.z * R, ctx.fieldSeed).edge)
          : 0;
      if (farmland >= 0.5)
        fields[b * span + a] = verge >= 0.5 ? FIELD_CELL_VERGE : FIELD_CELL_FIELD;
      // Banks: a few meters from a river's water or above a lake's shore.
      const gap = stretches.length > 0 ? waterGap(d) : Infinity;
      const riverBank = gap > 0 ? smooth(10, 1.5, gap) : 0;
      const lakeBank = level > NO_LAKE / 2 ? smooth(3, 0.3, h - level) : 0;
      const site: CoverSite = {
        cover,
        moisture: climate[2]!,
        meanT,
        steep,
        forest: (own >>> 24) / 255,
        aridity: ((mat >>> 17) & 15) / 15,
        farmland,
        verge,
        bank: Math.max(riverBank, lakeBank),
        talus: steep < 0.6 ? talusAt(cx, cy, h) : 0,
        understory: ctx.understory ?? 0,
      };
      items.length = 0;
      coverInCell(t.x * TILE_TEXELS + sx, t.y * TILE_TEXELS + sy, t.face, seed, site, items);
      if (items.length === 0) continue;
      // Near a clearing or water, test each item; elsewhere the cell is clear.
      const nearClear = clear?.(d, cellM) ?? false;
      const nearWater = stretches.length > 0 && inWater(d, cellM);
      // The open ground's color here, with the land shader's moisture tint (landShading.ts).
      const rgb = colorFor('biome', h, mat, t.level, false, opts.reliefScale);
      const m = Math.min(1, Math.max(0, climate[2]! * 1.6 - 0.2));
      const tint = [1.12 + (0.88 - 1.12) * m, 1.06 + (0.97 - 1.06) * m, 0.9];
      let factsDone = false;
      for (const it of items) {
        const isx = sx + it.u;
        const isy = sy + it.v;
        dirAt(isx, isy, p);
        if (nearClear && clear!(p, 1, coverClass(it.kind))) continue;
        if (nearWater && inWater(p, 1)) continue;
        // On the finest mesh's facets, which the terrain draws near a low camera (WP-2.14c).
        const hp = facetAt(p);
        // Nor on ground under a river's surface beside its channel (D-357), which the terrain
        // draws as water too.
        if (nearWater && CARPET_WATER.rivers && riverGap(stretches, p, R, hp) < 1) continue;
        const bx = p.x * R;
        const by = p.y * R;
        const bz = p.z * R;
        const dx = p.x * hp;
        const dy = p.y * hp;
        const dz = p.z * hp;
        let list = out.get(it.kind);
        if (!list) out.set(it.kind, (list = []));
        list.push(
          bx - origin.x,
          by - origin.y,
          bz - origin.z,
          dx,
          dy,
          dz,
          p.x,
          p.y,
          p.z,
          it.scale,
          it.angle,
          meanT,
          climate[1]!,
          srgbToLinear(rgb[0]) * tint[0]! * it.shade,
          srgbToLinear(rgb[1]) * tint[1]! * it.shade,
          srgbToLinear(rgb[2]) * tint[2]! * it.shade,
        );
        if (ROOTED_KINDS.has(it.kind)) {
          if (!factsDone) {
            factsAt(d, h, hab);
            factsDone = true;
          }
          let roots = rootOut.get(it.kind);
          if (!roots) rootOut.set(it.kind, (roots = []));
          for (const f of [facts.color, facts.landform, facts.slope])
            roots.push(f[0]!, f[1]!, f[2]!, f[3]!);
        }
      }
    }
    if (b % PLACER_ROWS === PLACER_ROWS - 1) yield;
  }
  const lists = new Map<CoverKind, Float32Array>();
  for (const [kind, list] of out) lists.set(kind, Float32Array.from(list));
  const roots = new Map<CoverKind, Float32Array>();
  for (const [kind, list] of rootOut) roots.set(kind, Float32Array.from(list));
  let lift = 0;
  for (const h of vh) lift += h;
  return { tile: t, part, origin, lift: lift / vh.length, lists, roots, fields };
}

/** Floats per vertex of the cover's soft forms: the smooth normal, the soft color (WP-2.55b). */
const SOFT_COVER_FLOATS = 6;

/** A kit model's triangles with its occlusion baked into the color, and a tint weight per vertex. */
export function coverGeometry(model: BuiltModel, rock: boolean) {
  const n = model.triangles * 9;
  const color = new Float32Array(n);
  const tint = new Float32Array(model.triangles * 3);
  // What each vertex is for the paint (WP-2.54b, `COVER_PART`), and the bark's mean height (a
  // log's axis).
  const part = new Float32Array(model.triangles * 3);
  // The soft forms (WP-2.55b), interleaved: per vertex the smooth normal and the soft color with
  // its occlusion. Rock, wood and mushrooms take them; plants and blooms keep their faces (their
  // light comes from the ground's normal and the bushes' own round normal).
  const soft = new Float32Array(model.triangles * 3 * SOFT_COVER_FLOATS);
  let barkY = 0;
  let barkN = 0;
  for (let t = 0; t < model.triangles; t++) {
    const group = model.groupNames[model.group[t]!]!;
    const tinted = !rock && TINTED_GROUPS.has(group);
    const kind = coverPartOf(group, rock);
    const round = kind !== COVER_PART.plant && kind !== COVER_PART.bloom;
    for (let v = 0; v < 3; v++) {
      const ao = model.ao[t * 3 + v]!;
      for (let c = 0; c < 3; c++) color[t * 9 + v * 3 + c] = model.color[t * 9 + v * 3 + c]! * ao;
      const o = (t * 3 + v) * SOFT_COVER_FLOATS;
      for (let c = 0; c < 3; c++) {
        soft[o + c] = round ? model.soft[(t * 3 + v) * 4 + c]! : model.normal[t * 9 + v * 3 + c]!;
        soft[o + 3 + c] = round
          ? model.tint[t * 9 + v * 3 + c]! * model.soft[(t * 3 + v) * 4 + 3]!
          : color[t * 9 + v * 3 + c]!;
      }
      tint[t * 3 + v] = tinted ? 1 : 0;
      part[t * 3 + v] = kind;
      if (group === 'bark') {
        barkY += model.position[t * 9 + v * 3 + 1]!;
        barkN++;
      }
    }
  }
  return {
    position: model.position.slice(),
    normal: model.normal.slice(),
    color,
    soft,
    tint,
    part,
    height: Math.max(1e-3, model.bounds.max[1]),
    axisY: barkN > 0 ? barkY / barkN : 0,
  };
}

interface Chunk extends CoverChunk {
  lastUsed: number;
}

/** The layer re-fills its meshes after the eye moves this far (m) or turns this far (cosine). */
const REFILL_STEP = 6;
const REFILL_TURN = Math.cos(0.2);

export class GroundCoverLayer {
  readonly group = new Group();
  /** Ground cover on. */
  enabled = true;
  /** Scales every kind's range (quality tiers; 1 = laptop). */
  rangeScale = 1;
  /** The world view's shared build budget (WP-2.12a); null: one of its own, `buildBudgetMs`. */
  builds: BuildScheduler | null = null;
  private readonly ownBuilds = new BuildScheduler();
  /** Milliseconds per frame spent placing chunks without a shared budget. */
  buildBudgetMs = 3;
  readonly stats = { chunks: 0, instances: 0, triangles: 0, pending: 0, draws: 0, roots: 0 };

  private readonly chunks = new Map<string, Chunk>();
  /** Chunks being placed, a few rows per frame. */
  private readonly building = new Map<string, Generator<void, CoverChunk, void>>();
  private readonly meshes = new Map<CoverKind, Mesh>();
  private readonly geometries = new Map<CoverKind, ReturnType<typeof coverGeometry>>();
  private readonly material: MeshBasicNodeMaterial;
  /**
   * The roots (WP-2.54b): the rooted items drawn, their inputs as the grass carpet's roots take
   * them (`ROOT_INPUTS`), and the ground's albedo and normal the pass writes for each.
   */
  private readonly roots = {
    inputs: Object.fromEntries(
      ROOT_INPUTS.map((k) => [k, new StorageBufferAttribute(new Float32Array(ROOT_CAP * 4), 4)]),
    ) as Record<RootInput, StorageBufferAttribute>,
    albedo: new StorageBufferAttribute(new Float32Array(ROOT_CAP * 4), 4),
    normal: new StorageBufferAttribute(new Float32Array(ROOT_CAP * 4), 4),
    count: uniform(0, 'uint'),
    /** The anchor relative to the eye (m). */
    offset: uniform(new Vector3()),
    radius: uniform(1e6),
    /** Rooted items filled since the pass last ran, and seconds until it runs again. */
    stale: false,
    every: 0,
  };
  private rootPass: ComputeNode | null = null;
  /** The water rules' version the cover was placed under (D-357). */
  private waterVersion = CARPET_WATER.version;
  private placedVersion = COVER_PLACEMENT.version;
  private frame = 0;
  private lastWorld: unknown = null;
  private seed = 0;
  private dirty = true;
  private readonly anchor = new Vec3d();
  /** The air over the ring (relative to the anchor), as uniforms. */
  private readonly air = {
    time: uniform(0),
    at: uniform(new Vector3()),
    dEast: uniform(new Vector3()),
    dNorth: uniform(new Vector3()),
    east: uniform(new Vector3(1, 0, 0)),
    north: uniform(new Vector3(0, 0, 1)),
    // The tufts' sway (WP-2.79, TUFT_SWAY): the gusts' and the stir's phases, advanced here;
    // the wind's direction across the ground for the whole ring, and the anchor's place along
    // it from the sway's world point, modulo the swell.
    wave: uniform(0),
    swell: uniform(0),
    stir: uniform(0),
    dir: uniform(new Vector3(1, 0, 0)),
    along: uniform(0),
  };
  /** The sway's world point and its smoothed direction (WP-2.79). */
  private readonly swayOrigin = { at: null as Vec3d | null, dir: new Vec3d() };
  private readonly wscratch = [new Vec3d(), new Vec3d(), new Vec3d(), new Vec3d(), new Vec3d()];
  private readonly center = new Vec3d();
  private filledAt: Vec3d | null = null;
  private readonly filledForward = new Vec3d();
  private clearings: CoverContext['clear'];
  private clearNear: CoverContext['clearNear'];
  private habitability: ((d: Readonly<Vec3d>) => number) | undefined;

  constructor(
    private readonly terrain: TerrainRenderer,
    private readonly lighting: PlanetLighting,
    private readonly climate: ClimateTexture,
    private readonly land: LandShading,
  ) {
    for (const kind of COVER_KINDS)
      this.geometries.set(
        kind,
        coverGeometry(buildModel(MODEL_SPECS[kind]!), ROCK_KINDS.has(kind)),
      );
    this.material = this.buildMaterial(lighting);
  }

  private buildMaterial(lighting: PlanetLighting): MeshBasicNodeMaterial {
    const m = new MeshBasicNodeMaterial({ side: FrontSide });
    const land = this.land;
    const base = attribute('iBase', 'vec3');
    const disp = attribute('iDisp', 'vec3');
    const up = normalize(attribute('iUp', 'vec3'));
    const params = attribute('iParams', 'vec4'); // scale, angle, mean T, half-range
    const ground = attribute('iColor', 'vec3');
    const ex = this.terrain.exaggerationUniform;
    const perMesh = (key: string, fallback: number) =>
      uniform(fallback).onObjectUpdate(
        ({ object }) =>
          ((object as Mesh | undefined)?.userData[key] as number | undefined) ?? fallback,
      );
    const range = perMesh('range', 200);
    const plant = perMesh('plant', 1);
    const stiffness = perMesh('stiffness', 0);
    const height = perMesh('height', 0.5);
    // The paint's kinds (WP-2.54b): grass-like plants lit like the ground, bushes as clumps
    // (their center and radii in the model's frame), logs along x (`log` 1) at `axisY`, and the
    // first slot of the kind's roots in the roots' buffers (−1 none).
    const upright = perMesh('upright', 0);
    const bushy = perMesh('bush', 0);
    const bushCenter = perMesh('bushCenterY', 0.3);
    const log = perMesh('log', 0);
    const axisY = perMesh('axisY', 0);
    const rootBase = perMesh('rootBase', -1);
    const air = this.air;

    // The surface temperature today (as the trees' compaction and landShading.ts).
    const hemisphere = clamp(up.y.mul(20), -1, 1);
    const seasonal = cos(land.seasonPhase.sub(WARMEST_PHASE).mul(2 * Math.PI)).mul(hemisphere);
    const temperature = params.z.add(params.w.mul(seasonal)).add(land.temperatureOffset);
    // Plants and stones alike sink under lying snow (the ground's cold threshold, decision
    // 125): boulders on a snowfield looked out of place.
    // The snow line's noise as on the ground (WP-2.80, D-370); the item has no slope here.
    // In a Fn of its own: the noise's lattice hash assigns, and outside a Fn TSL drops the
    // assignments (an unmixed hash; WP-2.80 follow-up).
    const snowT = Fn(() => temperature.add(land.snowLineShift({ up: up as V3 })))();
    const buried = smoothstep(-1, -4, snowT);

    const t0 = normalize(cross(up, vec3(0.0001, 1, 0.0002)));
    const t1 = cross(up, t0);
    const ca = cos(params.y);
    const sa = sin(params.y);
    // A rotation (x × y = z, as the model frame), not a reflection: front faces stay front.
    const ax = t0.mul(ca).add(t1.mul(sa));
    const az = t0.mul(sa).sub(t1.mul(ca));
    const local = attribute('position', 'vec3');
    const foot = base.add(disp.mul(ex));
    const bend = varyingProperty('float', 'vCoverBend');
    const apInscatter = varyingProperty('vec3', 'vCoverInscatter');
    const apTransmittance = varyingProperty('vec3', 'vCoverTransmittance');
    // The paint's inputs (WP-2.54b): the point in the item's own frame (m), how far up the
    // model, the climate's moisture, and the ground's albedo and normal at the root.
    const objectPoint = varyingProperty('vec3', 'vCoverObject');
    const upK = varyingProperty('float', 'vCoverUp');
    const wetV = varyingProperty('float', 'vCoverWet');
    const rootAlbedoV = varyingProperty('vec4', 'vCoverRootAlbedo');
    const rootNormalV = varyingProperty('vec3', 'vCoverRootNormal');
    const rootsIn = {
      albedo: storage(this.roots.albedo, 'vec4', ROOT_CAP).toReadOnly(),
      normal: storage(this.roots.normal, 'vec4', ROOT_CAP).toReadOnly(),
    };
    // A bush half as large again (WP-2.79, D-366): its placed scale times BUSH_LOOK.scale.
    const size = params.x.mul(
      select(bushy.greaterThan(0.5).and(COVER_LOOK.bushes.greaterThan(0.5)), BUSH_LOOK.scale, 1),
    );
    m.positionNode = Fn(() => {
      const rel = modelWorldMatrix.mul(vec4(foot, 1)).xyz;
      const dist = rel.length();
      // Shrink into the ground over the last 30% of the range.
      const k = clamp(range.sub(dist).div(max(range.mul(0.3), 1)), 0, 1);
      const s = size.mul(k.mul(k).mul(k.mul(-2).add(3))).mul(float(1).sub(buried));
      // Wind: the weather's air at the ground, a linear field over the
      // ring, across the ground.
      const wind = air.at
        .add(air.dEast.mul(dot(foot, air.east)))
        .add(air.dNorth.mul(dot(foot, air.north)));
      const breeze = wind.sub(up.mul(dot(wind, up)));
      const breezeSpeed = length(breeze);
      // Gusts roll over a meadow as waves along the wind. Before WP-2.79 their phase was the
      // clock times a speed that changes with the gusts and from plant to plant, so the longer
      // the session the faster and more erratic the sway; `COVER_LOOK.sway` 0 keeps it.
      const waves0 = sin(
        dot(foot, breeze.div(max(breezeSpeed, 1e-3)))
          .div(WIND_WAVE)
          .mul(2 * Math.PI)
          .sub(air.time.mul(breezeSpeed.mul(0.25).add(1.2))),
      )
        .mul(0.25)
        .add(0.75);
      // WP-2.79 (D-367): one direction for the ring, measured from a world point, the phases
      // advanced on the CPU; a wave and a swell three times its length.
      const x = dot(foot, air.dir).add(air.along);
      const W = TUFT_SWAY;
      const waves1 = sin(x.mul((2 * Math.PI) / W.wave).sub(air.wave))
        .mul(W.swing)
        .add(sin(x.mul((2 * Math.PI) / (3 * W.wave)).sub(air.swell)).mul(W.swellSwing))
        .add(W.mean);
      const calm = COVER_LOOK.sway.greaterThan(0.5);
      const waves = select(calm, waves1, waves0);
      const flow = breeze.mul(waves);
      const speed = length(flow);
      const along = flow.div(max(speed, 1e-3));
      const lean = select(
        calm,
        min(speed.mul(W.leanPerSpeed), W.maxLean),
        min(speed.mul(LEAN_PER_SPEED), MAX_LEAN),
      ).mul(stiffness);
      // Each plant flutters at its own phase.
      const flutter0 = sin(air.time.mul(speed.mul(0.3).add(5)).add(params.y.mul(7))).mul(
        min(speed, 15).mul(0.012).add(0.03),
      );
      const flutter1 = sin(air.stir.add(params.y.mul(7))).mul(
        min(speed, 15).mul(W.stir[1]).add(W.stir[0]),
      );
      const flutter = select(calm, flutter1, flutter0).mul(stiffness);
      bend.assign(lean);
      // Bent from the root: the tip moves most, and drops as it leans.
      const tall = height.mul(s);
      const kk = clamp(local.y.div(max(height, 1e-3)), 0, 1);
      const w = kk.mul(kk);
      const sway = along
        .mul(lean.add(flutter).mul(tall).mul(w))
        .sub(up.mul(lean.mul(lean).mul(0.5).mul(tall).mul(w)));
      const p = foot
        .add(ax.mul(local.x).add(up.mul(local.y)).add(az.mul(local.z)).mul(s))
        .add(sway);
      const ap = lighting.atmosphere.aerialPerspective(
        modelWorldMatrix.mul(vec4(p, 1)).xyz as V3,
        3,
      );
      apInscatter.assign(ap.inscatter);
      apTransmittance.assign(ap.transmittance);
      // The paint's inputs: the item's own frame at its full size, so its grain does not move
      // as it shrinks away.
      objectPoint.assign(local.mul(size));
      upK.assign(kk);
      wetV.assign(this.climate.sample(up as V3).z);
      // The ground at the root, from the roots' pass (none for a kind without roots).
      const has = rootBase.greaterThanEqual(0);
      const slot = int(max(rootBase, 0)).add(int(instanceIndex)).toVar();
      const inside = has.and(slot.lessThan(int(ROOT_CAP)));
      const at = select(inside, slot, int(0)) as unknown as Node<'int'>;
      const A = rootsIn.albedo.element(at) as unknown as Node<'vec4'>;
      const N = rootsIn.normal.element(at) as unknown as Node<'vec4'>;
      rootAlbedoV.assign(vec4(A.xyz, A.w.mul(float(inside))));
      rootNormalV.assign(select(inside, N.xyz, up));
      return p;
    })();

    // The soft forms (WP-2.55b): rock, wood and mushrooms shade round, in their soft colors.
    // Picked in the vertex stage, so each costs one varying as before: the cover's shader is at
    // the 16 inter-stage variables WebGPU allows.
    const n0 = varying(
      soften(attribute('normal', 'vec3') as V3, attribute('softNormal', 'vec3') as V3),
    ) as unknown as V3;
    const normal = normalize(ax.mul(n0.x).add(up.mul(n0.y)).add(az.mul(n0.z))) as V3;
    const model = varying(
      soften(attribute('color', 'vec3') as V3, attribute('softColor', 'vec3') as V3),
    ) as unknown as V3;
    const tint = attribute('tint', 'float');
    const part = attribute('part', 'float');
    // Green parts take the ground's brightness and half its hue, under the model's own
    // shading: a tuft matches its meadow and pales on dry ground, but stays a plant on gray
    // alpine or desert ground instead of turning that gray.
    const reference = vec3(GRASS_REFERENCE.r, GRASS_REFERENCE.g, GRASS_REFERENCE.b);
    const luma = (c: V3) => dot(c, vec3(0.2126, 0.7152, 0.0722));
    const full = ground.div(reference);
    const brightness = luma(ground as V3).div(luma(reference as V3));
    const ratio = clamp(mix(vec3(brightness), full, 0.5), 0.5, 1.8);
    const own = mix(model, model.mul(ratio), tint) as V3;
    m.colorNode = Fn(() => {
      // The materials' textures (WP-2.54b, coverPaint.ts): rock, wood and mushrooms, in the
      // item's own frame, faded to the mean by the pixel's footprint.
      const footprint = pixelFootprint(length(positionWorld) as F).toVar();
      const p = objectPoint as V3;
      const tone = vec3(1).toVar();
      const overColor = vec3(0).toVar();
      const overShare = float(0).toVar();
      const isRock = part.greaterThan(0.5).and(part.lessThan(1.5));
      If(
        PAINT_COVER.rocks
          .greaterThan(0.5)
          .and(isRock)
          .and(footprint.lessThan(ROCK_LOOK.mottleFade[1])),
        () => {
          const r = rockTone(
            p,
            n0 as V3,
            footprint as F,
            wetV as F,
            temperature as F,
            dot(normal, up) as F,
            soften(float(1) as F, float(0) as F),
          );
          tone.assign(r.tone);
          overColor.assign(r.over);
          overShare.assign(r.share);
        },
      );
      const isWood = part.greaterThan(1.5).and(part.lessThan(3.5));
      If(
        PAINT_COVER.wood
          .greaterThan(0.5)
          .and(isWood)
          .and(footprint.lessThan(BARK_LOOK.patchFade[1])),
        () => {
          // A log's axis along x at `axisY`: the bark's frame takes y along the trunk.
          const q = mix(p, vec3(p.y.sub(axisY), p.x, p.z), log) as V3;
          tone.assign(woodTone(q, float(part.greaterThan(2.5)) as F, footprint as F));
        },
      );
      const isMushroom = part.greaterThan(3.5).and(part.lessThan(5.5));
      If(PAINT_COVER.wood.greaterThan(0.5).and(isMushroom), () => {
        tone.assign(mushroomTone(p, float(part.lessThan(4.5)) as F, footprint as F));
      });
      const textured = mix(own.mul(tone), overColor, overShare) as V3;
      let albedo = switched(max(PAINT_COVER.rocks, PAINT_COVER.wood) as F, textured, own) as V3;
      // Grass laid flat by a rotor shows its paler side.
      albedo = albedo.mul(smoothstep(0.35, 0.8, bend).mul(tint).mul(0.35).add(1)) as V3;
      // The season browns them as it browns the grass around them (landShading.ts): by how
      // green the ground is, so a tuft never turns where its meadow does not.
      const green = clamp(ground.y.sub(max(ground.x, ground.z)).mul(12), 0, 1);
      const autumn = smoothstep(12, 4, temperature).mul(green).mul(0.8).mul(tint);
      albedo = mix(albedo, land.autumnColor, autumn) as V3;
      albedo = land.wet(albedo);
      // Snow on rocks' upward faces where it lies.
      const snow = smoothstep(-1, -4, snowT)
        .mul(float(1).sub(plant))
        .mul(smoothstep(0.3, 0.7, dot(normal, up)));
      albedo = mix(albedo, land.snowColor, snow) as V3;
      // The roots (WP-2.54b): the green parts take the ground's albedo at the root, a little
      // darker, and turn to their own color toward the tip (a bush only at its foot).
      const reach = mix(float(ROOTS.reach), float(ROOTS.bushReach), bushy);
      const climb = clamp(upK.div(reach), 0, 1);
      const rootShare = float(1)
        .sub(smoothstep(0, 1, climb))
        .mul(tint)
        .mul(rootAlbedoV.w);
      const rooted = mix(
        albedo,
        rootAlbedoV.xyz.mul(mix(float(ROOTS.shade), float(1), climb)),
        rootShare,
      ) as V3;
      albedo = switched(PAINT_COVER.roots, rooted, albedo);
      // Light the ground throws back onto faces that lean away from the sky: without it the
      // shaded sides of rocks and blades went black (Part I: shadows deep, never black).
      const groundLight = lighting.shadeDiffuse(
        ground as unknown as V3,
        up as V3,
        positionWorld as V3,
      );
      // Faces are lit through a normal bent halfway to the vertical: each face keeps its own
      // shade, but sides turned from the sun read as shaded rock or grass, not as holes.
      const bent = normalize(normal.add(up.mul(BEND))) as V3;
      // Grass-like plants (WP-2.54b) lit through the ground's normal under the ground's ramp,
      // as the ground they grow from.
      const upOn = PAINT_COVER.up.mul(upright).mul(select(tint.greaterThan(0.5), 1, 0.6));
      const groundNormal = normalize(rootNormalV) as V3;
      const litNormal = switched(
        PAINT_COVER.up,
        normalize(mix(bent, groundNormal, upOn.mul(UPRIGHT))) as V3,
        bent,
      );
      const bounceNormal = switched(PAINT_COVER.up, mix(normal, litNormal, upright) as V3, normal);
      const bounce = albedo.mul(groundLight).mul(float(1).sub(dot(bounceNormal, up)).mul(0.5));
      // The painted ramp (WP-2.51): plants take the bushes' wide one, rocks the boulders'.
      const byKind = (k: 'wrap' | 'soft' | 'shadow') =>
        mix(float(RAMP.boulder[k]), float(RAMP.bush[k]), plant) as Node<'float'>;
      const byUp = (k: 'wrap' | 'soft' | 'shadow') =>
        switched(
          PAINT_COVER.up,
          mix(byKind(k), float(RAMP.ground[k]), upOn.mul(UPRIGHT)) as F,
          byKind(k),
        );
      const ramp = { wrap: byUp('wrap'), soft: byUp('soft'), shadow: byUp('shadow') };
      const lit = lighting
        .shadeDiffuse(albedo, litNormal, positionWorld as V3, undefined, ramp)
        .add(bounce)
        .toVar();
      // Wood (WP-2.54b, D-355) under the forest's trunk row and its trunk fill, as the near
      // trees' trunks: the kit's dark bark browns otherwise went black on a side from the sun.
      If(PAINT_COVER.wood.greaterThan(0.5).and(isWood), () => {
        const at = lighting.at(positionWorld as V3, bent);
        lit.assign(
          canopyLight(
            lighting,
            albedo,
            bent,
            positionWorld as V3,
            at,
            normalize(positionWorld.negate()) as V3,
            0,
            0,
            0,
          ).add(bounce),
        );
      });
      // Bushes (WP-2.54b) as soft clumps: a normal round the bush's center, leaf clusters at
      // its scale, the forest's crown row and its rim against a low sun.
      If(PAINT_COVER.bushes.greaterThan(0.5).and(bushy.greaterThan(0.5)), () => {
        const leaf = bushTone(p, footprint as F, BUSH_CELL);
        const round = objectPoint.sub(vec3(0, bushCenter.mul(size), 0));
        const sphere = normalize(ax.mul(round.x).add(up.mul(round.y)).add(az.mul(round.z)));
        const soft = normalize(mix(normal, sphere, BUSH_ROUND)) as V3;
        const clumped = leanedNormal(
          soft,
          leaf.lean.mul(BUSH_LIGHT.lean) as V3,
          ax as V3,
          up as V3,
          az as V3,
        );
        // A bush keeps more of its kit's green than a tuft does (`own` takes half the ground's
        // hue), at the ground's brightness, so it reads as a shrub and not a mound of hay.
        // WP-2.79 (D-366): more of the kit's green, less lift and a shade toward the forest
        // crowns' value (`COVER_LOOK.bushes` 0 the look before).
        const kitGreen = model.mul(clamp(brightness, 0.5, 1.8));
        const darker = COVER_LOOK.bushes.greaterThan(0.5);
        const green = select(darker, float(BUSH_LOOK.green), float(BUSH_LIGHT.green));
        const lift = select(darker, float(BUSH_LOOK.lift), float(BUSH_LIGHT.lift));
        const shade = select(darker, vec3(...BUSH_LOOK.shade), vec3(1, 1, 1));
        const base = mix(albedo, mix(albedo, kitGreen, green), tint) as V3;
        const leafy = base
          .mul(mix(float(1), mix(float(1), leaf.tone, BUSH_LIGHT.contrast).mul(lift), tint))
          .mul(mix(vec3(1, 1, 1), shade, tint)) as V3;
        const at = lighting.at(positionWorld as V3, clumped);
        lit.assign(
          canopyLight(
            lighting,
            leafy,
            clumped,
            positionWorld as V3,
            at,
            normalize(positionWorld.negate()) as V3,
            BUSH_LIGHT.fill,
            leaf.s,
            1,
          ).add(leafy.mul(groundLight).mul(float(1).sub(dot(clumped, up)).mul(0.5))),
        );
      });
      return lighting.applyAerial(lit as V3, apInscatter as V3, apTransmittance as V3);
    })();
    return m;
  }

  /** The infrastructure the cover keeps off (towns, pads, roads) and the fields. */
  setInfrastructure(scene: InfraScene | null): void {
    this.clearings = scene
      ? (d, extra = 0, cover) => scene.isClear(d, false, extra, cover)
      : undefined;
    this.clearNear = scene ? (c, reach) => scene.clearTester(c, reach) : undefined;
    this.habitability = scene
      ? (d) => habitabilityAt(scene.habitability, scene.habitabilityResolution, d)
      : undefined;
    this.clear();
  }

  /**
   * The roots' pass (WP-2.54b): per rooted item drawn, the ground's albedo and normal as the
   * terrain's fragment there shades it (`groundRoots.ts`, as the grass carpet's roots).
   */
  private rootKernel(lighting: PlanetLighting): ComputeNode {
    const r = this.roots;
    const inputs = Object.fromEntries(
      ROOT_INPUTS.map((k) => [
        k,
        storage(r.inputs[k], 'vec4', ROOT_CAP).toReadOnly() as unknown as StorageBufferNode<'vec4'>,
      ]),
    ) as Record<RootInput, StorageBufferNode<'vec4'>>;
    const outAlbedo = storage(r.albedo, 'vec4', ROOT_CAP);
    const outNormal = storage(r.normal, 'vec4', ROOT_CAP);
    return Fn(() => {
      const k = instanceIndex;
      If(k.lessThan(r.count), () => {
        const g = groundRootNode(
          this.terrain,
          lighting,
          (name) => inputs[name].element(k) as unknown as V4,
          r.offset as unknown as V3,
          r.radius as unknown as F,
        );
        outAlbedo.element(k).assign(vec4(g.albedo, 1));
        outNormal.element(k).assign(vec4(g.normal, 0));
      });
    })().compute(ROOT_CAP, [64]);
  }

  /** Builds and draws the cover around `eye`. Call once per frame after the terrain. */
  update(
    eye: Readonly<Vec3d>,
    heightAboveGround: number,
    view?: CullView,
    airNow?: CoverAir,
    renderer?: { compute(node: ComputeNode): unknown },
  ): void {
    this.frame++;
    const world = this.terrain.currentWorld;
    const opts = this.terrain.meshOptions();
    // More bushes and the understory switched (WP-2.54b): placed again.
    if (
      this.placedVersion !== COVER_PLACEMENT.version ||
      this.waterVersion !== CARPET_WATER.version
    ) {
      this.placedVersion = COVER_PLACEMENT.version;
      this.waterVersion = CARPET_WATER.version;
      this.clear();
    }
    if (world !== this.lastWorld) {
      this.clear();
      this.lastWorld = world;
      this.seed = world ? coverSeed(world.seed) : 0;
    }
    const ranges = COVER_KINDS.map((k) => COVER_RANGE[k] * this.rangeScale);
    const reachAll = Math.max(...ranges.filter((r) => r > heightAboveGround), 0);
    const show =
      this.enabled && world !== null && opts !== null && opts.mode === 'biome' && reachAll > 0;
    this.group.visible = show;
    if (!show) return;

    // Chunks within reach of the eye's ground point.
    const R = opts.radius;
    const chunkM = ((Math.PI / 2) * R) / (1 << COVER_TILE_LEVEL) / COVER_SPLIT;
    const reach = Math.sqrt(Math.max(0, reachAll ** 2 - heightAboveGround ** 2)) + chunkM;
    const radial = eye.clone().normalize();
    const east = new Vec3d(0, 1, 0).cross(radial);
    if (east.length() < 1e-6) east.set(1, 0, 0);
    east.normalize();
    const north = radial.clone().cross(east);
    const wanted = new Map<string, { tile: TileKey; part: { i: number; j: number } }>();
    const sstep = chunkM / 2;
    const n = Math.ceil(reach / sstep);
    const d = new Vec3d();
    const size = 1 << COVER_TILE_LEVEL;
    for (let j = -n; j <= n; j++) {
      for (let i = -n; i <= n; i++) {
        if ((i * i + j * j) * sstep * sstep > reach * reach) continue;
        d.copy(radial)
          .addScaled(east, (i * sstep) / R)
          .addScaled(north, (j * sstep) / R)
          .normalize();
        const k = tileForDirection(d, COVER_TILE_LEVEL);
        const uv = directionToCubeFace(d);
        const part = {
          i: Math.min(COVER_SPLIT - 1, Math.floor((uv.u * size - k.x) * COVER_SPLIT)),
          j: Math.min(COVER_SPLIT - 1, Math.floor((uv.v * size - k.y) * COVER_SPLIT)),
        };
        wanted.set(`${tileKeyString(k)}/${part.i}/${part.j}`, { tile: k, part });
      }
    }

    // Place missing chunks, nearest first, within the budget.
    const centerOf = (k: TileKey, part: { i: number; j: number }) =>
      cubeFaceUvToDirection(
        k.face,
        (k.x + (part.i + 0.5) / COVER_SPLIT) / size,
        (k.y + (part.j + 0.5) / COVER_SPLIT) / size,
      );
    const missing = [...wanted.entries()]
      .filter(([s]) => !this.chunks.has(s))
      .map(([s, w]) => ({ s, ...w, dist: centerOf(w.tile, w.part).distanceTo(radial) }))
      .sort((a, b) => a.dist - b.dist);
    const ctx: CoverContext = {
      climate: (dir, out) => this.climate.sampleAt(dir, out),
      clear: this.clearings,
      clearNear: this.clearNear,
      habitability: this.habitability,
      rivers: world.rivers ? (k) => riverStretches(world.rivers!, k, R) : undefined,
      fieldSeed: canopySeed(world.seed),
      understory: COVER_PLACEMENT.more,
    };
    const lease = layerLease(this.builds, this.ownBuilds, this.buildBudgetMs, 'cover');
    let pending = 0;
    let built = 0;
    for (const w of missing) {
      const data = this.terrain.dataTile(treeDataTile(w.tile));
      if (!data) this.terrain.requestDataTile(treeDataTile(w.tile), 1);
      let done = false;
      while (data && lease.next()) {
        let it = this.building.get(w.s);
        if (!it)
          this.building.set(w.s, (it = coverPlacer(w.tile, w.part, data, opts, this.seed, ctx)));
        const r = it.next();
        if (r.done) {
          this.building.delete(w.s);
          this.chunks.set(w.s, { ...r.value, lastUsed: this.frame });
          built++;
          done = true;
          break;
        }
      }
      if (!done) pending++;
    }
    lease.close();
    if (built > 0) this.dirty = true;
    // Chunks no longer wanted stop placing.
    for (const s of this.building.keys()) if (!wanted.has(s)) this.building.delete(s);
    this.stats.pending = pending;
    for (const [s, c] of this.chunks) {
      if (wanted.has(s)) c.lastUsed = this.frame;
      else if (this.frame - c.lastUsed > 120) this.chunks.delete(s);
    }

    // Re-fill the meshes when the eye has moved or turned far enough, or chunks arrived.
    const forward = view ? new Vec3d(view.forward.x, view.forward.y, view.forward.z) : null;
    const moved = !this.filledAt || this.filledAt.distanceTo(eye) > REFILL_STEP;
    const turned = forward !== null && forward.dot(this.filledForward) < REFILL_TURN;
    if (this.dirty || moved || turned) this.fill(eye, ranges, view, forward);
    this.updateAir(eye, heightAboveGround, R, airNow);
    // The roots' pass: after a fill, and now and then for the wetness and the season.
    const r = this.roots;
    r.every -= airNow?.dt ?? 0;
    const offset = this.anchor.clone().sub(eye);
    r.offset.value.set(offset.x, offset.y, offset.z);
    r.radius.value = R;
    if (renderer && PAINT_COVER.roots.value > 0.5 && (r.stale || r.every <= 0)) {
      r.stale = false;
      r.every = ROOT_EVERY;
      if (r.count.value > 0) {
        this.rootPass ??= this.rootKernel(this.lighting);
        void renderer.compute(this.rootPass);
      }
    }
    let draws = 0;
    for (const mesh of this.meshes.values()) {
      if (!mesh.visible) continue;
      draws++;
      placeCameraRelative(mesh, this.anchor, eye);
    }
    this.stats.chunks = this.chunks.size;
    this.stats.draws = draws;
  }

  /**
   * The air's uniforms for this frame: the weather's wind and gusts at the ground
   * under the eye and 50 m east, west, north and south of it (a linear field over the
   * ring), relative to the anchor.
   */
  private updateAir(eye: Readonly<Vec3d>, aboveGround: number, R: number, a?: CoverAir): void {
    const u = this.air;
    u.time.value += a?.dt ?? 0;
    const up = this.wscratch[0]!.copy(eye).normalize();
    const east = this.wscratch[1]!.set(0, 1, 0).cross(up);
    if (east.length() < 1e-6) east.set(1, 0, 0);
    east.normalize();
    const north = this.wscratch[2]!.copy(up).cross(east);
    u.east.value.set(east.x, east.y, east.z);
    u.north.value.set(north.x, north.y, north.z);
    const groundR = eye.length() - Math.max(0, aboveGround);
    const at = (de: number, dn: number, out: Vec3d) => {
      const p = this.wscratch[3]!.copy(up)
        .addScaled(east, de / R)
        .addScaled(north, dn / R)
        .normalize()
        .scale(groundR);
      return airVelocity(a?.view ?? null, p, R, a?.gameTime ?? 0, 0.5, out);
    };
    const w0 = at(0, 0, this.wscratch[4]!);
    u.at.value.set(w0.x, w0.y, w0.z);
    this.advanceSway(w0, up, a?.dt ?? 0);
    const STEP = 50;
    const e1 = at(STEP, 0, new Vec3d());
    const e0 = at(-STEP, 0, new Vec3d());
    const n1 = at(0, STEP, new Vec3d());
    const n0 = at(0, -STEP, new Vec3d());
    u.dEast.value.set(
      (e1.x - e0.x) / (2 * STEP),
      (e1.y - e0.y) / (2 * STEP),
      (e1.z - e0.z) / (2 * STEP),
    );
    u.dNorth.value.set(
      (n1.x - n0.x) / (2 * STEP),
      (n1.y - n0.y) / (2 * STEP),
      (n1.z - n0.z) / (2 * STEP),
    );
    // The field is linear about the eye's ground point; the shader measures from the anchor.
    const ox = this.anchor.x - eye.x;
    const oy = this.anchor.y - eye.y;
    const oz = this.anchor.z - eye.z;
    const de = ox * east.x + oy * east.y + oz * east.z;
    const dn = ox * north.x + oy * north.y + oz * north.z;
    u.at.value.addScaledVector(u.dEast.value, de).addScaledVector(u.dNorth.value, dn);
  }

  /**
   * The tufts' sway (WP-2.79, D-367): the gusts' and the stir's phases advanced by `dt` at the
   * wind's speed across the ground at the eye (`wind`), so a change of wind changes their speed
   * and never jumps them; the wind's direction there smoothed over TUFT_SWAY.turn seconds; the
   * anchor's place along it from a world point near the eye (reset 1 km away), so the waves stay
   * put in the world as the ring is filled again round a new anchor.
   */
  private advanceSway(wind: Readonly<Vec3d>, up: Readonly<Vec3d>, dt: number): void {
    const u = this.air;
    const W = TUFT_SWAY;
    const across = new Vec3d().copy(wind).addScaled(up, -wind.dot(up));
    const speed = across.length();
    const o = this.swayOrigin;
    // The direction, smoothed and kept across the ground; still air keeps the last one.
    if (o.dir.length() < 0.5) o.dir.copy(speed > 1e-3 ? across : this.wscratch[1]!);
    if (speed > 1e-3) {
      const k = dt > 0 ? 1 - Math.exp(-dt / W.turn) : 0;
      o.dir.scale(1 - k).addScaled(across, k / speed);
    }
    o.dir.addScaled(up, -o.dir.dot(up));
    if (o.dir.length() < 1e-6) o.dir.copy(this.wscratch[1]!);
    o.dir.normalize();
    u.dir.value.set(o.dir.x, o.dir.y, o.dir.z);
    const c = W.waveSpeed[0] * speed + W.waveSpeed[1];
    const turn = 2 * Math.PI;
    u.wave.value = (u.wave.value + (dt * turn * c) / W.wave) % turn;
    u.swell.value = (u.swell.value + (dt * turn * 0.7 * c) / (3 * W.wave)) % turn;
    u.stir.value = (u.stir.value + dt * W.stirRate) % turn;
    // The world point: kept while the anchor is within 1 km of it (the direction's turn with
    // the eye's up then moves the waves by under a meter).
    if (!o.at || o.at.distanceTo(this.anchor) > 1000) o.at = this.anchor.clone();
    const swell = 3 * W.wave;
    const along = this.anchor.clone().sub(o.at).dot(o.dir);
    u.along.value = ((along % swell) + swell) % swell;
  }

  /** Copies the items within range and in view into the meshes, relative to an anchor at the eye. */
  private fill(
    eye: Readonly<Vec3d>,
    ranges: number[],
    view?: CullView,
    forward?: Vec3d | null,
  ): void {
    this.dirty = false;
    this.filledAt = (this.filledAt ?? new Vec3d()).copy(eye);
    if (forward) this.filledForward.copy(forward);
    this.anchor.copy(eye);
    const ex = this.terrain.exaggerationUniform.value;
    // The view cone, widened by a margin, for items more than a few meters away.
    const halfDiag = view
      ? Math.atan(Math.tan(view.fovY / 2) * Math.hypot(1, view.aspect)) + 0.15
      : Math.PI;
    const coneCos = Math.cos(Math.min(Math.PI, halfDiag));
    let instances = 0;
    let triangles = 0;
    // The rooted items' slots in the roots' buffers (WP-2.54b), kind after kind.
    const roots = this.roots;
    const rooting = PAINT_COVER.roots.value > 0.5;
    let slots = 0;
    COVER_KINDS.forEach((kind, ki) => {
      const range = ranges[ki]! + REFILL_STEP;
      const r2 = range * range;
      const lists: { chunk: Chunk; data: Float32Array; roots?: Float32Array }[] = [];
      let capacity = 0;
      for (const c of this.chunks.values()) {
        const data = c.lists.get(kind);
        if (!data) continue;
        // Chunks wholly out of range or out of view are skipped: a sphere round the chunk's
        // ground, wide enough for its relief.
        const center = this.center.copy(c.origin).scale(1 + (c.lift * ex) / c.origin.length());
        const chunkRadius = 160 + 60 * ex;
        if (center.distanceTo(eye) - chunkRadius > range) continue;
        if (view && sphereOutsideView(center, chunkRadius, view)) continue;
        lists.push({ chunk: c, data, roots: c.roots.get(kind) });
        capacity += data.length / COVER_FLOATS;
      }
      const mesh = this.meshFor(kind, capacity);
      if (!mesh) return;
      const g = mesh.geometry as InstancedBufferGeometry;
      const buffer = mesh.userData.buffer as InstancedInterleavedBuffer;
      const a = buffer.array as Float32Array;
      let count = 0;
      // This kind's roots from `slots` on, if they all fit.
      const rooted = rooting && ROOTED_KINDS.has(kind) && slots + capacity <= ROOT_CAP;
      mesh.userData.rootBase = rooted ? slots : -1;
      const ri = roots.inputs;
      const rp = ri.pos.array as Float32Array;
      const ru = ri.up.array as Float32Array;
      const rc = ri.color.array as Float32Array;
      const rl = ri.landform.array as Float32Array;
      const rs = ri.slope.array as Float32Array;
      const rw = ri.wrapped.array as Float32Array;
      for (const { chunk, data, roots: facts } of lists) {
        const ox = chunk.origin.x - eye.x;
        const oy = chunk.origin.y - eye.y;
        const oz = chunk.origin.z - eye.z;
        const items = data.length / COVER_FLOATS;
        for (let i = 0; i < items; i++) {
          const o = i * COVER_FLOATS;
          const px = ox + data[o]! + data[o + 3]! * ex;
          const py = oy + data[o + 1]! + data[o + 4]! * ex;
          const pz = oz + data[o + 2]! + data[o + 5]! * ex;
          const dist2 = px * px + py * py + pz * pz;
          if (dist2 > r2) continue;
          if (forward && dist2 > 100) {
            const dist = Math.sqrt(dist2);
            if ((px * forward.x + py * forward.y + pz * forward.z) / dist < coneCos) continue;
          }
          // The same layout, the base relative to the anchor (the eye) instead of the chunk.
          const w = count * COVER_FLOATS;
          a.set(data.subarray(o, o + COVER_FLOATS), w);
          a[w] = ox + data[o]!;
          a[w + 1] = oy + data[o + 1]!;
          a[w + 2] = oz + data[o + 2]!;
          if (rooted && facts) {
            // The root's inputs: its place relative to the anchor and raw height, its up, the
            // cell's facts, its place modulo the paint's wave.
            const k = (slots + count) * 4;
            const ux = data[o + 6]!;
            const uy = data[o + 7]!;
            const uz = data[o + 8]!;
            const raw = Math.hypot(data[o + 3]!, data[o + 4]!, data[o + 5]!);
            rp.set([px, py, pz, raw], k);
            ru.set([ux, uy, uz, 1], k);
            const f = i * ROOT_FACTS;
            rc.set(facts.subarray(f, f + 4), k);
            rl.set(facts.subarray(f + 4, f + 8), k);
            rs.set(facts.subarray(f + 8, f + 12), k);
            rw.set([wrapWave(eye.x + px), wrapWave(eye.y + py), wrapWave(eye.z + pz), 0], k);
          }
          count++;
        }
      }
      if (rooted) slots += count;
      g.instanceCount = count;
      buffer.clearUpdateRanges();
      if (count > 0) {
        buffer.addUpdateRange(0, count * COVER_FLOATS);
        buffer.needsUpdate = true;
      }
      mesh.userData.range = ranges[ki]!;
      mesh.visible = count > 0;
      instances += count;
      triangles += count * (mesh.userData.triangles as number);
    });
    this.stats.instances = instances;
    this.stats.triangles = triangles;
    this.stats.roots = slots;
    roots.count.value = slots;
    if (slots > 0) {
      for (const name of ROOT_INPUTS) {
        const attr = roots.inputs[name];
        attr.clearUpdateRanges();
        attr.addUpdateRange(0, slots * 4);
        attr.needsUpdate = true;
      }
      roots.stale = true;
    }
  }

  /**
   * Calls `fn` for each placed item whose base lies within `reach` m of `point` (planet-centered,
   * m): an id (its chunk, kind and index), its kind, its base (planet-centered, m) and its height
   * (m, the kind's height times its scale). For the benchmark's passing rate (P-022, WP-2.29);
   * it reads the placed chunks and changes nothing.
   */
  forEachItemNear(
    point: Readonly<Vec3d>,
    reach: number,
    fn: (id: string, kind: CoverKind, base: Readonly<Vec3d>, height: number) => void,
  ): void {
    const ex = this.terrain.exaggerationUniform.value;
    const base = new Vec3d();
    const at = point.clone().normalize();
    for (const [key, c] of this.chunks) {
      // Chunks out of reach along the ground: their centers more than a chunk's radius away.
      const r = c.origin.length();
      if (Math.acos(Math.min(1, c.origin.dot(at) / r)) * r > reach + 160) continue;
      for (const [kind, data] of c.lists) {
        for (let i = 0, n = data.length / COVER_FLOATS; i < n; i++) {
          const o = i * COVER_FLOATS;
          base.set(
            c.origin.x + data[o]! + data[o + 3]! * ex,
            c.origin.y + data[o + 1]! + data[o + 4]! * ex,
            c.origin.z + data[o + 2]! + data[o + 5]! * ex,
          );
          if (base.distanceTo(point) <= reach)
            fn(`${key}:${kind}:${i}`, kind, base, COVER_HEIGHT[kind] * data[o + 9]!);
        }
      }
    }
  }

  /**
   * The field cell under unit direction `d` as placement sampled it: FIELD_CELL_FIELD inside
   * a field, FIELD_CELL_VERGE on a field's verge, 0 elsewhere; null where no chunk is placed.
   * The ground metrics exempt fields by it (D-135).
   */
  fieldAt(d: Readonly<Vec3d>): number | null {
    const k = tileForDirection(d, COVER_TILE_LEVEL);
    const uv = directionToCubeFace(d);
    const n = TILE_TEXELS * (1 << COVER_TILE_LEVEL);
    const span = TILE_TEXELS / COVER_SPLIT;
    const inTile = (x: number) => Math.min(TILE_TEXELS - 1e-6, Math.max(0, x));
    const sx = inTile(uv.u * n - k.x * TILE_TEXELS);
    const sy = inTile(uv.v * n - k.y * TILE_TEXELS);
    const i = Math.floor(sx / span);
    const j = Math.floor(sy / span);
    const c = this.chunks.get(`${tileKeyString(k)}/${i}/${j}`);
    if (!c) return null;
    return c.fields[(Math.floor(sy) - j * span) * span + (Math.floor(sx) - i * span)] ?? 0;
  }

  /** The kind's mesh, with room for at least `capacity` items (null for none). */
  private meshFor(kind: CoverKind, capacity: number): Mesh | null {
    let mesh = this.meshes.get(kind) ?? null;
    if (capacity === 0) {
      if (mesh) mesh.visible = false;
      return null;
    }
    const have = mesh ? (mesh.userData.capacity as number) : 0;
    if (mesh && have >= capacity) return mesh;
    // Grow by doubling: a new geometry (attributes cannot be resized in place).
    const cap = Math.max(256, 2 ** Math.ceil(Math.log2(capacity)));
    const geo = this.geometries.get(kind)!;
    const g = new InstancedBufferGeometry();
    g.setAttribute('position', new BufferAttribute(geo.position, 3));
    g.setAttribute('normal', new BufferAttribute(geo.normal, 3));
    g.setAttribute('color', new BufferAttribute(geo.color, 3));
    // The soft forms (WP-2.55b) in one buffer (WebGPU allows eight vertex buffers).
    const soft = new InterleavedBuffer(geo.soft, SOFT_COVER_FLOATS);
    g.setAttribute('softNormal', new InterleavedBufferAttribute(soft, 3, 0));
    g.setAttribute('softColor', new InterleavedBufferAttribute(soft, 3, 3));
    g.setAttribute('tint', new BufferAttribute(geo.tint, 1));
    g.setAttribute('part', new BufferAttribute(geo.part, 1));
    // One interleaved buffer for the items (WebGPU allows only eight vertex buffers).
    const buffer = new InstancedInterleavedBuffer(
      new Float32Array(cap * COVER_FLOATS),
      COVER_FLOATS,
    );
    g.setAttribute('iBase', new InterleavedBufferAttribute(buffer, 3, 0));
    g.setAttribute('iDisp', new InterleavedBufferAttribute(buffer, 3, 3));
    g.setAttribute('iUp', new InterleavedBufferAttribute(buffer, 3, 6));
    g.setAttribute('iParams', new InterleavedBufferAttribute(buffer, 4, 9));
    g.setAttribute('iColor', new InterleavedBufferAttribute(buffer, 3, 13));
    g.instanceCount = 0;
    if (mesh) {
      mesh.geometry.dispose();
      mesh.geometry = g;
    } else {
      mesh = new Mesh(g, this.material);
      mesh.frustumCulled = false;
      mesh.userData.plant = ROCK_KINDS.has(kind) || SOLID_KINDS.has(kind) ? 0 : 1;
      mesh.userData.upright = UPRIGHT_KINDS.has(kind) ? 1 : 0;
      mesh.userData.bush = BUSH_KINDS.has(kind) ? 1 : 0;
      // A bush's center: a third of its height up (its lumps are domes on the ground).
      mesh.userData.bushCenterY = geo.height * 0.3;
      // Stones, logs, stumps and bushes cast the objects' shadow (WP-2.78); blades do not.
      if (mesh.userData.plant === 0 || mesh.userData.bush === 1) castShadows(mesh, 'cover');
      mesh.userData.log = LOG_KINDS.has(kind) ? 1 : 0;
      mesh.userData.axisY = geo.axisY;
      mesh.userData.stiffness = STIFFNESS[kind] ?? 0;
      mesh.userData.height = geo.height;
      mesh.userData.triangles = geo.position.length / 9;
      this.group.add(mesh);
      this.meshes.set(kind, mesh);
    }
    mesh.userData.capacity = cap;
    mesh.userData.buffer = buffer;
    return mesh;
  }

  /** Drops every chunk (world or infrastructure change). */
  clear(): void {
    this.chunks.clear();
    this.building.clear();
    this.dirty = true;
    for (const m of this.meshes.values()) m.visible = false;
  }

  /**
   * Lets go of every chunk and of the kinds' meshes and their instance buffers (WP-2.138, a
   * layer switched off); the meshes are made again as chunks need them.
   */
  release(): void {
    this.clear();
    for (const m of this.meshes.values()) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.meshes.clear();
  }

  dispose(): void {
    for (const m of this.meshes.values()) m.geometry.dispose();
    this.meshes.clear();
    this.chunks.clear();
    this.material.dispose();
  }
}
