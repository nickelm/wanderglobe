/**
 * The landform stamps' views (WP-2.63, P-039 section 3): finds a drumlin swarm and a kame-and-
 * kettle field on a seed from the stamps' records (src/world/graph/landforms.ts), checks them
 * in the level-6 tiles (the swarm's rises standing, the field's ponds holding water), and lays
 * out their views in the lowland views' format for `VIEWS=lowlands` in tools/render.preview.ts
 * (`LOWLANDS=<file> LOWLAND_SHOTS=eye,air`: the chase camera's eye, 2.7 m, and 300 m over the
 * ground, both in a low sun from the side).
 *
 *   npx vitest run --config vitest.tools.config.ts tools/stampViews.preview.ts
 *
 * Env: SEED (1983), GRES (the app's default), OUT (tools/out/wp263/stamp-views.json; written
 * only when it does not exist yet, so before and after frames keep their poses), PROBES (cells
 * probed per kind, 600), RADIUS (the field's radius, m: 1500).
 *
 * Kinds: `swarm`, the most drumlins of 3 m or more within RADIUS of a point; `kettles`, the most
 * kettle ponds and kames there, of the CANDIDATES best checked in the tiles for the most samples
 * under water. Views: `walk` (the eye) 250 m from the field's center on its lower side, facing
 * across it; `oblique` (the air) 1.6 km back at 300 m, looking down at the center; `high` 4.5 km
 * back at 2 km.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { rng } from '../src/core/rng';
import {
  tileForDirection,
  tileSampleDirection,
  tileSampleIndex,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { bearing } from '../src/app/bench/path';
import { COARSE_RESOLUTION } from '../src/world/coarsePass';
import { offsetPoint } from '../src/world/edits/frame';
import { LandformKind, LandformStamps } from '../src/world/graph/landforms';
import { DEFAULT_GLOBAL_RESOLUTION, DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { testGpu } from '../tests/gpu/device';
import { interestSynth } from './interestTiles';
import { previewWorld } from './previewWorld';

const env = process.env;

it('lays out the landform stamps views', async () => {
  const gpu = await testGpu();
  if (!gpu) return;
  const seedName = env.SEED ?? '1983';
  const out = env.OUT ?? join(import.meta.dirname, 'out', 'wp263', 'stamp-views.json');
  if (existsSync(out)) {
    console.log(`${out} exists: its poses are kept.`);
    return;
  }
  const built = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: seedName });
  const params = { ...DEFAULT_PLANET_PARAMS, seed: built.seed };
  const R = params.radius;
  const gres = Number(env.GRES ?? DEFAULT_GLOBAL_RESOLUTION);
  const { global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres);
  const synth = interestSynth(global, built, params);
  const gates = synth.stampGates;
  if (!gates) throw new Error('the tile tuning draws no stamps');
  const n = global.n;
  const stamps = new LandformStamps(
    params.seed,
    {
      n,
      radius: R,
      biome: global.finish.biome,
      height: global.height,
      treeline: global.finish.treeline,
      lakeDepth: global.finish.drainage.lakeDepth,
    },
    undefined,
    gates,
  );
  const radius = Number(env.RADIUS ?? 1500);
  const probes = Number(env.PROBES ?? 600);
  const dirOf = (c: number) =>
    cubeFaceUvToDirection(
      Math.floor(c / (n * n)) as CubeFace,
      ((c % n) + 0.5) / n,
      ((Math.floor(c / n) % n) + 0.5) / n,
    );
  const pick = rng(params.seed, 'stamp-views');
  type Probe = { center: Vec3d; count: number };
  const best = (bit: number, score: (d: Vec3d) => number): Probe[] => {
    const cells: number[] = [];
    for (let c = 0; c < 6 * n * n; c++)
      if (((gates[c * 2 + 1]! >>> 24) & bit) !== 0 && global.height[c]! > 10) cells.push(c);
    const found: Probe[] = [];
    for (let k = 0; k < Math.min(probes, cells.length); k++) {
      const center = dirOf(cells[Math.floor(pick.nextFloat() * cells.length)]!);
      found.push({ center, count: score(center) });
    }
    return found.sort((a, b) => b.count - a.count);
  };
  // The field's center: the records' mean position, so the views frame the forms, not a cell.
  const centroid = (center: Vec3d, kinds: LandformKind[]) => {
    const recs = stamps.near(center, radius).filter((r) => kinds.includes(r.kind));
    const m = new Vec3d();
    for (const r of recs) m.add(new Vec3d(...r.point));
    return recs.length ? m.normalize() : center;
  };
  // Samples under water and rise over the global grid within the field, from its level-6 tiles.
  const inTiles = async (center: Vec3d) => {
    const keys = new Map<string, TileKey>();
    for (const [a, b] of [
      [0, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const k = tileForDirection(offsetPoint(center, 0, a * radius, b * radius, R), 6);
      keys.set(`${k.face}/${k.x}/${k.y}`, k);
    }
    const ks = [...keys.values()];
    const tiles = await synth.generate(ks);
    let wet = 0;
    let lowest = { h: Infinity, d: center };
    for (let t = 0; t < ks.length; t++)
      for (let y = 0; y < TILE_TEXELS; y++)
        for (let x = 0; x < TILE_TEXELS; x++) {
          const d = tileSampleDirection(ks[t]!, x, y);
          if (d.dot(center) < Math.cos(radius / R)) continue;
          const i = tileSampleIndex(x, y);
          const h = tiles[t]!.height[i]!;
          if (tiles[t]!.lake[i]! > h) wet++;
          if (h < lowest.h) lowest = { h, d };
        }
    return { wet, lowest: lowest.d };
  };
  const views: unknown[] = [];
  const ll = (d: Vec3d) => ({ lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) });
  const lay = (kind: string, center: Vec3d, low: Vec3d, note: string) => {
    // The eye on the field's lower side, facing across it; the air 1.6 km back along that line.
    let heading = bearing(low, center);
    if (low.dot(center) > Math.cos(100 / R)) heading = 0;
    const eye = offsetPoint(center, heading, -250, 0, R);
    const air = offsetPoint(center, heading, -1600, 0, R);
    const high = offsetPoint(center, heading, -4500, 0, R);
    views.push({
      seed: seedName,
      kind,
      note,
      walk: { ...ll(eye), heading, pitch: -1 * (Math.PI / 180), height: 1.7 },
      high: { ...ll(high), heading, pitch: -Math.atan2(2000, 4500), ground: 2000 },
      oblique: { ...ll(air), heading, pitch: -Math.atan2(300, 1600), ground: 300 },
    });
  };

  const drumlins = best(
    1,
    (c) => stamps.near(c, radius).filter((r) => r.kind === LandformKind.Drumlin).length,
  );
  const swarm = drumlins[0]!;
  const swarmCenter = centroid(swarm.center, [LandformKind.Drumlin]);
  const swarmTiles = await inTiles(swarmCenter);
  lay('swarm', swarmCenter, swarmTiles.lowest, `${swarm.count} drumlins within ${radius} m`);
  console.log(`swarm: ${swarm.count} drumlins, ${swarmTiles.wet} samples under water`);

  const kettles = best(
    4,
    (c) =>
      stamps
        .near(c, radius)
        .filter((r) => r.kind === LandformKind.Kettle || r.kind === LandformKind.Kame).length,
  );
  let field = {
    center: kettles[0]!.center,
    count: kettles[0]!.count,
    wet: -1,
    low: kettles[0]!.center,
  };
  for (const k of kettles.slice(0, Number(env.CANDIDATES ?? 6))) {
    const center = centroid(k.center, [LandformKind.Kettle, LandformKind.Kame]);
    const t = await inTiles(center);
    console.log(
      `kettle field candidate: ${k.count} kettles and kames, ${t.wet} samples under water`,
    );
    if (t.wet > field.wet) field = { center, count: k.count, wet: t.wet, low: t.lowest };
  }
  lay(
    'kettles',
    field.center,
    field.low,
    `${field.count} kettles and kames, ${field.wet} samples under water`,
  );
  synth.dispose();
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(views, null, 2));
  console.log(`wrote ${out}`);
}, 3_600_000);
