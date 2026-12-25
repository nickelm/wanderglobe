import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildWorld, DEFAULT_PLANET_PARAMS } from '@nickelm/wanderglobe/contract';
import { CubeGrid } from '@nickelm/wanderglobe/core';
import { describe, expect, it } from 'vitest';
import { buildSnapshot } from '../src/history/snapshot/build';
import {
  CAVE_KINDS,
  DAM_REACH,
  decodeSnapshot,
  encodeSnapshot,
  NECK_COASTS,
  NECK_WIDTH,
  PLACE_KINDS,
  UNDER_KINDS,
} from '../src/history/snapshot/format';
import type { HistorySnapshot } from '../src/history/snapshot/format';
import * as tables from '../src/history/snapshot/tables';

const committed = join(import.meta.dirname, '../assets/history/snapshot-1983.json');
const engine = join(import.meta.dirname, '../../../packages/wanderglobe/src/world');

/** The strings of `export const <name>: readonly string[] = [...]` in one of the engine's files. */
function stringsOf(file: string, name: string): string[] {
  const source = readFileSync(join(engine, file), 'utf8');
  const start = source.indexOf(`export const ${name}`);
  expect(start, `${name} in ${file}`).toBeGreaterThanOrEqual(0);
  const body = source.slice(source.indexOf('= [', start), source.indexOf('];', start));
  return [...body.matchAll(/'([^']*)'/g)].map((m) => m[1]);
}

/** What holds for any world's snapshot. */
function checkSnapshot(s: Readonly<HistorySnapshot>): void {
  const { regions: r, edges: e, crossings: x, grid } = s;
  expect(r.count).toBeGreaterThan(500);
  for (let c = 0; c < grid.region.length; c++) {
    // Heights are rounded to a meter, so land within half a meter of the sea reads as 0.
    if (grid.height[c] > 0) expect(grid.region[c]).toBeGreaterThanOrEqual(0);
    if (grid.height[c] < 0) expect(grid.region[c]).toBe(-1);
    expect(grid.region[c]).toBeLessThan(r.count);
  }
  for (let i = 0; i < r.count; i++) expect(grid.region[r.seat[i]]).toBe(i);
  for (const links of [e, x])
    for (let k = 0; k < links.count; k++) {
      expect(links.a[k]).toBeLessThan(links.b[k]);
      expect(links.distance[k]).toBeGreaterThan(0);
    }
  for (const name of Object.keys(r) as (keyof typeof r)[]) {
    const values = r[name];
    if (typeof values === 'number') continue;
    expect(
      values.every((v) => Number.isFinite(v)),
      name,
    ).toBe(true);
  }
  expect(new Set(s.places.region).size).toBeGreaterThan(0.95 * r.count);
  expect(Math.max(...s.places.kind)).toBeLessThan(PLACE_KINDS.length);
  // Geography alone: nothing of the engine's settlements or roads (D-1126).
  expect(Object.keys(s)).not.toContain('roads');
  expect(Object.keys(r)).not.toContain('people');
  for (const f of s.features) for (const at of f.regions) expect(at).toBeLessThan(r.count);
  checkSites(s);
}

