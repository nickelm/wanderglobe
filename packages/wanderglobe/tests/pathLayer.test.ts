/**
 * The footpaths and game trails laid after the world is open (WP-2.174b, P-058): whatever the place
 * they are laid round, however many workers lay them and however often a visit ends among them, the
 * record is the eager build's to the byte; what is waited for goes first; and a part of the paths is
 * never a world's record.
 */
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { rng } from '../src/core/rng';
import { tileKeyString } from '../src/core/tiles';
import { KM } from '../src/core/units';
import { packAlignments } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { buildAlignments, isFirst, isWhole } from '../src/world/networks/build';
import type { AlignmentBuildOptions } from '../src/world/networks/build';
import { NETWORK, pathLink, planLink } from '../src/world/networks/link';
import type { AlignedLink, LinkTask } from '../src/world/networks/link';
import { PATH_LAYER, PathLayer } from '../src/world/networks/pathLayer';
import type { PathLayerOptions } from '../src/world/networks/pathLayer';
import { taskOff, taskTiles, tileHeightSampler } from '../src/world/networks/tileHeights';
import type { TileGround } from '../src/world/networks/tileHeights';
import { LinkShelf, linkSet } from '../src/world/open/linkShelf';
import { GENERATOR_VERSION, WorldStore } from '../src/world/worldStore';
import type { StoredWorld } from '../src/world/worldStore';
import { alignOn, bytes, frame, linkAlone, linkTaskAt, R, tileOf } from './madeLinks';

const ROADS = 3;
/** Three roads, then twelve in a row 30 km apart: eight paths and four tracks (WP-2.191a). */
const netOf = (row: number) => (row < 8 ? NETWORK.Path : NETWORK.Track);
const TASKS = Array.from({ length: ROADS + 12 }, (_, id) =>
  id < ROADS
    ? linkTaskAt(id, NETWORK.Road, id)
    : linkTaskAt(id, netOf(id - ROADS), id - ROADS, 30 * KM),
);
const roadTasks = TASKS.slice(0, ROADS);
const pathIds = TASKS.slice(ROADS).map((t) => t.id);
const roads = packAlignments(roadTasks.map(linkAlone), R, { ms: 0, tiles: 0 });
/** The place of the row's `line`. */
const by = (line: number) => frame.toSphere(line * 30 * KM, 6000 * netOf(line) + 9000 * line);

/** A path as the workers and the stage lay it. */
const lay = (t: LinkTask, tiles: [string, TileGround][]): AlignedLink =>
  pathLink(planLink(t, tileHeightSampler(new Map(tiles)).height, R), R);
const alone = (t: LinkTask): AlignedLink =>
  lay(
    t,
    taskTiles(t, R).map((k) => [tileKeyString(k), tileOf(k)]),
  );

/** The eager build of all, in the order of `tasks`. */
const eager = (tasks: readonly LinkTask[]): Promise<Alignments> =>
  buildAlignments({
    tasks,
    radius: R,
    workers: 2,
    synthesize: async (keys) => keys.map(tileOf),
    run: async (t: LinkTask, tiles: [string, TileGround][]) =>
      t.network === NETWORK.Road ? alignOn(t, tiles) : lay(t, tiles),
  } as AlignmentBuildOptions);

/** `held`: what a path's planning waits for besides, or nothing. */
function layer(
  more: Partial<PathLayerOptions> = {},
  held: (id: number) => Promise<void> | null = () => null,
) {
  const laid: number[] = [];
  const pools: { size: number; over: boolean }[] = [];
  let running = 0;
  const most = { now: 0 };
  const paths = new PathLayer({
    tasks: TASKS,
    record: roads,
    radius: R,
    synthesize: async (keys) => keys.map(tileOf),
    most: 3,
    pool: (size) => {
      const pool = { size, over: false };
      pools.push(pool);
      return {
        plan: async (task, tiles) => {
          most.now = Math.max(most.now, ++running);
          // Paths end in no order.
          await new Promise((r) => setTimeout(r, (task.id * 5) % 7));
          await held(task.id);
          running--;
          if (pool.over) throw new Error('its workers are gone');
          return planLink(task, tileHeightSampler(new Map(tiles)).height, R);
        },
        dispose: () => void (pool.over = true),
      };
    },
    ...more,
    onLink: (l) => {
      laid.push(l.id);
      more.onLink?.(l);
    },
  });
  return { paths, laid, pools, most };
}
const finish = async (p: PathLayer, pace = 1) => {
  p.pace = pace;
  await p.idle();
  p.seal();
  return p.record;
};

