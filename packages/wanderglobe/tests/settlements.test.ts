import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Biome } from '../src/world/biomes';
import { blocksFromFaces } from '../src/world/settlements/blocks';
import { SettlementFrame } from '../src/world/settlements/frame';
import {
  boxCorners,
  pointInPoly,
  polyArea,
  polyCentroid,
  polylineLength,
  segIntersect,
} from '../src/world/settlements/geom';
import { buildGraph, faces } from '../src/world/settlements/graph';
import { subdivideBlock } from '../src/world/settlements/parcels';
import { planSettlement } from '../src/world/settlements/plan';
import { climateAllows, styleFor, styleRegions } from '../src/world/settlements/styles';
import { tierOf } from '../src/world/settlements/tiers';
import { isWalled, WALL_TOWN_POPULATION, WallIndex } from '../src/world/settlements/walls';
import {
  District,
  Ground,
  LandmarkKind,
  PlaceKind,
  StreetKind,
  Style,
  Tier,
} from '../src/world/settlements/types';
import type { SettlementInput, SettlementPlan } from '../src/world/settlements/types';
import { rng } from '../src/core/rng';

const RADIUS = 1e6;

function input(over: Partial<SettlementInput> = {}, slope = 0): SettlementInput {
  const r = over.population ? Math.min(9000, 10 * Math.sqrt(over.population)) : 1500;
  return {
    key: 's1',
    name: 'Testby',
    center: [0, 0, 1],
    population: 22_000,
    tier: Tier.Town,
    style: Style.Western,
    flavor: 0,
    outline: Array.from({ length: 32 }, () => r),
    arterials: [{ points: [-3000, 40, 3000, -40], roadClass: 0 }],
    rivers: [{ points: [-3000, -900, 3000, -700], halfWidth: 20 }],
    coasts: [],
    port: false,
    ground: { height: (x) => 100 + slope * x, water: () => false },
    ...over,
  };
}

function strip(p: SettlementPlan): string {
  return JSON.stringify({ ...p, metrics: { ...p.metrics, ms: 0 } });
}

/**
 * In how many directions (bearings at least 50° apart) streets of `kinds`, joined end to
 * end from within `from` m of the center, reach beyond `to` m.
 */
function radialDirections(plan: SettlementPlan, kinds: number[], from: number, to: number): number {
  const key = (x: number, y: number) => `${Math.round(x)},${Math.round(y)}`;
  const adj = new Map<string, [number, number][]>();
  const link = (a: string, x: number, y: number) => {
    let l = adj.get(a);
    if (!l) adj.set(a, (l = []));
    l.push([x, y]);
  };
  for (const st of plan.streets) {
    if (!kinds.includes(st.kind)) continue;
    const p = st.points;
    for (let i = 0; i + 3 < p.length; i += 2) {
      link(key(p[i]!, p[i + 1]!), p[i + 2]!, p[i + 3]!);
      link(key(p[i + 2]!, p[i + 3]!), p[i]!, p[i + 1]!);
    }
  }
  const seen = new Set<string>();
  const stack: [number, number][] = [];
  for (const st of plan.streets) {
    if (!kinds.includes(st.kind)) continue;
    for (let i = 0; i + 1 < st.points.length; i += 2)
      if (Math.hypot(st.points[i]!, st.points[i + 1]!) < from)
        stack.push([st.points[i]!, st.points[i + 1]!]);
  }
  const far: number[] = [];
  while (stack.length) {
    const [x, y] = stack.pop()!;
    const k = key(x, y);
    if (seen.has(k)) continue;
    seen.add(k);
    if (Math.hypot(x, y) > to) far.push(Math.atan2(y, x));
    for (const q of adj.get(k) ?? []) stack.push(q);
  }
  far.sort((a, b) => a - b);
  let groups = 0;
  for (let i = 0; i < far.length; i++) {
    const prev = i === 0 ? far[far.length - 1]! - 2 * Math.PI : far[i - 1]!;
    if (far[i]! - prev > (50 * Math.PI) / 180) groups++;
  }
  return far.length && groups === 0 ? 1 : groups;
}

