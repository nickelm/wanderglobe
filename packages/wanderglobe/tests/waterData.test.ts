/**
 * The water's cells (`water/waterData.ts`) over a small sample of channels, a lake and a sea: the
 * water fits the ground, falls along its flow and agrees where tiles meet; and the tide.
 */
import { describe, expect, it } from 'vitest';
import { EARTH_ORBIT } from '../src/core/calendar';
import { projectToCubeFace } from '../src/core/coords';
import { moonElongation } from '../src/core/moon';
import { neighborTile, tileForDirection } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DAY, HOUR, MINUTE } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { TerrainEdits } from '../src/world/edits/terrainEdits';
import { fromHalf } from '../src/world/gpu/tileSynth';
import { tideLevel, tidePhase, tideShare } from '../src/world/water/tides';
import { ChannelType, EX_FLAGS } from '../src/world/water/types';
import {
  cellDirection,
  cellIndex,
  NO_WATER,
  sedimentOf,
  turbidityOf,
  waterCells,
  waterMouths,
  WaterKind,
} from '../src/world/water/waterData';
import type { WaterCells, WaterDataInput } from '../src/world/water/waterData';
import { PACK, packWaterCells, packWaterFloats } from '../src/world/water/waterPack';
import { sampleChannels, samplePoint, SAMPLE_RADIUS, SAMPLE_RIVERS } from './helpers/channels';

const R = SAMPLE_RADIUS;
const LAT = (20 * Math.PI) / 180;
const LON = (30 * Math.PI) / 180;
/** Meters east and north of the sample's origin. */
const plan = (d: Readonly<Vec3d>): [number, number] => [
  (Math.atan2(d.x, d.z) - LON) * R * Math.cos(LAT),
  (Math.asin(d.y) - LAT) * R,
];

/** The sample's rivers and one that runs into a sea in the east, from x = 2600 m on. */
const rivers = [
  ...SAMPLE_RIVERS,
  {
    at: (s: number): [number, number] => [600 + s, -900],
    length: 2100,
    step: 70,
    width: 70,
    depth: 3,
    bank: 1.2,
    level: (s: number) => Math.max(0, (2000 - s) * 4e-4),
    type: ChannelType.Distributary,
    silt: 900,
    speed: 0.8,
  },
  {
    at: (s: number): [number, number] => [-1500 + 160 * Math.sin(s / 200), 100 + s],
    length: 500,
    step: 50,
    width: 40,
    depth: 1.2,
    bank: 1.5,
    level: () => 303,
    type: ChannelType.Oxbow,
    speed: 0,
    silt: 40,
  },
  {
    at: (s: number): [number, number] => [300 + s, 700],
    length: 600,
    step: 60,
    width: 30,
    depth: 0.6,
    bank: 0.8,
    level: () => 304,
    type: ChannelType.Wash,
    flags: EX_FLAGS.dry,
    speed: 0,
  },
];
const { source } = sampleChannels(rivers);
const edits = new TerrainEdits({ radius: R, channels: source });
const LAKE: [number, number] = [-900, 700];

function base(d: Readonly<Vec3d>): number {
  const [x, y] = plan(d);
  if (y < -500 && x > 400) return Math.max(-30, 0.004 * (2600 - x) + 0.5);
  const lake = Math.hypot(x - LAKE[0], y - LAKE[1]);
  return 306 + 2 * Math.sin(x / 311) * Math.cos(y / 173) - 9 * Math.exp(-((lake / 160) ** 2));
}
const coast = {
  tidalRange: () => 3,
  heightAt: (d: Readonly<Vec3d>) => base(d),
};
const input: WaterDataInput = {
  radius: R,
  source,
  ground: (d) => edits.apply(d, base(d)),
  lake: (d) => {
    const [x, y] = plan(d);
    return Math.hypot(x - LAKE[0], y - LAKE[1]) < 300 ? 301 : NO_WATER;
  },
  coast,
  mouths: waterMouths(source, source.segments.count, coast),
};
const at = (x: number, y: number, level = 9) => tileForDirection(samplePoint(x, y), level);
const cache = new Map<string, WaterCells>();
function cellsOf(k: TileKey, n = 128): WaterCells {
  const id = `${k.face}/${k.level}/${k.x}/${k.y}/${n}`;
  let c = cache.get(id);
  if (!c) cache.set(id, (c = waterCells(k, n, input)));
  return c;
}
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
/** The tile's cell that holds a point of the sample, or −1. */
function near(c: WaterCells, x: number, y: number): number {
  const uv = projectToCubeFace(samplePoint(x, y), c.key.face);
  const total = c.size * 2 ** c.key.level;
  const i = Math.floor(uv.u * total) - c.key.x * c.size;
  const j = Math.floor(uv.v * total) - c.key.y * c.size;
  return i < 0 || j < 0 || i >= c.size || j >= c.size ? -1 : cellIndex(c, i, j);
}
const PLACES: [number, number][] = [
  [0, 0],
  [-600, 1300],
  [900, -1400],
  [-1300, -1400],
  [-300, -1000],
  [2500, -900],
  [-900, 700],
];

