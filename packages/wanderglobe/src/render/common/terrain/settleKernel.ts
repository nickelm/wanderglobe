/**
 * The settle pass on the GPU (WP-2.94b part 3, D-492, D-578 (b); the CPU reference and the
 * figures in world/edits/settle.ts), built at load: the residual pages (world/edits/residual.ts)
 * that the detail kernel, its CPU twin and `HeightService` add to the stack's surface.
 *
 * It lives beside the detail kernel because the surface it settles is the drawn one: the data
 * tiles' samples by Catmull-Rom and the render detail at the finest level (`detailed`), then the
 * stack's edits, all from the detail kernel's WGSL (`DETAIL_DATA_WGSL`, `DETAIL_ANCHOR_WGSL`) and its
 * jobs (`detailJob` for the level-8 tile, one anchor cell, holding the nodes).
 *
 * **One patch** (`SettlePatch`): the input pass writes the base, the final surface and the held
 * nodes of each of the patch's blocks, by the level-8 tile holding it; then the planes of one
 * buffer carry the pass's steps, one entry point each, as `settlePatch` takes them: the masks,
 * the free nodes, the thermal iterations (two dispatches each, in gather form), the diffusion,
 * the distance to the free nodes' edge and the quantized residual, read back for the own blocks.
 * Float32 throughout; the CPU reference stores every value in float32 too, and the two agree
 * but for rounding (D-579 (a): a decimeter at a node between machines).
 *
 * **The world** (`bakeResidual`): the bank blocks (world/networks/settleBlocks.ts) grouped in
 * patches of a level-9 tile, the data tiles synthesized into a sample pool of the pass's own as
 * the patches need them.
 */
import { CubeFace, cubeFaceUvToDirection } from '../../../core/coords';
import { tileKey, tileKeyString } from '../../../core/tiles';
import type { TileKey } from '../../../core/tiles';
import {
  BLOCK_NODES,
  blockOf,
  patchBlocks,
  RASTER_BLOCKS,
  SETTLE,
} from '../../../world/edits/settle';
import type { SettlePatch } from '../../../world/edits/settle';
import { ResidualPages } from '../../../world/edits/residual';
import { EDIT_LISTS_WGSL, EDITS_WGSL } from '../../../world/edits/gpuEdits';
import type { GpuContext } from '../../../world/gpu/gpuContext';
import { LINEAR_ID_WGSL, linearGroups } from '../../../world/gpu/gpuContext';
import { NOISE_WGSL } from '../../../world/gpu/noiseWgsl';
import { SAMPLE_TILE_BYTES, TileSamplePool } from '../../../world/gpu/tilePages';
import type { TileSynthesizer } from '../../../world/gpu/tileSynth';
import { cutLocalRasterWgsl } from './cutGrid';
import {
  ANCHOR_CELLS,
  DETAIL_ANCHOR_WGSL,
  DETAIL_COMMON_WGSL,
  DETAIL_DATA_WGSL,
  DETAIL_HEADER_WGSL,
  detailJob,
  permWords,
  warpWgsl,
  withFormsWgsl,
} from './detailKernel';
import { deformWgsl } from '../../../world/edits/deform';
import type { DetailOptions } from './detailKernel';

/** The planes of a patch's node buffer, N words each. */
export const PLANE = {
  base: 0,
  final: 1,
  held: 2,
  flags: 3,
  nearX: 4,
  free: 5,
  h0: 6,
  h1: 7,
  out: 8,
  sum: 9,
  d0: 10,
  d1: 11,
  q: 12,
} as const;
const PLANES = 13;
/** Words per block in the block table: eight neighbors, four step lengths, candidate. */
const BLK_WORDS = 13;
/** Words per item of the input pass: slot, column, row, flags (1 opened, 2 candidate). */
const ITEM_WORDS = 4;
/** Nodes per raster edge of a level-8 tile (an anchor cell): SETTLE.cells / 256. */
const ANCHOR_NODES = SETTLE.cells / ANCHOR_CELLS;
/** The level the settle surface takes its render detail at: the finest. */
const SURFACE_LEVEL = 12;

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : String(x));

/** The input pass of a world, with its big forms (WP-2.155). */
const inputOf = (opts: DetailOptions): string =>
  opts.forms ? withFormsWgsl(inputWgsl(opts.radius)) : inputWgsl(opts.radius);

