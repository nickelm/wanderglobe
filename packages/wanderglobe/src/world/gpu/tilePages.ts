/**
 * GPU tile pages (P-017 package 3, WP-2.12b): what a tile's mesh reads, kept on
 * the GPU instead of read back.
 *
 * The synthesizer writes a batch of tiles at full resolution (TILE_STRIDE²
 * samples each) into a buffer of its own. The page kernel reduces each tile
 * that wants a page to its vertex grid, one entry every PAGE_STEP samples
 * ((PAGE_SEGMENTS + 1)² entries, the grid of a tile mesh), and derives there,
 * from the full-resolution samples around each vertex, what `buildTileMesh`
 * derives on the CPU: the slope of the displayed surface, the distance to the
 * coast (or to a lake's shore where that is nearer), and the forest edge density
 * the canopy shell rises on. A second kernel sums each page up for the
 * selection: the displayed height range over the vertices and over each
 * quadrant (the morph target of the child in that quadrant), the densest
 * forest on land, and the mesh's geometric error against the samples (WP-2.13a).
 *
 * A page entry is eight 32-bit words:
 *   0 height    f32, raw height at the vertex (m; negative under the sea)
 *   1 lake      f32, lake level (m): the highest of the 2 × 2 samples from the
 *               vertex, capped at their lowest shown surface plus LAKE_SPILL (WP-2.135),
 *               or NO_LAKE (as `lakeSampler` on the CPU)
 *   2 material  u32, the vertex's sample's packed material (tileSynth.ts)
 *   3 inner     f32, forest edge density: the least density at the vertex and
 *               its eight grid neighbors (`forestInner`)
 *   4–6 slope   f32 × 3, the gradient of the displayed height (m per m) as a
 *               tangent vector in planet coordinates
 *   7 shore     f32, signed distance to the coastline (m; positive at sea),
 *               or to a lake's shore where nearer
 *   8 strata    u32, the vertex's sample's stratigraphic coordinate and rock code
 *               (tileSynth.ts, `encodeStrata`; WP-2.74, D-419), in a plane of its own
 *               (`TilePagePool.strata`, one word per entry), since the first eight words
 *               are read as two vec4s
 *
 * The derivation follows `buildTileMesh` with lake shores on, the biome view and
 * no edits: tiles with edits, deeper levels and the debug views are built on the
 * CPU. Directions are float32 here and float64 there, so slopes and coast
 * distances agree to about 10⁻⁴ of their size, heights and materials exactly.
 */
import { TILE_BORDER, TILE_STRIDE, TILE_TEXELS } from '../../core/tiles';
import type { TileKey } from '../../core/tiles';
import type { GpuContext } from './gpuContext';
import { LazyKernel, WORKGROUP_SIZE } from './gpuContext';
import { FACE_WGSL } from './gridWgsl';
import { NO_LAKE, TILE_SAMPLE_DIR_WGSL } from './tileSynth';
import type { TileData } from './tileSynth';
import { TileCover } from '../biomes';

/** Grid segments per page edge: the tile mesh's (TILE_SEGMENTS in quadtree.ts). */
export const PAGE_SEGMENTS = 64;
/** Vertices per page edge. */
export const PAGE_EDGE = PAGE_SEGMENTS + 1;
/** Entries per page. */
export const PAGE_ENTRIES = PAGE_EDGE * PAGE_EDGE;
/** Samples between page entries. */
export const PAGE_STEP = TILE_TEXELS / PAGE_SEGMENTS;
/** 32-bit words per entry in the pool's main buffer (see the module doc). */
export const PAGE_WORDS = 8;
/** Bytes per page: the main buffer's eight words and the strata plane's ninth (WP-2.74). */
export const PAGE_BYTES = PAGE_ENTRIES * (PAGE_WORDS + 1) * 4;
/** Bytes per page in the main buffer. */
const PAGE_MAIN_BYTES = PAGE_ENTRIES * PAGE_WORDS * 4;
/**
 * Floats per page summary: displayed height range [min, max], then the range of each
 * quadrant q = qy · 2 + qx over its 33 × 33 vertices, then the densest forest on land, then
 * the mesh's geometric error (`error` in PageSummary).
 */
