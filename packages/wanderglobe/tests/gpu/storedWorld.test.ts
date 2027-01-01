/**
 * A stored world is opened, not made again (WP-2.175): the second opening of a small world with
 * roads, terraces and towns by the water may do nothing that the first could have kept. It counts
 * work (the report's stages, the kernels asked for, the tiles read, what is written), never seconds.
 *
 * A stage that is not in `EVERY_TIME` fails here. A new one belongs there only if it must run at
 * every opening; one that plans something has to store it with the world (`open/storedParts.ts`).
 * The time itself is judged on the G14: at most 25 s, and under 20 s is the aim.
 */
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { worldPlaces } from '../../src/dev/worldPlaces';
import { WorldgenClient } from '../../src/workers/worldgenClient';
import type { PhysicalWorld } from '../../src/world/coarsePass';
import { GpuContext } from '../../src/world/gpu/gpuContext';
import { TileSynthesizer } from '../../src/world/gpu/tileSynth';
import type { WorldGiven } from '../../src/world/graph/given';
import { openWorld, worldSwitches } from '../../src/world/open/openWorld';
import type { OpenedWorld, WorldTimings } from '../../src/world/open/openWorld';
import { DEFAULT_PLANET_PARAMS } from '../../src/world/params';
import { WorldStore } from '../../src/world/worldStore';
import { nodeWorkers } from '../../tools/nodeWorkers';
import { testGpu } from './device';

const gpu = await testGpu();
/** The coarse grid, which the worldgen worker has at this size alone; the global one is as small. */
const N = 128;

/** What an opening does each time: reading the cache, and what is cheaper to make than to keep. */
const EVERY_TIME = [
  'world cache read',
  'show the coarse world',
  'restore the global maps',
  'drawn ground and rivers (stored)',
  'water plan (stored), tile kernel',
  'the water on the graph',
  'trails to the named peaks: the pairs',
  'named peaks: what the plan did not cover',
  'links of an earlier visit (cache read)',
  'terraces (stored)',
  "edits: the stack's assembly",
  'tunnel seams (stored)',
  'checks: handed to a worker and to the frames after',
  "waiting for the tiles' kernel",
  'hand-offs between threads, waits',
];

/** The largest exact kernel a stored world may ask for: the small ones of its global maps. */
const SMALL_KERNEL = 10_000;

/** A dozen towns, so that there are few roads: some by the sea, some inland. */
function settle(land: PhysicalWorld): WorldGiven {
  const { nodes } = land.graph;
  const ports = nodes.flatMap((n) => [...n.ports.points.slice(0, 6)]).slice(0, 36);
  const count = ports.length / 3;
  return {
    settlements: {
      points: Float64Array.from(ports),
      population: Float32Array.from({ length: count }, (_, i) => 900 + 700 * i),
      culture: new Int16Array(count),
    },
    cultures: [{ style: 'mediterranean' }],
  };
}

interface Opening {
  world: OpenedWorld;
  stages: string[];
  phases: string[];
  /** The exact kernels asked for, by the length of their text. */
  exact: number[];
  /** The bare ground's kernels it began to compile, whether or not one was ready while it was watched. */
  bare: string[];
  /** Methods of the ground's synthesizer that were called, and of the store that write. */
  tiles: string[];
  writes: string[];
  checks: string;
  places: string;
}

