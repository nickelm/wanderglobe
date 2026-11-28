/**
 * The world map over a long session (the frame rate that falls over a session):
 * cycles of the camera from the ceiling to the floor and the world set again, while
 * the renderer's count of live geometries and textures must stay flat once warm.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../../src/core/cubeGrid';
import { Vec3d } from '../../src/core/vec3d';
import { buildFontAtlas, FONT_IDS } from '../../src/render/map/labels/fontAtlas';
import type { FontId } from '../../src/render/map/labels/fontAtlas';
import { LABEL_FONT_FILES } from '../../src/render/map/labels/fontFiles';
import { MAP_CEILING, MAP_FLOOR } from '../../src/render/map/mapCamera';
import { WorldMapScene } from '../../src/render/map/mapScene';
import { MAP_MESH_BYTES } from '../../src/render/map/mapRelief';
import { buildWorld } from '../../src/world/worldBuild';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { TileSynthesizer } from '../../src/world/gpu/tileSynth';
import { generateWorld } from '../../src/world/pipeline';
import { RiverIndex } from '../../src/world/riverIndex';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)('the world map over a session', () => {
  it('keeps its count of geometries and textures flat', async () => {
    const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(64) });
    const req = createRequire(import.meta.url);
    const fonts = Object.fromEntries(
      FONT_IDS.map((id) => {
        const b = readFileSync(req.resolve(LABEL_FONT_FILES[id]));
        return [id, b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)];
      }),
    ) as Record<FontId, ArrayBuffer>;
    const head = await headlessRenderer(gpu!.device, 256, 144);
    const scene = new WorldMapScene(head.renderer, {
      radius: DEFAULT_PLANET_PARAMS.radius,
      grid: new CubeGrid(64),
      input: false,
    });
    scene.resize(head.width, head.height);
    scene.setLabelFonts(buildFontAtlas(fonts));
    scene.setWorld(w.world);
    scene.setGraph(w.graph);
    const main = new Vec3d(...w.world.info.mainContinent);
    const o = scene.orbit;
    o.lat = Math.asin(main.y);
    o.lon = Math.atan2(main.x, main.z);

    const memory = () => ({ ...head.renderer.info.memory });
    const counts: { geometries: number; textures: number }[] = [];
    for (let cycle = 0; cycle < 20; cycle++) {
      // Every fifth cycle the world comes again, as after a new world or a reload.
      if (cycle % 5 === 4) {
        scene.setWorld(w.world);
        scene.setGraph(w.graph);
      }
      for (const altitude of [MAP_CEILING, 1_500_000, 600_000, 250_000, MAP_FLOOR]) {
        o.altitude = o.targetAltitude = altitude;
        o.move(altitude * 0.05, altitude * 0.02);
        scene.render(1 / 60);
        scene.render(1); // still: the labels settle
      }
      await gpu!.finish();
      counts.push(memory());
    }
    expect(gpu!.errors).toEqual([]);
    console.log(
      `map soak, live objects per cycle: ${counts.map((c) => `${c.geometries}/${c.textures}`).join(' ')}`,
    );
    // Warm after the first world reload; from then on nothing accumulates.
    const warm = counts[5]!;
    const last = counts[counts.length - 1]!;
    expect(last.geometries).toBeLessThanOrEqual(warm.geometries + 2);
    expect(last.textures).toBeLessThanOrEqual(warm.textures);
    scene.dispose();
    head.dispose();
  }, 600_000);

  it('keeps the relief tiles within their caches while panning at the floor', async () => {
    const params = { ...DEFAULT_PLANET_PARAMS, erosionStrength: 0.2 };
    const world = generateWorld(params, { resolution: 64 });
    const g = await buildGlobalWorld(gpu!, params, world, {
      n: 256,
      finish: async (input) => finishWorld(input),
    });
    const head = await headlessRenderer(gpu!.device, 256, 144);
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
    // A budget the first half fills (about 106 meshes, 57 data tiles), so the second half
    // exercises eviction. With the default 120 MiB (319 meshes) sixteen cycles never filled
    // the cache and the count was still rising toward it: the failure carried over from the
    // extraction was this test's, not a leak (WP-1.9).
    scene.relief.setBudgets(40, 30);
    const main = new Vec3d(...world.info.mainContinent);
    const o = scene.orbit;
    o.lat = Math.asin(main.y);
    o.lon = Math.atan2(main.x, main.z);
    const counts: { geometries: number; textures: number }[] = [];
    for (let cycle = 0; cycle < 16; cycle++) {
      // A floor-to-continent bounce and a long pan: new tiles every cycle.
      for (const altitude of [MAP_FLOOR, 400_000, MAP_FLOOR]) {
        o.altitude = o.targetAltitude = altitude;
        for (let f = 0; f < 6; f++) {
          o.move(150_000, 40_000);
          scene.render(1 / 60);
          await gpu!.finish();
          await new Promise((r) => setTimeout(r, 1));
        }
      }
      counts.push({ ...head.renderer.info.memory });
    }
    expect(gpu!.errors).toEqual([]);
    console.log(
      `map soak with tiles, live objects per cycle: ${counts.map((c) => `${c.geometries}/${c.textures}`).join(' ')}`,
    );
    // The caches fill, then evict, and the meshes stay within their budget (a frame may hold a
    // few more than it).
    const cap = Math.floor((40 * 2 ** 20) / MAP_MESH_BYTES);
    expect(scene.relief.stats.meshes).toBeLessThanOrEqual(cap + 8);
    const half = counts.length / 2;
    const peak = (xs: typeof counts, k: 'geometries' | 'textures') =>
      Math.max(...xs.map((c) => c[k]));
    // Full, the cache's count wanders with the tiles each frame needs: within 10% of the first
    // half's peak. A leak grows past it, and past the budget below.
    for (const k of ['geometries', 'textures'] as const) {
      expect(peak(counts.slice(half), k), k).toBeLessThanOrEqual(
        Math.ceil(1.1 * peak(counts.slice(0, half), k)),
      );
    }
    // The scene's own geometries (19 without tiles, in the test above) and the budget's meshes.
    expect(peak(counts, 'geometries')).toBeLessThanOrEqual(cap + 30);
    scene.dispose();
    synth.dispose();
    g.grid.dispose();
    head.dispose();
  }, 900_000);
});