const usual = eager(TASKS).then(bytes);

describe('the paths laid after the opening', () => {
  it('make the eager record, in its order, in a shuffled one and outward from two starts', async () => {
    const whole = await usual;
    expect(whole.count).toBe(TASKS.length);
    const r = rng(1983, 'path-order');
    const shuffled = TASKS.map((t) => ({ t, k: r.nextFloat() }))
      .sort((a, b) => a.k - b.k)
      .map(({ t }) => t);
    expect(bytes(await eager(shuffled))).toEqual(whole);
    // The queue as it stands, with no place.
    const plain = layer();
    expect(bytes(await finish(plain.paths))).toEqual(whole);
    // Outward from the row's one end, and from its middle.
    const west = layer();
    west.paths.center(by(0));
    expect(bytes(await finish(west.paths, 3))).toEqual(whole);
    const middle = layer();
    middle.paths.center(by(6));
    expect(bytes(await finish(middle.paths))).toEqual(whole);
    // The orders were others.
    const first = (l: typeof west) => l.laid.slice(0, 3).join();
    expect(new Set([plain, middle].map(first)).size).toBe(2);
    expect(middle.laid.indexOf(6 + ROADS)).toBeLessThan(3);
    // Six lanes end in no order, so the row's near half is only on the whole before its far one.
    const half = (from: number) =>
      pathIds.slice(from, from + 6).reduce((sum, id) => sum + west.laid.indexOf(id), 0);
    expect(half(0)).toBeLessThan(half(6));
  });

  it('take no tile while the ground of the walk is missing, but for what is waited for', async () => {
    let made = 0;
    let missing = true;
    const s = layer({
      synthesize: async (keys) => {
        made += keys.length;
        return keys.map(tileOf);
      },
    });
    s.paths.hold = () => missing;
    s.paths.pace = 1;
    await new Promise((r) => setTimeout(r, 150));
    expect(made).toBe(0);
    await s.paths.near(by(0));
    expect(made).toBeGreaterThan(0);
    missing = false;
    expect(bytes(await finish(s.paths))).toEqual(await usual);
  });

  it('take turns with what is drawn, a few tiles at a time, but for what is waited for', async () => {
    const calls: number[] = [];
    let room = false;
    const s = layer({
      synthesize: async (keys) => {
        calls.push(keys.length);
        return keys.map(tileOf);
      },
    });
    s.paths.spare = () => room;
    s.paths.pace = 3;
    await new Promise((r) => setTimeout(r, 150));
    expect(calls).toHaveLength(0);
    // What draws nothing more, as a hidden page, holds the laying up for a moment only.
    await new Promise((r) => setTimeout(r, PATH_LAYER.sparing));
    expect(calls.length).toBeGreaterThan(0);
    expect(Math.max(...calls)).toBeLessThanOrEqual(PATH_LAYER.walkBatch);
    await s.paths.near(by(8));
    room = true;
    expect(bytes(await finish(s.paths, 3))).toEqual(await usual);
  });

  it('make it over two visits, from the store', async () => {
    const factory = new IDBFactory();
    const on = linkSet({ world: 'w-1', alignment: 12, wobble: false, water: 9 });
    const store = new WorldStore(factory);
    await store.save(world('w-1', roads), ROADS);
    const shelf = new LinkShelf(store, on);
    await shelf.restore();
    shelf.of = 'w-1';
    const one = layer({ onLink: (l) => shelf.keep(l), onRest: () => void shelf.close() });
    one.paths.pace = 2;
    expect(await one.paths.near(by(9))).toBe(true);
    // The tab closes; the links under way are lost.
    one.paths.dispose();
    await shelf.close();
    store.close();
    const had = one.laid.length;
    expect(had).toBeGreaterThan(0);
    expect(had).toBeLessThan(12);

    const again = new WorldStore(factory);
    const stored = (await again.load('w-1'))!;
    expect(isWhole(stored.alignments!, TASKS)).toBe(false);
    expect(isWhole(stored.alignments!, roadTasks)).toBe(true);
    const next = new LinkShelf(again, on);
    const kept = await next.restore();
    expect(kept.map((l) => l.id).sort()).toEqual([...one.laid].sort());
    const two = layer({ record: stored.alignments!, kept });
    expect(two.paths.done).toBe(had);
    two.paths.center(by(2));
    expect(bytes(await finish(two.paths, 2))).toEqual(await usual);
    // Nothing is laid twice, and the whole world takes the links' place.
    expect([...one.laid, ...two.laid].sort((a, b) => a - b)).toEqual(pathIds);
    expect(await again.complete({ ...stored, alignments: two.paths.record })).toBe(true);
    expect(await again.linkKeys()).toEqual([]);
    expect(isWhole((await again.load('w-1'))!.alignments!, TASKS)).toBe(true);
  });

  it('lay the tracks alone behind a world stored with its paths (WP-2.191a)', async () => {
    const before = packAlignments(
      TASKS.slice(0, ROADS + 8).map((t) => (t.network === NETWORK.Road ? linkAlone(t) : alone(t))),
      R,
      { ms: 0, tiles: 0 },
    );
    expect(isFirst(before, TASKS)).toBe(true);
    const { paths, laid } = layer({ record: before });
    expect([paths.done, paths.roads.count]).toEqual([8, ROADS]);
    expect(bytes(await finish(paths, 2))).toEqual(await usual);
    expect(laid.sort((a, b) => a - b)).toEqual(pathIds.slice(8));
    // A whole one lays nothing and still gives the view its parts.
    const done = layer({ record: paths.record });
    expect(done.paths.isWhole).toBe(true);
    expect(done.paths.inView.map((al) => al.count)).toEqual([ROADS]);
    expect(done.paths.take(by(9), 1 * KM)!.count).toBe(1);
    expect(done.laid).toEqual([]);
  });

  it('are whole at once where an earlier visit laid every one', async () => {
    const { paths, pools } = layer({ kept: TASKS.slice(ROADS).map(alone) });
    expect(paths.isWhole).toBe(true);
    expect(bytes(paths.record)).toEqual(await usual);
    expect(pools).toHaveLength(0);
  });
});

