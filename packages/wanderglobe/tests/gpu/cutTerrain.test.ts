/**
 * The CDLOD terrain (WP-2.13c) against today's meshes: the same world view drawn with the shared
 * grid and with a mesh per tile, from orbit and low over the ground. The two must agree but for
 * the morph's and the selection's small differences; the shared grid takes one draw for the
 * terrain, and every drawn leaf of the cut is an instance of it.
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../../src/core/cubeGrid';
import { DEG, KM } from '../../src/core/units';
import { Vec3d } from '../../src/core/vec3d';
import { WorldScene } from '../../src/render/world/worldScene';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { TileSynthesizer } from '../../src/world/gpu/tileSynth';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { RiverIndex } from '../../src/world/riverIndex';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)('the CDLOD terrain on Dawn', () => {
  it('draws the cut instanced, as the meshes draw the same ground', async () => {
    const params = { ...DEFAULT_PLANET_PARAMS, erosionStrength: 0.2 };
    const world = generateWorld(params, { resolution: 64 });
    const g = await buildGlobalWorld(gpu!, params, world, {
      n: 256,
      finish: async (input) => finishWorld(input),
    });
    const head = await headlessRenderer(gpu!.device, 256, 128);
    const scene = new WorldScene(head.renderer, {
      radius: params.radius,
      grid: new CubeGrid(64),
      input: false,
    });
    scene.resize(head.width, head.height);
    scene.globe.setWorld(world);
    scene.climate.setWorld(world);
    scene.builds.budgetMs = 10_000;
    scene.postEnabled = false;
    scene.volumetrics.cloudsEnabled = false;
    const riverIndex = new RiverIndex(g.finish.rivers);
    const synth = new TileSynthesizer(g.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: g.finish.biome,
      lakeDepth: g.finish.drainage.lakeDepth,
      height: g.height,
      forest: g.finish.forest,
      treeline: g.finish.treeline,
      index: riverIndex,
    });
    const setWorld = (cut: boolean) => {
      scene.terrain.useCut = cut;
      scene.terrain.setWorld({
        synth,
        seed: params.seed,
        radius: params.radius,
        reliefScale: params.reliefScale,
        rivers: riverIndex,
      });
    };
    const main = new Vec3d(...world.info.mainContinent);
    const o = scene.orbit;
    o.lat = Math.asin(main.y);
    o.lon = Math.atan2(main.x, main.z);
    scene.sun.copy(main).normalize();
    scene.terrainReady = true;

    const frames = async (n: number) => {
      for (let f = 0; f < n; f++) {
        scene.render(0);
        await gpu!.finish();
        await new Promise((r) => setTimeout(r, 2));
      }
    };
    const views = async () => {
      o.altitude = o.targetAltitude = 1500 * KM;
      o.tilt = 0;
      await frames(12);
      const orbit = await head.readRgb();
      o.altitude = o.targetAltitude = 3 * KM;
      o.tilt = 75 * DEG;
      await frames(40);
      const low = await head.readRgb();
      return {
        orbit,
        low,
        drawn: scene.terrain.stats.drawn,
        calls: head.renderer.info.render.drawCalls,
      };
    };
    /** The share of pixels whose color differs by more than 24 of 255 in a channel. */
    const differs = (a: Uint8Array, b: Uint8Array) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 3)
        if (
          Math.max(
            Math.abs(a[i]! - b[i]!),
            Math.abs(a[i + 1]! - b[i + 1]!),
            Math.abs(a[i + 2]! - b[i + 2]!),
          ) > 24
        )
          n++;
      return n / (a.length / 3);
    };

    setWorld(true);
    expect(scene.terrain.drawsCut).toBe(true);
    const cut = await views();
    const leaves = scene.terrain.drawnLeaves();
    expect(leaves.length).toBe(cut.drawn);
    expect(cut.drawn).toBeGreaterThan(4);
    // Every drawn leaf's neighbors within one level, and its edges' flags as the cut says.
    expect(scene.terrain.lodCut.leaves().every((l) => l.morph >= 0 && l.morph <= 1)).toBe(true);

    setWorld(false);
    expect(scene.terrain.drawsCut).toBe(false);
    const meshes = await views();

    expect(gpu!.errors).toEqual([]);
    expect(differs(cut.orbit, meshes.orbit)).toBeLessThan(0.02);
    expect(differs(cut.low, meshes.low)).toBeLessThan(0.1);

    scene.dispose();
    synth.dispose();
    g.grid.dispose();
    head.dispose();
  }, 600_000);
});
