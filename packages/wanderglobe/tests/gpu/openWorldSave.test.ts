/**
 * A world is in the cache before its scenes are built (WP-2.153, D-958): `openWorld` on the real
 * GPU with the worldgen worker's stages run in this thread and an IndexedDB in memory. A build
 * cut short while its scenes are built loads on the next visit without generating, and what the
 * cache gives back is what the scenes were handed. (The save's failures: tests/saveFirst.test.ts.)
 */
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { buildRockMap } from '../../src/world/geology/rockMap';
import { RockFunction } from '../../src/world/geology/rockAt';
import { finishWorld } from '../../src/world/finishWorld';
import type { PhysicalWorld } from '../../src/world/coarsePass';
import { highestPeak } from '../../src/world/geography/finalRelief';
import type { WorldGiven } from '../../src/world/graph/given';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { buildWorld, graphWorld } from '../../src/world/worldBuild';
import { WorldStore, worldKey } from '../../src/world/worldStore';
import { openWorld } from '../../src/world/open/openWorld';
import type { BuildStep, OpenWorldOptions } from '../../src/world/open/openWorld';
import { coarseGraph, coarseLand } from '../../src/world/coarsePass';
import type { SettleLand, WorldgenClient } from '../../src/workers/worldgenClient';
import { testGpu } from './device';

const gpu = await testGpu();
const N = 48;

/** The worldgen worker's stages in this thread, counting what is asked for and its end. */
function inline() {
  const calls = { generate: 0, rest: 0 };
  const client = {
    generate: async (
      params: typeof DEFAULT_PLANET_PARAMS,
      resolution: number,
      _onProgress: unknown,
      settle?: SettleLand,
    ) => {
      calls.generate++;
      const start = coarseLand(params, { resolution });
      const given = await settle?.(structuredClone(start.land));
      const built = { ...coarseGraph(start, given), seed: params.seed };
      return { ...built.world, map: graphWorld(built) };
    },
    finish: async (input: Parameters<typeof finishWorld>[0]) => finishWorld(input),
    rockMap: async (g: ConstructorParameters<typeof RockFunction>[0], n: number) =>
      buildRockMap(new RockFunction(g), n),
    rest: () => void calls.rest++,
  } as unknown as WorldgenClient;
  return { client, calls };
}

function options(store: WorldStore, client: WorldgenClient): OpenWorldOptions {
  return {
    params: { ...DEFAULT_PLANET_PARAMS, seed: '1983' },
    resolution: N,
    globalResolution: 2 * N,
    gpu: gpu!,
    store,
    worldgen: client,
    // The roads need their worker pool: without them the record is the physical world's.
    switches: { align: false, terraces: false },
  };
}

describe.skipIf(!gpu)('a world is saved before its scenes', () => {
  it('loads on the next visit after a build that ended in its scenes', async () => {
    const factory = new IDBFactory();
    const first = inline();
    const steps: BuildStep[] = [];
    let cached: Promise<string[]> = Promise.resolve([]);
    const store = new WorldStore(factory);
    let handed: unknown = null;
    await expect(
      openWorld({
        ...options(store, first.client),
        onStep: (s) => {
          steps.push(s);
          if (s === 'scenes') cached = store.keys();
        },
        show: (w) => {
          handed = structuredClone({ graph: w.graphWorld, finish: w.global.finish });
          throw new Error('the page ends here');
        },
      }),
    ).rejects.toThrow('the page ends here');
    expect(steps).toEqual(['reading', 'planet', 'terrain', 'saving', 'scenes']);
    expect(await cached).toHaveLength(1);
    // The worldgen worker's heap went before the roads.
    expect(first.calls).toEqual({ generate: 1, rest: 1 });

    // The next visit: another page, another connection.
    const again = inline();
    const next = new WorldStore(factory);
    const w = await openWorld({ ...options(next, again.client), onStep: (s) => steps.push(s) });
    expect(w!.fromCache).toBe(true);
    expect(again.calls.generate).toBe(0);
    expect(steps.slice(5)).toEqual(['reading', 'scenes']);
    // What the cut-short build was about to show is what the cache gives back.
    expect({ graph: w!.graphWorld, finish: w!.global.finish }).toEqual(handed);
    expect(await next.keys()).toEqual([w!.key]);
    // The graph carries the water's places (D-1003), and without the plan the coarse pass's own.
    const { graph } = w!.graphWorld;
    expect(graph.water.length).toBeGreaterThan(0);
    const coarse = buildWorld(w!.params, { resolution: N }).graph;
    expect(graph.crossings.riverWidth).not.toEqual(coarse.crossings.riverWidth);
    const dry = await openWorld({
      ...options(next, again.client),
      switches: { align: false, terraces: false, water: false },
    });
    expect(dry!.fromCache).toBe(true);
    expect(dry!.graphWorld.graph.water).toEqual([]);
    expect(dry!.graphWorld.graph.crossings).toEqual(coarse.crossings);
    expect(dry!.graphWorld.graph.bridges).toEqual(coarse.bridges);

    // The trails' pairs are made anew at every opening (WP-2.124): what an earlier visit stored on
    // other ground, or none, does not stay.
    const pairs = graph.peakTrails!;
    expect(pairs.count).toBeGreaterThan(0);
    const kept = (await next.load(w!.key))!;
    kept.map!.graph.peakTrails!.settlement.fill(0);
    await next.save(kept);
    const anew = await openWorld(options(next, again.client));
    expect(anew!.fromCache).toBe(true);
    expect(anew!.graphWorld.graph.peakTrails).toEqual(pairs);
    expect(anew!.graphWorld.graph.paths).toEqual(graph.paths);
  }, 300_000);

  it('keeps a world its history settled beside the one that settled itself (P-059)', async () => {
    const store = new WorldStore(new IDBFactory());
    const { client, calls } = inline();
    const shown: string[] = [];
    let settled = 0;
    const history = {
      key: 'saga-1',
      settle: async (land: PhysicalWorld): Promise<WorldGiven> => {
        settled++;
        shown.push('settle');
        const { ports } = land.graph.nodes[0]!;
        return {
          settlements: {
            points: ports.points.slice(0, 3),
            population: Float32Array.of(4000),
            names: ['Lone'],
            culture: Int16Array.of(0),
          },
          cultures: [{ country: Array.from({ length: 3000 }, (_, i) => `Kast${i}x`) }],
        };
      },
    };
    const told = { ...options(store, client), history, onCoarse: () => void shown.push('land') };
    const w = await openWorld(told);
    // The land is on the screen while its history runs.
    expect(shown).toEqual(['land', 'settle']);
    expect(w!.graphWorld.graph.settlements.names[0]).toBe('Lone');
    const { records } = w!.global.finish.zones!;
    expect(records.length).toBeGreaterThan(0);
    expect(
      records.filter((z) => !/^the Kast\d+x [A-Z]\w+$/.test(z.name)).map((z) => z.name),
    ).toEqual([]);
    const peak = highestPeak(w!.graphWorld.graph.features);
    expect(w!.graphWorld.graph.features.names[peak]).toMatch(/^Mount Kast\d+x$/);
    // The cache holds it under a key of its own (tests/worldStore.test.ts has the keys apart).
    expect(w!.key).toBe(worldKey(told.params, N, 2 * N, undefined, 'saga-1'));
    const again = await openWorld(told);
    expect(again!.fromCache).toBe(true);
    expect(settled).toBe(1);
    expect(calls.generate).toBe(1);
    expect(again!.global.finish.zones!.records).toEqual(records);
  }, 300_000);
});
