/**
 * The roads and paths stored as they are laid (WP-2.174a, P-058): whatever order the links are
 * laid in, and whether a visit ended among them, the record is the same to the byte; a part of
 * them is never a world's roads; and what is left behind stays small.
 */
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { rng } from '../src/core/rng';
import {
  TILE_BORDER,
  TILE_STRIDE,
  tileKeyString,
  tileSampleDirection,
  tileSampleIndex,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import type { Vec3d } from '../src/core/vec3d';
import { alignmentCorridors, packAlignments } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import { AlignmentCancelled, buildAlignments, isWhole } from '../src/world/networks/build';
import type { AlignmentBuildOptions } from '../src/world/networks/build';
import { alignLink, NETWORK } from '../src/world/networks/link';
import type { AlignedLink, LinkTask } from '../src/world/networks/link';
import { taskTiles, tileHeightSampler } from '../src/world/networks/tileHeights';
import type { TileGround } from '../src/world/networks/tileHeights';
import { gnomonic } from '../src/world/networks/pieces';
import { LINK_BATCH, LinkShelf, linkSet } from '../src/world/open/linkShelf';
import type { LinkStore, StoredLinks } from '../src/world/open/linkShelf';
import { GENERATOR_VERSION, WorldStore } from '../src/world/worldStore';
import type { StoredWorld } from '../src/world/worldStore';

const R = PLANET_RADIUS;
const SEED = 1983;
const frame = gnomonic(latLonToDirection(10 * DEG, 20 * DEG), R);
const hills = (d: Readonly<Vec3d>) => {
  const [x, y] = frame.toPlane(d);
  return 300 + 90 * Math.sin(x / 900) + 60 * Math.cos(y / 700);
};

function task(id: number, network: LinkTask['network'], line: number): LinkTask {
  const anchors = new Float64Array(6);
  [0, 2500].forEach((x, i) => {
    const d = frame.toSphere(x + line * 14_000, 6000 * network + 9000 * line + 0.3 * x);
    anchors.set([d.x, d.y, d.z], i * 3);
  });
  return network === NETWORK.Road
    ? { id, network, line, anchors, cls: 'local', fallback: ['mountainRoad'] }
    : { id, network, line, anchors, cls: 'footpath', fallback: [] };
}

/** Four roads and then four paths, as `linkTasks` numbers them. */
const TASKS = [0, 1, 2, 3, 4, 5, 6, 7].map((id) =>
  task(id, id < 4 ? NETWORK.Road : NETWORK.Path, id % 4),
);
/** The hills' tiles, made once: the stage asks for one again where its cache let it go. */
const made = new Map<string, TileGround>();
const tileOf = (k: TileKey): TileGround => {
  const name = tileKeyString(k);
  let t = made.get(name);
  if (!t) {
    const height = new Float32Array(TILE_STRIDE * TILE_STRIDE);
    for (let y = -TILE_BORDER; y < TILE_STRIDE - TILE_BORDER; y++)
      for (let x = -TILE_BORDER; x < TILE_STRIDE - TILE_BORDER; x++)
        height[tileSampleIndex(x, y)] = hills(tileSampleDirection(k, x, y));
    made.set(name, (t = { height }));
  }
  return t;
};
const alignOn = (t: LinkTask, tiles: [string, TileGround][]): AlignedLink => {
  const ground = tileHeightSampler(new Map(tiles));
  const l = alignLink(t, ground.height, R);
  expect(ground.missing()).toBe(0);
  return l;
};
/** Every link laid by itself. */
const LINKS = TASKS.map((t) =>
  alignOn(
    t,
    taskTiles(t, R).map((k) => [tileKeyString(k), tileOf(k)]),
  ),
);

const lay = (
  tasks: readonly LinkTask[],
  more: Partial<AlignmentBuildOptions> = {},
): Promise<Alignments> =>
  buildAlignments({
    tasks,
    radius: R,
    workers: 2,
    // So few tiles are kept that links share some and make others anew.
    cacheTiles: 3,
    batch: 2,
    synthesize: async (keys) => keys.map(tileOf),
    // Links end in no order: later ones sometimes sooner.
    run: async (t, tiles) => {
      await new Promise((r) => setTimeout(r, (t.id * 5) % 7));
      return alignOn(t, tiles);
    },
    ...more,
  } as AlignmentBuildOptions);

/** The record without what only says how long the laying took and what it read. */
const bytes = (al: Alignments) => ({ ...al, ms: 0, tiles: 0, groundTiles: 0 });

const shuffled = (salt: string): LinkTask[] => {
  const r = rng(SEED, 'link-order').fork(salt);
  return TASKS.map((t) => ({ t, k: r.nextFloat() }))
    .sort((a, b) => a.k - b.k)
    .map(({ t }) => t);
};

const on = { world: 'w-1', alignment: 12, wobble: false, water: 9 };
const world = (key: string, alignments?: Alignments) =>
  ({ key, version: GENERATOR_VERSION, savedAt: 1, alignments }) as unknown as StoredWorld;
/** A link of `bytes` bytes or so. */
const link = (id: number, size = 0): AlignedLink => ({
  ...structuredClone(LINKS[0]!),
  id,
  design: new Float32Array(size / 4),
});

describe('the order the links are laid in', () => {
  it('leaves the record the same to the byte', async () => {
    const usual = bytes(await lay(TASKS));
    expect(usual.count).toBe(TASKS.length);
    for (const salt of ['a', 'b', 'c']) expect(bytes(await lay(shuffled(salt)))).toEqual(usual);
  });

  it('may be broken off and taken up again from the store', async () => {
    const usual = bytes(await lay(TASKS));
    const factory = new IDBFactory();
    // The visit ends with three links laid.
    const first = new WorldStore(factory);
    const shelf = new LinkShelf(first, linkSet(on));
    expect(await shelf.restore()).toEqual([]);
    let laid = 0;
    await expect(
      lay(shuffled('a'), {
        workers: 1,
        onLink: (l) => {
          laid++;
          shelf.keep(l);
        },
        cancelled: () => laid >= 3,
      }),
    ).rejects.toThrow(AlignmentCancelled);
    await shelf.close();
    first.close();

    const next = new LinkShelf(new WorldStore(factory), linkSet(on));
    const kept = await next.restore();
    expect(kept.length).toBeGreaterThanOrEqual(3);
    expect(kept.length).toBeLessThan(TASKS.length);
    const again: number[] = [];
    const al = await lay(TASKS, { kept, onLink: (l) => again.push(l.id) });
    expect(bytes(al)).toEqual(usual);
    // Nothing is laid twice.
    expect([...again, ...kept.map((l) => l.id)].sort()).toEqual(TASKS.map((t) => t.id));
  });

  it('tells when the last road is laid, also where none is left to lay', async () => {
    const seen: string[] = [];
    const heard = {
      onLink: (l: AlignedLink) => void seen.push(l.network === NETWORK.Road ? 'road' : 'path'),
      onRoads: () => void seen.push('roads done'),
    };
    await lay(TASKS, heard);
    expect(seen.filter((s) => s === 'roads done')).toHaveLength(1);
    expect(seen.lastIndexOf('road')).toBe(seen.indexOf('roads done') - 1);
    seen.length = 0;
    await lay(TASKS, { ...heard, kept: LINKS.slice(0, 4) });
    expect(seen).toEqual(['roads done', 'path', 'path', 'path', 'path']);
  });
});

describe('a part of the links', () => {
  it('is no record: a kept link of another task is laid anew, and a missing one stops the packing', async () => {
    const laid: number[] = [];
    const wrong = [
      { ...LINKS[1]!, line: 99 },
      { ...LINKS[5]!, network: NETWORK.Road },
      { ...LINKS[2]!, id: 77 },
      LINKS[3]!,
    ];
    const al = await lay(TASKS, { kept: wrong, onLink: (l) => laid.push(l.id) });
    expect(laid.sort()).toEqual([0, 1, 2, 4, 5, 6, 7]);
    expect(isWhole(al, TASKS)).toBe(true);
    // Two tasks of one number would leave a link out.
    await expect(lay([...TASKS, TASKS[0]!])).rejects.toThrow(/of 9 links/);
  });

  it('never opens as a complete world', async () => {
    const whole = packAlignments(LINKS, R, { ms: 0, tiles: 0 });
    expect(isWhole(whole, TASKS)).toBe(true);
    const part = packAlignments(LINKS.slice(0, 5), R, { ms: 0, tiles: 0 });
    expect(isWhole(part, TASKS)).toBe(false);
    // As many links, but not the tasks' own.
    const other = packAlignments([...LINKS.slice(0, 7), { ...LINKS[7]!, line: 9 }], R, {
      ms: 0,
      tiles: 0,
    });
    expect(isWhole(other, TASKS)).toBe(false);

    // The world stored while its links are laid has no roads of its own.
    const store = new WorldStore(new IDBFactory());
    await store.save(world(on.world));
    const shelf = new LinkShelf(store, linkSet(on));
    await shelf.restore();
    LINKS.slice(0, 5).forEach((l) => shelf.keep(l));
    await shelf.close();
    expect(await store.linkKeys()).toHaveLength(1);
    expect((await store.load(on.world))!.alignments).toBeUndefined();
    expect(await store.keys()).toEqual([on.world]);
  });
});

describe("the roads' banks", () => {
  it('have the same numbers and lines with the paths and without', () => {
    const alone = packAlignments(LINKS.slice(0, 4), R, { ms: 0, tiles: 0 });
    const both = packAlignments(LINKS, R, { ms: 0, tiles: 0 });
    const corridors = alignmentCorridors(alone, SEED);
    expect(corridors.length).toBeGreaterThan(0);
    expect(alignmentCorridors(both, SEED)).toEqual(corridors);
  });
});

describe('the store of the links', () => {
  it('writes batches, one at a time, no larger than their limits', async () => {
    const batches: StoredLinks[] = [];
    let open = 0;
    let most = 0;
    const store: LinkStore = {
      linkKeys: async () => [],
      loadLinks: async () => null,
      dropLinks: async () => undefined,
      saveLinks: async (b) => {
        most = Math.max(most, ++open);
        await new Promise((r) => setTimeout(r, 2));
        batches.push(b);
        open--;
      },
    };
    const shelf = new LinkShelf(store, linkSet(on));
    await shelf.restore();
    for (let i = 0; i < 150; i++) shelf.keep(link(i));
    for (let i = 150; i < 155; i++) shelf.keep(link(i, 400_000));
    await shelf.close();
    expect(most).toBe(1);
    expect(batches.flatMap((b) => b.links.map((l) => l.id))).toEqual(
      Array.from({ length: 155 }, (_, i) => i),
    );
    expect(new Set(batches.map((b) => b.key)).size).toBe(batches.length);
    for (const b of batches) {
      expect(b.links.length).toBeLessThanOrEqual(LINK_BATCH.links);
      expect(b.links.reduce((s, l) => s + l.design.byteLength, 0)).toBeLessThan(LINK_BATCH.bytes);
    }
    // Far fewer writes than links.
    expect(batches.length).toBeLessThan(10);
  });

  it("keeps one set: another world's, or another version's, goes when a set is begun", async () => {
    const store = new WorldStore(new IDBFactory());
    const sets = [on, { ...on, world: 'w-2' }, { ...on, water: 10 }, { ...on, alignment: 13 }];
    for (const o of sets) await store.saveLinks({ key: `${linkSet(o)}0`, links: [link(0)] });
    expect(await store.linkKeys()).toHaveLength(4);
    const shelf = new LinkShelf(store, linkSet(on));
    expect((await shelf.restore()).map((l) => l.id)).toEqual([0]);
    expect(await store.linkKeys()).toEqual([`${linkSet(on)}0`]);
  });

  it('is emptied by the write of the whole world, not of one without roads', async () => {
    const store = new WorldStore(new IDBFactory());
    const other = `${linkSet({ ...on, world: 'w-2' })}0`;
    await store.saveLinks({ key: `${linkSet(on)}0`, links: [link(0)] });
    await store.saveLinks({ key: other, links: [link(0)] });
    await store.save(world(on.world));
    expect(await store.linkKeys()).toHaveLength(2);
    await store.save(world(on.world, packAlignments(LINKS, R, { ms: 0, tiles: 0 })));
    expect(await store.linkKeys()).toEqual([other]);
    // Deleting a world and emptying the cache take the links too.
    await store.saveLinks({ key: `${linkSet(on)}0`, links: [link(0)] });
    await store.delete(on.world);
    expect(await store.linkKeys()).toEqual([other]);
    await store.clear();
    expect(await store.linkKeys()).toEqual([]);
  });

  it('gives up where there is no room, and makes room', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    let writes = 0;
    let dropped = 0;
    const store: LinkStore = {
      linkKeys: async () => [],
      loadLinks: async () => null,
      dropLinks: async () => void dropped++,
      saveLinks: async () => {
        writes++;
        throw new DOMException('full', 'QuotaExceededError');
      },
    };
    const shelf = new LinkShelf(store, linkSet(on));
    await shelf.restore();
    const al = await lay(TASKS, { onLink: (l) => shelf.keep(l) });
    await shelf.close();
    for (let i = 0; i < 200; i++) shelf.keep(link(i));
    await shelf.close();
    expect(isWhole(al, TASKS)).toBe(true);
    expect({ writes, dropped, warned: warn.mock.calls.length }).toEqual({
      writes: 1,
      dropped: 1,
      warned: 1,
    });
    warn.mockRestore();
  });

  it('holds nothing up where the browser never answers', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const never = () => new Promise<never>(() => undefined);
    const store: LinkStore = {
      linkKeys: never,
      loadLinks: never,
      dropLinks: never,
      saveLinks: never,
    };
    const shelf = new LinkShelf(store, linkSet(on), 5);
    expect(await shelf.restore()).toEqual([]);
    shelf.keep(link(0));
    await shelf.close();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
