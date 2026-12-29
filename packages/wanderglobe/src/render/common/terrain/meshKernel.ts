/**
 * Tile meshes from GPU pages (P-017 package 3, WP-2.12c): a kernel that writes
 * a mesh's data buffer (`VERTEX_FLOATS` per vertex, the layout of
 * `packTileVertices`) from the tile's page and its parent's, so the CPU builds
 * only the geometry (`buildTileGeometry`) and nothing of the tile's data comes
 * back.
 *
 * Per vertex it does what `buildTileMesh` does after the samples: the signed
 * lake depth, the forest density on land, the landform masks, the morph target
 * (the parent's displayed heights at the even vertices, along the edge or
 * diagonal the vertex splits), and the open ground's color in the biome view
 * with the zones' palette shift (`zoneLook.ts`), in sRGB, then linear. Skirt
 * vertices copy their edge vertex. Tiles with edits, levels with render detail
 * and the debug views stay on the CPU.
 */
import { GROUND_BITS_WGSL } from '../../../world/groundBits';
import type { Zones } from '../../../world/zones';
import { NO_ZONE, ZONE_TUNING } from '../../../world/zones';
import type { GpuContext } from '../../../world/gpu/gpuContext';
import { LazyKernel, WORKGROUP_SIZE } from '../../../world/gpu/gpuContext';
import { FACE_WGSL } from '../../../world/gpu/gridWgsl';
import { NO_LAKE, STRATA_WGSL, TILE_SAMPLE_DIR_WGSL } from '../../../world/gpu/tileSynth';
import { PAGE_EDGE, PAGE_SEGMENTS } from '../../../world/gpu/tilePages';
import type { TilePagePool } from '../../../world/gpu/tilePages';
import { Biome } from '../../../world/biomes';
import { MAX_TILE_LEVEL, TILE_TEXELS } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import {
  LAKE_DRY,
  landColorTable,
  TILE_VERTEX_COUNT,
  VERTEX_FLOATS,
  WATER_BIOME_DRY_COLORS,
} from './tileMesh';
import {
  CUT_GROUND_STORE_WGSL,
  CUT_NORMALS_STORE_WGSL,
  CUT_SLOPE_STORE_WGSL,
  CUT_STRATA,
  CUT_VALUES,
  CUT_VERTEX_WORDS,
  cutStoreWgsl,
} from './cutGrid';
import { ZONE_BLEND_WGSL } from '../zoneLook';

/** The zones the palette shift reads, as `makeZoneShift` takes them. */
export interface ZoneTable {
  zones: Zones;
  /** Global grid cells per face edge. */
  n: number;
}

/** Bytes of a mesh's data buffer. */
export const MESH_DATA_BYTES = TILE_VERTEX_COUNT * VERTEX_FLOATS * 4;

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));
const v3 = (c: readonly number[]) => `vec3f(${f(c[0]!)}, ${f(c[1]!)}, ${f(c[2]!)})`;

/**
 * WGSL of the open ground's colors (`colorFor` in tileMesh.ts): `seabed(h)`, the HSV round trip
 * the zones' palette shift takes, and `toLinear`. Shared with the detail kernel.
 */
