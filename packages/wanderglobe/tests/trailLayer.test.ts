/**
 * The trails up the peaks laid on demand (WP-2.124a) on made ground: what is laid late is what is
 * laid at once, byte for byte, in any order, by one worker or three and over two visits; it waits
 * for the footpaths it reads; and what is stored is never taken for more than it is.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import type { WorldGraph } from '../src/world/graph/graph';
import { packAlignments } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { NETWORK } from '../src/world/networks/link';
import { usualGround, worldSwitches } from '../src/world/open/openWorld';
import { peakTrailOf } from '../src/world/query';
import { layPeakTrails, PeakTrailLayer, trailDrawn, WalkCancelled } from '../src/world/walk';
import type { LaidTrail, WalkRunner } from '../src/world/walk';
import { trailKey } from '../src/world/walk/trailRecord';
import type { TrailGroundKey } from '../src/world/walk/trailRecord';
import { GENERATOR_VERSION, WorldStore } from '../src/world/worldStore';
import type { StoredWorld } from '../src/world/worldStore';
import { WalkWorkers } from '../src/workers/walkPool';
import { nodeWalkWorkers } from '../tools/walkWorkers';
import { at, graphOf, hostOf, linkOf, R } from './madeWorld';
import type { Fn } from './madeWorld';

// Two mountains with a rough skin, a footpath across the way up each, four villages.
const skin = new Noise3(rng('two', 'ground'));
const h: Fn<number> = (x, y) =>
  200 +
  Math.max(0, 700 - 0.5 * Math.hypot(x + 2500, y)) +
  Math.max(0, 700 - 0.6 * Math.hypot(x - 2500, y)) +
  25 * skin.noise(x / 300, y / 300, 0);
const graph = graphOf(
  [
    [
      [-3900, 300],
      [-2500, 0],
    ],
    [
      [3900, -300],
      [2500, 0],
    ],
    [
      [-1000, -900],
      [-2500, 0],
    ],
    [
      [2500, 1500],
      [2500, 0],
    ],
  ],
  [
    [
      [-4000, 700],
      [-3000, -600],
    ],
    [
      [3400, 900],
      [3300, -900],
    ],
  ],
);
const footpath = (line: number, from: [number, number], to: [number, number]) =>
  linkOf(
    Array.from({ length: 41 }, (_, i) =>
      at(from[0] + ((to[0] - from[0]) * i) / 40, from[1] + ((to[1] - from[1]) * i) / 40),
    ),
    undefined,
    { network: NETWORK.Path, line },
  );
const west = footpath(0, [-4000, 700], [-3000, -600]);
const east = footpath(1, [3400, 900], [3300, -900]);
const record = (...links: ReturnType<typeof linkOf>[]) =>
  packAlignments(links, R, { ms: 0, tiles: 0 });
const paths = record(west, east);

const dir = mkdtempSync(join(tmpdir(), 'wanderglobe-trails-'));
let whole: Map<number, LaidTrail>;
/** A trail without its clocks. */
const bytes = ({ jobMs: _jobMs, fieldMs: _fieldMs, ...t }: LaidTrail) => t;
const eager = async (al: Alignments | null, only?: number[], of: WorldGraph = graph) => {
  const runner = new WalkWorkers(3);
  try {
    const ask = { graph: of, alignments: al, host: hostOf(h), runner, only };
    return new Map((await layPeakTrails(ask)).trails.map((t) => [t.peak, t]));
  } finally {
    runner.dispose();
  }
};
beforeAll(async () => {
  // Bundles the worker, and sets it up for every pool made after.
  (await nodeWalkWorkers(1, dir)).dispose();
  whole = await eager(paths);
}, 60_000);
afterAll(() => rmSync(dir, { recursive: true }));

const ON: TrailGroundKey = { world: 'w-1', alignment: 11, wobble: false, water: 9 };
const layer = (
  o: { al?: Alignments | null; store?: WorldStore; on?: TrailGroundKey; of?: WorldGraph } = {},
) => {
  const runners: WalkRunner[] = [];
  const { store } = o;
  const made = new PeakTrailLayer({
    graph: o.of ?? graph,
    radius: R,
    host: () => ({ ...hostOf(h), alignments: o.al === undefined ? paths : o.al }),
    runner: () => {
      const runner = new WalkWorkers(1);
      runners.push(runner);
      return runner;
    },
    shelf: store
      ? {
          on: o.on ?? ON,
          loadTrails: (keys) => store.loadTrails(keys),
          saveTrail: (r) => store.saveTrail(r),
        }
      : null,
  });
  return { layer: made, runners };
};
const expectWhole = (l: PeakTrailLayer) => {
  expect(l.laid().map(bytes)).toEqual([0, 1, 2, 3].map((p) => bytes(whole.get(p)!)));
};
const world = (key: string): StoredWorld =>
  ({
    key,
    version: GENERATOR_VERSION,
    savedAt: 1,
    alignments: paths,
  }) as unknown as StoredWorld;

