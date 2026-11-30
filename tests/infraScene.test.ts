import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { latLonToDirection } from '../src/core/coords';
import { tileForDirection } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  BUILT_INDUSTRY,
  BUILT_TOWN,
  OUTLINE_REACH,
  InfraScene,
  localFrame,
  offsetPoint,
  townRadiusToward,
  urbanRadius,
} from '../src/render/world/infra/infraScene';
import { LIGHT_LEVEL, LightTables } from '../src/render/world/infra/roadShading';
import { decodeSegmentWidth, RiverTables } from '../src/render/common/water/riverTables';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RoadSurface, URBAN_VERTICES } from '../src/world/graph/graph';

const R = DEFAULT_PLANET_PARAMS.radius;

describe('local frame helpers', () => {
  it('offsets along the heading and to its right', () => {
    const p = latLonToDirection(10 * DEG, 20 * DEG);
    const { east, north } = localFrame(p);
    const ahead = offsetPoint(p, 0, 1000, 0, R).sub(p);
    expect(ahead.dot(north) * R).toBeCloseTo(1000, 0);
    expect(Math.abs(ahead.dot(east) * R)).toBeLessThan(1);
    // Heading north, the right is east.
    const right = offsetPoint(p, 0, 0, 500, R).sub(p);
    expect(right.dot(east) * R).toBeCloseTo(500, 0);
    // Heading east, forward is east and the right is south.
    const e = offsetPoint(p, Math.PI / 2, 1000, 500, R).sub(p);
    expect(e.dot(east) * R).toBeCloseTo(1000, 0);
    expect(e.dot(north) * R).toBeCloseTo(-500, 0);
  });

  it('grows urban areas with population', () => {
    expect(urbanRadius(1e6)).toBeGreaterThan(urbanRadius(1e5));
    expect(urbanRadius(100)).toBe(500);
  });
});

