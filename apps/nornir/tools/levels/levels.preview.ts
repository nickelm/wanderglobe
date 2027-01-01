/**
 * The level map of a world (P-089, WP-3.20), drawn and checked. Three steps, for the zones are the
 * engine's (`packages/wanderglobe/tools/zones.preview.ts`); `levels.mjs` runs them for a list of seeds:
 *
 *   STEP=ask SEED=4      tells the history: what the world is given, where the starts are, the homes
 *   (the engine's tool)  the zones and the starts' slopes
 *   STEP=map SEED=4      the level map, its check, its picture and its wash for the world map
 *
 * Output: apps/nornir/tools/out/levels/<seed>.*
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';
import { buildWorld, DEFAULT_PLANET_PARAMS } from '@nickelm/wanderglobe/contract';
import { it } from 'vitest';
import { levelWash, lineOf } from '../../src/app/levels/levelWash';
import {
  areaCells,
  AreaIndex,
  checkHaunts,
  checkLevels,
  Haunts,
  levelMap,
  pointAt,
} from '../../src/game/director';
import type { DirectorWorld } from '../../src/game/director';
import { homesOf, marksOf, simulateHistory, worldGiven } from '../../src/history';
import { buildSnapshot } from '../../src/history/snapshot/build';
import { drawLevels } from './drawLevels';

const { SEED = '1983', STEP = 'map' } = process.env;
const out = join(import.meta.dirname, '../out/levels');
mkdirSync(out, { recursive: true });
const file = (kind: string) => join(out, `${SEED}.${kind}`);

it.runIf(STEP === 'ask')(
  'tells the history of a land',
  () => {
    let starts: readonly { given: number }[] = [];
    const { graph } = buildWorld(
      { ...DEFAULT_PLANET_PARAMS, seed: SEED },
      {
        given: (land) => {
          const snapshot = buildSnapshot(land);
          const record = simulateHistory(snapshot);
          const given = worldGiven(record, snapshot);
          const homes = homesOf(record, snapshot);
          const sights = marksOf(record, snapshot).map(({ dir, name, kind }) => ({
            dir,
            name,
            kind,
          }));
          writeFileSync(file('given.v8'), serialize(given));
          writeFileSync(file('homes.v8'), serialize({ homes, sights }));
          const all = homes.homes.flatMap((h) => h.starts);
          starts = all;
          writeFileSync(file('starts.json'), JSON.stringify(all.map((s) => s.given)));
          console.log(
            SEED,
            homes.homes.map((h) => `${h.name} (${h.base}) ${h.starts.length}`).join(', '),
          );
          return given;
        },
      },
    );
    // Where they stand in the world's graph: `SITES` for the engine's `grownSites.preview.ts`.
    const { given, names } = graph.settlements;
    const nodes = starts.map((x) => given!.indexOf(x.given));
    console.log(`SITES=${nodes.join(',')} (${nodes.map((n) => names[n]).join(', ')})`);
  },
  300_000,
);

it.runIf(STEP === 'map')(
  'lays the levels over it',
  () => {
    const load = (kind: string) => deserialize(readFileSync(file(kind))) as never;
    const { homes, sights } = load('homes.v8') as Pick<DirectorWorld, 'homes' | 'sights'>;
    const { graph, zones, slopes } = load('zones.v8') as Pick<DirectorWorld, 'graph' | 'zones'> & {
      slopes: number[];
    };
    const starts = homes.homes.flatMap((h) => h.starts);
    const world: DirectorWorld = {
      seed: SEED,
      radius: DEFAULT_PLANET_PARAMS.radius,
      graph,
      zones,
      homes,
      sights,
      grounds: starts.map((s, i) => ({ given: s.given, slope: slopes[i]! })),
    };
    const t0 = performance.now();
    const map = levelMap(world);
    const ms = performance.now() - t0;
    const report = checkLevels(world, map);
    writeFileSync(
      file('levels.json'),
      JSON.stringify({ ms, report, ways: map.ways, areas: map.areas }),
    );
    console.log(
      `${SEED}: ${map.areas.length} areas in ${ms.toFixed(0)} ms\n${report.lines.join('\n')}`,
    );
    const haunts = new Haunts(world, map, new AreaIndex(map.areas, world));
    const t2 = performance.now();
    const met = checkHaunts(world, map, haunts);
    console.log(
      `${SEED}: the groups, in ${(performance.now() - t2).toFixed(0)} ms\n${met.lines.join('\n')}`,
    );
    // The land round each start, for a picture of who lives there.
    writeFileSync(
      file('haunts.json'),
      JSON.stringify(
        map.ways.map((way) => ({
          name: homes.homes[way.home]!.name,
          line: Array.from({ length: 121 }, (_, k) => pointAt(way, 100 * k)),
          haunts: haunts.near(...pointAt(way, 0), 12_000),
          areas: map.areas.map((x) => ({ name: x.name, low: x.low, high: x.high, dir: x.dir })),
          houses: Array.from(graph.settlements.population, (people, i) => ({
            people,
            name: graph.settlements.names[i],
            dir: Array.from(graph.settlements.points.subarray(3 * i, 3 * i + 3)),
          })),
        })),
      ),
    );
    // The world map's wash and lines, for the engine's preview: `SCENE=map GAME=<file>`.
    const t1 = performance.now();
    const cells = areaCells(world, map);
    const wash = levelWash(map.areas, cells);
    const lines = map.ways.map(lineOf);
    writeFileSync(file('wash.v8'), serialize({ wash, lines }));
    console.log(`${SEED}: ${wash.n} cells an edge in ${(performance.now() - t1).toFixed(0)} ms`);
    if (process.env.DRAW !== '0') drawLevels(world, map, file('png'));
  },
  300_000,
);