export const SUMMARY_FLOATS = 12;
/** Signed lake depth for vertices with no lake near (m), as `LAKE_DRY` in tileMesh.ts. */
const LAKE_DRY = 50;
/**
 * The most a lake's drawn level stands over the shown surface of any of the 2 × 2 samples it is
 * drawn between (m; WP-2.135, D-753): the level is the highest of the four, but no higher than
 * the lowest of their own surfaces (the sea flat at 0, a lake at its level, else the ground) by
 * this. Without the cap a sample's level spread over the whole cell toward a dry neighbor
 * standing meters lower — a marsh's fringe or a lake's reach whose table lay above the ground
 * beside it drew a flat sheet of water ending in a wall: a pool perched above the ground.
 */
export const LAKE_SPILL = 0.3;

/**
 * The lake level drawn between the 2 × 2 samples from index `i00` of `data` (its height and lake
 * arrays): the highest of their levels, capped at the lowest of their shown surfaces plus
 * `LAKE_SPILL` (WP-2.135). NO_LAKE where none of the four has a level.
 */
export function capSpill(data: Pick<TileData, 'height' | 'lake'>, i00: number): number {
  const h = data.height;
  const l = data.lake;
  const i10 = i00 + 1;
  const i01 = i00 + TILE_STRIDE;
  const i11 = i01 + 1;
  const level = Math.max(l[i00]!, l[i10]!, l[i01]!, l[i11]!);
  const shown = (i: number) => Math.max(0, h[i]!, l[i]!);
  // In float32, as the kernels add it, so the CPU's level matches theirs bit for bit.
  const rim = Math.min(shown(i00), shown(i10), shown(i01), shown(i11));
  return Math.min(level, Math.fround(rim + Math.fround(LAKE_SPILL)));
}

/**
 * The same in WGSL: each argument a sample's (height, lake level) as raw bits, the first two
 * words of its slot. Shared by the page kernel and the detail kernel.
 */
export const SPILL_WGSL = /* wgsl */ `
fn shownBits(s: vec2u) -> f32 { return max(max(0.0, bitcast<f32>(s.x)), bitcast<f32>(s.y)); }
fn spillCap(a: vec2u, b: vec2u, c: vec2u, d: vec2u) -> f32 {
  let level = max(max(bitcast<f32>(a.y), bitcast<f32>(b.y)), max(bitcast<f32>(c.y), bitcast<f32>(d.y)));
  let rim = min(min(shownBits(a), shownBits(b)), min(shownBits(c), shownBits(d)));
  return min(level, rim + ${String(LAKE_SPILL)});
}
`;
/** Largest coast distance kept (m), as `SHORE_CLAMP` in tileMesh.ts. */
const SHORE_CLAMP = 5000;

/** A tile's page, read back for tests and tools. */
export interface PageData {
  height: Float32Array;
  lake: Float32Array;
  material: Uint32Array;
  inner: Float32Array;
  slope: Float32Array;
  shore: Float32Array;
  /** The strata words (tileSynth.ts, `decodeStrata`). */
  strata: Uint32Array;
}

/** A page's summary. */
export interface PageSummary {
  minHeight: number;
  maxHeight: number;
  /** [min, max] of each quadrant, q = qy · 2 + qx. */
  quadrant: [number, number][];
  forestMax: number;
  /**
   * The mesh's geometric error from its data (m, displayed heights, before exaggeration;
   * D-094, WP-2.13a): the largest vertical distance between the page's vertex grid, split
   * into triangles as the mesh is, and the full-resolution samples the page was made from
   * (four per vertex spacing), each shown as the mesh shows it (the sea flat at 0, a lake
   * at its level). `meshDataError` computes the same on the CPU.
   */
  error: number;
}

export function readSummary(f: Float32Array, i = 0): PageSummary {
  const o = i * SUMMARY_FLOATS;
  return {
    minHeight: f[o]!,
    maxHeight: f[o + 1]!,
    quadrant: [0, 1, 2, 3].map((q) => [f[o + 2 + q * 2]!, f[o + 3 + q * 2]!] as [number, number]),
    forestMax: f[o + 10]!,
    error: f[o + 11]!,
  };
}

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

