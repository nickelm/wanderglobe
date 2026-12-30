/**
 * Lays a host's sites (P-079) on a world's own ground, headless: where each came to stand, what
 * was refused and why, what it cost, and whether it comes out the same when everything else was
 * laid before it.
 *
 *   GIVEN=<file> ALIGNMENTS=<record> SITES=<module> npx vitest run --config vitest.tools.config.ts tools/sites.preview.ts
 *
 * SITES is a module that exports `sites` (`Site[]`). Env: SEED (1983), KEYS (sites by key), or LIMIT (24) of
 * them evenly out of the list, PART=k/n a share of those. Writes `tools/out/sites-<seed>.json`.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { expect, it } from 'vitest';
import { tileKeyString } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { fineReliefOf } from '../src/world/fineRelief';
import type { TileData } from '../src/world/gpu/tileSynth';
import type { Alignments } from '../src/world/networks/alignments';
import { tunnelRecords } from '../src/world/networks/tunnels';
import { siteGround, siteTiles } from '../src/world/sites/site';
import type { LaidSite, Site } from '../src/world/sites/site';
import { readSites, townsOf } from './hostSites';
import { walkabilityWorld } from './walkabilityWorld';

const env = process.env;
const SEED = env.SEED ?? '1983';
const OUT = join(import.meta.dirname, 'out');

it('lays the sites', async () => {
  const sites = await readSites(env.SITES!);
  const w = await walkabilityWorld(SEED, { kept: true });
  const { params, built } = w;
  const R = params.radius;
  const al = deserialize(readFileSync(env.ALIGNMENTS!)) as Alignments;
  const { edits, synth } = await w.whole(al);
  const s = built.graph.settlements;
  const towns = townsOf(s);
  const fineRelief = fineReliefOf({
    seed: params.seed,
    radius: R,
    geology: synth.geology,
    maps: built.world.maps,
    mapsN: built.world.info.resolution,
    settlements: s,
    tunnels: tunnelRecords(al),
  });
  const keys = env.KEYS?.split(',');
  const limit = Number(env.LIMIT ?? 24);
  const [part, parts] = (env.PART ?? '1/1').split('/').map(Number) as [number, number];
  const step = Math.max(1, sites.length / limit);
  const chosen = (
    keys
      ? sites.filter((x) => keys.includes(x.key))
      : sites.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step))
  ).filter((_, i) => i % parts === part - 1);

  const lay = async (
    site: Site,
  ): Promise<{ got: LaidSite | string; ms: number; steps: number; worst: number }> => {
    const data = new Map<string, TileData>();
    for (const t of await w.tiles(siteTiles(site, R))) data.set(tileKeyString(t.key), t);
    const t0 = performance.now();
    const ground = siteGround(
      {
        radius: R,
        seed: params.seed,
        edits,
        fineRelief,
        tile: (k) => data.get(tileKeyString(k)),
        towns: (at, reach) => towns.filter((t) => at.distanceTo(t.dir) * R < reach + t.radius),
      },
      site,
    );
    const run = site.lay(ground);
    // The longest piece the world view would have to do in one frame, the reading of the roads included.
    let worst = performance.now() - t0;
    for (let steps = 1; ; steps++) {
      const t = performance.now();
      const n = run.next();
      worst = Math.max(worst, performance.now() - t);
      if (n.done) return { got: n.value, ms: performance.now() - t0, steps, worst };
    }
  };

  const rows = [];
  const first = new Map<string, LaidSite | string>();
  for (const site of chosen) {
    const { got, ms, steps, worst } = await lay(site);
    first.set(site.key, got);
    if (typeof got !== 'string' && got.operators.length > 0)
      edits!.adoptSite(site.key, got.operators);
    const at = typeof got === 'string' ? site.at : got.dir;
    const [lat, lon] = [Math.asin(at[1]) / DEG, Math.atan2(at[0], at[2]) / DEG];
    const moved = new Vec3d(...at).distanceTo(new Vec3d(...site.at)) * R;
    rows.push({
      key: site.key,
      lat,
      lon,
      moved: Math.round(moved),
      ...(typeof got === 'string'
        ? { refused: got }
        : { radius: got.radius, operators: got.operators.length, stones: got.stones.length }),
      ms: Math.round(ms),
      steps,
      worst: Number(worst.toFixed(1)),
    });
    console.log(JSON.stringify(rows.at(-1)));
  }
  // Again, from the last to the first, on the ground that now holds them all.
  for (const site of [...chosen].reverse().slice(0, 8))
    expect((await lay(site)).got, site.key).toEqual(first.get(site.key));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, `sites-${SEED}${env.PART ? `-${part}` : ''}.json`),
    JSON.stringify(rows, null, 1),
  );
  const laid = rows.filter((r) => !('refused' in r));
  console.log(
    `${laid.length} of ${rows.length} laid; moved ${Math.max(...laid.map((r) => r.moved))} m at most; ` +
      `${Math.round(rows.reduce((a, r) => a + r.ms, 0) / rows.length)} ms each`,
  );
}, 1_800_000);