describe('settlement generator', () => {
  it('extracts the blocks of a street grid, a short street snapped to its neighbor', () => {
    const lines = [];
    for (let i = 0; i <= 4; i++) {
      lines.push({ kind: 2, points: [i * 100, -5, i * 100, 395], extend: true });
      lines.push({ kind: 2, points: [-5, i * 100, 395, i * 100], extend: true });
    }
    lines.push({ kind: 2, points: [50, 0, 50, 90], extend: true });
    const b = blocksFromFaces(faces(buildGraph(lines, 20)));
    expect(b.polygons.length).toBe(17);
    expect(b.dropped).toBe(0);
  });

  it('subdivides a block into parcels that all front a street', () => {
    const block = [0, 0, 120, 0, 120, 80, 0, 80];
    const ps = subdivideBlock(block, 400, 6, rng(1, 'test'));
    expect(ps.length).toBeGreaterThan(12);
    const total = ps.reduce((a, p) => a + polyArea(p.polygon), 0);
    expect(total).toBeCloseTo(polyArea(block), 0);
    for (const p of ps)
      expect(
        Math.hypot(p.frontage[2] - p.frontage[0], p.frontage[3] - p.frontage[1]),
      ).toBeGreaterThan(5);
  });

  it('plans a town: buildings inside parcels, parcels on streets, nothing in the river', () => {
    const plan = planSettlement(input(), 7, { radius: RADIUS });
    const m = plan.metrics;
    expect(plan.buildings.length).toBeGreaterThan(300);
    expect(plan.blocks.length).toBeGreaterThan(30);
    expect(m.outsideParcel).toBe(0);
    expect(m.noFrontage).toBe(0);
    expect(m.inWater).toBe(0);
    expect(m.steepVehicle).toBe(0);
    expect(plan.coreRadius).toBeGreaterThan(0);
    expect(plan.landmarks.some((l) => l.name.length > 0)).toBe(true);
  });

  it('leaves out the houses a small stream would run through, and moves nothing else', () => {
    const village = { population: 900, tier: Tier.Village, rivers: [] };
    const brook = { points: [-900, -260, -40, 30, 60, 90, 900, 240], halfWidth: 1.5 };
    const dry = planSettlement(input(village), 1983, { radius: RADIUS });
    const wet = planSettlement(input({ ...village, brooks: [brook] }), 1983, { radius: RADIUS });
    const inStream = (plan: SettlementPlan) =>
      plan.buildings.filter((b) => {
        const c = boxCorners(b.x, b.y, b.angle, b.halfLength, b.halfWidth);
        const p = brook.points;
        for (let i = 0; i + 3 < p.length; i += 2)
          for (let k = 0; k < 4; k++) {
            const m = (k + 1) % 4;
            if (
              segIntersect(
                p[i]!,
                p[i + 1]!,
                p[i + 2]!,
                p[i + 3]!,
                c[k * 2]!,
                c[k * 2 + 1]!,
                c[m * 2]!,
                c[m * 2 + 1]!,
              )
            )
              return true;
          }
        return false;
      }).length;
    expect(inStream(dry)).toBeGreaterThan(0);
    expect(inStream(wet)).toBe(0);
    expect(wet.streets).toEqual(dry.streets);
    expect(wet.buildings.length).toBeGreaterThan(0.8 * dry.buildings.length);
  });

  it('is deterministic and independent of other plans', () => {
    const a = strip(planSettlement(input(), 7, { radius: RADIUS }));
    planSettlement(input({ key: 's2', population: 9000, tier: Tier.Village }), 7, {
      radius: RADIUS,
    });
    const b = strip(planSettlement(input(), 7, { radius: RADIUS }));
    expect(b).toBe(a);
    const c = strip(planSettlement(input(), 8, { radius: RADIUS }));
    expect(c).not.toBe(a);
  });

  it('keeps lanes off the fall line on a 15% slope, and steep links off the vehicle network', () => {
    const plan = planSettlement(input({ arterials: [], rivers: [] }, 0.15), 3, { radius: RADIUS });
    const m = plan.metrics;
    expect(m.slopedMinor).toBeGreaterThan(1000);
    // Ward edges run every way; steep ones become paths and stairs, so the lanes left for
    // carts keep near the contour (the y axis: the ground rises along x).
    let along = 0;
    let all = 0;
    for (const st of plan.streets) {
      if (st.kind !== StreetKind.Lane && st.kind !== StreetKind.Minor) continue;
      const p = st.points;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const dx = p[i + 2]! - p[i]!;
        const dy = p[i + 3]! - p[i + 1]!;
        const l = Math.hypot(dx, dy);
        all += l;
        if (Math.abs(dx) / Math.max(l, 1e-9) < Math.sin(Math.PI / 6)) along += l;
      }
    }
    expect(along / all).toBeGreaterThan(0.6);
    expect(m.steepVehicle).toBe(0);
    expect(
      plan.streets.some((s) => s.kind === StreetKind.Path || s.kind === StreetKind.Stairs),
    ).toBe(true);
    for (const s of plan.streets)
      if (s.kind > 0 && s.kind <= 3) expect(s.grade).toBeLessThanOrEqual(0.1 + 1e-9);
  });

  it("lays a port's quays on the shore, and on a river's bank only without one", () => {
    // A river through the middle, and the sea in the east.
    const rivers = [{ points: [-3000, -60, 3000, 60], halfWidth: 15 }];
    const sea = { points: [700, -3000, 700, 3000] };
    const quays = (coasts: SettlementInput['coasts']) =>
      planSettlement(
        input({
          population: 9000,
          port: true,
          rivers,
          coasts,
          ground: { height: () => 5, water: (x) => coasts.length > 0 && x > 700 },
        }),
        7,
        { radius: RADIUS },
      ).blocks.filter((b) => b.district === District.Waterfront);
    const east = (b: { polygon: ArrayLike<number> }) =>
      Math.max(...Array.from(b.polygon).filter((_, i) => i % 2 === 0));
    const shore = quays([sea]);
    expect(shore.length).toBeGreaterThan(0);
    for (const b of shore) expect(east(b)).toBeGreaterThan(700 - 120);
    expect(quays([]).length).toBeGreaterThan(0);
  });

  it('exports a bridge where an arterial crosses a river', () => {
    const plan = planSettlement(
      input({ rivers: [{ points: [600, -3000, 700, 3000], halfWidth: 15 }] }),
      7,
      { radius: RADIUS },
    );
    const bridge = plan.places.find((t) => t.kind === PlaceKind.Bridge);
    expect(bridge).toBeDefined();
    expect(Math.abs(bridge!.x - 650)).toBeLessThan(10);
    expect(plan.metrics.inWater).toBe(0);
  });

  it('plans a village of plots round its green or square', () => {
    const plan = planSettlement(
      input({ population: 600, tier: Tier.Village, outline: new Array(32).fill(245) }),
      5,
      { radius: RADIUS },
    );
    expect(plan.parcels.length).toBeGreaterThan(20);
    expect(plan.buildings.length).toBeGreaterThan(30);
    expect(plan.coreRadius).toBe(0);
    // The green or square at the center (the road through it may halve it).
    const middle = plan.blocks.filter(
      (b) => Math.hypot(...polyCentroid(b.polygon)) < 60 && b.district === District.Civic,
    );
    expect(middle.length).toBeGreaterThan(0);
    for (const b of middle) expect([Ground.Park, Ground.Square]).toContain(b.ground);
    expect(plan.metrics.outsideParcel).toBe(0);
    for (const b of plan.buildings) {
      if (b.parcel < 0) continue;
      const c = boxCorners(b.x, b.y, b.angle, b.halfLength * 0.99, b.halfWidth * 0.99);
      for (let i = 0; i < 4; i++)
        expect(pointInPoly(c[i * 2]!, c[i * 2 + 1]!, plan.parcels[b.parcel]!.polygon)).toBe(true);
    }
  });

  it('grows every tier from an organic core: a square, radial streets, no grid', () => {
    for (const [population, tier] of [
      [50_000, Tier.City],
      [4_000, Tier.Town],
      [500, Tier.Village],
    ] as const) {
      const r = Math.max(200, 10 * Math.sqrt(population));
      for (const style of [
        Style.Western,
        Style.Mediterranean,
        Style.Nordic,
        Style.Arid,
        Style.Tropical,
      ]) {
        const plan = planSettlement(
          input({ population, tier, style, outline: new Array(32).fill(r) }),
          2,
          { radius: RADIUS },
        );
        const name = `${tier} ${style}`;
        // The square or green at the center (the road through it may halve it).
        expect(
          plan.blocks.some(
            (b) =>
              Math.hypot(...polyCentroid(b.polygon)) < 80 &&
              b.district === District.Civic &&
              (b.ground === Ground.Square || b.ground === Ground.Park),
          ),
          name,
        ).toBe(true);
        // Radial streets (and the road) lead from the square out past half the radius.
        const radial = tier === Tier.Village ? StreetKind.Minor : StreetKind.Major;
        expect(
          radialDirections(plan, [StreetKind.Arterial, radial], 120, r * 0.5),
          name,
        ).toBeGreaterThanOrEqual(tier === Tier.Village ? 2 : 3);
        // A street grid scores near 1; the plans before WP-2.4 scored 0.5–1 (cities 0.8).
        expect(plan.metrics.gridOrder, name).toBeLessThan(0.5);
        if (tier !== Tier.Village) {
          expect(plan.coreRadius, name).toBeGreaterThan(0);
          expect(
            plan.blocks.some((b) => b.district === District.OldCore),
            name,
          ).toBe(true);
        }
        expect(plan.metrics.outsideParcel, name).toBe(0);
      }
    }
  }, 60_000);

  it('plans a hamlet: 3 to 10 buildings within about 100 m, round a green or a crossroads', () => {
    let greens = 0;
    for (let k = 0; k < 24; k++) {
      const population = 12 + k * 3.5;
      const r = Math.min(100, 50 + 5 * Math.sqrt(population));
      const plan = planSettlement(
        input({
          key: `h${k}`,
          population,
          tier: Tier.Hamlet,
          style: [Style.Western, Style.Nordic, Style.Arid, Style.Tropical][k % 4]!,
          outline: new Array(32).fill(r),
          arterials: k % 3 === 0 ? [] : [{ points: [-500, 3, 500, -3], roadClass: 1 }],
          rivers: [],
          ways: k % 2 ? [0.7] : [],
        }),
        3,
        { radius: RADIUS },
      );
      expect(plan.buildings.length).toBeGreaterThanOrEqual(3);
      expect(plan.buildings.length).toBeLessThanOrEqual(10);
      for (const b of plan.buildings) expect(Math.hypot(b.x, b.y)).toBeLessThan(110);
      expect(plan.metrics.outsideParcel).toBe(0);
      if (plan.blocks.some((b) => b.ground === Ground.Park)) greens++;
      // No building on a lane.
      for (const b of plan.buildings)
        for (const st of plan.streets)
          for (let i = 0; i + 3 < st.points.length; i += 2) {
            const c = boxCorners(b.x, b.y, b.angle, b.halfLength, b.halfWidth);
            const p = st.points;
            for (let j = 0; j < 4; j++) {
              const [ax, ay] = [c[j * 2]!, c[j * 2 + 1]!];
              const t = Math.max(
                0,
                Math.min(
                  1,
                  ((ax - p[i]!) * (p[i + 2]! - p[i]!) +
                    (ay - p[i + 1]!) * (p[i + 3]! - p[i + 1]!)) /
                    ((p[i + 2]! - p[i]!) ** 2 + (p[i + 3]! - p[i + 1]!) ** 2 || 1),
                ),
              );
              const d = Math.hypot(
                ax - p[i]! - (p[i + 2]! - p[i]!) * t,
                ay - p[i + 1]! - (p[i + 3]! - p[i + 1]!) * t,
              );
              expect(d).toBeGreaterThan(1);
            }
          }
    }
    // Both forms occur.
    expect(greens).toBeGreaterThan(2);
    expect(greens).toBeLessThan(22);
  });

  it('picks styles by region and climate, and splits large regions', () => {
    expect(climateAllows(Style.Arid, Biome.TemperateForest)).toBe(false);
    expect(climateAllows(Style.Arid, Biome.HotDesert)).toBe(true);
    expect(styleFor(3, 0, Biome.HotDesert)).toBe(Style.Arid);
    // The arid flavor in a wet forest falls through to Western.
    expect(styleFor(3, 0, Biome.TemperateRainforest)).toBe(Style.Western);
    const n = 300;
    const pts: number[] = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * 0.5;
      pts.push(Math.sin(a), 0, Math.cos(a));
    }
    const regions = styleRegions(
      new Array(n).fill(0),
      Array.from({ length: n }, (_, i) => n - i),
      pts,
    );
    expect(new Set(regions).size).toBe(3);
    // The graph's kinds (D-067): cities from 10,000 people, towns from 1,000.
    expect(tierOf(25_000)).toBe(Tier.City);
    expect(tierOf(10_000)).toBe(Tier.City);
    expect(tierOf(5_000)).toBe(Tier.Town);
    expect(tierOf(500)).toBe(Tier.Village);
    expect(tierOf(60)).toBe(Tier.Hamlet);
  });

  it('round-trips the local frame', () => {
    const f = new SettlementFrame([0.3, 0.5, 0.8], RADIUS);
    const d = f.toSphere(1234, -567);
    const [x, y] = f.toPlane(...d);
    expect(x).toBeCloseTo(1234, 6);
    expect(y).toBeCloseTo(-567, 6);
  });

  it('imports nothing of the renderer, the app or the workers', () => {
    const dir = join(__dirname, '../src/world/settlements');
    const banned = /from '(\.\.\/)+(render|app|workers|sandbox|viewer)\b|\/weather\//;
    // The grown planner's folder too.
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' });
    for (const f of files.filter((q) => q.endsWith('.ts'))) {
      const imports = readFileSync(join(dir, f), 'utf8')
        .split('\n')
        .filter((l) => /^import|^} from|^export .* from/.test(l));
      for (const l of imports) expect(banned.test(l), `${f}: ${l}`).toBe(false);
    }
  });
});

