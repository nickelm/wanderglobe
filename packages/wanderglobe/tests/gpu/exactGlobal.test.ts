/**
 * The global pass on the GPU gives every GPU the same world (D-1010): a small pass, with ice,
 * karst springs and fault blocks, has the fingerprints below, in the hardware's arithmetic and in
 * integers. The constants stand for Mesa's software GPU, SwiftShader and any other; one that does
 * not match them grows its own rivers.
 *
 * They move with the generator: with the coarse pass, a kernel's text, a tuning value. Then run
 * this file on two GPUs, take the new ones, and see that both give the same.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { CubeGrid } from '../../src/core/cubeGrid';
import { provinceWeight } from '../../src/world/elevation';
import { finishWorld } from '../../src/world/finishWorld';
import type { FinishInput } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { GLACIAL, runErosion } from '../../src/world/gpu/erosion';
import type { ExactMode } from '../../src/world/gpu/exact/exactLib';
import { prepareExact } from '../../src/world/gpu/exact/exactKernel';
import { GlobalGrid } from '../../src/world/gpu/globalGrid';
import { buildLandformMasks } from '../../src/world/gpu/landformMasks';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { Province } from '../../src/world/provinces';
import { fingerprintOf } from '../../src/world/water/fingerprint';
import { testGpu } from './device';

const FINGERPRINTS = {
  height: 'c0c8d6fc3fbff0ad',
  uplift: '337f6ac518e71e62',
  valleyFloor: '895dcd57abe7bf5e',
  spring: '7d490e06405ff37d',
  precipitation: 'a21578cc7de8df37',
  runoff: '22d3a9b60205983f',
  seaLevelTemperature: '151c5dc18f445440',
  temperatureRange: 'c88f98fba7de60b3',
  masks: 'cf2a2f55619fd198',
  'height without geology': '4c3827aa76fed2e5',
};

const gpu = await testGpu();
const own: ExactMode = gpu ? await prepareExact(gpu) : 'guarded';

describe.skipIf(!gpu)('the exact global pass (GPU)', () => {
  const params = { ...DEFAULT_PLANET_PARAMS, seed: 1983, erosionStrength: 0.05 };
  const T = 32;
  const N = 64;
  const world = generateWorld(params, { resolution: T });
  const most = (values: Float32Array): number => values.reduce((m, x) => Math.max(m, x), -Infinity);

  const pass = async (mode: ExactMode) => {
    await prepareExact(gpu!, mode);
    let given: FinishInput | undefined;
    const g = await buildGlobalWorld(gpu!, params, world, {
      n: N,
      finish: async (input) => {
        given = { ...input, height: input.height.slice() };
        return finishWorld(input);
      },
    });
    const { biome, treeline, lithology, province, drainage, springs } = g.finish;
    const errors = gpu!.mark();
    const masks = buildLandformMasks(g.grid, biome, g.height, treeline, lithology, province);
    const words = new Uint32Array(await gpu!.read(masks));
    masks.destroy();
    await gpu!.check(errors, 'The masks');
    g.grid.dispose();
    const { height, valleyFloor, spring, precipitation, runoff } = given!;
    const { seaLevelTemperature, temperatureRange } = given!;
    return {
      drainage,
      springs,
      maps: {
        height,
        uplift: g.uplift,
        valleyFloor,
        spring,
        precipitation,
        runoff,
        seaLevelTemperature,
        temperatureRange,
        masks: words,
      },
    };
  };

  /** The erosion of a world without geology: its rock is a map of the erodibility. */
  const bare = async (mode: ExactMode) => {
    await prepareExact(gpu!, mode);
    const errors = gpu!.mark();
    const g = new GlobalGrid(gpu!, T);
    g.upload('height', world.maps.height);
    g.upload('precipitation', world.maps.precipitation);
    g.upload(
      'erodibility',
      world.maps.height.map((h, c) => 0.4 + (Math.abs(h) % 1.5) + (c % 3) / 7),
    );
    await runErosion(g, {
      reliefScale: params.reliefScale,
      radius: params.radius,
      erosionStrength: 0.03,
    });
    const height = await g.readF32('height');
    await gpu!.check(errors, 'The erosion');
    g.dispose();
    return height;
  };

  const prints = async (mode: ExactMode) => {
    const { maps } = await pass(mode);
    const out: Record<string, string> = {};
    for (const [name, map] of Object.entries(maps)) out[name] = fingerprintOf(map);
    out['height without geology'] = fingerprintOf(await bare(mode));
    return out;
  };

  afterAll(async () => {
    if (gpu) await prepareExact(gpu, own);
  });

  it('goes through every kernel', async () => {
    const { maps, springs, drainage } = await pass(own);
    expect(gpu!.errors).toEqual([]);
    // Fault blocks, ground cold enough for ice, springs, lakes; masks of every kind.
    const faults = provinceWeight(new CubeGrid(T), world.maps.province!, Province.BasinAndRange, 2);
    expect(most(faults)).toBeGreaterThan(0.01);
    const iced = maps.height.filter(
      (h, c) => h > 0 && maps.seaLevelTemperature[c]! < GLACIAL.iceFull,
    );
    expect(iced.length).toBeGreaterThan(20);
    expect(springs!.cells.length).toBeGreaterThan(20);
    expect(drainage.lakeDepth.filter((d) => d > 0).length).toBeGreaterThan(20);
    const channels = new Uint8Array(maps.masks.buffer);
    for (let c = 0; c < 8; c++) {
      let least = 255;
      let top = 0;
      for (let k = c; k < channels.length; k += 8) {
        least = Math.min(least, channels[k]!);
        top = Math.max(top, channels[k]!);
      }
      expect(top - least, `mask ${c}`).toBeGreaterThan(100);
    }
  }, 300_000);

  it('throws when a submission failed on the way', async () => {
    let raised = false;
    const failing = buildGlobalWorld(gpu!, params, world, {
      n: N,
      finish: async () => {
        throw new Error('A broken pass reached the finish');
      },
      onProgress: (stage) => {
        // A copy past the end of its buffer: the submission that holds it is dropped.
        const small = gpu!.storage(4, 'a buffer too small');
        if (stage === 'erosion' && !raised) gpu!.copy(small, gpu!.storage(8), 8);
        raised ||= stage === 'erosion';
      },
    });
    await expect(failing).rejects.toThrow(/global pass: the GPU failed.*too small/s);
    gpu!.errors.length = 0;
  }, 300_000);

  it("has the same fingerprints on every GPU, in the device's own arithmetic", async () => {
    expect(await prints(own)).toEqual(FINGERPRINTS);
  }, 300_000);

  it('has them in integers too', async () => {
    expect(await prints('integer')).toEqual(FINGERPRINTS);
  }, 600_000);
});