describe('the water’s cells', () => {
  it('lets a stream end in the sea, and fall where a deeper cut took its bed', () => {
    // A stream 6 m wide from 5 m over the sea to its level, over ground that drops under it.
    const { source: stream } = sampleChannels([
      {
        at: (s) => [s, 0],
        length: 700,
        step: 50,
        width: 6,
        depth: 0.5,
        bank: 0.5,
        level: (s) => Math.max(0, 5 - s / 60),
        type: ChannelType.Straight,
        flags: EX_FLAGS.stream,
      },
    ]);
    const ground = (x: number) => (x < 100 ? 4 - x / 60 : x < 200 ? 0.5 : -12);
    const c = waterCells(at(150, 0, 11), 128, {
      radius: R,
      source: stream,
      ground: (d) => ground(plan(d)[0]),
    });
    let fallen = 0;
    let sea = 0;
    for (let x = 0; x < 380; x += 3) {
      const q = near(c, x, 0);
      if (q < 0) continue;
      if (x > 210) {
        expect(c.kind[q]).toBe(WaterKind.Sea);
        expect(c.surface[q]).toBe(0);
        sea++;
      } else if (x > 110 && x < 190 && c.kind[q] !== WaterKind.Dry) {
        expect(c.kind[q]).toBe(WaterKind.Stream);
        expect(c.depth[q]!).toBeLessThanOrEqual(1.7 * 0.5 + 0.5 + 1e-3);
        fallen++;
      }
    }
    expect(Math.min(fallen, sea)).toBeGreaterThan(3);
  });

  it('stand over the ground where wet, with every value in its range', () => {
    for (const [x, y] of PLACES)
      for (const level of [8, 9, 10]) {
        const c = cellsOf(at(x, y, level));
        expect(c.wet).toBeGreaterThan(20);
        for (let j = -c.border; j < c.size + c.border; j++)
          for (let i = -c.border; i < c.size + c.border; i++) {
            const q = cellIndex(c, i, j);
            const wet = c.surface[q] !== NO_WATER;
            // The ground is the dear part: a third of the cells, staggered, meet it again.
            const g =
              (i + j) % 3 === 0
                ? input.ground(cellDirection(c.key, c.size, i, j))
                : c.surface[q]! - c.depth[q]!;
            const kind = c.kind[q]!;
            const dry =
              kind === WaterKind.Dry || kind === WaterKind.Wash || kind === WaterKind.Intertidal;
            if (wet === dry) throw new Error(`kind ${kind} at ${i}, ${j}`);
            const v = Math.hypot(c.flowEast[q]!, c.flowNorth[q]!);
            const bad =
              !Number.isFinite(
                c.depth[q]! + v + c.turbulence[q]! + c.turbidity[q]! + c.shore[q]!,
              ) ||
              c.turbulence[q]! < 0 ||
              c.turbulence[q]! > 1 ||
              c.turbidity[q]! < 0 ||
              c.turbidity[q]! > 1 ||
              Math.abs(c.shore[q]!) > c.shoreCap * 1.0001 ||
              v > 1.6 * 1.21 ||
              (wet
                ? c.depth[q]! <= 0 ||
                  Math.abs(c.surface[q]! - g - c.depth[q]!) > 1e-3 ||
                  c.shore[q]! < 0
                : c.depth[q]! >= 0 || v !== 0 || c.shore[q]! > 0);
            if (bad)
              throw new Error(
                `cell ${i}, ${j} of ${x}, ${y} at ${level}: ground ${g} ` +
                  JSON.stringify({
                    kind,
                    surface: c.surface[q],
                    depth: c.depth[q],
                    v,
                    turbulence: c.turbulence[q],
                    turbidity: c.turbidity[q],
                    shore: c.shore[q],
                  }),
              );
          }
      }
  }, 180_000);

  it('fall along their flow, and run fast in the middle and slow at the banks', () => {
    for (const [x, y] of [PLACES[0]!, PLACES[2]!, PLACES[3]!]) {
      const c = cellsOf(at(x, y, 10));
      const step = 12;
      let steps = 0;
      const fast: number[] = [];
      const slow: number[] = [];
      const p = new Vec3d();
      for (let j = 0; j < c.size; j++)
        for (let i = 0; i < c.size; i++) {
          const q = cellIndex(c, i, j);
          if (c.kind[q] !== WaterKind.River) continue;
          const [e, u] = [c.flowEast[q]!, c.flowNorth[q]!];
          const v = Math.hypot(e, u);
          const edge = c.shore[q]!;
          if (edge < 4) slow.push(v);
          if (edge > 9) fast.push(v);
          if (v < 0.2) continue;
          const [px, py] = plan(cellDirection(c.key, c.size, i, j, p));
          const [a, b] = [px + (step * e) / v, py + (step * u) / v];
          const o = near(c, a, b);
          if (o < 0 || c.kind[o] !== WaterKind.River) continue;
          steps++;
          expect(c.surface[o]!).toBeLessThan(c.surface[q]! + 0.02);
        }
      expect(steps).toBeGreaterThan(100);
      expect(mean(fast)).toBeGreaterThan(1.6 * mean(slow));
      expect(mean(fast)).toBeGreaterThan(0.8);
    }
  });

  it('foam at a fall and in its plunge pool, and lie still in an oxbow and a lake', () => {
    // The fall stands 900 m up the last river from y = -2300.
    const c = cellsOf(at(-1300, -1397, 11));
    const foot = near(c, -1300, -1392);
    expect(c.turbulence[near(c, -1300, -1397)]!).toBe(1);
    expect(c.turbulence[foot]!).toBeGreaterThan(0.7);
    expect(c.surface[near(c, -1300, -1404)]! - c.surface[foot]!).toBeGreaterThan(20);
    const calm = cellsOf(at(0, 0, 10));
    for (let q = 0; q < calm.kind.length; q++)
      if (calm.kind[q] === WaterKind.River) expect(calm.turbulence[q]!).toBeLessThan(0.1);
    const bow = cellsOf(at(-1500, 350, 10));
    const o = near(bow, ...rivers[6]!.at(250));
    expect(bow.kind[o]).toBe(WaterKind.Oxbow);
    expect(bow.flowEast[o]).toBe(0);
    expect(bow.turbulence[o]).toBe(0);
    const lake = cellsOf(at(LAKE[0], LAKE[1], 10));
    const l = near(lake, ...LAKE);
    expect(lake.kind[l]).toBe(WaterKind.Lake);
    expect(lake.surface[l]).toBe(301);
    expect(Math.hypot(lake.flowEast[l]!, lake.flowNorth[l]!)).toBe(0);
    expect(lake.turbidity[l]!).toBeLessThan(0.2);
  });

  it('leave a wash dry and say where it lies', () => {
    const c = cellsOf(at(600, 700, 10));
    const q = near(c, 600, 700);
    expect(c.kind[q]).toBe(WaterKind.Wash);
    expect(c.surface[q]).toBe(NO_WATER);
    expect(c.depth[q]!).toBeLessThan(0);
  });

  it('give the distance to the edge, one meter per meter', () => {
    // A straight reach, 24 m wide but for its ragged edge.
    const c = cellsOf(at(900, -1400, 11));
    for (const x of [-18, -12, -8, 0, 8, 12, 18]) {
      const q = near(c, 900 + x, -1405);
      expect(Math.abs(c.shore[q]! - (12 - Math.abs(x)))).toBeLessThan(3.2);
    }
    for (const [x, y] of PLACES) {
      const t = cellsOf(at(x, y, 10));
      const side = cellDirection(t.key, t.size, 1, 0).sub(cellDirection(t.key, t.size, 0, 0));
      const most = 1.05 * side.length() * R;
      for (let j = -1; j <= t.size; j++)
        for (let i = -1; i < t.size; i++) {
          const a = t.shore[cellIndex(t, i, j)]!;
          const b = t.shore[cellIndex(t, i + 1, j)]!;
          // Across an edge the nearest pieces of the two sides may differ by part of a cell.
          if (Math.abs(a - b) > 1.6 * most) throw new Error(`${a} to ${b} at ${x}, ${y}`);
        }
    }
  });

  it('are the same words in two tiles that share them', () => {
    for (const [x, y] of PLACES)
      for (const [dx, dy] of [
        [1, 0],
        [0, 1],
        [1, 1],
      ] as const) {
        const k = at(x, y, 9);
        const a = cellsOf(k);
        const b = cellsOf(neighborTile(k, dx, dy));
        const n = a.size;
        const pa = packWaterCells(a);
        const pb = packWaterCells(b);
        for (let s = -1; s <= n; s++)
          for (const t of [-1, 0]) {
            // Cell (n + t, s) of `a` is cell (t, s) of `b`, or the like upward.
            const i = dx ? n + t : s;
            const j = dy ? n + (dx ? s - n : t) : s;
            if (j > n || j < -1 || i - dx * n < -1 || j - dy * n < -1) continue;
            const p = cellIndex(a, i, j);
            const q = cellIndex(b, i - dx * n, j - dy * n);
            expect(a.kind[p]).toBe(b.kind[q]);
            for (let w = 0; w < 4; w++) {
              if (w > 0) expect(pa.a[4 * p + w]).toBe(pb.a[4 * q + w]);
              expect(pa.b[4 * p + w]).toBe(pb.b[4 * q + w]);
            }
            if (a.level[p] === NO_WATER) expect(b.level[q]).toBe(NO_WATER);
            else
              expect(
                Math.abs(fromHalf(pa.a[4 * p]!) + pa.base - fromHalf(pb.a[4 * q]!) - pb.base),
              ).toBeLessThan(0.07);
          }
      }
  }, 120_000);

  it('do not depend on what was asked before, nor on a set filled again', () => {
    const k = at(0, 0, 9);
    const first = cellsOf(k);
    const again = waterCells(at(-1300, -1400, 9), 64, input);
    waterCells(k, 64, input, again);
    expect(again).toEqual(waterCells(k, 64, input));
    expect(waterCells(k, 128, input)).toEqual(first);
    expect(() => waterCells(k, 32, input, again)).toThrow(RangeError);
  });

  it('carry a river into the sea: a jet, a plume and the shallows', () => {
    const c = cellsOf(at(2900, -900, 8));
    const v = (x: number, y: number) => {
      const q = near(c, x, y);
      return { kind: c.kind[q], east: c.flowEast[q]!, mud: sedimentOf(c.turbidity[q]!) };
    };
    // The river ends at x = 2700, just past the shore.
    const jet = v(2790, -900);
    expect(jet.kind).toBe(WaterKind.Sea);
    expect(jet.east).toBeGreaterThan(0.15);
    expect(v(3300, -900).east).toBeLessThan(0.5 * jet.east);
    expect(v(2790, -500).east).toBeLessThan(0.1 * jet.east);
    expect(jet.mud).toBeGreaterThan(300);
    expect(v(3300, -900).mud).toBeLessThan(jet.mud);
    expect(v(3300, -900).mud).toBeGreaterThan(v(3900, -900).mud);
    // Ground under half the range beside the sea is the tide's.
    const low = near(c, 2600, -620);
    expect(c.kind[low]).toBe(WaterKind.Intertidal);
    expect(c.level[low]).toBe(0);
    expect(c.depth[low]!).toBeCloseTo(-0.5, 1);
    expect([...c.range]).toEqual([3, 3, 3, 3]);
  });

  it('join a salt marsh’s level that runs out over the sea to the sea', () => {
    // A beach that falls to the south, 1 in 100, and a pool behind it. The terrain's data gives
    // the marsh's level to a square whose edge lies out in the sea.
    const POOL: [number, number] = [0, 90];
    const pool = ([x, y]: [number, number]) => Math.hypot(x - POOL[0], y - POOL[1]);
    const ground = (d: Readonly<Vec3d>) => {
      const at = plan(d);
      return pool(at) < 20 ? 0.05 : 0.01 * at[1];
    };
    const shore: WaterDataInput = {
      radius: R,
      source: sampleChannels([]).source,
      ground,
      lake: (d) => {
        const [x, y] = plan(d);
        return pool([x, y]) < 30 || (Math.abs(x) < 60 && Math.abs(y) < 60) ? 0.25 : NO_WATER;
      },
      coast: { tidalRange: coast.tidalRange, heightAt: ground },
    };
    const c = waterCells(at(0, 0, 11), 128, shore);
    const { stride: W } = c;
    let edges = 0;
    let strip = 0;
    let ponds = 0;
    for (let q = 0; q < W * W; q++) {
      const d = cellDirection(c.key, c.size, (q % W) - c.border, Math.floor(q / W) - c.border);
      const [x, y] = plan(d);
      if (pool([x, y]) < 18) {
        expect(c.kind[q]).toBe(WaterKind.Lake);
        ponds++;
        continue;
      }
      if (y < -3) expect(c.kind[q]).toBe(WaterKind.Sea);
      // Ground the marsh's level covers just over the sea's.
      if (Math.abs(x) < 55 && y > 3 && y < 20) {
        expect(c.kind[q]).toBe(WaterKind.Sea);
        expect(c.level[q]).toBeCloseTo(0.25, 5);
        strip++;
      }
      // The shore of that water, its first centimeter included, whose cells count as dry.
      if (Math.abs(x) < 55 && y > 20 && y < 28) {
        expect(c.level[q]).toBeCloseTo(0.25, 5);
        expect(c.depth[q]!).toBeGreaterThan(-0.12);
      }
      // Beside the square's edge the level has come down to the sea's.
      if (y < -40 && Math.abs(Math.abs(x) - 60) < 5) {
        expect(c.level[q]!).toBeLessThan(0.06);
        edges++;
      }
      if (y < -57 && Math.abs(x) < 80) expect(c.level[q]!).toBeLessThan(0.01);
    }
    expect(Math.min(edges, strip, ponds)).toBeGreaterThan(20);
  });

  it('give ground the tide floods the sediment of the water beside it, without a step', () => {
    // Cells of 3 and 12 m know of the shore 36 and 144 m off; the flat is wider than either.
    for (const level of [9, 11]) {
      const c = cellsOf(at(2550, -700, level));
      const { stride: W } = c;
      let steps = 0;
      let muddy = 0;
      for (let q = 0; q < W * W - W; q++)
        for (const o of [q + 1, q + W]) {
          if (o % W === 0 || c.kind[q] !== WaterKind.Intertidal) continue;
          const other = c.kind[o];
          if (other !== WaterKind.Intertidal && other !== WaterKind.Sea) continue;
          steps++;
          if (sedimentOf(c.turbidity[q]!) > 60) muddy++;
          // The river's own banks fade within a few cells.
          const near = Math.max(c.shore[q]!, c.shore[o]!) > -20;
          if (near && other === WaterKind.Intertidal) continue;
          expect(Math.abs(c.turbidity[q]! - c.turbidity[o]!)).toBeLessThan(0.05);
        }
      expect(steps).toBeGreaterThan(500);
      expect(muddy).toBeGreaterThan(100);
    }
  });
});

