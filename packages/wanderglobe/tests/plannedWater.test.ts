/**
 * What reads the planned water without drawing it: the stretches the trees, the cover and the fords
 * keep to, the queries' river, the map's chords and the world's switch.
 */
import { describe, expect, it } from 'vitest';
import { tileForDirection } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import type { Vec3d } from '../src/core/vec3d';
import { RiverTables } from '../src/render/common/water/riverTables';
import { waterDistance } from '../src/world/channels/naturalBanks';
import type { ChannelSource } from '../src/world/edits';
import { worldSwitches } from '../src/world/open/openWorld';
import { riverGap, riverStretches } from '../src/world/placement/rivers';
import { groundOf, WorldQuery } from '../src/world/query';
import { RiverWater } from '../src/world/query/river';
import type { RiverIndex } from '../src/world/riverIndex';
import { sectionsAt } from '../src/world/water/channelSection';
import { EDGE_REACH, plannedNear, plannedSource } from '../src/world/water/plannedWater';
import { ChannelType, EX_FLAGS } from '../src/world/water/types';
import { curve, PlannedByHand } from './plannedRivers';

const R = PLANET_RADIUS;
const line = curve(12, 30, 60, 90, 160);
const brookLine = curve(12.3, 30, 60, 60, 20);

/** The point `m` m left of the line at its point `i`. */
function beside(line: Vec3d[], i: number, m: number): Vec3d {
  const along = line[i + 1]!.clone().addScaled(line[i - 1]!, -1);
  const left = line[i]!.clone().cross(along).normalize();
  return line[i]!.clone()
    .addScaled(left, m / R)
    .normalize();
}

/** A river 240 m wide with a brook 4 m wide 2.6 km north of it, on ground 60 m high. */
const planned = () => new PlannedByHand(brookLine, 0.001).river(line, 240);
const asIndex = (p: PlannedByHand) => p as unknown as RiverIndex;