const JOB_WORDS = 8;

const pageWgsl = (radius: number) => /* wgsl */ `${FACE_WGSL}${SPILL_WGSL}
${TILE_SAMPLE_DIR_WGSL}
struct Job { face: i32, level: i32, x: i32, y: i32, slot: u32, page: u32, pad0: u32, pad1: u32 };
@group(0) @binding(0) var<storage, read> samples: array<vec4u>;
@group(0) @binding(1) var<storage, read> jobs: array<Job>;
@group(0) @binding(2) var<storage, read_write> pages: array<vec4u>;
@group(0) @binding(3) var<storage, read_write> strata: array<u32>;

const R: f32 = ${f(radius)};
const STRIDE: i32 = ${TILE_STRIDE};
const BORDER: i32 = ${TILE_BORDER};
const TEXELS: i32 = ${TILE_TEXELS};
const SEGS: i32 = ${PAGE_SEGMENTS};
const EDGE: i32 = ${PAGE_EDGE};
const STEP: i32 = ${PAGE_STEP};
const NO_LAKE: f32 = ${NO_LAKE};
const LAKE_DRY: f32 = ${f(LAKE_DRY)};
const SHORE_CLAMP: f32 = ${f(SHORE_CLAMP)};
const MARSH: u32 = ${TileCover.Marsh}u;
// The density byte as one multiply by the reciprocal, rounded once: a true divide differs
// by an ULP from what the backends compile "/ 255.0" into, and the CPU twin (tileMesh.ts,
// densityByte) multiplies the same constant (D-431).
const INV_255: f32 = 1.0 / 255.0;

var<private> job: Job;

fn sampleAt(x: i32, y: i32) -> vec4u {
  let cx = clamp(x, -BORDER, TEXELS + BORDER);
  let cy = clamp(y, -BORDER, TEXELS + BORDER);
  return samples[job.slot * u32(STRIDE * STRIDE) + u32((cy + BORDER) * STRIDE + cx + BORDER)];
}
// The raw height at a sample, clamped into the border (bilinear at whole samples on the CPU).
fn raw(x: i32, y: i32) -> f32 { return bitcast<f32>(sampleAt(x, y).x); }
// The lake level at a sample: the highest of the 2 × 2 from it, no higher than the lowest of
// their shown surfaces by LAKE_SPILL (lakeLevel on the CPU, WP-2.135).
fn lake(x: i32, y: i32) -> f32 {
  let x0 = clamp(x, -BORDER, TEXELS + BORDER - 1);
  let y0 = clamp(y, -BORDER, TEXELS + BORDER - 1);
  return spillCap(sampleAt(x0, y0).xy, sampleAt(x0 + 1, y0).xy, sampleAt(x0, y0 + 1).xy,
    sampleAt(x0 + 1, y0 + 1).xy);
}
// The displayed height: the sea flat at 0, lakes at their level.
fn flat(x: i32, y: i32) -> f32 { return max(max(0.0, raw(x, y)), lake(x, y)); }
fn depth(x: i32, y: i32) -> f32 {
  let l = lake(x, y);
  return select(-LAKE_DRY, l - raw(x, y), l > NO_LAKE * 0.5);
}
// The same under the level \`own\` where no level is known: a step to -LAKE_DRY there would read
// as a steep shore a few meters off (buildTileMesh's \`under\`).
fn depthBy(own: f32, x: i32, y: i32) -> f32 {
  let l = lake(x, y);
  return select(own, l, l > NO_LAKE * 0.5) - raw(x, y);
}
fn density(m: u32) -> f32 { return f32(m >> 24u) * INV_255; }
fn vertexDir(i: i32, j: i32) -> vec3f {
  let n = TEXELS << u32(job.level);
  return tileSampleDir(job.face, job.x * TEXELS + i * STEP, job.y * TEXELS + j * STEP, n);
}
// The canopy shell's density at a vertex: the forest on land.
fn shellForest(i: i32, j: i32) -> f32 {
  let s = sampleAt(i * STEP, j * STEP);
  return select(0.0, density(s.z), bitcast<f32>(s.x) > 0.0);
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let v = i32(gid.x);
  if (v >= EDGE * EDGE) { return; }
  job = jobs[gid.z];
  let i = v % EDGE;
  let j = v / EDGE;
  let sx = i * STEP;
  let sy = j * STEP;
  let here = sampleAt(sx, sy);
  let h = bitcast<f32>(here.x);
  let mat = here.z;

  // Tangents and meters per sample step from the vertex grid, one-sided on the edges.
  let iu0 = max(i - 1, 0);
  let iu1 = min(i + 1, SEGS);
  let jv0 = max(j - 1, 0);
  let jv1 = min(j + 1, SEGS);
  var tu = vertexDir(iu1, j) - vertexDir(iu0, j);
  var tv = vertexDir(i, jv1) - vertexDir(i, jv0);
  let du = length(tu) * R / f32((iu1 - iu0) * STEP);
  let dv = length(tv) * R / f32((jv1 - jv0) * STEP);
  tu = normalize(tu);
  tv = normalize(tv);
  let sU = (flat(sx + 1, sy) - flat(sx - 1, sy)) / (2.0 * du);
  let sV = (flat(sx, sy + 1) - flat(sx, sy - 1)) / (2.0 * dv);
  let slope = tu * sU + tv * sV;

  // Coast distance from the raw height and its gradient.
  let rU = (raw(sx + 1, sy) - raw(sx - 1, sy)) / (2.0 * du);
  let rV = (raw(sx, sy + 1) - raw(sx, sy - 1)) / (2.0 * dv);
  var shore = clamp(-h / max(length(vec2f(rU, rV)), 1e-6), -SHORE_CLAMP, SHORE_CLAMP);
  let level = lake(sx, sy);
  if (level > NO_LAKE * 0.5) {
    let lU = (depthBy(level, sx + 1, sy) - depthBy(level, sx - 1, sy)) / (2.0 * du);
    let lV = (depthBy(level, sx, sy + 1) - depthBy(level, sx, sy - 1)) / (2.0 * dv);
    let toLake = depth(sx, sy) / max(length(vec2f(lU, lV)), 1e-6);
    // Only near an actual shore: dry ground within two samples.
    var shoreNear = false;
    for (var k = 0; k < 25; k++) {
      if (depth(sx + k % 5 - 2, sy + k / 5 - 2) <= 0.0) { shoreNear = true; }
    }
    // Marsh pools (marsh ground off the global lake's cells) keep the sea's distance.
    let pool = (mat & 0xffu) == MARSH && ((mat >> 16u) & 1u) == 0u;
    if (!pool && shoreNear && abs(toLake) < abs(shore)) {
      shore = clamp(toLake, -SHORE_CLAMP, SHORE_CLAMP);
    }
  }

  // The least density around the vertex: its grid neighbors, or beyond the tile's edge
  // the data's own density, clamped into the border.
  var inner = shellForest(i, j);
  for (var k = 0; k < 9; k++) {
    let ni = i + k % 3 - 1;
    let nj = j + k / 3 - 1;
    if (ni >= 0 && nj >= 0 && ni <= SEGS && nj <= SEGS) {
      inner = min(inner, shellForest(ni, nj));
    } else {
      inner = min(inner, density(sampleAt(ni * STEP, nj * STEP).z));
    }
  }

  let at = job.page * u32(EDGE * EDGE * 2) + u32(v) * 2u;
  pages[at] = vec4u(here.x, bitcast<u32>(level), mat, bitcast<u32>(inner));
  pages[at + 1u] = vec4u(bitcast<vec3u>(slope), bitcast<u32>(shore));
  strata[job.page * u32(EDGE * EDGE) + u32(v)] = here.w;
}
`;

