/**
 * CPU construction of terrain tile meshes. Pure TypeScript, float64 until
 * the final write into float32 attributes.
 *
 * - Grid: (TILE_SEGMENTS + 1)² vertices, one every 4 samples, plus a skirt
 *   along each edge that hangs below the surface to hide cracks between
 *   tiles of different levels.
 * - Positions are relative to a float64 tile origin (the tile center on the
 *   sphere). The renderer places the mesh at origin − eye.
 * - Heights: tiles up to the finest baked level read their own TileData.
 *   Deeper tiles read the level-MAX_BAKED_LEVEL ancestor (Catmull-Rom, `dataHeight`) and add
 *   render detail noise, a pure function of direction like the bake, so
 *   neighbors still agree.
 * - The sea is drawn flat at sea level; land is exaggerated. `height` holds
 *   the raw height (negative at sea) and the shader clamps it, so the
 *   fragment stage gets an interpolated water depth and a coastline finer
 *   than the vertex grid.
 * - Geomorphing (CDLOD-style): `positionParent` holds the parent's surface
 *   under each vertex: the parent's own heights at even vertices, and the
 *   midpoint of the parent's edge or diagonal at odd ones. The shader blends
 *   from it to `position` with the tile's morph factor.
 * - Normals come from height differences one sample apart, using the tile's
 *   border, so they agree across tile edges.
 * - Edits (pads; corridors): when the options carry
 *   TerrainEdits, heights, the morph target and the normals all come from the
 *   edited surface.
 */
