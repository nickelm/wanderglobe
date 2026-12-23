import { describe, expect, it } from 'vitest';
import { neighborTile, tileForDirection, tileKeyString } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import type { Vec3d } from '../src/core/vec3d';
import { chordEnd } from '../src/render/common/water/chords';
import {
  WATER_LISTS,
  WATER_WORDS,
  WaterTables,
  WREC,
} from '../src/render/common/water/waterTables';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { ChannelType, EX_FLAGS } from '../src/world/water/types';
import { curve, PlannedByHand } from './helpers/plannedRivers';

const R = PLANET_RADIUS;
const F = RIVER_SEGMENT_FIELDS;

const tileAt = (p: Vec3d, level: number): TileKey => tileForDirection(p, level);

/** The records a range names. */
function recordsOf(t: WaterTables, r: { start: number; count: number }): number[][] {
  return Array.from({ length: r.count }, (_, i) => {
    const id = r.start >= t.lists.length ? r.start - t.lists.length + i : t.lists[r.start + i]!;
    return [...t.records.subarray(id * WATER_WORDS, (id + 1) * WATER_WORDS)];
  });
}

/** The distance (m) from the point `p` to the nearest record's line. */
function gapTo(p: Vec3d, records: number[][]): number {
  let best = Infinity;
  for (const r of records) {
    const u = [r[4]! - r[0]!, r[5]! - r[1]!, r[6]! - r[2]!];
    const q = [p.x * R - r[0]!, p.y * R - r[1]!, p.z * R - r[2]!];
    const uu = u[0]! ** 2 + u[1]! ** 2 + u[2]! ** 2;
    const t = Math.min(1, Math.max(0, (q[0]! * u[0]! + q[1]! * u[1]! + q[2]! * u[2]!) / uu));
    best = Math.min(best, Math.hypot(q[0]! - t * u[0]!, q[1]! - t * u[1]!, q[2]! - t * u[2]!));
  }
  return best;
}

const line = curve(12, 30, 200, 90, 160);

