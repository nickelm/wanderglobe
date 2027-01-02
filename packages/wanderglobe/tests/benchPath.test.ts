import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { bearing, pathDuration, poseAt } from '../src/dev/bench/path';
import type { BenchPath } from '../src/dev/bench/path';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';

const path: BenchPath = {
  name: 'test',
  description: 'east along the equator, then a full turn in place',
  seed: '1983',
  generatorVersion: 3,
  globalResolution: 512,
  keys: [
    { t: 0, lat: 0, lon: 0, height: 2, pitch: 0 },
    { t: 10, lat: 0, lon: 0.01, height: 12, pitch: -0.2 },
    { t: 20, lat: 0, lon: 0.01, height: 12, pitch: -0.2, turn: 2 * Math.PI },
  ],
};

describe('benchmark paths', () => {
  it('measures bearings clockwise from north', () => {
    const o = latLonToDirection(0, 0);
    expect(bearing(o, latLonToDirection(0.01, 0))).toBeCloseTo(0, 6);
    expect(bearing(o, latLonToDirection(0, 0.01))).toBeCloseTo(Math.PI / 2, 6);
    expect(bearing(o, latLonToDirection(-0.01, 0))).toBeCloseTo(Math.PI, 6);
  });

  it('moves along the great circle facing the way, with height and pitch linear', () => {
    expect(pathDuration(path)).toBe(20);
    const mid = poseAt(path, 5);
    expect(mid.dir.distanceTo(latLonToDirection(0, 0.005))).toBeLessThan(1e-9);
    expect(mid.height).toBeCloseTo(7, 9);
    expect(mid.pitch).toBeCloseTo(-0.1, 9);
    expect(mid.heading).toBeCloseTo(Math.PI / 2, 6);
    // On top of the keyframe the heading still points the way it came.
    expect(poseAt(path, 10).heading).toBeCloseTo(Math.PI / 2, 3);
  });

  it('turns a full circle in place when a keyframe asks for it', () => {
    const quarter = poseAt(path, 12.5);
    expect(quarter.dir.distanceTo(latLonToDirection(0, 0.01))).toBeLessThan(1e-12);
    expect(quarter.heading).toBeCloseTo(Math.PI / 2 + Math.PI / 2 - 2 * Math.PI, 6);
    expect(Math.cos(poseAt(path, 20).heading)).toBeCloseTo(Math.cos(Math.PI / 2), 6);
  });

  it('counts the height from a floor between keys that both have one (WP-2.36b)', () => {
    expect(poseAt(path, 5).floor).toBeNull();
    const bore: BenchPath = {
      ...path,
      keys: [
        { t: 0, lat: 0, lon: 0, height: 2, pitch: 0, floor: 100 },
        { t: 10, lat: 0, lon: 0.001, height: 2, pitch: 0, floor: 110 },
        { t: 20, lat: 0, lon: 0.002, height: 2, pitch: 0 },
      ],
    };
    expect(poseAt(bore, 2.5).floor).toBeCloseTo(102.5, 9);
    expect(poseAt(bore, 15).floor).toBeNull();
  });

  it('clamps time to the path', () => {
    expect(poseAt(path, -3).dir.distanceTo(latLonToDirection(0, 0))).toBeLessThan(1e-12);
    expect(poseAt(path, 99).height).toBe(12);
    expect(Math.abs(poseAt(path, 5).heading - 90 * DEG)).toBeLessThan(1e-6);
  });
});

describe('the browser benchmark', () => {
  it('loads the four paths by name, as ?bench=all asks', async () => {
    const { BENCH_PATHS, loadBenchPaths } = await import('../src/dev/bench/browserBench');
    const all = await loadBenchPaths('all');
    expect(all.map((p) => p.name)).toEqual([...BENCH_PATHS]);
    for (const p of all) expect(pathDuration(p)).toBeGreaterThan(0);
    expect((await loadBenchPaths('gorge,walk')).map((p) => p.name)).toEqual(['gorge', 'walk']);
    await expect(loadBenchPaths('nowhere')).rejects.toThrow(/nowhere/);
  });

  it('walks the village evenly: a heading on every key, none that steps, and no swing of its way', async () => {
    const { loadBenchPaths } = await import('../src/dev/bench/browserBench');
    const [village] = await loadBenchPaths('village');
    expect(village!.keys.every((k) => k.heading !== undefined)).toBe(true);
    // As a runner flies it, 60 frames a second (tools/benchVillage.preview.ts writes no path beyond
    // these, `FLOWN` in tools/villageWay.ts): the heading turns under 120° a second, walking and
    // standing, and the direction the eye moves in under 90° a second over a quarter of a second
    // in which it moves over 0.5 m/s, so no corner throws it sideways.
    const rate = 60;
    const span = rate / 4;
    const around = (a: number): number => Math.abs(a - 2 * Math.PI * Math.round(a / (2 * Math.PI)));
    let step = 0;
    let swing = 0;
    let last = poseAt(village!, 0);
    const moved: number[] = [];
    for (let i = 1; i <= pathDuration(village!) * rate; i++) {
      const pose = poseAt(village!, i / rate);
      step = Math.max(step, around(pose.heading - last.heading));
      const speed = pose.dir.distanceTo(last.dir) * DEFAULT_PLANET_PARAMS.radius * rate;
      moved.push(speed > 0.5 ? bearing(last.dir, pose.dir) : NaN);
      if (moved.length > span + 1) moved.shift();
      if (moved.length === span + 1 && moved.every((a) => !Number.isNaN(a)))
        swing = Math.max(swing, around(moved[span]! - moved[0]!));
      last = pose;
    }
    expect(step * rate).toBeLessThan(120 * DEG);
    expect(swing * 4).toBeLessThan(90 * DEG);
  });
});