export const colorWgsl = (reliefScale: number) => /* wgsl */ `
// Seabed albedo (sRGB): sand in the shallows, darker silt in deep water (seabedColor).
fn seabed(h: f32) -> vec3f {
  let d = max(0.0, -h);
  let k = min(1.0, max(0.0, (d - 8.0) / 52.0));
  let reference = d + (d / ${f(reliefScale)} - d) * k * k * (3.0 - 2.0 * k);
  let t = min(1.0, reference / 200.0);
  return vec3f(0.66 - 0.3 * t, 0.6 - 0.28 * t, 0.46 - 0.2 * t);
}

fn rgbToHsv(c: vec3f) -> vec3f {
  let mx = max(c.x, max(c.y, c.z));
  let mn = min(c.x, min(c.y, c.z));
  let d = mx - mn;
  var h = 0.0;
  if (d > 1e-9) {
    if (mx == c.x) { h = ((c.y - c.z) / d) % 6.0; }
    else if (mx == c.y) { h = (c.z - c.x) / d + 2.0; }
    else { h = (c.x - c.y) / d + 4.0; }
    h *= 60.0;
    if (h < 0.0) { h += 360.0; }
  }
  return vec3f(h, select(0.0, d / mx, mx > 0.0), mx);
}
fn hsvToRgb(h: f32, s: f32, v: f32) -> vec3f {
  let c = v * s;
  let x = c * (1.0 - abs(((h / 60.0) % 2.0) - 1.0));
  let m = v - c;
  let k = i32(floor(h / 60.0)) % 6;
  var rgb = vec3f(c, 0.0, x);
  if (k == 0) { rgb = vec3f(c, x, 0.0); }
  else if (k == 1) { rgb = vec3f(x, c, 0.0); }
  else if (k == 2) { rgb = vec3f(0.0, c, x); }
  else if (k == 3) { rgb = vec3f(0.0, x, c); }
  else if (k == 4) { rgb = vec3f(x, 0.0, c); }
  return rgb + vec3f(m);
}
fn toLinear(c: vec3f) -> vec3f {
  return select(pow((c + 0.055) / 1.055, vec3f(2.4)), c / 12.92, c <= vec3f(0.04045));
}
`;

