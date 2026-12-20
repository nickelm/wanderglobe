/**
 * The road classes and the vertical profile (WP-2.93, P-042, D-494, D-495, D-503): the five
 * classes' figures, the profile optimization's bounds and costs, and the structure
 * classification per class.
 */
import { describe, expect, it } from 'vitest';
import { OPENING } from '../src/world/edits/openings';
import { BORE_RISE, BORE_SPRING, crownHeight, STRUCTURE } from '../src/world/networks/alignment';
import { causeways } from '../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK, pieceDeficit, profileLink } from '../src/world/networks/link';
import type { LinkPlan } from '../src/world/networks/link';
import { FORMATION_HALF_WIDTH } from '../src/world/networks/pieces';
import { linkProfile, optimizeProfile, PROFILE } from '../src/world/networks/profile';
import { ROAD_KINDS, ROUTE_CLASSES } from '../src/world/networks/router';
import type { RoadKind } from '../src/world/networks/router';
import {
  classifyAlignment,
  EARTHWORK,
  gorgeRuns,
  groundEarthwork,
} from '../src/world/networks/structures';
import { TUNNEL } from '../src/world/networks/tunnels';
import * as legacy from './helpers/legacyProfile';
import { frame, R, sampleAlignments } from './helpers/tunnelSample';

const KINDS: RoadKind[] = ['great', 'cart', 'track', 'footpath', 'trail'];
const GRADE: Record<RoadKind, number> = {
  great: ROUTE_CLASSES.main.maxGrade,
  cart: ROUTE_CLASSES.local.maxGrade,
  track: ROUTE_CLASSES.track.maxGrade,
  footpath: ROUTE_CLASSES.footpath.maxGrade,
  trail: ROUTE_CLASSES.trail.maxGrade,
};

describe('the five road classes (D-495, D-503)', () => {
  it('map the code’s classes onto P-042’s five', () => {
    expect(ROUTE_CLASSES.main.kind).toBe('great');
    expect(ROUTE_CLASSES.local.kind).toBe('cart');
    expect(ROUTE_CLASSES.mountainRoad.kind).toBe('cart');
    expect(ROUTE_CLASSES.track.kind).toBe('track');
    expect(ROUTE_CLASSES.footpath.kind).toBe('footpath');
    expect(ROUTE_CLASSES.trail.kind).toBe('trail');
    // Every route class is stored by its code.
    for (const key of Object.keys(ROUTE_CLASSES)) expect(CLASS_KEYS).toContain(key);
  });

  it('keep the grades of D-503’s table', () => {
    // Maximum in the open: 8%, 12% (14% in the mountains), 20%, a footpath 70% in steps.
    expect(ROUTE_CLASSES.main.maxGrade).toBe(0.08);
    expect(ROUTE_CLASSES.local.maxGrade).toBe(0.12);
    expect(ROUTE_CLASSES.mountainRoad.maxGrade).toBe(0.14);
    expect(ROUTE_CLASSES.track.maxGrade).toBe(0.2);
    expect(ROUTE_CLASSES.footpath.maxGrade).toBe(0.7);
    expect(ROUTE_CLASSES.trail.maxGrade).toBeCloseTo(Math.tan((50 * Math.PI) / 180));
    // Preferred grades 5, 8, 12 and 20%; a footpath's ramp to 30%.
    expect(KINDS.slice(0, 4).map((k) => ROAD_KINDS[k].preferredGrade)).toEqual([
      0.05, 0.08, 0.12, 0.2,
    ]);
    expect(ROAD_KINDS.footpath.rampGrade).toBe(0.3);
    // Tunnels at 25% on great and cart roads only.
    expect(ROAD_KINDS.great.tunnelGrade).toBe(0.25);
    expect(ROAD_KINDS.cart.tunnelGrade).toBe(0.25);
    for (const k of ['track', 'footpath', 'trail'] as const) {
      expect(ROAD_KINDS[k].tunnelGrade).toBeNull();
      expect(ROAD_KINDS[k].structures).not.toContain('tunnel');
    }
    // Vertical curves of 30, 15, 8 and 3 m per 10% of grade.
    expect(KINDS.slice(0, 4).map((k) => ROAD_KINDS[k].verticalCurve * 0.1)).toEqual([30, 15, 8, 3]);
    // Deepest cut and fill before a structure: 15/6, 10/4, 4/2, 1.5/1, 0/0.
    expect(KINDS.map((k) => [ROAD_KINDS[k].deepestCut, ROAD_KINDS[k].deepestFill])).toEqual([
      [15, 6],
      [10, 4],
      [4, 2],
      [1.5, 1],
      [0, 0],
    ]);
    // The terrain-following weight falls with the class; the game trail edits nothing.
    for (let i = 1; i < KINDS.length; i++)
      expect(ROAD_KINDS[KINDS[i]!].follow).toBeLessThan(ROAD_KINDS[KINDS[i - 1]!].follow);
    expect(ROAD_KINDS.trail.structures).toEqual([]);
    expect(FORMATION_HALF_WIDTH.footpath * 2).toBe(1.5);
  });

  it('share one bore crown with the kit', () => {
    expect(BORE_SPRING).toBe(TUNNEL.spring);
    expect(BORE_RISE).toBe(OPENING.rise);
    expect(crownHeight(5.5)).toBeCloseTo(6);
  });
});