const world = (key: string, alignments?: Alignments) =>
  ({ key, version: GENERATOR_VERSION, savedAt: 1, alignments }) as unknown as StoredWorld;

describe('what is waited for', () => {
  it('goes before all others, with every worker, and the rest at the pace there is', async () => {
    const far = TASKS.slice(ROADS).filter((t) => taskOff(t, by(8), R) > 60 * KM);
    expect(far.length).toBeGreaterThan(2);
    // No far path ends until the near ones are there: were one of those to wait for it, or its lanes
    // to be taken, `near` would not end.
    let free = () => {};
    const gate = new Promise<void>((r) => (free = r));
    const { paths, laid, pools, most } = layer({}, (id) =>
      far.some((t) => t.id === id) ? gate : null,
    );
    paths.pace = 1;
    const near = paths.near(by(8))!;
    expect(await near).toBe(true);
    expect(laid.filter((id) => far.some((t) => t.id === id))).toEqual([]);
    free();
    const place = laid.length;
    // All that may cross the nine tiles there; whatever was under way before may be among them.
    expect(laid).toContain(8 + ROADS);
    expect(paths.near(by(8))).toBeNull();
    expect(place).toBeLessThan(12);
    expect(pools.some((p) => p.size === 3)).toBe(true);
    expect(most.now).toBeGreaterThan(2);
    await finish(paths);
    expect(pools.at(-1)!.size).toBe(1);
    // No worker is left behind.
    expect(pools.every((p) => p.over)).toBe(true);
  });

  it('goes before nearer ones too, where it is asked for by itself', async () => {
    const last = TASKS.at(-1)!.id;
    let free = () => {};
    const gate = new Promise<void>((r) => (free = r));
    const { paths, laid } = layer({}, (id) => (id === last ? null : gate));
    paths.center(by(0));
    paths.pace = 1;
    // Were the lanes given to the nearest first, all would wait for the gate.
    expect(await paths.lay([TASKS.at(-1)!])).toBe(true);
    expect(laid).toEqual([last]);
    free();
    expect(bytes(await finish(paths))).toEqual(await usual);
  });

  it('is laid at a pace of none too, and nothing else then', async () => {
    const { paths, laid } = layer();
    expect(await paths.near(by(0))).toBe(true);
    await paths.idle();
    const n = laid.length;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(8);
    await new Promise((r) => setTimeout(r, 30));
    expect(laid).toHaveLength(n);
    expect(await paths.lay([TASKS.at(-1)!])).toBe(true);
    expect(laid.slice(n)).toEqual([TASKS.at(-1)!.id]);
    expect(paths.lay([TASKS.at(-1)!])).toBeNull();
  });

  it('gives way to the next place, and ends with its world', async () => {
    const { paths } = layer();
    const first = paths.near(by(0))!;
    const second = paths.near(by(11))!;
    expect(await first).toBe(false);
    paths.dispose();
    expect(await second).toBe(false);
    expect(paths.near(by(5))).toBeNull();
    expect(paths.isWhole).toBe(false);
  });
});

