/**
 * Lines walked after the world was shown (WP-2.124a: the trails up the peaks): a scene that takes
 * them late paints, clears and lists what one built with them from the start does, and only the
 * tiles they reach are touched.
 */
import { describe, expect, it } from 'vitest';
import { StorageBufferAttribute } from 'three/webgpu';
import { CubeGrid } from '../src/core/cubeGrid';
import { tileForDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { FarmlandWorld } from '../src/world/farmland';
import { packAlignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../src/world/networks/link';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { RiverTables } from '../src/render/common/water/riverTables';
import { InfraScene } from '../src/render/world/infra/infraScene';
import { PathTables, WALK_ROOM } from '../src/render/world/infra/pathTables';
import { uploadSpan } from '../src/render/world/infra/roadShading';
import type { SegmentBuffers } from '../src/render/world/infra/tunnelTables';
import { WalkTiles } from '../src/render/world/infra/walkTiles';
import { at, linkOf, R } from './madeWorld';

const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(64) });
const FOOT = CLASS_KEYS.indexOf('footpath');
const GOAT = CLASS_KEYS.indexOf('trail');

/** A line of `n` points over the plane that winds east from (x, y). */
const winding = (x: number, y: number, n: number) =>
  Array.from({ length: n }, (_, i) => at(x + i * 20, y + 60 * Math.sin(i / 6)));
const flat = (dirs: Vec3d[]) => Float64Array.from(dirs.flatMap((d) => [d.x, d.y, d.z]));
const pathOf = (dirs: Vec3d[], cls: number) =>
  linkOf(dirs, undefined, {
    network: NETWORK.Path,
    cls: new Uint8Array(dirs.length).fill(cls),
  });
const sceneOf = (links: ReturnType<typeof linkOf>[]) =>
  new InfraScene(
    w.graph,
    R,
    packAlignments(
      links.map((l, k) => ({ ...l, id: k, line: k })),
      R,
      { ms: 0, tiles: 0 },
    ),
  );

const old = winding(-3000, 0, 200);
const lines = [winding(-2000, 40, 150), winding(4000, 900, 60)];
const early = () => sceneOf([pathOf(old, FOOT), pathOf(lines[0]!, FOOT), pathOf(lines[1]!, GOAT)]);
const late = () => {
  const scene = sceneOf([pathOf(old, FOOT)]);
  const first = scene.addWalks([
    { points: flat(lines[0]!), soft: new Uint8Array(150).fill(1) },
    { points: flat(lines[1]!), soft: new Uint8Array(60) },
  ]);
  return { scene, first };
};

/** Tiles of each level that draws near the made ground: on the lines, beside them and far off. */
const tiles = (): TileKey[] =>
  [4, 6, 7, 8, 9, 11].flatMap((level) =>
    [-6000, -3000, -2000, 0, 2500, 4100, 5000, 9000].flatMap((x) =>
      [-4000, 0, 900, 3000].map((y) => tileForDirection(at(x, y), level)),
    ),
  );