describe('the profile optimization', () => {
  const step = 10;
  const n = 1201;
  const s = Array.from({ length: n }, (_, i) => i * step);
  // Rolling hills: long swells, a shorter rhythm, and bumps of a few dozen meters.
  const ground = s.map(
    (x) =>
      300 + 60 * Math.sin(x / 900) + 25 * Math.sin(x / 210 + 1) + 6 * Math.sin(x / 47) + 0.004 * x,
  );
  const ends = { startZ: ground[0], endZ: ground[n - 1] };
  const design = (kind: RoadKind) =>
    optimizeProfile({
      ground,
      s,
      grade: s.map(() => GRADE[kind]),
      figures: s.map(() => ROAD_KINDS[kind]),
      ...ends,
    });
  const earthwork = (z: readonly number[]) =>
    z.reduce((sum, v, i) => sum + Math.abs(v - ground[i]!) * step, 0);

  it('keeps the grade bound exactly, the vertical curve, and the pinned ends', () => {
    for (const kind of ['great', 'cart', 'track'] as const) {
      const { z } = design(kind);
      expect(z[0]).toBe(ground[0]);
      expect(z[n - 1]).toBe(ground[n - 1]);
      for (let i = 1; i < n; i++)
        expect(Math.abs(z[i]! - z[i - 1]!) / step).toBeLessThanOrEqual(GRADE[kind] + 1e-9);
      const K = ROAD_KINDS[kind].verticalCurve;
      for (let i = 1; i + 1 < n; i++)
        expect(Math.abs(z[i + 1]! - 2 * z[i]! + z[i - 1]!) / step / step).toBeLessThan(
          (1 / K) * 1.01,
        );
    }
  });

  it('moves less earth than the moving averages, the smaller classes least', () => {
    const moved = KINDS.slice(0, 4).map((k) => earthwork(design(k).z));
    for (const kind of ['great', 'cart', 'track'] as const) {
      const old = legacy.designProfile(ground, s, GRADE[kind], ends);
      expect(earthwork(design(kind).z)).toBeLessThan(earthwork(old));
    }
    for (let i = 1; i < moved.length; i++) expect(moved[i]).toBeLessThan(moved[i - 1]!);
  });

  it('balances cut against fill, fill a little dearer (cut before fill, D-494)', () => {
    for (const kind of ['great', 'cart'] as const) {
      const { z } = design(kind);
      let cut = 0;
      let fill = 0;
      z.forEach((v, i) => {
        const e = v - ground[i]!;
        if (e > 0) fill += e;
        else cut -= e;
      });
      expect(cut).toBeGreaterThan(fill);
      expect(cut).toBeLessThan(3 * fill);
    }
  });

  it('converges in a few Newton steps and is deterministic', () => {
    const a = design('cart');
    const b = design('cart');
    expect(a.z).toEqual(b.z);
    expect(a.iterations).toBeLessThan(30);
  });

  it('lets a game trail follow the ground', () => {
    const { z } = design('trail');
    for (let i = 0; i < n; i++) expect(Math.abs(z[i]! - ground[i]!)).toBeLessThan(0.05);
  });
});

