/**
 * Lines walked after the world was shown (WP-2.124a: the trails up the peaks): a scene that takes
 * them late paints, clears and lists what one built with them from the start does, and only the
 * tiles they reach are touched.
 */
import { describe, expect, it } from 'vitest';
import { StorageBufferAttribute } from 'three/webgpu';
import { cubeFaceUvToDirection, directionToCubeFace } from '../src/core/coords';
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
import { tileNumber } from '../src/core/tileNumber';
import { forTilesAround } from '../src/render/common/water/riverTables';
import { partTile, WalkTiles } from '../src/render/world/infra/walkTiles';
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

describe('the footpaths laid after the world was shown (WP-2.174b)', () => {
  it('are painted and cleared as those it opened with', () => {
    const paths = [pathOf(old, FOOT), pathOf(lines[0]!, FOOT), pathOf(lines[1]!, GOAT)];
    const eager = sceneOf(paths);
    const scene = sceneOf(paths.slice(0, 1));
    const had = scene.pathSegments.count;
    const part = packAlignments(
      paths.slice(1).map((l, k) => ({ ...l, id: k + 1, line: k + 1 })),
      R,
      { ms: 0, tiles: 0 },
    );
    expect(scene.addWalks([], part)).toBe(had);
    expect(eager.pathSegments.count).toBeGreaterThan(had);
    expect(scene.pathSegments).toEqual(eager.pathSegments);
    const clear = (s: InfraScene) =>
      lines
        .flat()
        .flatMap((d) => [
          d,
          d
            .clone()
            .add(new Vec3d(8 / R, 0, 0))
            .normalize(),
        ])
        .map((d) => s.isClear(d));
    expect(clear(scene)).toEqual(clear(eager));
    expect(new Set(clear(scene)).size).toBe(2);
  });
});

