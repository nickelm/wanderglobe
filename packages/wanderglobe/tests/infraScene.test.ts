import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { latLonToDirection } from '../src/core/coords';
import { rng } from '../src/core/rng';
import { tileNumberAt } from '../src/core/tileNumber';
import { tileForDirection } from '../src/core/tiles';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  BUILT_INDUSTRY,
  BUILT_TOWN,
  CLEARING_LEVEL,
  OUTLINE_REACH,
  InfraScene,
  mouthClearings,
  PORTAL_CLEARING,
  ROAD_CLEARING,
  localFrame,
  offsetPoint,
  townRadiusToward,
  urbanRadius,
} from '../src/render/world/infra/infraScene';
import { recordsOf } from '../src/render/world/city/cityLayer';
import { LIGHT_LEVEL, LightTables } from '../src/render/world/infra/roadShading';
import { SURFACE_CODES } from '../src/render/world/infra/causeways';
import { decodeSegmentWidth, RiverTables } from '../src/render/common/water/riverTables';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { hamletStart, RoadSurface, URBAN_VERTICES } from '../src/world/graph/graph';
import { tunnelPoint, tunnelRecords } from '../src/world/networks/tunnels';
import { R as SAMPLE_R, sampleAlignments, WINDING } from './helpers/tunnelSample';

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
    expect(urbanRadius(100)).toBe(200);
    expect(urbanRadius(50)).toBeLessThanOrEqual(100);
  });
});

