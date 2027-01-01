/** The level map (P-089, WP-3.20) on the land of seed 1983, with zones cut from the coarse grid. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { buildWorld, DEFAULT_PLANET_PARAMS, NO_ZONE } from '@nickelm/wanderglobe/contract';
import type { ZoneRecord } from '@nickelm/wanderglobe/contract';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  AreaIndex,
  bandOf,
  checkHaunts,
  checkLevels,
  Haunts,
  HAUNTS,
  levelMap,
  LEVELS,
  pointAt,
} from '../src/game/director';
import { foeKind } from '../src/game/foes';
import type { DirectorWorld, LevelMap } from '../src/game/director';
import { homesOf, marksOf, NO_HOME, simulateHistory, worldGiven } from '../src/history';
import type { Homes } from '../src/history';
import { buildSnapshot } from '../src/history/snapshot/build';

let world: DirectorWorld;
let map: LevelMap;

beforeAll(() => {
  let homes!: Homes;
  let sights!: DirectorWorld['sights'];
  const built = buildWorld(DEFAULT_PLANET_PARAMS, {
    given: (land) => {
      const snapshot = buildSnapshot(land);
      const record = simulateHistory(snapshot);
      homes = homesOf(record, snapshot);
      sights = marksOf(record, snapshot).map(({ dir, name, kind }) => ({ dir, name, kind }));
      return worldGiven(record, snapshot);
    },
  });
  // The engine's zones come from the finished ground, which wants a GPU: squares of the coarse land do here.
  const { grid, height } = built.build.ctx;
  const ids = new Map<number, number>();
  const records: ZoneRecord[] = [];
  const zone = Uint16Array.from({ length: grid.cellCount }, (_, c) => {
    if (!(height[c]! > 0)) return NO_ZONE;
    const key =
      grid.faceOf(c) * 10_000 + Math.floor(grid.iOf(c) / 6) * 100 + Math.floor(grid.jOf(c) / 6);
    let id = ids.get(key);
    if (id === undefined) {
      ids.set(key, (id = records.length));
      const d = grid.center(c);
      records.push({ id, name: `the Zone ${id}`, biome: 8, anchor: [d.x, d.y, d.z] } as ZoneRecord);
    }
    return id;
  });
  world = {
    seed: DEFAULT_PLANET_PARAMS.seed,
    radius: DEFAULT_PLANET_PARAMS.radius,
    graph: built.graph,
    zones: { zone, records },
    homes,
    sights,
  };
  map = levelMap(world);
}, 200_000);

describe('the homelands', () => {
  it('knows each realm by its base, its capital and its starts', () => {
    expect(world.homes.homes.map((h) => h.base).sort()).toEqual(['celtic', 'english', 'norse']);
    const { given, names } = world.graph.settlements;
    for (const home of world.homes.homes) {
      expect(home.starts.length).toBeGreaterThan(0);
      for (const s of home.starts) expect(names[given!.indexOf(s.given)]).toBeTruthy();
    }
    expect(world.homes.land.some((h) => h !== NO_HOME)).toBe(true);
  });
});

describe('the level map', () => {
  it('keeps what a level map must', () => {
    expect(checkLevels(world, map).faults).toEqual([]);
    expect(map.ways).toHaveLength(3);
  });

  it('is the same for the same world', () => {
    expect(levelMap(world)).toEqual(map);
  });

  it('gives each area a band of three to seven levels', () => {
    for (const a of map.areas) {
      expect(a.low).toBeGreaterThanOrEqual(1);
      expect(a.high).toBeLessThanOrEqual(LEVELS.top);
      expect(a.high - a.low + 1).toBeGreaterThanOrEqual(LEVELS.band);
      expect(a.high - a.low + 1).toBeLessThanOrEqual(7);
    }
    expect(bandOf(50, 50)).toEqual([48, 50]);
    expect(bandOf(1, 1.2)).toEqual([1, 3]);
  });

  it('is low round a start on every side', () => {
    const index = new AreaIndex(map.areas, world);
    for (const way of map.ways) {
      const [x, y, z] = pointAt(way, 0);
      const step = 3_000 / world.radius;
      for (const [dx, dy, dz] of [
        [1, 0, 0],
        [-1, 0, 0],
        [0, 1, 0],
        [0, -1, 0],
        [0, 0, 1],
        [0, 0, -1],
      ] as const) {
        const l = Math.sqrt((x + step * dx) ** 2 + (y + step * dy) ** 2 + (z + step * dz) ** 2);
        const at = index.at((x + step * dx) / l, (y + step * dy) / l, (z + step * dz) / l);
        if (at >= 0) expect(map.areas[at]!.low).toBeLessThanOrEqual(8);
      }
    }
  });

  it('takes no sine and no power of the engine it runs in (D-1010)', () => {
    const dir = join(import.meta.dirname, '../src/game/director');
    for (const f of readdirSync(dir)) {
      const code = readFileSync(join(dir, f), 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
      expect(
        code.match(/Math\.(sin|cos|tan|a?tan2?|asin|acos|exp|log|pow|hypot|cbrt|random)\b|\*\*/),
        f,
      ).toBeNull();
    }
  });
});

describe('the groups of the land (WP-3.22)', () => {
  const made = () => new Haunts(world, map, new AreaIndex(map.areas, world));
  const along = (haunts: Haunts) => {
    const met = new Map<string, ReturnType<Haunts['near']>[number]>();
    for (const way of map.ways)
      for (let s = 0; s < way.length; s += 1_000)
        for (const h of haunts.near(...pointAt(way, s), 2_000)) met.set(h.id, h);
    return [...met.values()];
  };

  it('has a foe in sight every two to three minutes, and none at a village', () => {
    const haunts = made();
    expect(checkHaunts(world, map, haunts).faults).toEqual([]);
    for (const h of along(haunts)) expect(haunts.outside(...h.dir)).toBeGreaterThan(HAUNTS.clear);
  });

  it('is the same wherever one comes from', () => {
    const [a, b] = [made(), made()];
    const at = pointAt(map.ways[0]!, 20_000);
    along(b);
    expect(a.near(...at, 3_000)).toEqual(b.near(...at, 3_000));
    const wide = b.near(...at, 3_000).map((h) => h.id);
    for (const h of a.near(...at, 1_000)) expect(wide).toContain(h.id);
    expect(new Set(wide).size).toBe(wide.length);
  });

  it('keeps to the levels of the land and to what its rules can spawn', () => {
    const index = new AreaIndex(map.areas, world);
    const all = along(made());
    expect(all.length).toBeGreaterThan(1_000);
    for (const h of all) {
      const area = map.areas[index.at(...h.dir)]!;
      expect(h.level).toBeGreaterThanOrEqual(area.low);
      expect(h.level).toBeLessThanOrEqual(area.high);
      const kind = foeKind(h.kind);
      if (h.people) expect(kind.peoples).toContain(h.people);
      expect(h.count).toBeLessThanOrEqual(4);
    }
  });

  it('is gentle where a hero begins', () => {
    const early = along(made()).filter((h) => h.level <= HAUNTS.gentle);
    expect(early.length).toBeGreaterThan(20);
    const hard = early.filter((h) => h.hard);
    expect(hard.length / early.length).toBeLessThan(0.12);
    for (const h of early.filter((x) => !x.hard))
      expect(h.kind === 'varg' ? h.count <= 2 : h.count === 1).toBe(true);
    for (const h of hard) expect(h.id.startsWith('w')).toBe(false);
  });
});
