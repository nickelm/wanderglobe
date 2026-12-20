/**
 * The retaining walls over the tunnel mouths (WP-2.134, D-742): the finder on a made-up mouth
 * with a road standing over a cut beside it, the walls' holds in the stack, and the masonry.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import {
  findRetainingWalls,
  RETAIN,
  TerrainEdits,
  wallCandidates,
  wallOperators,
} from '../src/world/edits';
import type { BoreHoldEdit, CorridorEdit, RetainingWall } from '../src/world/edits';
import { LAYER } from '../src/world/edits/stack';
import { placeRetainingWall } from '../src/render/world/infra/retainingWalls';

const R = 500_000;
const DEG = Math.PI / 180;
const O = latLonToDirection(10 * DEG, 20 * DEG);
const north = new Vec3d(0, 1, 0).addScaled(O, -O.y).normalize();
const east = north.clone().cross(O).normalize();
/** A direction `e` m east and `n` m north of O. */
const at = (e: number, n: number): Vec3d =>
  O.clone()
    .addScaled(east, e / R)
    .addScaled(north, n / R)
    .normalize();
const line = (pts: Vec3d[]): Float64Array => {
  const a = new Float64Array(pts.length * 3);
  pts.forEach((p, i) => a.set([p.x, p.y, p.z], i * 3));
  return a;
};

/** A bore running north into the hill from a face at O, its floor at 100 m. */
const bore: BoreHoldEdit = {
  points: line([at(0, -20), at(0, 0), at(0, 200), at(0, 220)]),
  elevation: Float64Array.from([100, 100, 100, 100]),
  s: Float64Array.from([0, 20, 220, 240]),
  portals: [20, 220],
  halfWidth: 4,
  crown: 6,
};

/** A road running east–west 20 m in front of the face, at 130 m. */
const road = (): CorridorEdit => {
  const pts = [];
  for (let e = -60; e <= 60; e += 10) pts.push(at(e, -20));
  return {
    points: line(pts),
    elevation: new Float64Array(pts.length).fill(130),
    halfWidth: 3,
    fillRun: 1.5,
    cutRun: 1,
    reach: 12,
    fade: 3,
    priority: 2,
    ground: new Float64Array(pts.length).fill(130),
  };
};

/** The mouth's cut: the ground south of the road (n < −23.5) taken down to 105 m within 15 m of the axis. */
const cutHeight = (d: Readonly<Vec3d>, h: number): number => {
  const rel = d.clone().sub(O).scale(R);
  const e = rel.dot(east);
  const n = rel.dot(north);
  return n < -20 - 3.5 && Math.abs(e) < 15 ? 105 : h;
};

describe('retaining walls', () => {
  it('finds a wall along the road edge over the cut, facing it', () => {
    const corridors = [road()];
    const { roads } = wallCandidates(corridors, [bore], R);
    expect(roads).toEqual([0]);
    const walls = findRetainingWalls(corridors, [bore], cutHeight, R, roads);
    // Two, either side of the throat the road passes over (no stone stands in the approach).
    const side = walls.filter((w) => w.side !== 0);
    expect(side.length).toBe(2);
    const w = side[0]!;
    // Along the cut's width beside the throat (15 m less the throat's 5 and the probe's reach).
    const first = new Vec3d(w.points[0]!, w.points[1]!, w.points[2]!);
    const n = w.top.length;
    const last = new Vec3d(w.points[n * 3 - 3]!, w.points[n * 3 - 2]!, w.points[n * 3 - 1]!);
    expect(first.distanceTo(last) * R).toBeGreaterThan(5);
    // Facing south, its top the road's level and its foot the cut's.
    const out = new Vec3d(w.out[0]!, w.out[1]!, w.out[2]!);
    expect(out.dot(north)).toBeLessThan(-0.9);
    expect(w.top[0]).toBeCloseTo(130, 0);
    expect(w.foot[Math.floor(n / 2)]).toBeCloseTo(105, 0);
    expect(w.base[Math.floor(n / 2)]).toBeLessThan(w.foot[Math.floor(n / 2)]!);
  });

  it('finds none where the ground beside the road stands', () => {
    const corridors = [road()];
    const walls = findRetainingWalls(corridors, [bore], (_d, h) => h, R, [0]);
    expect(walls.length).toBe(0);
  });

  it('holds the road level behind the step and the cut level before the face', () => {
    const corridors = [road()];
    const walls = findRetainingWalls(corridors, [bore], cutHeight, R, [0]).filter(
      (w) => w.side !== 0,
    );
    const w = walls[0]!;
    const ops = wallOperators(w, 0, R);
    expect(ops.map((o) => [o.layer, o.blend])).toEqual([
      [LAYER.hold, 'max'],
      [LAYER.hold, 'min'],
    ]);
    // The stack with the walls' holds over a flat 120 m ground.
    const edits = new TerrainEdits({ radius: R, walls: [w] });
    const mid = Math.floor(w.top.length / 2);
    const p = new Vec3d(w.points[mid * 3]!, w.points[mid * 3 + 1]!, w.points[mid * 3 + 2]!);
    const o = new Vec3d(w.out[mid * 3]!, w.out[mid * 3 + 1]!, w.out[mid * 3 + 2]!);
    const x = (m: number) =>
      p
        .clone()
        .addScaled(o, m / R)
        .normalize();
    expect(edits.apply(x(1), 120)).toBeCloseTo(w.top[mid]!, 1);
    expect(edits.apply(x(RETAIN.thickness - 1), 120)).toBeCloseTo(w.foot[mid]!, 1);
    // Beyond the face and behind the road the ground is its own.
    expect(edits.apply(x(RETAIN.thickness + 2), 120)).toBeCloseTo(120, 3);
    expect(edits.apply(x(-2), 120)).toBeCloseTo(120, 3);
  });

  it('keeps clear of the throat', () => {
    // The same road crossing the throat 5 m before the face: no wall stands over the cutting.
    const c = road();
    const pts = [];
    for (let e = -60; e <= 60; e += 10) pts.push(at(e, -5));
    c.points = line(pts);
    const walls = findRetainingWalls([c], [bore], cutHeight, R, [0]);
    for (const w of walls)
      for (let i = 0; i < w.top.length; i++) {
        const q = new Vec3d(w.points[i * 3]!, w.points[i * 3 + 1]!, w.points[i * 3 + 2]!);
        const e = q.clone().sub(O).scale(R).dot(east);
        expect(Math.abs(e)).toBeGreaterThan(bore.halfWidth);
      }
  });

  it('builds finite masonry from a wall', () => {
    const w: RetainingWall = findRetainingWalls([road()], [bore], cutHeight, R, [0]).find(
      (x) => x.side !== 0,
    )!;
    const parts = placeRetainingWall(w, R);
    expect(parts.length).toBe(2 * (w.top.length - 1));
    for (const p of parts)
      for (const v of [p.at, p.x, p.y, p.z]) expect(Number.isFinite(v.x + v.y + v.z)).toBe(true);
  });
});
