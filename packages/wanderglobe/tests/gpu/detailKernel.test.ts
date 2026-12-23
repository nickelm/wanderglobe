/**
 * The GPU detail kernel against its CPU twin (WP-2.14b, D-079): the slots it writes for tiles
 * below the finest bake and for tiles with edits hold, at every vertex, the heights
 * `buildTileMesh` computes in float64 within a centimeter, and the rest of the slot within
 * float32 rounding, and its strata words (WP-2.74) the same rock codes with s within 10 cm;
 * vertices two tiles share (same level, a coarser neighbor's surface, a face seam) come out the
 * same to the bit.
 */
import type { GroundBits } from '../../src/world/groundBits';
import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection, directionToCubeFace } from '../../src/core/coords';
import type { CubeFace, CubeFaceUv } from '../../src/core/coords';
import { Noise3 } from '../../src/core/noise';
import { rng } from '../../src/core/rng';
import {
  childTiles,
  MAX_TILE_LEVEL,
  neighborTile,
  parentTile,
  tileForDirection,
  tileKey,
  tileKeyString,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import { DEG } from '../../src/core/units';
import {
  buildTileMesh,
  dataTileFor,
  facetSampler,
  RENDER_DETAIL,
  renderDetailOctaves,
} from '../../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../../src/render/common/terrain/tileMesh';
import { canopyLanes, TileDetailKernel } from '../../src/render/common/terrain/detailKernel';
import {
  CUT_EDGE,
  CUT_PLACES,
  CUT_STRATA,
  CUT_VALUES,
  CUT_VERTEX_WORDS,
  CUT_VERTICES,
  packCutVertices,
  SLOT_BYTES,
  unpackCutNormals,
  unpackCutGround,
  unpackCutVertex,
} from '../../src/render/common/terrain/cutGrid';
import { SettleKernel } from '../../src/render/common/terrain/settleKernel';
import { makeZoneShift } from '../../src/render/common/zoneLook';
import { TILE_SEGMENTS, vertexSpacing } from '../../src/render/common/terrain/quadtree';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { decodeStrata, TileSynthesizer } from '../../src/world/gpu/tileSynth';
import { bedSlopeTable } from '../../src/world/geology/layeredRock';
import type { TileData } from '../../src/world/gpu/tileSynth';
import { TilePagePool, TileSamplePool } from '../../src/world/gpu/tilePages';
import {
  CARVE,
  CARVE_WORDS,
  CARVING,
  bermOperator,
  corridorOperator,
  deformStressSet,
  globalMapSampler,
  LAYER,
  offsetPoint,
  ORGANIC,
  roadOrganic,
  riserShare,
  runOf,
  TerrainEdits,
} from '../../src/world/edits';
import type { TerraceFlight } from '../../src/world/edits';
import { RockKind } from '../../src/world/geology/rocks';
import type { EditOperator } from '../../src/world/edits';
import type { ChannelSource } from '../../src/world/edits';
import {
  BLOCK_NODES,
  nodeIJ,
  patchBlocks,
  ResidualPages,
  SETTLE,
  settlePatch,
} from '../../src/world/edits';
import type { BoreHoldEdit } from '../../src/world/edits/boreHold';
import { TERRAFORM } from '../../src/world/edits/mouth';
import type { MouthEdit } from '../../src/world/edits/mouth';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { roadSection } from '../../src/world/networks/organicRoads';
import { generateWorld } from '../../src/world/pipeline';
import { RIVER_SEGMENT_FIELDS, RiverIndex } from '../../src/world/riverIndex';
import { testGpu } from './device';

const gpu = await testGpu();

/** The bound on every height the kernel writes against the CPU twin (D-079). */
const BOUND = 0.01;

describe.skipIf(!gpu)('the GPU detail kernel (GPU)', async () => {
  const params = { ...DEFAULT_PLANET_PARAMS, erosionStrength: 0.3 };
  const R = params.radius;
  const world = generateWorld(params, { resolution: 64 });
  const g = gpu
    ? await buildGlobalWorld(gpu, params, world, {
        n: 256,
        finish: async (input) => finishWorld(input),
      })
    : null;
  const index = g
    ? new RiverIndex(g.finish.rivers, {
        height: g.height,
        radius: R,
        lakeDepth: g.finish.drainage.lakeDepth,
      })
    : null;
  const synth = g
    ? new TileSynthesizer(g.grid, {
        seed: params.seed,
        reliefScale: params.reliefScale,
        radius: R,
        biome: g.finish.biome,
        lakeDepth: g.finish.drainage.lakeDepth,
        height: g.height,
        forest: g.finish.forest,
        treeline: g.finish.treeline,
        lithology: g.finish.lithology,
        geology: g.geology,
        province: g.finish.province,
        basinCell: g.finish.drainage.basinCell,
        basinLevel: g.finish.drainage.basinLevel,
        index: index!,
      })
    : null;
  const pages = g ? new TilePagePool(g.grid.gpu, 8, R) : null;
  const samples = g ? new TileSamplePool(g.grid.gpu, 8) : null;
  const detail = new Noise3(rng(params.seed, 'render-detail'));
  const zoneShift = g ? makeZoneShift(g.finish.zones!, g.n) : null;

  /** The highest dry global cell (a mountain), as a direction. */
  function peak(): Vec3d {
    const n = g!.n;
    let best = 0;
    for (let c = 0; c < g!.height.length; c++)
      if (g!.height[c]! > g!.height[best]! && g!.finish.drainage.lakeDepth[c]! <= 0) best = c;
    return cellDir(best, n);
  }
  /** A dry hillside at a terraced village's height (500 to 1500 m), the steepest such cell. */
  function hillside(): Vec3d {
    const n = g!.n;
    let best = -1;
    let bestSlope = 0;
    for (let c = 0; c < g!.height.length; c++) {
      const h = g!.height[c]!;
      if (h < 500 || h > 1500 || g!.finish.drainage.lakeDepth[c]! > 0) continue;
      const i = c % n;
      if (i === 0 || i === n - 1) continue;
      const slope = Math.abs(g!.height[c + 1]! - g!.height[c - 1]!);
      if (slope > bestSlope) {
        bestSlope = slope;
        best = c;
      }
    }
    return cellDir(best, n);
  }
  function cellDir(c: number, n: number): Vec3d {
    return cubeFaceUvToDirection(
      Math.floor(c / (n * n)) as CubeFace,
      ((c % n) + 0.5) / n,
      ((Math.floor(c / n) % n) + 0.5) / n,
    );
  }
  /** The highest dry cell on a face's u = 0 edge: land on a seam. */
  function seamLand(): Vec3d {
    const n = g!.n;
    let best = -1;
    for (let c = 0; c < g!.height.length; c++) {
      if (c % n !== 0) continue;
      if (best < 0 || g!.height[c]! > g!.height[best]!) best = c;
    }
    const d = cellDir(best, n);
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    directionToCubeFace(d, uv);
    // Exactly on the edge.
    return cubeFaceUvToDirection(uv.face, 0, uv.v);
  }

  /** Synthesizes `keys` into the sample pool (entries 0, 1, …) and reads them back. */
  async function load(keys: readonly TileKey[]): Promise<TileData[]> {
    const out = await synth!.synthesize(
      keys.map((key, i) => ({ key, page: null, cpu: true, samples: i })),
      pages,
      samples,
    );
    return out.map((r) => r.data!);
  }

  /** The unedited data height at a direction from a data tile (bilinear), for laying out edits. */
  function dataHeight(data: TileData, d: Readonly<Vec3d>): number {
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    directionToCubeFace(d, uv);
    const k = data.key;
    const size = 1 << k.level;
    const fx = (uv.u * size - k.x) * TILE_TEXELS;
    const fy = (uv.v * size - k.y) * TILE_TEXELS;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const at = (x: number, y: number) =>
      data.height[(y + TILE_BORDER) * TILE_STRIDE + x + TILE_BORDER]!;
    const tx = fx - x0;
    const ty = fy - y0;
    return (
      (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) +
      (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty
    );
  }

  /** Edits round `center`: two corridors (a cutting and a fill), a pad, a protected channel
   * and a tunnel mouth's terraform (D-475). */
  function editsAround(
    data: TileData,
    center: Vec3d,
    retain?: { surface: number; bank: number; from: number; to: number; fade: [number, number] },
  ): TerrainEdits {
    const line = (heading: number, len: number, dz0: number, dz1: number) => {
      const a = offsetPoint(center, heading, -len / 2, 0, R);
      const b = offsetPoint(center, heading, len / 2, 0, R);
      return {
        points: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z]),
        elevation: Float64Array.from([dataHeight(data, a) + dz0, dataHeight(data, b) + dz1]),
      };
    };
    const cut = line(0.3, 1400, -9, -4);
    const fill = line(1.9, 1200, 6, 3);
    const spur = line(0.9, 200, 4, 1);
    const pad = offsetPoint(center, 1.0, 120, -80, R);
    // A mouth 200 m out, its bore aimed at the peak: the ground rises into its cap, so the
    // cut bites, and its climb out behind the apex exercises the cap's tilt.
    const apex = offsetPoint(center, 2.8, -200, 0, R);
    const axis = offsetPoint(center, 2.8, -175, 0, R).sub(apex).normalize();
    const mouth: MouthEdit = {
      apex,
      axis,
      floor: dataHeight(data, apex) - 6,
      gradeOut: 0.05,
      // The floor's grade from the apex to the face (WP-2.91): the cap rises with it inward.
      gradeIn: 0.08,
      halfWidth: 7,
      skirt: 30,
      fade: TERRAFORM.fade,
    };
    // A channel across the fill, with a water surface, so the hold acts where the fill raises.
    const ca = offsetPoint(center, 0.2, -300, 0, R);
    const cb = offsetPoint(center, 0.2, 300, 0, R);
    const seg = new Float64Array(RIVER_SEGMENT_FIELDS);
    seg.set([ca.x, ca.y, ca.z, cb.x, cb.y, cb.z, 12, 18, 100, 99, 100, 99]);
    const channels: ChannelSource = {
      segments: { count: 1, data: seg, fields: RIVER_SEGMENT_FIELDS },
      forTile: () => [0],
    };
    // A bore's rock hold (WP-2.89): its cap stands over the ground along half its
    // line, so the raise, the lateral fade and the ramp in from the faces all act.
    const ba = offsetPoint(center, 5.2, -350, 0, R);
    const bm = offsetPoint(center, 5.2, 0, 0, R);
    const bb = offsetPoint(center, 5.2, 350, 0, R);
    const bore: BoreHoldEdit = {
      points: Float64Array.from([ba.x, ba.y, ba.z, bm.x, bm.y, bm.z, bb.x, bb.y, bb.z]),
      elevation: Float64Array.from([
        dataHeight(data, ba) + 2,
        dataHeight(data, bm) - 6,
        dataHeight(data, bb) + 2,
      ]),
      s: Float64Array.from([0, 350, 700]),
      portals: [80, 620],
      halfWidth: 7,
      crown: 6,
    };
    return new TerrainEdits({
      radius: R,
      corridors: [
        {
          ...cut,
          halfWidth: 4,
          fillRun: 1.5,
          cutRun: 1,
          reach: 40,
          fade: 10,
          priority: 1,
          ...(retain ? { retain } : {}),
        },
        {
          ...fill,
          halfWidth: 3,
          fillRun: 1.5,
          cutRun: 1,
          reach: 35,
          fade: 10,
          priority: 2,
          ...(retain ? { retain: { ...retain, surface: 0.6 } } : {}),
        },
        // A short corridor of the fill's priority across it, running on at a grade past both
        // ends (WP-2.91: the corridors of one priority averaged, `extend`).
        {
          ...spur,
          halfWidth: 3,
          fillRun: 1.5,
          cutRun: 1,
          reach: 30,
          fade: 10,
          priority: 2,
          extend: [0.06, -0.04],
        },
      ],
      mouths: [mouth],
      bores: [bore],
      pads: [
        {
          center: pad,
          heading: 0.4,
          along0: -30,
          along1: 30,
          across0: -15,
          across1: 20,
          elevation: dataHeight(data, pad) - 2,
          margin: 15,
        },
      ],
      channels,
    });
  }

  /** A road-like clearing for the canopy's lanes: within 12 m of a line through `center`. */
  function clearing(center: Vec3d) {
    const a = offsetPoint(center, 2.4, -2000, 0, R);
    const b = offsetPoint(center, 2.4, 2000, 0, R);
    const ab = b.clone().sub(a);
    return (d: Readonly<Vec3d>, extra: number) => {
      const t = Math.min(1, Math.max(0, d.clone().sub(a).dot(ab) / ab.dot(ab)));
      const p = a.clone().addScaled(ab, t);
      return p.distanceTo(d) * R < 12 + extra;
    };
  }

  /** Where the flat walk's slot differs from the current one's: '' where nowhere. */
  function flatDifference(a: Uint32Array, b: Uint32Array): string {
    const f32 = (w: number) => new Float32Array(new Uint32Array([w]).buffer)[0]!;
    let count = 0;
    let first = '';
    for (let k = 0; k < a.length; k++) {
      if (a[k] === b[k]) continue;
      if (count++ === 0)
        first = `word ${k % CUT_VERTEX_WORDS} of vertex ${Math.floor(k / CUT_VERTEX_WORDS)}: ${f32(a[k]!)} against ${f32(b[k]!)}`;
    }
    return count === 0 ? '' : `${count} words differ, first ${first}`;
  }

  /** The kernel's slot for `t` (the current walk's, the same as the flat walk's) and the CPU's, with its mesh. */
  async function both(
    t: TileKey,
    data: TileData,
    dataSlot: number,
    parent: { data: TileData; page: number } | null,
    edits: TerrainEdits | null,
    clear: ((d: Readonly<Vec3d>, extra: number) => boolean) | null,
  ) {
    const opts: MeshOptions = {
      radius: R,
      reliefScale: params.reliefScale,
      mode: 'biome',
      detail,
      lakeShore: true,
      edits,
      zoneShift,
      canopyClear: clear,
      bedSlopes: g!.geology ? { table: bedSlopeTable(g!.geology), radius: R } : null,
    };
    const m = buildTileMesh(t, { data, parentData: parent?.data ?? null }, opts);
    const cpuWords = packCutVertices(m);
    const cpu = slotValues(cpuWords);
    const lanes = canopyLanes(t, R, clear);
    const run = async (wgsl: 'current' | 'flat') => {
      const kernel = new TileDetailKernel(g!.grid.gpu, samples!, pages!, {
        radius: R,
        reliefScale: params.reliefScale,
        detail,
        zones: zoneShift!.table,
        edits,
        anchorGround: globalMapSampler(g!.height, g!.n),
        octaves: (level) => renderDetailOctaves(level, R).length,
        geology: g!.geology,
        wgsl,
      });
      const out = g!.grid.gpu.storage(SLOT_BYTES, 'test.slot');
      const summary = await kernel.build(
        t,
        { dataKey: data.key, dataSlot, parentPage: parent?.page ?? null },
        out,
        0,
        lanes,
      );
      const words = new Uint32Array(await g!.grid.gpu.read(out));
      out.destroy();
      kernel.dispose();
      return { summary, words };
    };
    const { summary, words: slotWords } = await run('current');
    // The flat walk (D-565 (b)) writes the same bits.
    const flat = await run('flat');
    expect(flatDifference(slotWords, flat.words)).toBe('');
    expect(flat.summary).toEqual(summary);
    const slot = slotValues(slotWords);
    return {
      m,
      cpu,
      slot,
      summary,
      normals: { cpu: normalsOf(cpuWords), slot: normalsOf(slotWords) },
      strata: strataAgreement(cpuWords, slotWords),
    };
  }

  /**
   * The strata words of two slots (WP-2.74): the vertices whose rock codes differ, the largest
   * difference in s (m) where they agree, and how many carry a code.
   */
  function strataAgreement(a: Uint32Array, b: Uint32Array) {
    let codes = 0;
    let worst = 0;
    let coded = 0;
    for (let v = 0; v < CUT_VERTICES; v++) {
      const x = decodeStrata(a[v * CUT_VERTEX_WORDS + CUT_STRATA]!);
      const y = decodeStrata(b[v * CUT_VERTEX_WORDS + CUT_STRATA]!);
      if (x.code !== y.code) codes++;
      else if (x.code !== 0) {
        coded++;
        worst = Math.max(worst, Math.abs(x.s - y.s));
      }
    }
    return { codes, worst, coded };
  }

  /** A slot's smooth normals per vertex (WP-2.42): own x, y, z, then the parent's. */
  function normalsOf(words: Uint32Array): Float64Array {
    const out = new Float64Array(CUT_VERTICES * 6);
    for (let v = 0; v < CUT_VERTICES; v++) {
      const [own, parent] = unpackCutNormals(words, v * CUT_VERTEX_WORDS);
      out.set([own.x, own.y, own.z, parent.x, parent.y, parent.z], v * 6);
    }
    return out;
  }

  /** The ground's bits per vertex of a slot decoded by `slotValues` (CUT_GROUND). */
  const groundOf = new WeakMap<Float64Array, GroundBits[]>();
  /** A slot's values per vertex (CUT_LAYOUT's order), decoded from its words. */
  function slotValues(words: Uint32Array): Float64Array {
    const out = new Float64Array(CUT_VERTICES * CUT_VALUES);
    for (let v = 0; v < CUT_VERTICES; v++)
      out.set(unpackCutVertex(words, v * CUT_VERTEX_WORDS), v * CUT_VALUES);
    groundOf.set(
      out,
      Array.from({ length: CUT_VERTICES }, (_, v) => unpackCutGround(words, v * CUT_VERTEX_WORDS)),
    );
    return out;
  }

  /**
   * Two values that agree within `bound` before a half float rounds them may round a step apart:
   * the bound plus one step of the half float at that size (WP-2.40b).
   */
  const halfBound = (c: number, x: number, bound: number) =>
    CUT_PLACES[c]![1] < 0
      ? bound
      : bound + Math.max(2 ** -24, 2 ** (Math.floor(Math.log2(Math.abs(x) || 1)) - 10));

  /** Compares a slot with the CPU's at every vertex; returns the largest height difference. */
  function compare(
    t: TileKey,
    cpu: Float64Array,
    slot: Float64Array,
    normals?: { cpu: Float64Array; slot: Float64Array },
  ): number {
    let worst = 0;
    // The smooth normals (WP-2.42): within half a degree, their 12-bit encoding (0.03°) and the
    // float32 heights differenced a sample apart (as the slope) included.
    if (normals)
      for (let k = 0; k < CUT_VERTICES * 2; k++) {
        const a = normals.cpu.subarray(k * 3, k * 3 + 3);
        const b = normals.slot.subarray(k * 3, k * 3 + 3);
        const dot = a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
        const cross = Math.hypot(
          a[1]! * b[2]! - a[2]! * b[1]!,
          a[2]! * b[0]! - a[0]! * b[2]!,
          a[0]! * b[1]! - a[1]! * b[0]!,
        );
        expect(
          Math.atan2(cross, dot) / DEG,
          `${tileKeyString(t)} vertex ${k >> 1} ${k & 1 ? 'parent' : 'own'} normal`,
        ).toBeLessThan(0.5);
      }
    for (let v = 0; v < CUT_VERTICES; v++) {
      const where = `${tileKeyString(t)} vertex ${v}`;
      const o = v * CUT_VALUES;
      for (const c of [0, 5, 6]) {
        const d = Math.abs(slot[o + c]! - cpu[o + c]!);
        worst = Math.max(worst, d);
        expect(d, `${where} height ${c}`).toBeLessThan(BOUND);
      }
      // The signed lake depth, a half float: the bound and one step of it.
      expect(Math.abs(slot[o + 1]! - cpu[o + 1]!), `${where} lake depth`).toBeLessThan(
        halfBound(1, cpu[o + 1]!, BOUND),
      );
      // The forest and its edge: float32 rounding, but where a vertex
      // lies within a centimeter of a margin's edge.
      for (const c of [3, 4])
        expect(Math.abs(slot[o + c]! - cpu[o + c]!), `${where} ${c}`).toBeLessThan(2e-3);
      // The landform masks and the farmable bit, and the hollows and the fans' share (WP-2.15a).
      const [a, b] = [groundOf.get(slot)![v]!, groundOf.get(cpu)![v]!];
      expect([a.farm, a.aridity, a.glaciation], `${where} landform`).toEqual([
        b.farm,
        b.aridity,
        b.glaciation,
      ]);
      for (const k of ['hollow', 'hollowParent', 'fan', 'fanParent'] as const)
        expect(Math.abs(a[k] - b[k]), `${where} ${k}`).toBeLessThan(0.01);
      for (const c of [10, 11, 12])
        expect(Math.abs(slot[o + c]! - cpu[o + c]!), `${where} color`).toBeLessThan(2e-3);
      // Slopes from float32 heights of thousands of meters, differenced a sample apart (0.75 m
      // at level 12): a few thousandths, a tenth of a degree.
      const sn = Math.hypot(cpu[o + 7]!, cpu[o + 8]!, cpu[o + 9]!);
      for (const c of [7, 8, 9])
        expect(Math.abs(slot[o + c]! - cpu[o + c]!), `${where} slope`).toBeLessThan(
          2e-3 * sn + 3e-3,
        );
      const s = cpu[o + 2]!;
      expect(Math.abs(slot[o + 2]! - s), `${where} shore`).toBeLessThan(2e-3 * Math.abs(s) + 0.1);
    }
    return worst;
  }

  it('writes the CPU mesh of levels below the bake, with their render detail', async () => {
    const top = peak();
    const d6 = tileForDirection(top, 6);
    const [data] = await load([d6]);
    let worst = 0;
    let detailed = 0;
    for (let level = 7; level <= MAX_TILE_LEVEL; level++) {
      const t = tileForDirection(top, level);
      expect(dataTileFor(t)).toEqual(d6);
      const { cpu, slot, summary, m, normals, strata } = await both(t, data!, 0, null, null, null);
      worst = Math.max(worst, compare(t, cpu, slot, normals));
      // The strata (WP-2.74): the same rock codes, s within a few centimeters (float32 against
      // float64, and the words' 1/32 m).
      expect(strata.codes).toBe(0);
      expect(strata.coded).toBeGreaterThan(0);
      expect(strata.worst).toBeLessThan(0.1);
      if (renderDetailOctaves(level, R).length > 0) detailed++;
      expect(Math.abs(summary.minHeight - m.minHeight)).toBeLessThan(BOUND);
      expect(Math.abs(summary.maxHeight - m.maxHeight)).toBeLessThan(BOUND);
    }
    expect(detailed).toBeGreaterThan(0);
    console.log(`render detail: the largest height difference ${(worst * 1000).toFixed(2)} mm`);
  }, 300_000);

  it('holds the bound with the render detail down to 6 m (D-175)', async () => {
    const top = peak();
    const [data] = await load([tileForDirection(top, 6)]);
    const before = RENDER_DETAIL.finestLevel;
    RENDER_DETAIL.finestLevel = MAX_TILE_LEVEL;
    try {
      const t = tileForDirection(top, MAX_TILE_LEVEL);
      expect(renderDetailOctaves(t.level, R).length).toBe(5);
      const { cpu, slot, normals } = await both(t, data!, 0, null, null, null);
      const worst = compare(t, cpu, slot, normals);
      console.log(`five octaves: the largest height difference ${(worst * 1000).toFixed(2)} mm`);
    } finally {
      RENDER_DETAIL.finestLevel = before;
    }
  }, 240_000);

  it('writes the edits of the CPU twin: corridors, a protected channel, a mouth, a pad', async () => {
    const top = peak();
    const d6 = tileForDirection(top, 6);
    const p5 = parentTile(d6)!;
    const [data, parentData] = await load([d6, p5]);
    // The parent's page, for the level-6 tile's morph target.
    await synth!.synthesize([{ key: p5, page: 0, cpu: false }], pages);
    const edits = editsAround(data!, top);
    let worst = 0;
    let edited = 0;
    for (const t of [d6, ...[7, 8, 9].map((l) => tileForDirection(top, l))]) {
      const parent = t.level === 6 ? { data: parentData!, page: 0 } : null;
      const { cpu, slot, m, normals } = await both(t, data!, 0, parent, edits, clearing(top));
      worst = Math.max(worst, compare(t, cpu, slot, normals));
      // The edits moved the ground.
      const plain = buildTileMesh(
        t,
        { data: data!, parentData: parent?.data ?? null },
        {
          radius: R,
          reliefScale: params.reliefScale,
          mode: 'biome',
          detail,
          lakeShore: true,
        },
      );
      for (let v = 0; v < CUT_VERTICES; v++)
        if (Math.abs(m.height[v]! - plain.height[v]!) > 0.5) edited++;
    }
    expect(edited).toBeGreaterThan(100);
    console.log(`edits: the largest height difference ${(worst * 1000).toFixed(2)} mm`);
  }, 240_000);

  it("keeps the ground's high band on the formations as the CPU twin (WP-2.102)", async () => {
    const top = peak();
    const d6 = tileForDirection(top, 6);
    const [data] = await load([d6]);
    const retain = {
      surface: 0.15,
      bank: 1,
      from: 0,
      to: 1400,
      fade: [10, 40] as [number, number],
    };
    const kept = editsAround(data!, top, retain);
    const plain = editsAround(data!, top);
    const before = RENDER_DETAIL.finestLevel;
    RENDER_DETAIL.finestLevel = MAX_TILE_LEVEL;
    try {
      let worst = 0;
      let moved = 0;
      for (const level of [9, 11, MAX_TILE_LEVEL]) {
        const t = tileForDirection(top, level);
        const { cpu, slot, m, normals } = await both(t, data!, 0, null, kept, null);
        worst = Math.max(worst, compare(t, cpu, slot, normals));
        const was = buildTileMesh(
          t,
          { data: data!, parentData: null },
          {
            radius: R,
            reliefScale: params.reliefScale,
            mode: 'biome',
            detail,
            lakeShore: true,
            edits: plain,
          },
        );
        for (let v = 0; v < CUT_VERTICES; v++)
          if (Math.abs(m.height[v]! - was.height[v]!) > 0.01) moved++;
      }
      // The retention moved the formations' surface, and the twins agree on it.
      expect(moved).toBeGreaterThan(50);
      console.log(
        `retention: ${moved} vertices moved, the largest height difference ${(worst * 1000).toFixed(2)} mm`,
      );
    } finally {
      RENDER_DETAIL.finestLevel = before;
    }
  }, 240_000);

  it('writes the terraces as the CPU twin: grassy and stone-faced flights, a road over them (WP-2.64b)', async () => {
    const top = hillside();
    const d6 = tileForDirection(top, 6);
    const [data] = await load([d6]);
    const at = (along: number, across: number) => offsetPoint(top, 0.6, along, across, R);
    // Two neighboring flights sharing an edge (one settlement's steps) and a stone-faced one apart.
    const flight = (
      c: Vec3d,
      ring: number[],
      step: number,
      z0: number,
      stone: boolean,
      slope: number,
    ): TerraceFlight => ({
      center: c,
      ring: Float64Array.from(ring),
      z0,
      step,
      riser: riserShare(slope, stone),
      stone,
      settlement: 0,
      slope,
    });
    const terraces = [
      flight(at(0, 0), [-120, -100, 0, -130, 20, 0, 0, 120, -130, 90], 2.5, 0.7, false, 0.2),
      flight(at(0, 0), [0, -130, 140, -90, 150, 60, 0, 120, 20, 0], 2.5, 0.7, false, 0.3),
      flight(at(-150, 250), [-80, -70, 90, -60, 70, 80, -90, 60], 3.2, 1.9, true, 0.25),
    ];
    // A road across the first two flights: its design holds over the steps.
    const z0 = dataHeight(data!, top);
    const pts = [at(-200, -40), at(0, 10), at(200, 30)];
    const road = corridorOperator(
      {
        points: Float64Array.from(pts.flatMap((p) => [p.x, p.y, p.z])),
        elevation: Float64Array.from([z0 - 25, z0 - 5, z0 + 15]),
        halfWidth: 3,
        fillRun: 1.5,
        cutRun: 1,
        reach: 30,
        fade: 8,
        priority: 2,
      },
      0,
    );
    const edits = new TerrainEdits({ radius: R, terraces, operators: [road] });
    const bare = new TerrainEdits({ radius: R, operators: [road] });
    expect(edits.terraceCount).toBe(3);
    const before = RENDER_DETAIL.finestLevel;
    RENDER_DETAIL.finestLevel = MAX_TILE_LEVEL;
    try {
      let worst = 0;
      let moved = 0;
      let over = 0;
      let all = 0;
      for (const [level, p] of [
        [9, top],
        [11, top],
        [MAX_TILE_LEVEL, at(-60, -40)],
        [MAX_TILE_LEVEL, at(-150, 250)],
        [MAX_TILE_LEVEL, at(0, 60)],
      ] as const) {
        const t = tileForDirection(p, level);
        const { cpu, slot, m, normals } = await both(t, data!, 0, null, edits, null);
        compare(t, cpu, slot, normals);
        for (let v = 0; v < CUT_VERTICES; v++) {
          const d = Math.abs(slot[v * CUT_VALUES]! - cpu[v * CUT_VALUES]!);
          worst = Math.max(worst, d);
          if (d > 1e-3) over++;
          all++;
        }
        const was = buildTileMesh(
          t,
          { data: data!, parentData: null },
          {
            radius: R,
            reliefScale: params.reliefScale,
            mode: 'biome',
            detail,
            lakeShore: true,
            edits: bare,
          },
        );
        for (let v = 0; v < CUT_VERTICES; v++)
          if (Math.abs(m.height[v]! - was.height[v]!) > 0.2) moved++;
      }
      // The steps moved the ground, and the twins agree on it: within the other edits' bound
      // everywhere (compare), and within a millimeter but on the risers' steepest vertices, where
      // the steps multiply the unedited ground's own difference between the twins (a few tenths
      // of a millimeter at 1 km) by the riser's gain, 1.5 / riser (D-766).
      expect(moved).toBeGreaterThan(500);
      expect(worst).toBeLessThan(BOUND);
      expect(over / all).toBeLessThan(0.01);
      console.log(
        `terraces: ${moved} vertices moved, the largest height difference ${(worst * 1000).toFixed(3)} mm, ` +
          `${over} of ${all} vertices over a millimeter`,
      );
    } finally {
      RENDER_DETAIL.finestLevel = before;
    }
  }, 240_000);

  it('writes layer 0 as the CPU twin: the five brushes at their bounds, a page, a pin, the materials (WP-2.101a, WP-2.101b)', async () => {
    const top = peak();
    const d6 = tileForDirection(top, 6);
    const p5 = parentTile(d6)!;
    const [data, parentData] = await load([d6, p5]);
    await synth!.synthesize([{ key: p5, page: 0, cpu: false }], pages);
    const { ops, pins } = deformStressSet(top, R);
    // The brushes with a pad among them (the strict layers act where the ground is drawn).
    const pad = offsetPoint(top, 1.0, 60, -40, R);
    const padEdit = {
      center: pad,
      heading: 0.4,
      along0: -20,
      along1: 20,
      across0: -10,
      across1: 12,
      elevation: dataHeight(data!, pad) - 2,
      margin: 12,
    };
    const warped = new TerrainEdits({ radius: R, deform: ops, pins, pads: [padEdit] });
    const plain = new TerrainEdits({ radius: R, pads: [padEdit] });
    let worst = 0;
    let moved = 0;
    let recolored = 0;
    for (const t of [d6, ...[8, 10, 11, 12].map((l) => tileForDirection(top, l))]) {
      const parent = t.level === 6 ? { data: parentData!, page: 0 } : null;
      const { cpu, slot, m, normals } = await both(t, data!, 0, parent, warped, null);
      worst = Math.max(worst, compare(t, cpu, slot, normals));
      const opts: MeshOptions = {
        radius: R,
        reliefScale: params.reliefScale,
        mode: 'biome',
        detail,
        lakeShore: true,
        edits: plain,
      };
      const before = buildTileMesh(t, { data: data!, parentData: parent?.data ?? null }, opts);
      for (let v = 0; v < CUT_VERTICES; v++) {
        if (Math.abs(m.height[v]! - before.height[v]!) > 0.1) moved++;
        // The materials move with the ground (WP-2.101b): the color or the forest of a vertex.
        if (
          Math.abs(m.forest[v]! - before.forest[v]!) > 0.01 ||
          Math.abs(m.color[v * 3]! - before.color[v * 3]!) > 0.01
        )
          recolored++;
      }
    }
    expect(moved).toBeGreaterThan(500);
    expect(recolored).toBeGreaterThan(0);
    console.log(
      `layer 0: ${moved} vertices moved over 10 cm, ${recolored} took another color or forest, the largest height difference ${(worst * 1000).toFixed(2)} mm`,
    );
  }, 300_000);

  it("writes the beds' hold as the CPU twin: banks over beds, overlapping beds, a free end (WP-2.93b)", async () => {
    const top = peak();
    const [data] = await load([tileForDirection(top, 6)]);
    // A in a cutting; B beside it on a fill, its bank over A's bed; C of a lower priority
    // ending on A's centerline; D of A's priority crossing A and B, so beds overlap.
    const line = (heading: number, along: number, across: number, len: number, dz: number) => {
      const a = offsetPoint(top, heading, along - len / 2, across, R);
      const b = offsetPoint(top, heading, along + len / 2, across, R);
      return {
        points: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z]),
        elevation: Float64Array.from([dataHeight(data!, a) + dz, dataHeight(data!, b) + dz]),
      };
    };
    const banks = { fillRun: 1.5, cutRun: 1, fade: 10 };
    const corridors = [
      { ...line(0.4, 0, 0, 900, -7), ...banks, halfWidth: 4, reach: 40, priority: 2 },
      { ...line(0.4, 0, 14, 900, 8), ...banks, halfWidth: 3, reach: 35, priority: 2 },
      {
        ...line(0.4 + Math.PI / 2, -100, 0, 200, 3),
        ...banks,
        halfWidth: 3,
        reach: 30,
        priority: 1,
      },
      { ...line(0.4 + 1.2, 0, 0, 500, 2), ...banks, halfWidth: 3, reach: 30, priority: 2 },
    ];
    const ops = (bed: boolean) => corridors.map((c, i) => ({ ...corridorOperator(c, i), bed }));
    const held = new TerrainEdits({ radius: R, operators: ops(true) });
    const loose = new TerrainEdits({ radius: R, operators: ops(false) });
    let worst = 0;
    let moved = 0;
    for (const l of [9, 10, 11]) {
      const t = tileForDirection(top, l);
      const { cpu, slot, m } = await both(t, data!, 0, null, held, null);
      worst = Math.max(worst, compare(t, cpu, slot));
      const opts: MeshOptions = {
        radius: R,
        reliefScale: params.reliefScale,
        mode: 'biome',
        detail,
        lakeShore: true,
      };
      const without = buildTileMesh(
        t,
        { data: data!, parentData: null },
        { ...opts, edits: loose },
      );
      for (let v = 0; v < CUT_VERTICES; v++)
        if (Math.abs(m.height[v]! - without.height[v]!) > 0.1) moved++;
    }
    // The beds moved the ground where the corridors meet, and the GPU follows the CPU there.
    expect(moved).toBeGreaterThan(100);
    console.log(
      `beds: ${moved} vertices moved, the largest difference ${(worst * 1000).toFixed(2)} mm`,
    );
  }, 240_000);

  it('writes the organic shoulders as the CPU twin: rounded, varied, warped, aged (WP-2.94a)', async () => {
    const top = peak();
    const [data] = await load([tileForDirection(top, 6)]);
    const line = (heading: number, across: number, len: number, dz: number) => {
      const a = offsetPoint(top, heading, -len / 2, across, R);
      const b = offsetPoint(top, heading, len / 2, across, R);
      return {
        points: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z]),
        elevation: Float64Array.from([dataHeight(data!, a) + dz, dataHeight(data!, b) + dz]),
      };
    };
    const banks = { fillRun: 1.5, cutRun: 1, fade: 10 };
    // A cutting of a young track and an embankment of an old main road, near the peak.
    const plain = [
      { ...line(0.7, 0, 900, -9), ...banks, halfWidth: 4, reach: 40, priority: 0 },
      { ...line(0.7 + 1.4, 60, 900, 7), ...banks, halfWidth: 3, reach: 35, priority: 4 },
    ];
    const organic = plain.map((c, i) => ({
      ...c,
      organic: { ...roadOrganic(1983, i, c.priority), age: i === 0 ? 0 : 1 },
    }));
    const edits = new TerrainEdits({ radius: R, corridors: organic });
    const flat = new TerrainEdits({ radius: R, corridors: plain });
    let worst = 0;
    let moved = 0;
    for (const l of [9, 10, 11, 12]) {
      const t = tileForDirection(offsetPoint(top, 0.7, 20, 8, R), l);
      const { cpu, slot, m } = await both(t, data!, 0, null, edits, null);
      worst = Math.max(worst, compare(t, cpu, slot));
      const opts: MeshOptions = {
        radius: R,
        reliefScale: params.reliefScale,
        mode: 'biome',
        detail,
        lakeShore: true,
      };
      const before = buildTileMesh(t, { data: data!, parentData: null }, { ...opts, edits: flat });
      for (let v = 0; v < CUT_VERTICES; v++)
        if (Math.abs(m.height[v]! - before.height[v]!) > 0.1) moved++;
    }
    // The organic shapes moved the banks, and the GPU follows the CPU there.
    expect(moved).toBeGreaterThan(100);
    console.log(
      `organic: ${moved} vertices moved, the largest difference ${(worst * 1000).toFixed(2)} mm`,
    );
    // The fade to plain before a mouth (D-572 (f), WP-2.94b): the cutting plain to station 460 and
    // the embankment from station 470, fading over the 30 m beyond, through the tiles above.
    const faded = new TerrainEdits({
      radius: R,
      corridors: [
        { ...organic[0]!, plain: [460, ORGANIC.noEnd] as const },
        { ...organic[1]!, plain: [-ORGANIC.noEnd, 470] as const },
      ],
    });
    let fadeWorst = 0;
    let differs = 0;
    for (const l of [10, 11, 12]) {
      const t = tileForDirection(offsetPoint(top, 0.7, 20, 8, R), l);
      const { cpu, slot, m } = await both(t, data!, 0, null, faded, null);
      fadeWorst = Math.max(fadeWorst, compare(t, cpu, slot));
      const opts: MeshOptions = {
        radius: R,
        reliefScale: params.reliefScale,
        mode: 'biome',
        detail,
        lakeShore: true,
      };
      const full = buildTileMesh(t, { data: data!, parentData: null }, { ...opts, edits });
      for (let v = 0; v < CUT_VERTICES; v++)
        if (Math.abs(m.height[v]! - full.height[v]!) > 0.1) differs++;
    }
    expect(differs).toBeGreaterThan(50);
    console.log(
      `organic fade: ${differs} vertices plainer, the largest difference ${(fadeWorst * 1000).toFixed(2)} mm`,
    );
  }, 240_000);

  it("writes the organic road's surface as the CPU twin: crossfall, crown, width, undulation (WP-2.104a)", async () => {
    const top = peak();
    const [data] = await load([tileForDirection(top, 6)]);
    // Two roads near the peak bending through 12 points: a great road with its crown banked in
    // its bend and a cart road out-sloped, both undulating, their widths varying.
    const bend = (heading: number, across: number, len: number, dz: number, turn: number) => {
      const n = 12;
      const pts: number[] = [];
      const z: number[] = [];
      for (let i = 0; i < n; i++) {
        const f = i / (n - 1) - 0.5;
        const q = offsetPoint(top, heading, f * len, across + turn * f * f * len, R);
        pts.push(q.x, q.y, q.z);
        z.push(dataHeight(data!, q) + dz);
      }
      return { points: Float64Array.from(pts), elevation: Float64Array.from(z) };
    };
    const banks = { fillRun: 1.5, cutRun: 1, fade: 10 };
    const plain = [
      { ...bend(0.7, 0, 900, -3, 0.3), ...banks, halfWidth: 7, reach: 40, priority: 4 },
      { ...bend(0.7 + 1.4, 60, 900, 2, -0.2), ...banks, halfWidth: 4.5, reach: 35, priority: 2 },
    ];
    const keys = ['main', 'local'] as const;
    const surfaced = plain.map((c, i) => {
      const n = c.elevation.length;
      const station = new Float64Array(n);
      for (let j = 1; j < n; j++)
        station[j] =
          station[j - 1]! +
          Math.hypot(
            c.points[j * 3]! - c.points[j * 3 - 3]!,
            c.points[j * 3 + 1]! - c.points[j * 3 - 2]!,
            c.points[j * 3 + 2]! - c.points[j * 3 - 1]!,
          ) *
            R;
      const surface = roadSection(
        {
          key: keys[i]!,
          points: c.points,
          station,
          design: c.elevation,
          ground: c.elevation,
          side: null,
          first: 0,
          span: [0, station[n - 1]!],
          fade: [10, 40],
          halfWidth: c.halfWidth,
          seed: 1983,
          link: i,
          switches: { camber: true, width: true, undulation: true },
        },
        R,
      )!;
      // A stronger crossfall and undulation than the classes', so the twins differ where they could.
      for (let j = 0; j < n; j++) surface.section[j * 3] = (i === 0 ? 0.04 : -0.04) * Math.sin(j);
      return { ...c, surface };
    });
    const edits = new TerrainEdits({ radius: R, corridors: surfaced });
    const flat = new TerrainEdits({ radius: R, corridors: plain });
    let worst = 0;
    let moved = 0;
    for (const l of [9, 10, 11, 12]) {
      const t = tileForDirection(offsetPoint(top, 0.7, 20, 8, R), l);
      const { cpu, slot, m } = await both(t, data!, 0, null, edits, null);
      worst = Math.max(worst, compare(t, cpu, slot));
      const opts: MeshOptions = {
        radius: R,
        reliefScale: params.reliefScale,
        mode: 'biome',
        detail,
        lakeShore: true,
      };
      const before = buildTileMesh(t, { data: data!, parentData: null }, { ...opts, edits: flat });
      for (let v = 0; v < CUT_VERTICES; v++)
        if (Math.abs(m.height[v]! - before.height[v]!) > 0.02) moved++;
    }
    expect(moved).toBeGreaterThan(100);
    console.log(
      `organic surface: ${moved} vertices moved, the largest difference ${(worst * 1000).toFixed(2)} mm`,
    );
  }, 300_000);

  it('writes the carving by the ground as the CPU twin: rock faces, benches, a berm (WP-2.95a)', async () => {
    const top = peak();
    const [data] = await load([tileForDirection(top, 6)]);
    const line = (heading: number, across: number, len: number, dz: number) => {
      const a = offsetPoint(top, heading, -len / 2, across, R);
      const b = offsetPoint(top, heading, len / 2, across, R);
      return {
        points: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z]),
        elevation: Float64Array.from([dataHeight(data!, a) + dz, dataHeight(data!, b) + dz]),
      };
    };
    const banks = { fillRun: 1.5, cutRun: 1, fade: 10 };
    // Granite with its benches at one end, limestone under 3 m of till at the other.
    const carve = new Float64Array(2 * CARVE_WORDS);
    const gr = CARVING[RockKind.Granite]!;
    const li = CARVING[RockKind.Limestone]!;
    const ti = CARVING[RockKind.Till]!;
    carve.set([runOf(gr.faceDeg), runOf(gr.faceDeg), gr.fillRun, 0, 0, gr.bench, gr.crest], 0);
    carve.set(
      [runOf(li.faceDeg), runOf(ti.faceDeg), ti.fillRun, 3, CARVE.berm, li.bench, ti.crest],
      CARVE_WORDS,
    );
    const plain = [
      { ...line(0.7, 0, 900, -18), ...banks, halfWidth: 4, reach: 80, priority: 2 },
      { ...line(0.7 + 1.4, 60, 900, 7), ...banks, halfWidth: 3, reach: 60, priority: 4 },
    ];
    const organic = plain.map((c, i) => ({
      ...c,
      organic: { ...roadOrganic(1983, i, c.priority), age: i === 0 ? 0.2 : 0.8 },
    }));
    const carved = organic.map((c) => ({ ...c, carve }));
    const edits = new TerrainEdits({ radius: R, corridors: carved });
    const flat = new TerrainEdits({ radius: R, corridors: organic });
    let worst = 0;
    let moved = 0;
    for (const lv of [9, 10, 11, 12]) {
      const tk = tileForDirection(offsetPoint(top, 0.7, 20, 8, R), lv);
      const { cpu, slot, m } = await both(tk, data!, 0, null, edits, null);
      worst = Math.max(worst, compare(tk, cpu, slot));
      const opts: MeshOptions = {
        radius: R,
        reliefScale: params.reliefScale,
        mode: 'biome',
        detail,
        lakeShore: true,
      };
      const before = buildTileMesh(tk, { data: data!, parentData: null }, { ...opts, edits: flat });
      for (let v = 0; v < CUT_VERTICES; v++)
        if (Math.abs(m.height[v]! - before.height[v]!) > 0.1) moved++;
    }
    // The carving moved the banks, and the GPU follows the CPU there.
    expect(moved).toBeGreaterThan(100);
    console.log(
      `carving: ${moved} vertices moved, the largest difference ${(worst * 1000).toFixed(2)} mm`,
    );
  }, 240_000);

  it("writes the stack's operators as the CPU twin: a hairpin, every footprint, target and blend (WP-2.92)", async () => {
    const top = peak();
    const d6 = tileForDirection(top, 6);
    const p5 = parentTile(d6)!;
    const [data, parentData] = await load([d6, p5]);
    await synth!.synthesize([{ key: p5, page: 0, cpu: false }], pages);
    const at = (along: number, across: number) => offsetPoint(top, 0.6, along, across, R);
    // A hairpin: two legs 24 m apart joined by a half circle, climbing 8 %.
    const pts: Vec3d[] = [];
    const leg = 300;
    for (let a = -leg; a <= 0; a += 25) pts.push(at(a, -12));
    for (let k = 1; k < 12; k++) {
      const t = (k / 12) * Math.PI;
      pts.push(at(12 * Math.sin(t), -12 * Math.cos(t)));
    }
    for (let a = 0; a >= -leg; a -= 25) pts.push(at(a, 12));
    const z0 = dataHeight(data!, top);
    const station = [0];
    for (let i = 1; i < pts.length; i++)
      station.push(station[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!) * R);
    const hairpin = corridorOperator(
      {
        points: Float64Array.from(pts.flatMap((p) => [p.x, p.y, p.z])),
        elevation: Float64Array.from(station.map((s) => z0 - 20 + 0.08 * s)),
        halfWidth: 4,
        fillRun: 1.5,
        cutRun: 1,
        reach: 40,
        fade: 10,
        priority: 2,
      },
      0,
    );
    const operators: EditOperator[] = [
      hairpin,
      // Layer 1: a capsule raising the ground 5 m, a disc cut by a smooth min, a smooth max.
      {
        layer: LAYER.landform,
        priority: 0,
        source: { kind: 'nudge', ref: 1 },
        footprint: { kind: 'capsule', a: at(-400, 150), b: at(-100, 200), radius: 40 },
        target: { kind: 'offset', delta: 5 },
        blend: 'add',
        falloff: { inner: 0, outer: 30 },
      },
      {
        layer: LAYER.landform,
        priority: 0,
        source: { kind: 'nudge', ref: 2 },
        footprint: { kind: 'disc', center: at(200, -200), radius: 60 },
        target: { kind: 'plane', z: z0 - 30, tilt: [0.05, -0.02] },
        blend: 'smin',
        k: 4,
        falloff: { inner: 0, outer: 40 },
      },
      {
        layer: LAYER.landform,
        priority: 0,
        source: { kind: 'nudge', ref: 3 },
        footprint: { kind: 'disc', center: at(250, 200), radius: 50 },
        target: { kind: 'offset', delta: 25 },
        blend: 'smax',
        k: 6,
        falloff: { inner: 0, outer: 40, curve: 'smoother' },
      },
      // Layer 2: a polygon terrace at a tilted plane, over the hairpin's priority.
      {
        layer: LAYER.formation,
        priority: 5,
        source: { kind: 'bench', ref: 4 },
        footprint: {
          kind: 'polygon',
          center: at(-150, -150),
          heading: 0.6 + 0.3,
          ring: Float64Array.from([-60, -20, 60, -30, 70, 25, -50, 35]),
          cornerRadius: 5,
        },
        target: { kind: 'plane', z: z0 - 10, tilt: [0.03, 0] },
        blend: 'set',
        falloff: { inner: 0, outer: 25, curve: 'smoother' },
        cover: 'weight',
      },
      // Layer 1: a berm (WP-2.103) along a bend, its height, top and flanks varying, crossing
      // the hairpin's first leg.
      bermOperator(
        {
          points: Float64Array.from(
            [-420, -360, -300, -240, -180, -120].flatMap((a) => {
              const q = at(a, -60 + 0.002 * (a + 300) * (a + 300));
              return [q.x, q.y, q.z];
            }),
          ),
          height: Float64Array.from([0, 3, 6, 5, 2, 0]),
          top: Float64Array.from([0, 3, 12, 8, 1.5, 0]),
          tan: Float64Array.from([0.7, 0.7, 0.5, 0.36, 0.2, 0.2]),
          reach: (1.35 * 6) / 0.2 + 1,
        },
        7,
      ),
      // Layer 3: a disc graded down to the base where the formations raised it.
      {
        layer: LAYER.grading,
        priority: 0,
        source: { kind: 'terraform', ref: 5 },
        footprint: {
          kind: 'disc',
          center: at(-150, 0),
          radius: 30,
          axis: at(-140, 0).sub(at(-150, 0)).normalize(),
          radiusAlong: 15,
        },
        target: { kind: 'base' },
        blend: 'min',
        falloff: { inner: 0, outer: 15 },
      },
      // Layer 4: a hold raising a capsule's ground to at least a plane.
      {
        layer: LAYER.hold,
        priority: 0,
        source: { kind: 'hold', ref: 6 },
        footprint: { kind: 'capsule', a: at(0, -300), b: at(100, -350), radius: 20 },
        target: { kind: 'offset', delta: 12 },
        blend: 'max',
        falloff: { inner: 0, outer: 10 },
      },
    ];
    const edits = new TerrainEdits({ radius: R, operators });
    // Every operator moves the ground somewhere.
    for (const p of [
      at(-250, 170),
      at(200, -200),
      at(250, 200),
      at(-150, -150),
      at(50, -320),
      at(-200, 12),
      at(-300, -60),
    ]) {
      const h = dataHeight(data!, p);
      expect(Math.abs(edits.apply(p.clone().normalize(), h) - h)).toBeGreaterThan(0.5);
    }
    let worst = 0;
    for (const t of [d6, ...[7, 8, 9].map((l) => tileForDirection(top, l))]) {
      const parent = t.level === 6 ? { data: parentData!, page: 0 } : null;
      const { cpu, slot, normals } = await both(t, data!, 0, parent, edits, clearing(top));
      worst = Math.max(worst, compare(t, cpu, slot, normals));
    }
    console.log(`stack: the largest height difference ${(worst * 1000).toFixed(2)} mm`);
  }, 240_000);

  it("takes the edits into a baked tile's parent normal, as its parent draws them (WP-2.42b)", async () => {
    const top = peak();
    const d6 = tileForDirection(top, 6);
    const p5 = parentTile(d6)!;
    const [data, parentData] = await load([d6, p5]);
    await synth!.synthesize([{ key: p5, page: 0, cpu: false }], pages);
    // A broad terrace with banks wide enough for the parent's samples (96 m apart) to see:
    // the roads' corridors reach under 100 m and barely turn a level-5 normal (0.02° in
    // editsAround's), so this edit is larger than a road's.
    const center = offsetPoint(top, 0.7, 300, 200, R);
    const edits = new TerrainEdits({
      radius: R,
      corridors: [],
      pads: [
        {
          center,
          heading: 0.4,
          along0: -400,
          along1: 400,
          across0: -300,
          across1: 300,
          elevation: dataHeight(data!, center) + 30,
          margin: 300,
        },
      ],
    });
    const opts = (e: TerrainEdits | null): MeshOptions => ({
      radius: R,
      reliefScale: params.reliefScale,
      mode: 'biome',
      detail,
      lakeShore: true,
      edits: e,
    });
    // The child's parent normals (the slot's, the CPU twin's within half a degree) against the
    // parent's own normals at the same vertices, with the edits and, as before, without.
    const { cpu, slot, normals } = await both(
      d6,
      data!,
      0,
      { data: parentData!, page: 0 },
      edits,
      null,
    );
    compare(d6, cpu, slot, normals);
    const parent = buildTileMesh(p5, { data: parentData!, parentData: null }, opts(edits));
    const plain = buildTileMesh(p5, { data: parentData!, parentData: null }, opts(null));
    const angle = (a: ArrayLike<number>, ai: number, b: ArrayLike<number>, bi: number) =>
      Math.acos(Math.min(1, a[ai]! * b[bi]! + a[ai + 1]! * b[bi + 1]! + a[ai + 2]! * b[bi + 2]!)) /
      DEG;
    const now: number[] = [];
    const before: number[] = [];
    const V = TILE_SEGMENTS + 1;
    for (let j = 0; j <= TILE_SEGMENTS; j += 2)
      for (let i = 0; i <= TILE_SEGMENTS; i += 2) {
        const qi = (d6.x & 1) * (TILE_SEGMENTS / 2) + i / 2;
        const qj = (d6.y & 1) * (TILE_SEGMENTS / 2) + j / 2;
        const q = (qj * V + qi) * 3;
        // Where the edits turn the parent's normal by a degree or more.
        if (angle(parent.normal, q, plain.normal, q) < 1) continue;
        const k = (j * CUT_EDGE + i) * 2 + 1;
        now.push(angle(normals!.slot, k * 3, parent.normal, q));
        before.push(angle(plain.normal, q, parent.normal, q));
      }
    const p90 = (x: number[]) => [...x].sort((a, b) => a - b)[Math.floor(x.length * 0.9)]!;
    console.log(
      `parent normals on ${now.length} edited vertices: 90th percentile ${p90(now).toFixed(2)}° from the parent's (${p90(before).toFixed(2)}° without the edits)`,
    );
    expect(now.length).toBeGreaterThan(10);
    expect(p90(now)).toBeLessThan(p90(before) / 3);
  }, 120_000);

  it('culls the runs and splits the submissions without changing a bit (WP-2.92a)', async () => {
    const top = peak();
    const d6 = tileForDirection(top, 6);
    const [data] = await load([d6]);
    // A road winding over 4 km round the peak: hundreds of segments in each anchor's lists.
    const z0 = dataHeight(data!, top);
    const pts: Vec3d[] = [];
    for (let k = 0; k <= 400; k++) {
      const u = k / 400;
      pts.push(offsetPoint(top, 0.3, -2000 + 4000 * u, 300 * Math.sin(u * 6 * Math.PI), R));
    }
    const station = [0];
    for (let i = 1; i < pts.length; i++)
      station.push(station[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!) * R);
    const edits = new TerrainEdits({
      radius: R,
      operators: [
        corridorOperator(
          {
            points: Float64Array.from(pts.flatMap((p) => [p.x, p.y, p.z])),
            elevation: Float64Array.from(station.map((x) => z0 - 30 + 0.04 * x)),
            halfWidth: 4,
            fillRun: 1.5,
            cutRun: 1,
            reach: 40,
            fade: 10,
            priority: 2,
          },
          0,
        ),
      ],
    });
    const run = async (
      t: TileKey,
      o: { cull: boolean; dispatchWork: number; wgsl?: 'current' | 'flat' },
    ): Promise<{ words: Uint32Array; visits: number; dispatches: number }> => {
      const kernel = new TileDetailKernel(g!.grid.gpu, samples!, pages!, {
        radius: R,
        reliefScale: params.reliefScale,
        detail,
        zones: zoneShift!.table,
        edits,
        anchorGround: globalMapSampler(g!.height, g!.n),
        octaves: (level) => renderDetailOctaves(level, R).length,
        geology: g!.geology,
        tally: true,
        ...o,
      });
      const out = g!.grid.gpu.storage(SLOT_BYTES, 'test.slot');
      const sum = await kernel.build(t, { dataKey: d6, dataSlot: 0, parentPage: null }, out, 0);
      const words = new Uint32Array(await g!.grid.gpu.read(out));
      out.destroy();
      kernel.dispose();
      return { words, visits: sum.tally!.exact, dispatches: sum.tally!.dispatches };
    };
    for (const t of [d6, tileForDirection(top, 7), tileForDirection(top, 9)]) {
      const walked = await run(t, { cull: false, dispatchWork: Infinity });
      const culled = await run(t, { cull: true, dispatchWork: Infinity });
      const split = await run(t, { cull: true, dispatchWork: 1e6 });
      // The flat walk (D-565 (b)): the same bits and the same visits.
      const flat = await run(t, { cull: true, dispatchWork: Infinity, wgsl: 'flat' });
      expect(flatDifference(culled.words, flat.words)).toBe('');
      expect(flat.visits).toBe(culled.visits);
      expect(culled.dispatches).toBe(1);
      expect(split.dispatches).toBeGreaterThan(1);
      expect(culled.visits).toBeLessThan(walked.visits);
      expect(split.visits).toBe(culled.visits);
      let diff = 0;
      for (let k = 0; k < walked.words.length; k++)
        if (culled.words[k] !== walked.words[k] || split.words[k] !== walked.words[k]) diff++;
      expect(diff).toBe(0);
      console.log(
        `L${t.level}: ${walked.visits} visits walked, ${culled.visits} culled; ${split.dispatches} submissions`,
      );
    }
    // The probes' path (D-565): pipelines created asynchronously, the jobs logged, the bits
    // the same; with `noedits` the lists are packed empty, so the slot is the unedited one.
    const t = tileForDirection(top, 7);
    const lines: string[] = [];
    const base = {
      radius: R,
      reliefScale: params.reliefScale,
      detail,
      zones: zoneShift!.table,
      anchorGround: globalMapSampler(g!.height, g!.n),
      octaves: (level: number) => renderDetailOctaves(level, R).length,
      geology: g!.geology,
      log: (line: string) => lines.push(line),
    };
    const slotOf = async (kernel: TileDetailKernel) => {
      const out = g!.grid.gpu.storage(SLOT_BYTES, 'test.slot');
      await kernel.build(t, { dataKey: d6, dataSlot: 0, parentPage: null }, out, 0);
      const words = new Uint32Array(await g!.grid.gpu.read(out));
      out.destroy();
      kernel.dispose();
      return words;
    };
    const probed = await slotOf(
      await TileDetailKernel.create(g!.grid.gpu, samples!, pages!, {
        ...base,
        edits,
        wgsl: 'flat',
      }),
    );
    expect(
      flatDifference((await run(t, { cull: true, dispatchWork: Infinity })).words, probed),
    ).toBe('');
    expect(lines.some((l) => l.startsWith('the main pipeline is ready'))).toBe(true);
    expect(lines.some((l) => l.includes('the first with edits') && l.endsWith('dispatching'))).toBe(
      true,
    );
    expect(lines.some((l) => l.endsWith('submitted'))).toBe(true);
    expect(lines.some((l) => l.includes(': done, heights'))).toBe(true);
    const plain = await slotOf(new TileDetailKernel(g!.grid.gpu, samples!, pages!, base));
    const empty = await slotOf(
      new TileDetailKernel(g!.grid.gpu, samples!, pages!, {
        ...base,
        edits,
        probes: ['noedits'],
        log: null,
      }),
    );
    expect(flatDifference(plain, empty)).toBe('');
    expect(flatDifference(plain, probed)).not.toBe('');
  }, 300_000);

  /** Residual pages over (2·r + 1)² blocks round `center`: a smooth wave of ±`amp` decimeters. */
  function waveResidual(center: Vec3d, r: number, amp: number): ResidualPages {
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    directionToCubeFace(center, uv);
    const B = SETTLE.block;
    const cbx = Math.floor((uv.u * SETTLE.cells) / B);
    const cby = Math.floor((uv.v * SETTLE.cells) / B);
    const out = new ResidualPages();
    for (let by = cby - r; by <= cby + r; by++)
      for (let bx = cbx - r; bx <= cbx + r; bx++) {
        const q = new Int8Array(BLOCK_NODES);
        for (let k = 0; k < BLOCK_NODES; k++) {
          const i = bx * B + (k % B);
          const j = by * B + Math.floor(k / B);
          q[k] = Math.round(amp * Math.sin(i / 9) * Math.cos(j / 7));
        }
        out.set(uv.face, bx, by, q);
      }
    return out;
  }

  it("adds the settle pass's residual as the CPU twin does (WP-2.94b)", async () => {
    const top = peak();
    const d6 = tileForDirection(top, 6);
    const [data] = await load([d6]);
    const edits = editsAround(data!, top);
    const plain = editsAround(data!, top);
    edits.setResidual(waveResidual(top, 24, 20));
    let worst = 0;
    let moved = 0;
    for (const t of [8, 10, 11, 12].map((l) => tileForDirection(top, l))) {
      const { cpu, slot, normals, m } = await both(t, data!, 0, null, edits, clearing(top));
      worst = Math.max(worst, compare(t, cpu, slot, normals));
      const without = buildTileMesh(
        t,
        { data: data!, parentData: null },
        {
          radius: R,
          reliefScale: params.reliefScale,
          mode: 'biome',
          detail,
          lakeShore: true,
          edits: plain,
        },
      );
      for (let v = 0; v < CUT_VERTICES; v++)
        if (Math.abs(m.height[v]! - without.height[v]!) > 0.5) moved++;
    }
    expect(moved).toBeGreaterThan(100);
    console.log(
      `residual: the largest height difference ${(worst * 1000).toFixed(2)} mm, ${moved} vertices moved`,
    );
  }, 240_000);

  it('settles a patch on the GPU as the CPU reference, from the surfaces the CPU draws (WP-2.94b)', async () => {
    const top = peak();
    const d6 = tileForDirection(top, 6);
    const [data] = await load([d6]);
    const edits = editsAround(data!, top);
    const opts = {
      radius: R,
      reliefScale: params.reliefScale,
      detail,
      edits,
      anchorGround: globalMapSampler(g!.height, g!.n),
      octaves: (level: number) => renderDetailOctaves(level, R).length,
    };
    const kernel = new SettleKernel(g!.grid.gpu, opts, 2);
    await synth!.synthesize(
      [{ key: d6, page: null, cpu: false, samples: 0 }],
      null,
      kernel.samples,
    );
    const uv: CubeFaceUv = { face: 0, u: 0, v: 0 };
    directionToCubeFace(top, uv);
    const B = SETTLE.block;
    const cbx = Math.floor((uv.u * SETTLE.cells) / B);
    const cby = Math.floor((uv.v * SETTLE.cells) / B);
    const own: [number, number][] = [];
    for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) own.push([cbx + x, cby + y]);
    const p = patchBlocks(uv.face, own, () => true, R);
    const per8 = SETTLE.cells / 256 / B;
    const by8 = new Map<string, { t8: TileKey; items: number[] }>();
    for (let s = 0; s < p.count; s++) {
      const t8 = tileKey(uv.face, 8, Math.floor(p.bx[s]! / per8), Math.floor(p.by[s]! / per8));
      const k = tileKeyString(t8);
      if (!by8.has(k)) by8.set(k, { t8, items: [] });
      by8.get(k)!.items.push(s, p.bx[s]!, p.by[s]!, p.candidate[s] ? 2 : 0);
    }
    const groups = [...by8.values()].map((e) => ({
      job: kernel.job(e.t8, d6, 0),
      items: Uint32Array.from(e.items),
    }));
    const run = await kernel.run(p, groups, true);
    kernel.dispose();

    // The inputs: at the nodes on the finest level's vertices, the CPU mesh's unedited heights and
    // the detail kernel's edited ones (bit for bit: the same WGSL on the same job's data), and the
    // CPU's edited ones (the detail kernel's own bound against them).
    const meshes = new Map<
      string,
      { kernel: Float64Array; edited: Float32Array; base: Float32Array }
    >();
    const meshOf = async (t: TileKey) => {
      const k = tileKeyString(t);
      let e = meshes.get(k);
      if (!e) {
        const o = {
          radius: R,
          reliefScale: params.reliefScale,
          mode: 'biome' as const,
          detail,
          lakeShore: true,
        };
        const { slot, m } = await both(t, data!, 0, null, edits, null);
        e = {
          kernel: slot,
          edited: m.height,
          base: buildTileMesh(t, { data: data!, parentData: null }, o).height,
        };
        meshes.set(k, e);
      }
      return e;
    };
    let worstBase = 0;
    let worstKernel = 0;
    let worstFinal = 0;
    let compared = 0;
    let held = 0;
    for (let k = 0; k < p.count * BLOCK_NODES; k++) {
      const [i, j] = nodeIJ(p, k);
      if (run.held![k]) held++;
      if (i % 3 !== 0 || j % 3 !== 0) continue;
      const gx = i / 3;
      const gy = j / 3;
      const t = tileKey(
        uv.face,
        12,
        Math.floor(gx / TILE_SEGMENTS),
        Math.floor(gy / TILE_SEGMENTS),
      );
      const v = (gy - t.y * TILE_SEGMENTS) * CUT_EDGE + gx - t.x * TILE_SEGMENTS;
      const m = await meshOf(t);
      worstBase = Math.max(worstBase, Math.abs(run.base![k]! - m.base[v]!));
      worstKernel = Math.max(worstKernel, Math.abs(run.final![k]! - m.kernel[v * CUT_VALUES]!));
      worstFinal = Math.max(worstFinal, Math.abs(run.final![k]! - m.edited[v]!));
      compared++;
    }
    console.log(
      `settle inputs: ${compared} nodes in ${meshes.size} tiles; base within ${(worstBase * 1000).toFixed(2)} mm of the CPU, ` +
        `final within ${(worstKernel * 1000).toFixed(2)} mm of the detail kernel and ${(worstFinal * 1000).toFixed(2)} mm of the CPU; ${held} held`,
    );
    expect(worstBase).toBeLessThan(BOUND);
    expect(worstKernel).toBe(0);
    // The edited heights keep the centimeter at every altitude: the walk runs in meters
    // relative to the anchor's ground and adds the ground back once (D-675).
    expect(worstFinal).toBeLessThan(BOUND);
    expect(held).toBeGreaterThan(1000);

    // The steps: the CPU reference on the GPU's inputs gives the same decimeters, but for rounding.
    p.base.set(run.base!);
    p.final.set(run.final!);
    p.held.set(run.held!);
    const st = settlePatch(p);
    let nonzero = 0;
    let differ = 0;
    let worstQ = 0;
    for (let k = 0; k < p.count * BLOCK_NODES; k++) {
      if (st.q[k] !== 0) nonzero++;
      const d = Math.abs(st.q[k]! - run.q[k]!);
      if (d > 0) differ++;
      worstQ = Math.max(worstQ, d);
    }
    console.log(
      `settle steps: ${nonzero} non-zero decimeters, ${differ} differ (at most ${worstQ})`,
    );
    expect(nonzero).toBeGreaterThan(500);
    expect(worstQ).toBeLessThanOrEqual(1);
    expect(differ).toBeLessThan(nonzero * 0.01 + 1);
  }, 300_000);

  it('gives vertices two tiles share the same bits', async () => {
    const top = peak();
    const d6 = tileForDirection(top, 6);
    const [data] = await load([d6]);
    const edits = editsAround(data!, top);
    const slotOf = async (t: TileKey) => (await both(t, data!, 0, null, edits, null)).slot;
    const shown = (s: Float64Array, i: number, j: number, k = 5) =>
      s[(j * CUT_EDGE + i) * CUT_VALUES + k]!;
    // Two level-9 neighbors in the same level-6 tile, side by side.
    const a = tileForDirection(top, 9);
    const b = neighborTile(a, a.x % 2 === 0 ? 1 : -1, 0);
    expect(dataTileFor(b)).toEqual(d6);
    const [sa, sb] = [await slotOf(a), await slotOf(b)];
    const ia = b.x > a.x ? TILE_SEGMENTS : 0;
    for (let j = 0; j <= TILE_SEGMENTS; j++)
      expect(shown(sb, TILE_SEGMENTS - ia, j)).toBe(shown(sa, ia, j));
    // A level-9 tile against the level-8 neighbor of its parent: the fine tile's morph target
    // on the shared edge is the coarse tile's own surface.
    const fine = childTiles(parentTile(a)!)[0]!;
    const coarse = neighborTile(parentTile(fine)!, -1, 0);
    if (dataTileFor(coarse).x === d6.x && dataTileFor(coarse).y === d6.y) {
      const [sf, sc] = [await slotOf(fine), await slotOf(coarse)];
      // fine's i = 0 edge, at even j, lies on coarse's i = 64 edge at j / 2 + its offset.
      const off = (fine.y & 1) * (TILE_SEGMENTS / 2);
      for (let j = 0; j <= TILE_SEGMENTS; j += 2)
        expect(shown(sf, 0, j, 6)).toBe(shown(sc, TILE_SEGMENTS, off + j / 2));
    }
  }, 120_000);

  it('gives a vertex on a face seam the same bits from both faces', async () => {
    const edge = seamLand();
    const t = tileForDirection(edge, 8);
    expect(t.x).toBe(0);
    const u = neighborTile(t, -1, 0);
    expect(u.face).not.toBe(t.face);
    const [dt, du] = await load([dataTileFor(t), dataTileFor(u)]);
    const st = (await both(t, dt!, 0, null, null, null)).slot;
    const su = (await both(u, du!, 1, null, null, null)).slot;
    // Collect the seam's shown heights by direction from both tiles.
    const n = TILE_SEGMENTS * 2 ** t.level;
    const byPoint = (s: Float64Array, k: TileKey) => {
      const out = new Map<string, number>();
      const dir = new Vec3d();
      for (let j = 0; j <= TILE_SEGMENTS; j++) {
        for (let i = 0; i <= TILE_SEGMENTS; i++) {
          const gx = k.x * TILE_SEGMENTS + i;
          const gy = k.y * TILE_SEGMENTS + j;
          if (gx !== 0 && gy !== 0 && gx !== n && gy !== n) continue;
          cubeFaceUvToDirection(k.face, gx / n, gy / n, dir);
          const key = [dir.x, dir.y, dir.z].map((x) => Math.round(x * 1e9)).join(',');
          out.set(key, s[(j * CUT_EDGE + i) * CUT_VALUES + 5]!);
        }
      }
      return out;
    };
    const pt = byPoint(st, t);
    const pu = byPoint(su, u);
    let shared = 0;
    for (const [k, h] of pt) {
      const other = pu.get(k);
      if (other === undefined) continue;
      shared++;
      expect(other, k).toBe(h);
    }
    expect(shared).toBeGreaterThan(30);
  }, 120_000);

  it("puts the walker's feet on the drawn 3 m facets, within the bound", async () => {
    const top = peak();
    const t = tileForDirection(top, MAX_TILE_LEVEL);
    // The finest level has 3 m between vertices on the 500 km planet.
    expect(vertexSpacing(t.level, R)).toBeGreaterThan(2.9);
    expect(vertexSpacing(t.level, R)).toBeLessThan(3.1);
    const [data] = await load([dataTileFor(t)]);
    const edits = editsAround(data!, top);
    const opts: MeshOptions = {
      radius: R,
      reliefScale: params.reliefScale,
      mode: 'biome',
      detail,
      lakeShore: true,
      edits,
      zoneShift,
    };
    const { slot } = await both(t, data!, 0, null, edits, null);
    // The walker's ground (TerrainRenderer.displaySurfaceAt) against the slot's triangle as the
    // shared grid draws it at morph 1, at points spread over the tile.
    const feet = facetSampler(t, data!, opts);
    const n = TILE_SEGMENTS * 2 ** t.level;
    const shown = (i: number, j: number) => slot[(j * CUT_EDGE + i) * CUT_VALUES + 5]!;
    const r = rng(7, 'feet');
    let worst = 0;
    for (let k = 0; k < 2000; k++) {
      const fx = r.nextFloat() * TILE_SEGMENTS;
      const fy = r.nextFloat() * TILE_SEGMENTS;
      const d = cubeFaceUvToDirection(
        t.face,
        (t.x * TILE_SEGMENTS + fx) / n,
        (t.y * TILE_SEGMENTS + fy) / n,
      );
      const i = Math.min(TILE_SEGMENTS - 1, Math.floor(fx));
      const j = Math.min(TILE_SEGMENTS - 1, Math.floor(fy));
      const a = fx - i;
      const b = fy - j;
      const drawn =
        a >= b
          ? (1 - a) * shown(i, j) + (a - b) * shown(i + 1, j) + b * shown(i + 1, j + 1)
          : (1 - b) * shown(i, j) + a * shown(i + 1, j + 1) + (b - a) * shown(i, j + 1);
      worst = Math.max(worst, Math.abs(feet(d) - drawn));
    }
    expect(worst).toBeLessThan(BOUND);
    console.log(`feet against the drawn facets: ${(worst * 1000).toFixed(2)} mm at most`);
  }, 120_000);
});
