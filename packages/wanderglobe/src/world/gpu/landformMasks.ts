/**
 * Landform masks for tile synthesis: smooth fields on the
 * global grid that say which kind of landscape the tiles should carve.
 *
 *   x  aridity   deserts and dry shrubland: layered rock, terraces, buttes
 *                (the Colorado Plateau: Grand Canyon, Monument Valley)
 *   y  glaciation ground an ice age would have covered: land above or near
 *                the treeline, tundra, taiga and ice, spread about 15 km
 *                downhill and around (the Alps, Scandinavia), for rounded
 *                knobs, skerry coasts and smoothed valley floors
 *   z  land proximity, at sea: 1 at the coast, falling by `coastDecay` per cell
 *   w  sea proximity, on land: the same toward the sea
 *      (skerry coasts need the distance to the shore, which the sea floor's
 *      depth does not give: it plunges within a cell of the coast)
 *
 * A second word holds:
 *   x  warm-coast proximity, at sea: the land proximity of warm coasts
 *      (tropical forest, savanna and hot desert), where reefs grow
 *   y layered rock: horizontally layered sedimentary rock, where
 *      the tiles may step strata and raise buttes; 1 everywhere without lithology
 *   z  crest age (WP-2.40c): 0 on young ranges (collisions, arcs, rifts), whose crests the
 *      tiles keep sharp, 1 on old mountains and shields, whose crests they round; from the
 *      terrain province (`crestAge`), 0 everywhere without provinces
 *   w  rock hardness (WP-2.41): how the bedrock stands against erosion, for the lowlands'
 *      hill country: 1 on granite and gneiss, 0.8 to 0.85 on schist, basalt and sandstone (the
 *      cap of a scarp), 0.6 on limestone (the downs' rounded swells), 0.1 to 0.3 on shale, ash,
 *      loess and glacial till
 *      (`hardness` by rock); 0.5 everywhere without lithology
 *
 * Each source comes from the global biome and treeline maps, is spread by a
 * max filter where noted, then blurred with seam-aware passes on the GPU, so
 * the masks change over kilometers rather than at cell edges. The result is
 * two u32 per cell (four unorm8 channels each), sampled bilinearly by the tiles.
 */
import { Biome } from '../biomes';
import { isLayered, rockOf, Rock } from '../lithology';
import { Province } from '../provinces';
import { exactKernel, exactKernelSoon } from './exact/exactKernel';
import { BLUR_WGSL } from './globalGrid';
import type { GlobalGrid } from './globalGrid';
import { LINEAR_ID_WGSL } from './gpuContext';

export const LANDFORM_MASK_TUNING = {
  /** Aridity per biome; others are 0. */
  arid: {
    [Biome.HotDesert]: 1,
    [Biome.ColdDesert]: 1,
    [Biome.RockyDesert]: 1,
    [Biome.RedRockDesert]: 1,
    [Biome.FogDesert]: 1,
    [Biome.Shrubland]: 0.75,
    [Biome.Savanna]: 0.25,
    [Biome.TemperateGrassland]: 0.2,
  } as Record<number, number>,
  /** Glaciation per biome; above the treeline counts as 1. */
  ice: {
    [Biome.IceSheet]: 1,
    [Biome.Alpine]: 1,
    [Biome.Tundra]: 1,
    [Biome.Taiga]: 0.85,
  } as Record<number, number>,
  /** Glaciation reaches this far (m, physical) below the treeline: ice-age glaciers ran lower. */
  iceBelowTreeline: 900,
  /** Max-filter passes (cells) for glaciation: glaciers flowed out of the cold ground. */
  iceSpread: 8,
  /** Blur passes per mask. */
  blurPasses: 6,
  /** Warmth of a coast per biome, for reefs; others are 0. */
  warm: {
    [Biome.TropicalRainforest]: 1,
    [Biome.TropicalSeasonalForest]: 1,
    [Biome.Savanna]: 1,
    [Biome.HotDesert]: 0.8,
    [Biome.Mangrove]: 1,
    [Biome.CloudForest]: 1,
    [Biome.RockyDesert]: 0.8,
    [Biome.RedRockDesert]: 0.6,
  } as Record<number, number>,
  /**
   * Crest age per terrain province (WP-2.40c, D-189): 0 young, 1 old; the tile kernel rounds a
   * range's crests over `crestRound` and `crestSamples` (TILE_SYNTH_TUNING) between the two.
   * Active margins are young, worn ranges and the shields and the ground the ice scoured old;
   * the rest lie between. Blurred like the other masks, so a range's age changes over
   * kilometers.
   */
  crestAge: {
    [Province.None]: 0.5,
    [Province.YoungCollision]: 0,
    [Province.HighPlateau]: 0.5,
    [Province.OldMountains]: 1,
    [Province.Shield]: 1,
    [Province.BasinAndRange]: 0,
    [Province.Rift]: 0,
    [Province.VolcanicArc]: 0,
    [Province.Hotspot]: 0,
    [Province.SedimentaryBasin]: 0.5,
    [Province.KarstPlatform]: 0.5,
    [Province.SoftSediment]: 0.5,
    [Province.GlaciatedLowland]: 1,
  } as Record<number, number>,
  /**
   * Rock hardness per rock (WP-2.41, P-032): hard rock stands up as knolls, outcrops and the
   * cap of a scarp; soft rock wears down into vales and is molded by ice into drumlins. The
   * tile kernel's hill country reads it with the layered rock (y), the glaciation and the
   * crest age to tell the kinds of lowland apart. Blurred like the other masks.
   */
  hardness: {
    [Rock.None]: 0.5,
    [Rock.Granite]: 1,
    [Rock.Schist]: 0.8,
    [Rock.Sandstone]: 0.85,
    [Rock.Shale]: 0.2,
    [Rock.Limestone]: 0.6,
    [Rock.Basalt]: 0.85,
    [Rock.Ash]: 0.3,
    [Rock.Loess]: 0.15,
    [Rock.Till]: 0.1,
  } as Record<number, number>,
  /** Proximity decay per cell, and passes (cells) for the land and sea proximity. */
  coastDecay: 0.86,
  landReach: 14,
  seaReach: 6,
};