describe('the packed layers', () => {
  it('hold the cells in half floats and in floats', () => {
    const c = cellsOf(at(-1300, -1400, 9));
    const p = packWaterCells(c);
    const f = packWaterFloats(c);
    expect(p.a.length).toBe(4 * c.stride ** 2);
    expect(p.base % PACK.base).toBe(0);
    for (let q = 0; q < c.kind.length; q++) {
      const a = (w: number) => fromHalf(p.a[4 * q + w]!);
      const b = (w: number) => fromHalf(p.b[4 * q + w]!);
      if (c.level[q] !== NO_WATER) {
        expect(Math.abs(a(0) + p.base - c.level[q]!)).toBeLessThan(0.02);
        expect(Math.abs(f.a[4 * q]! + f.base - c.level[q]!)).toBeLessThan(0.003);
      }
      expect(Math.sign(a(1))).toBe(Math.sign(c.depth[q]!));
      expect(Math.abs(a(1) - c.depth[q]!)).toBeLessThan(0.02);
      expect(Math.abs(a(2) - c.flowEast[q]!)).toBeLessThan(0.002);
      expect(Math.abs(b(1) - c.turbidity[q]!)).toBeLessThan(0.001);
      expect(Math.abs(b(2) - c.shore[q]!)).toBeLessThan(0.07);
      expect(b(3)).toBe(c.kind[q]);
      expect(f.b[4 * q + 3]).toBe(c.kind[q]);
    }
  });

  it('count the sediment on a scale that turns back', () => {
    for (const mg of [0, 3, 40, 300, 3999]) expect(sedimentOf(turbidityOf(mg))).toBeCloseTo(mg, 6);
    expect(turbidityOf(0)).toBe(0);
    expect(turbidityOf(9000)).toBe(1);
  });
});