/** The input pass: the base, the final surface and the held nodes of a job's blocks. */
function inputWgsl(radius: number): string {
  return /* wgsl */ `${DETAIL_HEADER_WGSL}
@group(0) @binding(0) var<storage, read> samples: array<vec4u>;
@group(0) @binding(1) var<storage, read> job: array<u32>;
@group(0) @binding(2) var<storage, read> perm: array<u32>;
@group(0) @binding(3) var<storage, read> items: array<u32>;
@group(0) @binding(4) var<storage, read_write> nd: array<u32>;
struct Params { n: u32, count: u32, pad0: u32, pad1: u32 };
@group(0) @binding(5) var<uniform> P: Params;
${DETAIL_COMMON_WGSL}
fn eTally(n: u32) {}
${LINEAR_ID_WGSL}
${NOISE_WGSL}
${cutLocalRasterWgsl(radius)}
${EDIT_LISTS_WGSL}
${EDITS_WGSL}
${deformWgsl(radius)}
${warpWgsl(radius)}
const ANCHOR_CELLS: i32 = ${ANCHOR_CELLS};
${DETAIL_DATA_WGSL}
${DETAIL_ANCHOR_WGSL}
const CELLS: i32 = ${SETTLE.cells};
const ANCHOR_NODES: i32 = ${ANCHOR_NODES};
const MARGIN: i32 = ${SETTLE.faceMargin};

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let id = linearId(gid, nwg);
  if (id >= P.count * ${BLOCK_NODES}u) { return; }
  let it = (id / ${BLOCK_NODES}u) * ${ITEM_WORDS}u;
  let r = id % ${BLOCK_NODES}u;
  let slot = items[it];
  let i = i32(items[it + 1u]) * ${SETTLE.block} + i32(r % ${SETTLE.block}u);
  let j = i32(items[it + 2u]) * ${SETTLE.block} + i32(r / ${SETTLE.block}u);
  let face = ji(H_FACE);
  // The anchor of the node's cell, and the node's offset from it (m).
  let a = anchorOf(face, i / 3, j / 3, ${SURFACE_LEVEL});
  let cx = i / ANCHOR_NODES;
  let cy = j / ANCHOR_NODES;
  let p = cutLocalRaster(face, i, j, CELLS, cx * ANCHOR_NODES + ANCHOR_NODES / 2, cy * ANCHOR_NODES + ANCHOR_NODES / 2, anchorTan(a));
  // The node in the job's tile samples (256 per level-8 tile), then in the data's.
  let sx = f32(i - ji(H_X) * ANCHOR_NODES) * ${f(256 / ANCHOR_NODES)};
  let sy = f32(j - ji(H_Y) * ANCHOR_NODES) * ${f(256 / ANCHOR_NODES)};
  // Layer 0 (WP-2.101b): the base is the drawn ground before the strict layers, the data and
  // the render detail read where the ground came from, as the detail kernel draws it.
  let wv = warpAtF(p, a, f32(ji(H_X) * TEXELS) + sx, f32(ji(H_Y) * TEXELS) + sy, dataXY(sx, sy));
  let xy = wv.q;
  let h0 = bil(xy.x, xy.y);
  var relief = 0.0;
  if (h0 > 0.0 && job[H_OCTAVES] > 0u) {
    let across = abs(bil(xy.x + 1.0, xy.y) - bil(xy.x - 1.0, xy.y));
    let along = abs(bil(xy.x, xy.y + 1.0) - bil(xy.x, xy.y - 1.0));
    let onU = i == 0 || i == CELLS;
    let onV = j == 0 || j == CELLS;
    relief = across + along;
    if (onU && onV) { relief = 0.0; } else if (onU) { relief = 2.0 * along; } else if (onV) { relief = 2.0 * across; }
  }
  let bv = detailed(h0, relief, job[H_OCTAVES], a, p + wv.m);
  var base = bv.x;
  var fin = base;
  let flags = items[it + 3u];
  var held = (flags & 1u) != 0u || i < MARGIN || j < MARGIN || i > CELLS - MARGIN || j > CELLS - MARGIN;
  if (job[H_EDITS] != 0u) {
    let e = editsOf(a);
    // The channels are the ground the layers start from: only what the layers move settles.
    base = editCarve(p, base, e);
    fin = editLayers(p, base, bv.y, e);
    // The formation and the channels' hold matter only where a node may be free: a candidate's,
    // moved (the held plane is left 0 elsewhere).
    let may = (flags & 2u) != 0u && abs(fin - base) > ${f(SETTLE.moved)};
    if (may && !held && editCover(p, e) > ${f(SETTLE.cover)}) { held = true; }
    if (may && !held && e.channels > 0u && eHold(p, e.channelAt, e.channels) > 0.0) { held = true; }
  }
  let k = slot * ${BLOCK_NODES}u + r;
  nd[${PLANE.base}u * P.n + k] = bitcast<u32>(base);
  nd[${PLANE.final}u * P.n + k] = bitcast<u32>(fin);
  nd[${PLANE.held}u * P.n + k] = select(0u, 1u, held);
}
`;
}