import type { ZoneShift } from '../zoneLook';
import { seamDirection } from './cutGrid';
import { CUBE_FACES, cubeFaceUvToDirection, directionToCubeFace } from '../../../core/coords';
import type { CubeFaceUv } from '../../../core/coords';
import type { Noise3 } from '../../../core/noise';
import { tileNumberOf } from '../../../core/tileNumber';
import {
  parentTile,
  tileKey,
  tileSampleDirection,
  MAX_TILE_LEVEL,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import { Biome, TileCover } from '../../../world/biomes';
import type { TileData } from '../../../world/gpu/tileSynth';
import { capSpill } from '../../../world/gpu/tilePages';
import {
  decodeStrata,
  encodeStrata,
  MAX_BAKED_LEVEL,
  NO_LAKE,
  STRATA_INTRUSION,
} from '../../../world/gpu/tileSynth';
import { bedSlopeAt } from '../../../world/geology/layeredRock';
import {
  dataGradient,
  dataHeight,
  detailOctaves,
  renderDetailBands,
  sampledHeight,
  formLook,
  smallRelief,
} from '../../../world/tileSurface';
import { FAN_PAINT, FINE_STAMPS } from '../../../world/fineStamps';
import type { StampSample } from '../../../world/fineStamps';
import { GROUND_HOLLOW, hollowAt } from '../../../world/groundHollow';
import { CHANNEL_SECTION } from '../../../world/water/channelSection';
import { fineHigh } from '../../../world/fineRelief';
import type { BandSample, FineRelief } from '../../../world/fineRelief';
import type { DetailBands } from '../../../world/tileSurface';
import { BIOME_COLORS, FARMABLE_BIOMES, HEIGHT_RAMP, hsl, ramp, srgbToLinear } from '../palette';
import type { Rgb } from '../palette';
import type { TerrainEdits } from '../../../world/edits';
import { organicSample, WARP_DATA_LEVEL } from './organicEdge';
import { TILE_SEGMENTS, vertexSpacing } from './quadtree';
import { GROUND_PROFILE } from '../../../profiles/ground';

export const TILE_VIEW_MODES = ['biome', 'height', 'level', 'borders', 'forest'] as const;
export type TileViewMode = (typeof TILE_VIEW_MODES)[number];

const V = TILE_SEGMENTS + 1;
const GRID_VERTICES = V * V;
const SKIRT_VERTICES = 4 * V;
export const TILE_VERTEX_COUNT = GRID_VERTICES + SKIRT_VERTICES;
const STEP = TILE_TEXELS / TILE_SEGMENTS;

/**
 * Vertex data of one tile. Exaggeration is applied in the vertex shader, so
 * changing it needs no rebuild; `displacedPosition` below is the same
 * formula on the CPU:
 *   own    = base + up · max(height + max(water, 0), 0) · exaggeration
 *   parent = parentBase + parentDisp · exaggeration
 *   position = mix(parent, own, morph)
 *   normal   = normalize(up − slope · exaggeration)
 */
export interface TileMeshData {
  tile: TileKey;
  /** Tile center on the sphere (m, planet-centered, float64). */
  origin: Vec3d;
  /** Point on the sphere (skirts: below it), relative to the origin. */
  base: Float32Array;
  /** Unit radial direction. */
  up: Float32Array;
  /** Raw surface height (m, negative under the sea); the displayed height is max(0, h). */
  height: Float32Array;
  /**
   * Signed lake depth (m): lake level − height, positive under a lake,
   * negative on dry ground near one, −LAKE_DRY far from any lake. Lakes are
   * displayed flat at their level; the shader's shoreline is the zero
   * crossing.
   */
  water: Float32Array;
  /**
   * Signed distance to the coastline estimate (m): −h / |∇h|, positive at sea,
   * negative on land, clamped to ±SHORE_CLAMP. Interpolates smoothly, unlike
   * screen-derivative estimates (coastal foam).
   */
  shore: Float32Array;
  /** Morph target: the parent's surface, as base + displacement (before exaggeration). */
  parentBase: Float32Array;
  parentDisp: Float32Array;
  /** Surface gradient of the displayed height (before exaggeration), a tangent vector. */
  slope: Float32Array;
  /**
   * At even vertices the parent's `slope` less the own, by what the two levels draw of the
   * gullies and fans (WP-2.15a); 0 elsewhere (`CUT_SLOPE_GAP`).
   */
  slopeGap: Float32Array;
  /** Linear RGB albedo: open ground on land, seabed under the sea (or a debug-mode color). */
  color: Float32Array;
  /** Forest density 0..1 in the biome view, 0 in debug views; the shader draws the canopy. */
  forest: Float32Array;
  /**
   * The least forest density at the vertex and its eight grid neighbors:
   * the canopy shell rises on it, so its slope lies a cell inside the forest's edge.
   */
  forestInner: Float32Array;
  /**
   * Landform masks per vertex, three each: aridity and glaciation, 0..1,
   * and 1 where the biome is farmable, 0 elsewhere and in debug views.
   */
  landform: Float32Array;
  /** Per vertex how far it lies in a hollow, −1 to 1, and its parent's (groundHollow.ts). */
  hollow: Float32Array;
  /** Per vertex the talus fans' share of the ground, 0 to 1, and its parent's (fineStamps.ts). */
  fan: Float32Array;
  /** Per vertex the unit of its wall's column a fan there is of (`Fan.rock`). */
  fanUnit: Uint8Array;
  /**
   * The strata word per vertex (tileSynth.ts, `encodeStrata`; WP-2.74): the stratigraphic
   * coordinate at the drawn surface (`strataAt`) and the nearest sample's rock code.
   */
  strata: Uint32Array;
  /**
   * Displayed height before exaggeration (m): the sea flat at 0, a lake at its level. With
   * `parentShown`, the parent's displayed height at even vertices (0 at odd ones), what the
   * shared grid's shader makes positions from (cutGrid.ts).
   */
  shown: Float32Array;
  parentShown: Float32Array;
  /**
   * The smooth normals (WP-2.42, D-226), unit and before exaggeration, three each: the drawn
   * surface's (the data, the render detail and the edits, by central differences a tile sample
   * apart), and at even vertices the parent surface's (two samples apart; the own one at odd
   * vertices), which the shared grid's shader morphs between as it does the heights.
   */
  normal: Float32Array;
  parentNormal: Float32Array;
  /** Displayed height range before exaggeration (m), of this tile and of the parent surface it morphs to. */
  minHeight: number;
  maxHeight: number;
}

/** Vertex `v`'s displaced position relative to the origin, as the shader computes it. */
export function displacedPosition(
  m: TileMeshData,
  v: number,
  exaggeration: number,
  morph = 1,
  out = new Vec3d(),
): Vec3d {
  const k = v * 3;
  const h = Math.max(0, m.height[v]! + Math.max(0, m.water[v]!)) * exaggeration;
  const ox = m.base[k]! + m.up[k]! * h;
  const oy = m.base[k + 1]! + m.up[k + 1]! * h;
  const oz = m.base[k + 2]! + m.up[k + 2]! * h;
  const px = m.parentBase[k]! + m.parentDisp[k]! * exaggeration;
  const py = m.parentBase[k + 1]! + m.parentDisp[k + 1]! * exaggeration;
  const pz = m.parentBase[k + 2]! + m.parentDisp[k + 2]! * exaggeration;
  return out.set(px + (ox - px) * morph, py + (oy - py) * morph, pz + (oz - pz) * morph);
}

export interface MeshSources {
  /** Data of the tile itself (levels ≤ MAX_BAKED_LEVEL) or of its ancestor at MAX_BAKED_LEVEL. */
  data: TileData;
  /** Data of the parent tile, for levels 0..MAX_BAKED_LEVEL (the morph target). */
  parentData: TileData | null;
}

export interface MeshOptions {
  radius: number;
  reliefScale: number;
  mode: TileViewMode;
  /** Render detail noise below the finest baked level (seeded per world). */
  detail: Noise3;
  /**
   * The fine relief by kind of ground (world/fineRelief.ts, WP-2.145), on the levels from
   * `FINE_RELIEF.minLevel` down; none when absent (the map, the layer off, the settle pass).
   */
  fineRelief?: FineRelief | null;
  /** Terrain edits (pads, corridors); none when absent. */
  edits?: TerrainEdits | null;
  /**
   * `shore` also measures lake shores: where a lake is nearer than
   * the sea, the distance to its shoreline, positive on the lake. Marsh pools (marsh
   * off the global lake's cells) keep the sea's distance. Off for the world map, whose coastal lines read `shore`.
   */
  lakeShore?: boolean;
  /**
   * Clearings in the forest (roads, towns, pads), widened by `extra` m: vertices in
   * one count as unforested for the canopy shell's edge density.
   */
  canopyClear?: ((d: Readonly<Vec3d>, extra: number) => boolean) | null;
  /** The zones' palette shift on land; none when absent. */
  zoneShift?: ZoneShift | null;
  /** The record's bed slopes for the strata (`strataAt`); level beds when absent. */
  bedSlopes?: BedSlopes | null;
  /**
   * The forest's placement lattices (m): the crown spacing sets the trunks' density, the
   * open spacing the open land's. The forest layer's defaults apply when absent
   * (`CROWN_SPACING`, `OPEN_SPACING`); the app's forest control tunes these live
   * (WP-2.107, D-558).
   */
  crownSpacing?: number;
  openSpacing?: number;
  /**
   * The lift of the finest level's dry vertices (m, displayed height before exaggeration) that
   * the terrain's vertex stage adds there: the open field's ridge-and-furrow (WP-2.64a,
   * `FurlongTable.liftAt`). `facetSampler` adds it, so the walker and the cover stand on it.
   */
  finestLift?: ((d: Readonly<Vec3d>) => number) | null;
}

/**
 * Shared index buffer: grid triangles split along (i, j)–(i+1, j+1), plus skirts. Every grid
 * triangle winds counterclockwise seen from outside (every cube face's u × v points out), and
 * every skirt triangle comes in both windings, so the terrain draws single-sided.
 */
export function buildTileIndex(): Uint32Array {
  const idx: number[] = [];
  const g = (i: number, j: number) => j * V + i;
  for (let j = 0; j < TILE_SEGMENTS; j++) {
    for (let i = 0; i < TILE_SEGMENTS; i++) {
      const a = g(i, j);
      const b = g(i + 1, j);
      const c = g(i + 1, j + 1);
      const d = g(i, j + 1);
      idx.push(a, b, c, a, c, d);
    }
  }
  // Skirts: edge e runs along edgeVertex(e, k); skirt vertex = GRID_VERTICES + e·V + k.
  for (let e = 0; e < 4; e++) {
    for (let k = 0; k < TILE_SEGMENTS; k++) {
      const a = edgeVertex(e, k);
      const b = edgeVertex(e, k + 1);
      const sa = GRID_VERTICES + e * V + k;
      const sb = sa + 1;
      // Both windings: a crack can show a skirt from either side, and the terrain draws
      // single-sided.
      idx.push(a, sa, b, b, sa, sb, a, b, sa, b, sb, sa);
    }
  }
  return Uint32Array.from(idx);
}

/** Grid vertex k (0..TILE_SEGMENTS) along edge e: 0 = bottom (j = 0), 1 = top, 2 = left, 3 = right. */
function edgeVertex(e: number, k: number): number {
  switch (e) {
    case 0:
      return k;
    case 1:
      return TILE_SEGMENTS * V + k;
    case 2:
      return k * V;
    default:
      return k * V + TILE_SEGMENTS;
  }
}

/** The data's height at fractional sample coordinates: the world's (`tileSurface.ts`), shared. */
export { dataHeight };

/** Signed lake depth stored for vertices with no lake nearby (m). */
export const LAKE_DRY = 50;

/**
 * Lake level at fractional sample coordinates: the highest level among the
 * four surrounding samples (levels are flat per lake), or NO_LAKE — capped at the lowest of
 * the four samples' own shown surfaces plus `LAKE_SPILL` (WP-2.135, D-753), so no sample's
 * level spreads as a perched sheet over a neighbor's lower ground.
 */
function lakeLevel(data: TileData, fx: number, fy: number): number {
  const lo = -TILE_BORDER;
  const hi = TILE_TEXELS + TILE_BORDER;
  const x0 = Math.min(hi - 1, Math.max(lo, Math.floor(fx)));
  const y0 = Math.min(hi - 1, Math.max(lo, Math.floor(fy)));
  return capSpill(data, (y0 + TILE_BORDER) * TILE_STRIDE + x0 + TILE_BORDER);
}

/** Displayed height before exaggeration: the sea flat at 0, lakes flat at their level. */
const displayHeight = (h: number, level: number) => Math.max(0, h, level);

/** The material word of the data sample nearest (fx, fy), in the data tile's sample space. */
export function materialAt(data: TileData, fx: number, fy: number): number {
  const x = Math.min(TILE_TEXELS, Math.max(0, Math.round(fx)));
  const y = Math.min(TILE_TEXELS, Math.max(0, Math.round(fy)));
  return data.material[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]!;
}

/**
 * The forest density byte of a packed material word, decoded as the WGSL kernels decode it
 * (`density`, `densityOf` and the mesh kernel's forest): one float32 multiply by the
 * reciprocal of 255, rounded once. A true division `b / 255` differs by an ULP from the
 * compiled `b / 255.0`, which the backends take as a multiply by the rounded reciprocal, so
 * both sides take the multiply and agree bit for bit (D-431).
 */
export const INV_255 = Math.fround(1 / 255);
export function densityByte(m: number): number {
  return Math.fround((m >>> 24) * INV_255);
}

/**
 * The forest density at fractional data coordinates (fx, fy), bilinear between the four samples
 * round it (clamped into the border): the trees' density and the vertices', so the ground's
 * canopy under them follows the trees' contour, not the samples' squares (D-300).
 */
export function forestDensityAt(data: TileData, fx: number, fy: number): number {
  const lo = -TILE_BORDER;
  const hi = TILE_TEXELS + TILE_BORDER;
  const x = Math.min(hi, Math.max(lo, fx));
  const y = Math.min(hi, Math.max(lo, fy));
  const x0 = Math.min(hi - 1, Math.floor(x));
  const y0 = Math.min(hi - 1, Math.floor(y));
  const tx = x - x0;
  const ty = y - y0;
  const m = data.material;
  const i = (y0 + TILE_BORDER) * TILE_STRIDE + x0 + TILE_BORDER;
  const f = (k: number) => densityByte(m[k]!);
  return (
    (f(i) * (1 - tx) + f(i + 1) * tx) * (1 - ty) +
    (f(i + TILE_STRIDE) * (1 - tx) + f(i + TILE_STRIDE + 1) * tx) * ty
  );
}

/** What `strataAt` needs of the record: `bedSlopeTable` and the planet's radius. */
export interface BedSlopes {
  table: Float32Array;
  radius: number;
}

const strataDir = new Vec3d();
const strataStep = new Vec3d();
const strataTan = new Vec3d();

/**
 * The bed plane's change (m) per data sample along x and y at (fx, fy) of `data`, for domain `k`.
 */
function bedGradient(
  data: TileData,
  fx: number,
  fy: number,
  k: number,
  bed: BedSlopes,
): [number, number] {
  const d = tileSampleDirection(data.key, fx, fy, strataDir);
  const out: [number, number] = [0, 0];
  for (let a = 0; a < 2; a++) {
    const e = tileSampleDirection(
      data.key,
      fx + (a === 0 ? 1 : 0),
      fy + (a === 1 ? 1 : 0),
      strataStep,
    );
    strataTan.copy(e).sub(d);
    const m = strataTan.length() * bed.radius;
    strataTan.normalize();
    out[a] = bedSlopeAt(bed.table, k, d, strataTan, bed.radius) * m;
  }
  return out;
}

/**
 * The strata word at fractional data coordinates (fx, fy) for ground drawn at height `h` (WP-2.74,
 * D-436). The bands are surfaces of constant height over the bed plane, so a vertex's s is read
 * by that height, not by place: each sample j of the 4 × 4 round the point stands τⱼ over the bed
 * plane through the vertex's ground (its height over the vertex's, less the bed plane's rise
 * there, from the domain's dip and folds, `bedSlopeAt`); each of the four samples round the point
 * interpolates s at τ = 0 between the samples of its 3 × 3 that bracket it (or from the nearest
 * at a slope of one where none does), and the four blend bilinearly, so the value is continuous.
 * Where the layered rock's remap steepens a riser between samples, s follows the beds through it
 * rather than the samples' squares. Samples of another rock code than the point's
 * (`strataCodeAt`) are left out. Without `bed` (no record) the bed plane is taken level. The detail kernel's `strataAt` is
 * its twin. 0 without strata or where the point's code is none.
 */
export function strataAt(
  data: TileData,
  fx: number,
  fy: number,
  h: number,
  bed: BedSlopes | null = null,
): number {
  const st = data.strata;
  if (!st) return 0;
  const lo = -TILE_BORDER;
  const hi = TILE_TEXELS + TILE_BORDER;
  const x = Math.min(hi, Math.max(lo, fx));
  const y = Math.min(hi, Math.max(lo, fy));
  const x0 = Math.min(hi - 1, Math.floor(x));
  const y0 = Math.min(hi - 1, Math.floor(y));
  const tx = x - x0;
  const ty = y - y0;
  const near = strataCodeAt(st, x0, y0, tx, ty);
  if (near === 0) return 0;
  const [gx, gy] = bed && near < STRATA_INTRUSION ? bedGradient(data, x, y, near - 1, bed) : [0, 0];
  // The 4 × 4 samples from (x0 − 1, y0 − 1): τ and s, NaN where the code differs.
  const tau = new Float64Array(16);
  const sv = new Float64Array(16);
  for (let b = 0; b < 4; b++)
    for (let a = 0; a < 4; a++) {
      const ix = Math.min(hi, Math.max(lo, x0 - 1 + a));
      const iy = Math.min(hi, Math.max(lo, y0 - 1 + b));
      const k = (iy + TILE_BORDER) * TILE_STRIDE + ix + TILE_BORDER;
      const dc = decodeStrata(st[k]!);
      const q = b * 4 + a;
      if (dc.code !== near) {
        tau[q] = NaN;
        continue;
      }
      tau[q] = Math.fround(data.height[k]!) - h - (gx * (ix - x) + gy * (iy - y));
      sv[q] = dc.s;
    }
  let sum = 0;
  let wsum = 0;
  for (let c = 0; c < 4; c++) {
    const ca = 1 + (c % 2);
    const cb = 1 + (c >> 1);
    const w = (c % 2 === 1 ? tx : 1 - tx) * (c >> 1 === 1 ? ty : 1 - ty);
    if (w <= 0 || Number.isNaN(tau[cb * 4 + ca]!)) continue;
    sum += w * bracketS(tau, sv, ca, cb);
    wsum += w;
  }
  // A corner with a weight holds the code (its weights sum to a quarter at least), so wsum > 0.
  return encodeStrata(sum / wsum, near);
}

/**
 * The rock code at a point of the data, in square (x0, y0) at (tx, ty) within it (WP-2.88, D-450):
 * of the four samples round it, the code whose bilinear weights sum highest (the first on a tie),
 * so where two codes meet the line between them runs through the samples' squares, not along
 * their edges as the nearest sample's code did. The detail kernel's `strataNear` is its twin.
 */
export function strataCodeAt(
  st: Uint32Array,
  x0: number,
  y0: number,
  tx: number,
  ty: number,
): number {
  const code = [0, 0, 0, 0];
  const w = [(1 - tx) * (1 - ty), tx * (1 - ty), (1 - tx) * ty, tx * ty].map(Math.fround);
  for (let c = 0; c < 4; c++)
    code[c] = decodeStrata(
      st[(y0 + (c >> 1) + TILE_BORDER) * TILE_STRIDE + x0 + (c % 2) + TILE_BORDER]!,
    ).code;
  for (let c = 1; c < 4; c++)
    for (let b = 0; b < c; b++)
      if (code[b] === code[c]) {
        w[b] = Math.fround(w[b]! + w[c]!);
        w[c] = -1;
        break;
      }
  let best = 0;
  for (let c = 1; c < 4; c++) if (w[c]! > w[best]!) best = c;
  return code[best]!;
}

/** The strata word of the sample nearest (fx, fy), 0 where it has no rock code (the mesh kernel's). */
function sampleStrata(data: TileData, fx: number, fy: number): number {
  const w =
    data.strata?.[
      (Math.min(TILE_TEXELS, Math.max(0, Math.round(fy))) + TILE_BORDER) * TILE_STRIDE +
        Math.min(TILE_TEXELS, Math.max(0, Math.round(fx))) +
        TILE_BORDER
    ] ?? 0;
  return decodeStrata(w).code === 0 ? 0 : w;
}

/** s at τ = 0 over the 3 × 3 round (ca, cb) of the 4 × 4 (see `strataAt`). */
function bracketS(tau: Float64Array, sv: Float64Array, ca: number, cb: number): number {
  let below = -Infinity;
  let sBelow = 0;
  let above = Infinity;
  let sAbove = 0;
  for (let b = cb - 1; b <= cb + 1; b++)
    for (let a = ca - 1; a <= ca + 1; a++) {
      const q = b * 4 + a;
      const t = tau[q]!;
      if (Number.isNaN(t)) continue;
      if (t <= 0 && t > below) {
        below = t;
        sBelow = sv[q]!;
      }
      if (t >= 0 && t < above) {
        above = t;
        sAbove = sv[q]!;
      }
    }
  if (below === -Infinity) return sAbove - above;
  if (above === Infinity) return sBelow - below;
  if (above - below < 1e-6) return sBelow;
  return sBelow + ((sAbove - sBelow) * -below) / (above - below);
}

/**
 * The material a vertex of tile `t` at its sample (sx, sy) takes from `data` at data coordinates
 * (fx, fy): the nearest sample's, warped below the finest bake so cover edges wander through the
 * samples' squares (organicEdge.ts, D-245); the forest's density is bilinear (`forestDensityAt`).
 */
export function organicMaterialAt(
  data: TileData,
  t: TileKey,
  sx: number,
  sy: number,
  fx: number,
  fy: number,
): number {
  if (t.level <= WARP_DATA_LEVEL) return materialAt(data, fx, fy);
  const [x, y] = organicSample(
    t.face,
    t.level,
    t.x * TILE_TEXELS + sx,
    t.y * TILE_TEXELS + sy,
    fx,
    fy,
  );
  const cx = Math.min(TILE_TEXELS + TILE_BORDER, Math.max(-TILE_BORDER, x));
  const cy = Math.min(TILE_TEXELS + TILE_BORDER, Math.max(-TILE_BORDER, y));
  return data.material[(cy + TILE_BORDER) * TILE_STRIDE + cx + TILE_BORDER]!;
}

/** Map sample coordinates of tile `t` into the sample space of its ancestor/descendant `d`. */
export function mapSample(t: TileKey, d: TileKey, sx: number, sy: number): [number, number] {
  // Global sample index at t's level, rescaled to d's level, relative to d.
  const scale = 2 ** (d.level - t.level);
  return [
    (t.x * TILE_TEXELS + sx) * scale - d.x * TILE_TEXELS,
    (t.y * TILE_TEXELS + sy) * scale - d.y * TILE_TEXELS,
  ];
}

/**
 * The render detail's finest octaves (D-175): a level adds the octaves its vertex spacing can
 * draw (wavelengths of at least two spacings) up to `finestLevel`; the levels below it refine
 * that level's surface without new relief, which WP-2.15's micro-relief brings by terrain type.
 * 9 (24 m) as before WP-2.14; 12 adds octaves down to 6.25 m. Read when a world is set.
 */
export const RENDER_DETAIL = { finestLevel: GROUND_PROFILE.budgets.renderDetailLevel };

/** Render-detail octaves for a level below the finest bake (wavelengths ≥ 2 vertex spacings). */
export function renderDetailOctaves(level: number, radius: number): number[] {
  const floor = 2 * vertexSpacing(Math.min(level, RENDER_DETAIL.finestLevel), radius);
  return level > MAX_BAKED_LEVEL ? detailOctaves(floor) : [];
}

/** Lake level of `src` at tile `t`'s sample coordinates. */
export function lakeSampler(t: TileKey, src: TileData): (sx: number, sy: number) => number {
  const [ox, oy] = mapSample(t, src.key, 0, 0);
  const scale = 2 ** (src.key.level - t.level);
  return (sx, sy) => lakeLevel(src, ox + sx * scale, oy + sy * scale);
}

/** Layer 0's move at a tile sample (`tileWarp`): the data's step in tile samples and the moved direction. */
export interface SampleWarp {
  dx: number;
  dy: number;
  dir: Vec3d;
}

/**
 * Layer 0 of the edit stack at tile `t`'s samples (P-043, WP-2.101a, D-645): at sample (sx, sy)
 * of direction `dir`, the move `m` of the deformation records that reach the tile (the drawn
 * ground there is the unedited ground at `dir·R + m`), as a step in the tile's sample
 * coordinates and the moved direction; null where no record reaches the tile. The step is the
 * face projection's linear term at the sample — `Δw = |(1, wu, wv)|·(m·U − w·(m·N)) / R` of the
 * face's tangent coordinate `w = tan(π/4·s)`, then `Δs = Δw / (π/4·(1 + w²))` and half a face
 * edge of samples per unit of `s` — the arithmetic of the detail kernel's `warpAt`, whose
 * remainder is the second-order term, under a millimeter for a move of `DEFORM.maxMove`.
 */
export function tileWarp(
  t: TileKey,
  opts: MeshOptions,
): ((sx: number, sy: number, dir: Readonly<Vec3d>, out: SampleWarp) => SampleWarp) | null {
  const move = opts.edits?.warpFor(t) ?? null;
  if (!move) return null;
  const R = opts.radius;
  const ns = TILE_TEXELS * (1 << t.level);
  const f = CUBE_FACES[t.face]!;
  const X = new Vec3d();
  const m = new Vec3d();
  const QP = Math.PI / 4;
  return (sx, sy, dir, out) => {
    move(X.copy(dir).scale(R), m);
    if (m.x === 0 && m.y === 0 && m.z === 0) {
      out.dx = 0;
      out.dy = 0;
      out.dir.copy(dir);
      return out;
    }
    const wu = Math.tan((QP * (2 * (t.x * TILE_TEXELS + sx) - ns)) / ns);
    const wv = Math.tan((QP * (2 * (t.y * TILE_TEXELS + sy) - ns)) / ns);
    const len = Math.hypot(1, wu, wv);
    const mn = m.dot(f.normal);
    const k = 0.5 * ns;
    out.dx = ((len * (m.dot(f.uAxis) - wu * mn)) / R / (QP * (1 + wu * wu))) * k;
    out.dy = ((len * (m.dot(f.vAxis) - wv * mn)) / R / (QP * (1 + wv * wv))) * k;
    out.dir.copy(X).add(m).normalize();
    return out;
  };
}

/**
 * Layer 0 for the readers that sample a tile's data themselves (the trees, the ground cover;
 * WP-2.101b, D-646): tile `t`'s sample (sx, sy) moved to where its ground came from, in `t`'s
 * sample coordinates (`tileWarp`'s step at the sample's direction); null where no record reaches
 * the tile, so an undeformed tile pays nothing.
 */
export function sampleWarp(
  t: TileKey,
  opts: MeshOptions,
): ((sx: number, sy: number) => readonly [number, number]) | null {
  const warp = tileWarp(t, opts);
  if (!warp) return null;
  const size = TILE_TEXELS * (1 << t.level);
  const dir = new Vec3d();
  const w: SampleWarp = { dx: 0, dy: 0, dir: new Vec3d() };
  return (sx, sy) => {
    cubeFaceUvToDirection(
      t.face,
      (t.x * TILE_TEXELS + sx) / size,
      (t.y * TILE_TEXELS + sy) / size,
      dir,
    );
    warp(sx, sy, dir, w);
    return [sx + w.dx, sy + w.dy];
  };
}

/**
 * Surface height (physical m) of `level`'s surface at tile `t`'s sample coordinates; with
 * `relief`, the render detail's amplitude given rather than taken at the point (the smooth
 * normal's stencil takes it at its vertex, as the detail kernel does; WP-2.42). `relief(sx, sy)`
 * is the amplitude's input at a point: the data's rise over a data sample, 0 on the sea.
 */
export function surfaceSampler(
  t: TileKey,
  level: number,
  src: TileData,
  opts: MeshOptions,
): SurfaceSampler {
  const [ox, oy] = mapSample(t, src.key, 0, 0);
  const scale = 2 ** (src.key.level - t.level);
  const lambdas = renderDetailOctaves(level, opts.radius);
  const R = opts.radius;
  // The big forms as this level's mesh draws them; the relief they leave is the tile's own.
  const mesh = vertexSpacing(level, R);
  const ownMesh = vertexSpacing(t.level, R);
  // A parent coarser than the channels' sections draws none of them, nor the operators finer than it.
  const grade = opts.edits?.forTile(t, level >= CHANNEL_SECTION.minLevel, level) ?? null;
  // Layer 0 (WP-2.101a): the data and the render detail read where the ground came from; the
  // parent's page (a coarser surface at or above the finest bake) stays unmoved, as the kernel
  // reads it.
  const warp = level === t.level || t.level > MAX_BAKED_LEVEL ? tileWarp(t, opts) : null;
  const w: SampleWarp = { dx: 0, dy: 0, dir: new Vec3d() };
  const wDir = new Vec3d();
  const warpAt = (sx: number, sy: number, dir?: Readonly<Vec3d>): SampleWarp => {
    if (!warp) {
      w.dx = w.dy = 0;
      if (dir) w.dir.copy(dir);
      return w;
    }
    const d =
      dir ??
      cubeFaceUvToDirection(
        t.face,
        (t.x * TILE_TEXELS + sx) / (TILE_TEXELS * (1 << t.level)),
        (t.y * TILE_TEXELS + sy) / (TILE_TEXELS * (1 << t.level)),
        wDir,
      );
    return warp(sx, sy, d, w);
  };
  // Samples per face edge at t's level: a sample at 0 or n lies on the cube face's edge.
  const n = TILE_TEXELS * (1 << t.level);
  const reliefAt = (sx: number, sy: number): number => {
    const ws = warpAt(sx, sy);
    const fx = ox + (sx + ws.dx) * scale;
    const fy = oy + (sy + ws.dy) * scale;
    if (dataHeight(src, fx, fy, ownMesh) <= 0) return 0;
    const across = Math.abs(sampledHeight(src, fx + 1, fy) - sampledHeight(src, fx - 1, fy));
    const along = Math.abs(sampledHeight(src, fx, fy + 1) - sampledHeight(src, fx, fy - 1));
    // On a cube face's edge the samples across it are each face's own border, which the face
    // beyond does not share: the relief there comes from the samples along the edge alone,
    // which both faces have, so the two sides of a seam lift a shared vertex alike (the shared
    // grid has no skirts to hide a step; WP-2.13d).
    const gx = t.x * TILE_TEXELS + sx;
    const gy = t.y * TILE_TEXELS + sy;
    const onU = gx === 0 || gx === n;
    const onV = gy === 0 || gy === n;
    const rise = onU && onV ? 0 : onU ? 2 * along : onV ? 2 * across : across + along;
    return rise * smallRelief(src, fx, fy, ownMesh);
  };
  // The fine relief and its stamps at the level's vertex spacing (WP-2.145, WP-2.15a): read where
  // layer 0 moved the ground from, with the data's slope there.
  const band = opts.fineRelief?.reader(src, t, level, vertexSpacing(level, R)) ?? null;
  const fineOut: BandSample = { h: 0, du: 0, dv: 0, low: 0, lowU: 0, lowV: 0 };
  const rise = { x: 0, y: 0 };
  const fine = band
    ? (sx: number, sy: number, dir: Readonly<Vec3d>, known?: number): BandSample => {
        const ws = warpAt(sx, sy, dir);
        const fx = ox + (sx + ws.dx) * scale;
        const fy = oy + (sy + ws.dy) * scale;
        const h = known ?? dataHeight(src, fx, fy, mesh);
        if (h > 0) dataGradient(src, fx, fy, rise);
        const u = (t.x * TILE_TEXELS + sx) / n;
        const v = (t.y * TILE_TEXELS + sy) / n;
        return band.at(fx, fy, ws.dir, h, rise.x, rise.y, u, v, fineOut);
      }
    : null;
  // The render detail and its high band at the last point `surface` read (WP-2.102).
  const bands: DetailBands = { detail: 0, high: 0 };
  /** The data's height at that point. */
  let data = 0;
  const plain = (sx: number, sy: number, dir: Readonly<Vec3d>, relief?: number): number => {
    // Amplitude follows the local relief of the baked surface.
    const r = relief ?? (lambdas.length > 0 ? reliefAt(sx, sy) : 0);
    const ws = warpAt(sx, sy, dir);
    const h = dataHeight(src, ox + (sx + ws.dx) * scale, oy + (sy + ws.dy) * scale, mesh);
    data = h;
    bands.high = 0;
    if (lambdas.length === 0 || h <= 0) return h;
    return h + renderDetailBands(ws.dir, r, lambdas, R, opts.detail, bands).detail;
  };
  // With the fine relief: its height at the point, or the one given (the smooth normal's stencil
  // extends the vertex's along its gradient); the edits keep `κ` of its leveled share, and none
  // of the stamps' (`low`).
  const surface = fine
    ? (
        sx: number,
        sy: number,
        dir: Readonly<Vec3d>,
        relief?: number,
        given?: number,
        low?: number,
      ): number => {
        const h = plain(sx, sy, dir, relief);
        if (h <= 0) return h;
        const at = given === undefined ? fine(sx, sy, dir, data) : null;
        const b = at?.h ?? given!;
        bands.high += fineHigh(b);
        return h + b + (at?.low ?? low ?? 0);
      }
    : plain;
  const out = grade
    ? (
        sx: number,
        sy: number,
        dir: Readonly<Vec3d>,
        relief?: number,
        given?: number,
        low?: number,
      ) => {
        const h = surface(sx, sy, dir, relief, given, low);
        return grade(dir, h, bands.high);
      }
    : surface;
  const hollow = (sx: number, sy: number, dir: Readonly<Vec3d>): number => {
    if (level < GROUND_HOLLOW.minLevel) return 0;
    const ws = warpAt(sx, sy, dir);
    const fx = ox + (sx + ws.dx) * scale;
    const fy = oy + (sy + ws.dy) * scale;
    const h = dataHeight(src, fx, fy, mesh);
    if (h <= 0) {
      if (band) band.stamp.fan = 0;
      return 0;
    }
    if (band?.list) fine!(sx, sy, dir, h);
    const gx = t.x * TILE_TEXELS + sx;
    const gy = t.y * TILE_TEXELS + sy;
    const edge = Math.min(gx, gy, n - gx, n - gy) * scale;
    return hollowAt(src, fx, fy, band?.stamp.hollow ?? 0, edge);
  };
  return Object.assign(out, {
    relief: reliefAt,
    hollow,
    stamp: band?.list ? band.stamp : null,
    high: () => bands.high,
    fine,
    kinds: band?.band?.kinds ?? null,
    river: () => (grade ? (grade.water ?? -Infinity) : -Infinity),
  });
}

/**
 * A surface's height at tile sample coordinates (`surfaceSampler`); `high()` is the high band of
 * the unedited height at the last point read, which the edits keep `κ` of (WP-2.102).
 */
export type SurfaceSampler = ((
  sx: number,
  sy: number,
  dir: Readonly<Vec3d>,
  relief?: number,
  fine?: number,
  low?: number,
) => number) & {
  relief: (sx: number, sy: number) => number;
  high: () => number;
  /** How far a point lies in a hollow, −1 to 1, as its vertices hold it (groundHollow.ts). */
  hollow: (sx: number, sy: number, dir: Readonly<Vec3d>) => number;
  /** The gullies and fans at the point last read (`hollow`, `fine`); null without any. */
  stamp: Readonly<StampSample> | null;
  /** The fine relief at a point (a value reused by the next call); null where none is drawn. */
  fine: ((sx: number, sy: number, dir: Readonly<Vec3d>) => BandSample) | null;
  /** The kinds' weights (`FINE_KINDS`) at the last point it was read at. */
  kinds: Float64Array | null;
  /** The river's level (m) at the last point read; −Infinity where no channel holds water. */
  river: () => number;
};

/** A tile's drawn surface under a direction. */
export type FacetSampler = ((dir: Readonly<Vec3d>) => number) & {
  /** How far the ground lies under the water drawn at the last point read (m), 0 on dry facets. */
  depth: () => number;
};

/**
 * The surface a tile's mesh draws at morph 1 under a direction (displayed height before
 * exaggeration: the sea flat at 0, a lake at its level): the triangle of its vertex grid that
 * holds the point, split along (i, j)–(i+1, j+1) as the meshes and the shared grid are, between
 * the vertices' heights as `buildTileMesh` computes them (the CPU twin of the GPU's; WP-2.14c).
 * Where the walker stands on the finest level's 3 m facets, its feet are on this surface.
 * `dir` must lie in tile `t`; `data` is its data tile. Vertex heights are cached per sampler.
 */
export function facetSampler(t: TileKey, data: TileData, opts: MeshOptions): FacetSampler {
  const own = surfaceSampler(t, t.level, data, opts);
  const lake = lakeSampler(t, data);
  const n = TILE_SEGMENTS * (1 << t.level);
  const cache = new Map<number, number>();
  /** The water's depth at the wet vertices, and at the last point read. */
  const depths = new Map<number, number>();
  let deep = 0;
  const lift = t.level === MAX_TILE_LEVEL ? (opts.finestLift ?? null) : null;
  const d = new Vec3d();
  const vertex = (i: number, j: number): number => {
    const k = j * V + i;
    let h = cache.get(k);
    if (h === undefined) {
      seamDirection(t.face, t.x * TILE_SEGMENTS + i, t.y * TILE_SEGMENTS + j, n, d);
      const ground = own(i * STEP, j * STEP, d);
      h = displayHeight(ground, Math.max(own.river(), lake(i * STEP, j * STEP)));
      if (h > ground) depths.set(k, h - ground);
      // The finest level's lift on dry land (WP-2.64a), as the vertex stage adds it.
      if (lift && ground > 0.5 && h <= ground + 0.01) h += lift(d);
      cache.set(k, h);
    }
    return h;
  };
  const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
  const depth = (i: number, j: number) => depths.get(j * V + i) ?? 0;
  const at = (dir: Readonly<Vec3d>): number => {
    directionToCubeFace(dir, uv);
    const fx = uv.u * n - t.x * TILE_SEGMENTS;
    const fy = uv.v * n - t.y * TILE_SEGMENTS;
    const i = Math.min(TILE_SEGMENTS - 1, Math.max(0, Math.floor(fx)));
    const j = Math.min(TILE_SEGMENTS - 1, Math.max(0, Math.floor(fy)));
    const a = fx - i;
    const b = fy - j;
    if (a >= b) {
      const h = (1 - a) * vertex(i, j) + (a - b) * vertex(i + 1, j) + b * vertex(i + 1, j + 1);
      deep = (1 - a) * depth(i, j) + (a - b) * depth(i + 1, j) + b * depth(i + 1, j + 1);
      return h;
    }
    const h = (1 - b) * vertex(i, j) + a * vertex(i + 1, j + 1) + (b - a) * vertex(i, j + 1);
    deep = (1 - b) * depth(i, j) + a * depth(i + 1, j + 1) + (b - a) * depth(i, j + 1);
    return h;
  };
  return Object.assign(at, { depth: () => deep });
}

/**
 * Open ground (sRGB) in forest biomes, between the canopy masses the shader
 * draws: grassland and pasture shades from docs/visual-style.md,
 * so clearings read as fields rather than pale forest.
 */
const OPEN_GROUND: Partial<Record<number, Rgb>> = {
  [Biome.TemperateForest]: hexRgb(0x7f944f),
  [Biome.TemperateRainforest]: hexRgb(0x6b7c40),
  [Biome.Taiga]: hexRgb(0x6b7c40),
  [Biome.TropicalSeasonalForest]: hexRgb(0x8a9a55),
  [Biome.TropicalRainforest]: hexRgb(0x6e8b3d),
  [Biome.CloudForest]: hexRgb(0x66904a),
  [Biome.Mangrove]: hexRgb(0x54783f),
};

/** Ground covers only tiles produce: sand from Part I's palette, marsh olive, gravel gray. */
const TILE_COVER_COLORS: Partial<Record<number, Rgb>> = {
  [TileCover.Beach]: [0.788, 0.706, 0.541],
  [TileCover.Marsh]: [0.42, 0.478, 0.306],
  [TileCover.Gravel]: [0.6, 0.57, 0.52],
};

function hexRgb(h: number): Rgb {
  return [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
}

/** Seabed albedo (sRGB): sand in the shallows, darker silt in deep water. */
function seabedColor(h: number, reliefScale: number): Rgb {
  // Shallows at Earth depth, deep water at the planet's (as the water shader).
  const d = Math.max(0, -h);
  const k = Math.min(1, Math.max(0, (d - 8) / 52));
  const ref = d + (d / reliefScale - d) * k * k * (3 - 2 * k);
  const t = Math.min(1, ref / 200);
  return [0.66 - 0.3 * t, 0.6 - 0.28 * t, 0.46 - 0.2 * t];
}

/** A vertex's color (sRGB 0..1) in a view mode: in `biome`, the open ground's color by its cover. */
export function colorFor(
  mode: TileViewMode,
  h: number,
  material: number,
  level: number,
  edge: boolean,
  reliefScale: number,
): Rgb {
  let c: Rgb;
  if (mode === 'height') {
    c = ramp(HEIGHT_RAMP, h / reliefScale);
  } else if (mode === 'level') {
    c = hsl((level * 0.13) % 1, 0.6, 0.5);
  } else if (mode === 'forest') {
    // Forest density: pale where bare, dark green where closed canopy.
    const f = (material >>> 24) / 255;
    c = h <= 0 ? [0.2, 0.3, 0.45] : [0.85 - 0.75 * f, 0.82 - 0.5 * f, 0.7 - 0.6 * f];
  } else {
    const biome = material & 0xff;
    if (h <= 0) {
      // The shader draws the water over it.
      c = seabedColor(h, reliefScale);
    } else if (mode === 'borders' && (material >> 16) & 1) {
      c = BIOME_COLORS[Biome.Shelf]!;
    } else {
      // The canopy is drawn by the shader from the forest density;
      // rivers from vector data.
      c = OPEN_GROUND[biome] ?? BIOME_COLORS[biome] ?? TILE_COVER_COLORS[biome] ?? [1, 0, 1];
      // A dry vertex can read a water biome from the sample next to it on a steep shore
      // (the material is the nearest data sample): sand when low, rock above.
      // The shelf's blue drew on cliff feet and skerry islands.
      if (biome <= Biome.SeaIce && mode === 'biome') {
        c = h < 4 ? TILE_COVER_COLORS[TileCover.Beach]! : BIOME_COLORS[Biome.Alpine]!;
      }
    }
    if (mode === 'borders') {
      const l = hsl((level * 0.13) % 1, 0.7, 0.5);
      c = [c[0] * 0.6 + l[0] * 0.4, c[1] * 0.6 + l[1] * 0.4, c[2] * 0.6 + l[2] * 0.4];
      if (edge) c = [0.05, 0.05, 0.05];
    }
  }
  return c;
}

/** Largest coast distance stored per vertex (m). */
export const SHORE_CLAMP = 5000;

/** Exaggeration assumed for skirt depth (the GUI allows up to 40). */
const SKIRT_EXAGGERATION = 40;

/** How far (m) a tile's skirts hang below its edges: deep enough for any exaggeration the GUI allows. */
export function skirtDepth(level: number, radius: number, minH: number, maxH: number): number {
  return (
    Math.max(20, 4 * vertexSpacing(level, radius) * 0.05 * SKIRT_EXAGGERATION) +
    (maxH - minH) * 0.02 * SKIRT_EXAGGERATION
  );
}

/** Builds the vertex data of tile `t`. */
export function buildTileMesh(t: TileKey, sources: MeshSources, opts: MeshOptions): TileMeshData {
  const R = opts.radius;
  const own = surfaceSampler(t, t.level, sources.data, opts);
  const ownLake = lakeSampler(t, sources.data);
  const parentKey = parentTile(t);
  const parentSource =
    parentKey !== null && t.level <= MAX_BAKED_LEVEL
      ? (sources.parentData ?? sources.data)
      : sources.data;
  const parentSurface =
    parentKey === null ? own : surfaceSampler(t, t.level - 1, parentSource, opts);
  const parentLake = parentKey === null ? ownLake : lakeSampler(t, parentSource);

  const fu = (s: number) => (t.x * TILE_TEXELS + s) / (TILE_TEXELS * (1 << t.level));
  const fv = (s: number) => (t.y * TILE_TEXELS + s) / (TILE_TEXELS * (1 << t.level));
  const dirAt = (sx: number, sy: number, out: Vec3d) =>
    cubeFaceUvToDirection(t.face, fu(sx), fv(sy), out);

  const origin = dirAt(TILE_TEXELS / 2, TILE_TEXELS / 2, new Vec3d()).scale(R);
  const o3 = [origin.x, origin.y, origin.z];
  const n3 = TILE_VERTEX_COUNT * 3;
  const base = new Float32Array(n3);
  const up = new Float32Array(n3);
  const height = new Float32Array(TILE_VERTEX_COUNT);
  const water = new Float32Array(TILE_VERTEX_COUNT);
  const shore = new Float32Array(TILE_VERTEX_COUNT);
  const parentBase = new Float32Array(n3);
  const parentDisp = new Float32Array(n3);
  const slope = new Float32Array(n3);
  const color = new Float32Array(n3);
  const forest = new Float32Array(TILE_VERTEX_COUNT);
  const landform = new Float32Array(TILE_VERTEX_COUNT * 3);
  const hollow = new Float32Array(TILE_VERTEX_COUNT * 2);
  const fan = new Float32Array(TILE_VERTEX_COUNT * 2);
  const fanUnit = new Uint8Array(TILE_VERTEX_COUNT);
  const slopeGap = new Float32Array(n3);
  const strata = new Uint32Array(TILE_VERTEX_COUNT);
  const shown = new Float32Array(TILE_VERTEX_COUNT);
  const parentShown = new Float32Array(TILE_VERTEX_COUNT);
  const normal = new Float32Array(n3);
  const parentNormal = new Float32Array(n3);

  // Grid: directions, own heights and parent heights (float64).
  const dirs = new Float64Array(GRID_VERTICES * 3);
  const hOwn = new Float64Array(GRID_VERTICES);
  const lOwn = new Float64Array(GRID_VERTICES);
  const hPar = new Float64Array(GRID_VERTICES);
  const d = new Vec3d();
  // A vertex on a cube face's edge takes its direction from the lowest-numbered face it lies on,
  // so the two faces of a seam evaluate the render detail at the same vector (WP-2.13d).
  const n = TILE_SEGMENTS * (1 << t.level);
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      const v = j * V + i;
      const gx = t.x * TILE_SEGMENTS + i;
      const gy = t.y * TILE_SEGMENTS + j;
      if (gx === 0 || gy === 0 || gx === n || gy === n) seamDirection(t.face, gx, gy, n, d);
      else dirAt(i * STEP, j * STEP, d);
      dirs[v * 3] = d.x;
      dirs[v * 3 + 1] = d.y;
      dirs[v * 3 + 2] = d.z;
      hOwn[v] = own(i * STEP, j * STEP, d);
      lOwn[v] = Math.max(own.river(), ownLake(i * STEP, j * STEP));
      if (i % 2 === 0 && j % 2 === 0) {
        const hp = parentSurface(i * STEP, j * STEP, d);
        hPar[v] = displayHeight(
          hp,
          Math.max(parentSurface.river(), parentLake(i * STEP, j * STEP)),
        );
      }
    }
  }

  // Base, up, height; parent: midpoint of the parent's edge or diagonal (the shared split).
  let minH = Infinity;
  let maxH = -Infinity;
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      const v = j * V + i;
      const k = v * 3;
      const ux = dirs[k]!;
      const uy = dirs[k + 1]!;
      const uz = dirs[k + 2]!;
      base[k] = ux * R - origin.x;
      base[k + 1] = uy * R - origin.y;
      base[k + 2] = uz * R - origin.z;
      up[k] = ux;
      up[k + 1] = uy;
      up[k + 2] = uz;
      const dh = displayHeight(hOwn[v]!, lOwn[v]!);
      shown[v] = dh;
      if (i % 2 === 0 && j % 2 === 0) parentShown[v] = hPar[v]!;
      height[v] = hOwn[v]!;
      water[v] = lOwn[v]! > NO_LAKE / 2 ? Math.max(-LAKE_DRY, lOwn[v]! - hOwn[v]!) : -LAKE_DRY;
      minH = Math.min(minH, dh);
      maxH = Math.max(maxH, dh);
      let a: number;
      let b: number;
      if (i % 2 === 0 && j % 2 === 0) a = b = v;
      else if (j % 2 === 0) [a, b] = [v - 1, v + 1];
      else if (i % 2 === 0) [a, b] = [v - V, v + V];
      else [a, b] = [v - V - 1, v + V + 1];
      // Parent heights (displayed) exist at even vertices only; a and b are always even.
      const ha = hPar[a]!;
      const hb = hPar[b]!;
      // The morphed surface lies between this tile's heights and the parent's.
      const hp = (ha + hb) * 0.5;
      minH = Math.min(minH, hp);
      maxH = Math.max(maxH, hp);
      for (let c = 0; c < 3; c++) {
        parentBase[k + c] = (dirs[a * 3 + c]! + dirs[b * 3 + c]!) * 0.5 * R - o3[c]!;
        parentDisp[k + c] = (dirs[a * 3 + c]! * ha + dirs[b * 3 + c]! * hb) * 0.5;
      }
    }
  }

  // Slopes: height differences one sample apart (dataHeight in the data tile, inside its
  // border) against tangents from the vertex grid's directions. Render detail is left
  // out; it is a few meters at most.
  const [dox, doy] = mapSample(t, sources.data.key, 0, 0);
  const dscale = 2 ** (sources.data.key.level - t.level);
  // The data where the ground came from (layer 0, `tileWarp`), as the kernel's slope reads it.
  const rawWarp = tileWarp(t, opts);
  const mesh = vertexSpacing(t.level, R);
  const rawW: SampleWarp = { dx: 0, dy: 0, dir: new Vec3d() };
  const rawDir = new Vec3d();
  const raw = rawWarp
    ? (sx: number, sy: number) => {
        rawWarp(sx, sy, dirAt(sx, sy, rawDir), rawW);
        return dataHeight(
          sources.data,
          dox + (sx + rawW.dx) * dscale,
          doy + (sy + rawW.dy) * dscale,
          mesh,
        );
      }
    : (sx: number, sy: number) =>
        dataHeight(sources.data, dox + sx * dscale, doy + sy * dscale, mesh);
  const grade = opts.edits?.forTile(t) ?? null;
  const gradeDir = new Vec3d();
  // With `low`, the stamps' height there (WP-2.15a): the shading reads the rubble's slope and a
  // gully's flanks, not the ground's under them.
  const stamped = (sx: number, sy: number, low: number) => {
    const h = raw(sx, sy);
    return h > 0 ? h + low : h;
  };
  const graded = grade
    ? (sx: number, sy: number, low: number) => grade(dirAt(sx, sy, gradeDir), stamped(sx, sy, low))
    : stamped;
  const dataLake = lakeSampler(t, sources.data);
  const flat = (sx: number, sy: number, low = 0) => {
    const h = graded(sx, sy, low);
    return displayHeight(h, Math.max(grade?.water ?? -Infinity, dataLake(sx, sy)));
  };
  const tu = new Vec3d();
  const tv = new Vec3d();
  const tmp = new Vec3d();
  const dirOf = (v: number, out: Vec3d) =>
    out.set(dirs[v * 3]!, dirs[v * 3 + 1]!, dirs[v * 3 + 2]!);
  // The parent surface the normal at an even vertex follows: the parent's data and render detail
  // with the edits below the finest bake, as the detail kernel takes it; the parent's page above
  // it (the page kernel's slope: the parent's data, unedited).
  const parentDrawn =
    parentKey !== null && t.level <= MAX_BAKED_LEVEL
      ? surfaceSampler(t, t.level - 1, parentSource, { ...opts, edits: null })
      : parentSurface;
  const upDir = new Vec3d();
  const nDir = new Vec3d();
  /**
   * The unit normal of a surface at sample (sx, sy), from its displayed heights `d` samples
   * away along u and v (the render detail's amplitude taken at the vertex) against the vertex
   * grid's tangents, as the slope: normalize(up − gradient).
   */
  const smoothNormal = (
    surface: SurfaceSampler,
    lake: (sx: number, sy: number) => number,
    sx: number,
    sy: number,
    d: number,
    du: number,
    dv: number,
    out: Float32Array,
    o: number,
  ) => {
    const relief = surface.relief(sx, sy);
    // The fine relief is extended along its gradient at the vertex, as the kernel does.
    const fine = surface.fine ? { ...surface.fine(sx, sy, upDir) } : null;
    const at = (x: number, y: number) => {
      const h = surface(
        x,
        y,
        dirAt(x, y, nDir),
        relief,
        fine ? fine.h + fine.du * (x - sx) * du + fine.dv * (y - sy) * dv : undefined,
        fine ? fine.low + fine.lowU * (x - sx) * du + fine.lowV * (y - sy) * dv : undefined,
      );
      return displayHeight(h, Math.max(surface.river(), lake(x, y)));
    };
    const gU = (at(sx + d, sy) - at(sx - d, sy)) / (2 * d * du);
    const gV = (at(sx, sy + d) - at(sx, sy - d)) / (2 * d * dv);
    const nx = upDir.x - tu.x * gU - tv.x * gV;
    const ny = upDir.y - tu.y * gU - tv.y * gV;
    const nz = upDir.z - tu.z * gU - tv.z * gV;
    const len = Math.hypot(nx, ny, nz);
    out[o] = nx / len;
    out[o + 1] = ny / len;
    out[o + 2] = nz / len;
  };
  // Below the finest bake the detail kernel takes the parent's page, which leaves the edits out;
  // with edits it extends the page's surface along its slope two samples each way and applies
  // them there (WP-2.42b), so a road's bank shades at morph 0 as the parent draws it.
  const parentGrade =
    parentKey !== null && t.level <= MAX_BAKED_LEVEL ? (opts.edits?.forTile(t) ?? null) : null;
  const unedited = new Float32Array(3);
  const pageSlope = new Vec3d();
  const offset = new Vec3d();
  const parentWithEdits = (
    sx: number,
    sy: number,
    du: number,
    dv: number,
    out: Float32Array,
    o: number,
  ) => {
    // The page's slope: its unedited normal's gradient (normalize(up − slope)).
    smoothNormal(parentDrawn, parentLake, sx, sy, 2, du, dv, unedited, 0);
    const k = 1 / (unedited[0]! * upDir.x + unedited[1]! * upDir.y + unedited[2]! * upDir.z);
    pageSlope.set(
      upDir.x - unedited[0]! * k,
      upDir.y - unedited[1]! * k,
      upDir.z - unedited[2]! * k,
    );
    const h0 = parentDrawn(sx, sy, dirAt(sx, sy, nDir));
    const lake = parentLake(sx, sy);
    const at = (ox: number, oy: number) => {
      offset.set(
        tu.x * ox * du + tv.x * oy * dv,
        tu.y * ox * du + tv.y * oy * dv,
        tu.z * ox * du + tv.z * oy * dv,
      );
      const h = h0 + pageSlope.dot(offset);
      return displayHeight(parentGrade!(dirAt(sx + ox, sy + oy, nDir), h), lake);
    };
    const gU = (at(2, 0) - at(-2, 0)) / (4 * du);
    const gV = (at(0, 2) - at(0, -2)) / (4 * dv);
    const nx = upDir.x - tu.x * gU - tv.x * gV;
    const ny = upDir.y - tu.y * gU - tv.y * gV;
    const nz = upDir.z - tu.z * gU - tv.z * gV;
    const len = Math.hypot(nx, ny, nz);
    out[o] = nx / len;
    out[o + 1] = ny / len;
    out[o + 2] = nz / len;
  };
  // Layer 0 moves the materials, the forest, the strata and the zones with the ground (WP-2.101b,
  // D-646): each is read where the ground came from, as the detail kernel reads them at its
  // warped point; the lake stays (a pin holds every lake).
  const matWarp = tileWarp(t, opts);
  const mw: SampleWarp = { dx: 0, dy: 0, dir: new Vec3d() };
  const painted = FINE_STAMPS.painted;
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      const v = j * V + i;
      const sx = i * STEP;
      const sy = j * STEP;
      const iu0 = i > 0 ? v - 1 : v;
      const iu1 = i < TILE_SEGMENTS ? v + 1 : v;
      const jv0 = j > 0 ? v - V : v;
      const jv1 = j < TILE_SEGMENTS ? v + V : v;
      dirOf(iu1, tu).sub(dirOf(iu0, tmp));
      dirOf(jv1, tv).sub(dirOf(jv0, tmp));
      // Meters of surface per sample step along u and v.
      const du = (tu.length() * R) / ((iu1 - iu0) * STEP);
      const dv = (tv.length() * R) / (((jv1 - jv0) / V) * STEP);
      tu.normalize();
      tv.normalize();
      const st = own.fine?.(sx, sy, dirOf(v, upDir));
      const [l0, lowU, lowV] = st
        ? [st.low, painted * st.lowU * du, painted * st.lowV * dv]
        : [0, 0, 0];
      const sU = (flat(sx + 1, sy, l0 + lowU) - flat(sx - 1, sy, l0 - lowU)) / (2 * du);
      const sV = (flat(sx, sy + 1, l0 + lowV) - flat(sx, sy - 1, l0 - lowV)) / (2 * dv);
      slope[v * 3] = tu.x * sU + tv.x * sV;
      slope[v * 3 + 1] = tu.y * sU + tv.y * sV;
      slope[v * 3 + 2] = tu.z * sU + tv.z * sV;
      if (parentKey !== null && i % 2 === 0 && j % 2 === 0 && st) {
        // What the parent's level draws of the stamps less what this one does, none on graded ground.
        const [ownU, ownV] = [st.lowU, st.lowV];
        const ps = parentSurface.fine?.(sx, sy, dirOf(v, upDir));
        const a = painted * ((ps?.lowU ?? 0) - ownU);
        const b = painted * ((ps?.lowV ?? 0) - ownV);
        if (a !== 0 || b !== 0) {
          const keep = opts.edits?.forTile(t) ? 1 - opts.edits.cover(dirOf(v, upDir)) : 1;
          slopeGap[v * 3] = (tu.x * a + tv.x * b) * keep;
          slopeGap[v * 3 + 1] = (tu.y * a + tv.y * b) * keep;
          slopeGap[v * 3 + 2] = (tu.z * a + tv.z * b) * keep;
        }
      }
      // The smooth normals (WP-2.42, D-226): the drawn surface's own and, at an even vertex,
      // its parent's.
      dirOf(v, upDir);
      smoothNormal(own, ownLake, sx, sy, 1, du, dv, normal, v * 3);
      if (i % 2 === 0 && j % 2 === 0) {
        if (parentKey === null) parentNormal.set(normal.subarray(v * 3, v * 3 + 3), v * 3);
        else if (parentGrade) parentWithEdits(sx, sy, du, dv, parentNormal, v * 3);
        else smoothNormal(parentDrawn, parentLake, sx, sy, 2, du, dv, parentNormal, v * 3);
      } else parentNormal.set(normal.subarray(v * 3, v * 3 + 3), v * 3);
      // Coast distance from the raw height and its gradient (sample-scale differences).
      const rU = (raw(sx + 1, sy) - raw(sx - 1, sy)) / (2 * du);
      const rV = (raw(sx, sy + 1) - raw(sx, sy - 1)) / (2 * dv);
      const g = Math.hypot(rU, rV);
      shore[v] = Math.max(-SHORE_CLAMP, Math.min(SHORE_CLAMP, -raw(sx, sy) / Math.max(g, 1e-6)));
      if (opts.lakeShore && dataLake(sx, sy) > NO_LAKE / 2) {
        const depth = (x: number, y: number) => {
          const l = dataLake(x, y);
          return l > NO_LAKE / 2 ? l - raw(x, y) : -LAKE_DRY;
        };
        // Where no level is known beside it, this one's: a step to −LAKE_DRY there would read as
        // a steep shore a few meters off.
        const own = dataLake(sx, sy);
        const under = (x: number, y: number) => {
          const l = dataLake(x, y);
          return (l > NO_LAKE / 2 ? l : own) - raw(x, y);
        };
        const lU = (under(sx + 1, sy) - under(sx - 1, sy)) / (2 * du);
        const lV = (under(sx, sy + 1) - under(sx, sy - 1)) / (2 * dv);
        const lake = depth(sx, sy) / Math.max(Math.hypot(lU, lV), 1e-6);
        // Only near an actual shore: dry ground within two samples. Depth over its
        // gradient is no distance over a shoal in the middle of a lake, where it drew
        // a patch of surf.
        let shoreNear = false;
        for (let oy = -2; oy <= 2 && !shoreNear; oy++)
          for (let ox = -2; ox <= 2; ox++)
            if (depth(sx + ox, sy + oy) <= 0) {
              shoreNear = true;
              break;
            }
        // Marsh pools (marsh ground off the global lake's cells) keep the sea's distance.
        const m = materialAt(sources.data, dox + sx * dscale, doy + sy * dscale);
        const pool = (m & 0xff) === TileCover.Marsh && ((m >>> 16) & 1) === 0;
        if (!pool && shoreNear && Math.abs(lake) < Math.abs(shore[v]!)) {
          shore[v] = Math.max(-SHORE_CLAMP, Math.min(SHORE_CLAMP, lake));
        }
      }
      const edge = i === 0 || j === 0 || i === TILE_SEGMENTS || j === TILE_SEGMENTS;
      if (matWarp) matWarp(sx, sy, upDir, mw);
      const wx = matWarp ? mw.dx : 0;
      const wy = matWarp ? mw.dy : 0;
      const fx = dox + (sx + wx) * dscale;
      const fy = doy + (sy + wy) * dscale;
      const look = organicMaterialAt(sources.data, t, sx, sy, fx, fy);
      let rgb = colorFor(opts.mode, hOwn[v]!, look, t.level, edge, opts.reliefScale);
      // The zone's shift blended between the four cells round the vertex's integer face
      // coordinates (D-132, WP-2.44), as the GPU takes it; under layer 0 the nearest sample to
      // where the ground came from.
      if (opts.zoneShift && opts.mode === 'biome' && hOwn[v]! > 0)
        rgb = opts.zoneShift.blend(
          rgb,
          t.face,
          t.x * TILE_TEXELS + sx + Math.floor(wx + 0.5),
          t.y * TILE_TEXELS + sy + Math.floor(wy + 0.5),
          TILE_TEXELS * (1 << t.level),
        );
      color[v * 3] = srgbToLinear(rgb[0]);
      color[v * 3 + 1] = srgbToLinear(rgb[1]);
      color[v * 3 + 2] = srgbToLinear(rgb[2]);
      forest[v] = opts.mode === 'biome' && hOwn[v]! > 0 ? forestDensityAt(sources.data, fx, fy) : 0;
      // Down to the finest bake a vertex is a sample and takes its word, as the mesh kernel does.
      strata[v] =
        opts.mode !== 'biome'
          ? 0
          : t.level <= MAX_BAKED_LEVEL
            ? sampleStrata(sources.data, fx, fy)
            : strataAt(sources.data, fx, fy, hOwn[v]!, opts.bedSlopes ?? null);
      if (opts.mode === 'biome') {
        hollow[v * 2] = own.hollow(sx, sy, upDir);
        if (parentKey !== null) hollow[v * 2 + 1] = parentSurface.hollow(sx, sy, upDir);
        const laid = hOwn[v]! > 0 ? (own.stamp?.fan ?? 0) : 0;
        if (laid > 0) {
          // Graded ground (pads, a road's bed) lies over the rubble.
          const bare = grade ? 1 - opts.edits!.cover(dirOf(v, gradeDir)) : 1;
          fan[v * 2] = laid * bare;
          fan[v * 2 + 1] = (parentSurface.stamp?.fan ?? 0) * bare;
          // Under a talus fan the rock is the wall's the rubble fell from.
          const rock = own.stamp!.rock;
          fanUnit[v] = rock >>> 16;
          if (fan[v * 2]! > FAN_PAINT.rock && rock > 0)
            strata[v] = encodeStrata(decodeStrata(strata[v]!).s, rock & 0xffff);
        }
      }
      landform[v * 3] = ((look >>> 17) & 15) / 15;
      landform[v * 3 + 1] = ((look >>> 21) & 7) / 7;
      landform[v * 3 + 2] =
        opts.mode === 'biome' && hOwn[v]! > 0 && FARMABLE_BIOMES.has(look & 0xff) ? 1 : 0;
      // No canopy on graded ground (pads); it thins over the pad's margin.
      if (grade && forest[v]! > 0)
        forest[v] = forest[v]! * (1 - opts.edits!.cover(dirOf(v, gradeDir)));
      // A big form's look rides below zero, as the detail kernel writes it.
      const onForm = opts.mode === 'biome' ? formLook(sources.data, fx, fy, mesh) : 0;
      if (onForm > 0) forest[v] = -onForm;
    }
  }

  // The least density around each vertex: its neighbors in the grid, or beyond the tile's
  // edge from the data (nearest sample, inside its border), so neighboring tiles agree.
  const forestInner = new Float32Array(TILE_VERTEX_COUNT);
  const densityAt = (sx: number, sy: number) => {
    const x = Math.min(
      TILE_TEXELS + TILE_BORDER,
      Math.max(-TILE_BORDER, Math.round(dox + sx * dscale)),
    );
    const y = Math.min(
      TILE_TEXELS + TILE_BORDER,
      Math.max(-TILE_BORDER, Math.round(doy + sy * dscale)),
    );
    return densityByte(sources.data.material[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]!);
  };
  // Vertices in a clearing (widened by half a vertex spacing, so a road between two
  // vertices clears one) count as unforested: the shell slopes down to road lanes and
  // town edges as it does to a forest's edge. Near the camera only, where cells are small.
  const spacing = vertexSpacing(t.level, R);
  const lanes = opts.canopyClear && spacing <= 50 ? opts.canopyClear : null;
  const shellForest = forest.slice(0, GRID_VERTICES);
  if (lanes) {
    const dv = new Vec3d();
    for (let v = 0; v < GRID_VERTICES; v++)
      if (shellForest[v]! > 0 && lanes(dirOf(v, dv), spacing / 2)) shellForest[v] = 0;
  }
  for (let j = 0; j <= TILE_SEGMENTS; j++) {
    for (let i = 0; i <= TILE_SEGMENTS; i++) {
      const v = j * V + i;
      let m = shellForest[v]!;
      for (let dj = -1; dj <= 1 && m > 0; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ni = i + di;
          const nj = j + dj;
          const inGrid = ni >= 0 && nj >= 0 && ni <= TILE_SEGMENTS && nj <= TILE_SEGMENTS;
          m = Math.min(m, inGrid ? shellForest[nj * V + ni]! : densityAt(ni * STEP, nj * STEP));
        }
      }
      forestInner[v] = m;
    }
  }

  // Skirts: copies of the edge vertices with the base lowered, deep enough for any
  // exaggeration the GUI allows.
  const skirt = skirtDepth(t.level, R, minH, maxH);
  for (let e = 0; e < 4; e++) {
    for (let k = 0; k < V; k++) {
      const src = edgeVertex(e, k);
      const dst = GRID_VERTICES + e * V + k;
      for (let c = 0; c < 3; c++) {
        const u = dirs[src * 3 + c]!;
        base[dst * 3 + c] = base[src * 3 + c]! - u * skirt;
        parentBase[dst * 3 + c] = parentBase[src * 3 + c]! - u * skirt;
      }
      for (const arr of [up, parentDisp, slope, color, normal, parentNormal])
        arr.copyWithin(dst * 3, src * 3, src * 3 + 3);
      height[dst] = height[src]!;
      shown[dst] = shown[src]!;
      parentShown[dst] = parentShown[src]!;
      water[dst] = water[src]!;
      shore[dst] = shore[src]!;
      forest[dst] = forest[src]!;
      forestInner[dst] = forestInner[src]!;
      landform.copyWithin(dst * 3, src * 3, src * 3 + 3);
      strata[dst] = strata[src]!;
    }
  }
  return {
    tile: t,
    origin,
    base,
    up,
    height,
    water,
    shore,
    parentBase,
    parentDisp,
    slope,
    slopeGap,
    color,
    forest,
    forestInner,
    landform,
    hollow,
    fan,
    fanUnit,
    strata,
    shown,
    parentShown,
    normal,
    parentNormal,
    minHeight: minH,
    maxHeight: maxH,
  };
}