function kernelWgsl(
  radius: number,
  reliefScale: number,
  n: number,
  zoned: boolean,
  cut: boolean,
): string {
  const grid = PAGE_EDGE * PAGE_EDGE;
  return /* wgsl */ `${FACE_WGSL}
${TILE_SAMPLE_DIR_WGSL}
// outBase: the first float of the output (a slot of the shared grid's pool; 0 for a mesh's own buffer).
struct Job { face: i32, level: i32, x: i32, y: i32, page: u32, parentPage: u32, outBase: u32, pad1: u32 };
@group(0) @binding(0) var<storage, read> pages: array<vec4u>;
@group(0) @binding(1) var<storage, read> job: Job;
// Per biome: the open ground's sRGB color and whether it is farmable.
@group(0) @binding(2) var<storage, read> palette: array<vec4f, 256>;
// Per global cell: zone id | edge distance << 16.
@group(0) @binding(3) var<storage, read> zoneCells: array<u32>;
// Per zone: hue shift (degrees), saturation and value factors, and 1 where it has a record.
@group(0) @binding(4) var<storage, read> recipes: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> out: array<u32>;
// The pages' ninth word, the strata (tilePages.ts, WP-2.74).
@group(0) @binding(6) var<storage, read> pageStrata: array<u32>;
${cutStoreWgsl()}
${CUT_NORMALS_STORE_WGSL}${CUT_SLOPE_STORE_WGSL}${GROUND_BITS_WGSL}${CUT_GROUND_STORE_WGSL}

const R: f32 = ${f(radius)};
const RELIEF: f32 = ${f(reliefScale)};
const TEXELS: i32 = ${TILE_TEXELS};
const SEGS: i32 = ${PAGE_SEGMENTS};
const EDGE: i32 = ${PAGE_EDGE};
const STEP: i32 = ${TILE_TEXELS / PAGE_SEGMENTS};
const GRID: i32 = ${grid};
const NO_LAKE: f32 = ${NO_LAKE};
const LAKE_DRY: f32 = ${f(LAKE_DRY)};
// The density byte as one multiply by the reciprocal, rounded once, as the CPU twin
// (tileMesh.ts, densityByte) takes it (D-431).
const INV_255: f32 = 1.0 / 255.0;
const SEA_ICE: u32 = ${Biome.SeaIce}u;
const SAND: vec3f = ${v3(WATER_BIOME_DRY_COLORS.sand)};
const ROCK: vec3f = ${v3(WATER_BIOME_DRY_COLORS.rock)};
const ZONED: bool = ${zoned};
const ZONE_N: i32 = ${n};
const NO_ZONE: u32 = ${NO_ZONE}u;
const EDGE_CELLS: f32 = ${f(ZONE_TUNING.edgeCells)};
const OUT_FLOATS: i32 = ${VERTEX_FLOATS};
const CUT: bool = ${cut};

fn entry(page: u32, i: i32, j: i32) -> vec4u {
  return pages[page * u32(GRID * 2) + u32(j * EDGE + i) * 2u];
}
fn shown(e: vec4u) -> f32 { return max(max(0.0, bitcast<f32>(e.x)), bitcast<f32>(e.y)); }
fn vertexDir(i: i32, j: i32) -> vec3f {
  let n = TEXELS << u32(job.level);
  return tileSampleDir(job.face, job.x * TEXELS + i * STEP, job.y * TEXELS + j * STEP, n);
}
// The smooth normal at vertex (i, j) of a page's surface (WP-2.42): from the page's slope.
fn pageNormal(page: u32, i: i32, j: i32, up: vec3f) -> vec3f {
  let s = pages[page * u32(GRID * 2) + u32(j * EDGE + i) * 2u + 1u];
  return normalize(up - bitcast<vec3f>(s.xyz));
}
// The parent surface's displayed height at an even vertex of this tile.
fn parentShown(i: i32, j: i32) -> f32 {
  if (job.level == 0) { return shown(entry(job.page, i, j)); }
  let qi = (job.x & 1) * (SEGS / 2);
  let qj = (job.y & 1) * (SEGS / 2);
  return shown(entry(job.parentPage, qi + i / 2, qj + j / 2));
}

${colorWgsl(reliefScale)}
${STRATA_WGSL}
// The zone's palette shift in global cell c (makeZoneShift).
fn zoneShiftCell(rgb: vec3f, c: u32) -> vec3f {
  let cell = zoneCells[c];
  let z = cell & 0xffffu;
  if (z == NO_ZONE || z >= arrayLength(&recipes)) { return rgb; }
  let r = recipes[z];
  if (r.w < 0.5) { return rgb; }
  let w = min(1.0, (f32(cell >> 16u) + 0.5) / EDGE_CELLS);
  let hsv = rgbToHsv(rgb);
  // Warm hues shift only toward orange (zoneLook.ts).
  let hue = select(r.x, abs(r.x), hsv.x < 50.0 || hsv.x > 330.0);
  return hsvToRgb(
    (hsv.x + w * hue + 360.0) % 360.0,
    min(1.0, hsv.y * (1.0 + w * (r.y - 1.0))),
    min(1.0, hsv.z * (1.0 + w * (r.z - 1.0))),
  );
}
${ZONE_BLEND_WGSL}
// The zone's palette shift at vertex (vi, vj), blended between the four global cells round it
// from its integer face coordinates (zoneBlendOfSample, WP-2.44; D-132). Face samples per edge
// times cells per edge stays under 2^32 (TILE_TEXELS · 2^MAX_TILE_LEVEL · ZONE_N, checked on
// the CPU).
fn zoneShift(rgb: vec3f, vi: i32, vj: i32) -> vec3f {
  if (!ZONED) { return rgb; }
  let samples = u32(TEXELS) << u32(job.level);
  let gx = u32(job.x * TEXELS + vi * STEP);
  let gy = u32(job.y * TEXELS + vj * STEP);
  return zoneBlend(rgb, u32(job.face), gx, gy, samples, u32(ZONE_N));
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let v = i32(gid.x);
  if (v >= ${TILE_VERTEX_COUNT}) { return; }
  // A skirt vertex is a copy of its edge vertex.
  var i = v % EDGE;
  var j = v / EDGE;
  if (v >= GRID) {
    let e = (v - GRID) / EDGE;
    let k = (v - GRID) % EDGE;
    i = select(select(SEGS, 0, e == 2), k, e < 2);
    j = select(select(SEGS, 0, e == 0), k, e > 1);
  }
  let here = entry(job.page, i, j);
  let slopeShore = pages[job.page * u32(GRID * 2) + u32(j * EDGE + i) * 2u + 1u];
  let h = bitcast<f32>(here.x);
  let level = bitcast<f32>(here.y);
  let mat = here.z;
  let water = select(-LAKE_DRY, max(-LAKE_DRY, level - h), level > NO_LAKE * 0.5);
  let forest = select(0.0, f32(mat >> 24u) * INV_255, h > 0.0);
  // No rock code (the sea): the word 0, as the CPU's strataAt gives it.
  let strataRaw = pageStrata[job.page * u32(GRID) + u32(j * EDGE + i)];
  let strataWord = select(strataRaw, 0u, strataCode(strataRaw) == 0u);

  // The morph target: the parent's heights at the even vertices the vertex lies between.
  var ia = i;
  var ja = j;
  var ib = i;
  var jb = j;
  if ((i & 1) == 1 && (j & 1) == 0) { ia = i - 1; ib = i + 1; }
  else if ((i & 1) == 0 && (j & 1) == 1) { ja = j - 1; jb = j + 1; }
  else if ((i & 1) == 1 && (j & 1) == 1) { ia = i - 1; ja = j - 1; ib = i + 1; jb = j + 1; }
  let parentDisp = (vertexDir(ia, ja) * parentShown(ia, ja) + vertexDir(ib, jb) * parentShown(ib, jb)) * 0.5;

  // The open ground's color in the biome view.
  let biome = mat & 0xffu;
  var rgb = seabed(h);
  if (h > 0.0) {
    rgb = palette[biome].xyz;
    if (biome <= SEA_ICE) { rgb = select(ROCK, SAND, h < 4.0); }
    rgb = zoneShift(rgb, i, j);
  }
  let color = toLinear(rgb);
  let farm = select(0.0, palette[biome].w, h > 0.0);

  // The shared grid's slot (cutGrid.ts, CUT_LAYOUT): the grid alone, heights shown, no morph target.
  if (CUT) {
    if (v >= GRID) { return; }
    let pair = slopePair(job.face, bitcast<vec3f>(slopeShore.xyz));
    storeCut(job.outBase + u32(v) * ${CUT_VERTEX_WORDS}u, array<f32, ${CUT_VALUES}>(
      h,
      water,
      bitcast<f32>(slopeShore.w),
      forest,
      bitcast<f32>(here.w),
      shown(here),
      select(0.0, parentShown(i, j), (i & 1) == 0 && (j & 1) == 0),
      pair.x,
      pair.y,
      0.0,
      color.x,
      color.y,
      color.z,
    ));
    storeGround(job.outBase + u32(v) * ${CUT_VERTEX_WORDS}u, packGround(mat, farm, vec2f(0.0), vec2f(0.0), 0u));
    // The smooth normals: the page's own, and the parent page's at an even vertex.
    let up = vertexDir(i, j);
    let own = pageNormal(job.page, i, j, up);
    var parent = own;
    if (job.level > 0 && (i & 1) == 0 && (j & 1) == 0) {
      let qi = (job.x & 1) * (SEGS / 2);
      let qj = (job.y & 1) * (SEGS / 2);
      parent = pageNormal(job.parentPage, qi + i / 2, qj + j / 2, up);
    }
    storeNormals(job.outBase + u32(v) * ${CUT_VERTEX_WORDS}u, own, parent);
    out[job.outBase + u32(v) * ${CUT_VERTEX_WORDS}u + ${CUT_STRATA}u] = strataWord;
    return;
  }
  let o = v * OUT_FLOATS;
  out[o] = bitcast<u32>(h);
  out[o + 1] = bitcast<u32>(water);
  out[o + 2] = slopeShore.w;
  out[o + 3] = bitcast<u32>(forest);
  out[o + 4] = here.w;
  out[o + 5] = bitcast<u32>(parentDisp.x);
  out[o + 6] = bitcast<u32>(parentDisp.y);
  out[o + 7] = bitcast<u32>(parentDisp.z);
  out[o + 8] = slopeShore.x;
  out[o + 9] = slopeShore.y;
  out[o + 10] = slopeShore.z;
  out[o + 11] = bitcast<u32>(color.x);
  out[o + 12] = bitcast<u32>(color.y);
  out[o + 13] = bitcast<u32>(color.z);
  out[o + 14] = bitcast<u32>(f32((mat >> 17u) & 15u) / 15.0);
  out[o + 15] = bitcast<u32>(f32((mat >> 21u) & 7u) / 7.0);
  out[o + 16] = bitcast<u32>(farm);
  out[o + 17] = bitcast<u32>(strataS(strataWord));
  out[o + 18] = bitcast<u32>(f32(strataCode(strataWord)));
}
`;
}