/** The pass's steps on a patch's planes, one entry point each (settlePatch's order). */
const STEPS_WGSL = /* wgsl */ `
@group(0) @binding(0) var<storage, read> blk: array<u32>;
@group(0) @binding(1) var<storage, read_write> nd: array<u32>;
struct Params { n: u32, a: u32, b: u32, cap: u32 };
@group(0) @binding(2) var<uniform> P: Params;
${LINEAR_ID_WGSL}
const BLK: u32 = ${BLK_WORDS}u;
const B: i32 = ${SETTLE.block};
const DEEP: f32 = ${f(SETTLE.deep)};
const MOVED: f32 = ${f(SETTLE.moved)};
const NEAR: i32 = ${SETTLE.near};
const FILL_TAN: f32 = ${Math.fround(SETTLE.fillTan)};
const CUT_TAN: f32 = ${Math.fround(SETTLE.cutTan)};
const SHARE: f32 = ${f(SETTLE.share)};
const KAPPA: f32 = ${f(SETTLE.kappa)};
const RAMP: f32 = ${f(SETTLE.ramp)};
const QUANTUM: f32 = ${f(SETTLE.quantum)};
// Neighbor offsets (settle.ts's NEIGHBORS), their step lengths, the four-neighbor steps.
const NX = array<i32, 8>(-1, 0, 1, -1, 1, -1, 0, 1);
const NY = array<i32, 8>(-1, -1, -1, 0, 0, 1, 1, 1);
const NLEN = array<u32, 8>(2u, 1u, 3u, 0u, 0u, 3u, 1u, 2u);
const FOUR = array<u32, 4>(3u, 4u, 1u, 6u);

fn F(p: u32, k: u32) -> f32 { return bitcast<f32>(nd[p * P.n + k]); }
fn U(p: u32, k: u32) -> u32 { return nd[p * P.n + k]; }
fn setF(p: u32, k: u32, x: f32) { nd[p * P.n + k] = bitcast<u32>(x); }
fn setU(p: u32, k: u32, x: u32) { nd[p * P.n + k] = x; }

// The node (dx, dy) from node k, or -1 outside the patch (settle.ts's nodeAt).
fn nodeAt(k: u32, dx: i32, dy: i32) -> i32 {
  let s = k / ${BLOCK_NODES}u;
  let r = k % ${BLOCK_NODES}u;
  var i = i32(r % u32(B)) + dx;
  var j = i32(r / u32(B)) + dy;
  let ox = select(select(0, 1, i >= B), -1, i < 0);
  let oy = select(select(0, 1, j >= B), -1, j < 0);
  var t = i32(s);
  if (ox != 0 || oy != 0) {
    let idx = (oy + 1) * 3 + (ox + 1);
    let q = select(idx, idx - 1, idx > 4);
    t = bitcast<i32>(blk[s * BLK + u32(q)]);
    if (t < 0) { return -1; }
    i -= ox * B;
    j -= oy * B;
  }
  return t * ${BLOCK_NODES} + j * B + i;
}
fn lenOf(k: u32, q: u32) -> f32 {
  return bitcast<f32>(blk[(k / ${BLOCK_NODES}u) * BLK + 8u + NLEN[q]]);
}
// Flags: 1 held, 2 deep, 4 moved, 8 fill, 16 fresh fill.
// Every step binds the block table (one layout for all), so each uses it.
fn node(gid: vec3u, nwg: vec3u) -> u32 {
  _ = blk[0];
  return linearId(gid, nwg);
}

@compute @workgroup_size(64)
fn masks(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let k = node(gid, nwg);
  if (k >= P.n) { return; }
  let b = F(${PLANE.base}u, k);
  let e = F(${PLANE.final}u, k);
  var fl = U(${PLANE.held}u, k);
  if (abs(e - b) > DEEP) { fl |= 2u; }
  if (abs(e - b) > MOVED) { fl |= 4u; }
  if (e > b) { fl |= 8u; }
  if (e > b + MOVED) { fl |= 16u; }
  setU(${PLANE.flags}u, k, fl);
}

@compute @workgroup_size(64)
fn nearX(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let k = node(gid, nwg);
  if (k >= P.n) { return; }
  var hit = 0u;
  for (var d = -NEAR; d <= NEAR; d++) {
    let m = nodeAt(k, d, 0);
    if (m >= 0 && (U(${PLANE.flags}u, u32(m)) & 2u) != 0u) { hit = 1u; break; }
  }
  setU(${PLANE.nearX}u, k, hit);
}

// The free nodes (bit 1, with the fill's bits 8 and 16), the settled height's start, the depth's.
@compute @workgroup_size(64)
fn freeNodes(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let k = node(gid, nwg);
  if (k >= P.n) { return; }
  let fl = U(${PLANE.flags}u, k);
  var near = false;
  for (var d = -NEAR; d <= NEAR; d++) {
    let m = nodeAt(k, 0, d);
    if (m >= 0 && U(${PLANE.nearX}u, u32(m)) != 0u) { near = true; break; }
  }
  var free = near && (fl & 1u) == 0u && (fl & 4u) != 0u && blk[(k / ${BLOCK_NODES}u) * BLK + 12u] != 0u;
  for (var q = 0u; q < 8u && free; q++) {
    if (nodeAt(k, NX[q], NY[q]) < 0) { free = false; }
  }
  setU(${PLANE.free}u, k, select(0u, 1u | (fl & 24u), free));
  setU(${PLANE.h0}u, k, nd[${PLANE.final}u * P.n + k]);
  setU(${PLANE.d0}u, k, select(0u, P.cap, free));
}

fn isFree(m: i32) -> bool { return (U(${PLANE.free}u, u32(m)) & 1u) != 0u; }
fn tanOf(k: u32) -> f32 { return select(CUT_TAN, FILL_TAN, (U(${PLANE.free}u, k) & 8u) != 0u); }

// Thermal, first half: each free node's share out and the sum of its excess (from plane a).
@compute @workgroup_size(64)
fn thermalOut(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let k = node(gid, nwg);
  if (k >= P.n) { return; }
  var s = 0.0;
  var top = 0.0;
  if (isFree(i32(k))) {
    let hk = F(P.a, k);
    let tk = tanOf(k);
    for (var q = 0u; q < 8u; q++) {
      let m = nodeAt(k, NX[q], NY[q]);
      if (!isFree(m)) { continue; }
      let e = (hk - F(P.a, u32(m))) - tk * lenOf(k, q);
      if (e > 0.0) {
        s += e;
        top = max(top, e);
      }
    }
  }
  setF(${PLANE.out}u, k, SHARE * top);
  setF(${PLANE.sum}u, k, s);
}

// Thermal, second half: what each free node gathers from its uphill neighbors (plane a to b).
@compute @workgroup_size(64)
fn thermalIn(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let k = node(gid, nwg);
  if (k >= P.n) { return; }
  let hk = F(P.a, k);
  if (!isFree(i32(k))) { setF(P.b, k, hk); return; }
  var d = -F(${PLANE.out}u, k);
  for (var q = 0u; q < 8u; q++) {
    let m = nodeAt(k, NX[q], NY[q]);
    if (!isFree(m)) { continue; }
    let mu = u32(m);
    let om = F(${PLANE.out}u, mu);
    if (!(om > 0.0)) { continue; }
    let e = (F(P.a, mu) - hk) - tanOf(mu) * lenOf(mu, 7u - q);
    if (e > 0.0) { d += om * e / F(${PLANE.sum}u, mu); }
  }
  setF(P.b, k, hk + d);
}

@compute @workgroup_size(64)
fn diffuse(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let k = node(gid, nwg);
  if (k >= P.n) { return; }
  let hk = F(P.a, k);
  let fr = U(${PLANE.free}u, k);
  if ((fr & 1u) == 0u || (fr & 16u) == 0u) { setF(P.b, k, hk); return; }
  var lap = 0.0;
  for (var w = 0u; w < 4u; w++) {
    let q = FOUR[w];
    lap += F(P.a, u32(nodeAt(k, NX[q], NY[q])));
  }
  setF(P.b, k, hk + KAPPA * (lap - 4.0 * hk));
}

@compute @workgroup_size(64)
fn depth(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let k = node(gid, nwg);
  if (k >= P.n) { return; }
  if (!isFree(i32(k))) { setU(P.b, k, 0u); return; }
  var m = P.cap;
  for (var w = 0u; w < 4u; w++) {
    let q = FOUR[w];
    m = min(m, U(P.a, u32(nodeAt(k, NX[q], NY[q]))) + 1u);
  }
  setU(P.b, k, m);
}

// The residual eased in and quantized (plane a: the settled height, b: the depth).
@compute @workgroup_size(64)
fn quantize(@builtin(global_invocation_id) gid: vec3u, @builtin(num_workgroups) nwg: vec3u) {
  let k = node(gid, nwg);
  if (k >= P.n) { return; }
  var q = 0;
  if (isFree(i32(k))) {
    let t = clamp((f32(U(P.b, k)) - 1.0) / RAMP, 0.0, 1.0);
    let w = t * t * (3.0 - 2.0 * t);
    let r = (F(P.a, k) - F(${PLANE.final}u, k)) * w;
    q = clamp(i32(floor(r / QUANTUM + 0.5)), -127, 127);
  }
  setU(${PLANE.q}u, k, bitcast<u32>(q));
}
`;