describe('planned water', () => {
  it('is found behind a river index that has a plan, and not behind one without', () => {
    const p = planned();
    expect(plannedSource(p)).toBe(p.source);
    expect(plannedSource({ segments: p.segments })).toBeNull();
    const k = tileForDirection(line[30]!, 9);
    const near = plannedNear(p.source, k, 40, 120, R);
    expect(near.length).toBeGreaterThan(0);
    expect(near.length).toBeLessThan(line.length - 1);
  });

  it('gives the stretches of wide rivers and streams, with the edge the sections have', () => {
    const p = planned();
    const ids = Array.from({ length: line.length - 1 }, (_, i) => i);
    const section = { h: 0, water: 0 };
    for (const i of [20, 30, 40])
      for (let m = -170; m <= 170; m += 1) {
        const d = beside(line, i, m);
        const stretches = riverStretches(asIndex(p), tileForDirection(d, 9), R);
        const inside = waterDistance(stretches, d, 60, R) < 0;
        const s = sectionsAt(p.source, ids, d, 60, R, section);
        const under = s.water - s.h > 0;
        if (inside !== under) {
          // The two part by the float of an edge at most.
          expect(Math.abs(waterDistance(stretches, d, 60, R))).toBeLessThan(1);
        }
        expect(riverGap(stretches, d, R) < 0).toBe(inside);
      }
    // The tile of a point 130 m off the line hears of the river, whose edge is 120 m out.
    const off = beside(line, 30, 130);
    expect(
      waterDistance(riverStretches(asIndex(p), tileForDirection(off, 12), R), off, 60, R),
    ).toBeLessThan(120 * EDGE_REACH + 11);
    // The brook: kept out of, with no rows of trees along it; the river has them.
    const d = brookLine[30]!;
    const brook = riverStretches(asIndex(p), tileForDirection(d, 9), R);
    expect(waterDistance(brook, d, 60, R)).toBeLessThan(-1.5);
    expect(waterDistance(brook, beside(brookLine, 30, 6), 60, R)).toBeGreaterThan(1.5);
    expect(brook.every((s) => s.bare)).toBe(true);
    expect(
      riverStretches(asIndex(p), tileForDirection(line[30]!, 9), R).every((s) => !s.bare),
    ).toBe(true);
  });

  it("answers with the plan's level and depth, whatever ground is drawn", () => {
    const p = planned();
    const water = new RiverWater(p as unknown as ChannelSource, R);
    expect(water.planned).toBe(true);
    const out = { depth: 0, width: 0, surface: 0 };
    const level = p.source.segments.data[30 * 12 + 10]!;
    for (const ground of [60, level, level - 2]) {
      expect(water.at(line[30]!, ground, () => 0, out)).toBe(true);
      expect(out.surface).toBeCloseTo(level, 2);
      expect(out.depth).toBeGreaterThan(1.5);
      expect(out.depth).toBeLessThan(3);
      expect(out.width).toBeCloseTo(240, 6);
    }
    expect(water.at(beside(line, 30, 260), 60, () => 0, out)).toBe(false);
    expect(water.at(brookLine[30]!, 60, () => 0, out)).toBe(true);
    expect(out.width).toBeCloseTo(4, 6);
    // A dry wash has no water.
    const wash = new PlannedByHand().river(line, 40, ChannelType.Wash | EX_FLAGS.dry);
    expect(
      new RiverWater(wash as unknown as ChannelSource, R).at(line[30]!, 60, () => 0, out),
    ).toBe(false);
  });

  it('stands exactly where the sections of all the channels put it', () => {
    const p = planned();
    const water = new RiverWater(p as unknown as ChannelSource, R);
    // The brook is laid when a tile first asks.
    p.source.forTile(tileForDirection(line[30]!, 9), 0);
    const all = Array.from({ length: p.source.segments.count }, (_, i) => i);
    expect(all.length).toBeGreaterThan(line.length);
    const out = { depth: 0, width: 0, surface: 0 };
    const section = { h: 0, water: 0 };
    let wet = 0;
    for (const [on, i] of [
      [line, 20],
      [line, 41],
      [brookLine, 30],
    ] as const)
      for (let m = -300; m <= 300; m += on === line ? 0.7 : 0.13)
        for (const ground of [60, 57, 40]) {
          const d = beside(on, i, m);
          const s = sectionsAt(p.source, all, d, ground, R, section);
          const stands = s.water - s.h > 0.01;
          expect(water.at(d, ground, () => 0, out)).toBe(stands);
          if (!stands) continue;
          wet++;
          expect(out.depth).toBe(s.water - s.h);
          expect(out.surface).toBe(s.water);
        }
    expect(wet).toBeGreaterThan(1000);
  });

  it('calls the water in a carved channel a river, and stands a body on its bed', () => {
    const p = planned();
    const level = p.source.segments.data[30 * 12 + 10]!;
    const rivers = p as unknown as ChannelSource;
    // The mesh with the channel in it: a bed under standing water, as over a lake.
    const carved = new WorldQuery({
      radius: R,
      ground: groundOf(
        () => level - 2,
        () => level,
      ),
      rivers,
    });
    const w = carved.water(line[30]!)!;
    expect(w.kind).toBe('river');
    expect(w.surface).toBeCloseTo(level, 2);
    expect(w.depth).toBeCloseTo(2, 6);
    // The same water a kilometer off is a lake.
    expect(carved.water(beside(line, 30, 900))!.kind).toBe('lake');
    // Ground at the water's level, as a mesh lifted to it reads.
    const flush = new WorldQuery({ radius: R, ground: groundOf(() => level), rivers });
    const f = flush.water(line[30]!)!;
    expect(f.kind).toBe('river');
    expect(f.surface).toBeCloseTo(level, 2);
    expect(f.depth).toBeGreaterThan(1.5);
    // Ground over it, which the mesh was too coarse to carve: the water is painted on it.
    const over = new WorldQuery({ radius: R, ground: groundOf(() => level + 1), rivers });
    const o = over.water(line[30]!)!;
    expect(o.surface).toBeCloseTo(level + 1, 2);
    expect(o.depth).toBeGreaterThan(1.5);
  });

  it("merges the map's chords by how far they leave the river", () => {
    const p = planned();
    const at = tileForDirection(line[30]!, 5);
    const straight = new RiverTables(p, R, {
      chord: { tolerance: 400, length: 25_000 },
      fineLists: false,
    });
    const close = new RiverTables(p, R, {
      chord: { tolerance: 20, length: 25_000 },
      fineLists: false,
    });
    expect(straight.rangeFor(at).count).toBe(1);
    expect(close.rangeFor(at).count).toBeGreaterThan(4);
    expect(close.rangeFor(at).count).toBeLessThan(line.length / 2);
  });

  it('is switched off by ?water=0', () => {
    expect(worldSwitches(() => null).water).toBe(true);
    expect(worldSwitches((k) => (k === 'water' ? '0' : null)).water).toBe(false);
  });
});
