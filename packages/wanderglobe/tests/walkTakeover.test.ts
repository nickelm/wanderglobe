/**
 * What the world view does with a line walked after the world was shown (WP-2.124a): every layer
 * that keeps off a path is told of it, each drops what the line reaches and nothing else, and the
 * tiles it made stale are built again. The layers' own methods on made records: no GPU.
 */
import { describe, expect, it, vi } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { roomForPaths, WALK_ROOM } from '../src/render/world/infra/pathTables';
import { WalkTiles } from '../src/render/world/infra/walkTiles';
import { FieldBoundaryLayer } from '../src/render/world/fields/boundaryLayer';
import { ForestLayer } from '../src/render/world/forest/forestLayer';
import { GrassLayer } from '../src/render/world/ground/grassLayer';
import { GROUND_KIT } from '../src/render/world/ground/coverKit';
import { GroundCoverLayer } from '../src/render/world/ground/groundCoverLayer';
import { TerrainRenderer } from '../src/render/world/terrain/terrainRenderer';
import { WorldScene } from '../src/render/world/worldScene';
import { at, R } from './madeWorld';

/** A line 200 m long, and tiles on it and beside it. */
const line = { points: new Float64Array(33), soft: new Uint8Array(11) };
for (let i = 0; i <= 10; i++) {
  const d = at(i * 20, 0);
  line.points.set([d.x, d.y, d.z], i * 3);
}
const segments = (() => {
  const data = new Float64Array(80);
  for (let i = 0; i < 10; i++) data.set(line.points.subarray(i * 3, i * 3 + 6), i * 8);
  return { count: 10, data, fields: 8 };
})();
const walks = () => new WalkTiles(segments, 0, R);
const partOf = (level: number, split: number, x: number, y: number) => {
  const d = at(x, y);
  const t = tileForDirection(d, level);
  const p = tileForDirection(d, level + Math.log2(split));
  return { t, i: p.x - t.x * split, j: p.y - t.y * split };
};

describe('the paths laid after the world was shown', () => {
  it('have room behind a world’s own, a quarter of what is still to be laid', () => {
    const none = roomForPaths(0);
    expect(none).toEqual(WALK_ROOM);
    const some = roomForPaths(15_000_000);
    expect(some.segments - none.segments).toBe(150_000);
    expect(some.lists).toBeGreaterThan(4 * 150_000);
    // With the tracks, 16 MB at most (WP-2.191a).
    const most = roomForPaths(1e9);
    expect(most).toEqual(roomForPaths(75_000_000));
    expect(most.segments * 32 + most.lists * 4).toBeLessThan(18e6);
  });
});