const meshKernel = (
  gpu: GpuContext,
  o: { radius: number; reliefScale: number; zones: number | null; cut?: boolean },
): LazyKernel =>
  new LazyKernel(
    gpu,
    kernelWgsl(o.radius, o.reliefScale, o.zones ?? 1, o.zones !== null, o.cut === true),
    'the coarse terrain tiles',
  );

/** The mesh kernel compiled ahead (`GpuContext.ahead`); `zones`: the zone map's cells a face. */
export const meshKernelAhead =
  (gpu: GpuContext, o: Parameters<typeof meshKernel>[1]) => (): Promise<unknown> =>
    meshKernel(gpu, o).ready();

/** Writes tile meshes' data buffers from pages. One per world. */
export class TileMeshKernel {
  private readonly kernel: LazyKernel;
  private readonly job: GPUBuffer;
  private readonly palette: GPUBuffer;
  private readonly zoneCells: GPUBuffer;
  private readonly recipes: GPUBuffer;

  constructor(
    private readonly gpu: GpuContext,
    private readonly pool: TilePagePool,
    opts: {
      radius: number;
      reliefScale: number;
      zones?: ZoneTable | null;
      /** Write the shared grid's slots (cutGrid.ts) instead of a mesh's own buffer (WP-2.13c). */
      cut?: boolean;
    },
  ) {
    const z = opts.zones ?? null;
    if (z && TILE_TEXELS * 2 ** MAX_TILE_LEVEL * z.n >= 2 ** 32)
      throw new RangeError(`Zone cells of ${z.n} per face edge overflow the kernel's integers`);
    this.kernel = meshKernel(gpu, { ...opts, zones: z?.n ?? null });
    this.job = gpu.storage(32, 'tiles.meshJob');
    this.palette = gpu.storageFrom(landColorTable(), 'tiles.palette');
    if (z) {
      const cells = new Uint32Array(z.zones.zone.length);
      for (let c = 0; c < cells.length; c++) cells[c] = z.zones.zone[c]! | (z.zones.edge[c]! << 16);
      this.zoneCells = gpu.storageFrom(cells, 'tiles.zoneCells');
      let count = 0;
      for (let c = 0; c < z.zones.zone.length; c++)
        if (z.zones.zone[c]! !== NO_ZONE) count = Math.max(count, z.zones.zone[c]! + 1);
      const rec = new Float32Array(Math.max(1, count) * 4);
      for (let k = 0; k < count; k++) {
        const r = z.zones.records[k]?.recipe;
        if (r) rec.set([r.hue, r.saturation, r.value, 1], k * 4);
      }
      this.recipes = gpu.storageFrom(rec, 'tiles.zoneRecipes');
    } else {
      this.zoneCells = gpu.storage(4, 'tiles.zoneCells');
      this.recipes = gpu.storage(16, 'tiles.zoneRecipes');
    }
  }