describe.skipIf(!gpu)('a stored world', () => {
  const spies: { mockRestore(): void }[] = [];
  afterAll(() => spies.forEach((s) => s.mockRestore()));

  /** Tells `log` of every call of `proto`'s methods in `names`. */
  const watch = <T extends object>(
    proto: T,
    names: readonly (keyof T & string)[],
    log: Set<string>,
  ) =>
    names.forEach((name) => {
      const real = proto[name] as (...a: unknown[]) => unknown;
      const spy = vi.spyOn(proto as Record<string, () => unknown>, name);
      spy.mockImplementation(function (this: T, ...a: unknown[]) {
        // Asked about no tile at all, the ground reads nothing.
        if (!Array.isArray(a[0]) || a[0].length > 0) log.add(name);
        return real.apply(this, a);
      } as never);
      spies.push(spy);
    });

  it('is made once: its second opening plans, reads and writes nothing', async () => {
    await nodeWorkers();
    const factory = new IDBFactory();
    const tiles = new Set<string>();
    const writes = new Set<string>();
    watch(
      TileSynthesizer.prototype,
      ['dry', 'bare', 'freeboard', 'freeboardParts', 'bareParts', 'generate', 'synthesize'],
      tiles,
    );
    const saving = Object.getOwnPropertyNames(WorldStore.prototype).filter((n) =>
      /^(save|complete|delete|drop|clear)(?!Beside)/.test(n),
    ) as (keyof WorldStore & string)[];
    expect(saving.length).toBeGreaterThan(8);
    watch(WorldStore.prototype, saving, writes);
    const texts: number[] = [];
    const bind = vi.spyOn(GpuContext.prototype, 'bindAlways');
    spies.push(bind);

    /** As the app opens it: its paths follow later, its checks and its places after it is open. */
    const visit = async (): Promise<Opening> => {
      // Another page: a device context of its own, and nothing left in it.
      const page = new GpuContext(gpu!.device);
      const known = new Map<unknown, number>();
      const kernel = page.kernel.bind(page);
      page.kernel = (code, entry) => {
        const p = kernel(code, entry);
        known.set(p, code.length);
        return p;
      };
      const bare = new Set<string>();
      const soon = page.kernelSoon.bind(page);
      page.kernelSoon = async (code, entry, name) => {
        if (name?.includes('bare ground')) bare.add(name);
        const p = await soon(code, entry, name);
        // The pass that raises the big forms in the tiles draws them, on every visit (WP-2.155).
        known.set(p, name === 'the big forms' ? 0 : code.length);
        return p;
      };
      tiles.clear();
      writes.clear();
      texts.length = 0;
      bind.mockClear();
      let timings: WorldTimings | null = null;
      let checked: (text: string) => void;
      const checks = new Promise<string>((r) => (checked = r));
      const world = (await openWorld({
        params: { ...DEFAULT_PLANET_PARAMS, seed: '1983' },
        resolution: N,
        globalResolution: N,
        gpu: page,
        store: new WorldStore(factory),
        worldgen: new WorldgenClient(),
        // Three workers: two or fewer is a phone, which goes without the shores.
        switches: { ...worldSwitches(() => null), checks: null, logChecks: true, alignWorkers: 3 },
        latePaths: true,
        history: { key: 'a-dozen-towns', settle: async (land) => settle(land) },
        onTimings: (t) => (timings = t),
        onChecks: (r) => r && checked(r.text),
      }))!;
      const sights = worldPlaces(world);
      const report = await checks;
      // Nobody has looked at the places: nothing is checked for them.
      await new Promise((r) => setTimeout(r, 2000));
      expect(writes.has('saveSights')).toBe(false);
      const places = (await sights.onTiles()).line;
      // What is written after the opening is written by now.
      await new Promise((r) => setTimeout(r, 2000));
      const phases = timings!.phases;
      return {
        world,
        stages: phases
          .filter((p) => p.phase !== 'Scenes')
          .flatMap((p) => p.stages.map((s) => s.stage)),
        phases: phases.map((p) => p.phase),
        exact: bind.mock.calls.map(([p]) => known.get(p) ?? Infinity),
        bare: [...bare],
        tiles: [...tiles],
        writes: [...writes],
        checks: report,
        places,
      };
    };

    const first = await visit();
    console.info('First opening:', { ...first, world: undefined });
    expect(first.world.fromCache).toBe(false);
    // The first had all of it to do, or the second proves nothing.
    expect(Math.max(...first.exact)).toBeGreaterThan(SMALL_KERNEL);
    expect(first.bare.length).toBeGreaterThan(0);
    expect(first.tiles).toEqual(expect.arrayContaining(['bareParts', 'generate']));
    expect(first.stages).toContain('terraces (data tiles and plan)');
    expect(first.world.alignments!.count).toBeGreaterThan(0);
    expect(first.world.shores!.size).toBeGreaterThan(0);
    expect(first.writes).toEqual(
      expect.arrayContaining(['save', 'saveGround', 'saveShores', 'saveChecks', 'saveSights']),
    );

    const second = await visit();
    console.info('Second opening:', { ...second, world: undefined });
    expect(second.world.fromCache).toBe(true);
    // All of it at once, so that a failure names everything that was made again.
    expect({
      stages: second.stages.filter((s) => !EVERY_TIME.includes(s)),
      phases: second.phases,
      exact: second.exact.filter((length) => length > SMALL_KERNEL),
      bare: second.bare,
      tiles: second.tiles,
      writes: second.writes,
    }).toEqual({
      stages: [],
      phases: ['Loading on the main thread', 'Scenes'],
      exact: [],
      bare: [],
      tiles: [],
      writes: [],
    });
    expect(second.checks).toContain('as an earlier visit found it');
    expect(second.places).toContain('as an earlier visit checked them');
    // And it is the same world.
    expect(second.world.alignments).toEqual(first.world.alignments);
    expect(second.world.shores).toEqual(first.world.shores);
    expect(second.world.edits.terraces).toEqual(first.world.edits.terraces);
  }, 2_400_000);
});