/** The steps' entry points, in their order. */
const STEP_ENTRIES = [
  'masks',
  'nearX',
  'freeNodes',
  'thermalOut',
  'thermalIn',
  'diffuse',
  'depth',
  'quantize',
];

/** A job of the input pass: the level-8 tile's detail job and the patch's blocks in it. */
export interface SettleGroup {
  job: Uint32Array;
  /** ITEM_WORDS per block: slot, column, row, flags (1: an opening holds its nodes; 2: a candidate). */
  items: Uint32Array;
}

/** What `run` reads back: the own blocks' quantized residual, and with `debug` every plane. */
export interface SettleRun {
  q: Int8Array;
  base?: Float32Array;
  final?: Float32Array;
  held?: Uint8Array;
  h?: Float32Array;
}

/** The settle pass's pipelines and its own sample pool (one per world). */
export class SettleKernel {
  private readonly input: GPUComputePipeline;
  private readonly steps: Record<string, GPUComputePipeline>;
  private readonly perm: GPUBuffer;
  readonly samples: TileSamplePool;

  /** The pipelines compiled synchronously (tools, tests); `create` compiles them asynchronously. */
  constructor(
    private readonly gpu: GpuContext,
    readonly opts: DetailOptions,
    sampleCapacity = 16,
    pipelines?: { input: GPUComputePipeline; steps: Record<string, GPUComputePipeline> },
  ) {
    this.input = pipelines?.input ?? gpu.kernel(inputOf(opts), 'main', 'settle.main');
    this.steps =
      pipelines?.steps ??
      Object.fromEntries(STEP_ENTRIES.map((e) => [e, gpu.kernel(STEPS_WGSL, e, `settle.${e}`)]));
    this.perm = gpu.storageFrom(permWords(opts.detail.permutation, null), 'settle.perm');
    this.samples = new TileSamplePool(gpu, sampleCapacity);
  }