const MASKS = 'the landform masks';

/** The kernels' WGSL. */
function maskTexts(grid: GlobalGrid): {
  spread: (decay: number) => string;
  blur: string;
  pack: string;
} {
  const head = /* wgsl */ `${grid.wgsl}${LINEAR_ID_WGSL}`;
  const main = (body: string) => /* wgsl */ `
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let id = linearId(gid, nwg);
  if (id >= CELL_COUNT) { return; }
  let c = i32(id);
${body}
}`;
  const spread = (decay: number) =>
    `${head}
@group(0) @binding(0) var<storage, read> vIn: array<f32>;
@group(0) @binding(1) var<storage, read_write> vOut: array<f32>;
${main(`  var m = 0.0;
  for (var k = 0; k < 8; k++) {
    let nb = neighbor(c, k);
    if (nb >= 0) { m = max(m, vIn[nb]); }
  }
  vOut[id] = max(vIn[id], ${decay} * m);`)}`;
  const blur = `${head}
@group(0) @binding(0) var<storage, read> vIn: array<f32>;
@group(0) @binding(1) var<storage, read_write> vOut: array<f32>;
${main(BLUR_WGSL)}`;
  // A word per kernel: WebGPU's default allows eight storage buffers in a stage.
  const pack = `${head}
@group(0) @binding(0) var<storage, read> a: array<f32>;
@group(0) @binding(1) var<storage, read> b: array<f32>;
@group(0) @binding(2) var<storage, read> z: array<f32>;
@group(0) @binding(3) var<storage, read> w: array<f32>;
@group(0) @binding(4) var<storage, read_write> out: array<vec2u>;
@group(0) @binding(5) var<storage, read> word: array<u32>;
${main(`  out[id][word[0]] = pack4x8unorm(clamp(vec4f(a[id], b[id], z[id], w[id]), vec4f(0.0), vec4f(1.0)));`)}`;
  return { spread, blur, pack };
}

/** Has the kernels compiled beside everything else, so that `buildLandformMasks` waits for none. */
export async function landformMaskKernels(grid: GlobalGrid): Promise<void> {
  const { spread, blur, pack } = maskTexts(grid);
  const texts = [spread(0.97), spread(LANDFORM_MASK_TUNING.coastDecay), blur, pack];
  await Promise.all(texts.map((code) => exactKernelSoon(grid.gpu, code, MASKS)));
}

/**
 * Builds the packed mask buffer (two u32 per global cell). The caller owns it. The kernels are
 * exact ones (D-1010): `prepareExact(gpu)` must have resolved, as it has once `buildGlobalWorld`
 * or `restoreGlobalWorld` gave the grid.
 */
