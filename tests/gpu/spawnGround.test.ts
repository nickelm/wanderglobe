/**
 * The spawn under the ground (2026-12-06): the walker is put down on the height service's grid
 * before the tiles round it have loaded, and the drawn surface it then stands on (the finest
 * facets with render detail and edits, as `TerrainRenderer.displaySurfaceAt` gives it) lies tens
 * of meters higher or lower there. On the layered ground a surface risen past the feet read as
 * rock: the body stayed under it and every move was refused. At settlements of each kind and
 * at land spots of seeds 1983 and 7 (small worlds), the controller put down on the first and
 * stepped on the second must end on the drawn surface and walk.
 */
import { describe, expect, it } from 'vitest';
import { Noise3 } from '../../src/core/noise';
import { rng } from '../../src/core/rng';
import { MAX_TILE_LEVEL, tileForDirection, tileKeyString } from '../../src/core/tiles';
import type { TileKey } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import { CHARACTER_TUNING, CharacterController } from '../../src/game/character/controller';
import { dataTileFor, facetSampler } from '../../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../../src/render/common/terrain/tileMesh';
import { HeightService, LayeredGround, localFrame, terrainEditsFor } from '../../src/world/edits';
import { finishWorld } from '../../src/world/finishWorld';
import { buildGlobalWorld } from '../../src/world/globalPipeline';
import { settlementKind } from '../../src/world/graph/graph';
import { TileSynthesizer, tileSettlements } from '../../src/world/gpu/tileSynth';
import type { TileData } from '../../src/world/gpu/tileSynth';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { RiverIndex } from '../../src/world/riverIndex';
import { buildWorld } from '../../src/world/worldBuild';
import { zoneSettlements } from '../../src/world/zones';
import { testGpu } from './device';

const gpu = await testGpu();

/** The walker's inset off a tunnel's walls (src/app/walker.ts's WALKER_INSET). */
const INSET = 0.3;

describe.skipIf(!gpu)('the spawn on the drawn ground (GPU)', () => {
  for (const seed of ['1983', '7']) {
    it(
      `puts the walker on the drawn surface at spots of seed ${seed}, free to walk`,
      { timeout: 900_000 },
      async () => {
        const params = { ...DEFAULT_PLANET_PARAMS, seed };
        const R = params.radius;
        const built = buildWorld(params, { resolution: 64 });
        const g = await buildGlobalWorld(gpu!, params, built.world, {
          n: 256,
          finish: async (input) =>
            finishWorld({ ...input, settlements: zoneSettlements(built.graph) }),
        });
        const rivers = new RiverIndex(g.finish.rivers, {
          height: g.height,
          radius: R,
          lakeDepth: g.finish.drainage.lakeDepth,
          channels: g.finish.channels,
        });
        const synth = new TileSynthesizer(g.grid, {
          seed: params.seed,
          reliefScale: params.reliefScale,
          radius: R,
          biome: g.finish.biome,
          lakeDepth: g.finish.drainage.lakeDepth,
          height: g.height,
          forest: g.finish.forest,
          treeline: g.finish.treeline,
          lithology: g.finish.lithology,
          geology: g.geology,
          province: g.finish.province,
          basinCell: g.finish.drainage.basinCell,
          basinLevel: g.finish.drainage.basinLevel,
          index: rivers,
          settlements: tileSettlements(built.graph.settlements),
        });
        const edits = terrainEditsFor({ radius: R, channels: rivers, corridors: [] });
        const heights = new HeightService(R, g.height, g.n, edits);
        const opts: MeshOptions = {
          radius: R,
          reliefScale: params.reliefScale,
          mode: 'biome',
          detail: new Noise3(rng(params.seed, 'render-detail')),
          edits,
        };
        // Two settlements of each kind, their centers and 150 m off, and seeded land spots.
        const spots: Vec3d[] = [];
        const list = built.graph.settlements;
        const count = new Map<string, number>();
        for (let i = 0; i < list.population.length; i++) {
          const kind = settlementKind(list.population[i]!);
          if ((count.get(kind) ?? 0) >= 2) continue;
          count.set(kind, (count.get(kind) ?? 0) + 1);
          const d = new Vec3d(
            list.points[i * 3]!,
            list.points[i * 3 + 1]!,
            list.points[i * 3 + 2]!,
          );
          spots.push(
            d,
            d
              .clone()
              .addScaled(localFrame(d).east, 150 / R)
              .normalize(),
          );
        }
        const r = rng(seed, 'spawn-spots');
        for (let tries = 0; spots.length < 36 && tries < 5000; tries++) {
          const d = new Vec3d(r.nextFloat() * 2 - 1, r.nextFloat() * 2 - 1, r.nextFloat() * 2 - 1);
          if (d.length() < 1e-3) continue;
          d.normalize();
          if (heights.height(d) > 50) spots.push(d);
        }
        const keys = new Map<string, TileKey>();
        for (const d of spots) {
          const k = dataTileFor(tileForDirection(d, MAX_TILE_LEVEL));
          keys.set(tileKeyString(k), k);
        }
        const tiles = new Map<string, TileData>();
        const all = [...keys.values()];
        for (let i = 0; i < all.length; i += 8) {
          const batch = all.slice(i, i + 8);
          const out = await synth.generate(batch);
          batch.forEach((k, j) => tiles.set(tileKeyString(k), out[j]!));
        }
        const coarse = (d: Readonly<Vec3d>) => Math.max(0, heights.height(d));
        const drawn = (d: Readonly<Vec3d>): number | null => {
          const t = tileForDirection(d, MAX_TILE_LEVEL);
          const data = tiles.get(tileKeyString(dataTileFor(t)));
          return data ? Math.max(0, facetSampler(t, data, opts)(d)) : null;
        };
        let risen = 0;
        for (const d of spots) {
          const fine = drawn(d)!;
          if (fine - coarse(d) > CHARACTER_TUNING.stepHeight) risen++;
          // As the app: put down on the height service's grid, then the drawn tile arrives.
          let ground: (d: Readonly<Vec3d>) => number | null = coarse;
          const layered = new LayeredGround(edits.layers, (q) => ground(q), INSET);
          const body = new CharacterController(R, {
            height: (q) => ground(q),
            layers: (q, feet, reach) => layered.at(q, feet, reach),
            above: (q, feet) => layered.above(q, feet),
          });
          body.place(d, 0);
          ground = (q) => drawn(q) ?? coarse(q);
          // Standing (or falling, where the drawn ground is lower) until it is on the ground.
          for (let k = 0; k < 6000 && !(k > 0 && body.onGround); k++) body.step(1 / 60);
          expect(body.onGround).toBe(true);
          expect(body.height).toBeCloseTo(fine, 6);
          // A second's walk in one of four headings gets somewhere.
          let moved = 0;
          for (let h = 0; h < 4 && moved < 1; h++) {
            body.place(d, (h * Math.PI) / 2, fine + 0.01);
            body.input.forward = 1;
            for (let k = 0; k < 60; k++) body.step(1 / 60);
            moved = body.spot.distanceTo(d) * R;
            if (body.onGround) expect(body.height).toBeCloseTo(ground(body.spot)!, 6);
          }
          expect(moved).toBeGreaterThan(1);
        }
        // The drawn ground lay more than a step over the grid at some of them: the case at issue.
        expect(risen).toBeGreaterThan(3);
        console.log(
          `seed ${seed}: ${spots.length} spots, the drawn ground over the grid at ${risen}`,
        );
      },
    );
  }
});