describe('InfraScene from a generated world', () => {
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(64) });
  const scene = new InfraScene(w.graph, R);
  const s0 = w.graph.settlements;
  const firstTown = new Vec3d(s0.points[0]!, s0.points[1]!, s0.points[2]!);

  it('draws roads with their surfaces, with no concrete', () => {
    let concrete = 0;
    let roads = 0;
    for (let s = 0; s < scene.segments.count; s++) {
      if (scene.segments.data[s * 8 + 6]! < 0) concrete++;
      else roads++;
    }
    expect(concrete).toBe(0);
    expect(roads).toBeGreaterThan(w.graph.roads.count);
    // One surface code per segment: every road's surface between towns, and cobbles near them.
    const codes = scene.segments.codes!;
    expect(codes.length).toBe(scene.segments.count);
    expect(new Set(codes)).toEqual(new Set([...w.graph.roads.surface, RoadSurface.Paved]));
    // The segment tables pack each code with the half-width, and give both back.
    const tables = new RiverTables(scene, R, { coarseMinWidth: 0, coarseCap: 300 });
    for (let s = 0; s < scene.segments.count; s += 97) {
      for (const end of [0, 1]) {
        const got = decodeSegmentWidth(tables.segments[s * 8 + end * 4 + 3]!);
        expect(got.code).toBe(codes[s]);
        expect(got.halfWidth).toBeCloseTo(scene.segments.data[s * 8 + 6 + end]! / 2, 3);
      }
    }
  });

  it('clears trees in towns, buildings only off pavement', () => {
    const town = firstTown;
    expect(scene.isClear(town)).toBe(true);
    // Far out at sea nothing is cleared.
    expect(scene.isClear(latLonToDirection(-89 * DEG, 0))).toBe(false);
  });

  it('answers as isClear from the clearings gathered near a point', () => {
    const base = firstTown;
    const { east, north } = localFrame(base);
    const test = scene.clearTester(base, 1300);
    let checked = 0;
    let cleared = 0;
    for (let i = -20; i <= 20; i++) {
      for (let j = -20; j <= 20; j++) {
        const d = base
          .clone()
          .addScaled(east, (i * 60) / R)
          .addScaled(north, (j * 60) / R)
          .normalize();
        for (const extra of [0, 1, 6]) {
          expect(test(d, extra)).toBe(scene.isClear(d, false, extra));
          checked++;
          if (test(d, extra)) cleared++;
        }
      }
    }
    expect(cleared).toBeGreaterThan(0);
    expect(cleared).toBeLessThan(checked);
  });

  it("knows each town's built-up patch on the CPU, out to its outline", () => {
    const towns = scene.sites.filter((x) => x.kind === 'town');
    for (const t of towns.slice(0, 20)) {
      const { east } = localFrame(t.point);
      const at = (m: number) =>
        t.point
          .clone()
          .addScaled(east, m / R)
          .normalize();
      const edge = townRadiusToward(t, at(100));
      expect(scene.isBuiltUp(t.point)).toBe(true);
      expect(scene.isBuiltUp(at(0.9 * edge))).toBe(true);
      expect(scene.isBuiltUp(at(1.6 * t.radius))).toBe(false);
      // Widened: the shell's slope starts outside it.
      expect(scene.isBuiltUp(at(1.6 * t.radius), 1.6 * t.radius)).toBe(true);
    }
    expect(scene.isBuiltUp(latLonToDirection(-89 * DEG, 0))).toBe(false);
  });

  it('lists every light where it shines, larger lights in coarser tiers', () => {
    const lights = new LightTables(scene.lights, R);
    const count = scene.lights.length / 8;
    expect(count).toBe(
      w.graph.settlements.cells.length + scene.sites.filter((x) => x.kind === 'industry').length,
    );
    for (let i = 0; i < count; i += 7) {
      const p = new Vec3d(scene.lights[i * 8]!, scene.lights[i * 8 + 1]!, scene.lights[i * 8 + 2]!);
      const r = scene.lights[i * 8 + 3]!;
      // Coarse tiers list only larger lights; level 4 and finer list all.
      const levels = r >= 5000 ? [0, LIGHT_LEVEL, 9] : r >= 2000 ? [LIGHT_LEVEL, 9] : [4, 9];
      for (const level of levels) {
        const range = lights.rangeFor(tileForDirection(p, level));
        const ids = Array.from(lights.lists.subarray(range.start, range.start + range.count));
        expect(ids).toContain(i);
      }
    }
  });

  it('gives towns and industry a built-up patch inside their light', () => {
    const count = scene.lights.length / 8;
    let towns = 0;
    let industry = 0;
    for (let i = 0; i < count; i++) {
      const light = scene.lights[i * 8 + 3]!;
      const built = scene.lights[i * 8 + 5]!;
      const kind = scene.lights[i * 8 + 6]!;
      expect(built).toBeLessThanOrEqual(light);
      if (built > 0 && kind === BUILT_TOWN) towns++;
      if (built > 0 && kind === BUILT_INDUSTRY) industry++;
    }
    expect(towns).toBe(w.graph.settlements.cells.length);
    expect(industry).toBe(scene.sites.filter((x) => x.kind === 'industry').length);
    expect(count - towns - industry).toBe(0);
  });

  it('points each town light at its urban extent outline', () => {
    const count = scene.lights.length / 8;
    const towns = scene.sites.filter((x) => x.kind === 'town');
    let k = 0;
    let shaped = 0;
    for (let i = 0; i < count; i++) {
      if (scene.lights[i * 8 + 6] !== BUILT_TOWN || scene.lights[i * 8 + 5]! <= 0) continue;
      const site = towns[k++]!;
      const shape = scene.lights[i * 8 + 7]!;
      if (!site.outline) {
        expect(shape).toBe(0);
        continue;
      }
      shaped++;
      const cap = scene.lights[i * 8 + 3]! + OUTLINE_REACH;
      for (let v = 0; v < URBAN_VERTICES; v++) {
        const want = Math.min(site.outline[v]!, cap);
        expect(scene.outlines[(shape - 1) * URBAN_VERTICES + v]).toBeCloseTo(want, 0);
      }
    }
    expect(k).toBe(towns.length);
    expect(shaped).toBeGreaterThan(0);
  });
});
