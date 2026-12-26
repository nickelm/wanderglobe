/**
 * Which village's trail leads to which named peak (`src/world/graph/peakTrails.ts`, WP-2.124): the
 * pairs on made ground, the links they add to a coarse world's graph, and the roads' work list,
 * which must not move with them.
 */
import { describe, expect, it } from 'vitest';
import { TILE_TEXELS } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  FeatureKind,
  graphBuffers,
  hamletStart,
  PathClass,
  polylinePoint,
  settlementPoint,
  surfaceDistance,
} from '../src/world/graph/graph';
import type { FeatureList, Point, SettlementList, WorldGraph } from '../src/world/graph/graph';
import {
  pairGround,
  PEAK_TRAILS,
  peakPairs,
  peakTrails,
  walkingCosts,
} from '../src/world/graph/peakTrails';
import type { PairGround } from '../src/world/graph/peakTrails';
import { linkTasks } from '../src/world/networks/tasks';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { SettlementFrame } from '../src/world/settlements/frame';
import { DRAWN_GROUND, DrawnGround } from '../src/world/water/drawnGround';
import { buildWorld } from '../src/world/worldBuild';

const R = PLANET_RADIUS;
const frame = new SettlementFrame([0.3, 0.5, 0.8], R);
const TOP = frame.toSphere(0, 0);

/** Ground given in the peak's plane (m east, m north), with lakes where `lake` gives a surface. */
function made(
  height: (x: number, y: number) => number,
  lake: (x: number, y: number) => number = () => -Infinity,
): PairGround {
  return {
    height: (d) => height(...frame.toPlane(d.x, d.y, d.z)),
    lake: (d) => lake(...frame.toPlane(d.x, d.y, d.z)),
  };
}

/** One peak of 500 m at the frame's center and settlements at places of its plane. */
function around(
  places: readonly (readonly [number, number, number?])[],
): Pick<WorldGraph, 'features' | 'settlements'> {
  return {
    features: {
      count: 2,
      kind: Uint8Array.of(FeatureKind.Range, FeatureKind.Peak),
      anchor: Float64Array.from([...TOP, ...TOP]),
      height: Float32Array.of(500, 500),
    } as unknown as FeatureList,
    settlements: {
      points: Float64Array.from(places.flatMap(([x, y]) => frame.toSphere(x, y))),
      population: Float32Array.from(places.map((p) => p[2] ?? 200)),
    } as unknown as SettlementList,
  };
}

const flat = made(() => 100);

describe('the pairs of villages and named peaks', () => {
  it('takes the nearest village on even ground, and only peaks', () => {
    const g = around([
      [9000, 0],
      [-5000, 0],
    ]);
    expect(peakPairs(g, flat, R)).toEqual([{ peak: 1, settlement: 1 }]);
  });

  it('takes the farther village where a ridge stands before the nearer one', () => {
    const g = around([
      [9000, 0],
      [-5000, 0],
    ]);
    const ridge = made((x, y) => 100 + (Math.abs(x + 2600) < 500 && Math.abs(y) < 9000 ? 2500 : 0));
    expect(peakPairs(g, ridge, R)).toEqual([{ peak: 1, settlement: 0 }]);
    expect(peakPairs(g, null, R), 'without a ground, the nearest').toEqual([
      { peak: 1, settlement: 1 },
    ]);
  });

  it('gives equal costs to the lower index', () => {
    // The two count as the same node, the second a little nearer.
    const g = around([
      [5376, 60],
      [5376, 0],
    ]);
    expect(peakPairs(g, null, R)).toEqual([{ peak: 1, settlement: 1 }]);
    expect(peakPairs(g, flat, R)).toEqual([{ peak: 1, settlement: 0 }]);
  });

  it('leaves out hamlets and what is out of reach', () => {
    const { reach } = PEAK_TRAILS;
    expect(peakPairs(around([[2000, 0, 99]]), flat, R)).toEqual([]);
    expect(peakPairs(around([[reach + 50, 0]]), flat, R)).toEqual([]);
    expect(peakPairs(around([[reach - 50, 0]]), flat, R)).toHaveLength(1);
  });

  it('crosses no sea, and falls back to the nearest where the sea rings the peak', () => {
    const g = around([
      [9000, 0],
      [-5000, 0],
    ]);
    const strait = made((x) => (Math.abs(x + 2600) < 600 ? -20 : 100));
    expect(peakPairs(g, strait, R)).toEqual([{ peak: 1, settlement: 0 }]);
    const island = made((x, y) => (Math.abs(Math.hypot(x, y) - 2600) < 600 ? -20 : 100));
    expect(peakPairs(g, island, R)).toEqual([{ peak: 1, settlement: 1 }]);
  });

  it('reaches a village on the shore whose nearest node lies in the sea', () => {
    const places = [[-3840, 0]].map(([x, y]) => frame.toSphere(x!, y!));
    const coast = made((x) => (x < -3700 ? -5 : 100));
    const [cost] = walkingCosts(TOP, 100, places, coast, R);
    expect(cost).toBeCloseTo(3840, 6);
  });

  it('goes round a lake, and counts climbs by their grade', () => {
    const places: Point[] = [frame.toSphere(-7680, 0)];
    const bed = (x: number, y: number) => (Math.hypot(x + 3840, y) < 1500 ? 60 : 100);
    const plain = walkingCosts(TOP, 100, places, made(bed), R)[0]!;
    const lake = walkingCosts(
      TOP,
      100,
      places,
      made(bed, () => 80),
      R,
    )[0]!;
    // Round it, not through it.
    expect(lake).toBeGreaterThan(plain + 300);
    expect(lake).toBeLessThan(plain * 1.4);
    // An even slope of 0.5 is longer than its plan by 0.5 over the grade.
    const slope = walkingCosts(
      TOP,
      3840,
      places,
      made((x) => 3840 - 0.5 * Math.abs(x)),
      R,
    )[0]!;
    expect(slope).toBeCloseTo((0.5 * 7680) / PEAK_TRAILS.grade, 0);
  });
});

