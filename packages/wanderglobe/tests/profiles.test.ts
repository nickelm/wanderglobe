/**
 * Engine profiles (WP-2.138, D-794, D-814): the ground profile holds today's budgets and ranges,
 * which the renderer's modules now read from it (pinned here at the values they had before the
 * profiles); a game's own profile from a published one; the layer lists the bench and the URL
 * switches parse; the scene's layers written from the profile and switched off.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEVICE_PROFILE,
  ENGINE_MODULES,
  GROUND_PROFILE,
  LAYER_NAMES,
  defineProfile,
  layerNamed,
  parseLayerList,
} from '../src/profiles';
import type { LayerBudget, LayerName } from '../src/profiles';
import { DEFAULT_LOD } from '../src/render/common/terrain/quadtree';
import { DEFAULT_TILE_MEMORY_MIB } from '../src/render/common/terrain/terrainBudget';
import { RENDER_DETAIL } from '../src/render/common/terrain/tileMesh';
import {
  BUBBLE_LEVEL,
  LOOK_AHEAD_SECONDS,
  PROMOTION_BUBBLE,
} from '../src/render/common/terrain/prefetch';
import { BuildScheduler } from '../src/render/common/buildScheduler';
import { OBSERVER_MIN_HEIGHT } from '../src/render/world/camera/observerCamera';
import { FOREST_TIERS } from '../src/render/world/forest/impostorMaterial';
import { COVER_RANGE } from '../src/render/world/ground/groundCoverLayer';
import { GRASS_TREATMENTS } from '../src/render/world/ground/grassLayer';
import { PAINT_RANGE } from '../src/render/world/terrain/paintedGround';
import { SHADOW_SIZE } from '../src/render/world/lighting/objectShadow';
import { URBAN_TEXTURE_SIZE } from '../src/render/map/infra/urbanTexture';
import { PROFILE_RANGE } from '../src/render/world/infra/roadProfile';
import { GOVERNOR_STEPS, governed } from '../src/dev/atmosphereSettings';
import { sceneLayers } from '../src/render/world/sceneLayers';
import { worldSceneDefaults } from '../src/render/world/sceneSettings';

describe('the ground profile', () => {
  it('holds the budgets the modules had before the profiles, and the modules read them', () => {
    expect(DEFAULT_LOD).toEqual({
      sseThreshold: 2,
      maxLevel: 12,
      reliefPerSpacing: 0.05,
      dataErrorScale: 0.05,
      morphRange: 2,
      cull: true,
    });
    expect(DEFAULT_TILE_MEMORY_MIB).toBe(600);
    expect(RENDER_DETAIL.finestLevel).toBe(9);
    expect([PROMOTION_BUBBLE, BUBBLE_LEVEL, LOOK_AHEAD_SECONDS]).toEqual([20_000, 6, 3]);
    expect(OBSERVER_MIN_HEIGHT).toBe(2);
    expect(new BuildScheduler().budgetMs).toBe(8);
    expect(GOVERNOR_STEPS).toBe(2);
    // The governor's steps in the profile's order: the volumetrics, then the particles.
    const p = { autoQuality: true, quality: 'high' as const, particleDensity: 1 };
    expect(governed(p, 1)).toEqual({ quality: 'medium', density: 1 });
    expect(governed(p, 2)).toEqual({ quality: 'medium', density: 0.5 });
  });

  it("holds the layers' ranges the modules had", () => {
    expect([FOREST_TIERS.meshRange, FOREST_TIERS.impostorRange]).toEqual([200, 2600]);
    expect([FOREST_TIERS.crestRange, FOREST_TIERS.shellNear]).toEqual([5000, 2000]);
    expect([...PAINT_RANGE]).toEqual([150, 400]);
    expect([...PROFILE_RANGE]).toEqual([1500, 2000]);
    const l = GROUND_PROFILE.layers;
    // The kits whose own tables hold their ranges relative to the profile's.
    expect(l.cover.range[1]).toBe(Math.max(...Object.values(COVER_RANGE)));
    const grass = Object.values(GRASS_TREATMENTS).flatMap((t) => [t.clumps, t.shells]);
    expect(l.grass.range[1]).toBe(Math.max(...grass));
    expect(l.canopy.range).toEqual([2000, 12_000]);
    expect([l.buildings.range[1], l.buildings.ceiling]).toEqual([12_000, 15_000]);
    expect([l.bridges.range[1], l.bridges.ceiling]).toEqual([12_000, 15_000]);
    expect([l.tunnelInteriors.range[1], l.tunnelInteriors.ceiling]).toEqual([2500, 6000]);
    expect([
      l.fieldBoundaries.range[1],
      l.fieldBoundaries.bands,
      l.fieldBoundaries.ceiling,
    ]).toEqual([1500, { near: 450 }, 2500]);
    expect([l.terraceFaces.enabled, l.terraceFaces.range[1]]).toEqual([false, 1100]);
    expect(l.settlementDetail.bands).toEqual({ kit: 600, boxes: 2000 });
    expect([l.trees.ceiling, l.grass.ceiling]).toEqual([4000, 60]);
    expect(worldSceneDefaults()).toMatchObject({
      sseThreshold: 2,
      tileMemoryMiB: 600,
      buildBudgetMs: 8,
      treeRange: 200,
      impostorRange: 2600,
      canopyRange: 12_000,
    });
  });

  it('names every layer, each with a band, and runs the ground module', () => {
    expect(Object.keys(GROUND_PROFILE.layers).sort()).toEqual([...LAYER_NAMES].sort());
    for (const name of LAYER_NAMES) {
      const b = GROUND_PROFILE.layers[name];
      expect(b.range[0], name).toBeLessThanOrEqual(b.range[1]);
      expect(b.share === null || b.share >= 0, name).toBe(true);
    }
    expect(GROUND_PROFILE.modules).toEqual(['ground']);
    expect(ENGINE_MODULES.ground.built).toBe(true);
    expect(Object.isFrozen(GROUND_PROFILE.layers.trees.range)).toBe(true);
  });
});

describe('the memory budget (WP-2.153)', () => {
  it('holds what the modules reserved before it', () => {
    expect(GROUND_PROFILE.budgets.memory).toEqual({
      pixelRatioMax: Infinity,
      terrainSlots: 744,
      terrainYields: false,
      terrainPages: 512,
      terrainSamples: 24,
      objectShadowTexels: 2048,
      earthTexels: 512,
      mapDataMiB: 80,
      mapMeshMiB: 120,
      mapTownTexels: 2048,
      buildWorkers: 8,
      mapCitiesAhead: true,
      plannerRest: Infinity,
      trailWorkers: 1,
      pipelinesBeside: true,
      grownTrees: true,
    });
    expect(SHADOW_SIZE).toBe(2048);
    expect(URBAN_TEXTURE_SIZE).toBe(2048);
  });

  it('is smaller in every part under the device profile, which changes nothing else', () => {
    const { memory, tileMemoryMiB, occlusionRange, ...rest } = DEVICE_PROFILE.budgets;
    const {
      memory: ground,
      tileMemoryMiB: groundTiles,
      occlusionRange: groundOcclusion,
      ...groundRest
    } = GROUND_PROFILE.budgets;
    for (const k of Object.keys(ground) as (keyof typeof ground)[])
      if (
        k !== 'terrainYields' &&
        k !== 'mapCitiesAhead' &&
        k !== 'pipelinesBeside' &&
        k !== 'grownTrees'
      )
        expect(memory[k], k).toBeLessThan(ground[k]);
    expect(memory.terrainYields).toBe(true);
    expect(memory.mapCitiesAhead).toBe(false);
    // A phone's page ended when it compiled many at once: it goes on one by one, as it draws.
    expect(memory.pipelinesBeside).toBe(false);
    // The grown trees' impostors alone would take a tenth of what a phone's page may have.
    expect(memory.grownTrees).toBe(false);
    expect(tileMemoryMiB).toBeLessThan(groundTiles);
    // A phone leaves the shade between houses out (WP-2.258).
    expect([occlusionRange, groundOcclusion]).toEqual([0, 150]);
    expect(rest).toEqual(groundRest);
    // The one layer a phone draws less of (WP-2.231a): what is whole at 60 m on the ground is there.
    const { forestFloor, flowers, ...layers } = DEVICE_PROFILE.layers;
    const { forestFloor: floor, flowers: _, ...groundLayers } = GROUND_PROFILE.layers;
    expect(flowers.enabled).toBe(false);
    expect(layers).toEqual(groundLayers);
    expect(forestFloor.enabled).toBe(true);
    expect(forestFloor.range[1]).toBeLessThan(floor.range[1]);
    expect(forestFloor.share!).toBeLessThan(floor.share!);
    expect(forestFloor.bands!.simple).toBeLessThan(floor.bands!.simple!);
    expect(DEVICE_PROFILE.modules).toEqual(GROUND_PROFILE.modules);
  });
});

describe('a game defines its own profile', () => {
  it('from a published one and a change, leaving the base as it was', () => {
    const mounted = defineProfile(GROUND_PROFILE, 'mounted', {
      budgets: { prefetch: { aheadSeconds: 6 }, tileMemoryMiB: 800 },
      layers: { grass: { enabled: false }, trees: { range: [0, 300] } },
    });
    expect(mounted.id).toBe('mounted');
    expect(mounted.budgets.prefetch).toEqual({ bubble: 20_000, bubbleLevel: 6, aheadSeconds: 6 });
    expect(mounted.budgets.tileMemoryMiB).toBe(800);
    expect(mounted.budgets.lod).toEqual(GROUND_PROFILE.budgets.lod);
    expect(mounted.layers.grass).toEqual({ ...GROUND_PROFILE.layers.grass, enabled: false });
    expect(mounted.layers.trees.range).toEqual([0, 300]);
    expect(mounted.layers.cover).toEqual(GROUND_PROFILE.layers.cover);
    expect(GROUND_PROFILE.layers.grass.enabled).toBe(true);
    expect(GROUND_PROFILE.budgets.prefetch.aheadSeconds).toBe(3);
    expect(Object.isFrozen(mounted.budgets)).toBe(true);
    expect(() => defineProfile(GROUND_PROFILE, 'x', { layers: { moon: {} } as never })).toThrow(
      /moon/,
    );
  });
});

describe('layer lists', () => {
  it('reads names, the bench aliases and all, and names what is none', () => {
    expect(parseLayerList('grass, cover,shell')).toEqual({
      layers: ['grass', 'cover', 'canopy'],
      unknown: [],
    });
    expect(parseLayerList('tunnels,boundaries,paint,moon')).toEqual({
      layers: ['tunnelInteriors', 'fieldBoundaries', 'fineBands'],
      unknown: ['moon'],
    });
    expect(parseLayerList('all').layers).toEqual([...LAYER_NAMES]);
    expect(parseLayerList(null)).toEqual({ layers: [], unknown: [] });
    expect(layerNamed('cities')).toBe('settlementDetail');
  });
});

/** A stand-in for the scene's layer classes: their fields, and a count of what they let go. */
function fakeHost() {
  const u = (value = 1) => ({ value });
  const released: string[] = [];
  const mark = (name: string) => () => void released.push(name);
  const host = {
    grass: {
      enabled: true,
      rangeScale: 1,
      maxAltitude: 60,
      release: mark('grass'),
      flowers: { enabled: true, range: 48, release: mark('flowers') },
    },
    groundCover: {
      enabled: true,
      rangeScale: 1,
      hide: () => undefined,
      release: mark('cover'),
      clear: mark('cover-clear'),
    },
    forestFloor: {
      enabled: true,
      rangeScale: 1,
      simpleFrom: 22,
      release: mark('floor'),
      clear: mark('floor-clear'),
    },
    structures: { enabled: false, range: u(12_000), maxAltitude: 15_000, clear: mark('buildings') },
    forest: {
      enabled: true,
      meshRange: u(200),
      impostorRange: u(2600),
      maxAltitude: 4000,
      tiers: { enabled: u(), crestRange: u(5000) },
      clear: mark('forest'),
    },
    terrain: {
      canopy: { enabled: u(), near: u(2000), range: u(12_000) },
      roadStyle: { enabled: u(), paths: u() },
      land: { bloom: { strength: u() } },
      paint: { strength: u() },
      drawFineRelief: true,
    },
    fieldBoundaries: {
      enabled: true,
      range: 1500,
      nearRange: 450,
      maxAltitude: 2500,
      stoneFaces: false,
      faceRange: 1100,
      release: mark('boundaries'),
      clear: mark('boundaries-clear'),
    },
    tunnels: { enabled: true, range: 2500, maxAltitude: 6000, clear: mark('tunnels') },
    openings: { enabled: true, range: 2500, maxAltitude: 6000, clear: mark('openings') },
    cities: {
      kitRange: 600,
      boxRange: 2000,
      prismRange: 12_000,
      maxAltitude: 15_000,
      clear: mark('cities'),
    },
    citiesOn: true,
    bridges: { enabled: true, range: 12_000, maxAltitude: 15_000, clear: mark('bridges') },
    sites: { enabled: true, stones: 2500, maxAltitude: 4000, dropStones: mark('sites') },
    builds: new BuildScheduler(),
  };
  return { host, released };
}

