/**
 * Where a walker is put down against the ground it then stands on (the spawn under the ground,
 * TODO.md's known gap of 2026-12-06): at the settlements and spots of a world, the height the
 * app places the walker at before the tiles there have loaded (the height service: the global
 * grid with the edits, `HeightService`) against the drawn surface it walks on once they have
 * (the finest facets with render detail and edits, `facetSampler`, as
 * `TerrainRenderer.displaySurfaceAt` gives the app's walker). Then the character controller on
 * the layered ground, put down on the first and stepped on the second, as the app does:
 * reports how many bodies end under the drawn surface and how many of them cannot move.
 *
 *   npx vitest run --config vitest.tools.config.ts tools/spawnGround.preview.ts
 *
 * Env: SEEDS (1983,7), GRES, SPOTS (settlements per kind, 6).
 */
import { it } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { MAX_TILE_LEVEL, tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { REFERENCE_TUNING, ReferenceController } from '../src/reference/controller';
import { WALKER_INSET } from '../src/reference/walker';
import { dataTileFor, facetSampler } from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { HeightService, LayeredGround, localFrame, terrainEditsFor } from '../src/world/edits';
import { settlementKind } from '../src/world/graph/graph';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { previewWorld } from './previewWorld';

const env = process.env;

it('measures the spawn height against the drawn ground', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  const perKind = Number(env.SPOTS ?? 6);
  for (const seed of (env.SEEDS ?? '1983,7').split(',')) {
    const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
    const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
    const R = params.radius;
    const { world, global } = await previewWorld(
      gpu,
      params,
      COARSE_RESOLUTION,
      Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION),
      built.graph,
    );
    const rivers = new RiverIndex(global.finish.rivers, {
      height: global.height,
      radius: R,
      lakeDepth: global.finish.drainage.lakeDepth,
      channels: global.finish.channels,
    });
    const synth = new TileSynthesizer(global.grid, {
      seed: params.seed,
      reliefScale: params.reliefScale,
      radius: R,
      biome: global.finish.biome,
      lakeDepth: global.finish.drainage.lakeDepth,
      height: global.height,
      forest: global.finish.forest,
      treeline: global.finish.treeline,
      // The prevailing wind of the climate stage, for the tree line's lee shelter (WP-2.108, D-559).
      windEast: world.maps.windEast,
      windNorth: world.maps.windNorth,
      lithology: global.finish.lithology,
      geology: global.geology,
      province: global.finish.province,
      basinCell: global.finish.drainage.basinCell,
      basinLevel: global.finish.drainage.basinLevel,
      index: rivers,
      settlements: tileSettlements(built.graph.settlements),
    });
    // The roads' corridors need the alignments, which this tool does not run: both grounds
    // below take the same edits, so the corridors would grade both alike.
    const edits = terrainEditsFor({ radius: R, channels: rivers, corridors: [] });
    const heights = new HeightService(R, global.height, global.n, edits);
    const opts: MeshOptions = {
      radius: R,
      reliefScale: params.reliefScale,
      mode: 'biome',
      detail: new Noise3(rng(params.seed, 'render-detail')),
      edits,
    };
    // Spots: settlements of each kind (their centers and 150 m off), and seeded land spots.
    const spots: { what: string; d: Vec3d }[] = [];
    const list = built.graph.settlements;
    const count = new Map<string, number>();
    for (let i = 0; i < list.population.length; i++) {
      const kind = settlementKind(list.population[i]!);
      const k = count.get(kind) ?? 0;
      if (k >= perKind) continue;
      count.set(kind, k + 1);
      const d = new Vec3d(list.points[i * 3]!, list.points[i * 3 + 1]!, list.points[i * 3 + 2]!);
      spots.push({ what: `${kind} ${list.names[i]}`, d });
      const { east } = localFrame(d);
      spots.push({
        what: `${kind} ${list.names[i]} +150 m`,
        d: d
          .clone()
          .addScaled(east, 150 / R)
          .normalize(),
      });
    }
    const r = rng(seed, 'spawn-spots');
    for (let tries = 0; spots.length < 4 * perKind * 2 + 40 && tries < 5000; tries++) {
      const d = new Vec3d(r.nextFloat() * 2 - 1, r.nextFloat() * 2 - 1, r.nextFloat() * 2 - 1);
      if (d.length() < 1e-3) continue;
      d.normalize();
      if (heights.height(d) > 50) spots.push({ what: 'land', d });
    }
    const keys = new Map<string, TileKey>();
    for (const s of spots) {
      const k = dataTileFor(tileForDirection(s.d, MAX_TILE_LEVEL));
      keys.set(tileKeyString(k), k);
    }
    const tiles = new Map<string, TileData>();
    const all = [...keys.values()];
    for (let i = 0; i < all.length; i += 8) {
      const batch = all.slice(i, i + 8);
      const out = await synth.generate(batch);
      batch.forEach((k, j) => tiles.set(tileKeyString(k), out[j]!));
    }
    const drawn = (d: Readonly<Vec3d>): number | null => {
      const t = tileForDirection(d, MAX_TILE_LEVEL);
      const data = tiles.get(tileKeyString(dataTileFor(t)));
      return data ? Math.max(0, facetSampler(t, data, opts)(d)) : null;
    };
    const gaps: number[] = [];
    let under = 0;
    let stuck = 0;
    const rows: string[] = [];
    for (const s of spots) {
      const fine = drawn(s.d);
      if (fine === null) continue;
      const coarse = Math.max(0, heights.height(s.d));
      gaps.push(fine - coarse);
      // The app: placed on the coarse ground, then the finest tile arrives under the feet.
      let ground: (d: Readonly<Vec3d>) => number | null = (d) => Math.max(0, heights.height(d));
      const layered = new LayeredGround(edits.layers, (d) => ground(d), WALKER_INSET);
      const body = new ReferenceController(R, {
        height: (d) => ground(d),
        layers: (d, feet, reach) => layered.at(d, feet, reach),
        above: (d, feet) => layered.above(d, feet),
      });
      body.place(s.d, 0);
      ground = (d) => drawn(d) ?? Math.max(0, heights.height(d));
      for (let k = 0; k < 30; k++) body.step(1 / 60);
      // Under the drawn surface after the tiles arrived, by more than a step.
      const below = fine - body.height;
      if (below > REFERENCE_TUNING.stepHeight) under++;
      // A walk of a second each way from the spot: stuck if it gets nowhere in any.
      const feet = body.height;
      let moved = 0;
      for (let h = 0; h < 4; h++) {
        body.place(s.d, (h * Math.PI) / 2, feet + 0.01);
        body.input.forward = 1;
        for (let k = 0; k < 60; k++) body.step(1 / 60);
        moved = Math.max(moved, body.spot.distanceTo(s.d) * R);
      }
      if (moved < 0.5) stuck++;
      rows.push(
        `  ${s.what.padEnd(36)} coarse ${coarse.toFixed(1).padStart(7)} drawn ${fine.toFixed(1).padStart(7)}` +
          ` gap ${(fine - coarse).toFixed(1).padStart(6)}  feet ${feet.toFixed(1).padStart(7)}` +
          ` moved ${moved.toFixed(1)} m${body.lifts ? ', lifted' : ''}`,
      );
    }
    gaps.sort((a, b) => a - b);
    const q = (p: number) => gaps[Math.min(gaps.length - 1, Math.floor(p * gaps.length))]!;
    const higher = gaps.filter((g) => g > 0.35).length;
    console.log(
      [
        `seed ${seed}: ${gaps.length} spots; drawn − coarse (m): min ${q(0).toFixed(1)}, ` +
          `10% ${q(0.1).toFixed(1)}, median ${q(0.5).toFixed(1)}, 90% ${q(0.9).toFixed(1)}, max ${q(1).toFixed(1)}`,
        `  drawn more than a step (0.35 m) over the coarse height: ${higher} of ${gaps.length}`,
        `  bodies more than a step under the drawn surface after the tiles arrived: ${under}; that could not move a meter in any of four headings: ${stuck}`,
        ...rows,
      ].join('\n'),
    );
  }
});
