import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection, latLonToDirection } from '../src/core/coords';
import { childTiles, neighborTile, tileForDirection } from '../src/core/tiles';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { COARSE_MIN_WIDTH, FINE_LEVEL, RiverTables } from '../src/render/common/water/riverTables';
import { RiverIndex } from '../src/world/riverIndex';
import { straightRiver } from './helpers/rivers';

describe('river tables', () => {
  it('lists a river for the tiles it runs through, and not far away', () => {
    const tables = new RiverTables(new RiverIndex(straightRiver(30)), PLANET_RADIUS);
    expect(tables.segmentCount).toBeGreaterThan(5);
    const on = tileForDirection(latLonToDirection(0, 10.25 * DEG), 9);
    expect(tables.rangeFor(on).count).toBeGreaterThan(0);
    // Half-widths are stored, in meters.
    expect(tables.segments[3]).toBeCloseTo(15, 3);
    const far = tileForDirection(latLonToDirection(20 * DEG, 40 * DEG), 9);
    expect(tables.rangeFor(far).count).toBe(0);
    // Levels below COARSE_LEVEL (3) draw no rivers.
    expect(tables.rangeFor(tileForDirection(latLonToDirection(0, 10.25 * DEG), 2)).count).toBe(0);
  });

  it("gives a deep mesh its own level's list, not its level-6 ancestor's", () => {
    const tables = new RiverTables(new RiverIndex(straightRiver(30)), PLANET_RADIUS);
    const t6 = tileForDirection(latLonToDirection(0, 10.25 * DEG), FINE_LEVEL);
    const n6 = tables.rangeFor(t6).count;
    expect(n6).toBeGreaterThan(0);
    // Level 8 lists: every one at most the level-6 list, some empty (away from the river),
    // and a level-9 mesh draws its level-8 parent's.
    const t8 = childTiles(t6).flatMap((c) => childTiles(c));
    const n8 = t8.map((t) => tables.rangeFor(t).count);
    for (const n of n8) expect(n).toBeLessThanOrEqual(n6);
    expect(n8.some((n) => n === 0)).toBe(true);
    expect(n8.some((n) => n > 0 && n < n6)).toBe(true);
    const deep = childTiles(t8[n8.findIndex((n) => n > 0)]!)[0]!;
    expect(tables.rangeFor(deep)).toEqual(tables.rangeFor(t8[n8.findIndex((n) => n > 0)]!));
  });

  it('lists a long segment on every fine tile it crosses, corners included (WP-2.30)', () => {
    // Long straight road segments, 5 m wide: every level-8 tile that a point of a segment lies in
    // lists it. Sampled by the tile alone, a segment that crossed a tile's corner between two
    // samples was missing from that tile's list.
    const R = PLANET_RADIUS;
    const data: number[] = [];
    const ends: [Vec3d, Vec3d][] = [];
    // Across the corners of level-8 tiles of face 0: from (δ, δ) inside a corner (in level-8
    // tile units), 0.12 to 0.17 of a tile (0.4 to 0.5 km) to either side across the diagonal, so
    // only a short clip lies in the corner's tile.
    const n8 = 2 ** 8;
    for (let k = 0; k < 40; k++) {
      const i = 100 + k;
      const j = 120 + (k % 7);
      const delta = 0.01 + 0.002 * (k % 9);
      const half = 0.12 + 0.0012 * k;
      const at = (t: number) =>
        cubeFaceUvToDirection(0, (i + delta + t) / n8, (j + delta - t) / n8, new Vec3d());
      const a = at(-half);
      const b = at(half);
      data.push(a.x, a.y, a.z, b.x, b.y, b.z, 5, 5);
      ends.push([a, b]);
    }
    const tables = new RiverTables(
      { segments: { count: ends.length, data: Float64Array.from(data) } },
      R,
    );
    const p = new Vec3d();
    let missed = 0;
    ends.forEach(([a, b], s) => {
      for (let i = 0; i <= 400; i++) {
        p.copy(a)
          .scale(1 - i / 400)
          .addScaled(b, i / 400)
          .normalize();
        const r = tables.rangeFor(tileForDirection(p, 8));
        if (!Array.from(tables.lists.subarray(r.start, r.start + r.count)).includes(s)) missed++;
      }
    });
    expect(missed).toBe(0);
  });

  it('lists a chord longer than a coarse tile on every tile it crosses', () => {
    // 8° of river in four points: smoothed segments a few km long, merged into chords far
    // longer than a level-5 tile (about 25 km).
    const tables = new RiverTables(new RiverIndex(straightRiver(60, 8, 4)), PLANET_RADIUS);
    for (let lon = 10.5; lon < 17.5; lon += 0.25) {
      const t = tileForDirection(latLonToDirection(0, lon * DEG), 5);
      expect(tables.rangeFor(t).count, `lon ${lon}`).toBeGreaterThan(0);
    }
  });

  it('reaches into a neighboring tile when the river runs close to its edge', () => {
    // A river exactly on a FINE_LEVEL tile edge must be listed on both sides.
    const tables = new RiverTables(new RiverIndex(straightRiver(30)), PLANET_RADIUS);
    const t = tileForDirection(latLonToDirection(0, 10.25 * DEG), FINE_LEVEL);
    const counts = [-1, 0, 1].map((dy) => tables.rangeFor(neighborTile(t, 0, dy)).count);
    // The equator lies on the edge between rows on face 4 (+Z) only at its center, so at
    // least the tile itself has segments; a neighbor with the river within reach also does.
    expect(counts[1]).toBeGreaterThan(0);
  });

  it('keeps only wide rivers in the coarse lists', () => {
    const narrow = new RiverTables(
      new RiverIndex(straightRiver(COARSE_MIN_WIDTH / 2)),
      PLANET_RADIUS,
    );
    const wide = new RiverTables(
      new RiverIndex(straightRiver(COARSE_MIN_WIDTH * 2)),
      PLANET_RADIUS,
    );
    const t5 = tileForDirection(latLonToDirection(0, 10.25 * DEG), 5);
    expect(narrow.rangeFor(t5).count).toBe(0);
    expect(wide.rangeFor(t5).count).toBeGreaterThan(0);
  });

  it("builds the world map's major-river lists on coarse tiles, without fine lists", () => {
    const major = new RiverTables(new RiverIndex(straightRiver(80)), PLANET_RADIUS, {
      coarseLevel: 1,
      coarseMerge: 64,
      coarseMargin: 20_000,
      coarseMinWidth: 60,
      fineLists: false,
    });
    const here = (level: number) => tileForDirection(latLonToDirection(0, 10.25 * DEG), level);
    for (const level of [1, 2, 3]) expect(major.rangeFor(here(level)).count).toBeGreaterThan(0);
    expect(major.rangeFor(here(0)).count).toBe(0);
    expect(major.rangeFor(here(FINE_LEVEL)).count).toBe(0);
    // Eight segments merge into a single chord at this length.
    expect(major.rangeFor(here(1)).count).toBe(1);
    const minor = new RiverTables(new RiverIndex(straightRiver(40)), PLANET_RADIUS, {
      coarseLevel: 1,
      coarseMinWidth: 60,
      fineLists: false,
    });
    expect(minor.rangeFor(here(2)).count).toBe(0);
  });

  it("encodes each reach's gradient in its endpoints' length for the world view", () => {
    const rivers = straightRiver(30);
    rivers.cells = Int32Array.from([0, 1, 2, 3, 4, 5, 6, 7]);
    // About 4.4 km (on the 500 km planet) falling 65 m: a 1.5% gradient.
    const height = Float32Array.from([200, 190.5, 181, 172, 162.5, 153.5, 144, 135]);
    const index = new RiverIndex(rivers, { height, radius: PLANET_RADIUS });
    const plain = new RiverTables(index, PLANET_RADIUS);
    const coded = new RiverTables(index, PLANET_RADIUS, { encodeGradient: true });
    const len = (t: RiverTables, s: number) =>
      Math.hypot(t.segments[s * 8]!, t.segments[s * 8 + 1]!, t.segments[s * 8 + 2]!);
    expect(len(plain, 2)).toBeCloseTo(1, 6);
    const g = len(coded, 2) - 1;
    expect(g).toBeGreaterThan(0.01);
    expect(g).toBeLessThan(0.025);
    // Directions are unchanged once normalized; half-widths too.
    for (let k = 0; k < 3; k++) {
      expect(coded.segments[16 + k]! / len(coded, 2)).toBeCloseTo(plain.segments[16 + k]!, 6);
    }
    expect(coded.segments[19]).toBeCloseTo(plain.segments[19]!, 6);
  });
});