describe('a part of the paths', () => {
  it('is never the world’s record', async () => {
    const { paths, laid } = layer();
    await paths.near(by(3));
    await paths.idle();
    paths.seal();
    expect(paths.record).toBe(roads);
    const part = paths.partial;
    expect(part.count).toBe(ROADS + laid.length);
    // What a trail up a peak is laid by holds no track (WP-2.191a).
    const east = layer();
    await east.paths.near(by(9));
    await east.paths.idle();
    expect(east.laid.some((id) => TASKS[id]!.network === NETWORK.Track)).toBe(true);
    expect([...east.paths.partial.network]).not.toContain(NETWORK.Track);
    expect(isWhole(part, TASKS)).toBe(false);
    expect(isWhole(part, roadTasks)).toBe(false);
    expect(paths.report()).toContain(`${laid.length} of 12 footpaths, game trails and tracks laid`);
    // Nor are the roads with one broken off, or a record in another order.
    const lack = packAlignments(roadTasks.slice(1).map(linkAlone), R, { ms: 0, tiles: 0 });
    expect(isWhole(lack, roadTasks)).toBe(false);
  });

  it('comes to the view near a place once, and tells how far off the next one is', async () => {
    const { paths } = layer();
    expect(paths.take(by(3), 60 * KM)).toBeNull();
    await paths.near(by(3));
    await paths.idle();
    expect(paths.edge(by(3))).toBeLessThan(1 * KM);
    const part = paths.take(by(3), 20 * KM)!;
    expect(part.count).toBe(1);
    expect(paths.inView).toEqual([roads, part]);
    expect(paths.take(by(3), 20 * KM)).toBeNull();
    expect(paths.edge(by(3))).toBeGreaterThan(20 * KM);
    // The same line, taken after all are laid.
    await finish(paths, 3);
    const late = paths.take(by(11), 1 * KM)!;
    expect(bytes(late)).toEqual(
      bytes(packAlignments([alone(TASKS.at(-1)!)], R, { ms: 0, tiles: 0 })),
    );
    paths.take(by(6), 1000 * KM);
    expect(paths.edge(by(3))).toBe(Infinity);
    expect(paths.inView.reduce((n, al) => n + al.count, 0)).toBe(TASKS.length);
  });

  it('routes a track over steep hills again on the drawn ground, and nothing else', async () => {
    const asked: [number, boolean, number][] = [];
    const { paths } = layer({
      pool: () => ({
        plan: async (task, tiles, _rivers, drawn = false) => {
          asked.push([task.id, drawn, Number(tiles[0]![0].split('/')[1])]);
          const plan = planLink(task, tileHeightSampler(new Map(tiles)).height, R);
          // Hills on every line but one's.
          return { ...plan, hill: task.id === 12 ? 0.1 : 0.5 };
        },
        dispose: () => undefined,
      }),
    });
    await finish(paths, 2);
    const again = TASKS.filter((t) => t.network === NETWORK.Track && t.id !== 12).map((t) => t.id);
    const drawn = asked.filter(([, d]) => d);
    expect(drawn.map(([id]) => id).sort((a, b) => a - b)).toEqual(again);
    expect(asked.every(([, d, level]) => level === (d ? 6 : 5))).toBe(true);
    expect(paths.again).toBe(again.length);
    expect(paths.isWhole).toBe(true);
  });

  it('stays one where a path cannot be laid: tried twice, then the world is not whole', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let tried = 0;
    const { paths, laid } = layer({
      pool: () => ({
        plan: async (task, tiles) => {
          if (task.id === 7) {
            tried++;
            throw new Error('no way');
          }
          return planLink(task, tileHeightSampler(new Map(tiles)).height, R);
        },
        dispose: () => undefined,
      }),
    });
    await finish(paths, 2);
    expect([tried, laid.length, paths.isWhole, paths.busy]).toEqual([2, 11, false, false]);
    // Nobody waits for it, and the edge does not ask again and again.
    expect(paths.near(by(4))).toBeNull();
    paths.take(by(4), 1000 * KM);
    expect(paths.edge(by(4))).toBe(Infinity);
    await expect(paths.all()).rejects.toThrow('1 of 12');
    warn.mockRestore();
  });
});