describe('the trails laid on demand', () => {
  it('lays none until it is asked, and only what is within reach, nearest first', async () => {
    const { layer: l, runners } = layer();
    l.pace = 1;
    await l.idle();
    expect(runners).toEqual([]);
    expect(l.peek(0)).toBeUndefined();
    const order: number[] = [];
    l.onLaid((t) => order.push(t.peak));
    // From the second village: its own trail, then the other one up the same mountain.
    expect(l.near(at(3900, -300), 2000)).toEqual([1, 3]);
    expect(l.progress).toMatchObject({ asked: 2, laid: 0 });
    await l.idle();
    expect(order).toEqual([1, 3]);
    expect(l.progress).toEqual({ asked: 2, laid: 2, running: 0, blocked: 0 });
    expect(l.peek(0)).toBeUndefined();
    expect(bytes(l.peek(3)!)).toEqual(bytes(whole.get(3)!));
    // One worker, and it ended with the queue.
    expect(runners.length).toBe(1);
    await expect(runners[0]!.run({ kind: 'end', ask: 0 })).rejects.toThrow('ended');
    expect(l.near(at(0, 80_000))).toEqual([]);
  }, 60_000);

  it('gives the bytes of a whole build in another order, on one worker and on three', async () => {
    const inTurn = layer().layer;
    for (const peak of [2, 0, 3, 1]) await inTurn.trail(peak);
    expectWhole(inTurn);
    const three = layer();
    three.layer.pace = 3;
    three.layer.near(at(2500, 1500));
    await three.layer.idle();
    expect(three.runners.length).toBe(3);
    expectWhole(three.layer);
  }, 60_000);

  it('goes on after a stop, and on the next visit from the store', async () => {
    const factory = new IDBFactory();
    const first = layer({ store: new WorldStore(factory) }).layer;
    first.pace = 1;
    const there = new Promise<void>((done) => first.onLaid(() => done()));
    first.near(at(-3900, 300));
    await there;
    // The page ends in the middle of the second trail.
    first.dispose();
    await first.idle();
    const had = first.laid().map((t) => t.peak);
    expect(had.length).toBe(1);
    await expect(first.trail(3)).rejects.toThrow(WalkCancelled);

    const { layer: l, runners } = layer({ store: new WorldStore(factory) });
    const laid = vi.spyOn(WalkWorkers.prototype, 'run');
    l.pace = 1;
    l.near(at(-3900, 300));
    // Nothing goes on while the pace is none; what was under way begins again.
    l.pace = 0;
    await l.idle();
    expect(l.laid().map((t) => t.peak)).toEqual(had);
    l.pace = 2;
    await l.idle();
    expect(laid).toHaveBeenCalledTimes(3);
    laid.mockRestore();
    expect(runners.length).toBeGreaterThan(0);
    expectWhole(l);

    // A third visit lays nothing.
    const third = layer({ store: new WorldStore(factory) });
    third.layer.near(at(-3900, 300));
    await third.layer.idle();
    expect(third.runners).toEqual([]);
    expectWhole(third.layer);
  }, 60_000);

  it('gives up when it is told to, and lays one peak while the pace is none', async () => {
    const { layer: l } = layer();
    l.pace = 1;
    l.near(at(0, 0));
    const given = l.trail(1);
    l.cancel();
    await expect(given).rejects.toThrow(WalkCancelled);
    expect(l.progress).toEqual({ asked: 0, laid: 0, running: 0, blocked: 0 });
    expect(l.laid()).toEqual([]);
    l.pace = 0;
    l.near(at(0, 0));
    expect(bytes((await l.trail(3))!)).toEqual(bytes(whole.get(3)!));
    await l.idle();
    expect(l.laid().length).toBe(1);
    expect(await l.trail(99)).toBeNull();
    expect(l.peek(99)).toBeNull();
  }, 60_000);

  it('lays a peak asked for by name before a trail nobody wants any more', async () => {
    const { layer: l } = layer();
    const order: number[] = [];
    l.onLaid((t) => order.push(t.peak));
    l.pace = 1;
    await l.restore();
    // Asked for near one village, then the player is off to the other mountain.
    l.near(at(-3900, 300), 100);
    expect(l.progress).toMatchObject({ asked: 1, running: 1 });
    l.near(at(0, 80_000));
    await l.trail(3);
    expect(order).toEqual([3]);
    // One that is still asked for gives its lane up as well, and is laid later from its start.
    l.near(at(-1000, -900), 100);
    expect(l.progress).toMatchObject({ asked: 1, running: 1 });
    await l.trail(1);
    expect(order).toEqual([3, 1]);
    await l.idle();
    expect(order).toEqual([3, 1, 2]);
    // At no pace two asked for by name come one after the other; neither takes the other's lane.
    l.pace = 0;
    const both = layer().layer;
    const pair = await Promise.all([both.trail(1), both.trail(3)]);
    expect(pair.map((t) => bytes(t!))).toEqual([1, 3].map((p) => bytes(whole.get(p)!)));
    for (const p of [1, 2, 3]) expect(bytes(l.peek(p)!)).toEqual(bytes(whole.get(p)!));
  }, 60_000);

  it('waits for the footpaths in its box: without them it would be another trail', async () => {
    const without = await eager(record(east), [0]);
    expect(bytes(without.get(0)!)).not.toEqual(bytes(whole.get(0)!));

    // Far enough apart that a pair does not wait for the other mountain's footpath.
    const far = graphOf(
      [
        [
          [-3900, 300],
          [-2500, 0],
        ],
        [
          [103_900, -300],
          [102_500, 0],
        ],
      ],
      [
        [
          [-4000, 700],
          [-3000, -600],
        ],
        [
          [103_400, 900],
          [103_300, -900],
        ],
      ],
    );
    const later = footpath(1, [103_400, 900], [103_300, -900]);
    let al = record(later);
    const l = new PeakTrailLayer({
      graph: far,
      radius: R,
      host: () => ({ ...hostOf(h), alignments: al }),
      runner: () => new WalkWorkers(1),
      shelf: null,
    });
    l.pace = 1;
    l.near(at(0, 0), 200_000);
    await l.idle();
    expect(l.laid().map((t) => t.peak)).toEqual([1]);
    expect(l.progress).toEqual({ asked: 2, laid: 1, running: 0, blocked: 1 });
    expect(l.waitsFor(0).map((t) => [t.network, t.line])).toEqual([[NETWORK.Path, 0]]);
    expect(l.waitsFor(1)).toEqual([]);
    // Laid before its footpath it would be another line.
    const early = await eager(al, [0], far);
    al = record(later, west);
    l.roadsLaid();
    await l.idle();
    expect(l.progress).toMatchObject({ laid: 2, blocked: 0 });
    // The one laid while the other's footpath was missing is the whole record's too.
    const now = await eager(al, [0, 1], far);
    expect(l.laid().map(bytes)).toEqual([0, 1].map((k) => bytes(now.get(k)!)));
    expect(bytes(early.get(0)!)).not.toEqual(bytes(now.get(0)!));
  }, 60_000);

  it('never reads another trail, even one in the roads’ record', async () => {
    // The first pair's link, laid straight over the mountain.
    const own = footpath(2, [-3900, 300], [-2500, 0]);
    const across = footpath(4, [-1000, -900], [-2500, 0]);
    const { layer: l } = layer({ al: record(west, own, across, east) });
    expect(bytes((await l.trail(2))!)).toEqual(bytes(whole.get(2)!));
  }, 60_000);

  it('goes on past a trail that fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let n = 0;
    const l = new PeakTrailLayer({
      graph,
      radius: R,
      host: () => ({ ...hostOf(h), alignments: paths }),
      runner: () => {
        const workers = new WalkWorkers(1);
        return {
          size: 1,
          world: (w) => workers.world(w),
          dispose: () => workers.dispose(),
          run: (job) => (n++ === 0 ? Promise.reject(new Error('no')) : workers.run(job)),
        };
      },
      shelf: null,
    });
    l.pace = 1;
    l.near(at(3900, -300), 2000);
    await l.idle();
    expect(l.laid().map((t) => t.peak)).toEqual([3]);
    expect(warn).toHaveBeenCalledTimes(1);
    // Asked for by name, it is tried again.
    expect(bytes((await l.trail(1))!)).toEqual(bytes(whole.get(1)!));
    warn.mockRestore();
  }, 60_000);
});