export function buildLandformMasks(
  grid: GlobalGrid,
  biome: Uint8Array,
  height: Float32Array,
  treeline: Float32Array,
  lithology?: Uint8Array,
  province?: Uint8Array,
): GPUBuffer {
  const t = LANDFORM_MASK_TUNING;
  const gpu = grid.gpu;
  const count = grid.cellCount;
  const arid = new Float32Array(count);
  const ice = new Float32Array(count);
  const land = new Float32Array(count);
  const warm = new Float32Array(count);
  const sea = new Float32Array(count);
  const layered = new Float32Array(count);
  const age = new Float32Array(count);
  const hard = new Float32Array(count);
  for (let c = 0; c < count; c++) {
    layered[c] = lithology ? (isLayered(lithology[c]!) ? 1 : 0) : 1;
    hard[c] = lithology ? (t.hardness[rockOf(lithology[c]!)] ?? 0.5) : 0.5;
    age[c] = province ? (t.crestAge[province[c]!] ?? 0.5) : 0;
    const b = biome[c]!;
    arid[c] = t.arid[b] ?? 0;
    const h = height[c]!;
    land[c] = h > 0 ? 1 : 0;
    warm[c] = h > 0 ? (t.warm[b] ?? 0) : 0;
    sea[c] = h > 0 ? 0 : 1;
    const above = h > 0 ? (h - treeline[c]! + t.iceBelowTreeline) / t.iceBelowTreeline : 0;
    // Dry ground has no glaciers however high it lies relative to its (low) treeline.
    ice[c] = Math.max(t.ice[b] ?? 0, Math.min(1, Math.max(0, above)) * (1 - arid[c]!));
  }
  const { spread, blur, pack } = maskTexts(grid);
  const kernel = (code: string) => exactKernel(gpu, code, MASKS);
  const dilate = kernel(spread(0.97));
  const coast = kernel(spread(t.coastDecay));
  const blurred = kernel(blur);
  const packed = kernel(pack);

  const names = [
    'mask.arid',
    'mask.ice',
    'mask.land',
    'mask.sea',
    'mask.warm',
    'mask.layered',
    'mask.age',
    'mask.hard',
    'mask.tmp',
  ];
  grid.upload('mask.arid', arid);
  grid.upload('mask.ice', ice);
  grid.upload('mask.land', land);
  grid.upload('mask.sea', sea);
  grid.upload('mask.warm', warm);
  grid.upload('mask.layered', layered);
  grid.upload('mask.age', age);
  grid.upload('mask.hard', hard);
  grid.map('mask.tmp');
  const passes = (kernel: GPUComputePipeline, name: string, n: number) => {
    for (let p = 0; p < n; p++) {
      gpu.dispatchLinear(kernel, [grid.get(name), grid.get('mask.tmp')], count);
      grid.swap(name, 'mask.tmp');
    }
  };
  passes(dilate, 'mask.ice', t.iceSpread);
  passes(blurred, 'mask.ice', t.blurPasses);
  passes(blurred, 'mask.arid', t.blurPasses);
  passes(blurred, 'mask.layered', t.blurPasses);
  passes(blurred, 'mask.age', t.blurPasses);
  passes(blurred, 'mask.hard', t.blurPasses);
  passes(coast, 'mask.land', t.landReach);
  passes(blurred, 'mask.land', 2);
  passes(coast, 'mask.sea', t.seaReach);
  passes(blurred, 'mask.sea', 2);
  passes(coast, 'mask.warm', t.landReach);
  passes(blurred, 'mask.warm', 2);
  const out = gpu.storage(count * 8, 'tiles.landformMasks');
  const words = [0, 1].map((w) => gpu.storageFrom(new Uint32Array([w, 0, 0, 0]), 'mask.word'));
  for (const [w, names4] of [
    [0, ['mask.arid', 'mask.ice', 'mask.land', 'mask.sea']],
    [1, ['mask.warm', 'mask.layered', 'mask.age', 'mask.hard']],
  ] as const)
    gpu.dispatchLinear(packed, [...names4.map((nm) => grid.get(nm)), out, words[w]!], count);
  gpu.flush();
  for (const b of words) b.destroy();
  for (const n of names) grid.release(n);
  return out;
}

/**
 * WGSL: `landformMasks(d)` and `landformMasks2(d)`, the bilinear mask vectors (first and
 * second word) at direction d, reading
 * `gMasks: array<vec2u>` on the global grid (needs the grid's WGSL).
 */
export const LANDFORM_MASK_WGSL = /* wgsl */ `
fn landformMaskWord(d: vec3f, word: u32) -> vec4f {
  let face = dirFace(d);
  let uv = projectToFace(d, face);
  let fi = uv.x * f32(N) - 0.5;
  let fj = uv.y * f32(N) - 0.5;
  let i0 = i32(floor(fi));
  let j0 = i32(floor(fj));
  let tx = fi - floor(fi);
  let ty = fj - floor(fj);
  let a = unpack4x8unorm(gMasks[wrapCellSafe(face, i0, j0)][word]);
  let b = unpack4x8unorm(gMasks[wrapCellSafe(face, i0 + 1, j0)][word]);
  let c = unpack4x8unorm(gMasks[wrapCellSafe(face, i0, j0 + 1)][word]);
  let e = unpack4x8unorm(gMasks[wrapCellSafe(face, i0 + 1, j0 + 1)][word]);
  return mix(mix(a, b, tx), mix(c, e, tx), ty);
}
fn landformMasks(d: vec3f) -> vec4f { return landformMaskWord(d, 0u); }
fn landformMasks2(d: vec3f) -> vec4f { return landformMaskWord(d, 1u); }
`;
