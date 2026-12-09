/**
 * Stations where the inselbergs stood (the WP-2.70 follow-up, D-407): per seed, the level-6
 * tile with the most `prop-inselberg` among tiles round the cells their rule allowed (granite
 * on a shield or old mountains under open, warm country), laid out as render views in
 * tools/geologyStations.preview.ts's format (`VIEWS=geology`, GEOLOGY_VIEWS=<file>): the
 * walker 150 m from the field's nearest dome, 300 m off and 60 m up, 3 km off and 500 m up,
 * each facing the field's middle. Run it on generator 14 (a worktree at 25f0ebd), where the
 * inselbergs still stood; from generator 15 on it finds none.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/domeStations.preview.ts
 *
 * Env: SEEDS (1983,4,6,9,14), OUT (tools/out/wp270f; writes OUT/dome-views.json), TRIES (40
 * tiles per seed), GRES (the app's default).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import { tileForDirection, tileKeyString, tileSampleIndex, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { bearing } from '../src/app/bench/path';
import { placePropTile } from '../src/render/world/props/propLayer';
import { Biome } from '../src/world/biomes';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { offsetPoint } from '../src/world/edits/frame';
import { TileSynthesizer } from '../src/world/gpu/tileSynth';
import { Rock, rockOf } from '../src/world/lithology';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { propSeed } from '../src/world/props';
import { Province } from '../src/world/provinces';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const OPEN_WARM = new Set<number>([
  Biome.Savanna,
  Biome.HotDesert,
  Biome.RockyDesert,
  Biome.Shrubland,
  Biome.TemperateGrassland,
]);

it('finds the inselbergs’ stations', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const env = process.env;
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp270f');
  mkdirSync(out, { recursive: true });
  const views: unknown[] = [];
  for (const seedText of (env.SEEDS ?? '1983,4,6,9,14').split(',')) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedText });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
    const { global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres);
    const f = global.finish;
    const n = global.n;
    const R = params.radius;
    const grid = new CubeGrid(n);
    const cand: number[] = [];
    for (let c = 0; c < grid.cellCount; c++)
      if (
        global.height[c]! > 0 &&
        rockOf(f.lithology![c]!) === Rock.Granite &&
        (f.province![c] === Province.Shield || f.province![c] === Province.OldMountains) &&
        OPEN_WARM.has(f.biome[c]!) &&
        !(f.drainage.lakeDepth[c]! > 0)
      )
        cand.push(c);
    if (!cand.length) continue;
    let state = 0x7f4a7c15;
    const next = () => {
      state = (Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) >>> 0;
      return state / 2 ** 32;
    };
    const keys = new Map<string, TileKey>();
    const d = new Vec3d();
    const tries = Number(env.TRIES ?? 40);
    for (let k = 0; keys.size < tries && k < tries * 20; k++) {
      const c = cand[Math.floor(next() * cand.length)]!;
      d.set(grid.centers[c * 3]!, grid.centers[c * 3 + 1]!, grid.centers[c * 3 + 2]!);
      const key = tileForDirection(d, 6);
      keys.set(tileKeyString(key), key);
    }
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: f.biome,
      lakeDepth: f.drainage.lakeDepth,
      height: global.height,
      forest: f.forest,
      treeline: f.treeline,
      valleyFloor: f.display.valleyFloor,
      lithology: f.lithology,
      province: f.province,
      basinCell: f.drainage.basinCell,
      basinLevel: f.drainage.basinLevel,
      index: new RiverIndex(f.rivers, {
        height: global.height,
        radius: R,
        lakeDepth: f.drainage.lakeDepth,
        channels: f.channels,
      }),
    });
    const maps = {
      n,
      province: f.province!,
      lithology: f.lithology!,
      biome: f.biome,
      pillarWonders: [],
    };
    const pseed = propSeed(params.seed);
    let best: { domes: Vec3d[]; ground: (p: Vec3d) => number } | null = null;
    const list = [...keys.values()];
    for (let k0 = 0; k0 < list.length; k0 += 8) {
      for (const t of await synth.generate(list.slice(k0, k0 + 8))) {
        const placed = placePropTile(t, maps, pseed, R);
        // A string key: the kind is gone from generator 15's PropKind.
        const items = (placed.lists as Map<string, Float32Array>).get('prop-inselberg');
        if (!items?.length) continue;
        const domes: Vec3d[] = [];
        for (let i = 0; i < items.length; i += 12)
          domes.push(
            new Vec3d(items[i]!, items[i + 1]!, items[i + 2]!).add(placed.origin).normalize(),
          );
        if (!best || domes.length > best.domes.length) {
          const tile = t;
          best = {
            domes,
            ground: (p: Vec3d) => {
              // The nearest sample of the tile (good enough for a pose's pitch).
              const uv = directionToCubeFace(p);
              const size = TILE_TEXELS * (1 << tile.key.level);
              const sx = Math.round(uv.u * size - tile.key.x * TILE_TEXELS);
              const sy = Math.round(uv.v * size - tile.key.y * TILE_TEXELS);
              const cx = Math.max(-2, Math.min(TILE_TEXELS + 2, sx));
              const cy = Math.max(-2, Math.min(TILE_TEXELS + 2, sy));
              return Math.max(0, tile.height[tileSampleIndex(cx, cy)]!);
            },
          };
        }
      }
    }
    synth.dispose();
    if (!best) continue;
    const mid = best.domes.reduce((a, b) => a.add(b), new Vec3d()).normalize();
    const nearest = best.domes.reduce((a, b) => (b.dot(mid) > a.dot(mid) ? b : a));
    const ll = (p: Vec3d) => ({ lat: Math.asin(p.y), lon: Math.atan2(p.x, p.z) });
    const target = best.ground(nearest) + 60;
    const pose = (eye: Vec3d, up: number) => {
      const dist = Math.max(1, Math.acos(Math.min(1, eye.dot(nearest))) * R);
      return {
        ...ll(eye),
        heading: bearing(eye, nearest),
        pitch: Math.max(
          -25 * DEG,
          Math.min(15 * DEG, Math.atan2(target - (best.ground(eye) + up), dist)),
        ),
      };
    };
    const from = 0.7;
    const walk = offsetPoint(nearest, from, -150, 0, R).normalize();
    const near = offsetPoint(nearest, from, -300, 0, R).normalize();
    const far = offsetPoint(nearest, from, -3000, 0, R).normalize();
    const w = pose(walk, 1.7);
    views.push({
      seed: seedText,
      kind: 'inselberg',
      lowSun: false,
      changed: `${best.domes.length} inselbergs in the tile`,
      walk: { ...w, height: 1.7 },
      near: { ...pose(near, 60), ground: 60 },
      far: { ...pose(far, 500), ground: 500 },
    });
    console.log(
      `seed ${seedText}: ${best.domes.length} inselbergs in the best of ${keys.size} tiles`,
    );
  }
  writeFileSync(join(out, 'dome-views.json'), JSON.stringify(views, null, 2));
});
