/**
 * Settlements at fantasy scale (WP-2.3, D-067): the four kinds and their densities, the
 * list's order, the roads of the larger settlements and the tracks of the rest, on a
 * generated world.
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import {
  hamletStart,
  ROAD_MIN_POPULATION,
  RoadClass,
  RoadSurface,
  roadStart,
  settlementKind,
  settlementPoint,
  surfaceDistance,
} from '../src/world/graph/graph';
import type { SettlementKind } from '../src/world/graph/graph';
import { SETTLEMENT_TUNING } from '../src/world/graph/settlements';
import { TRACK_TUNING } from '../src/world/graph/tracks';

/** D-067's targets for a world of 500 km radius. */
const TARGETS: Record<SettlementKind, [number, number]> = {
  city: [4, 8],
  town: [40, 80],
  village: [1_500, 3_000],
  hamlet: [8_000, 15_000],
};

describe('settlements at fantasy scale on a generated world (seed 1983)', () => {
  const grid = new CubeGrid(128);
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 1983 }, { grid });
  const g = w.graph;
  const s = g.settlements;
  const n = s.population.length;
  const R = g.radius;

  it("holds D-067's four kinds, each within its target range", () => {
    const counts: Record<SettlementKind, number> = { city: 0, town: 0, village: 0, hamlet: 0 };
    for (let i = 0; i < n; i++) counts[settlementKind(s.population[i]!)]++;
    for (const k of Object.keys(TARGETS) as SettlementKind[]) {
      expect(counts[k], k).toBeGreaterThanOrEqual(TARGETS[k][0]);
      expect(counts[k], k).toBeLessThanOrEqual(TARGETS[k][1]);
    }
  });

  it('orders settlements by population, so kinds and the road network come first', () => {
    for (let i = 1; i < n; i++) expect(s.population[i]!).toBeLessThanOrEqual(s.population[i - 1]!);
    const h = hamletStart(s);
    const r = roadStart(s);
    expect(settlementKind(s.population[h - 1]!)).toBe('village');
    expect(settlementKind(s.population[h]!)).toBe('hamlet');
    expect(s.population[r - 1]!).toBeGreaterThanOrEqual(ROAD_MIN_POPULATION);
    expect(s.population[r]!).toBeLessThan(ROAD_MIN_POPULATION);
    expect(r).toBeLessThan(h);
    for (let i = 0; i < n; i++) expect(s.names[i]!.length).toBeGreaterThan(1);
    expect(new Set(s.names).size).toBe(n);
  });

  it('stands the settlements on the roads on cell centers, one to a cell; hamlets apart', () => {
    const h = hamletStart(s);
    const r = roadStart(s);
    const cells = new Set<number>();
    for (let i = 0; i < r; i++) {
      const c = s.cells[i]!;
      expect(cells.has(c)).toBe(false);
      cells.add(c);
      const p = settlementPoint(s, i);
      const q = grid.center(c);
      expect(surfaceDistance(p, [q.x, q.y, q.z], R)).toBeLessThan(1);
    }
    // Every settlement lies in its own cell; a sample of hamlets keeps the hamlet spacing
    // from every other hamlet and the clearance from every larger settlement.
    for (let i = 0; i < n; i++) {
      const p = settlementPoint(s, i);
      expect(grid.cellOfDirection(new Vec3d(...p))).toBe(s.cells[i]);
    }
    for (let i = h; i < n; i += 97) {
      const p = settlementPoint(s, i);
      for (let j = 0; j < n; j++) {
        if (j === i) continue;
        const d = surfaceDistance(p, settlementPoint(s, j), R);
        expect(d).toBeGreaterThanOrEqual(
          (j < h ? SETTLEMENT_TUNING.hamletClearance : SETTLEMENT_TUNING.hamletSpacing) * 0.999,
        );
      }
    }
  });

  it('gives every hamlet a village, town or city within its parish', () => {
    const h = hamletStart(s);
    const parish = SETTLEMENT_TUNING.parishReach;
    for (let i = h; i < n; i += 53) {
      const p = settlementPoint(s, i);
      let near = Infinity;
      for (let j = 0; j < h; j++)
        near = Math.min(near, surfaceDistance(p, settlementPoint(s, j), R));
      // The parish is measured between cell centers over the coarse grid: up to a cell more.
      expect(near).toBeLessThan(parish + 1.5 * w.build.ctx.cellSize);
    }
  });

  it('gives the settlements off the roads tracks: local dirt roads of two points, in reach, on land', () => {
    const t = g.tracks;
    const start = roadStart(s);
    expect(t.count).toBeGreaterThan(0.9 * (n - start));
    expect(t.count).toBeLessThanOrEqual(n - start);
    const label = w.build.ctx.labels.label;
    const from = new Set<string>();
    const key = (p: ArrayLike<number>, o: number) => `${p[o]},${p[o + 1]},${p[o + 2]}`;
    const off = new Set<string>();
    for (let i = start; i < n; i++) off.add(key(s.points, i * 3));
    for (let k = 0; k < t.count; k++) {
      expect(t.offsets[k + 1]! - t.offsets[k]!).toBe(2);
      expect(t.roadClass[k]).toBe(RoadClass.Local);
      expect(t.surface[k]).toBe(RoadSurface.Dirt);
      const o = t.offsets[k]! * 3;
      const a = key(t.points, o);
      // Each starts at a settlement off the roads, and each such settlement starts one at most.
      expect(off.has(a)).toBe(true);
      expect(from.has(a)).toBe(false);
      from.add(a);
      const pa: [number, number, number] = [t.points[o]!, t.points[o + 1]!, t.points[o + 2]!];
      const pb: [number, number, number] = [t.points[o + 3]!, t.points[o + 4]!, t.points[o + 5]!];
      expect(surfaceDistance(pa, pb, R)).toBeLessThanOrEqual(TRACK_TUNING.reach * 1.001);
      // On one landmass, the ends' cells on land.
      expect(label[t.cells[2 * k]!]).toBe(label[t.cells[2 * k + 1]!]);
      expect(label[t.cells[2 * k]!]!).toBeGreaterThanOrEqual(0);
    }
  });

  it('keeps the roads aligned with the world to the settlements on them', () => {
    const start = roadStart(s);
    const onRoads = new Set(Array.from(s.cells.subarray(0, start)));
    // Every road polyline runs through coarse-cell centers, and each of the settlements on the
    // roads stands on one (feeders reach those the links left off).
    const roadCells = new Set(Array.from(g.roads.cells));
    let reached = 0;
    for (const c of onRoads) if (roadCells.has(c)) reached++;
    expect(reached / onRoads.size).toBeGreaterThan(0.95);
    // Urban extents for towns, cities and villages only.
    expect(g.urban.area.length).toBe(hamletStart(s));
  });
});