  /**
   * The kernel with its pipelines created asynchronously: a blocking compile of the edits' WGSL
   * during loading stalled Chrome's GPU process on Windows (D-565).
   */
  static async create(
    gpu: GpuContext,
    opts: DetailOptions,
    sampleCapacity = 16,
  ): Promise<SettleKernel> {
    const make = (code: string, entryPoint: string) =>
      gpu.device.createComputePipelineAsync({
        label: `settle.${entryPoint}`,
        layout: 'auto',
        compute: { module: gpu.device.createShaderModule({ code, label: 'settle' }), entryPoint },
      });
    const [input, ...steps] = await Promise.all([
      make(inputOf(opts), 'main'),
      ...STEP_ENTRIES.map((e) => make(STEPS_WGSL, e)),
    ]);
    return new SettleKernel(gpu, opts, sampleCapacity, {
      input: input!,
      steps: Object.fromEntries(STEP_ENTRIES.map((e, i) => [e, steps[i]!])),
    });
  }

  /** The input pass's job for the level-8 tile `t8`, its data in sample pool entry `slot`. */
  job(t8: TileKey, data: TileKey, slot: number): Uint32Array {
    const lists = this.opts.edits?.tileLists(t8) ?? null;
    const words = detailJob(
      t8,
      { dataKey: data, dataSlot: slot, parentPage: null },
      0,
      this.opts,
      lists,
      null,
    );
    // The finest level's render detail (H_OCTAVES).
    words[11] = this.opts.octaves(SURFACE_LEVEL);
    return words;
  }