describe('the store meanwhile', () => {
  const on = linkSet({ world: 'w-1', alignment: 12, wobble: false, water: 9 });
  const begun = async (store: WorldStore) => {
    await store.save(world('w-1', roads), ROADS);
    const shelf = new LinkShelf(store, on);
    await shelf.restore();
    shelf.of = 'w-1';
    return shelf;
  };
  const path = (id: number): AlignedLink => ({ ...alone(TASKS[ROADS]!), id });

  it('keeps the paths of an earlier visit when the roads’ record is written', async () => {
    const store = new WorldStore(new IDBFactory());
    await store.saveLinks({ key: `${on}0`, links: [path(0)] });
    await store.saveLinks({ key: `${on}5`, links: [path(5)] });
    await store.save(world('w-1', roads), ROADS);
    expect(await store.linkKeys()).toEqual([`${on}5`]);
  });

  it('stays empty once it was cleared, and nothing more is written', async () => {
    const store = new WorldStore(new IDBFactory());
    const shelf = await begun(store);
    shelf.keep(path(5));
    await shelf.close();
    expect(await store.linkKeys()).toHaveLength(1);
    await store.clear();
    shelf.keep(path(6));
    await shelf.close();
    expect(await store.linkKeys()).toEqual([]);
    const save = vi.spyOn(store, 'saveLinks');
    shelf.keep(path(7));
    await shelf.close();
    expect(save).not.toHaveBeenCalled();
    // Nor does the finished world come back.
    expect(await store.complete(world('w-1', await eager(TASKS)))).toBe(false);
    expect(await store.load('w-1')).toBeNull();
  });

  it('keeps the roads’ record where the finished one finds no room', async () => {
    const store = new WorldStore(new IDBFactory());
    const shelf = await begun(store);
    shelf.keep(path(5));
    await shelf.close();
    // What cannot be copied stands for what does not fit: the write fails as a whole.
    const bad = { ...world('w-1', roads), global: () => undefined } as unknown as StoredWorld;
    await expect(store.complete(bad)).rejects.toThrow();
    expect(isWhole((await store.load('w-1'))!.alignments!, roadTasks)).toBe(true);
    expect(await store.linkKeys()).toHaveLength(1);
  });
});