describe('the tide', () => {
  const sea = { tidalRange: () => 4 };
  const d = samplePoint(0, 0);
  const cal = { startDay: 40, startTimeOfDay: 5 * HOUR };
  const hours = 60 * 24;
  const levels = Array.from({ length: hours * 6 }, (_, i) =>
    tideLevel(sea, d, i * 10 * MINUTE, EARTH_ORBIT, cal),
  );

  it('rises and falls twice a day within half the range', () => {
    const highs: number[] = [];
    levels.forEach((h, i) => {
      expect(Math.abs(h)).toBeLessThanOrEqual(2);
      if (i > 0 && i < levels.length - 1 && h > levels[i - 1]! && h >= levels[i + 1]!)
        highs.push(i);
    });
    // Sixty days have about 116 high waters, 12 h 25 min apart.
    expect(highs.length).toBeGreaterThan(114);
    expect(highs.length).toBeLessThan(118);
    expect(Math.max(...levels)).toBeGreaterThan(1.95);
    expect(Math.min(...levels)).toBeLessThan(-1.95);
    expect(Math.abs(mean(levels))).toBeLessThan(0.02);
  });

  it('runs higher after new and full moon than after the quarters', () => {
    const spring: number[] = [];
    const neap: number[] = [];
    for (let day = 0; day < 59; day++) {
      const most = Math.max(...levels.slice(day * 144, (day + 1) * 144));
      const moon = Math.abs(Math.cos(moonElongation((day - 1) * DAY, EARTH_ORBIT, cal)));
      if (moon > 0.97) spring.push(most);
      if (moon < 0.2) neap.push(most);
    }
    expect(spring.length).toBeGreaterThan(5);
    expect(neap.length).toBeGreaterThan(5);
    expect(Math.min(...spring)).toBeGreaterThan(1.8);
    expect(Math.max(...neap)).toBeLessThan(1.2);
  });

  it('moves smoothly over the globe and dies out at the poles', () => {
    expect(tidePhase(new Vec3d(0, 1, 0), 12345)).toBe(0);
    const p = tidePhase(samplePoint(0, 0), 12345);
    expect(Math.abs(tidePhase(samplePoint(10_000, 0), 12345) - p)).toBeLessThan(0.045);
    // At the date line's two sides it is the same.
    const w = (lon: number) =>
      tidePhase(new Vec3d(Math.sin(lon), 0, Math.cos(lon)), 7 * HOUR, EARTH_ORBIT, cal);
    expect(w(Math.PI - 1e-9)).toBeCloseTo(w(-Math.PI + 1e-9), 6);
  });

  it('enters a river as far as its springs reach', () => {
    expect(tideShare(-1, 3)).toBe(1);
    expect(tideShare(0, 3)).toBe(1);
    expect(tideShare(0.75, 3)).toBeCloseTo(0.5, 9);
    expect(tideShare(1.6, 3)).toBe(0);
  });
});