/** The sites of version 3: places under the ground, caves, necks of land and dams. */
function checkSites(s: Readonly<HistorySnapshot>): void {
  const { regions: r, places: p, caves, necks, dams } = s;
  const under = Array.from(p.kind, (k) => UNDER_KINDS.has(PLACE_KINDS[k]));
  // Those above come first, so that what counts them does not count a place under the ground.
  expect(under.lastIndexOf(false)).toBeLessThan(under.indexOf(true));
  const marshes = (at: number): boolean =>
    ['wetland', 'mangrove', 'ice sheet'].includes(tables.BIOMES[s.grid.biome[at]]);
  const cellOf = nearestCell(s);
  const { neighbors8, centers } = new CubeGrid(s.grid.n);
  const around = (c: number): number[] => [...neighbors8.subarray(c * 8, c * 8 + 8)].filter((x) => x >= 0); // prettier-ignore
  const wide = seaCells(s, around);
  for (let i = 0; i < p.count; i++) {
    expect(p.overhead[i] > 0, `place ${i}`).toBe(under[i]);
    expect(p.deep[i] > 0, `place ${i}`).toBe(under[i]);
    expect(p.bedrock[i]).toBeLessThan(tables.FIRST_COVER);
    expect(p.cave[i]).toBeLessThan(caves.count);
    if (p.cave[i] >= 0) expect(caves.region[p.cave[i]]).toBe(p.region[i]);
    if (!under[i]) continue;
    // Nobody digs in marsh or on a flood plain.
    expect(p.flags[i] & tables.PLACE_RIVER, `place ${i}`).toBe(0);
    expect(marshes(cellOf(p.dir, i, p.region[i])), `place ${i}`).toBe(false);
    if (PLACE_KINDS[p.kind[i]] === 'mountain hall')
      expect(p.overhead[i]).toBeGreaterThanOrEqual(400);
  }
  const share = (of: (typeof PLACE_KINDS)[number]): number =>
    new Set(p.region.filter((_, i) => PLACE_KINDS[p.kind[i]] === of)).size / r.count;
  expect(share('mountain hall')).toBeGreaterThan(0.02);
  expect(share('mountain hall')).toBeLessThan(0.35);
  expect(share('low hill')).toBeGreaterThan(0.3);

  expect(caves.count).toBeGreaterThan(40);
  expect(caves.count).toBeLessThan(600);
  for (let i = 0; i < caves.count; i++) {
    expect(caves.kind[i]).toBeLessThan(CAVE_KINDS.length);
    expect(caves.length[i]).toBeGreaterThan(0);
    expect(caves.levels[i]).toBeGreaterThan(0);
    const sea = CAVE_KINDS[caves.kind[i]] === 'sea cave';
    if (!sea) continue;
    // On the shore of a sea, never of a pond, and in rock that is not buried in loose ground.
    const at = cellOf(caves.dir, i, caves.region[i]);
    expect(around(at).some((c) => wide.has(c)), `sea cave ${i}`).toBe(true); // prettier-ignore
    expect(caves.rock[i]).toBeLessThan(tables.FIRST_COVER);
  }

  for (let i = 0; i < necks.count; i++) {
    expect(necks.regions[i * NECK_WIDTH]).toBeGreaterThanOrEqual(0);
    expect(necks.length[i]).toBeLessThan(40e3);
    expect(necks.top[i]).toBeLessThan(120);
    if (necks.detour[i] >= 0) expect(necks.detour[i]).toBeGreaterThan(200e3);
    // Its two shores lie apart, as far as its line is long or nearer, and each by a sea.
    const [from, to] = [necks.from, necks.to].map((x) => x.subarray(i * 3, i * 3 + 3));
    const apart = s.source.radius * Math.hypot(from[0] - to[0], from[1] - to[1], from[2] - to[2]);
    expect(apart, `neck ${i}`).toBeGreaterThan(4e3);
    expect(apart, `neck ${i}`).toBeLessThan(necks.length[i] * 1.001);
    // Each mouth looks out on some coast, the nearest first.
    for (const [coasts, ways] of [
      [necks.fromCoasts, necks.fromDistance],
      [necks.toCoasts, necks.toDistance],
    ] as const) {
      const at = i * NECK_COASTS;
      const n = [...coasts.subarray(at, at + NECK_COASTS)].filter((c) => c >= 0).length;
      for (let k = 1; k < n; k++) expect(ways[at + k]).toBeGreaterThanOrEqual(ways[at + k - 1]);
      for (let k = 0; k < n; k++) expect(r.coast[coasts[at + k]]).toBeGreaterThan(0);
    }
  }

  expect(dams.count).toBeGreaterThan(5);
  for (let i = 0; i < dams.count; i++) {
    expect(dams.height[i]).toBeGreaterThanOrEqual(10);
    expect(dams.height[i]).toBeLessThanOrEqual(60);
    expect(dams.above[i * DAM_REACH]).toBe(dams.region[i]);
    expect(dams.below[i * DAM_REACH]).toBe(dams.region[i]);
    // High ground on both banks: two neighbors well over the river that face each other across it.
    const at = cellOf(dams.dir, i, dams.region[i]);
    const over = around(at).filter((c) => s.grid.height[c] - s.grid.height[at] >= 8);
    const across = over.some((a) =>
      over.some((b) => Math.hypot(...[0, 1, 2].map((k) => centers[a * 3 + k] - centers[b * 3 + k])) * s.source.radius > 5e3),
    ); // prettier-ignore
    expect(across, `dam ${i}`).toBe(true);
  }
  // How far the water stands follows from the fall of each river, and is no fallback of the grid.
  expect(Math.min(...dams.water)).toBeGreaterThan(0);
  expect(Math.max(...dams.water)).toBeLessThan(80e3);
  expect(new Set(Array.from(dams.water, (x) => Math.round(x))).size).toBeGreaterThan(
    0.8 * dams.count,
  );
}