  /** Settles a patch whose inputs `groups` evaluate; `debug` reads every node's planes back. */
  async run(
    p: SettlePatch,
    groups: readonly SettleGroup[],
    debug = false,
    profile: { inputMs: number; stepsMs: number } | null = null,
  ): Promise<SettleRun> {
    const gpu = this.gpu;
    const N = p.count * BLOCK_NODES;
    const nd = gpu.storage(PLANES * N * 4, 'settle.nodes');
    // The block table.
    const blk = new Uint32Array(p.count * BLK_WORDS);
    const bf = new Float32Array(blk.buffer);
    const bi = new Int32Array(blk.buffer);
    for (let s = 0; s < p.count; s++) {
      bi.set(p.nbr.subarray(s * 8, s * 8 + 8), s * BLK_WORDS);
      bf.set(p.lens.subarray(s * 4, s * 4 + 4), s * BLK_WORDS + 8);
      blk[s * BLK_WORDS + 12] = p.candidate[s]!;
    }
    const blkBuf = gpu.storageFrom(blk, 'settle.blocks');
    const temp: GPUBuffer[] = [];
    const tIn = performance.now();
    for (const g of groups) {
      const count = g.items.length / ITEM_WORDS;
      if (count === 0) continue;
      const job = gpu.storageFrom(g.job, 'settle.job');
      const items = gpu.storageFrom(g.items, 'settle.items');
      const params = gpu.uniformFrom(new Uint32Array([N, count, 0, 0]), 'settle.inputParams');
      temp.push(job, items, params);
      gpu.dispatch(
        this.input,
        [
          { buffer: this.samples.buffer, size: this.samples.capacity * SAMPLE_TILE_BYTES },
          job,
          this.perm,
          items,
          nd,
          params,
        ],
        linearGroups(count * BLOCK_NODES),
      );
      gpu.flush();
    }
    let tp = 0;
    if (profile) {
      await gpu.finish();
      profile.inputMs += performance.now() - tIn;
      tp = performance.now();
    }
    const groupsN = linearGroups(N);
    const uniform = (a: number, b: number) => {
      const u = gpu.uniformFrom(new Uint32Array([N, a, b, SETTLE.ramp + 1]), 'settle.params');
      temp.push(u);
      return u;
    };
    const step = (name: string, a = 0, b = 0) =>
      gpu.dispatch(this.steps[name]!, [blkBuf, nd, uniform(a, b)], groupsN);
    step('masks');
    step('nearX');
    step('freeNodes');
    let h = PLANE.h0 as number;
    let o = PLANE.h1 as number;
    for (let it = 0; it < SETTLE.thermal; it++) {
      step('thermalOut', h);
      step('thermalIn', h, o);
      [h, o] = [o, h];
    }
    for (let it = 0; it < SETTLE.diffuse; it++) {
      step('diffuse', h, o);
      [h, o] = [o, h];
    }
    let d = PLANE.d0 as number;
    let e = PLANE.d1 as number;
    for (let it = 0; it < SETTLE.ramp + 1; it++) {
      step('depth', d, e);
      [d, e] = [e, d];
    }
    step('quantize', h, d);
    gpu.flush();
    if (profile) {
      await gpu.finish();
      profile.stepsMs += performance.now() - tp;
    }
    const qRaw = new Int32Array(await gpu.read(nd, N * 4, PLANE.q * N * 4));
    const out: SettleRun = { q: Int8Array.from(qRaw) };
    if (debug) {
      out.base = new Float32Array(await gpu.read(nd, N * 4, PLANE.base * N * 4));
      out.final = new Float32Array(await gpu.read(nd, N * 4, PLANE.final * N * 4));
      out.held = Uint8Array.from(new Uint32Array(await gpu.read(nd, N * 4, PLANE.held * N * 4)));
      out.h = new Float32Array(await gpu.read(nd, N * 4, h * N * 4));
    }
    nd.destroy();
    blkBuf.destroy();
    for (const b of temp) b.destroy();
    return out;
  }