describe("the scene's layers", () => {
  it('are written from the ground profile as the layers already stand, letting nothing go', () => {
    const { host, released } = fakeHost();
    const before = JSON.parse(
      JSON.stringify({ ...host, builds: undefined, structures: undefined }),
    );
    const layers = sceneLayers(host as never, GROUND_PROFILE.layers);
    const after = JSON.parse(JSON.stringify({ ...host, builds: undefined, structures: undefined }));
    expect(after).toEqual(before);
    // The structures' switch is the profile's (the app's default; the class's own was off).
    expect(host.structures.enabled).toBe(true);
    expect(host.structures.range.value).toBe(12_000);
    expect(released).toEqual([]);
    expect(layers.current()).toEqual(GROUND_PROFILE.layers);
    // The shares: the leasing layers weigh 1, as the scheduler's default.
    expect([...host.builds.weights.values()]).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('switch off, letting go of what each built, and back on', () => {
    const { host, released } = fakeHost();
    const layers = sceneLayers(host as never, GROUND_PROFILE.layers);
    expect(layers.off('all')).toEqual([...LAYER_NAMES]);
    for (const name of LAYER_NAMES) expect(layers[name].enabled, name).toBe(false);
    expect(released.sort()).toEqual(
      [
        'grass',
        'flowers',
        'cover',
        'floor',
        'buildings',
        'forest',
        'forest',
        'boundaries',
        'tunnels',
        'openings',
        'cities',
        'bridges',
        'sites',
        // The fine relief off moves the drawn ground: everything placed on it places again.
        'grass',
        'cover-clear',
        'floor-clear',
        'buildings',
        'forest',
        'boundaries-clear',
        'cities',
        'bridges',
        'sites',
      ].sort(),
    );
    expect(host.terrain.drawFineRelief).toBe(false);
    expect(host.terrain.canopy.enabled.value).toBe(0);
    expect(host.terrain.roadStyle.paths.value).toBe(0);
    expect(host.terrain.roadStyle.enabled.value).toBe(0);
    expect(host.terrain.paint.strength.value).toBe(0);
    expect(host.forest.tiers.enabled.value).toBe(0);
    expect([host.grass.enabled, host.citiesOn, host.tunnels.enabled]).toEqual([
      false,
      false,
      false,
    ]);
    // Back on, at another range; a share of 0 holds nothing back.
    layers.apply({ grass: { enabled: true, range: [0, 30] }, cover: { enabled: true, share: 0 } });
    expect(host.grass.enabled).toBe(true);
    expect(host.grass.rangeScale).toBe(0.5);
    expect(host.builds.weights.get('cover')).toBe(0);
    layers.trees.range = [0, 150];
    expect(host.forest.meshRange.value).toBe(150);
    expect(() => layers.off('grass,moon')).toThrow(/moon/);
    expect(() => layers.apply({ moon: {} } as never)).toThrow(/moon/);
  });
});

describe('the profiles entry', () => {
  it('imports nothing of the engine beyond its own folder (renderer-free, D-794)', () => {
    const dir = join(import.meta.dirname, '../src/profiles');
    for (const f of readdirSync(dir)) {
      const text = readFileSync(join(dir, f), 'utf8');
      for (const m of text.matchAll(/from\s+'([^']+)'/g)) expect(m[1], f).toMatch(/^\.\/[a-z]+$/);
    }
  });

  it('every layer budget is plain data', () => {
    const check = (b: LayerBudget, name: LayerName) => {
      expect(typeof b.enabled, name).toBe('boolean');
      expect(b.range, name).toHaveLength(2);
    };
    for (const name of LAYER_NAMES) check(GROUND_PROFILE.layers[name], name);
  });
});
