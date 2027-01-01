/**
 * Draws the map view's scene with three's WebGPURenderer on
 * Dawn: the shaders compile and run, and the globe covers the expected part of
 * the frame at the ceiling and at the zoom floor.
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../../src/core/cubeGrid';
import { Vec3d } from '../../src/core/vec3d';
import { MAP_CEILING, MAP_FLOOR } from '../../src/render/map/mapCamera';
import { WorldMapScene } from '../../src/render/map/mapScene';
import { MAP_MAX_LEVEL } from '../../src/render/map/mapRelief';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { generateWorld } from '../../src/world/pipeline';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { TileSynthesizer } from '../../src/world/gpu/tileSynth';
import { RiverIndex } from '../../src/world/riverIndex';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)('WorldMapScene on Dawn', () => {
  it('renders the map globe at the ceiling and the floor without GPU errors', async () => {
    const params = DEFAULT_PLANET_PARAMS;
    const world = generateWorld(params, { resolution: 64 });
    const head = await headlessRenderer(gpu!.device, 256, 128);
    const scene = new WorldMapScene(head.renderer, {
      radius: params.radius,
      grid: new CubeGrid(64),
      input: false,
    });
    scene.resize(head.width, head.height);
    scene.render(0); // before a world exists, as in the app
    await gpu!.finish();
    scene.setWorld(world);
    const main = new Vec3d(...world.info.mainContinent);
    const o = scene.orbit;
    o.lat = Math.asin(main.y);
    o.lon = Math.atan2(main.x, main.z);

    /** Fraction of pixels that differ from the top-left corner (the background). */
    const covered = (rgb: Uint8Array) => {
      let n = 0;
      for (let i = 0; i < rgb.length; i += 3) {
        const d =
          Math.abs(rgb[i]! - rgb[0]!) +
          Math.abs(rgb[i + 1]! - rgb[1]!) +
          Math.abs(rgb[i + 2]! - rgb[2]!);
        if (d > 12) n++;
      }
      return n / (rgb.length / 3);
    };
    const frame = async (altitude: number) => {
      o.altitude = o.targetAltitude = altitude;
      scene.render(0);
      await gpu!.finish();
      return head.readRgb();
    };

    // At the ceiling the whole globe shows, with background around it.
    const ceiling = covered(await frame(MAP_CEILING));
    // At the floor, tilted 50°, ground still fills a landscape frame: the horizon is just out of view.
    const rgb = await frame(MAP_FLOOR);
    let lit = 0;
    for (let i = 0; i < rgb.length; i += 3) if (rgb[i]! + rgb[i + 1]! + rgb[i + 2]! > 30) lit++;

    expect(gpu!.errors).toEqual([]);
    expect(ceiling).toBeGreaterThan(0.1);
    expect(ceiling).toBeLessThan(0.9);
    expect(lit / (rgb.length / 3)).toBeGreaterThan(0.9);

    scene.dispose();
    head.dispose();
  }, 120_000);

  it('draws the relief mesh at the floor within the level cap', async () => {
    const params = { ...DEFAULT_PLANET_PARAMS, erosionStrength: 0.2 };
    const world = generateWorld(params, { resolution: 64 });
    const g = await buildGlobalWorld(gpu!, params, world, {
      n: 256,
      finish: async (input) => finishWorld(input),
    });
    const head = await headlessRenderer(gpu!.device, 256, 128);
    const scene = new WorldMapScene(head.renderer, {
      radius: params.radius,
      grid: new CubeGrid(64),
      input: false,
    });
    scene.resize(head.width, head.height);
    scene.setWorld(world);
    const synth = new TileSynthesizer(g.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: params.radius,
      biome: g.finish.biome,
      lakeDepth: g.finish.drainage.lakeDepth,
      height: g.height,
      forest: g.finish.forest,
      treeline: g.finish.treeline,
      index: new RiverIndex(g.finish.rivers),
    });
    scene.setTerrainWorld({
      synth,
      seed: params.seed,
      radius: params.radius,
      reliefScale: params.reliefScale,
      biome: g.finish.biome,
      biomeResolution: g.n,
      height: g.height,
      rivers: new RiverIndex(g.finish.rivers),
    });
    scene.relief.buildBudgetMs = 10_000;
    const main = new Vec3d(...world.info.mainContinent);
    const o = scene.orbit;
    o.lat = Math.asin(main.y);
    o.lon = Math.atan2(main.x, main.z);
    o.altitude = o.targetAltitude = MAP_FLOOR;
    for (let f = 0; f < 60; f++) {
      scene.render(0);
      await gpu!.finish();
      await new Promise((r) => setTimeout(r, 2));
    }
    const rgb = await head.readRgb();
    let lit = 0;
    for (let i = 0; i < rgb.length; i += 3) if (rgb[i]! + rgb[i + 1]! + rgb[i + 2]! > 30) lit++;
    expect(gpu!.errors).toEqual([]);
    expect(scene.relief.stats.drawn).toBeGreaterThan(0);
    expect(scene.relief.stats.deepest).toBeLessThanOrEqual(MAP_MAX_LEVEL);
    expect(lit / (rgb.length / 3)).toBeGreaterThan(0.9);

    // Released while another view is drawn (WP-2.153), it gives its meshes back and draws the
    // same picture once its tiles have loaded again.
    const memory = head.renderer.info.memory;
    const held = memory.attributesSize;
    const { drawn, meshes } = scene.relief.stats;
    scene.release();
    expect(held - memory.attributesSize).toBeGreaterThan(meshes * 100_000);
    for (let f = 0; f < 60; f++) {
      scene.render(0);
      await gpu!.finish();
      await new Promise((r) => setTimeout(r, 2));
    }
    expect(scene.relief.stats.drawn).toBe(drawn);
    const again = await head.readRgb();
    let most = 0;
    for (let i = 0; i < rgb.length; i++) most = Math.max(most, Math.abs(rgb[i]! - again[i]!));
    expect(most).toBeLessThanOrEqual(1);

    // A game's wash colors the land and a line lies over it (P-089); switched off, the map is as it was.
    const frame = async () => {
      scene.render(0);
      await gpu!.finish();
      return head.readRgb();
    };
    const differ = (a: Uint8Array, b: Uint8Array) => {
      let n = 0;
      for (let i = 0; i < a.length; i += 3)
        if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) > 24) n++;
      return n / (a.length / 3);
    };
    const red = new Uint8Array(24 * 8 * 8).map((_, i) => [220, 20, 20, 255][i % 4]!);
    scene.setWash({ n: 8, rgba: red });
    const washed = await frame();
    expect(differ(again, washed)).toBeGreaterThan(0.2);
    scene.setWash(null);
    const d = main.clone().normalize();
    const side = new Vec3d(-d.z, 0, d.x).normalize();
    const at = (k: number) => {
      const p = new Vec3d(d.x + k * side.x, d.y + k * side.y, d.z + k * side.z).normalize();
      return [p.x, p.y, p.z];
    };
    scene.setGameLines([
      { points: Float64Array.from([...at(-0.2), ...at(0.2)]), color: 0xff00ff, width: 6 },
    ]);
    const lined = differ(again, await frame());
    expect(lined).toBeGreaterThan(0.001);
    expect(lined).toBeLessThan(0.2);
    scene.setWash({ n: 8, rgba: red });
    scene.showGame = false;
    expect(differ(again, await frame())).toBe(0);
    expect(gpu!.errors).toEqual([]);
    scene.dispose();
    synth.dispose();
    g.grid.dispose();
    head.dispose();
  }, 300_000);
});