describe('water tables', () => {
  it('draws a river within its tolerance at every level, on every tile it runs through', () => {
    const t = new WaterTables(new PlannedByHand().river(line, 120), R, 4096);
    const L = WATER_LISTS;
    const levels = [...L.coarse, ...L.fine, 12];
    for (const level of levels) {
      const i = L.fine.indexOf(Math.min(level, 10));
      const tolerance = i >= 0 ? L.fineTolerance[i]! : L.coarseTolerance[L.coarse.indexOf(level)]!;
      for (const p of line) {
        const records = recordsOf(t, t.rangeFor(tileAt(p, level)));
        expect(records.length).toBeGreaterThan(0);
        // Half a meter for float32 and the chords' sag under the sphere.
        expect(gapTo(p, records)).toBeLessThan(tolerance + 0.5);
      }
    }
    // Coarser lists hold fewer chords than the river's segments, the finest one a few.
    const deep = t.rangeFor(tileAt(line[60]!, 10)).count;
    expect(deep).toBeLessThan(20);
    expect(t.staticCount).toBeLessThan(200);
  });

  it('keeps what a reach is: half-widths, level, clock, type, sediment and speed', () => {
    const t = new WaterTables(new PlannedByHand().river(line, 120), R, 4096);
    const r = recordsOf(t, t.rangeFor(tileAt(line[40]!, 10)))[0]!;
    expect(r[WREC.halfA]).toBe(60);
    expect(r[WREC.halfB]).toBe(60);
    // The drawn level is the stepped one, a meter lower with each segment.
    expect(r[WREC.surfA]! - r[WREC.surfB]!).toBeCloseTo(1, 4);
    expect(r[WREC.turnsB]! - r[WREC.turnsA]!).toBe(1);
    expect(r[WREC.type]).toBe(ChannelType.Meandering);
    expect(r[WREC.phase]).toBe(0.25);
    expect(Math.floor(r[WREC.silt]!)).toBe(230);
    expect((r[WREC.silt]! % 1) * 16).toBeCloseTo(1.5, 2);
  });

  it('draws streams from level 8, made when a tile asks, and no water in lakes and the sea', () => {
    const planned = new PlannedByHand(curve(12.004, 30, 60, 60, 20))
      .river(line, 120)
      .river(curve(12.01, 30, 60, 90, 0), 80, ChannelType.Straight | EX_FLAGS.drowned);
    const t = new WaterTables(planned, R, 4096);
    const p = line[8]!;
    const streams = (level: number) =>
      recordsOf(t, t.rangeFor(tileAt(p, level))).filter((r) => r[WREC.type]! & EX_FLAGS.stream);
    expect(streams(6)).toHaveLength(0);
    expect(streams(7)).toHaveLength(0);
    expect(streams(8).length).toBeGreaterThan(0);
    for (const level of [4, 6, 8, 10])
      for (const r of recordsOf(t, t.rangeFor(tileAt(p, level))))
        expect(r[WREC.type]! & EX_FLAGS.drowned).toBe(0);
  });

  it('gives two tiles the same chords where a river crosses from one to the other', () => {
    const t = new WaterTables(new PlannedByHand().river(line, 60), R, 8192);
    for (const level of [6, 7, 8]) {
      for (let i = 0; i + 1 < line.length; i++) {
        const a = tileAt(line[i]!, level);
        const b = tileAt(line[i + 1]!, level);
        if (tileKeyString(a) === tileKeyString(b)) continue;
        const keys = (k: TileKey) =>
          new Set(recordsOf(t, t.rangeFor(k)).map((r) => r.slice(0, 8).join()));
        const ka = keys(a);
        expect([...keys(b)].filter((k) => ka.has(k)).length).toBeGreaterThan(0);
      }
    }
  });

  it('keeps the lists of living tiles in place and reuses the rest, the longest unused first', () => {
    const planned = new PlannedByHand().river(line, 60);
    const t = new WaterTables(planned, R, 60);
    const wrote: [number, number][] = [];
    t.onWrite = (first, count) => void wrote.push([first, count]);
    const held = tileAt(line[20]!, 10);
    const range = t.acquire(held);
    const before = recordsOf(t, range);
    expect(wrote).toEqual([
      [(range.start - t.lists.length) * WATER_WORDS, range.count * WATER_WORDS],
    ]);
    for (const p of line) t.rangeFor(tileAt(p, 10));
    expect(t.stats.evicted).toBeGreaterThan(0);
    expect(t.stats.refused).toBe(0);
    expect(t.stats.records).toBeLessThanOrEqual(60);
    expect(t.rangeFor(held)).toEqual(range);
    expect(recordsOf(t, range)).toEqual(before);
    // Given back, its room goes to others: the whole pool is one run again.
    t.release(held);
    const made = t.stats.built;
    for (const p of line) t.rangeFor(tileAt(p, 10));
    t.rangeFor(held);
    expect(t.stats.built).toBeGreaterThan(made);
  });

  it('refuses a list without room for it, and makes it when room comes', () => {
    const t = new WaterTables(new PlannedByHand().river(line, 60), R, 24);
    const tiles = [
      ...new Map(line.map((p) => [tileKeyString(tileAt(p, 10)), tileAt(p, 10)])).values(),
    ];
    const ranges = tiles.map((k) => t.acquire(k));
    const refused = ranges.findIndex((r) => r.count === 0);
    expect(refused).toBeGreaterThan(0);
    expect(t.stats.refused).toBeGreaterThan(0);
    // A second mesh over the refused list, and the first gone: the second's pin stays.
    const k = tiles[refused]!;
    for (let i = 0; i < refused; i++) t.release(tiles[i]!);
    const second = t.acquire(k);
    expect(second.count).toBeGreaterThan(0);
    t.release(k);
    const records = recordsOf(t, second);
    for (const p of line) t.rangeFor(tileAt(p, 10));
    expect(recordsOf(t, second)).toEqual(records);
    // A tile the tables never saw is no error.
    t.release(neighborTile(tileAt(line[0]!, 9), 3, 3));
  });
});

describe('chords', () => {
  it('ends a run at a gap, a bend, a change of width and its length', () => {
    const straight = curve(0, 10, 12, 100, 0);
    const data = (line: Vec3d[], width: (i: number) => number) =>
      line.slice(1).flatMap((b, i) => {
        const a = line[i]!;
        return [a.x, a.y, a.z, b.x, b.y, b.z, width(i), width(i + 1), 0, 0, 0, 0];
      });
    const even = data(straight, () => 20);
    const limits = { tolerance: 2, length: 1e5 };
    expect(chordEnd(even, F, 0, 12, R, limits)).toBe(11);
    expect(chordEnd(even, F, 0, 12, R, { ...limits, length: 450 })).toBe(3);
    expect(chordEnd(even, F, 0, 12, R, limits, (s) => s !== 5)).toBe(4);
    const bent = data(curve(0, 10, 12, 100, 60), () => 20);
    expect(chordEnd(bent, F, 0, 12, R, limits)).toBeLessThan(4);
    const swollen = data(straight, (i) => (i === 6 ? 90 : 20));
    expect(chordEnd(swollen, F, 0, 12, R, limits)).toBeLessThan(6);
    const broken = [...even];
    broken[7 * F] = broken[7 * F]! + 1e-4;
    expect(chordEnd(broken, F, 0, 12, R, limits)).toBe(6);
  });
});