/** The tile whose data a mesh of `t` reads: itself, or its ancestor at the finest baked level. */
export function dataTileFor(t: TileKey): TileKey {
  if (t.level <= MAX_BAKED_LEVEL) return t;
  const s = t.level - MAX_BAKED_LEVEL;
  return tileKey(t.face, MAX_BAKED_LEVEL, t.x >> s, t.y >> s);
}

/** The number (`tileNumber`) of `dataTileFor(t)`, without making the tile. */
export function dataNumberFor(t: TileKey): number {
  const s = Math.max(0, t.level - MAX_BAKED_LEVEL);
  return tileNumberOf(t.face, t.level - s, t.x >> s, t.y >> s);
}

/**
 * Floats per vertex in a tile mesh's data buffer, interleaved (WP-2.12c): the
 * `surface` vec4 (raw height, signed lake depth, coast distance, forest density),
 * `canopyEdge`, `parentDisp`, `slope`, `color`, `landform` and `strata`. The CPU packs it
 * from `TileMeshData` (`packTileVertices`); the GPU writes it from pages
 * (meshKernel.ts). With `position`, `up` and `parentBase` a mesh has four vertex
 * buffers.
 */
export const VERTEX_FLOATS = 19;
/** Offsets of the attributes in a vertex's floats. */
export const VERTEX_LAYOUT = {
  surface: [0, 4],
  canopyEdge: [4, 1],
  parentDisp: [5, 3],
  slope: [8, 3],
  color: [11, 3],
  landform: [14, 3],
  /** The stratigraphic coordinate (m) and the rock code (WP-2.74; `decodeStrata`). */
  strata: [17, 2],
} as const;