describe('InfraScene from a generated world', () => {
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(64) });
  const scene = new InfraScene(w.graph, R);
  const s0 = w.graph.settlements;
  const firstTown = new Vec3d(s0.points[0]!, s0.points[1]!, s0.points[2]!);

  it('looks for clearings among the near ones alone, with the same answers', () => {
    // Each clearing of the tile asked on its own, as before the fine cells.
    const { clearings } = scene as unknown as { clearings: Map<number, number[]> };
    const inside = scene as unknown as {
      inClearing(id: number, d: Vec3d, extra: number): boolean;
      isPaved(id: number): boolean;
    };
    const random = rng(7, 'clearings');
    let clear = 0;
    for (let k = 0; k < 4000; k++) {
      const s = Math.floor(random.nextFloat() * scene.segments.count) * 8;
      const p = scene.segments.data;
      const d = new Vec3d(p[s]!, p[s + 1]!, p[s + 2]!).normalize();
      const at = offsetPoint(d, random.nextFloat() * 6.28, random.nextFloat() ** 2 * 300, 0, R);
      const extra = [0, 3, 20, 60, 90][k % 5]!;
      const paved = k % 2 === 0;
      const all = clearings.get(tileNumberAt(at, CLEARING_LEVEL)) ?? [];
      const want = all.some(
        (id) => (!paved || inside.isPaved(id)) && inside.inClearing(id, at, extra),
      );
      expect(scene.isClear(at, paved, extra)).toBe(want);
      if (want) clear++;
    }
    expect(clear).toBeGreaterThan(300);
    expect(clear).toBeLessThan(3700);
  });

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

  it('keeps trees, but not grass, off what a site asks to be kept grown', () => {
    const sea = latLonToDirection(-89 * DEG, 0);
    const line = { a: [sea.x, sea.y, sea.z], b: [sea.x, sea.y, sea.z], reach: 9 } as const;
    const own = new InfraScene(w.graph, R);
    own.keepClear([{ ...line, grown: true }]);
    expect(own.isClear(offsetPoint(sea, 1, 8, 0, R))).toBe(true);
    expect(own.isClear(offsetPoint(sea, 1, 10, 0, R))).toBe(false);
    for (const cover of ['grass', 'low', 'tall'] as const)
      expect(own.clearTester(sea, 50, true)(sea, 0, cover)).toBe(false);
    own.keepClear([line]);
    expect(own.clearTester(sea, 50, true)(sea, 0, 'grass')).toBe(true);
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

  it('keeps the ground cover to the road profile on a dirt road (WP-2.30)', () => {
    // A dirt road's segment 40 to 200 m long (the clearing's distance is to the chord, which
    // lies under the sphere by a sagitta of length² / 8R: under a centimeter here), 3 km from any
    // town's center.
    const d = scene.segments.data;
    const codes = scene.segments.codes!;
    let found = -1;
    for (let k = 0; k < scene.segments.count && found < 0; k++) {
      if (codes[k]! % SURFACE_CODES !== RoadSurface.Dirt) continue;
      const a = new Vec3d(d[k * 8]!, d[k * 8 + 1]!, d[k * 8 + 2]!);
      const b = new Vec3d(d[k * 8 + 3]!, d[k * 8 + 4]!, d[k * 8 + 5]!);
      if (a.distanceTo(b) * R < 40 || a.distanceTo(b) * R > 200) continue;
      const mid = a.clone().add(b).normalize();
      if (scene.sitesNear(mid, 3000).length > 0) continue;
      found = k;
    }
    expect(found).toBeGreaterThanOrEqual(0);
    const a = new Vec3d(d[found * 8]!, d[found * 8 + 1]!, d[found * 8 + 2]!);
    const b = new Vec3d(d[found * 8 + 3]!, d[found * 8 + 4]!, d[found * 8 + 5]!);
    const half = d[found * 8 + 6]! / 2;
    const mid = a.clone().add(b).normalize();
    const across = mid.clone().cross(b.clone().sub(a)).normalize();
    const at = (u: number) =>
      mid
        .clone()
        .addScaled(across, u / R)
        .normalize();
    const clear = (u: number, cover?: 'grass' | 'low' | 'tall') =>
      scene.isClear(at(u), false, 1, cover);
    const test = scene.clearTester(mid, 50);
    for (const u of [0, 1.6, half + 0.5, half + 1.5, half + 5, half + ROAD_CLEARING + 2]) {
      for (const cover of [undefined, 'grass', 'low', 'tall'] as const)
        expect(test(at(u), 1, cover)).toBe(clear(u, cover));
    }
    // Tall cover and no class: the whole clearing, as before.
    expect(clear(0)).toBe(true);
    expect(clear(0, 'tall')).toBe(true);
    expect(clear(half + 5, 'tall')).toBe(true);
    // Tufts on the median and on the verge, not on the track.
    expect(clear(0, 'grass')).toBe(false);
    expect(clear(1.6, 'grass')).toBe(true);
    expect(clear(half + 0.5, 'grass')).toBe(false);
    // Flowers and pebbles from the grass verge out.
    expect(clear(half + 0.5, 'low')).toBe(true);
    expect(clear(half + 1.5, 'low')).toBe(false);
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
    // Towns, cities and villages; hamlets have no built-up ground until WP-2.4.
    expect(count).toBe(
      hamletStart(w.graph.settlements) + scene.sites.filter((x) => x.kind === 'industry').length,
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

  it("lists the hamlets' ground in the finest tier alone, and every light there too", () => {
    const first = hamletStart(w.graph.settlements);
    const towns = scene.lights.length / 8;
    const count = scene.hamlets.length / 8;
    expect(count).toBe(w.graph.settlements.population.length - first);
    const lights = new LightTables(scene.lights, R, undefined, undefined, scene.hamlets);
    expect(lights.info.length).toBe((towns + count) * 4);
    const listed = (i: number, d: Vec3d, level: number): boolean => {
      const range = lights.rangeFor(tileForDirection(d, level));
      return lights.lists.subarray(range.start, range.start + range.count).includes(i);
    };
    const recordOf = recordsOf(scene.sites, { first, record: towns, count });
    for (let k = 0; k < count; k += 11) {
      const o = (first + k) * 3;
      const at = new Vec3d(
        ...(w.graph.settlements.points.subarray(o, o + 3) as unknown as [number, number, number]),
      );
      const i = recordOf(first + k);
      expect(i).toBe(towns + k);
      expect(listed(i, at, 9)).toBe(true);
      expect(listed(i, at, 4)).toBe(false);
    }
    // A town's light is in every fine tile it reaches, not in its own alone.
    for (let i = 0; i < towns; i += 7) {
      const at = new Vec3d(
        scene.lights[i * 8]!,
        scene.lights[i * 8 + 1]!,
        scene.lights[i * 8 + 2]!,
      );
      const { east, north } = localFrame(at);
      const r = scene.lights[i * 8 + 3]! / R;
      for (const [x, y] of [
        [0, 0],
        [0.5, 0.2],
        [-0.7, 0.7],
        [0, -1],
      ] as const)
        expect(
          listed(
            i,
            at
              .clone()
              .addScaled(east, x * r)
              .addScaled(north, y * r)
              .normalize(),
            9,
          ),
        ).toBe(true);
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
    expect(towns).toBe(hamletStart(w.graph.settlements));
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

describe('the mouths’ tree clearings', () => {
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(64) });
  const al = sampleAlignments(WINDING);
  const t = tunnelRecords(al)[0]!;
  // A scene over the sample's tunnels: the mouths' clearings answer isClear with theirs.
  const scene = new InfraScene(w.graph, SAMPLE_R, al);
  const ap = t.approaches[0]!;

  it('rides the cutting’s own pieces out to its end, and the face’s capsule (D-471)', () => {
    const cs = mouthClearings(t, 0, SAMPLE_R);
    expect(cs).toHaveLength(ap.points.length);
    for (const c of cs) expect(c.r).toBeCloseTo(t.halfWidth + PORTAL_CLEARING, 6);
    // The first is the face's capsule: 6 m out of the face, PORTAL_CLEARING_DEPTH in.
    const face = t.portals[0]!;
    expect(cs[0]!.a.distanceTo(tunnelPoint(t, face - 6, SAMPLE_R).normalize())).toBeLessThan(1e-9);
    expect(cs[0]!.b.distanceTo(tunnelPoint(t, face + 16, SAMPLE_R).normalize())).toBeLessThan(1e-9);
    // The rest follow the cutting's own polyline, in its order.
    for (let q = 0; q + 1 < ap.points.length; q++) {
      expect(cs[q + 1]!.a.distanceTo(ap.points[q]!)).toBeLessThan(1e-9);
      expect(cs[q + 1]!.b.distanceTo(ap.points[q + 1]!)).toBeLessThan(1e-9);
    }
  });

  it('clears a tree on the ramp, keeps the slopes and the ground past the cut', () => {
    // On the cutting's middle: cleared, deep inside its capsule.
    const mid = ap.points[Math.floor(ap.points.length / 2)]!;
    expect(scene.isClear(mid)).toBe(true);
    // Twenty-two meters across the cutting at its middle — across the track, not
    // along a map axis, for the road winds: the slopes keep their trees.
    const acrossMid = mid
      .clone()
      .cross(ap.points[7]!.clone().sub(ap.points[5]!).normalize())
      .normalize();
    const side = mid
      .clone()
      .addScaled(acrossMid, 22 / SAMPLE_R)
      .normalize();
    expect(scene.isClear(side)).toBe(false);
    // Past the cut's end, across the road that continues there: the mouth's
    // capsules end with the cut, and the road's own verge is narrower than this.
    const last = ap.points.at(-1)!;
    const out = last.clone().sub(ap.points.at(-2)!).normalize();
    const acrossEnd = last.clone().cross(out).normalize();
    const past = last
      .clone()
      .addScaled(acrossEnd, 22 / SAMPLE_R)
      .normalize();
    expect(scene.isClear(past)).toBe(false);
  });
});
