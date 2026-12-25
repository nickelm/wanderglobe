// Poses for SITES (settlement indices) of a seed's settlements on the drawn ground (level-6 data tiles + render detail).
// Run: SEED=1983 npx vitest run --config <this dir>/vitest.scratch.config.ts --root <worktree>/packages/wanderglobe
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { latLonToDirection } from '@wg/src/core/coords';
import { rng } from '@wg/src/core/rng';
import { Noise3 } from '@wg/src/core/noise';
import { TILE_TEXELS, tileKeyString } from '@wg/src/core/tiles';
import type { TileKey } from '@wg/src/core/tiles';
import { DEG } from '@wg/src/core/units';
import { Vec3d } from '@wg/src/core/vec3d';
import { Biome } from '@wg/src/world/biomes';
import { buildWorld } from '@wg/src/world/worldBuild';
import { settlementKind, FEATURE_KIND_NAMES } from '@wg/src/world/graph/graph';
import { TileSynthesizer, tileSettlements } from '@wg/src/world/gpu/tileSynth';
import { drawnGroundSampler, drawnLakeSampler, drawnTileOf, planGroundTiles } from '@wg/src/world/networks/fineGround';
import type { DrawnTile } from '@wg/src/world/networks/fineGround';
import { DEFAULT_PLANET_PARAMS } from '@wg/src/world/params';
import { riverTerrain } from '@wg/src/world/water/worldRivers';
import { SettlementFrame } from '@wg/src/world/settlements/frame';
import { settlementInput, settlementWorld } from '@wg/src/world/settlements/fromGraph';
import { STYLE_NAMES } from '@wg/src/world/settlements/types';
import { globalMapSampler } from '@wg/src/world/edits/samplers';
import { InfraScene } from '@wg/src/render/world/infra/infraScene';
import { WaterIndex } from '@wg/src/world/water/waterIndex';
import { planSettlement } from '@wg/src/world/settlements/plan';
import { canopySeed } from '@wg/src/world/canopy';
import { StreetKind } from '@wg/src/world/settlements/types';
import { testGpu } from '@wg/tests/gpu/device';
import { previewWorld } from '@wg/tools/previewWorld';
import { keptGround } from '@wg/tools/keptGround';