const SUMMARY_WGSL = /* wgsl */ `
struct Job { face: i32, level: i32, x: i32, y: i32, slot: u32, page: u32, pad0: u32, pad1: u32 };
@group(0) @binding(0) var<storage, read> pages: array<vec4u>;
@group(0) @binding(1) var<storage, read> jobs: array<Job>;
@group(0) @binding(2) var<storage, read_write> summaries: array<f32>;
@group(0) @binding(3) var<storage, read> samples: array<vec4u>;

const EDGE: u32 = ${PAGE_EDGE}u;
const SEGS: u32 = ${PAGE_SEGMENTS}u;
const HALF: u32 = ${PAGE_SEGMENTS / 2}u;
const STEP: u32 = ${PAGE_STEP}u;
const STRIDE: u32 = ${TILE_STRIDE}u;
const BORDER: u32 = ${TILE_BORDER}u;
const BIG: f32 = 3.0e38;
// The density byte as one multiply by the reciprocal, like the page kernel (D-431).
const INV_255: f32 = 1.0 / 255.0;
// Per thread: min and max overall and per quadrant, the forest maximum and the error.
var<workgroup> acc: array<array<f32, 12>, ${WORKGROUP_SIZE}>;

fn vertexShown(page: u32, i: u32, j: u32) -> f32 {
  let e = pages[page * EDGE * EDGE * 2u + (j * EDGE + i) * 2u];
  return max(max(0.0, bitcast<f32>(e.x)), bitcast<f32>(e.y));
}
// A sample as the mesh shows it: the sea flat at 0, a lake at the sample's own level.
fn sampleShown(slot: u32, sx: u32, sy: u32) -> f32 {
  let s = samples[slot * STRIDE * STRIDE + (sy + BORDER) * STRIDE + sx + BORDER];
  return max(max(0.0, bitcast<f32>(s.x)), bitcast<f32>(s.y));
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(local_invocation_index) lid: u32, @builtin(workgroup_id) wid: vec3u) {
  let job = jobs[wid.x];
  var a: array<f32, 12>;
  for (var q = 0u; q < 5u; q++) { a[q * 2u] = BIG; a[q * 2u + 1u] = -BIG; }
  a[10] = 0.0;
  a[11] = 0.0;
  // The error: each quad's samples against its two triangles, split along (i, j)–(i+1, j+1)
  // as buildTileIndex splits them.
  for (var q = lid; q < SEGS * SEGS; q += ${WORKGROUP_SIZE}u) {
    let i = q % SEGS;
    let j = q / SEGS;
    let h00 = vertexShown(job.page, i, j);
    let h10 = vertexShown(job.page, i + 1u, j);
    let h11 = vertexShown(job.page, i + 1u, j + 1u);
    let h01 = vertexShown(job.page, i, j + 1u);
    for (var k = 0u; k < (STEP + 1u) * (STEP + 1u); k++) {
      let di = k % (STEP + 1u);
      let dj = k / (STEP + 1u);
      let fx = f32(di) / f32(STEP);
      let fy = f32(dj) / f32(STEP);
      var mesh = h00 + fy * (h01 - h00) + fx * (h11 - h01);
      if (fx >= fy) { mesh = h00 + fx * (h10 - h00) + fy * (h11 - h10); }
      let d = abs(sampleShown(job.slot, i * STEP + di, j * STEP + dj) - mesh);
      a[11] = max(a[11], d);
    }
  }
  for (var v = lid; v < EDGE * EDGE; v += ${WORKGROUP_SIZE}u) {
    let e = pages[job.page * EDGE * EDGE * 2u + v * 2u];
    let h = bitcast<f32>(e.x);
    let shown = max(max(0.0, h), bitcast<f32>(e.y));
    a[0] = min(a[0], shown);
    a[1] = max(a[1], shown);
    let i = v % EDGE;
    let j = v / EDGE;
    for (var q = 0u; q < 4u; q++) {
      let qi = (q % 2u) * HALF;
      let qj = (q / 2u) * HALF;
      if (i >= qi && i <= qi + HALF && j >= qj && j <= qj + HALF) {
        a[2u + q * 2u] = min(a[2u + q * 2u], shown);
        a[3u + q * 2u] = max(a[3u + q * 2u], shown);
      }
    }
    if (h > 0.0) { a[10] = max(a[10], f32(e.z >> 24u) * INV_255); }
  }
  acc[lid] = a;
  workgroupBarrier();
  for (var s = ${WORKGROUP_SIZE / 2}u; s > 0u; s = s / 2u) {
    if (lid < s) {
      var m = acc[lid];
      let o = acc[lid + s];
      for (var k = 0u; k < 5u; k++) {
        m[k * 2u] = min(m[k * 2u], o[k * 2u]);
        m[k * 2u + 1u] = max(m[k * 2u + 1u], o[k * 2u + 1u]);
      }
      m[10] = max(m[10], o[10]);
      m[11] = max(m[11], o[11]);
      acc[lid] = m;
    }
    workgroupBarrier();
  }
  if (lid == 0u) {
    for (var k = 0u; k < 12u; k++) { summaries[wid.x * ${SUMMARY_FLOATS}u + k] = acc[0][k]; }
  }
}
`;

