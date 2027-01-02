/** Roads beside rivers (WP-2.296): no bend cut through water, the bed off the bank, the design over the water. */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { CHANNEL_PROTECTION } from '../src/world/edits';
import { simplify, STRUCTURE } from '../src/world/networks/alignment';
import { BANK_TUNING, bankClear, Banks, fillOver, keepOffBanks } from '../src/world/networks/banks';
import { alignLink, CROSSING_FIELDS, NETWORK, planLink } from '../src/world/networks/link';
import type { LinkTask } from '../src/world/networks/link';
import { FORMATION_HALF_WIDTH, gnomonic } from '../src/world/networks/pieces';
import { PlaneRivers } from '../src/world/networks/riverCrossings';
import type { TaskRivers } from '../src/world/networks/riverCrossings';

const R = 500_000;
const mid = new Vec3d(0, 0, 1);
const frame = gnomonic(mid, R);
type Line = (readonly [number, number])[];

/** A river `width` m wide along `line` (m in the plane), its water at `level` m. */
function river(line: Line, width: number, level: number): TaskRivers {
  const data: number[] = [];
  for (let i = 1; i < line.length; i++) {
    const a = frame.toSphere(...(line[i - 1] as [number, number]));
    const b = frame.toSphere(...(line[i] as [number, number]));
    data.push(a.x, a.y, a.z, b.x, b.y, b.z, width, width, level, level, level, level);
  }
  return {
    ids: Int32Array.from({ length: line.length - 1 }, (_, i) => i),
    data: Float64Array.from(data),
  };
}

/** A river from west to east that swings up to y = `top` at x = 0. */
const bend = (top: number, far: number, reach: number): Line =>
  Array.from({ length: 101 }, (_, i) => {
    const x = -5000 + 100 * i;
    return [x, far + (top - far) * Math.exp(-((x / reach) ** 2))] as const;
  });

const road = (network: LinkTask['network'] = NETWORK.Road): LinkTask => ({
  id: 0,
  network,
  line: 0,
  anchors: Float64Array.from(
    [-3000, 3000].flatMap((x) => {
      const p = frame.toSphere(x, 0);
      return [p.x, p.y, p.z];
    }),
  ),
  cls: 'local',
  fallback: [],
});

const plane = (rivers: TaskRivers) => new PlaneRivers(rivers, frame, mid, 20_000, R);
const planPoints = (points: Float64Array): Vec3d[] =>
  Array.from(
    { length: points.length / 3 },
    (_, i) => new Vec3d(points[3 * i]!, points[3 * i + 1]!, points[3 * i + 2]!),
  );
/** The least distance (m) from the water's edge along `points`, read between them too. */
function leastEdge(points: readonly Vec3d[], rivers: PlaneRivers): number {
  let least = Infinity;
  for (let i = 1; i < points.length; i++)
    for (let k = 0; k < 4; k++) {
      const p = points[i - 1]!.clone()
        .addScaled(points[i]!.clone().sub(points[i - 1]!), k / 4)
        .normalize();
      least = Math.min(least, rivers.nearest(...frame.toPlane(p))?.edge ?? Infinity);
    }
  return least;
}
/** The tightest radius (m) of the line's bends over three points. */
function tightest(points: readonly Vec3d[]): number {
  let least = Infinity;
  const xy = points.map((p) => frame.toPlane(p));
  for (let i = 1; i + 1 < xy.length; i++) {
    const [ax, ay] = xy[i - 1]!;
    const [bx, by] = xy[i]!;
    const [cx, cy] = xy[i + 1]!;
    const turn = Math.abs(
      Math.atan2(
        (bx - ax) * (cy - by) - (by - ay) * (cx - bx),
        (bx - ax) * (cx - bx) + (by - ay) * (cy - by),
      ),
    );
    if (turn > 1e-9) least = Math.min(least, Math.hypot(cx - bx, cy - by) / turn);
  }
  return least;
}

describe('a bend cut by a chord', () => {
  // A path that goes round the tip of a bend, 20 m out of its straight line.
  const path: Line = [
    [-200, 0],
    [-100, 10],
    [0, 20],
    [100, 10],
    [200, 0],
  ];

  it('stays where the chord would run through the water', () => {
    const at = plane(
      river(
        [
          [0, -300],
          [0, -10],
        ],
        40,
        0,
      ),
    );
    const through = (x: number, y: number) => at.inside(x, y);
    expect(simplify(path, 30)).toHaveLength(2);
    const wet = (a: number, b: number) => {
      const [[ax, ay], [bx, by]] = [path[a]!, path[b]!];
      for (let t = 0; t <= 1; t += 0.01)
        if (through(ax + (bx - ax) * t, ay + (by - ay) * t)) return false;
      return true;
    };
    const kept = simplify(path, 30, wet);
    expect(kept).toEqual([
      [-200, 0],
      [0, 20],
      [200, 0],
    ]);
  });

  it('leaves the routed line of a road on its bank', () => {
    // The tip of the bend stands 15 m over the straight line between the ends.
    const rivers = river(bend(-15, -900, 500), 60, 90);
    const plan = planLink(road(), { height: () => 100, rivers }, R);
    expect(plan.crossings).toHaveLength(0);
    expect(leastEdge(planPoints(plan.points), plane(rivers))).toBeGreaterThan(
      FORMATION_HALF_WIDTH.local,
    );
  });
});