describe('a part of a tile', () => {
  it('is the finer tile there, by the trees’ keys and the cover’s', () => {
    expect(partTile('3/11/1000/7/10', 2)).toEqual({ face: 3, level: 12, x: 2001, y: 14 });
    expect(partTile('3/11/1000/7/01c', 2)).toEqual({ face: 3, level: 12, x: 2000, y: 15 });
    expect(partTile('0/10/5/6/7/3', 8)).toEqual({ face: 0, level: 13, x: 47, y: 51 });
  });
});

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

  it('round the bends of a goat path, whose paint keeps an even width where bends are close', () => {
    const paint = (corners: [number, number][], soft: 0 | 1) => {
      const scene = sceneOf([pathOf(old, FOOT)]);
      const dirs = corners.map(([x, y]) => at(x, 7000 + y));
      const first = scene.addWalks([
        { points: flat(dirs), soft: new Uint8Array(corners.length).fill(soft) },
      ]);
      const { data, count } = scene.pathSegments;
      const chords = Array.from({ length: count - first }, (_, k) => {
        const s = (first + k) * 8;
        const end = (o: number) => new Vec3d(data[s + o]!, data[s + o + 1]!, data[s + o + 2]!);
        return { a: end(0), b: end(3), wide: [data[s + 6]!, data[s + 7]!] };
      });
      const turns = chords.slice(1).map((c, k) => {
        const [u, v] = [chords[k]!, c].map((q) => q.b.clone().sub(q.a).normalize());
        return Math.acos(Math.min(1, u!.dot(v!)));
      });
      return { dirs, chords, sharpest: Math.max(...turns) };
    };
    const corner: [number, number][] = [
      [0, 0],
      [60, 0],
      [60, 60],
    ];
    const goat = paint(corner, 0);
    expect(goat.sharpest).toBeLessThan((30 * Math.PI) / 180);
    // From end to end without a gap, the walked corner within the worn ground.
    expect(goat.chords[0]!.a.distanceTo(goat.dirs[0]!) * R).toBeLessThan(1e-3);
    expect(goat.chords.at(-1)!.b.distanceTo(goat.dirs[2]!) * R).toBeLessThan(1e-3);
    goat.chords.slice(1).forEach((c, k) => {
      expect(c.a.distanceTo(goat.chords[k]!.b)).toBe(0);
      expect(c.wide[0]).toBe(goat.chords[k]!.wide[1]);
    });
    const widths = goat.chords.flatMap((c) => c.wide);
    const [narrow, most] = [Math.min(...widths), Math.max(...widths)];
    expect(goat.chords[0]!.wide[0]).toBe(narrow);
    expect(most).toBeGreaterThan(narrow);
    const near = Math.min(...goat.chords.map((c) => c.a.distanceTo(goat.dirs[1]!) * R));
    expect(near).toBeGreaterThan(0.3);
    expect(near).toBeLessThan(most / 2 + 0.15);
    // A footpath keeps the line it was given.
    expect(paint(corner, 1).chords).toHaveLength(2);
    // Two bends 5 m apart: both round, and one width all along, never a wide block.
    const close = paint(
      [
        [0, 0],
        [60, 0],
        [60, 5],
        [120, 5],
      ],
      0,
    );
    expect(close.sharpest).toBeLessThan((30 * Math.PI) / 180);
    expect(new Set(close.chords.flatMap((c) => c.wide)).size).toBe(1);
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
    /** The parts of tile `on`, 8 to a side, that the lines reach by key and by their own tile. */
    const parts = Array.from({ length: 64 }, (_, k) => [k % 8, k >> 3] as const);
    const key = `${on.face}/${on.level}/${on.x}/${on.y}`;
    const reached = parts.filter(([i, j]) => near.touchesKey(`${key}/${i}/${j}`, 8));
    expect(reached).toEqual(parts.filter(([i, j]) => near.touchesPart(on, i, j, 8)));
    // A line reaches a strip of the tile, and the rest of it stands.
    expect(reached.length).toBeGreaterThan(3);
    expect(reached.length).toBeLessThan(40);
    const under = tileForDirection(lines[0]![70]!, 12);
    expect(near.touchesPart(on, under.x - on.x * 8, under.y - on.y * 8, 8)).toBe(true);
    // The trees' parts are named without a slash, a crest's with a letter behind.
    const half = tileForDirection(lines[0]![70]!, 10);
    const part = `${half.x - on.x * 2}${half.y - on.y * 2}`;
    expect(near.touchesKey(`${key}/${part}c`, 2)).toBe(true);
    expect(near.touchesKey(`${off.face}/${off.level}/${off.x}/${off.y}/1/0`, 8)).toBe(false);
  });

  it('name the tiles that every segment on its own names, at every level and reach', () => {
    const { scene, first } = late();
    const lines2 = scene.pathSegments;
    const near = new WalkTiles(lines2, first, R);
    let [on, off] = [0, 0];
    for (const [level, reach] of [
      [6, 100],
      [8, 30],
      [9, 12],
      [9, 256],
      [12, 4],
    ] as const) {
      const all = new Set<number>();
      for (let s = first; s < lines2.count; s++) {
        const p = [...lines2.data.slice(s * 8, s * 8 + 6)];
        const [a, b] = [new Vec3d(p[0], p[1], p[2]), new Vec3d(p[3], p[4], p[5])];
        forTilesAround(a, b, level, reach, R, (t) => void all.add(t));
      }
      for (let x = -4000; x <= 7000; x += 97)
        for (let y = -400; y <= 1200; y += 160) {
          const t = tileForDirection(at(x, y), level);
          const has = all.has(tileNumber(t));
          if (near.touches(t, reach) !== has) expect.fail(`level ${level} at ${x}, ${y}`);
          if (has) on++;
          else off++;
        }
    }
    expect(Math.min(on, off)).toBeGreaterThan(300);
  });

  it('name the nodes of the carpet within reach of them, and no others', () => {
    const { scene, first } = late();
    const near = new WalkTiles(scene.pathSegments, first, R);
    const line = lines[1]!;
    const uv = directionToCubeFace(line[20]!);
    const scale = ((Math.PI / 2) * R) / 1;
    const n = 121;
    const [i0, j0] = [Math.floor(uv.u * scale) - 60, Math.floor(uv.v * scale) - 60];
    const nodes = near.nodes(uv.face, scale, i0, j0, n, 2);
    expect(nodes.size).toBeGreaterThan(300);
    expect(nodes.size).toBeLessThan(n * n * 0.12);
    // Each node by its true way to the line: all within 2 m are named, none beyond 6 m.
    const at2 = new Vec3d();
    const s = scene.pathSegments;
    for (let k = 0; k < n * n; k += 7) {
      const node = cubeFaceUvToDirection(
        uv.face,
        (i0 + (k % n)) / scale,
        (j0 + Math.floor(k / n)) / scale,
      );
      let d = 1e9;
      for (let q = first; q < s.count; q++) {
        const a = new Vec3d(
          ...(s.data.subarray(q * 8, q * 8 + 3) as unknown as [number, number, number]),
        );
        const b = new Vec3d(
          ...(s.data.subarray(q * 8 + 3, q * 8 + 6) as unknown as [number, number, number]),
        );
        const way = b.clone().sub(a);
        const t = Math.max(0, Math.min(1, at2.copy(node).sub(a).dot(way) / way.dot(way)));
        d = Math.min(d, a.addScaled(way, t).distanceTo(node) * R);
      }
      if (d < 2) expect(nodes.has(k)).toBe(true);
      if (d > 6) expect(nodes.has(k)).toBe(false);
    }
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