  dispose(): void {
    this.perm.destroy();
    this.samples.dispose();
  }
}

/** What `bakeResidual` spent, in ms of wall time, and what it did. */
export interface BakeStats {
  patches: number;
  ownBlocks: number;
  evaluatedBlocks: number;
  dataTiles: number;
  jobs: number;
  keptBlocks: number;
  /** Synthesizing the data tiles into the pool. */
  synthMs: number;
  /** The CPU's share: patches, jobs (the edits packed per anchor). */
  cpuMs: number;
  /** The GPU passes to the read-back. */
  gpuMs: number;
  /** With `profile`: the input pass (from the patch's start) and the steps, each waited for. */
  inputMs: number;
  stepsMs: number;
  totalMs: number;
}

export interface BakeOptions {
  /** The blocks on banks (`settleBlocks`) and those openings hold. */
  bank: ReadonlySet<number>;
  opened: ReadonlySet<number>;
  /** Only these own blocks (the tools' windows); every bank block by default. */
  only?: (key: number) => boolean;
  /** The most own blocks of a patch: larger patches split into their four quarters. */
  maxBlocks?: number;
  log?: ((line: string) => void) | null;
  /** Waits for the GPU after the input pass and after the steps, to time them apart (tools). */
  profile?: boolean;
}

/** Blocks per edge of a level-9 tile (a patch): 1536 nodes. */
const PATCH_BLOCKS = SETTLE.cells / SETTLE.block / 512;

/**
 * The settle pass over the world's banks (or those `only` keeps): the residual pages, and what
 * it cost. The data tiles are synthesized by `synth` into the kernel's own pool, the edits packed
 * from the kernel's options.
 */
