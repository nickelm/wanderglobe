/**
 * What the world queries cost in Node (WP-2.118): microseconds per query on seed 1983's walk path and
 * its gorge, over the renderer's source and the headless twin, and a dozen wolves' sight lines at once
 * (D-838), warm and over ground not read before.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/worldQuery.preview.ts --disable-console-intercept
 *
 * Env: SEED (1983), GRES (the app's default), N (queries per figure; 20,000), PATHS (walk,gorge).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { drawnGround } from '../src/render/world/terrain/drawnGround';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { localFrame, terrainEditsFor } from '../src/world/edits';
import { MAX_BAKED_LEVEL, TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { fineReliefOf } from '../src/world/fineRelief';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { tileGround, WorldQuery } from '../src/world/query';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
const N = Number(env.N ?? 20_000);

it('times the world queries', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const params = { ...DEFAULT_PLANET_PARAMS, seed: env.SEED ?? '1983' };
  const R = params.radius;
  const built = buildWorld(params, { resolution: COARSE_RESOLUTION });
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    built.graph,
  );
  const f = global.finish;
  const rivers = new RiverIndex(f.rivers, {
    height: global.height,
    radius: R,
    lakeDepth: f.drainage.lakeDepth,
    channels: f.channels,
  });
  const synth = new TileSynthesizer(global.grid, {
    seed: params.seed,
    reliefScale: params.reliefScale,
    radius: R,
    biome: f.biome,
    lakeDepth: f.drainage.lakeDepth,
    height: global.height,
    forest: f.forest,
    treeline: f.treeline,
    windEast: world.maps.windEast,
    windNorth: world.maps.windNorth,
    lithology: f.lithology!,
    geology: global.geology,
    province: f.province!,
    basinCell: f.drainage.basinCell,
    basinLevel: f.drainage.basinLevel,
    index: rivers,
    settlements: tileSettlements(built.graph.settlements),
  });
  const edits = terrainEditsFor({ radius: R, channels: rivers, corridors: [] });
  const fineRelief = fineReliefOf({
    seed: params.seed,
    radius: R,
    geology: global.geology,
    maps: world.maps,
    mapsN: world.info.resolution,
    settlements: built.graph.settlements,
  });
  const opts = {
    radius: R,
    fineRelief,
    reliefScale: params.reliefScale,
    mode: 'biome' as const,
    detail: new Noise3(rng(params.seed, 'render-detail')),
    lakeShore: true,
    edits,
  };
  const rows: string[] = [];
  for (const name of (env.PATHS ?? 'walk,gorge').split(',')) {
    const file = join(import.meta.dirname, `bench/paths/${name}.json`);
    const { keys } = JSON.parse(readFileSync(file, 'utf8')) as {
      keys: { lat: number; lon: number }[];
    };
    const ends = keys.map((k) => latLonToDirection(k.lat, k.lon));
    const r = rng(params.seed, `query-cost-${name}`);
    /** A place within 60 m of the path. */
    const place = () => {
      const i = r.int(ends.length - 1);
      const t = r.nextFloat();
      const d = ends[i]!.clone()
        .scale(1 - t)
        .addScaled(ends[i + 1]!, t)
        .normalize();
      const { east, north } = localFrame(d);
      return d
        .addScaled(east, ((r.nextFloat() - 0.5) * 120) / R)
        .addScaled(north, ((r.nextFloat() - 0.5) * 120) / R)
        .normalize();
    };
    const at = Array.from({ length: 4000 }, place);
    const tiles = new Map<string, TileData>();
    const want = new Map<string, TileKey>();
    for (const d of at) {
      const { east, north } = localFrame(d);
      // The tiles of every ray's and sight line's far end, too.
      for (const [e, n] of [
        [0, 0],
        [300, 0],
        [-300, 0],
        [0, 300],
        [0, -300],
      ] as const) {
        const p = d
          .clone()
          .addScaled(east, e / R)
          .addScaled(north, n / R)
          .normalize();
        const k = tileForDirection(p, MAX_BAKED_LEVEL);
        want.set(tileKeyString(k), k);
      }
    }
    for (const t of await synth.generate([...want.values()])) tiles.set(tileKeyString(t.key), t);
    const tile = (k: TileKey) => tiles.get(tileKeyString(k));
    const sources = {
      drawnGround: () =>
        drawnGround({
          currentWorld: { radius: R, seed: params.seed, edits },
          meshOptions: () => opts,
          dataTile: tile,
          requestDataTile: () => {},
          exaggerationUniform: { value: 1 },
          liftVersion: 0,
        }),
      tileGround: () => tileGround({ radius: R, seed: params.seed, edits, fineRelief, tile }),
    };
    for (const [source, make] of Object.entries(sources)) {
      const fresh = () =>
        new WorldQuery({
          radius: R,
          ground: make(),
          layers: edits.layers,
          rivers,
          geology: global.geology,
        });
      let q = fresh();
      const eye = (d: Readonly<Vec3d>, up: number) =>
        new Vec3d().copy(d).scale(R + q.ground(d)!.height + up);
      // Sight lines 20 to 60 m long from every place, as a pack's round a player.
      const lines = at.map((d) => {
        const { east, north } = localFrame(d);
        const a = r.nextFloat() * 2 * Math.PI;
        const l = 20 + 40 * r.nextFloat();
        const to = d
          .clone()
          .addScaled(east, (l * Math.sin(a)) / R)
          .addScaled(north, (l * Math.cos(a)) / R)
          .normalize();
        return { from: eye(d, 0.6), to: eye(to, 1.1) };
      });
      const dirs = lines.map(({ from, to }) => to.clone().sub(from).normalize());
      const body = { height: 1.8, radius: 0.35, stand: 1.03, wade: 1.1 };
      const asks: Record<string, (i: number) => unknown> = {
        ground: (i) => q.ground(at[i]!),
        water: (i) => q.water(at[i]!),
        slope: (i) => q.slope(at[i]!),
        surface: (i) => q.surface(at[i]!),
        walkable: (i) => q.walkable(at[i]!, body),
        'raycast 60 m': (i) => q.raycast(lines[i]!.from, dirs[i]!, 60),
        'raycast 300 m': (i) => q.raycast(lines[i]!.from, dirs[i]!, 300),
        'sight 20-60 m': (i) => q.sight(lines[i]!.from, lines[i]!.to),
      };
      const out: string[] = [];
      for (const [what, ask] of Object.entries(asks)) {
        for (let i = 0; i < N / 4; i++) ask(i % at.length);
        const t0 = performance.now();
        for (let i = 0; i < N; i++) ask(i % at.length);
        out.push(`${what} ${(((performance.now() - t0) * 1000) / N).toFixed(1)}`);
      }
      // A dozen wolves round one player, asked together, on ground just walked onto and again.
      let cold = 0;
      let warm = 0;
      const packs = 60;
      const dozen = (k: number) => {
        const to = lines[k * 60]!.to;
        const t0 = performance.now();
        const near = to.clone().normalize();
        const { east, north } = localFrame(near);
        for (let w = 0; w < 12; w++) {
          const a = (w / 12) * 2 * Math.PI;
          const l = 10 + 4 * w;
          const d = near
            .clone()
            .addScaled(east, (l * Math.sin(a)) / R)
            .addScaled(north, (l * Math.cos(a)) / R)
            .normalize();
          q.sight(eye(d, 0.6), to);
        }
        return performance.now() - t0;
      };
      for (let k = 0; k < packs; k++) {
        q = fresh();
        cold += dozen(k);
        dozen(k);
        warm += dozen(k);
      }
      rows.push(
        `${name}, ${source} (µs per query): ${out.join(', ')}; a dozen wolves' sight ${((warm * 1000) / packs).toFixed(0)} µs, ${((cold * 1000) / packs).toFixed(0)} µs on ground not read before`,
      );
    }
  }
  console.log(rows.join('\n'));
});