describe('the pairs in the graph', () => {
  const params = { ...DEFAULT_PLANET_PARAMS, seed: 1983 };
  const { graph } = buildWorld(params, { resolution: 64 });
  const before = structuredClone(graph);
  const uneven: PairGround = {
    height: (d) => 700 + 600 * Math.sin(90 * d.x) * Math.sin(80 * d.y + 70 * d.z),
    lake: () => -Infinity,
  };

  it('is no part of the coarse graph', () => {
    expect('peakTrails' in before).toBe(false);
  });

  it('adds each pair as a trail at the end of the paths, its ends bit for bit', () => {
    const t = peakTrails(graph, uneven, R);
    expect(t).toBe(graph.peakTrails);
    expect(t.count).toBeGreaterThan(3);
    const p = graph.paths;
    const first = before.paths.count;
    expect(p.count).toBe(first + t.count);
    expect(p.offsets).toHaveLength(p.count + 1);
    for (let k = 0; k < t.count; k++) {
      const link = t.path[k]!;
      expect(link).toBe(first + k);
      expect([p.offsets[link], p.offsets[link + 1]]).toEqual([2 * link, 2 * link + 2]);
      expect(p.pathClass[link]).toBe(PathClass.Trail);
      const from = settlementPoint(graph.settlements, t.settlement[k]!);
      const to = polylinePoint(graph.features.anchor, t.peak[k]!);
      expect([...p.points.subarray(link * 6, link * 6 + 6)]).toEqual([...from, ...to]);
      // A village stands on its cell's center, so its cell is the graph's own.
      expect(p.cells[link * 2]).toBe(graph.settlements.cells[t.settlement[k]!]);
      expect(graph.features.kind[t.peak[k]!]).toBe(FeatureKind.Peak);
      expect(t.settlement[k]!).toBeLessThan(hamletStart(graph.settlements));
      expect(surfaceDistance(from, to, R)).toBeLessThanOrEqual(PEAK_TRAILS.reach);
      if (k > 0) expect(t.peak[k]!).toBeGreaterThan(t.peak[k - 1]!);
    }
  });

  it('leaves every earlier link and the rest of the graph as they were', () => {
    const { paths, peakTrails: t, ...rest } = graph;
    const { paths: old, ...oldRest } = before;
    expect(t).toBeDefined();
    expect(rest).toEqual(oldRest);
    expect(paths.points.subarray(0, old.count * 6)).toEqual(old.points);
    expect(paths.cells.subarray(0, old.count * 2)).toEqual(old.cells);
    expect(paths.offsets.subarray(0, old.count + 1)).toEqual(old.offsets);
    expect(paths.pathClass.subarray(0, old.count)).toEqual(old.pathClass);
  });

  it('leaves the alignment stage the same tasks in the same order', () => {
    expect(linkTasks(graph, R, { paths: true })).toEqual(linkTasks(before, R, { paths: true }));
    expect(linkTasks(graph, R)).toEqual(linkTasks(before, R));
  });

  it('gives the same pairs again, in the place of the old ones', () => {
    const once = structuredClone(graph);
    peakTrails(graph, uneven, R);
    expect(graph).toEqual(once);
  });

  it('gives on a ground what it gives a new graph, whatever an earlier visit made them on', () => {
    // As with `?water=0`: without a ground, each peak's nearest village.
    const dry = structuredClone(before);
    peakTrails(dry, null, R);
    expect(dry.peakTrails).not.toEqual(graph.peakTrails);
    peakTrails(dry, uneven, R);
    expect(dry).toEqual(graph);
  });

  it('hands over its arrays with the graph', () => {
    const buffers = graphBuffers(graph);
    const t = graph.peakTrails!;
    for (const a of [t.path, t.peak, t.settlement]) expect(buffers).toContain(a.buffer);
    const sent = structuredClone(graph);
    const got = structuredClone(sent, { transfer: graphBuffers(sent) });
    expect(sent.peakTrails!.path).toHaveLength(0);
    expect(got.peakTrails).toEqual(t);
  });
});

describe("the pairs' ground", () => {
  it('reads the drawn ground, and a lake where the global grid has one', () => {
    const n = 8;
    const height = new Float32Array(6 * n * n).fill(300);
    const lakeDepth = new Float32Array(6 * n * n);
    // A cell in the middle of the first face, +X.
    const cell = 4 * n + 4;
    lakeDepth[cell] = 25;
    const tiles = new Array<Int16Array | null>(6 * 4 ** DRAWN_GROUND.level).fill(null);
    tiles[4 * 8 + 4] = new Int16Array(TILE_TEXELS ** 2).fill(310 / DRAWN_GROUND.unit);
    const ground = pairGround(new DrawnGround(tiles), {
      n,
      height,
      finish: { drainage: { lakeDepth } },
    });
    const inCell = new Vec3d(1, 0.08, -0.08).normalize();
    const uphill = new Vec3d(1, 0.4, 0.4).normalize();
    const other = new Vec3d(0, 1, 0);
    expect(ground.height(other)).toBeCloseTo(300, 6);
    expect(ground.lake(other)).toBe(-Infinity);
    expect(ground.lake(uphill)).toBe(-Infinity);
    expect([ground.height(inCell), ground.lake(inCell)]).toEqual([310, 325]);
  });
});