export async function bakeResidual(
  kernel: SettleKernel,
  synth: TileSynthesizer,
  o: BakeOptions,
): Promise<{ pages: ResidualPages; stats: BakeStats }> {
  const t0 = performance.now();
  const stats: BakeStats = {
    patches: 0,
    ownBlocks: 0,
    evaluatedBlocks: 0,
    dataTiles: 0,
    jobs: 0,
    keptBlocks: 0,
    synthMs: 0,
    cpuMs: 0,
    gpuMs: 0,
    inputMs: 0,
    stepsMs: 0,
    totalMs: 0,
  };
  const R = kernel.opts.radius;
  // The patches: own blocks by level-9 tile, ordered by their level-6 tile.
  const patches = new Map<
    string,
    { face: number; size: number; px: number; py: number; own: [number, number][] }
  >();
  for (const key of o.bank) {
    if (o.only && !o.only(key)) continue;
    const { face, bx, by } = blockOf(key);
    const px = Math.floor(bx / PATCH_BLOCKS);
    const py = Math.floor(by / PATCH_BLOCKS);
    const k = `${face}/${px}/${py}`;
    let e = patches.get(k);
    if (!e) patches.set(k, (e = { face, size: PATCH_BLOCKS, px, py, own: [] }));
    e.own.push([bx, by]);
  }
  const maxBlocks = o.maxBlocks ?? 4096;
  const queue = [...patches.values()];
  const list: typeof queue = [];
  while (queue.length > 0) {
    const e = queue.pop()!;
    if (e.own.length <= maxBlocks || e.size <= 4) {
      list.push(e);
      continue;
    }
    const half = e.size / 2;
    const parts = new Map<number, typeof e>();
    for (const [bx, by] of e.own) {
      const qx = Math.floor(bx / half);
      const qy = Math.floor(by / half);
      const k = qy * RASTER_BLOCKS + qx;
      let q = parts.get(k);
      if (!q) parts.set(k, (q = { face: e.face, size: half, px: qx, py: qy, own: [] }));
      q.own.push([bx, by]);
    }
    queue.push(...parts.values());
  }
  const d6 = (x: number) => Math.floor((x * SETTLE.block) / (SETTLE.cells / 64));
  list.sort(
    (a, b) =>
      a.face - b.face ||
      d6(a.py * a.size) - d6(b.py * b.size) ||
      d6(a.px * a.size) - d6(b.px * b.size) ||
      a.py * a.size - b.py * b.size ||
      a.px * a.size - b.px * b.size,
  );
  // The data tiles resident in the kernel's pool (least recently used out first).
  const resident = new Map<string, number>();
  const free = Array.from(
    { length: kernel.samples.capacity },
    (_, i) => kernel.samples.capacity - 1 - i,
  );
  const dataSlot = async (t6: TileKey): Promise<number> => {
    const k = tileKeyString(t6);
    const s = resident.get(k);
    if (s !== undefined) {
      resident.delete(k);
      resident.set(k, s);
      return s;
    }
    let slot = free.pop();
    if (slot === undefined) {
      const [oldest, os] = resident.entries().next().value as [string, number];
      resident.delete(oldest);
      slot = os;
    }
    const ts = performance.now();
    await synth.synthesize(
      [{ key: t6, page: null, cpu: false, samples: slot }],
      null,
      kernel.samples,
    );
    stats.synthMs += performance.now() - ts;
    stats.dataTiles++;
    resident.set(k, slot);
    return slot;
  };
  const jobs = new Map<string, Uint32Array>();
  const pages = new ResidualPages();
  const B = SETTLE.block;
  const per8 = ANCHOR_NODES / B;
  const per6 = SETTLE.cells / 64 / B;
  for (const e of list) {
    const tc = performance.now();
    const p = patchBlocks(e.face, e.own, (x, y) => o.bank.has(blockKeyOf(e.face, x, y)), R);
    stats.cpuMs += performance.now() - tc;
    // The blocks by their level-8 tile.
    const by8 = new Map<string, { t8: TileKey; items: number[] }>();
    for (let s = 0; s < p.count; s++) {
      const x8 = Math.floor(p.bx[s]! / per8);
      const y8 = Math.floor(p.by[s]! / per8);
      const k = `${x8}/${y8}`;
      let g = by8.get(k);
      if (!g) by8.set(k, (g = { t8: tileKey(e.face as CubeFace, 8, x8, y8), items: [] }));
      const opened = o.opened.has(blockKeyOf(e.face, p.bx[s]!, p.by[s]!)) ? 1 : 0;
      g.items.push(s, p.bx[s]!, p.by[s]!, opened | (p.candidate[s] ? 2 : 0));
    }
    const groups: SettleGroup[] = [];
    for (const g of by8.values()) {
      const t6 = tileKey(e.face as CubeFace, 6, Math.floor(g.t8.x / 4), Math.floor(g.t8.y / 4));
      const slot = await dataSlot(t6);
      const tj = performance.now();
      const jk = `${tileKeyString(g.t8)}@${slot}`;
      let job = jobs.get(jk);
      if (!job) {
        job = kernel.job(g.t8, t6, slot);
        stats.jobs++;
        if (jobs.size > 256) jobs.clear();
        jobs.set(jk, job);
      }
      stats.cpuMs += performance.now() - tj;
      groups.push({ job, items: Uint32Array.from(g.items) });
    }
    void per6;
    const tg = performance.now();
    const run = await kernel.run(p, groups, false, o.profile ? stats : null);
    stats.gpuMs += performance.now() - tg;
    for (let s = 0; s < p.count; s++) {
      if (!p.own[s]) continue;
      if (
        pages.set(
          e.face,
          p.bx[s]!,
          p.by[s]!,
          run.q.subarray(s * BLOCK_NODES, (s + 1) * BLOCK_NODES),
        )
      )
        stats.keptBlocks++;
    }
    stats.patches++;
    stats.ownBlocks += e.own.length;
    stats.evaluatedBlocks += p.count;
    if (o.log && stats.patches % 50 === 0)
      o.log(`settle: ${stats.patches} of ${list.length} patches, ${stats.keptBlocks} blocks kept`);
  }
  stats.totalMs = performance.now() - t0;
  return { pages, stats };
}

function blockKeyOf(face: number, bx: number, by: number): number {
  return (face * RASTER_BLOCKS + by) * RASTER_BLOCKS + bx;
}

/** The unit direction of raster node (i, j) on `face` (tests). */
export function nodeDirection(face: number, i: number, j: number) {
  return cubeFaceUvToDirection(face as CubeFace, i / SETTLE.cells, j / SETTLE.cells);
}
