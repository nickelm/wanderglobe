/**
 * A walk through a world's longest carved tunnel on the layered ground (WP-2.35b, D-111): the
 * character controller on the drawn surface's twin (the finest facets with render detail and
 * edits, `facetSampler`, as `TerrainRenderer.displaySurfaceAt` gives the app's walker) with the
 * tunnels' interiors under it, from the outer end of the cutting before the entry to the far
 * end of the exit's, steered along the road. Logs where it entered and left the bore, the least
 * headroom over the feet and the largest gap between the feet and the bore's floor.
 *
 *   ALIGNMENTS=path npx vitest run --config vitest.tools.config.ts tools/tunnelWalk.preview.ts
 *
 * Env: SEED (1983), GRES, ALIGNMENTS (a record saved by tools/alignment.preview.ts, SAVE=),
 * TUNNEL (an index instead of the longest), WALK=1 for a walk instead of a run.
 */
import { readFileSync } from 'node:fs';
import { deserialize } from 'node:v8';
import { it } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { MAX_TILE_LEVEL, tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import type { Vec3d } from '../src/core/vec3d';
import { ReferenceController } from '../src/reference/controller';
import { WALKER_INSET } from '../src/reference/walker';
import { dataTileFor, facetSampler } from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { LayeredGround, localFrame, terrainEditsFor } from '../src/world/edits';
import { TileSynthesizer, tileSettlements } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import {
  boreHolds,
  crownHeight,
  tunnelDirection,
  tunnelFloor,
  tunnelInteriors,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RiverIndex } from '../src/world/riverIndex';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { tunnelPath, walkTunnel } from '../tests/helpers/tunnelWalk';
import { previewWorld } from './previewWorld';

const env = process.env;

it('walks the longest tunnel end to end', { timeout: 3_600_000 }, async () => {
  if (!env.ALIGNMENTS) throw new Error('ALIGNMENTS=path (tools/alignment.preview.ts SAVE=)');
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
  const al = deserialize(readFileSync(env.ALIGNMENTS)) as Alignments;
  const records = tunnelRecords(al);
  let index = 0;
  for (let i = 0; i < records.length; i++)
    if (records[i]!.length > records[index]!.length) index = i;
  if (env.TUNNEL) index = Number(env.TUNNEL);
  const t = records[index]!;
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
  const edits = terrainEditsFor({
    radius: R,
    channels: rivers,
    corridors: alignmentCorridors(al, params.seed),
    mouths: mouthTerraform(al),
    bores: boreHolds(records),
    interiors: tunnelInteriors(records, R),
  });
  const opts: MeshOptions = {
    radius: R,
    reliefScale: params.reliefScale,
    mode: 'biome',
    detail: new Noise3(rng(params.seed, 'render-detail')),
    edits,
  };
  // The data tiles under the road through the tunnel, synthesized up front.
  const path = tunnelPath(t);
  const wanted = new Map<string, TileKey>();
  for (const p of path.p) {
    const { east, north } = localFrame(p);
    for (const [e, n] of [
      [0, 0],
      [40, 0],
      [-40, 0],
      [0, 40],
      [0, -40],
    ] as const) {
      const d = p
        .clone()
        .addScaled(east, e / R)
        .addScaled(north, n / R)
        .normalize();
      const k = dataTileFor(tileForDirection(d, MAX_TILE_LEVEL));
      wanted.set(tileKeyString(k), k);
    }
  }
  const t0 = performance.now();
  const keys = [...wanted.values()];
  const tiles = new Map<string, TileData>();
  for (let i = 0; i < keys.length; i += 8) {
    const batch = keys.slice(i, i + 8);
    const out = await synth.generate(batch);
    batch.forEach((k, j) => tiles.set(tileKeyString(k), out[j]!));
  }
  console.log(
    `tunnel ${index} of ${records.length}: bore ${t.length.toFixed(0)} m, link ${t.link}; ` +
      `${keys.length} data tiles in ${((performance.now() - t0) / 1000).toFixed(1)} s`,
  );
  const facets = new Map<string, (d: Readonly<Vec3d>) => number>();
  let missing = 0;
  const surface = (d: Readonly<Vec3d>): number | null => {
    const tk = tileForDirection(d, MAX_TILE_LEVEL);
    const key = tileKeyString(tk);
    let f = facets.get(key);
    if (!f) {
      const data = tiles.get(tileKeyString(dataTileFor(tk)));
      if (!data) {
        missing++;
        return null;
      }
      if (facets.size > 256) facets.clear();
      f = facetSampler(tk, data, opts);
      facets.set(key, f);
    }
    return Math.max(0, f(d));
  };
  // The rock over the crown along the bore (the terrain less the crown, every 5 m): where it is
  // negative the drawn ground dips into the bore (P-036, option 5).
  {
    const crown = crownHeight(t.halfWidth);
    let least = Infinity;
    let leastAt = 0;
    const low: string[] = [];
    let run: [number, number] | null = null;
    for (let s = t.portals[0]; s <= t.portals[1]; s += 5) {
      const cover = (surface(tunnelDirection(t, s)) ?? Infinity) - tunnelFloor(t, s) - crown;
      if (cover < least) [least, leastAt] = [cover, s];
      if (cover < 0) run = run ? [run[0], s] : [s, s];
      else if (run) {
        low.push(`${run[0].toFixed(0)}-${run[1].toFixed(0)}`);
        run = null;
      }
    }
    if (run) low.push(`${run[0].toFixed(0)}-${run[1].toFixed(0)}`);
    console.log(
      `cover over the crown: least ${least.toFixed(1)} m at s ${leastAt.toFixed(0)} m; ` +
        `the ground under the crown at s ${low.join(', ') || 'nowhere'} m`,
    );
  }
  const ground = new LayeredGround(edits.layers, surface, WALKER_INSET);
  const body = new ReferenceController(R, {
    height: (d) => ground.top(d),
    layers: (d, feet, reach) => ground.at(d, feet, reach),
  });
  const latLon = (d: Readonly<Vec3d>) =>
    `${(Math.asin(d.y) / DEG).toFixed(4)}, ${(Math.atan2(d.x, d.z) / DEG).toFixed(4)}`;
  const t1 = performance.now();
  const walk = walkTunnel(body, t, R, { run: env.WALK !== '1' });
  const portal = (end: 0 | 1) =>
    latLon(path.p[path.s.findIndex((s) => s >= t.portals[end])] ?? path.p.at(-1)!);
  console.log(
    [
      `walk: ${walk.through ? 'through' : 'STOPPED'} in ${walk.seconds.toFixed(0)} s of game time ` +
        `(${walk.steps} steps, ${((performance.now() - t1) / 1000).toFixed(1)} s to run), ` +
        `${walk.walked.toFixed(0)} m walked`,
      `entry portal at ${portal(0)} (s ${t.portals[0].toFixed(1)} m): entered at s ${walk.entered.toFixed(1)} m`,
      `exit portal at ${portal(1)} (s ${t.portals[1].toFixed(1)} m): left at s ${walk.left.toFixed(1)} m`,
      `reached s ${walk.reached.toFixed(1)} m of ${t.s.at(-1)!.toFixed(1)} m` +
        (walk.stoppedAt ? `, stopped at ${latLon(walk.stoppedAt)}` : ''),
      `minimum headroom over the feet in the bore: ${walk.minHeadroom.toFixed(2)} m at s ${walk.minHeadroomAt.toFixed(1)} m`,
      `maximum |feet - bore floor| in the bore: ${walk.maxFloorError.toFixed(3)} m at s ${walk.maxFloorErrorAt.toFixed(1)} m`,
      `approaches: entry ${t.approaches[0] ? 'walled cutting' : 'apron'}, exit ${t.approaches[1] ? 'walled cutting' : 'apron'}`,
      `surface queries off the synthesized tiles: ${missing}`,
    ].join('\n'),
  );
  if (!walk.through) throw new Error('the walk did not get through');
});
