/**
 * Keeps what the parchment map (WP-2.295) reads of a world round some places, so that the map can be
 * drawn again and again without a GPU (`parchment.preview.ts`):
 *
 *   SEED=1983 GIVEN=<file> ALIGNMENTS=<record> PLACES="freksolm:51.323315,113.841673;docrof:#31" \
 *     npx vitest run --config vitest.tools.config.ts tools/parchmentKeep.preview.ts
 *
 * A place is `name:lat,lon` or `name:#settlement`. Per place `tools/out/parchment/kept/<name>.v8`
 * holds the finest data tiles within `REACH` m (4300), the rivers' and streams' segments on them and
 * the plans of the settlements there; `world.v8` the graph and the coarse maps the fields read.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { serialize } from 'node:v8';
import { it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { CityCore } from '../src/workers/cityCore';
import { localFrame } from '../src/world/edits/frame';
import { MAX_BAKED_LEVEL } from '../src/world/gpu/tileSynth';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { WaterIndex } from '../src/world/water/waterIndex';
import { EXTRA_FIELDS } from '../src/world/water/types';
import { testGpu } from '../tests/gpu/device';
import { loadTiles, readSite, siteWorld } from './grownSites';
import type { KeptPlace, KeptWorld } from './parchmentKept';

const OUT = process.env.OUT ?? join(import.meta.dirname, 'out', 'parchment', 'kept');
const REACH = Number(process.env.REACH ?? 4300);

it('keeps the places', { timeout: 3_600_000 }, async () => {
  const gpu = await testGpu();
  if (!gpu) throw new Error('No WebGPU adapter (Dawn) available');
  mkdirSync(OUT, { recursive: true });
  const w = await siteWorld(gpu, {
    seed: Number(process.env.SEED ?? 1983),
    alignments: process.env.ALIGNMENTS,
  });
  const { graph } = w.built;
  const { maps, info } = w.built.world;
  const R = w.params.radius;
  const world: KeptWorld = {
    seed: w.params.seed,
    radius: R,
    graph,
    maps,
    resolution: info.resolution,
  };
  writeFileSync(join(OUT, 'world.v8'), serialize(world));
  const core = new CityCore();
  core.handle({
    type: 'init',
    seed: w.params.seed,
    fieldSeed: 0,
    radius: R,
    height: w.global.height,
    lake: w.global.finish.drainage.lakeDepth,
    n: w.global.n,
  } as Parameters<CityCore['handle']>[0]);
  const s = graph.settlements;
  for (const part of (process.env.PLACES ?? '').split(';').filter(Boolean)) {
    const [name, where] = part.split(':') as [string, string];
    const center = new Vec3d();
    if (where.startsWith('#')) {
      const i = Number(where.slice(1));
      center.set(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
    } else {
      const [lat, lon] = where.split(',').map(Number) as [number, number];
      center.copy(latLonToDirection(lat * DEG, lon * DEG));
    }
    const { east, north } = localFrame(center);
    const keys = new Map<string, TileKey>();
    for (let y = -4; y <= 4; y++)
      for (let x = -4; x <= 4; x++) {
        const d = center
          .clone()
          .addScaled(east, (x * REACH) / 4 / R)
          .addScaled(north, (y * REACH) / 4 / R)
          .normalize();
        const k = tileForDirection(d, MAX_BAKED_LEVEL);
        keys.set(tileKeyString(k), k);
      }
    await loadTiles(w, [...keys.values()]);
    const index = w.index;
    const source = index instanceof WaterIndex ? index.source : null;
    const ids = new Set<number>();
    for (const k of keys.values())
      for (const id of source ? source.forTile(k, 0) : index.forTile(k, 0, R)) ids.add(id);
    const segments = source ? source.segments : index.segments;
    const rivers = new Float64Array(ids.size * RIVER_SEGMENT_FIELDS);
    const extra = source ? new Float32Array(ids.size * EXTRA_FIELDS) : null;
    [...ids].forEach((id, i) => {
      rivers.set(
        segments.data.subarray(id * RIVER_SEGMENT_FIELDS, (id + 1) * RIVER_SEGMENT_FIELDS),
        i * RIVER_SEGMENT_FIELDS,
      );
      extra?.set(
        source!.extra.subarray(id * EXTRA_FIELDS, (id + 1) * EXTRA_FIELDS),
        i * EXTRA_FIELDS,
      );
    });
    const plans: KeptPlace['plans'] = [];
    const at = new Vec3d();
    for (let i = 0; i < s.names.length; i++) {
      at.set(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
      if (at.distanceTo(center) * R > REACH + 400) continue;
      const site = await readSite(w, i, true);
      const { ground, ...input } = site.input;
      void ground;
      const { reply } = core.handle({
        type: 'plan',
        id: i,
        input,
        patch: site.patch,
      } as Parameters<CityCore['handle']>[0]);
      if (reply?.type === 'plan') plans.push({ settlement: i, plan: reply.plan });
      else console.log(`${s.names[i]}: ${JSON.stringify(reply)}`);
    }
    const kept: KeptPlace = {
      name,
      center: [center.x, center.y, center.z],
      tiles: [...keys.keys()].map((k) => w.tiles.get(k)!),
      rivers,
      extra,
      plans,
    };
    writeFileSync(join(OUT, `${name}.v8`), serialize(kept));
    console.log(
      `${name}: ${kept.tiles.length} tiles, ${ids.size} river segments, plans of ` +
        plans.map((p) => s.names[p.settlement]).join(', '),
    );
  }
  if (gpu.errors.length > 0) throw new Error(gpu.errors.join('\n'));
});