describe('the stored trails', () => {
  const stored = async (store: WorldStore, of: WorldGraph = graph, on = ON) => {
    const l = layer({ store, of, on }).layer;
    l.near(at(0, 0));
    await l.idle();
    return l.laid().map((t) => t.peak);
  };
  const filled = async () => {
    const store = new WorldStore(new IDBFactory());
    await store.save(world('w-1'));
    await layer({ store }).layer.trail(3);
    await vi.waitFor(async () => expect(await stored(store)).toEqual([3]));
    return store;
  };

  it('are apart from the world, whose record stays as it was', async () => {
    const store = await filled();
    const back = await store.load('w-1');
    expect(back!.alignments).toEqual(paths);
    expect(await store.keys()).toEqual(['w-1']);
    // A part of the trails is a part: the others are still to be laid.
    const l = layer({ store }).layer;
    l.near(at(0, 0));
    await l.idle();
    expect(l.progress).toEqual({ asked: 4, laid: 1, running: 0, blocked: 0 });
    expect([0, 1, 2].map((p) => l.peek(p))).toEqual([undefined, undefined, undefined]);
  }, 60_000);

  it('are of one world, one record of roads and one pair', async () => {
    const store = await filled();
    for (const on of [
      { ...ON, world: 'w-2' },
      { ...ON, alignment: 12 },
      { ...ON, wobble: true },
      { ...ON, water: 0 },
    ])
      expect(await stored(store, graph, on)).toEqual([]);
    // The same village and peak, the peak's place a meter off.
    const moved = structuredClone(graph);
    const { x, y, z } = at(2501, 0);
    moved.paths.points.set([x, y, z], moved.paths.points.length - 3);
    expect(await stored(store, moved)).toEqual([]);
    // Another village.
    const other = structuredClone(graph);
    other.peakTrails!.settlement[3] = 7;
    expect(trailKey(ON, other.peakTrails!, 3)).not.toBe(trailKey(ON, graph.peakTrails!, 3));
    expect(await stored(store, other)).toEqual([]);
  }, 60_000);

  it('go when the cache is cleared, and with their world', async () => {
    const one = await filled();
    await one.save(world('w-10'));
    await one.delete('w-10');
    expect(await stored(one)).toEqual([3]);
    await one.delete('w-1');
    expect(await one.keys()).toEqual([]);
    expect(await stored(one)).toEqual([]);
    const two = await filled();
    await two.clear();
    expect(await two.keys()).toEqual([]);
    expect(await stored(two)).toEqual([]);
  }, 60_000);

  it('can be written by a page whose cache is full or closed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const l = new PeakTrailLayer({
      graph,
      radius: R,
      host: () => ({ ...hostOf(h), alignments: paths }),
      runner: () => new WalkWorkers(1),
      shelf: {
        on: ON,
        loadTrails: () => Promise.reject(new Error('closed')),
        saveTrail: () => Promise.reject(new DOMException('full', 'QuotaExceededError')),
      },
    });
    expect(bytes((await l.trail(3))!)).toEqual(bytes(whole.get(3)!));
    await l.idle();
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  }, 60_000);
});

