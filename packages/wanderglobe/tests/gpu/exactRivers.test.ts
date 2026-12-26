/**
 * From the seed to the rivers on a small world, by the stages the app runs (D-1010): the global
 * pass, the ground before the water, the water plan, the peaks and the villages paired with them.
 * The constants are the same on every GPU and in every JavaScript engine; they move with the
 * generator.
 */
import { describe, expect, it } from 'vitest';
import { globalMapSampler } from '../../src/world/edits/samplers';
import { finishWorld } from '../../src/world/finishWorld';
import { finalReliefOf, peaksOnTiles } from '../../src/world/geography/finalRelief';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { GpuContext } from '../../src/world/gpu/gpuContext';
import { TileSynthesizer, tileSettlements } from '../../src/world/gpu/tileSynth';
import { sitedWonders, tileWonders, wonderWet } from '../../src/world/gpu/tileWonders';
import { pairGround, peakTrails } from '../../src/world/graph/peakTrails';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { fingerprintOf, riverFingerprint } from '../../src/world/water/fingerprint';
import { waterOnGraph } from '../../src/world/water/onGraph';
import { riverTerrain } from '../../src/world/water/worldRivers';
import { buildWorld } from '../../src/world/worldBuild';
import { zoneSettlements } from '../../src/world/zones';
import { testGpu } from './device';

const EXPECTED = {
  rivers: '02d9e6b4b19d5fa4',
  graph: '447ec108fe2b1bdd',
  pairs: '066719b0019f61d7',
};

const gpu = await testGpu();

describe.skipIf(!gpu)('a world from its seed to its rivers (GPU)', () => {
  it('has the same rivers on every machine', async () => {
    const params = { ...DEFAULT_PLANET_PARAMS, seed: 777, erosionStrength: 0.25 };
    const { world, graph } = buildWorld(params, { resolution: 32 });
    const global = await buildGlobalWorld(gpu!, params, world, {
      n: 64,
      finish: async (input) => finishWorld({ ...input, settlements: zoneSettlements(graph) }),
    });
    finalReliefOf(graph, global, params);
    const f = global.finish;
    const settlements = tileSettlements(graph.settlements);
    const ground = globalMapSampler(global.height, global.n);
    const wonders = tileWonders(sitedWonders(graph, params.radius, ground, wonderWet(global)));
    const { water, synth, drawn } = await riverTerrain(
      global,
      params,
      (index, planned) => {
        const made = new TileSynthesizer(global.grid, {
          seed: params.seed,
          reliefScale: params.reliefScale,
          radius: params.radius,
          biome: f.biome,
          lakeDepth: f.drainage.lakeDepth,
          height: global.height,
          forest: f.forest,
          treeline: f.treeline,
          windEast: world.maps.windEast,
          windNorth: world.maps.windNorth,
          valleyFloor: f.display.valleyFloor,
          lithology: f.lithology,
          geology: global.geology,
          province: f.province,
          basinCell: f.drainage.basinCell,
          basinLevel: f.drainage.basinLevel,
          index,
          water: planned,
          wonders,
          settlements,
        });
        // No tile is drawn here, and SwiftShader has no memory for the kernel that would.
        Object.assign(made, { drawing: () => undefined });
        return made;
      },
      { settlements },
    );
    waterOnGraph(graph, water, world.maps.discharge);
    await peaksOnTiles(graph, synth, params.radius);
    expect(water!.plan.pool.all.data.length).toBeGreaterThan(10_000);
    const made = { rivers: riverFingerprint(water!), graph: fingerprintOf(graph) };
    const trails = peakTrails(graph, pairGround(drawn!, global), params.radius);
    expect(trails.count).toBeGreaterThan(0);
    expect({ ...made, pairs: fingerprintOf([trails, graph.paths]) }).toEqual(EXPECTED);
    global.grid.dispose();
    // A minute on Mesa's software GPU, over ten on SwiftShader.
  }, 2_400_000);

  // Dawn's Node bindings crash on error scopes on Windows (webgpu 0.6.2).
  it.skipIf(process.platform === 'win32')('tells its own failures from others', async () => {
    const page = new GpuContext(gpu!.device, true);
    const since = page.mark();
    // The renderer's mistake: a buffer no device can have.
    page.device.createBuffer({ size: 4, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.STORAGE });
    await page.finish();
    await expect(page.check(since, 'The rivers')).resolves.toBeUndefined();
    page.copy(page.storage(4, 'a buffer too small'), page.storage(8), 8);
    await page.finish();
    await expect(page.check(since, 'The rivers')).rejects.toThrow(
      /The rivers: the GPU failed.*too small/s,
    );
  });
});