/** The sea cells of waters of at least 400 cells. */
function seaCells(s: Readonly<HistorySnapshot>, around: (c: number) => number[]): Set<number> {
  const out = new Set<number>();
  const seen = new Uint8Array(s.grid.region.length);
  for (let c = 0; c < seen.length; c++) {
    if (s.grid.region[c] >= 0 || seen[c]) continue;
    const water = [c];
    seen[c] = 1;
    for (let k = 0; k < water.length; k++)
      for (const nb of around(water[k]))
        if (s.grid.region[nb] < 0 && !seen[nb]) {
          seen[nb] = 1;
          water.push(nb);
        }
    if (water.length >= 400) water.forEach((x) => out.add(x));
  }
  return out;
}

/** The cell of the grid a direction of a table lies in, by its region's cells. */
function nearestCell(
  s: Readonly<HistorySnapshot>,
): (dirs: Float32Array, i: number, region: number) => number {
  const { centers } = new CubeGrid(s.grid.n);
  const cells = new Map<number, number[]>();
  s.grid.region.forEach((q, c) => {
    const list = cells.get(q);
    if (list) list.push(c);
    else cells.set(q, [c]);
  });
  return (dirs, i, region) => {
    let best = -1;
    let most = -2;
    for (const c of cells.get(region)!) {
      const dot =
        centers[c * 3] * dirs[i * 3] +
        centers[c * 3 + 1] * dirs[i * 3 + 1] +
        centers[c * 3 + 2] * dirs[i * 3 + 2];
      if (dot > most) [best, most] = [c, dot];
    }
    return best;
  };
}

describe('the snapshot of the world', () => {
  it('names the engine’s codes as the engine does', () => {
    expect(tables.BIOMES).toEqual(stringsOf('biomes.ts', 'BIOME_NAMES'));
    expect(tables.ROCKS).toEqual(stringsOf('geology/rocks.ts', 'ROCK_KIND_NAMES'));
    expect(tables.PROVINCES).toEqual(stringsOf('provinces.ts', 'PROVINCE_NAMES'));
    expect(tables.FEATURES).toEqual(stringsOf('graph/graph.ts', 'FEATURE_KIND_NAMES'));
    expect(tables.WONDERS).toEqual(stringsOf('graph/graph.ts', 'WONDER_KIND_NAMES'));
  });

  it('reads the committed file of seed 1983', () => {
    const s = decodeSnapshot(readFileSync(committed, 'utf8'));
    expect(s.source.seed).toBe('1983');
    checkSnapshot(s);
  });

  it('refuses a changed file and an unknown version', () => {
    const text = readFileSync(committed, 'utf8');
    expect(() => decodeSnapshot(text.replace('"seed":"1983"', '"seed":"1984"'))).toThrow(/digest/);
    expect(() => decodeSnapshot(text.replace('"version":3', '"version":4'))).toThrow(/version/i);
  });

  it('builds on another world, the same each time', () => {
    const world = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 4 });
    const a = buildSnapshot(world);
    checkSnapshot(a);
    expect(buildSnapshot(world).digest).toBe(a.digest);
    expect(decodeSnapshot(encodeSnapshot(a)).digest).toBe(a.digest);
  });
});