it('answers for a peak: its trail, that it is not laid yet, or that there is none', async () => {
  const trails = layer().layer;
  const of = { graphWorld: { graph }, trails };
  expect(peakTrailOf(of, 1)).toEqual({ state: 'not laid', peak: 1, settlement: 1 });
  expect(peakTrailOf(of, 9)).toEqual({ state: 'none', peak: 9 });
  expect(peakTrailOf({ ...of, trails: null }, 1)).toEqual({ state: 'none', peak: 1 });
  const laid = (await trails.trail(1))!;
  const got = peakTrailOf(of, 1);
  if (got.state !== 'laid') throw new Error(got.state);
  expect(got).toMatchObject({ settlement: 1, ends: 'top', reason: null, drawn: true });
  expect(got.length).toBeGreaterThan(1400);
  expect(got.climb).toBeGreaterThan(500);
  expect(got.start.distanceTo(at(3900, -300)) * R).toBeLessThan(20);
  expect(got.end.distanceTo(at(2500, 0)) * R).toBeCloseTo(laid.short, 1);
  expect(got.points).toBe(laid.points);
}, 60_000);

it('are stored for the ground every visit has alone', () => {
  const usual = worldSwitches(() => null);
  expect(usualGround(usual)).toBe(true);
  expect(usualGround(usual, 1)).toBe(false);
  const one = (key: string, value: string) =>
    usualGround(worldSwitches((k) => (k === key ? value : null)));
  for (const [key, value] of [
    ['carve', '0'],
    ['terraces', '0'],
    ['berms', '1'],
    ['retainingWalls', '1'],
    ['bigForms', '1'],
    ['organic', '0'],
    ['benchOff', 'stamps'],
  ] as const)
    expect([key, one(key, value)]).toEqual([key, false]);
  // What changes no ground a trail reads leaves the trails' place in the store alone.
  expect(one('checks', '1')).toBe(true);
});

it('is switched off by ?trails=0', () => {
  expect(worldSwitches(() => null).trails).toBe(true);
  expect(worldSwitches((k) => (k === 'trails' ? '0' : null)).trails).toBe(false);
});

it('draws a trail that comes near its peak', () => {
  expect(trailDrawn({ under: 299 })).toBe(true);
  expect(trailDrawn({ under: 301 })).toBe(false);
});