describe('sites and the built mask', () => {
  it("realizes a caller's sites as complexes with their buildings, in place of its own places", () => {
    const anchors = [
      { id: 41, kind: 'forge' as const, name: 'Testby Forge' },
      { id: 42, kind: 'kiln' as const, name: 'Testby Kilns' },
      { id: 43, kind: 'mill' as const, name: 'Testby Mill' },
      { id: 44, kind: 'market' as const, name: 'Testby Fair' },
    ];
    const plan = planSettlement(input({ anchors }), 7, { radius: RADIUS });
    for (const a of anchors) {
      const t = plan.places.find((x) => x.anchor === a.id);
      expect(t, a.kind).toBeDefined();
      expect(t!.name).toBe(a.name);
      for (const b of t!.buildings ?? []) expect(plan.buildings[b]).toBeDefined();
    }
    expect(plan.landmarks.some((l) => l.kind === LandmarkKind.Kiln)).toBe(true);
    expect(plan.landmarks.some((l) => l.kind === LandmarkKind.Windmill)).toBe(true);
    expect(plan.metrics.outsideParcel).toBe(0);
    // Landmarks and their buildings still point at each other after the compaction.
    plan.landmarks.forEach((l, li) => {
      if (l.building < 0) return;
      const b = plan.buildings[l.building];
      expect(b).toBeDefined();
      if (b!.landmark >= 0) expect(b!.landmark).toBe(li);
    });
    plan.buildings.forEach((b, bi) => {
      if (b.landmark >= 0) expect(plan.landmarks[b.landmark]!.building).toBe(bi);
    });
  });

  it('marks blocks and streets built and leaves parks and open ground natural', async () => {
    const { packPlan, maskBuilt } = await import('../src/world/settlements/pack');
    const plan = planSettlement(input(), 7, { radius: RADIUS });
    const packed = packPlan(plan);
    const b = plan.buildings.find((x) => x.landmark < 0)!;
    expect(maskBuilt(packed, b.x, b.y)).toBe(true);
    expect(maskBuilt(packed, 20_000, 20_000)).toBe(false);
    const parks = plan.blocks.filter((x) => x.ground === 2);
    expect(parks.length).toBeGreaterThan(0);
    for (const park of parks) {
      const [cx, cy] = polyCentroid(park.polygon);
      const onBuilding = plan.buildings.some(
        (x) => Math.hypot(x.x - cx, x.y - cy) < Math.max(x.halfLength, x.halfWidth) + 60,
      );
      if (!onBuilding) expect(maskBuilt(packed, cx, cy)).toBe(false);
    }
  });
});

