import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildWorld, DEFAULT_PLANET_PARAMS } from '@nickelm/wanderglobe/contract';
import { describe, expect, it } from 'vitest';
import { buildSnapshot } from '../src/history/snapshot/build';
import { decodeSnapshot, encodeSnapshot, PLACE_KINDS } from '../src/history/snapshot/format';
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
  // Geography alone: nothing of the engine's settlements or roads (D-1118).
  expect(Object.keys(s)).not.toContain('roads');
  expect(Object.keys(r)).not.toContain('people');
  for (const f of s.features) for (const at of f.regions) expect(at).toBeLessThan(r.count);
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
    expect(() => decodeSnapshot(text.replace('"version":2', '"version":3'))).toThrow(/version/i);
  });

  it('builds on another world, the same each time', () => {
    const world = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 4 });
    const a = buildSnapshot(world);
    checkSnapshot(a);
    expect(buildSnapshot(world).digest).toBe(a.digest);
    expect(decodeSnapshot(encodeSnapshot(a)).digest).toBe(a.digest);
  });
});
