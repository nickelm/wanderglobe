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
 * probed per kind, 600), RADIUS (the field's radius, m: 1500), OPEN (the most global forest at a
 * probed cell, 25), CANDIDATES (6).
 *
 * Kinds: `swarm`, the most drumlins of 3 m or more within RADIUS of a point; `kettles`, the most
 * kettle ponds and kames there; both on open ground (the global forest at most OPEN) outside the
 * tundra, the ice sheet and the alpine belt (so a warmer render shows the ground), of the
 * CANDIDATES best checked in the tiles for the most forms or samples under water times the share
 * of open ground. Views: `walk` (the eye) 250 m from the field's center on its lower side, facing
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
import { bearing } from '../src/dev/bench/path';
import { Biome } from '../src/world/biomes';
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
  const { world, global } = await previewWorld(gpu, params, COARSE_RESOLUTION, gres, built.graph);
  const synth = interestSynth(global, built, params, world);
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
  // Open ground, so the forms are not under the canopy: the global forest at most OPEN.
  const open = Number(env.OPEN ?? 25);
  // Ground that thaws, so a warmer render shows it and the ponds' water: not the tundra, the ice
  // sheet or the alpine belt.
  const cold = new Set<number>([Biome.Tundra, Biome.IceSheet, Biome.Alpine]);
  type Probe = { center: Vec3d; count: number };
  const best = (bit: number, score: (d: Vec3d) => number): Probe[] => {
    const cells: number[] = [];
    for (let c = 0; c < 6 * n * n; c++)
      if (
        ((gates[c * 2 + 1]! >>> 24) & bit) !== 0 &&
        global.height[c]! > 10 &&
        global.finish.forest[c]! <= open &&
        !cold.has(global.finish.biome[c]!)
      )
        cells.push(c);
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
    let all = 0;
    let clear = 0;
    let lowest = { h: Infinity, d: center };
    for (let t = 0; t < ks.length; t++)
      for (let y = 0; y < TILE_TEXELS; y++)
        for (let x = 0; x < TILE_TEXELS; x++) {
          const d = tileSampleDirection(ks[t]!, x, y);
          if (d.dot(center) < Math.cos(radius / R)) continue;
          const i = tileSampleIndex(x, y);
          const h = tiles[t]!.height[i]!;
          if (tiles[t]!.lake[i]! > h) wet++;
          all++;
          if (tiles[t]!.material[i]! >>> 24 < 64) clear++;
          if (h < lowest.h) lowest = { h, d };
        }
    return { wet, open: clear / Math.max(1, all), lowest: lowest.d };
  };
  const views: unknown[] = [];
  const ll = (d: Vec3d) => ({ lat: Math.asin(d.y), lon: Math.atan2(d.x, d.z) });
  const lay = (kind: string, center: Vec3d, low: Vec3d, note: string) => {
    // The eye on the field's lower side, facing across it; the air 1.6 km back along that line.
    let heading = bearing(low, center);
    if (low.dot(center) > Math.cos(100 / R)) heading = 0;
    // The eye 250 m out, or further round and out where a settlement (hamlets too) is within
    // 400 m of it, so it stands in the open.
    const pts = built.graph.settlements.points;
    const clearOf = (p: Vec3d) => {
      for (let i = 0; i < pts.length; i += 3)
        if (p.x * pts[i]! + p.y * pts[i + 1]! + p.z * pts[i + 2]! > Math.cos(400 / R)) return false;
      return true;
    };
    let eye = offsetPoint(center, heading, -250, 0, R);
    search: for (const back of [250, 400, 600])
      for (let k = 0; k < 12; k++) {
        const hd = heading + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 6);
        const p = offsetPoint(center, hd, -back, 0, R);
        if (clearOf(p)) {
          eye = p;
          break search;
        }
      }
    const eyeHeading = bearing(eye, center);
    const air = offsetPoint(center, heading, -1600, 0, R);
    const high = offsetPoint(center, heading, -4500, 0, R);
    views.push({
      seed: seedName,
      kind,
      note,
      walk: { ...ll(eye), heading: eyeHeading, pitch: -1 * (Math.PI / 180), height: 1.7 },
      high: { ...ll(high), heading, pitch: -Math.atan2(2000, 4500), ground: 2000 },
      oblique: { ...ll(air), heading, pitch: -Math.atan2(300, 1600), ground: 300 },
    });
  };

  const drumlins = best(
    1,
    (c) => stamps.near(c, radius).filter((r) => r.kind === LandformKind.Drumlin).length,
  );
  // Of the CANDIDATES best, the most drumlins on the most open ground in the tiles.
  let swarm = {
    center: drumlins[0]!.center,
    count: 0,
    score: -1,
    open: 0,
    low: drumlins[0]!.center,
  };
  for (const k of drumlins.slice(0, Number(env.CANDIDATES ?? 6))) {
    const center = centroid(k.center, [LandformKind.Drumlin]);
    const t = await inTiles(center);
    console.log(`swarm candidate: ${k.count} drumlins, ${(100 * t.open).toFixed(0)}% open`);
    if (k.count * t.open > swarm.score)
      swarm = { center, count: k.count, score: k.count * t.open, open: t.open, low: t.lowest };
  }
  lay(
    'swarm',
    swarm.center,
    swarm.low,
    `${swarm.count} drumlins within ${radius} m, ${(100 * swarm.open).toFixed(0)}% open`,
  );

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
    wet: 0,
    open: 0,
    score: -1,
    low: kettles[0]!.center,
  };
  for (const k of kettles.slice(0, Number(env.CANDIDATES ?? 6))) {
    const center = centroid(k.center, [LandformKind.Kettle, LandformKind.Kame]);
    const t = await inTiles(center);
    console.log(
      `kettle field candidate: ${k.count} kettles and kames, ${t.wet} samples under water, ${(100 * t.open).toFixed(0)}% open`,
    );
    if (t.wet * t.open > field.score)
      field = {
        center,
        count: k.count,
        wet: t.wet,
        open: t.open,
        score: t.wet * t.open,
        low: t.lowest,
      };
  }
  lay(
    'kettles',
    field.center,
    field.low,
    `${field.count} kettles and kames, ${field.wet} samples under water, ${(100 * field.open).toFixed(0)}% open`,
  );
  synth.dispose();
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(views, null, 2));
  console.log(`wrote ${out}`);
}, 3_600_000);