  /** A buffer for one mesh's data: a vertex buffer the kernel can write. */
  createOutput(): GPUBuffer {
    return this.gpu.device.createBuffer({
      label: 'tiles.meshData',
      size: MESH_DATA_BYTES,
      usage:
        GPUBufferUsage.VERTEX |
        GPUBufferUsage.STORAGE |
        GPUBufferUsage.COPY_SRC |
        GPUBufferUsage.COPY_DST,
    });
  }

  /**
   * Writes tile `t`'s mesh data into `out` from its page and its parent's (its own for
   * level 0), and submits it, so it is done before the next frame draws.
   */
  build(t: TileKey, page: number, parentPage: number, out: GPUBuffer, outBase = 0): void {
    // Earlier recorded work first: the job's write goes onto the queue at once.
    this.gpu.flush();
    this.gpu.write(
      this.job,
      new Int32Array([t.face, t.level, t.x, t.y, page, parentPage, outBase, 0]),
    );
    this.gpu.dispatch(
      this.kernel.pipeline,
      [
        this.pool.buffer,
        this.job,
        this.palette,
        this.zoneCells,
        this.recipes,
        out,
        this.pool.strata,
      ],
      [Math.ceil(TILE_VERTEX_COUNT / WORKGROUP_SIZE), 1, 1],
    );
    this.gpu.flush();
  }

  /** Resolves once the kernel is compiled; a page waits for it before it builds the first mesh. */
  ready(): Promise<void> {
    return this.kernel.ready();
  }

  dispose(): void {
    for (const b of [this.job, this.palette, this.zoneCells, this.recipes]) b.destroy();
  }
}