/** The interleaved data buffer of a mesh built on the CPU. */
export function packTileVertices(m: TileMeshData): Float32Array {
  const out = new Float32Array(TILE_VERTEX_COUNT * VERTEX_FLOATS);
  for (let v = 0; v < TILE_VERTEX_COUNT; v++) {
    const o = v * VERTEX_FLOATS;
    out[o] = m.height[v]!;
    out[o + 1] = m.water[v]!;
    out[o + 2] = m.shore[v]!;
    out[o + 3] = m.forest[v]!;
    out[o + 4] = m.forestInner[v]!;
    for (let c = 0; c < 3; c++) {
      out[o + 5 + c] = m.parentDisp[v * 3 + c]!;
      out[o + 8 + c] = m.slope[v * 3 + c]!;
      out[o + 11 + c] = m.color[v * 3 + c]!;
      out[o + 14 + c] = m.landform[v * 3 + c]!;
    }
    const st = decodeStrata(m.strata[v]!);
    out[o + 17] = st.s;
    out[o + 18] = st.code;
  }
  return out;
}

/** The parts of a tile mesh that need no tile data: where its vertices lie on the sphere. */
export interface TileGeometry {
  origin: Vec3d;
  base: Float32Array;
  up: Float32Array;
  parentBase: Float32Array;
}

