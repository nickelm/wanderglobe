/**
 * Lays a host's sites (P-079) on a world's own ground, headless: where each came to stand, what
 * was refused and why, what it cost, and whether it comes out the same when everything else was
 * laid before it.
 *
 *   GIVEN=<file> ALIGNMENTS=<record> SITES=<module> npx vitest run --config vitest.tools.config.ts tools/sites.preview.ts
 *
 * SITES is a module that exports `sites` (`Site[]`). Env: SEED (1983), KEYS (sites by key), or LIMIT (24) of
 * them evenly out of the list, PART=k/n a share of those, or AT=lat,lon;… (degrees) with RANGE (50 m)
 * the sites of the module's `field` near those places, after the ruins they keep clear of. Writes `tools/out/sites-<seed>.json`, and
 * with SHOTS=<file> views of each for the render preview (`BIOME_SHOTS=`): from outside, from its
 * middle, from 8 m before its tallest wall, and of its largest floor, its pool, its graves and a wall
 * that kept its height, where it has them.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize } from 'node:v8';
import { expect, it } from 'vitest';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import type { Alignments } from '../src/world/networks/alignments';
import type { LaidSite, Site, SiteStone } from '../src/world/sites/site';
import { siteLayerOf } from './hostOldWays';
import { readField, readMore, readSites, townsOf } from './hostSites';
import { walkabilityWorld } from './walkabilityWorld';

const env = process.env;
const SEED = env.SEED ?? '1983';
const OUT = join(import.meta.dirname, 'out');

/** Two views of a laid site, in its hemisphere's summer. */
function viewsOf(key: string, { dir, radius, stones }: LaidSite, R: number): object[] {
  const view = (
    name: string,
    at: Vec3d,
    back: number,
    heading: number,
    ground: number,
    pitch = -0.06,
  ) => {
    const lat = Math.asin(at.y) - (back * Math.cos(heading)) / R;
    const lon = Math.atan2(at.x, at.z) - (back * Math.sin(heading)) / (R * Math.cos(lat));
    const pose = { lat, lon, ground, heading, pitch, fov: 0.87 };
    const day = lat > 0 ? 200 : 20;
    return { id: `${key}-${name}`, day, localHours: 15, weather: 'fair', pose };
  };
  const tall = stones.reduce((a, b) => (b.size[2] > a.size[2] ? b : a));
  const at = (s: SiteStone): Vec3d => new Vec3d(...s.dir);
  const floors = stones.filter((s) => s.shape === 'floor');
  const floor = floors.sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]).slice(0, 1);
  const pool = stones.filter((s) => s.shape === 'basin');
  const even = stones.filter((s) => s.even).slice(1, 2);
  const graves = stones.filter((s) => s.what === 'grave');
  const grave = graves.slice(graves.length / 2, graves.length / 2 + 1);
  return [
    ...grave.map((s) => view('graves', at(s), 12, s.heading + 0.5, 3, -0.16)),
    ...floor.map((s) => view('floor', at(s), 0.5 * s.size[0] + 3, s.heading, 2.4, -0.08)),
    ...pool.map((s) => view('pool', at(s), 8, s.heading + 0.6, 2.8, -0.3)),
    ...even.map((s) => view('cover', at(s), 9, s.heading + Math.PI / 2 - 0.4, 1.8)),
    view('middle', new Vec3d(...dir), 0.55 * radius, 0.8, 1.8),
    view('whole', new Vec3d(...dir), 1.25 * radius, 0, 7),
    view('wall', new Vec3d(...tall.dir), 8, tall.heading + Math.PI / 2 - 0.5, 1.8),
  ];
}

/** Without the sites it names, which hold functions. */
const plainly = (got: LaidSite | string) =>
  typeof got === 'string' ? got : { ...got, more: got.more?.map((x) => x.key) };

it('lays the sites', async () => {
  const w = await walkabilityWorld(SEED, { kept: true });
  const R = w.params.radius;
  const al = deserialize(readFileSync(env.ALIGNMENTS!)) as Alignments;
  const walked = await w.whole(al);
  const { edits } = walked;
  const lay = siteLayerOf(w, al, walked);
  const first = new Map<string, LaidSite | string>();
  const sites = [
    ...(await readSites(env.SITES!)),
    ...(await readMore(
      env.SITES!,
      townsOf(w.built.graph.settlements),
      (key) => first.get(key) ?? null,
    )),
  ];
  const keys = env.KEYS?.split(',');
  const limit = Number(env.LIMIT ?? 24);
  const [part, parts] = (env.PART ?? '1/1').split('/').map(Number) as [number, number];
  const step = Math.max(1, sites.length / limit);
  const field = env.AT ? await readField(env.SITES!, (key) => first.get(key) ?? null) : null;
  const passing = (env.AT ?? '').split(';').flatMap((at) => {
    const [lat, lon] = at.split(',').map((x) => Number(x) * DEG) as [number, number];
    const d = new Vec3d(
      Math.cos(lat) * Math.sin(lon),
      Math.sin(lat),
      Math.cos(lat) * Math.cos(lon),
    );
    return field?.near(d, Number(env.RANGE ?? 50)) ?? [];
  });
  const before = new Set(passing.flatMap((x) => x.after ?? []));
  const chosen = (
    field
      ? [...sites.filter((x) => before.has(x.key)), ...new Set(passing)]
      : keys
        ? sites.filter((x) => keys.includes(x.key))
        : sites.filter((_, i) => Math.floor(i / step) !== Math.floor((i - 1) / step))
  ).filter((_, i) => i % parts === part - 1);

  const rows = [];
  const shots: object[] = [];
  // What a site names besides (`LaidSite.more`) is laid after it.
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
    if (typeof got !== 'string') chosen.push(...((got.more as Site[] | undefined) ?? []));
    if (typeof got !== 'string' && got.stones.length > 0) shots.push(...viewsOf(site.key, got, R));
  }
  // Again, from the last to the first, on the ground that now holds them all.
  for (const site of [...chosen].reverse().slice(0, 8))
    expect(plainly((await lay(site)).got), site.key).toEqual(plainly(first.get(site.key)!));
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, `sites-${SEED}${env.PART ? `-${part}` : ''}.json`),
    JSON.stringify(rows, null, 1),
  );
  if (env.SHOTS) writeFileSync(env.SHOTS, JSON.stringify({ seed: SEED, shots }));
  const laid = rows.filter((r) => !('refused' in r));
  console.log(
    `${laid.length} of ${rows.length} laid; moved ${Math.max(...laid.map((r) => r.moved))} m at most; ` +
      `${Math.round(rows.reduce((a, r) => a + r.ms, 0) / rows.length)} ms each`,
  );
}, 1_800_000);