describe('the layers of a view that takes a walk', () => {
  it('are all told of it, with the lines it added', () => {
    const near: Record<string, WalkTiles[]> = {};
    const layer = (name: string) => ({
      dropNear: (w: WalkTiles) => (near[name] ??= []).push(w),
    });
    const infra = {
      addWalks: vi.fn(() => 4),
      pathSegments: { count: 14, data: new Float64Array(14 * 8), fields: 8 },
      radius: R,
    } as unknown as InfraScene;
    const world = { infra, farmland: { addPaths: vi.fn() } };
    const terrain = { currentWorld: world, addWalks: vi.fn(() => true), setWorld: vi.fn() };
    const scene = {
      terrain,
      forest: layer('forest'),
      groundCover: layer('cover'),
      forestFloor: layer('floor'),
      grass: layer('grass'),
      fieldBoundaries: layer('fields'),
    };
    const add = () => WorldScene.prototype.addWalks.call(scene as unknown as WorldScene, [line]);
    expect(add()).toBe(false);
    expect(infra.addWalks).toHaveBeenCalledWith([line], null, []);
    expect(world.farmland.addPaths).toHaveBeenCalledWith(infra.pathSegments, 4);
    expect(terrain.addWalks).toHaveBeenCalledWith(4, near.forest![0]);
    expect(Object.keys(near).sort()).toEqual(['cover', 'fields', 'floor', 'forest', 'grass']);
    expect(terrain.setWorld).not.toHaveBeenCalled();
    // No room in the tables: the world is set again.
    terrain.addWalks.mockReturnValue(false);
    expect(add()).toBe(true);
    expect(terrain.setWorld).toHaveBeenCalledWith(world);
  });

  it('place the parts of tiles the line reaches anew, which stand until then: trees and cover', () => {
    const here = partOf(9, 2, 100, 0);
    const beside = { ...here, i: 1 - here.i };
    const off = partOf(9, 2, 100, 5000);
    const key = ({ t, i, j }: typeof here) => `${tileKeyString(t)}/${i}${j}`;
    const keys = [key(here), `${key(here)}c`, key(off)];
    const forest = Object.assign(Object.create(ForestLayer.prototype) as object, {
      building: new Map(keys.map((k) => [k, 0])),
      tiles: new Map(keys.map((k) => [k, { origin: k, lists: [] }])),
      old: new Set<string>(),
      enabled: true,
      dispose: vi.fn(),
    });
    ForestLayer.prototype.dropNear.call(forest as unknown as ForestLayer, walks());
    expect([...forest.tiles.keys()]).toEqual(keys);
    expect([...forest.old]).toEqual(keys.slice(0, 2));
    expect([...forest.building.keys()]).toEqual([key(off)]);
    expect(forest.dispose).not.toHaveBeenCalled();
    // The obstacle records keep theirs until the new trees are in.
    const placed = ({ t, i, j }: typeof here) =>
      ForestLayer.prototype.placed.call(forest as unknown as ForestLayer, t, i, j);
    expect(placed(here)).toBeNull();
    expect(placed(off)).not.toBeNull();
    expect(key(beside)).not.toBe(key(here));

    // The cover's chunks are 8 to a side: one 500 m off, in the same tile or the next, stands.
    const chunk = (x: number, y: number) => {
      const { t, i, j } = partOf(9, 8, x, y);
      return `${tileKeyString(t)}/${i}/${j}`;
    };
    const [on, far] = [chunk(100, 0), chunk(100, 500)];
    const cover = Object.assign(Object.create(GroundCoverLayer.prototype) as object, {
      kit: GROUND_KIT,
      building: new Map([
        [on, 0],
        [far, 0],
      ]),
      chunks: new Map([
        [on, 0],
        [far, 0],
      ]),
      stale: new Set<string>(),
      enabled: true,
      dirty: false,
    });
    GroundCoverLayer.prototype.dropNear.call(cover as unknown as GroundCoverLayer, walks());
    expect([...cover.chunks.keys()]).toEqual([on, far]);
    expect([...cover.stale]).toEqual([on]);
    expect([...cover.building.keys()]).toEqual([far]);
    expect(cover.dirty).toBe(false);
    const { t, i, j } = partOf(9, 8, 100, 0);
    const kept = GroundCoverLayer.prototype.placed.call(
      cover as unknown as GroundCoverLayer,
      t,
      i,
      j,
    );
    expect(kept).toBeNull();
  });

  it('build the fields it may cross anew, which stand until then', () => {
    const chunk = (x: number, y: number) => tileKeyString(tileForDirection(at(x, y), 11));
    const [on, far] = [chunk(100, 0), chunk(100, 4000)];
    const chunks = new Map([
      [on, { slot: 1 }],
      [far, { slot: 2 }],
    ]);
    const dropped: string[] = [];
    const fields = Object.assign(Object.create(FieldBoundaryLayer.prototype) as object, {
      stale: new Set<string>(),
      retry: new Map([[on, 9]]),
      freeSlots: [3],
      job: {},
      cells: new Map([['a', null]]),
      chunks,
      settled: true,
      drop: (key: string) => {
        dropped.push(key);
        chunks.delete(key);
      },
    });
    FieldBoundaryLayer.prototype.dropNear.call(fields as unknown as FieldBoundaryLayer, walks());
    expect(dropped).toEqual([]);
    expect([...fields.stale]).toEqual([on]);
    expect([...chunks.keys()]).toEqual([on, far]);
    // Scanned again, and the cells looked at anew, with the line among them.
    expect([fields.settled, fields.job, fields.cells.size]).toEqual([false, null, 0]);
    // The new one takes the old one's place.
    const adopt = (FieldBoundaryLayer.prototype as unknown as Record<string, unknown>).adopt as (
      key: string,
      chunk: unknown,
    ) => void;
    adopt.call(fields, on, { blocks: [] });
    expect(dropped).toEqual([on]);
    expect(chunks.get(on)!.slot).toBe(3);
  });

  it('look again at the carpet near the line, and keep the rest of it', () => {
    const scale = ((Math.PI / 2) * R) / 1;
    const n = 121;
    const t = tileForDirection(at(100, 0), 14);
    const uv = { u: (t.x + 0.5) / 2 ** 14, v: (t.y + 0.5) / 2 ** 14 };
    const [i0, j0] = [Math.floor(uv.u * scale) - 60, Math.floor(uv.v * scale) - 60];
    const field = { face: t.face, scale, i0, j0, n };
    const picked: number[] = [];
    const grass = {
      field,
      requeue: (_f: unknown, which: (k: number) => boolean) => {
        for (let k = 0; k < n * n; k++) if (which(k)) picked.push(k);
      },
    };
    GrassLayer.prototype.dropNear.call(grass as unknown as GrassLayer, walks());
    expect(grass.field).toBe(field);
    expect(picked.length).toBeGreaterThan(100);
    expect(picked.length).toBeLessThan(n * n * 0.12);
    for (const k of picked) {
      const d = cubeFaceUvToDirection(
        t.face,
        (i0 + (k % n)) / scale,
        (j0 + Math.floor(k / n)) / scale,
      );
      // North of the line, which runs east at y = 0.
      expect(Math.abs(d.dot(at(0, 1).sub(at(0, 0)).normalize())) * R).toBeLessThan(8);
    }
  });

  it('build a tile again that the walk made stale, once, when there is time for it', () => {
    const [a, b]: TileKey[] = [
      tileForDirection(at(100, 0), 12),
      tileForDirection(at(100, 900), 12),
    ];
    const terrain = {
      stale: new Set([tileKeyString(a!)]),
      canBuild: vi.fn(() => false),
      requestData: vi.fn(),
    };
    const built: TileKey[] = [];
    let time = 0;
    type Renew = (
      tiles: readonly TileKey[],
      there: () => boolean,
      lease: { next(): boolean },
      build: (t: TileKey) => boolean,
    ) => void;
    const renew = () =>
      (TerrainRenderer.prototype as unknown as { renew: Renew }).renew.call(
        terrain,
        [b!, a!],
        () => true,
        { next: () => time-- > 0 },
        (t) => built.push(t) > 0,
      );
    renew();
    expect(terrain.requestData).toHaveBeenCalledWith(a, 0);
    terrain.canBuild.mockReturnValue(true);
    renew();
    expect(built).toEqual([]);
    time = 5;
    renew();
    renew();
    expect(built).toEqual([a]);
  });
});