describe('the structures per class', () => {
  const code = (key: keyof typeof ROUTE_CLASSES) => CLASS_KEYS.indexOf(key);

  it('name cuttings and gorges, embankments and causeways by the class’s depths', () => {
    const main = code('main');
    const local = code('local');
    expect(groundEarthwork(main, 0.3)).toBe(EARTHWORK.Ground);
    expect(groundEarthwork(main, -14)).toBe(EARTHWORK.Cutting);
    expect(groundEarthwork(main, -16)).toBe(EARTHWORK.Gorge);
    expect(groundEarthwork(local, -11)).toBe(EARTHWORK.Gorge);
    expect(groundEarthwork(main, 5)).toBe(EARTHWORK.Embankment);
    expect(groundEarthwork(main, 7)).toBe(EARTHWORK.Causeway);
    expect(groundEarthwork(local, 5)).toBe(EARTHWORK.Causeway);
    // A footpath steeper than its ramp climbs in steps; a cart road never does.
    expect(groundEarthwork(code('footpath'), 0, 0.45)).toBe(EARTHWORK.Steps);
    expect(groundEarthwork(code('footpath'), 0, 0.25)).toBe(EARTHWORK.Ground);
    expect(groundEarthwork(local, 0, 0.45)).toBe(EARTHWORK.Ground);
  });

  it('classify a record, its gorges and its causeways by class', () => {
    // A cart road through a hill cut 20 m at most, then onto a 5 m fill.
    const al = sampleAlignments({
      from: -300,
      to: 300,
      y: () => 0,
      ground: (x) =>
        100 + 20 * Math.exp(-(((x + 120) / 60) ** 2)) - 5 * Math.exp(-(((x - 150) / 50) ** 2)),
      design: () => 100,
      cls: 'local',
    });
    const kinds = classifyAlignment(al);
    expect(kinds).toContain(EARTHWORK.Gorge);
    expect(kinds).toContain(EARTHWORK.Cutting);
    expect(kinds).toContain(EARTHWORK.Causeway);
    const gorges = gorgeRuns(al, kinds);
    expect(gorges.length).toBe(1);
    expect(gorges[0]!.deepest).toBeCloseTo(20, 0);
    // The causeway starts at the cart road's 4 m of fill, not the great road's 6 m.
    expect(causeways(al).length).toBe(1);
    expect(causeways(al, 6).length).toBe(0);
  });
});