it('shots', async () => {
  const seed = Number(process.env.SEED ?? 1983);
  const gpu = (await testGpu())!;
  const T0 = performance.now();
  const lap = (s: string) => console.log(`[${((performance.now() - T0) / 1000).toFixed(1)} s] ${s}`);
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed });
  lap('coarse');
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const { world, global } = await previewWorld(gpu, params, 128, 512);
  lap('world');
  const settlements = tileSettlements(built.graph.settlements);
  const { index, synth } = await riverTerrain(
    global,
    params,
    (index, water) =>
      new TileSynthesizer(global.grid, {
        seed: params.seed, reliefScale: params.reliefScale, radius: R,
        biome: global.finish.biome, lakeDepth: global.finish.drainage.lakeDepth, height: global.height,
        forest: global.finish.forest, treeline: global.finish.treeline,
        windEast: world.maps.windEast, windNorth: world.maps.windNorth,
        valleyFloor: global.finish.display.valleyFloor, lithology: global.finish.lithology,
        geology: global.geology, province: global.finish.province,
        basinCell: global.finish.drainage.basinCell, basinLevel: global.finish.drainage.basinLevel,
        index, water, settlements,
      }),
    { settlements, ...keptGround(params.seed, global.n) },
  );
  lap('rivers');
  const g = built.graph;
  const s = g.settlements;
  const infra = new InfraScene(g, R, null);
  const globalH = globalMapSampler(global.height, global.n);
  const lakeG = globalMapSampler(global.finish.drainage.lakeDepth, global.n);
  const sw = settlementWorld(g, R, { height: (d) => globalH(d), water: (d) => globalH(d) <= 0 || lakeG(d) > 0.5 },
    (i) => built.world.maps.biome[s.cells[i]!] ?? 0, index.segments, infra.roadLines);
  if (index instanceof WaterIndex) sw.brooks = (c, reach) => (index as WaterIndex).source.brooks(c, reach, R);
  const shots: unknown[] = [];
  const plans: Record<string, unknown>[] = [];
  for (const i of process.env.SITES!.split(',').map(Number)) {
    const input = settlementInput(sw, i);
    const plan = planSettlement(input, built.seed, { radius: R, fieldSeed: canopySeed(built.seed) });
    const f = new SettlementFrame(input.center, R);
    const v = [0, 0, 0] as [number, number, number];
    const ll = (x: number, y: number) => { f.toSphere(x, y, v); return { lat: Math.asin(v[1]), lon: Math.atan2(v[0], v[2]) }; };
    // The street pose: a point on the street mid-way, looking along it, scored by the buildings that line the next 90 m.
    let best = { s: -1, x: 0, y: 0, h: 0 };
    for (const st of plan.streets) {
      if (st.kind > StreetKind.Lane) continue;
      const p = st.points;
      for (let k = 0; k + 3 < p.length; k += 2) for (const dir of [1, -1]) {
        const ax = dir > 0 ? p[k]! : p[k + 2]!, ay = dir > 0 ? p[k + 1]! : p[k + 3]!;
        const bx = dir > 0 ? p[k + 2]! : p[k]!, by = dir > 0 ? p[k + 3]! : p[k + 1]!;
        const L = Math.hypot(bx - ax, by - ay); if (L < 1) continue;
        const ux = (bx - ax) / L, uy = (by - ay) / L;
        let sc = 0, blocked = false;
        for (const b of plan.buildings) {
          const dx = b.x - ax, dy = b.y - ay, along = dx * ux + dy * uy, side = Math.abs(dx * uy - dy * ux);
          if (Math.hypot(dx, dy) < Math.max(b.halfLength, b.halfWidth) + 3) blocked = true;
          if (along > 5 && along < 90 && side < 25) sc += side < 5 ? -1 : 1;
        }
        if (blocked) continue;
        sc -= Math.hypot(ax, ay) / 400;
        if (sc > best.s) best = { s: sc, x: ax, y: ay, h: Math.atan2(ux, uy) };
      }
    }
    if (best.s < 0) for (let k = 0; k < 24; k++) {
      const a = (k / 24) * 2 * Math.PI, x = 38 * Math.sin(a), y = 38 * Math.cos(a);
      const near = Math.min(...plan.buildings.map((b) => Math.hypot(b.x - x, b.y - y) - b.halfLength));
      if (near > 5 && near < 1e9 && near > best.s) best = { s: near, x, y, h: Math.atan2(-x, -y) };
    }
    const reach = Math.max(60, plan.coreRadius, ...plan.buildings.filter((b) => Math.hypot(b.x, b.y) < 1500).map((b) => Math.hypot(b.x, b.y)).sort((a, b) => a - b).slice(0, Math.ceil(plan.buildings.length * 0.7)).slice(-1));
    const base = { day: s.points[i * 3 + 1]! > 0 ? 150 : 335, weather: 'clear' };
    const D = 0.9 * reach + 90, up = 0.45 * reach + 45, hd = Number(process.env.AIR_HEADING ?? 0.5);
    const kind = settlementKind(s.population[i]!);
    const id = `${kind}-${i}`;
    shots.push({ id: `${id}-street`, ...base, localHours: 15, pose: { ...ll(best.x, best.y), heading: best.h, pitch: 0.03, height: 2, fov: 1.05 } });
    const ax = -D * Math.sin(hd), ay = -D * Math.cos(hd);
    shots.push({ id: `${id}-air`, ...base, localHours: 15, pose: { ...ll(ax, ay), heading: hd, pitch: -Math.atan2(up, D) * 0.95, height: up, fov: 0.9 } });
    const m = plan.metrics;
    const st = [0, 0, 0, 0, 0, 0]; m.streetLength.forEach((l, k) => (st[k] = Math.round(l)));
    plans.push({ index: i, name: input.name, kind, population: Math.round(input.population), coreRadius: Math.round(plan.coreRadius), reach70: Math.round(reach), buildings: plan.buildings.length, blocks: plan.blocks.length, parcels: plan.parcels.length, streets_m: st, walls: plan.wall ? Math.round(plan.wall.length) : 0, landmarks: plan.landmarks.length, droppedBlocks: m.droppedBlocks, ms: Math.round(m.ms), rivers: input.rivers.length, brooks: input.brooks?.length ?? 0, coasts: input.coasts.length, street: [best.x, best.y].map(Math.round) });
  }
  writeFileSync(process.env.SHOTS_OUT!, JSON.stringify({ seed: String(seed), shots }, null, 1));
  console.log(plans.map((p) => JSON.stringify(p)).join('\n'));
});
