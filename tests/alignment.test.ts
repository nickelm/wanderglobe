/**
 * From a routed path to an alignment: arcs that keep the
 * radius, a profile that keeps the grade, arches over deep valleys and
 * tunnels under ridges.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import type { Vec3d } from '../src/core/vec3d';
import { TerrainEdits } from '../src/world/edits';
import { alignPiece, FORMATION_HALF_WIDTH, gnomonic } from '../src/world/networks/pieces';
import { ROUTE_CLASSES } from '../src/world/networks/router';
import {
  ARCH_FILL,
  CAUSEWAY_FILL,
  designProfile,
  easedTunnelCut,
  EARTHWORK_LIMITS,
  earthworks,
  fitPlan,
  joinTunnels,
  openShortBores,
  steepestAhead,
  steepTunnelProfile,
  STRUCTURE,
  structureAt,
  TUNNEL_CUT,
  TUNNEL_GRADE,
  TUNNEL_JOIN,
  TUNNEL_MIN_RUN,
  TUNNEL_SOON_FLOOR,
  TUNNEL_SOON_WINDOW,
} from '../src/world/networks/alignment';
import type { Structure } from '../src/world/networks/alignment';

describe('plan fitting', () => {
  it('rounds corners with the minimum radius and keeps the ends', () => {
    const path: [number, number][] = [
      [0, 0],
      [2000, 0],
      [2000, 2000],
      [4000, 2000],
    ];
    const plan = fitPlan(path, 300, 10);
    expect(plan.violations).toEqual([]);
    expect(plan.points[0]).toEqual([0, 0]);
    expect(plan.points[plan.points.length - 1]).toEqual([4000, 2000]);
    // Curvature from three consecutive points: no radius below the minimum.
    const p = plan.points;
    for (let i = 1; i + 1 < p.length; i++) {
      const [ax, ay] = p[i - 1]!;
      const [bx, by] = p[i]!;
      const [cx, cy] = p[i + 1]!;
      const area = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) / 2;
      if (area < 1e-6) continue;
      const r =
        (Math.hypot(bx - ax, by - ay) *
          Math.hypot(cx - bx, cy - by) *
          Math.hypot(cx - ax, cy - ay)) /
        (4 * area);
      expect(r).toBeGreaterThan(300 * 0.98);
    }
    // Shorter than the corners' path by the arcs' saving, evenly spaced.
    const L = plan.s[plan.s.length - 1]!;
    expect(L).toBeLessThan(6000);
    expect(L).toBeGreaterThan(6000 - 2 * 300 * (2 - Math.PI / 2) - 1);
  });

  it('reports corners too tight for the radius', () => {
    const plan = fitPlan(
      [
        [0, 0],
        [100, 0],
        [100, 100],
      ],
      500,
      5,
    );
    expect(plan.violations.length).toBe(1);
    expect(plan.violations[0]).toBeLessThan(500);
  });
});

describe('design profile and earthworks', () => {
  const step = 25;
  const s = Array.from({ length: 401 }, (_, i) => i * step);
  // A plain at 100 m, a valley 60 m deep around 4 km, a ridge 80 m high around 7 km.
  const ground = s.map(
    (x) =>
      100 - 60 * Math.exp(-(((x - 4000) / 250) ** 2)) + 80 * Math.exp(-(((x - 7000) / 300) ** 2)),
  );

  it('keeps the grade, pins its ends, and smooths crests and sags', () => {
    for (const g of [0.02, 0.05]) {
      const z = designProfile(ground, s, g, { startZ: 100, endZ: 100 });
      expect(z[0]).toBe(100);
      expect(z[z.length - 1]).toBe(100);
      for (let i = 1; i < z.length; i++)
        expect(Math.abs(z[i]! - z[i - 1]!) / step).toBeLessThanOrEqual(g + 1e-9);
      // No kinks: the grade changes little between neighbors.
      for (let i = 2; i < z.length; i++)
        expect(Math.abs(z[i]! - 2 * z[i - 1]! + z[i - 2]!) / step).toBeLessThan(g / 2);
    }
  });

  it('carries any road on arches over a deep valley and into a tunnel under a tall ridge', () => {
    // The valley of 60 m is filled deeper than ARCH_FILL at a main road's grade: arches.
    const z = designProfile(ground, s, 0.02, { startZ: 100, endZ: 100 });
    const st = earthworks(z, ground, EARTHWORK_LIMITS.main);
    const v = Math.round(4000 / step);
    const r = Math.round(7000 / step);
    expect(z[v]! - ground[v]!).toBeGreaterThan(ARCH_FILL);
    expect(st[v]).toBe(STRUCTURE.Arches);
    // The ridge is cut deeper than TUNNEL_CUT: a tunnel. The plain stays on the ground.
    expect(ground[r]! - z[r]!).toBeGreaterThan(TUNNEL_CUT);
    expect(st[r]).toBe(STRUCTURE.Tunnel);
    expect(st[Math.round(1500 / step)]).toBe(STRUCTURE.Corridor);
    // Every class takes the same thresholds: a local road's grade leaves no such depths.
    const zr = designProfile(ground, s, 0.12, { startZ: 100, endZ: 100 });
    expect(earthworks(zr, ground, EARTHWORK_LIMITS.local)).toEqual(
      zr.map((zz, i) => structureAt(zz, ground[i]!, EARTHWORK_LIMITS.main)),
    );
    // What is left on the ground is never filled deeper than ARCH_FILL or cut deeper than TUNNEL_CUT.
    for (const [zz, ss] of [
      [z, st],
      [zr, earthworks(zr, ground, EARTHWORK_LIMITS.local)],
    ] as const)
      zz.forEach((h, i) => {
        if (ss[i] !== STRUCTURE.Corridor) return;
        expect(h - ground[i]!).toBeLessThanOrEqual(ARCH_FILL);
        expect(ground[i]! - h).toBeLessThanOrEqual(TUNNEL_CUT);
      });
  });

  it('puts a fill on arches only beyond ARCH_FILL, a causeway from CAUSEWAY_FILL', () => {
    const lim = EARTHWORK_LIMITS.local;
    expect(structureAt(100 + ARCH_FILL, 100, lim)).toBe(STRUCTURE.Corridor);
    expect(structureAt(100 + ARCH_FILL + 0.1, 100, lim)).toBe(STRUCTURE.Arches);
    expect(structureAt(100 - TUNNEL_CUT - 0.1, 100, lim)).toBe(STRUCTURE.Tunnel);
    expect(CAUSEWAY_FILL).toBeLessThan(ARCH_FILL);
  });
});

describe('a piece on the sphere', () => {
  const R = PLANET_RADIUS;
  const C = latLonToDirection(41 * DEG, -12 * DEG);
  const frame = gnomonic(C, R);
  // Rolling ground with a valley 50 m deep across the route, in the frame's meters.
  const height = (d: Readonly<Vec3d>) => {
    const [x, y] = frame.toPlane(d);
    return 300 + 25 * Math.sin(x / 900) * Math.cos(y / 1300) - 50 * Math.exp(-((x / 300) ** 2));
  };
  const a = frame.toSphere(-4000, -600);
  const b = frame.toSphere(4000, 700);

  it('routes, profiles and edits a main road whose formation the edited ground follows', () => {
    const piece = alignPiece(a, b, height, R, {
      cls: ROUTE_CLASSES.main,
      limits: EARTHWORK_LIMITS.main,
      halfWidth: FORMATION_HALF_WIDTH.main,
      spacing: 50,
      band: 1500,
    })!;
    expect(piece).not.toBeNull();
    expect(piece.points[0]!.distanceTo(a) * R).toBeLessThan(1e-3);
    expect(piece.points[piece.points.length - 1]!.distanceTo(b) * R).toBeLessThan(1e-3);
    for (let i = 1; i < piece.design.length; i++)
      expect(
        Math.abs(piece.design[i]! - piece.design[i - 1]!) / (piece.s[i]! - piece.s[i - 1]!),
      ).toBeLessThanOrEqual(ROUTE_CLASSES.main.maxGrade + 1e-9);
    expect(piece.corridors.length).toBeGreaterThan(0);
    // The edited ground on the formation is the design elevation.
    const edits = new TerrainEdits({ radius: R, corridors: piece.corridors });
    let checked = 0;
    for (let i = 0; i < piece.points.length; i++) {
      if (piece.structure[i] !== STRUCTURE.Corridor) continue;
      const p = piece.points[i]!;
      expect(Math.abs(edits.apply(p, height(p)) - piece.design[i]!)).toBeLessThan(0.05);
      checked++;
    }
    expect(checked).toBeGreaterThan(100);
  });
});

describe('steep tunnels (D-104)', () => {
  // Level ground, then a 40% slope 300 m high up to a plateau the road must reach.
  const s = Array.from({ length: 401 }, (_, i) => i * 10);
  const ground = s.map((x) => 100 + Math.min(300, Math.max(0, (x - 1000) * 0.4)));
  const classGrade = s.map(() => 0.08);
  const limits = () => EARTHWORK_LIMITS.main;
  const ends = { startZ: ground[0], endZ: ground[ground.length - 1] };
  const tunnels = (z: readonly number[]) =>
    z.map((v, i) => structureAt(v, ground[i]!, EARTHWORK_LIMITS.main) === STRUCTURE.Tunnel);

  it('climbs at up to TUNNEL_GRADE inside a tunnel and keeps the class grade on the ground', () => {
    const plain = designProfile(ground, s, classGrade, ends);
    const { design, grade } = steepTunnelProfile(ground, s, classGrade, limits, ends);
    const before = tunnels(plain);
    const after = tunnels(design);
    expect(before.filter(Boolean).length).toBeGreaterThan(0);
    // Shorter tunnels.
    expect(after.filter(Boolean).length).toBeLessThan(before.filter(Boolean).length);
    let steepest = 0;
    for (let i = 1; i < s.length; i++) {
      const g = Math.abs(design[i]! - design[i - 1]!) / (s[i]! - s[i - 1]!);
      expect(g).toBeLessThanOrEqual(TUNNEL_GRADE + 1e-9);
      // Off the tunnels, the class's grade.
      if (!after[i] || !after[i - 1]) expect(g).toBeLessThanOrEqual(0.08 + 1e-9);
      else steepest = Math.max(steepest, g);
      // The steep bound only where the road is in a tunnel.
      if (grade[i] === TUNNEL_GRADE) expect(after[i]).toBe(true);
    }
    expect(steepest).toBeGreaterThan(0.08);
  });

  it('changes nothing where the class profile has no tunnel', () => {
    const gentle = s.map((x) => 100 + 0.05 * x);
    const plain = designProfile(gentle, s, classGrade, {});
    const { design } = steepTunnelProfile(gentle, s, classGrade, limits, {});
    expect(design).toEqual(plain);
  });
});

describe('tunnel sooner (D-474)', () => {
  // Level ground, then a 40% slope 300 m high, then a plateau long enough that the
  // class's profile could stay on the ground were the slope not there: the piece a
  // forced one cannot route around.
  const s = Array.from({ length: 601 }, (_, i) => i * 10);
  const ground = s.map((x) => 100 + Math.min(300, Math.max(0, (x - 1000) * 0.4)));
  const classGrade = 0.08;
  const ends = { startZ: ground[0], endZ: ground[ground.length - 1] };
  const structures = (design: readonly number[], cut: (i: number) => number): Structure[] =>
    design.map((z, i) => structureAt(z, ground[i]!, { tunnelCut: cut(i), archFill: ARCH_FILL }));
  const firstTunnel = (st: readonly Structure[]) => st.findIndex((v) => v === STRUCTURE.Tunnel);
  /** The steepest grade between two neighboring points neither of which is in a bore. */
  const steepestOpen = (design: readonly number[], st: readonly Structure[]): number => {
    let worst = 0;
    for (let i = 1; i < design.length; i++)
      if (st[i] !== STRUCTURE.Tunnel && st[i - 1] !== STRUCTURE.Tunnel)
        worst = Math.max(worst, Math.abs(design[i]! - design[i - 1]!) / (s[i]! - s[i - 1]!));
    return worst;
  };

  it('eases the cut threshold by how far the climb ahead passes the class bound', () => {
    expect(easedTunnelCut(0, classGrade)).toBe(TUNNEL_CUT);
    expect(easedTunnelCut(classGrade, classGrade)).toBe(TUNNEL_CUT);
    expect(easedTunnelCut(TUNNEL_GRADE, classGrade)).toBe(TUNNEL_SOON_FLOOR);
    expect(easedTunnelCut(1, classGrade)).toBe(TUNNEL_SOON_FLOOR);
    for (let k = 0; k <= 10; k++) {
      const cut = easedTunnelCut(classGrade + (k / 10) * (TUNNEL_GRADE - classGrade), classGrade);
      expect(cut).toBeLessThanOrEqual(TUNNEL_CUT);
      expect(cut).toBeGreaterThanOrEqual(TUNNEL_SOON_FLOOR);
    }
  });

  it('reads the steepest climb ahead within the window, going either way', () => {
    const climb = steepestAhead(ground, s, TUNNEL_SOON_WINDOW);
    // Level ground with the slope beyond the window: nothing ahead.
    expect(climb[10]!).toBe(0);
    // The slope's foot, and the whole window before it, read the 40% climb.
    for (const i of [Math.round(900 / 10), Math.round(950 / 10), Math.round(1000 / 10)])
      expect(climb[i]!).toBeGreaterThan(0.39);
    // Past the top of the slope, the plateau ahead: nothing.
    expect(climb[climb.length - 1]!).toBe(0);
    // A fall is a climb for one coming the other way (WP-2.91, D-511): the window past its
    // foot reads it, and the road reads the same whichever end its link starts from.
    const falling = s.map((x) => 400 - Math.min(300, Math.max(0, (x - 1000) * 0.4)));
    const down = steepestAhead(falling, s, TUNNEL_SOON_WINDOW);
    expect(down[Math.round(1800 / 10)]!).toBeGreaterThan(0.39);
    expect(down[Math.round(2000 / 10)]!).toBe(0);
    const back = s.map((x) => s[s.length - 1]! - x).reverse();
    const reversed = steepestAhead([...falling].reverse(), back, TUNNEL_SOON_WINDOW).reverse();
    for (let i = 0; i < s.length; i++) expect(reversed[i]!).toBeCloseTo(down[i]!, 12);
  });

  it('takes the climb under the hill and keeps the class grade on the ground', () => {
    const climb = steepestAhead(ground, s, TUNNEL_SOON_WINDOW);
    const easedCut = (i: number) => easedTunnelCut(climb[i]!, classGrade);
    const eased = steepTunnelProfile(
      ground,
      s,
      s.map(() => classGrade),
      (i) => ({ tunnelCut: easedCut(i), archFill: ARCH_FILL }),
      ends,
    );
    const easedSt = structures(eased.design, easedCut);
    // The old rule: a forced piece's bound flat at TUNNEL_GRADE, so the road climbs at
    // 25% in the open until its cut passes TUNNEL_CUT.
    const old = steepTunnelProfile(
      ground,
      s,
      s.map(() => TUNNEL_GRADE),
      () => EARTHWORK_LIMITS.main,
      ends,
    );
    const oldSt = structures(old.design, () => TUNNEL_CUT);
    expect(steepestOpen(old.design, oldSt)).toBeGreaterThan(classGrade * 2);
    expect(steepestOpen(eased.design, easedSt)).toBeLessThanOrEqual(classGrade + 1e-9);
    // The bore is born sooner, toward the slope's foot (s = 1000).
    const plain = steepTunnelProfile(
      ground,
      s,
      s.map(() => classGrade),
      () => EARTHWORK_LIMITS.main,
      ends,
    );
    const plainSt = structures(plain.design, () => TUNNEL_CUT);
    expect(firstTunnel(plainSt)).toBeGreaterThan(0);
    expect(firstTunnel(easedSt)).toBeLessThan(firstTunnel(plainSt));
    // The climb itself is under the hill: the slope's middle and top are in the bore.
    for (const x of [1300, 1700]) expect(easedSt[Math.round(x / 10)]).toBe(STRUCTURE.Tunnel);
    // The road leaves the hill again on the plateau.
    expect(easedSt[easedSt.length - 1]).not.toBe(STRUCTURE.Tunnel);
  });
});

