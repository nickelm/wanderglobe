/**
 * How the rivers' indexed surfaces stand over the ground the world draws (WP-2.118): along
 * rivers of each width, the index's water surface less the drawn ground at the centerline, which
 * decides how `WorldQuery` sets a river's level.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/riverLevels.preview.ts
 *
 * Env: SEED (1983), GRES (the app's default), SPOTS (segments measured per width band; 40).
 */
import { it } from 'vitest';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { rng } from '../src/core/rng';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { MAX_BAKED_LEVEL, TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import { drawnGroundSampler, renderDetailNoise } from '../src/world/networks/fineGround';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import {
  channelDepth,
  NO_SURFACE,
  RiverIndex,
  RIVER_SEGMENT_FIELDS,
} from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;
/** Width bands (m): fords and streams, small rivers, the 30 m river, wide ones. */
const BANDS: [number, number][] = [
  [2, 5],
  [5, 10],
  [10, 20],
  [20, 40],
  [40, 100],
  [100, 1000],
];

it('measures the river surfaces over the drawn ground', async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: env.SEED ?? '1983' });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(
    gpu,
    params,
    COARSE_RESOLUTION,
    Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
    built.graph,
  );
  const f = global.finish;
  const index = new RiverIndex(f.rivers, {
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
    index,
    settlements: tileSettlements(built.graph.settlements),
  });
  const F = index.segments.fields ?? RIVER_SEGMENT_FIELDS;
  const data = index.segments.data;
  const r = rng(params.seed, 'river-level-spots');
  const spots = Number(env.SPOTS ?? 40);
  const rows: string[] = [];
  for (const [lo, hi] of BANDS) {
    const own: number[] = [];
    for (let s = 0; s < index.segments.count; s++) {
      const w = (data[s * F + 6]! + data[s * F + 7]!) / 2;
      if (w >= lo && w < hi && data[s * F + 10]! < NO_SURFACE * 0.5) own.push(s);
    }
    const pick = Array.from({ length: Math.min(spots, own.length) }, () => own[r.int(own.length)]!);
    const at = pick.map((s) => {
      const o = s * F;
      return new Vec3d(
        data[o]! + data[o + 3]!,
        data[o + 1]! + data[o + 4]!,
        data[o + 2]! + data[o + 5]!,
      ).normalize();
    });
    const keys = new Map<string, TileKey>();
    for (const d of at) {
      const k = tileForDirection(d, MAX_BAKED_LEVEL);
      keys.set(tileKeyString(k), k);
    }
    const tiles = new Map<string, Float32Array>();
    const all = [...keys.values()];
    for (let i = 0; i < all.length; i += 8) {
      const out = await synth.generate(all.slice(i, i + 8));
      for (const t of out) tiles.set(tileKeyString(t.key), t.height);
    }
    const ground = drawnGroundSampler(tiles, R, renderDetailNoise(params.seed));
    const over: number[] = [];
    let above = 0;
    let within = 0;
    let below = 0;
    pick.forEach((s, i) => {
      const o = s * F;
      const w = (data[o + 6]! + data[o + 7]!) / 2;
      const g = ground.height(at[i]!);
      if (g <= 0) return;
      const e = (data[o + 10]! + data[o + 11]!) / 2 - g;
      over.push(e);
      if (e > channelDepth(w)) above++;
      else if (e >= 0) within++;
      else below++;
    });
    if (over.length === 0) {
      console.log(`${lo}-${hi} m: ${own.length} segments, none measured`);
      continue;
    }
    over.sort((a, b) => a - b);
    const q = (p: number) =>
      over[Math.min(over.length - 1, Math.floor(p * over.length))]!.toFixed(2);
    rows.push(
      `${lo}-${hi} m: ${own.length} segments, ${over.length} on land; surface − ground p5 ${q(0.05)} p25 ${q(0.25)} median ${q(0.5)} p75 ${q(0.75)} p95 ${q(0.95)}; below ${below}, within the channel's depth ${within}, above ${above}`,
    );
    console.log(rows[rows.length - 1]);
  }
  console.log(rows.join('\n'));
});
