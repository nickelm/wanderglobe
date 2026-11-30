/**
 * The civil networks: the gravity-model road hierarchy, routes and urban
 * extents, on a synthetic continent and on generated worlds.
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorldGraphWithContext } from '../src/world/graph/builder';
import {
  RoadClass,
  RoadSurface,
  RouteKind,
  settlementPoint,
  surfaceDistance,
  URBAN_VERTICES,
  urbanPolygon,
} from '../src/world/graph/graph';
import type { RoadNetwork } from '../src/world/graph/graph';
import { MAIN_SHARE, roadSurface } from '../src/world/graph/roads';
import { routeLabel } from '../src/world/graph/routes';
import { builtUpRadius } from '../src/world/graph/urban';
import { boxWorld, RADIUS } from './helpers/syntheticWorld';

function continent(seed: number) {
  const input = boxWorld(
    96,
    [
      { lat: [-20, 20], lon: [-80, 20] },
      { lat: [-12, 12], lon: [105, 140] },
    ],
    (_lat, lon) => 2000 * (RADIUS / 6_371_000) * Math.exp(-(((lon + 30) / 1.5) ** 2)),
  );
  input.seed = seed;
  return buildWorldGraphWithContext(input);
}

function polylineLength(r: RoadNetwork, k: number, radius: number): number {
  let len = 0;
  for (let p = r.offsets[k]! + 1; p < r.offsets[k + 1]!; p++) {
    len += surfaceDistance(
      [r.points[p * 3 - 3]!, r.points[p * 3 - 2]!, r.points[p * 3 - 1]!],
      [r.points[p * 3]!, r.points[p * 3 + 1]!, r.points[p * 3 + 2]!],
      radius,
    );
  }
  return len;
}

describe('road hierarchy, routes and urban extents', () => {
  const build = continent(1983);
  const { graph: g } = build;
  const r = g.roads;

  it('classes roads by gravity-model traffic: main roads carry the most', () => {
    const len = [0, 0];
    const lo = [Infinity, Infinity];
    const hi = [0, 0];
    for (let k = 0; k < r.count; k++) {
      const c = r.roadClass[k]!;
      expect(c === RoadClass.Main || c === RoadClass.Local).toBe(true);
      len[c] += polylineLength(r, k, g.radius);
      lo[c] = Math.min(lo[c]!, r.traffic[k]!);
      hi[c] = Math.max(hi[c]!, r.traffic[k]!);
    }
    const total = len[0]! + len[1]!;
    expect(len[RoadClass.Main]! / total).toBeGreaterThan(0.1);
    expect(len[RoadClass.Main]! / total).toBeLessThan(MAIN_SHARE + 0.07);
    expect(len[RoadClass.Local]! / total).toBeGreaterThan(0.5);
    expect(lo[RoadClass.Main]!).toBeGreaterThan(0);
    expect(lo[RoadClass.Main]!).toBeGreaterThanOrEqual(hi[RoadClass.Local]! * 0.999);
  });

  it('paves main roads, gravels local roads and leaves unused spurs dirt', () => {
    const count = [0, 0, 0];
    for (let k = 0; k < r.count; k++) {
      const s = r.surface[k]!;
      count[s]!++;
      if (r.roadClass[k] === RoadClass.Main) expect(s).toBe(RoadSurface.Paved);
      else expect(s).toBe(r.traffic[k]! > 0 ? RoadSurface.Gravel : RoadSurface.Dirt);
    }
    expect(count[RoadSurface.Paved]).toBeGreaterThan(0);
    expect(count[RoadSurface.Gravel]).toBeGreaterThan(0);
    expect(r.surface.length).toBe(r.count);
    expect(roadSurface(RoadClass.Main, 0)).toBe(RoadSurface.Paved);
    expect(roadSurface(RoadClass.Local, 5)).toBe(RoadSurface.Gravel);
    expect(roadSurface(RoadClass.Local, 0)).toBe(RoadSurface.Dirt);
  });

  it('chains routes end to end in one class, each a named pass or coast road', () => {
    const rt = g.routes;
    expect(rt).not.toHaveProperty('numbers');
    const ends = (k: number) => [r.cells[r.offsets[k]!]!, r.cells[r.offsets[k + 1]! - 1]!];
    for (let i = 0; i < rt.count; i++) {
      const roads = Array.from(rt.roads.subarray(rt.offsets[i]!, rt.offsets[i + 1]!));
      for (const k of roads) {
        expect(r.roadClass[k]).toBe(rt.roadClass[i]);
        expect(r.route[k]).toBe(i);
      }
      for (let j = 1; j < roads.length; j++) {
        const a = ends(roads[j - 1]!);
        const b = ends(roads[j]!);
        expect(a.some((c) => b.includes(c))).toBe(true);
      }
      expect([RouteKind.Pass, RouteKind.Coast]).toContain(rt.kind[i]);
      expect(rt.names[i]).toMatch(
        rt.kind[i] === RouteKind.Pass ? /^the .+ Pass Road$/ : /^the .+ Coast Road$/,
      );
      expect(routeLabel(rt, i)).toBe(rt.names[i]);
    }
  });

  it('grows urban extents with about the built-up disk area, around each town', () => {
    const s = g.settlements;
    expect(g.urban.points.length).toBe(s.cells.length * URBAN_VERTICES * 3);
    for (let i = 0; i < s.cells.length; i++) {
      const r0 = builtUpRadius(s.population[i]!);
      expect(g.urban.area[i]!).toBeLessThanOrEqual(Math.PI * r0 * r0 * 1.02);
      expect(g.urban.area[i]!).toBeGreaterThan(0.05 * Math.PI * r0 * r0);
      const poly = urbanPolygon(g.urban, i);
      const c = settlementPoint(s, i);
      for (let k = 0; k < URBAN_VERTICES; k++) {
        const d = surfaceDistance(c, [poly[k * 3]!, poly[k * 3 + 1]!, poly[k * 3 + 2]!], g.radius);
        expect(d).toBeLessThan(4 * r0);
      }
    }
  });
});

describe('civil networks on a generated world', () => {
  it('has both road classes, no route numbers, and names every route (seed 1983)', () => {
    const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 1983 }, { grid: new CubeGrid(128) });
    const { roads, routes: rt } = w.graph;
    const classes = new Set(roads.roadClass);
    expect([...classes].sort()).toEqual([RoadClass.Main, RoadClass.Local]);
    // Main roads carry more traffic than local roads, on average per polyline.
    let mainTraffic = 0;
    let localTraffic = 0;
    let main = 0;
    let local = 0;
    for (let k = 0; k < roads.count; k++) {
      if (roads.roadClass[k] === RoadClass.Main) {
        mainTraffic += roads.traffic[k]!;
        main++;
      } else {
        localTraffic += roads.traffic[k]!;
        local++;
      }
    }
    expect(mainTraffic / main).toBeGreaterThan(localTraffic / local);
    expect(new Set(roads.surface)).toEqual(
      new Set([RoadSurface.Paved, RoadSurface.Gravel, RoadSurface.Dirt]),
    );
    expect(rt.count).toBeGreaterThan(0);
    expect(rt).not.toHaveProperty('numbers');
    for (let i = 0; i < rt.count; i++) {
      expect(rt.names[i]).toMatch(/^the .+ (Pass|Coast) Road$/);
      expect(routeLabel(rt, i)).not.toMatch(/\d/);
    }
  });
});