/**
 * The geometry of tile `t`'s mesh, as `buildTileMesh` computes it (float64 until the
 * float32 write), with skirts for the displayed height range [minH, maxH]: for meshes
 * whose data the GPU writes from pages.
 */
export function buildTileGeometry(
  t: TileKey,
  radius: number,
  minH: number,
  maxH: number,
): TileGeometry {
  const R = radius;
  const fu = (s: number) => (t.x * TILE_TEXELS + s) / (TILE_TEXELS * (1 << t.level));
  const fv = (s: number) => (t.y * TILE_TEXELS + s) / (TILE_TEXELS * (1 << t.level));
  const origin = cubeFaceUvToDirection(t.face, fu(TILE_TEXELS / 2), fv(TILE_TEXELS / 2)).scale(R);
  const o3 = [origin.x, origin.y, origin.z];
  const n3 = TILE_VERTEX_COUNT * 3;
  const base = new Float32Array(n3);
  const up = new Float32Array(n3);
  const parentBase = new Float32Array(n3);
  const dirs = new Float64Array(GRID_VERTICES * 3);
  const d = new Vec3d();
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      const v = j * V + i;
      cubeFaceUvToDirection(t.face, fu(i * STEP), fv(j * STEP), d);
      dirs[v * 3] = d.x;
      dirs[v * 3 + 1] = d.y;
      dirs[v * 3 + 2] = d.z;
    }
  }
  for (let j = 0; j < V; j++) {
    for (let i = 0; i < V; i++) {
      const v = j * V + i;
      const k = v * 3;
      const ux = dirs[k]!;
      const uy = dirs[k + 1]!;
      const uz = dirs[k + 2]!;
      base[k] = ux * R - origin.x;
      base[k + 1] = uy * R - origin.y;
      base[k + 2] = uz * R - origin.z;
      up[k] = ux;
      up[k + 1] = uy;
      up[k + 2] = uz;
      let a: number;
      let b: number;
      if (i % 2 === 0 && j % 2 === 0) a = b = v;
      else if (j % 2 === 0) [a, b] = [v - 1, v + 1];
      else if (i % 2 === 0) [a, b] = [v - V, v + V];
      else [a, b] = [v - V - 1, v + V + 1];
      for (let c = 0; c < 3; c++)
        parentBase[k + c] = (dirs[a * 3 + c]! + dirs[b * 3 + c]!) * 0.5 * R - o3[c]!;
    }
  }
  const skirt = skirtDepth(t.level, R, minH, maxH);
  for (let e = 0; e < 4; e++) {
    for (let k = 0; k < V; k++) {
      const src = edgeVertex(e, k);
      const dst = GRID_VERTICES + e * V + k;
      for (let c = 0; c < 3; c++) {
        const u = dirs[src * 3 + c]!;
        base[dst * 3 + c] = base[src * 3 + c]! - u * skirt;
        parentBase[dst * 3 + c] = parentBase[src * 3 + c]! - u * skirt;
      }
      up.copyWithin(dst * 3, src * 3, src * 3 + 3);
    }
  }
  return { origin, base, up, parentBase };
}

/**
 * The open ground's color (sRGB) and farmability per biome code, four floats each, for
 * the GPU's meshes: what `colorFor` takes in the biome view on land, before the rule
 * for water biomes on dry ground (`WATER_BIOME_DRY_COLORS`).
 */
export function landColorTable(): Float32Array {
  const out = new Float32Array(256 * 4);
  for (let b = 0; b < 256; b++) {
    const c = OPEN_GROUND[b] ?? BIOME_COLORS[b] ?? TILE_COVER_COLORS[b] ?? [1, 0, 1];
    out.set([c[0], c[1], c[2], FARMABLE_BIOMES.has(b) ? 1 : 0], b * 4);
  }
  return out;
}

/** A water biome's color on dry ground (sRGB): sand below 4 m, rock above (`colorFor`). */
export const WATER_BIOME_DRY_COLORS: { sand: Rgb; rock: Rgb } = {
  sand: TILE_COVER_COLORS[TileCover.Beach]!,
  rock: BIOME_COLORS[Biome.Alpine]!,
};