describe('the benchmark layer switch', () => {
  it('switches the named layers off and refuses a name it does not know', async () => {
    const { BENCH_LAYERS, switchOff } = await import('../src/dev/bench/benchStats');
    const u = () => ({ value: 1 });
    const s = {
      terrain: {
        landMaterial: { visible: true },
        parts: {
          rivers: u(),
          lights: u(),
          surface: u(),
          shine: u(),
          lightReach: u(),
          furlongs: u(),
        },
        terrainLast: false,
        prepass: true,
        singleSided: true,
        canopy: { enabled: u(), shading: u(), paint: u(), near: u(), range: u() },
        roadStyle: { enabled: u(), profile: u(), paths: u() },
        land: {
          drifts: u(),
          softCover: u(),
          sparkle: u(),
          snowDepthScale: u(),
          fineSnow: u(),
          forestFloor: u(),
          rockPaint: { enabled: u(), banding: u() },
          bloom: { strength: u() },
        },
        paint: { strength: u() },
        lod: { maxLevel: 12 },
      },
      forest: {
        enabled: true,
        tiers: { enabled: u(), crestRange: u() },
        meshRange: u(),
        impostorRange: u(),
        maxAltitude: 0,
        clear: () => {},
      },
      groundCover: {
        enabled: true,
        rangeScale: 1,
        clear: () => {},
        release: () => {},
        hide: () => {},
      },
      forestFloor: { enabled: true, rangeScale: 1, clear: () => {}, release: () => {} },
      grass: {
        mode: 'mix',
        contrast: u(),
        enabled: true,
        rangeScale: 1,
        maxAltitude: 0,
        release: () => {},
        flowers: { enabled: true, range: 0, release: () => {} },
      },
      structures: { enabled: true, range: u(), maxAltitude: 0, clear: () => {} },
      bridges: { enabled: true, range: 0, maxAltitude: 0, clear: () => {} },
      sites: { enabled: true, stones: 0, maxAltitude: 0, dropStones: () => {} },
      tunnels: { enabled: true, range: 0, maxAltitude: 0, clear: () => {} },
      openings: { enabled: true, range: 0, maxAltitude: 0, clear: () => {} },
      fieldBoundaries: {
        enabled: true,
        range: 0,
        nearRange: 0,
        maxAltitude: 0,
        stoneFaces: false,
        faceRange: 0,
        clear: () => {},
        release: () => {},
      },
      cities: { prismRange: 0, kitRange: 0, boxRange: 0, maxAltitude: 0, clear: () => {} },
      citiesOn: true,
      builds: { weights: new Map<string, number>() },
      settings: { layers: null as unknown },
      portalCulling: true,
      passers: { enabled: true },
      clouds: { enabled: u() },
      postEnabled: true,
      pipeline: { volumetricsEnabled: true, occlusion: { range: 150 } },
      lighting: { painted: u() },
      objectShadows: {
        enabled: true,
        casters: { trees: true, buildings: true, cover: true, walker: true },
      },
    };
    // The profile's layers (WP-2.138): the bench writes `settings.layers`, as the app does.
    const { sceneLayers } = await import('../src/render/world/sceneLayers');
    const { GROUND_PROFILE } = await import('../src/profiles/ground');
    s.settings.layers = sceneLayers(s as never, GROUND_PROFILE.layers);
    expect(switchOff(s as never, 'cover, shell')).toEqual(['cover', 'shell']);
    expect(s.groundCover.enabled).toBe(false);
    expect(s.terrain.canopy.enabled.value).toBe(0);
    expect(s.forest.enabled).toBe(true);
    expect(switchOff(s as never, undefined)).toEqual([]);
    expect(() => switchOff(s as never, 'cover,moon')).toThrow(/moon/);
    // Every layer switches without error on a scene that has them all.
    switchOff(s as never, Object.keys(BENCH_LAYERS).join(','));
    expect(s.terrain.landMaterial.visible).toBe(false);
    expect(s.postEnabled).toBe(false);
    // WP-2.228b's plants that give way.
    expect(s.passers.enabled).toBe(false);
    expect(s.terrain.parts.surface.value).toBe(0);
    // WP-2.74's rock paint.
    expect(s.terrain.land.rockPaint.enabled.value).toBe(0);
    expect(s.terrain.land.rockPaint.banding.value).toBe(0);
    // WP-2.48's light loop without its reach test.
    expect(s.terrain.parts.lightReach.value).toBe(0);
    // WP-2.64a's ridge-and-furrow.
    expect(s.terrain.parts.furlongs.value).toBe(0);
    expect(s.terrain.roadStyle.profile.value).toBe(0);
    expect([s.terrain.prepass, s.terrain.singleSided]).toEqual([false, false]);
    // WP-2.42c's switches: the ground's and the shell's terms, the deepest level, the volumetrics.
    // And WP-2.45's snow depth and finer patches.
    // And WP-2.54a's forest floor.
    const { rockPaint: _rock, bloom, ...uniforms } = s.terrain.land;
    expect(Object.values(uniforms).map((x) => x.value)).toEqual([0, 0, 0, 0, 0, 0]);
    // WP-2.160b's flowers, near and far.
    expect([s.grass.flowers.enabled, bloom.strength.value]).toEqual([false, 0]);
    expect(s.terrain.canopy.shading.value).toBe(0);
    // WP-2.50's impostors and the painted canopy.
    expect([s.forest.tiers.enabled.value, s.terrain.canopy.paint.value]).toEqual([0, 0]);
    expect(s.terrain.lod.maxLevel).toBe(10);
    // WP-2.43b's painted ground.
    expect(s.terrain.paint.strength.value).toBe(0);
    // WP-2.51's painted light.
    expect(s.lighting.painted.value).toBe(0);
    // WP-2.258's occlusion near the eye.
    expect(s.pipeline.occlusion.range).toBe(0);
    // WP-2.78's objects' shadow map, and each kind of caster.
    expect(s.objectShadows.enabled).toBe(false);
    expect(Object.values(s.objectShadows.casters)).toEqual([false, false, false, false]);
    // WP-2.54a's vegetation in the paint: its module-wide uniforms, restored for later tests.
    const { FOREST_PAINT } = await import('../src/render/world/forest/forestPaint');
    expect(Object.values(FOREST_PAINT).map((x) => x.value)).toEqual([0, 0, 0]);
    for (const x of Object.values(FOREST_PAINT)) x.value = 1;
    // WP-2.54b's ground cover in the paint: likewise, its placement switch too.
    const { PAINT_COVER, COVER_PLACEMENT, setCoverPaint } =
      await import('../src/render/world/ground/coverPaint');
    expect(Object.values(PAINT_COVER).map((x) => x.value)).toEqual([0, 0, 0, 0, 0]);
    expect(COVER_PLACEMENT.more).toBe(0);
    setCoverPaint(true);
    expect(s.pipeline.volumetricsEnabled).toBe(false);
    // WP-2.36b's cells and portals.
    expect(s.portalCulling).toBe(false);
    // The grass carpet, on by default since D-332, switched off as a layer (its treatment kept).
    expect(s.grass.enabled).toBe(false);
    expect(s.grass.mode).toBe('mix');
    // Every profile layer is off, through the one object.
    const layers = s.settings.layers as { current(): Record<string, { enabled: boolean }> };
    expect(Object.values(layers.current()).filter((l) => l.enabled)).toEqual([]);
    expect([s.tunnels.enabled, s.openings.enabled, s.citiesOn]).toEqual([false, false, false]);
    const { switchOn } = await import('../src/dev/bench/benchStats');
    expect(switchOn(s as never, 'order')).toEqual(['order']);
    expect(s.terrain.terrainLast).toBe(true);
    expect(() => switchOn(s as never, 'cover')).toThrow(/cover/);
    // The painterly study's trials (WP-2.49): the grass carpet's mode (the objects' styles went
    // with the ink hull, WP-2.55b).
    expect(switchOn(s as never, 'grassMix')).toEqual(['grassMix']);
    expect(s.grass.mode).toBe('mix');
    expect(switchOn(s as never, 'grassG1,grassG1d,grassShells')).toHaveLength(3);
    expect(s.grass.mode).toBe('g2');
    switchOn(s as never, 'grassTips0');
    expect(s.grass.contrast.value).toBe(0);
    expect(() => switchOn(s as never, 'objectsC')).toThrow(/objectsC/);
    // WP-2.55b's soft forms: a module-wide uniform, off with the layers above, restored here.
    const { SOFT_FORMS, setSoftForms } = await import('../src/render/common/models/softForms');
    expect(SOFT_FORMS.value).toBe(0);
    setSoftForms(true);
  });
});