describe('a road along a bank', () => {
  const rivers = river(bend(-12, -900, 900), 60, 90);
  const at = plane(rivers);
  const banks = () => {
    const b = new Banks();
    b.add(at, frame, mid, 1);
    return b;
  };
  const straight = () => Array.from({ length: 601 }, (_, i) => frame.toSphere(-3000 + 10 * i, 0));
  const s = Array.from({ length: 601 }, (_, i) => 10 * i);

  it('moves off it, smoothly, and comes back to its line', () => {
    const points = straight();
    expect(leastEdge(points, at)).toBeLessThan(0);
    expect(
      keepOffBanks(
        points,
        s,
        () => 4.5,
        [],
        banks(),
        () => 100,
        R,
      ),
    ).toBe(true);
    expect(leastEdge(points, at)).toBeGreaterThan(4.5 + bankClear(60) - 1);
    expect(tightest(points)).toBeGreaterThan(BANK_TUNING.bend / 2);
    // Far from the river no point moves, to the bit.
    const before = straight();
    for (const i of [0, 50, 100, 500, 550, 600]) expect(points[i]).toEqual(before[i]);
  });

  it('goes past the whole protection on ground that needs a fill', () => {
    const points = straight();
    keepOffBanks(
      points,
      s,
      () => 4.5,
      [],
      banks(),
      () => 90,
      R,
    );
    expect(leastEdge(points, at)).toBeGreaterThan(
      4.5 + bankClear(60) + CHANNEL_PROTECTION.fade - 1,
    );
  });

  it('meets the river where it crosses it', () => {
    const points = straight();
    const cross = [{ at: points[300]!.clone(), width: 60 }];
    keepOffBanks(
      points,
      s,
      () => 4.5,
      cross,
      banks(),
      () => 100,
      R,
    );
    expect(points[300]).toEqual(straight()[300]);
  });

  it('stays on its side of a river it would wander over', () => {
    // A straight river 100 m south of the line, which a local road's wander would cross.
    const south = river(
      [
        [-6000, -130],
        [6000, -130],
      ],
      60,
      90,
    );
    for (const seed of ['1', '2', '3']) {
      const plan = planLink(road(), { height: () => 100, rivers: south, seed }, R);
      expect(plan.crossings).toHaveLength(0);
      const points = planPoints(plan.points);
      expect(leastEdge(points, plane(south))).toBeGreaterThan(FORMATION_HALF_WIDTH.local);
      expect(Math.min(...points.map((p) => frame.toPlane(p)[1]))).toBeGreaterThan(-100);
    }
  });

  it('is told only to roads', () => {
    const ground = { height: () => 100, rivers };
    expect(planLink(road(), ground, R).water).toBeDefined();
    expect(planLink(road(NETWORK.Track), ground, R).water).toBeUndefined();
  });
});

describe('a profile beside water', () => {
  it('stands over the water where the ground does not', () => {
    // Ground half a meter under the river's level, which the road passes at some 20 m.
    const rivers = river(bend(-50, -900, 900), 60, 90);
    const plan = planLink(road(), { height: () => 89.5, rivers }, R);
    const link = alignLink(road(), { height: () => 89.5, rivers }, R);
    expect(Math.max(...plan.water!)).toBe(90);
    const nearest = link.design.reduce((m, z) => Math.max(m, z), -Infinity);
    expect(nearest).toBeGreaterThan(90 + BANK_TUNING.over - 0.3);
    expect(link.design[0]).toBeCloseTo(89.5, 3);
  });

  it('keeps to the ground where the river index has its water far over it', () => {
    const rivers = river(bend(-50, -900, 900), 60, 190);
    const link = alignLink(road(), { height: () => 89.5, rivers }, R);
    expect(Math.max(...link.design)).toBeCloseTo(89.5, 3);
    // Water some meters over the ground is banked against, in full up to `rise`.
    expect([-5, 1, 2, 4, 9].map(fillOver).map((x) => Number(x.toFixed(6)))).toEqual([
      -4.2, 1.8, 2.8, 1.2, 0,
    ]);
  });
});

describe('a bridge at a slant', () => {
  it('has a deck that reaches until the bed is on the bank', () => {
    // The river runs along the road before it turns across it.
    const rivers = river(
      [
        [-5000, -2500],
        [-400, -40],
        [400, 40],
        [5000, 2500],
      ],
      60,
      90,
    );
    const link = alignLink(road(), { height: () => 100, rivers }, R);
    expect(link.crossings.length).toBe(CROSSING_FIELDS);
    const at = plane(rivers);
    const n = link.design.length;
    for (let i = 0; i + 1 < n; i++) {
      if (link.structure[i] === STRUCTURE.Bridge || link.structure[i + 1] === STRUCTURE.Bridge)
        continue;
      const pts = planPoints(link.points.subarray(3 * i, 3 * i + 6) as Float64Array);
      expect(leastEdge(pts, at)).toBeGreaterThanOrEqual(FORMATION_HALF_WIDTH.local - 0.5);
    }
  });
});