/**
 * The CPU's twin of the summary's `error` for a tile's data (m): the largest vertical distance
 * between the vertex grid (one vertex every PAGE_STEP samples, a lake at the highest level of
 * the 2 × 2 samples from it, split into triangles along (i, j)–(i+1, j+1)) and the samples, each
 * shown with the sea flat and a lake at its own level. In float64; the GPU's is float32.
 */
export function dataTileError(data: TileData): number {
  const at = (x: number, y: number) => (y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER;
  const h = data.height;
  const l = data.lake;
  const vertex = (i: number, j: number) => {
    const x = i * PAGE_STEP;
    const y = j * PAGE_STEP;
    const lake = capSpill(data, at(x, y));
    return Math.max(0, h[at(x, y)]!, lake);
  };
  let error = 0;
  for (let j = 0; j < PAGE_SEGMENTS; j++) {
    for (let i = 0; i < PAGE_SEGMENTS; i++) {
      const h00 = vertex(i, j);
      const h10 = vertex(i + 1, j);
      const h11 = vertex(i + 1, j + 1);
      const h01 = vertex(i, j + 1);
      for (let dj = 0; dj <= PAGE_STEP; dj++) {
        for (let di = 0; di <= PAGE_STEP; di++) {
          const fx = di / PAGE_STEP;
          const fy = dj / PAGE_STEP;
          const mesh =
            fx >= fy
              ? h00 + fx * (h10 - h00) + fy * (h11 - h10)
              : h00 + fy * (h01 - h00) + fx * (h11 - h01);
          const k = at(i * PAGE_STEP + di, j * PAGE_STEP + dj);
          error = Math.max(error, Math.abs(Math.max(0, h[k]!, l[k]!) - mesh));
        }
      }
    }
  }
  return error;
}

/** A tile to page: its key, its slot in the synthesizer's batch and its page. */
export interface PageJob {
  key: TileKey;
  slot: number;
  page: number;
}

/** Bytes of one tile's full-resolution samples on the GPU: TILE_STRIDE² vec4u, as the synthesizer writes them. */
export const SAMPLE_TILE_BYTES = TILE_STRIDE * TILE_STRIDE * 16;

/**
 * Tiles' full-resolution samples kept on the GPU (WP-2.14b): what the detail kernel
 * (render/common/terrain/detailKernel.ts) reads to write the finest tiles, the level-6
 * ancestors of levels 7 and up and the tiles with edits. Each entry is a copy of the
 * synthesizer's batch slot (height, lake level, material, strata per sample). The caller allocates
 * entries, as for pages.
 */
export class TileSamplePool {
  readonly buffer: GPUBuffer;

  constructor(
    gpu: GpuContext,
    readonly capacity: number,
  ) {
    this.buffer = gpu.storage(capacity * SAMPLE_TILE_BYTES, 'tiles.samplePool');
  }

  dispose(): void {
    this.buffer.destroy();
  }
}

const pageKernel = (gpu: GpuContext, radius: number): LazyKernel =>
  new LazyKernel(gpu, pageWgsl(radius), 'the terrain pages');
const summaryKernel = (gpu: GpuContext): LazyKernel =>
  new LazyKernel(gpu, SUMMARY_WGSL, 'the pages summary');

/** The kernels of a pool of a planet's pages, to be compiled ahead (`GpuContext.ahead`). */
export const pageKernelsAhead = (gpu: GpuContext, radius: number): (() => Promise<unknown>)[] => [
  () => pageKernel(gpu, radius).ready(),
  () => summaryKernel(gpu).ready(),
];

/**
 * A pool of pages in one GPU buffer, and the kernels that fill them. The
 * caller allocates page indices (the renderer's page cache) and keeps the
 * pool alive while meshes read it.
 */
export class TilePagePool {
  readonly buffer: GPUBuffer;
  /** The pages' ninth word, the strata (WP-2.74): one u32 per entry, PAGE_ENTRIES per page. */
  readonly strata: GPUBuffer;
  private readonly pageKernel: LazyKernel;
  private readonly summaryKernel: LazyKernel;

  constructor(
    private readonly gpu: GpuContext,
    readonly capacity: number,
    radius: number,
  ) {
    this.buffer = gpu.storage(capacity * PAGE_MAIN_BYTES, 'tiles.pages');
    this.strata = gpu.storage(capacity * PAGE_ENTRIES * 4, 'tiles.pageStrata');
    this.pageKernel = pageKernel(gpu, radius);
    this.summaryKernel = summaryKernel(gpu);
  }

  /** Resolves once the kernels are compiled; a page waits for it before it writes the first. */
  async ready(): Promise<void> {
    await Promise.all([this.pageKernel.ready(), this.summaryKernel.ready()]);
  }

  /**
   * Records the page and summary kernels for `jobs` over the synthesizer's batch
   * `samples` (TILE_STRIDE² vec4u per slot). Returns the summaries' buffer
   * (SUMMARY_FLOATS per job, in job order); the caller reads and destroys it.
   */
  write(samples: GPUBuffer, jobs: readonly PageJob[]): GPUBuffer {
    const words = new Int32Array(Math.max(1, jobs.length) * JOB_WORDS);
    jobs.forEach((j, n) => {
      if (j.page < 0 || j.page >= this.capacity) throw new RangeError(`Page ${j.page}`);
      words.set([j.key.face, j.key.level, j.key.x, j.key.y, j.slot, j.page, 0, 0], n * JOB_WORDS);
    });
    const jobBuf = this.gpu.storageFrom(words, 'tiles.pageJobs');
    const summaries = this.gpu.storage(
      Math.max(1, jobs.length) * SUMMARY_FLOATS * 4,
      'tiles.summaries',
    );
    if (jobs.length > 0) {
      this.gpu.dispatch(
        this.pageKernel.pipeline,
        [samples, jobBuf, this.buffer, this.strata],
        [Math.ceil(PAGE_ENTRIES / WORKGROUP_SIZE), 1, jobs.length],
      );
      this.gpu.dispatch(
        this.summaryKernel.pipeline,
        [this.buffer, jobBuf, summaries, samples],
        [jobs.length, 1, 1],
      );
    }
    this.gpu.flush();
    jobBuf.destroy();
    return summaries;
  }

  /** Reads a page back (tests and tools). */
  async read(page: number): Promise<PageData> {
    const raw = await this.gpu.read(this.buffer, PAGE_MAIN_BYTES, page * PAGE_MAIN_BYTES);
    const strata = new Uint32Array(
      await this.gpu.read(this.strata, PAGE_ENTRIES * 4, page * PAGE_ENTRIES * 4),
    );
    const u = new Uint32Array(raw);
    const fl = new Float32Array(raw);
    const n = PAGE_ENTRIES;
    const out: PageData = {
      height: new Float32Array(n),
      lake: new Float32Array(n),
      material: new Uint32Array(n),
      inner: new Float32Array(n),
      slope: new Float32Array(n * 3),
      shore: new Float32Array(n),
      strata,
    };
    for (let v = 0; v < n; v++) {
      const o = v * PAGE_WORDS;
      out.height[v] = fl[o]!;
      out.lake[v] = fl[o + 1]!;
      out.material[v] = u[o + 2]!;
      out.inner[v] = fl[o + 3]!;
      out.slope.set([fl[o + 4]!, fl[o + 5]!, fl[o + 6]!], v * 3);
      out.shore[v] = fl[o + 7]!;
    }
    return out;
  }

  dispose(): void {
    this.buffer.destroy();
    this.strata.destroy();
  }
}