describe('a planned link’s profile (profileLink)', () => {
  // A cart road 4 km long over a ridge 160 m high: the plan the router would give, straight.
  const n = 401;
  const pts = Array.from({ length: n }, (_, i) => frame.toSphere(-2000 + i * 10, 0));
  const ground = pts.map((_, i) => 100 + Math.max(0, 160 - Math.abs(i * 10 - 2000) * 0.45));
  const plan: LinkPlan = {
    id: 0,
    network: NETWORK.Road,
    line: 0,
    points: Float64Array.from(pts.flatMap((p) => [p.x, p.y, p.z])),
    s: Float64Array.from(pts, (_, i) => i * 10),
    ground: Float64Array.from(ground),
    cls: new Uint8Array(n).fill(CLASS_KEYS.indexOf('local')),
    forced: new Uint8Array(n),
    crossings: [],
    fellBack: 0,
    forcedPieces: 0,
    unrouted: 0,
    violations: 0,
    expansions: 0,
  };

  it('keeps the class grade on the ground and climbs under the ridge in a bore', () => {
    const link = profileLink(plan, R);
    let tunnel = 0;
    for (let i = 1; i < link.design.length; i++) {
      const p = (k: number) => [
        link.points[k * 3]!,
        link.points[k * 3 + 1]!,
        link.points[k * 3 + 2]!,
      ];
      const [ax, ay, az] = p(i - 1);
      const [bx, by, bz] = p(i);
      const d = Math.hypot(bx! - ax!, by! - ay!, bz! - az!) * R;
      const g = Math.abs(link.design[i]! - link.design[i - 1]!) / d;
      const open =
        link.structure[i] === STRUCTURE.Corridor && link.structure[i - 1] === STRUCTURE.Corridor;
      if (open) expect(g).toBeLessThanOrEqual(ROUTE_CLASSES.local.maxGrade + 1e-6);
      else expect(g).toBeLessThanOrEqual(0.25 + 1e-6);
      if (link.structure[i] === STRUCTURE.Tunnel) tunnel += d;
    }
    expect(tunnel).toBeGreaterThan(60);
    expect(link.profileMs).toBeGreaterThan(0);
  });

  it('is the same link as the plan gives it, whatever was designed before (pure)', () => {
    const a = profileLink(plan, R);
    profileLink({ ...plan, ground: plan.ground.map((g) => g + 50) }, R);
    const b = profileLink(plan, R);
    expect(Array.from(b.design)).toEqual(Array.from(a.design));
  });
});

describe('a bore’s change designs the whole held climb again (WP-2.112b, D-670)', () => {
  // A cart road over 12 km: 2 km of flat, then a climb at 16% for 9 km, steeper than the
  // class's 12%, which the profile meets with fill at the foot and a bore at the top.
  const n = 1201;
  const s = Array.from({ length: n }, (_, i) => i * 10);
  const ground = s.map((x) => (x < 2000 ? 0 : (Math.min(x, 11000) - 2000) * 0.16));
  const problem = {
    ground,
    s,
    grade: s.map(() => ROUTE_CLASSES.local.maxGrade * 0.99),
    figures: s.map(() => ROAD_KINDS.cart),
    tunnelCut: s.map(() => 30),
    crown: s.map(() => 6),
    startZ: ground[0],
    endZ: ground[n - 1],
  };
  const design = (window: number) => {
    const before = PROFILE.window;
    PROFILE.window = window;
    try {
      return linkProfile(problem);
    } finally {
      PROFILE.window = before;
    }
  };

  it('comes within a few meters of the whole link designed again, its fill with it', () => {
    const grown = design(3000);
    const whole = design(0);
    let diff = 0;
    let fill = 0;
    for (let i = 0; i < n; i++) {
      diff = Math.max(diff, Math.abs(grown.design[i]! - whole.design[i]!));
      if (!grown.tunnel[i]) fill = Math.max(fill, grown.design[i]! - ground[i]!);
    }
    // A fixed 3 km window held 252 m of the first design's fill at the foot.
    expect(diff).toBeLessThan(10);
    expect(fill).toBeLessThan(140);
  });
});

describe('a routed piece’s deficit (WP-2.112b, D-670)', () => {
  // A straight piece 3 km long: flat, a ramp at 15% over 1 km, flat again.
  const plane: [number, number][] = [
    [0, 0],
    [1200, 0],
    [3000, 0],
  ];
  const ramp = (x: number) => Math.min(150, Math.max(0, (x - 1000) * 0.15));
  const height = (d: Readonly<{ x: number; y: number; z: number }>) =>
    ramp(frame.toPlane(d as never)[0]);

  it('is what the ground climbs past the grade, either way along the piece', () => {
    expect(pieceDeficit({ plane, frame }, height, 0.12)).toBeCloseTo(30, 0);
    const back = plane.slice().reverse() as [number, number][];
    expect(pieceDeficit({ plane: back, frame }, height, 0.12)).toBeCloseTo(30, 0);
    expect(pieceDeficit({ plane, frame }, height, 0.15)).toBeLessThan(0.5);
  });
});