describe('joined tunnels', () => {
  const T = STRUCTURE.Tunnel;
  const C = STRUCTURE.Corridor;
  const s = Array.from({ length: 12 }, (_, i) => i * 10);
  const design = s.map(() => 100);
  it('joins two tunnels across a short, deep cutting and nothing else', () => {
    const run = (gapCut: number, gap: number) => {
      const st = [C, T, T, ...Array<number>(gap).fill(C), T, T, C].concat(
        Array<number>(12 - 6 - gap).fill(C),
      ) as Structure[];
      const ground = s.map((_, i) =>
        st[i] === T ? 140 : i > 2 && i < 3 + gap ? 100 + gapCut : 110,
      );
      joinTunnels(st, s, design, ground);
      return st;
    };
    expect(run(20, 2).slice(1, 7)).toEqual([T, T, T, T, T, T]);
    expect(run(10, 2).slice(3, 5)).toEqual([C, C]);
    // A gap longer than TUNNEL_JOIN stays a cutting.
    expect(TUNNEL_JOIN).toBeLessThan(50);
    expect(run(20, 4).slice(3, 7)).toEqual([C, C, C, C]);
  });
});

describe('short bores open as cuttings (D-457)', () => {
  const T = STRUCTURE.Tunnel;
  const C = STRUCTURE.Corridor;
  // Samples 10 m apart.
  const s = Array.from({ length: 12 }, (_, i) => i * 10);
  const design = s.map(() => 100);

  it('opens a bore shorter than TUNNEL_MIN_RUN and keeps a longer one', () => {
    // A 20 m run, then a 50 m one.
    const st = [C, T, T, C, C, C, T, T, T, T, T, C] as Structure[];
    openShortBores(st, s);
    expect(st.slice(1, 3)).toEqual([C, C]);
    expect(st.slice(6, 11)).toEqual([T, T, T, T, T]);
  });

  it('measures the run by arc length, not by points', () => {
    // Two points 45 m apart keep their bore; two points 15 m apart open.
    const wide = [0, 10, 55, 100, 115, 130] as const;
    const st = [C, T, T, C, T, T] as Structure[];
    openShortBores(st, wide);
    expect(st.slice(1, 3)).toEqual([T, T]);
    expect(st.slice(4, 6)).toEqual([C, C]);
  });

  it('lets the join take a demoted stretch back across a deep cleft', () => {
    // A 40 m bore, a cleft cut over 15 m deep with a 10 m bore in it, then a 30 m
    // bore 35 m on: the short one opens, and the join takes the whole cleft —
    // demoted stretch included — back into one bore.
    const wide = [0, 10, 20, 30, 40, 50, 60, 70, 80, 85, 115, 125] as const;
    const st = [C, T, T, T, T, T, C, T, C, T, T, C] as Structure[];
    const ground = st.map((v, i) =>
      i === 6 || i === 8 ? 130 : i === 7 ? 135 : v === T ? 140 : 110,
    );
    openShortBores(st, wide);
    expect(st[7]).toBe(C);
    joinTunnels(st, wide, design, ground);
    expect(st.slice(1, 11)).toEqual([T, T, T, T, T, T, T, T, T, T]);
  });

  it('sits between the silly bores and the pass bores of the measured seed', () => {
    // Seed 1983's bores: 7.5 m, 12.2 m, then a cluster at about 48 m (tools/bores.preview.ts).
    expect(TUNNEL_MIN_RUN).toBeGreaterThan(12.2);
    expect(TUNNEL_MIN_RUN).toBeLessThan(47.8);
  });
});
