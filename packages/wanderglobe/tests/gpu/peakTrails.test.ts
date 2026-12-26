/**
 * The trails up the peaks on real tiles (WP-2.124a): a small world opened by `openWorld`, its
 * trails laid one at a time on demand, over two visits and out of order, are byte for byte what
 * `layPeakTrails` lays at once; and the opening itself lays none.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../../src/core/vec3d';
import { finishWorld } from '../../src/world/finishWorld';
import { buildRockMap } from '../../src/world/geology/rockMap';
import { RockFunction } from '../../src/world/geology/rockAt';
import { packAlignments } from '../../src/world/networks/alignments';
import { openWorld } from '../../src/world/open/openWorld';
import { walkHostOf } from '../../src/world/open/walkHost';
import { trailLayerOf } from '../../src/world/open/worldTrails';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { layPeakTrails } from '../../src/world/walk';
import type { LaidTrail } from '../../src/world/walk';
import { TrailNeeds } from '../../src/world/walk/trailNeeds';
import { pairOf } from '../../src/world/walk/trailPair';
import { trailEnds } from '../../src/world/walk/trailRecord';
import { buildWorld, graphWorld } from '../../src/world/worldBuild';
import { WorldStore } from '../../src/world/worldStore';
import { WalkWorkers } from '../../src/workers/walkPool';
import type { WorldgenClient } from '../../src/workers/worldgenClient';
import { nodeWalkWorkers } from '../../tools/walkWorkers';
import { testGpu } from './device';

const gpu = await testGpu();
const N = 48;

const worldgen = {
  generate: async (params: typeof DEFAULT_PLANET_PARAMS, resolution: number) => {
    const built = buildWorld(params, { resolution });
    return { ...built.world, map: graphWorld(built) };
  },
  finish: async (input: Parameters<typeof finishWorld>[0]) => finishWorld(input),
  rockMap: async (g: ConstructorParameters<typeof RockFunction>[0], n: number) =>
    buildRockMap(new RockFunction(g), n),
  rest: () => {},
} as unknown as WorldgenClient;

describe.skipIf(!gpu)('the trails up the peaks on real tiles', () => {
  it('are laid late as they are laid at once', async () => {
    const store = new WorldStore(new IDBFactory());
    const opened = await openWorld({
      params: { ...DEFAULT_PLANET_PARAMS, seed: '1983' },
      resolution: N,
      globalResolution: 2 * N,
      gpu: gpu!,
      store,
      worldgen,
      switches: { align: false, terraces: false },
    });
    // The walk's workers, once the opening has done with its own.
    const dir = mkdtempSync(join(tmpdir(), 'wanderglobe-trails-'));
    (await nodeWalkWorkers(1, dir)).dispose();
    // The roads need their worker pool: a record of none stands in for theirs.
    const world = {
      ...opened!,
      alignments: packAlignments([], opened!.params.radius, { ms: 0, tiles: 0 }),
    };
    const { graph } = world.graphWorld;
    const pairs = graph.peakTrails!;
    expect(pairs.count).toBeGreaterThan(2);
    // The three shortest ways of those no footpath of the graph lies near: the others wait for it.
    const R = world.params.radius;
    const needs = new TrailNeeds(graph, R, world.alignments);
    const open = (k: number) => needs.of(pairOf(graph, pairs, k, R)).length === 0;
    const way = (k: number) => {
      const e = trailEnds(graph, pairs, k);
      return new Vec3d(...e.subarray(0, 3)).distanceTo(new Vec3d(...e.subarray(3)));
    };
    const all = Array.from({ length: pairs.count }, (_, k) => k);
    const only = all
      .filter(open)
      .sort((a, b) => way(a) - way(b))
      .slice(0, 3)
      .sort((a, b) => a - b);
    expect(only).toHaveLength(3);

    const layer = () => trailLayerOf(world, { store, runner: () => new WalkWorkers(1) })!;
    const first = layer();
    await first.restore();
    expect(first.laid()).toEqual([]);
    await first.trail(pairs.peak[only[2]!]!);
    await first.idle();
    first.dispose();
    const second = layer();
    await second.restore();
    expect(second.laid()).toHaveLength(1);
    for (const k of only) await second.trail(pairs.peak[k]!);
    const late = second.laid();
    await second.idle();
    second.dispose();

    const runner = new WalkWorkers(2);
    const ask = { graph, alignments: world.alignments, host: walkHostOf(world), runner, only };
    const { trails } = await layPeakTrails(ask);
    runner.dispose();
    const bytes = ({ jobMs: _jobMs, fieldMs: _fieldMs, ...t }: LaidTrail) => t;
    expect(late.map(bytes)).toEqual(trails.map(bytes));
    expect(late.length).toBeGreaterThan(0);
    expect(late.every((t) => t.heights.length > 10)).toBe(true);
    expect(gpu!.errors).toEqual([]);
    rmSync(dir, { recursive: true });
    world.synth.dispose();
  }, 600_000);
});