describe('lines walked after the world was shown', () => {
  it('are painted and cleared as the record’s own paths', () => {
    const a = early();
    const b = late().scene;
    expect(b.pathSegments.count).toBe(a.pathSegments.count);
    // The record keeps its points as offsets in float32: under a millimeter.
    b.pathSegments.data.forEach((v, i) =>
      expect(Math.abs(v - a.pathSegments.data[i]!)).toBeLessThan(1e-9),
    );
    expect([...b.pathSegments.codes!]).toEqual([...a.pathSegments.codes!]);
    let clear = 0;
    let thin = 0;
    for (const line of lines)
      for (let i = 0; i < line.length - 1; i += 3)
        for (const off of [0, 0.6, 1, 1.6, 2.1, 5]) {
          const d = line[i]!.clone()
            .addScaled(new Vec3d(0, 1, 0), off / R)
            .normalize();
          expect(b.isClear(d)).toBe(a.isClear(d));
          expect(b.thinnedTree(d)).toBe(a.thinnedTree(d));
          clear += Number(a.isClear(d));
          thin += Number(a.thinnedTree(d));
        }
    expect(clear).toBeGreaterThan(50);
    expect(thin).toBeGreaterThan(5);
  });

  it('change kind where the ground does, and a chord holds one kind', () => {
    const scene = sceneOf([pathOf(old, FOOT)]);
    const n = 41;
    const straight = Array.from({ length: n }, (_, i) => at(i * 5, 7000));
    const soft = Uint8Array.from({ length: n }, (_, i) => Number(i >= 20));
    const first = scene.addWalks([{ points: flat(straight), soft }]);
    const { data, codes, count } = scene.pathSegments;
    // 100 m of each kind: one chord apiece.
    expect(count - first).toBe(2);
    expect(codes![first]).not.toBe(codes![first + 1]);
    expect(data[first * 8 + 6]!).toBeLessThan(data[(first + 1) * 8 + 6]!);
  });

  it('are listed under the tiles they reach as tables made anew list them', () => {
    const { scene, first } = late();
    const all = scene.pathSegments;
    const some = {
      count: first,
      data: all.data.slice(0, first * 8),
      codes: all.codes!.slice(0, first),
    };
    const base: SegmentBuffers = {
      segments: new Float32Array(16).fill(7),
      lists: Uint32Array.of(0, 1, 1),
    };
    const riversOf = (segments: typeof all) =>
      new RiverTables({ segments }, R, { coarseMinWidth: 30 });
    const anew = new PathTables(riversOf(all), base);
    const grown = new PathTables(riversOf(some), base, WALK_ROOM);
    const before = { segments: grown.segments.slice(), lists: grown.lists.slice() };
    const near = new WalkTiles(all, first, R);
    const spans = grown.append(all, first, R)!;
    expect(spans.segments.count).toBe((all.count - first) * 8);
    /** What a tile's fragments loop over, value by value. */
    const seen = (t: PathTables, key: TileKey) => {
      const { start, count } = t.rangeFor(key);
      return [...t.lists.subarray(start, start + count)].map((id) => [
        ...t.segments.subarray(id * 8, id * 8 + 8),
      ]);
    };
    let longest = 0;
    let untouched = 0;
    for (const key of tiles()) {
      const now = seen(grown, key);
      expect(now).toEqual(seen(anew, key));
      longest = Math.max(longest, now.length);
      if (key.level >= 6 && !near.touches(key, 200)) untouched++;
    }
    expect(longest).toBeGreaterThan(10);
    expect(untouched).toBeGreaterThan(10);
    // Everything written lies in the spans to upload, behind what was there.
    const outside = (
      a: ArrayLike<number>,
      b: ArrayLike<number>,
      s: { start: number; count: number },
    ) =>
      Array.from(a).every((v, i) => (i >= s.start && i < s.start + s.count) || Object.is(v, b[i]));
    expect(outside(grown.segments, before.segments, spans.segments)).toBe(true);
    expect(outside(grown.lists, before.lists, spans.lists)).toBe(true);
    // The base's own come first, as they were.
    expect([...grown.segments.subarray(0, 16)]).toEqual(new Array(16).fill(7));
  });

  it('change nothing where the tables have no room', () => {
    const { scene, first } = late();
    const all = scene.pathSegments;
    const some = {
      count: first,
      data: all.data.slice(0, first * 8),
      codes: all.codes!.slice(0, first),
    };
    const base: SegmentBuffers = { segments: new Float32Array(8), lists: new Uint32Array(1) };
    for (const room of [
      { segments: 3, lists: 100_000 },
      { segments: 10_000, lists: 3 },
    ]) {
      const tables = new PathTables(new RiverTables({ segments: some }, R), base, room);
      const was = { s: tables.segments.slice(), l: tables.lists.slice() };
      expect(tables.append(all, first, R)).toBeNull();
      expect(tables.segments).toEqual(was.s);
      expect(tables.lists).toEqual(was.l);
    }
  });

  it('split the fields as lines there from the start do', () => {
    const { scene, first } = late();
    const all = scene.pathSegments;
    const inputs = {
      graph: w.graph,
      maps: { ...w.world.maps, resolution: w.world.info.resolution },
      radius: R,
      seed: 7,
      fieldSeed: 1,
      habitability: () => 0,
    };
    const some = { count: first, data: all.data.slice(0, first * 8) };
    const a = new FarmlandWorld({ ...inputs, paths: all });
    const b = new FarmlandWorld({ ...inputs, paths: some });
    const at4 = lines[0]![40]!;
    expect(b.linesNear(at4, 0).length).toBeLessThan(a.linesNear(at4, 0).length);
    b.addPaths(all, first);
    for (const d of [at4, lines[1]![3]!, old[5]!])
      expect(b.linesNear(d, 0)).toEqual(a.linesNear(d, 0));
  });

  it('name the parts of tiles they reach by key', () => {
    const { scene, first } = late();
    const near = new WalkTiles(scene.pathSegments, first, R);
    const on = tileForDirection(lines[0]![70]!, 9);
    const off = tileForDirection(at(-9000, -9000), 9);
    expect(near.touches(on)).toBe(true);
    expect(near.touches(off)).toBe(false);
    expect(near.touchesPart(`${on.face}/${on.level}/${on.x}/${on.y}/12c`)).toBe(true);
    expect(near.touchesPart(`${off.face}/${off.level}/${off.x}/${off.y}/1/2`)).toBe(false);
  });

  it('go up with what else waits for the next draw', () => {
    const a = new StorageBufferAttribute(new Float32Array(400), 4);
    uploadSpan(a, 100, 40);
    uploadSpan(a, 300, 8);
    uploadSpan(a, 120, 40);
    uploadSpan(a, 0, 0);
    expect(a.updateRanges).toEqual([
      { start: 100, count: 60 },
      { start: 300, count: 8 },
    ]);
  });
});
