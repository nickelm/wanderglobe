/**
 * A settlement's ground on the GPU (P-065, D-1172): the detail kernel draws the adopted benches,
 * streets, stairs and pads as the CPU twin does, within a centimeter, a tile's parent without
 * the operators finer than it; and the terrain takes them in while it is drawn, without a hole
 * and without starting over (`TerrainRenderer.refreshGround`).
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../../src/core/cubeGrid';
import { cubeFaceUvToDirection } from '../../src/core/coords';
import type { CubeFace } from '../../src/core/coords';
import { Noise3 } from '../../src/core/noise';
import { rng } from '../../src/core/rng';
import { MAX_TILE_LEVEL, tileForDirection, tileKeyString } from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { DEG } from '../../src/core/units';
import { Vec3d } from '../../src/core/vec3d';
import {
  CUT_VALUES,
  CUT_VERTEX_WORDS,
  CUT_VERTICES,
  packCutVertices,
  SLOT_BYTES,
  unpackCutVertex,
} from '../../src/render/common/terrain/cutGrid';
import { TileDetailKernel } from '../../src/render/common/terrain/detailKernel';
import {
  buildTileMesh,
  RENDER_DETAIL,
  renderDetailOctaves,
} from '../../src/render/common/terrain/tileMesh';
import { WorldScene } from '../../src/render/world/worldScene';
import { globalMapSampler, LAYER, TerrainEdits } from '../../src/world/edits';
import type { EditOperator } from '../../src/world/edits';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { TilePagePool, TileSamplePool } from '../../src/world/gpu/tilePages';
import { TileSynthesizer } from '../../src/world/gpu/tileSynth';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { RiverIndex } from '../../src/world/riverIndex';
import { SettlementFrame } from '../../src/world/settlements/frame';
import { groundOperators } from '../../src/world/settlements/grown/groundOps';
import type { GrownPlan } from '../../src/world/settlements/grown/types';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)("a settlement's ground (GPU)", async () => {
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
        index: index!,
      })
    : null;

  /** A dry hillside 300 to 900 m up, the steepest such cell of the coarse map. */
  function hillside(): Vec3d {
    const n = g!.n;
    let best = -1;
    let most = 0;
    for (let c = 0; c < g!.height.length; c++) {
      const h = g!.height[c]!;
      const i = c % n;
      if (h < 300 || h > 900 || i === 0 || i === n - 1) continue;
      if (g!.finish.drainage.lakeDepth[c]! > 0) continue;
      const slope = Math.abs(g!.height[c + 1]! - g!.height[c - 1]!);
      if (slope > most) [most, best] = [slope, c];
    }
    return cubeFaceUvToDirection(
      Math.floor(best / (n * n)) as CubeFace,
      ((best % n) + 0.5) / n,
      ((Math.floor(best / n) % n) + 0.5) / n,
    );
  }

  /** Six rows of benches down a slope with streets between and across, stairs and two pads. */
  function hillTown(center: Vec3d, z0: number, ref: number): EditOperator[] {
    const frame = new SettlementFrame([center.x, center.y, center.z], R);
    const benches = [];
    const streets = [];
    for (let k = 0; k < 6; k++) {
      const y = -120 + 40 * k;
      const z = z0 - 9 + 3.2 * k;
      for (let i = 0; i < 4; i++) {
        const x = -160 + 80 * i;
        benches.push({
          ring: [x, y, x + 78, y + 3, x + 76, y + 34, x + 1, y + 31],
          z: z + 0.2 * i,
          tilt: [0.01, 0.02],
        });
      }
      streets.push({
        role: k === 3 ? 'main' : 'lane',
        points: [-200, y + 36, -20, y + 35, 60, y + 37, 200, y + 38],
        z: [z + 0.5, z + 0.8, z + 1, z + 1.4],
        halfWidth: k === 3 ? 4 : 1.8,
      });
    }
    streets.push({
      role: 'steps',
      points: [30, -130, 32, 0, 30, 130],
      z: [z0 - 9, z0, z0 + 10],
      halfWidth: 1.4,
    });
    const plan = {
      streets: streets.map((s) => ({ kind: 0, points: s.points, grade: 0 })),
      pads: [
        { x: -230, y: 20, angle: 0.4, halfLength: 9, halfWidth: 6, height: z0 + 2, building: 0 },
        { x: 240, y: -60, angle: 1.9, halfLength: 7, halfWidth: 5, height: z0 - 3, building: 1 },
      ],
      grown: {
        benches,
        streets,
        stairs: [
          { street: 6, x0: 32, y0: 0, z0, x1: 31, y1: 20, z1: z0 + 5, halfWidth: 1.4, risers: 28 },
        ],
      },
    } as unknown as GrownPlan;
    return groundOperators(plan, frame, { ref, radius: R });
  }

  it('is drawn by the kernel as by the CPU twin, at every level', async () => {
    const top = hillside();
    const pages = new TilePagePool(g!.grid.gpu, 4, R);
    const samples = new TileSamplePool(g!.grid.gpu, 4);
    const detail = new Noise3(rng(params.seed, 'render-detail'));
    const key = tileForDirection(top, 6);
    const [tile] = await synth!.synthesize(
      [{ key, page: null, cpu: true, samples: 0 }],
      pages,
      samples,
    );
    const data = tile!.data!;
    const z0 = globalMapSampler(g!.height, g!.n)(top);
    const edits = new TerrainEdits({ radius: R, channels: index! });
    const kernelOf = (wgsl: 'current' | 'flat') =>
      new TileDetailKernel(g!.grid.gpu, samples, pages, {
        radius: R,
        reliefScale: params.reliefScale,
        detail,
        zones: null,
        edits,
        anchorGround: globalMapSampler(g!.height, g!.n),
        octaves: (level) => renderDetailOctaves(level, R).length,
        geology: null,
        wgsl,
      } as ConstructorParameters<typeof TileDetailKernel>[3]);
    // The kernels stand before the settlement comes, as in the app.
    const kernels = [kernelOf('current'), kernelOf('flat')];
    const slotOf = async (kernel: TileDetailKernel, t: TileKey) => {
      const out = g!.grid.gpu.storage(SLOT_BYTES, 'test.slot');
      await kernel.build(t, { dataKey: key, dataSlot: 0, parentPage: null }, out, 0, null);
      const words = new Uint32Array(await g!.grid.gpu.read(out));
      out.destroy();
      return words;
    };
    const cpuOf = (t: TileKey) =>
      packCutVertices(
        buildTileMesh(
          t,
          { data, parentData: null },
          {
            radius: R,
            reliefScale: params.reliefScale,
            mode: 'biome',
            detail,
            lakeShore: true,
            edits,
          },
        ),
      );
    const heights = (words: Uint32Array) => {
      const out: number[] = [];
      for (let v = 0; v < CUT_VERTICES; v++) {
        const x = unpackCutVertex(words, v * CUT_VERTEX_WORDS);
        expect(x.length).toBe(CUT_VALUES);
        // The level's own height, and its parent's as the geomorph has it.
        out.push(x[0]!, x[5]!, x[6]!);
      }
      return out;
    };
    const before = RENDER_DETAIL.finestLevel;
    RENDER_DETAIL.finestLevel = MAX_TILE_LEVEL;
    try {
      const frame = new SettlementFrame([top.x, top.y, top.z], R);
      const places = [
        [12, 0, 0],
        [12, 130, 60],
        [12, -230, 20],
        [12, 300, 40],
        [11, 0, 0],
        [10, 60, 37],
        [10, 100, 37],
        [9, 60, 37],
      ] as const;
      const tiles = places.map(([level, x, y]) =>
        tileForDirection(new Vec3d(...frame.toSphere(x, y)), level),
      );
      const plain = tiles.map((t) => heights(cpuOf(t)));
      await slotOf(kernels[0]!, tiles[0]!);
      edits.adoptSettlement('hill', hillTown(top, z0, 0));
      // And a host's site beside it (P-079): an old bank, and a mound in it.
      const plan = (x: number, y: number) => new Vec3d(...frame.toSphere(x, y));
      const bank = [250, 280, 310, 340].map((x) => plan(x, 40));
      edits.adoptSite('mound', [
        {
          layer: LAYER.landform,
          priority: 0,
          source: { kind: 'site', ref: 5, part: 0 },
          footprint: { kind: 'disc', center: plan(300, 40), radius: 6 },
          target: { kind: 'offset', delta: 4 },
          blend: 'add',
          falloff: { inner: 0, outer: 14, curve: 'smoother' },
          minLevel: 10,
        },
        {
          layer: LAYER.landform,
          priority: 1,
          source: { kind: 'site', ref: 5, part: 1 },
          footprint: {
            kind: 'spline',
            points: Float64Array.from(bank.flatMap((p) => [p.x, p.y, p.z])),
            halfWidth: new Float64Array(bank.length).fill(1.5),
          },
          target: { kind: 'offset', delta: 1.8 },
          blend: 'add',
          falloff: { inner: 0, outer: 6, curve: 'smoother' },
          minLevel: 10,
        },
      ]);
      let worst = 0;
      const moved: number[] = [];
      for (const [i, t] of tiles.entries()) {
        const cpu = heights(cpuOf(t));
        const words = await slotOf(kernels[0]!, t);
        // The flat walk writes the same words.
        const flat = await slotOf(kernels[1]!, t);
        expect(words.findIndex((w, k) => flat[k] !== w)).toBe(-1);
        const slot = heights(words);
        let n = 0;
        for (let k = 0; k < cpu.length; k++) {
          const d = Math.abs(cpu[k]! - slot[k]!);
          worst = Math.max(worst, d);
          if (d >= 0.01) expect.fail(`${tileKeyString(t)} value ${k}: ${cpu[k]} and ${slot[k]}`);
          if (Math.abs(cpu[k]! - plain[i]![k]!) > 0.2) n++;
        }
        moved.push(n);
      }
      console.log(`largest difference ${(worst * 1000).toFixed(2)} mm; values moved ${moved}`);
      expect(moved.slice(0, 6).every((n) => n > 5)).toBe(true);
      // Coarser than every operator: the tile is the one before.
      expect(moved.at(-1)).toBe(0);
      expect(gpu!.errors).toEqual([]);
    } finally {
      RENDER_DETAIL.finestLevel = before;
      for (const k of kernels) k.dispose();
      pages.dispose();
      samples.dispose();
    }
  }, 600_000);

  it('joins the drawn terrain without a hole, as if it had always been there', async () => {
    const head = await headlessRenderer(gpu!.device, 256, 144);
    const scene = new WorldScene(head.renderer, {
      radius: R,
      grid: new CubeGrid(64),
      input: false,
    });
    scene.resize(head.width, head.height);
    scene.globe.setWorld(world);
    scene.climate.setWorld(world);
    scene.builds.budgetMs = 10_000;
    scene.postEnabled = false;
    scene.volumetrics.cloudsEnabled = false;
    const top = hillside();
    const z0 = globalMapSampler(g!.height, g!.n)(top);
    const show = (edits: TerrainEdits) =>
      scene.terrain.setWorld({
        synth: synth!,
        seed: params.seed,
        radius: R,
        reliefScale: params.reliefScale,
        rivers: index!,
        anchorGround: globalMapSampler(g!.height, g!.n),
        edits,
      });
    const o = scene.orbit;
    o.lat = Math.asin(top.y);
    o.lon = Math.atan2(top.x, top.z);
    o.altitude = o.targetAltitude = z0 + 300;
    o.tilt = 40 * DEG;
    scene.sun.copy(top).normalize();
    scene.terrainReady = true;
    const { terrain } = scene;
    // A small frame sees fine tiles only at a small error.
    terrain.lod = { ...terrain.lod, sseThreshold: terrain.lod.sseThreshold / 8 };
    const frame = async () => {
      scene.render(0);
      await gpu!.finish();
      await new Promise((r) => setTimeout(r, 1));
    };
    const settle = async () => {
      for (let f = 0, still = 0; f < 200 && still < 5; f++) {
        await frame();
        still = terrain.stats.waiting === 0 && terrain.stats.settling === 0 ? still + 1 : 0;
      }
    };
    /** Draws a world opened afresh: the orbit keeps kilometers up while its ground is unknown. */
    const open = async (edits: TerrainEdits) => {
      show(edits);
      await settle();
      o.altitude = o.targetAltitude = z0 + 300;
      await settle();
    };
    const differ = (a: Uint8Array, b: Uint8Array) =>
      a.filter((x, i) => Math.abs(x - b[i]!) > 6).length;

    const live = new TerrainEdits({ radius: R, channels: index! });
    await open(live);
    const without = await head.readRgb();
    const leaves = terrain.drawnLeaves().length;
    const { deepest, waiting, settling } = terrain.stats;
    console.log(
      `${leaves} leaves down to level ${deepest}, ${waiting} waiting, ${settling} settling`,
    );
    expect(deepest).toBeGreaterThan(10);
    const feet = terrain.displaySurfaceAt(top);

    scene.builds.budgetMs = 2;
    const tiles = live.adoptSettlement('hill', hillTown(top, z0, 0))!;
    terrain.refreshGround(tiles);
    // Whoever stands there stands on the new ground at once.
    expect(terrain.displaySurfaceAt(top)).not.toBe(feet);
    expect(terrain.refreshing).toBe(true);
    let frames = 0;
    let fewest = Infinity;
    while (terrain.refreshing && frames < 300) {
      await frame();
      frames++;
      // Every leaf of the cut has a slot to draw, in every frame.
      fewest = Math.min(fewest, terrain.stats.drawn - terrain.drawnLeaves().length);
    }
    expect(terrain.refreshing).toBe(false);
    expect(fewest).toBe(0);
    scene.builds.budgetMs = 10_000;
    await settle();
    const joined = await head.readRgb();

    // The same world opened with the settlement in it.
    const whole = new TerrainEdits({ radius: R, channels: index! });
    whole.adoptSettlement('hill', hillTown(top, z0, 0));
    await open(whole);
    const opened = await head.readRgb();
    console.log(
      `${leaves} leaves; refreshed in ${frames} frames; pixels changed ${differ(without, joined)}, ` +
        `against a world opened with it ${differ(opened, joined)}`,
    );
    expect(differ(without, joined)).toBeGreaterThan(300);
    expect(differ(opened, joined)).toBeLessThan(30);
    expect(gpu!.errors).toEqual([]);
    scene.dispose();
    head.dispose();
  }, 600_000);
});
