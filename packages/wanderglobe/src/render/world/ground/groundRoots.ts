/**
 * The ground's albedo at a root (WP-2.49's grass carpet, D-304; WP-2.54b's ground cover, D-351):
 * what the terrain's fragment would draw at a point, computed off the terrain in a compute pass
 * from the facts the finest tiles' vertices hold there, so a plant's root takes the ground's own
 * shaded color, paint included.
 *
 * - **On the CPU** (`groundFacts`): a point's biome color with the zone's shift and its forest
 *   density, its landform's masks and habitability, and its slope as the finest tiles' vertices
 *   take it (the data's graded height a sample of their level each way, with the gullies and
 *   talus fans, without the render detail), four floats each.
 * - **On the GPU** (`groundRootNode`): `LandShading.surface` and the painted kit's sample at the
 *   point, as the terrain's fragment there shades it (no screen derivatives: the footprint and
 *   the mip given).
 *
 * The grass carpet's roots and the cover's roots share both.
 */
import type { Node, StorageBufferNode } from 'three/webgpu';
import { clamp, cross, float, length, max, mix, normalize, select, vec3 } from 'three/tsl';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../../core/coords';
import type { CubeFace } from '../../../core/coords';
import { TILE_TEXELS, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import { Vec3d } from '../../../core/vec3d';
import type { BandSample, FineRelief, GroundBand } from '../../../world/fineRelief';
import type { TileData } from '../../../world/gpu/tileSynth';
import { FINE_STAMPS } from '../../../world/fineStamps';
import { packRoot } from '../../../world/groundBits';
import { hollowAt } from '../../../world/groundHollow';
import { dataGradient } from '../../../world/tileSurface';
import { rootNode } from '../../common/groundBitsNode';
import { FARMABLE_BIOMES, srgbToLinear } from '../../common/palette';
import {
  colorFor,
  dataHeight,
  forestDensityAt,
  mapSample,
  organicMaterialAt,
  sampleWarp,
  SHORE_CLAMP,
} from '../../common/terrain/tileMesh';
import type { MeshOptions } from '../../common/terrain/tileMesh';
import { TILE_SEGMENTS, vertexSpacing } from '../../common/terrain/quadtree';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { TerrainRenderer } from '../terrain/terrainRenderer';
import { sceneUniform } from '../../common/sceneUniforms';

type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;
type F = Node<'float'>;

/** The per-point inputs of the roots' pass, four floats each. */
export const ROOT_INPUTS = ['pos', 'up', 'color', 'landform', 'slope', 'wrapped'] as const;
export type RootInput = (typeof ROOT_INPUTS)[number];

/**
 * The grass carpet by water (D-357, D-358): `rivers` keeps it out of rivers' channels, `shore`
 * (a uniform, 1 on) gives the roots the coast's distance, so the paint's beaches are sand under
 * the carpet and grow none; `version` counts the switches, so the carpet's field is built again.
 * Both off: the carpet as before WP-2.54b (the render preview's `water0`).
 */
export const CARPET_WATER = { rivers: true, shore: sceneUniform(1), version: 0 };

/** Switches the carpet's water rules on or off (both). */
export function setCarpetWater(on: boolean): void {
  if (CARPET_WATER.rivers === on && CARPET_WATER.shore.value === (on ? 1 : 0)) return;
  CARPET_WATER.rivers = on;
  CARPET_WATER.shore.value = on ? 1 : 0;
  CARPET_WATER.version++;
}

/** A town green's and a park's ground (sRGB `#7FA860`, `#6F8A4E`, cityGround.ts), linear. */
export const TOWN_GREEN_COLOR = [0x7f, 0xa8, 0x60].map((c) => srgbToLinear(c / 255));
export const TOWN_PARK_COLOR = [0x6f, 0x8a, 0x4e].map((c) => srgbToLinear(c / 255));

/** Where a point's facts come from: its finest tile, the data tile and the edits over it. */
export interface FactsTile {
  /** The finest tile over the point. */
  t: TileKey;
  /** Its data tile (`dataTileFor(t)`) and the data. */
  dk: TileKey;
  data: TileData;
  /** The terrain edits' grade on the finest tile, or null. */
  grade: ((d: Readonly<Vec3d>, h: number) => number) | null;
}

/** The stamps' reader of the last tile asked, since roots come tile by tile (WP-2.15a). */
let stampsOf: {
  data: TileData;
  key: string;
  relief: FineRelief;
  version: number;
  reader: GroundBand | null;
} | null = null;
const rise = { x: 0, y: 0 };
const stampOut: BandSample = { h: 0, du: 0, dv: 0, low: 0, lowU: 0, lowV: 0 };

/** The gullies' and fans' height and rise at a root, data place (mx, my); null where none is. */
function stampAt(
  d: Readonly<Vec3d>,
  { t, data }: FactsTile,
  opts: MeshOptions,
  R: number,
  mx: number,
  my: number,
  u: number,
  v: number,
): BandSample | null {
  const relief = opts.fineRelief;
  if (!relief?.stamps) return null;
  const key = tileKeyString(t);
  if (
    stampsOf?.data !== data ||
    stampsOf.key !== key ||
    stampsOf.relief !== relief ||
    stampsOf.version !== relief.version
  )
    stampsOf = {
      data,
      key,
      relief,
      version: relief.version,
      reader: relief.stampReader(data, t, vertexSpacing(t.level, R)),
    };
  const h0 = stampsOf.reader ? dataHeight(data, mx, my) : 0;
  if (!stampsOf.reader || h0 <= 0) return null;
  dataGradient(data, mx, my, rise);
  return stampsOf.reader.at(mx, my, d, h0, rise.x, rise.y, u, v, stampOut);
}

const e0 = new Vec3d();
const e1 = new Vec3d();
const tu = new Vec3d();
const tv = new Vec3d();

/**
 * The ground's facts at unit direction `d` (displayed height `h` m) on `tile`, as the finest
 * tiles' vertices take them, written at float `k * 4` of `slope` (gradient, m per m; the fourth
 * float left as it is), `color` (the biome's linear color with the zone's shift; the forest's
 * density) and `landform` (aridity, glaciation, farmable, habitability `hab`). Returns the
 * point's sample in the data tile and the talus fans' share of it.
 */
export function groundFacts(
  d: Readonly<Vec3d>,
  h: number,
  tile: FactsTile,
  opts: MeshOptions,
  R: number,
  hab: number,
  out: { slope: Float32Array; color: Float32Array; landform: Float32Array },
  k: number,
): { fx: number; fy: number; fan: number } {
  const { t, dk } = tile;
  const { slope, color, landform } = out;
  const size = TILE_TEXELS << t.level;
  const cuv = directionToCubeFace(d);
  const sx = cuv.u * size - t.x * TILE_TEXELS;
  const sy = cuv.v * size - t.y * TILE_TEXELS;
  const [fx, fy] = mapSample(t, tile.data.key, sx, sy);
  // Layer 0 (WP-2.101b, D-646): the data where the ground came from (`mx`, `my`), so the grass's
  // color, forest and landform go with a pushed bank; the lake stays (`fx`, `fy`, returned).
  const moved = sampleWarp(t, opts);
  const [msx, msy] = moved ? moved(sx, sy) : [sx, sy];
  const [mx, my] = moved ? mapSample(t, tile.data.key, msx, msy) : [fx, fy];
  // The slope as the finest tiles' vertices take it: the data's graded height a sample of
  // their level each way, without the render detail (tileMesh.ts), so rock and snow fall
  // where the terrain draws them.
  const reach = 2 ** (dk.level - t.level);
  const stamp = stampAt(d, tile, opts, R, mx, my, cuv.u, cuv.v);
  const span = TILE_TEXELS << dk.level;
  const graded = tile.grade;
  const at = (x: number, y: number, low: number, out: Vec3d) => {
    cubeFaceUvToDirection(
      dk.face as CubeFace,
      (dk.x * TILE_TEXELS + x) / span,
      (dk.y * TILE_TEXELS + y) / span,
      out,
    );
    let raw = dataHeight(tile.data, x + mx - fx, y + my - fy);
    if (raw > 0) raw += low;
    return graded ? graded(out, raw) : raw;
  };
  const m = reach * vertexSpacing(dk.level, R) * (TILE_SEGMENTS / TILE_TEXELS);
  const lean = FINE_STAMPS.painted * m;
  const [l0, lu, lv] = stamp ? [stamp.low, stamp.lowU * lean, stamp.lowV * lean] : [0, 0, 0];
  const hu1 = at(fx + reach, fy, l0 + lu, e1);
  const gu = hu1 - at(fx - reach, fy, l0 - lu, e0);
  tu.copy(e1).sub(e0);
  const du = Math.max(tu.length() * R, 1e-6);
  const hv1 = at(fx, fy + reach, l0 + lv, e1);
  const gv = hv1 - at(fx, fy - reach, l0 - lv, e0);
  tv.copy(e1).sub(e0);
  const dv = Math.max(tv.length() * R, 1e-6);
  tu.normalize();
  tv.normalize();
  const sU = gu / du;
  const sV = gv / dv;
  slope[k * 4] = tu.x * sU + tv.x * sV;
  slope[k * 4 + 1] = tu.y * sU + tv.y * sV;
  slope[k * 4 + 2] = tu.z * sU + tv.z * sV;
  const mat = organicMaterialAt(tile.data, t, Math.round(sx), Math.round(sy), mx, my);
  let rgb = colorFor('biome', h, mat, t.level, false, opts.reliefScale);
  // The zone's shift, as the vertices take it (tileMesh.ts).
  if (opts.zoneShift)
    rgb = opts.zoneShift.blend(
      rgb,
      t.face,
      t.x * TILE_TEXELS + Math.round(msx),
      t.y * TILE_TEXELS + Math.round(msy),
      size,
    );
  color.set(
    [
      srgbToLinear(rgb[0]),
      srgbToLinear(rgb[1]),
      srgbToLinear(rgb[2]),
      forestDensityAt(tile.data, mx, my),
    ],
    k * 4,
  );
  // How far it lies in a hollow (groundHollow.ts), packed beside the farmable bit as in a slot.
  const far = Math.min(cuv.u, cuv.v, 1 - cuv.u, 1 - cuv.v);
  const edge = far * (TILE_TEXELS << dk.level);
  const dug = stamp ? stampsOf!.reader!.stamp.hollow : 0;
  // The talus fan's share of it (fineStamps.ts), none on graded ground.
  let fan = stamp ? stampsOf!.reader!.stamp.fan : 0;
  if (fan > 0 && graded) fan *= 1 - (opts.edits?.cover(d) ?? 0);
  landform.set(
    [
      ((mat >>> 17) & 15) / 15,
      ((mat >>> 21) & 7) / 7,
      packRoot(
        FARMABLE_BIOMES.has(mat & 0xff) ? 1 : 0,
        hollowAt(tile.data, mx, my, dug, edge),
        fan,
      ),
      hab,
    ],
    k * 4,
  );
  return { fx, fy, fan };
}

/**
 * The ground at one point of the roots' pass, as the terrain's fragment there shades it: `at`
 * reads the point's inputs (`ROOT_INPUTS`: the position relative to the inputs' anchor and the
 * raw height; up and the ground's keep; the color and forest; the landform; the slope and 1 on a
 * town's green, 2 on a park; the wrapped position and the steepness's change), `offset` the
 * anchor relative to the eye, `radius` the planet's. Inlined: call it inside a compute `Fn`.
 */
export function groundRootNode(
  terrain: TerrainRenderer,
  L: PlanetLighting,
  at: (name: RootInput) => V4,
  offset: V3,
  radius: F,
) {
  const land = terrain.land;
  const paint = terrain.paint;
  const climate = terrain.climate;
  const P = at('pos').toVar();
  const U = at('up').toVar();
  const C = at('color').toVar();
  const Lf = at('landform').toVar();
  const S = at('slope').toVar();
  const W = at('wrapped').toVar();
  const up = normalize(U.xyz).toVar();
  // The farmable bit, the hollow and the fans' share (`packRoot`).
  const root = rootNode(Lf.z as F);
  const rel = P.xyz.add(offset).toVar();
  const planet = L.planetPosition(rel as V3);
  const distance = length(rel).toVar();
  const clim = climate.sampleFine(up as V3).toVar();
  const g = land.surface(
    {
      albedo: C.xyz as V3,
      slope: S.xyz as V3,
      height: P.w as F,
      up: up as V3,
      climate: clim as V4,
      wrapped: W.xyz as V3,
      forest: C.w as F,
      landform: vec3(Lf.xy, root.farm) as V3,
      hollow: root.hollow,
      fan: root.fan,
      settled: Lf.w as F,
      fieldPoint: normalize(planet).mul(radius) as V3,
      distance: distance as F,
    },
    { footprint: float(0.5) as F, change: W.w as F },
  );
  const normal = normalize(up.sub(S.xyz)).toVar();
  // The paint's frame: two directions across the normal, a node apart, for the mips.
  const t0 = normalize(cross(normal, vec3(0.0001, 1, 0.0002))).toVar();
  const t1 = cross(normal, t0);
  // A town's green: the urban ground's green (cityGround.ts) under the paint's town grass,
  // as the terrain draws it.
  const green = S.w.greaterThan(0.5);
  // The coast's distance (m; negative on land) as the tile mesh takes it, the raw height over
  // its gradient (tileMesh.ts), so the paint draws its beaches' sand here too (D-358).
  const shore = clamp(
    P.w.negate().div(max(length(S.xyz), 1e-6)),
    -SHORE_CLAMP,
    SHORE_CLAMP,
  ).toVar();
  const cover = {
    snow: g.snow,
    snowy: g.snowy,
    rock: g.rock,
    dry: g.dry,
    canopy: g.canopy,
    farm: g.farm,
    crop: g.crop,
    base: C.xyz as V3,
    aridity: Lf.x as F,
    shore: select(CARPET_WATER.shore.greaterThan(0.5), shore, float(1e4)) as F,
    height: P.w as F,
    road: float(0) as F,
    verge: float(0) as F,
    detail: g.detail,
    town: float(green) as F,
    townGrass: float(1) as F,
  };
  const p = paint.sample({
    relative: rel as V3,
    dx: t0.mul(0.7) as V3,
    dy: t1.mul(0.7) as V3,
    height: P.w as F,
    heightDx: float(0) as F,
    heightDy: float(0) as F,
    normal: normal as V3,
    up: up as V3,
    distance: distance as F,
    pixel: float(0.02) as F,
    pixelMax: float(0.5) as F,
    mask: float(1) as F,
    cover,
    heading: g.heading,
    explicitLevel: true,
  });
  const albedo = mix(
    g.albedo,
    select(
      S.w.greaterThan(1.5),
      vec3(...(TOWN_PARK_COLOR as [number, number, number])),
      vec3(...(TOWN_GREEN_COLOR as [number, number, number])),
    ),
    float(green),
  )
    .mul(p.albedo)
    .toVar();
  return { P, U, C, Lf, S, W, up, clim, g, normal, green, cover, albedo, shore };
}

/** A read-only storage view of `n` vec4s. */
export type RootBuffer = StorageBufferNode<'vec4'>;