describe('no towers', () => {
  it('raises no building over five floors but landmarks, in a city of any style', () => {
    for (const style of [Style.Western, Style.Mediterranean, Style.Tropical]) {
      const plan = planSettlement(
        input({ population: 60_000, tier: Tier.City, style, outline: new Array(32).fill(2450) }),
        2,
        { radius: RADIUS },
      );
      expect(plan.buildings.length).toBeGreaterThan(1000);
      for (const b of plan.buildings) if (b.landmark < 0) expect(b.floors).toBeLessThanOrEqual(5);
    }
  }, 60_000);

  it('gives the tropical style only where the climate is tropical', () => {
    expect(styleFor(4, 0, Biome.TropicalRainforest)).toBe(Style.Tropical);
    expect(styleFor(4, 0, Biome.TemperateForest)).toBe(Style.Western);
    expect(styleFor(2, 1, Biome.TemperateForest)).toBe(Style.Western);
  });
});

describe('walls and gates (WP-2.39)', () => {
  const walledTown = () =>
    planSettlement(input({ population: 6_000, tier: Tier.Town, rivers: [] }), 7, {
      radius: RADIUS,
    });

  it('walls every city and the towns of at least the threshold, nothing smaller', () => {
    expect(isWalled(Tier.City, 10_000)).toBe(true);
    expect(isWalled(Tier.Town, WALL_TOWN_POPULATION)).toBe(true);
    expect(isWalled(Tier.Town, WALL_TOWN_POPULATION - 1)).toBe(false);
    expect(isWalled(Tier.Village, 900)).toBe(false);
    const small = planSettlement(input({ population: 1_500, tier: Tier.Town }), 7, {
      radius: RADIUS,
    });
    expect(small.wall).toBeNull();
    const village = planSettlement(input({ population: 600, tier: Tier.Village }), 7, {
      radius: RADIUS,
    });
    expect(village.wall).toBeNull();
  });

  it('rings the core outside the ring street, with a gate on the road and towers', () => {
    const plan = walledTown();
    const wall = plan.wall!;
    expect(wall).not.toBeNull();
    expect(wall.length).toBeGreaterThan(2 * Math.PI * plan.coreRadius * 0.7);
    // The road through the town crosses the ring twice: a gate on the road each time.
    expect(wall.gates.filter((g) => g.road).length).toBeGreaterThanOrEqual(2);
    expect(wall.towers.length).toBeGreaterThan(wall.length / 80);
    // Named by their direction, each name once.
    const names = wall.gates.map((g) => g.name);
    for (const n of names)
      expect(n).toMatch(
        /^(North|South|East|West|Northeast|Northwest|Southeast|Southwest) Gate( [IV]+)?$/,
      );
    expect(new Set(names).size).toBe(names.length);
    // Every section stands outside the ring's radius share and off every major street but
    // where a gate breaks it.
    for (const sc of wall.sections) {
      expect(sc.points.length).toBeGreaterThanOrEqual(4);
      expect(polylineLength(sc.points)).toBeGreaterThan(0.4);
    }
    // No section crosses the road or a radial street: a gate stands there instead.
    for (const st of plan.streets) {
      if (st.kind > StreetKind.Major) continue;
      for (const sc of wall.sections)
        for (let i = 0; i + 3 < sc.points.length; i += 2)
          for (let j = 0; j + 3 < st.points.length; j += 2)
            expect(
              segIntersect(
                sc.points[i]!,
                sc.points[i + 1]!,
                sc.points[i + 2]!,
                sc.points[i + 3]!,
                st.points[j]!,
                st.points[j + 1]!,
                st.points[j + 2]!,
                st.points[j + 3]!,
              ),
            ).toBeNull();
    }
  });

  it('keeps every building clear of the wall, its towers and gates', () => {
    const plan = walledTown();
    const index = new WallIndex(plan.wall!);
    for (const b of plan.buildings)
      expect(index.clear(b.x, b.y, b.angle, b.halfLength, b.halfWidth)).toBe(true);
    for (const l of plan.landmarks)
      if (l.building < 0 && l.kind !== LandmarkKind.Arena)
        expect(index.clearance(l.x, l.y)).toBeGreaterThan(l.size);
  });

  it('stops at water with a tower at each end', () => {
    // A river through the core: the wall gives way where it crosses.
    const plan = planSettlement(
      input({
        population: 6_000,
        tier: Tier.Town,
        rivers: [{ points: [-3000, 30, 3000, 90], halfWidth: 25 }],
        arterials: [{ points: [40, -3000, -40, 3000], roadClass: 0 }],
      }),
      7,
      { radius: RADIUS },
    );
    const wall = plan.wall!;
    expect(wall.open).toBeGreaterThan(40);
    expect(wall.towers.filter((t) => t.end).length).toBeGreaterThanOrEqual(2);
    // Nothing of it stands in the river.
    for (const sc of wall.sections)
      for (let i = 0; i + 1 < sc.points.length; i += 2) {
        const y = 30 + ((sc.points[i]! + 3000) / 6000) * 60;
        expect(Math.abs(sc.points[i + 1]! - y)).toBeGreaterThan(25);
      }
  });

  it('is deterministic', () => {
    expect(JSON.stringify(walledTown().wall)).toBe(JSON.stringify(walledTown().wall));
  });
});
