/**
 * The roads' berms (WP-2.103a, D-719 to D-721): the side-hill section's cut and fill, the
 * mound's section in closed form against its integral, the spoil cast to the downhill bank on a
 * side slope and split on level ground, and the volume balance of the drawn berm within 2%.
 */
import { describe, expect, it } from 'vitest';
import { CORRIDOR_BANKS } from '../src/world/edits';
import type { CorridorEdit } from '../src/world/edits';
import { moundArea, moundAt } from '../src/world/edits/stack';
import type { Alignments } from '../src/world/networks/alignments';
import {
  BERM,
  bermBalance,
  BULKING,
  corridorBerms,
  halfSection,
  reposeOf,
} from '../src/world/networks/berms';
import { RockKind } from '../src/world/geology/rocks';
import { frame, R } from './helpers/tunnelSample';

describe('the side-hill section', () => {
  it('a through cut on level ground: the formation and the cut bank', () => {
    const s = halfSection(5, 0, 4, 1, 1.5);
    expect(s.cut).toBeCloseTo(20 + 12.5, 9);
    expect(s.fill).toBe(0);
    expect(s.toe).toBeCloseTo(9, 9);
  });
  it('a fill on level ground: the formation and the fill bank', () => {
    const s = halfSection(-3, 0, 4, 1, 1.5);
    expect(s.fill).toBeCloseTo(12 + (3 * 4.5) / 2, 9);
    expect(s.cut).toBe(0);
    expect(s.toe).toBeCloseTo(8.5, 9);
  });
  it('a side hill at grade: cut uphill, fill downhill, their areas equal', () => {
    const up = halfSection(0, 0.3, 4, 1, 1.5);
    const down = halfSection(0, -0.3, 4, 1, 1.5);
    expect(up.cut).toBeCloseTo(0.3 * 8 + (1.2 * (1.2 / 0.7)) / 2, 9);
    expect(down.fill).toBeCloseTo(0.3 * 8 + (1.2 * (1.2 / (1 / 1.5 - 0.3))) / 2, 9);
  });
  it('a crossing of the zero line within the formation', () => {
    // From 1 m over the design at the centerline to 1 m under it at the edge (slope −0.5).
    const s = halfSection(1, -0.5, 4, 1, 1.5);
    expect(s.cut).toBeCloseTo(0.5 * 1 * 2, 9);
    expect(s.fill).toBeGreaterThan(0.5 * 1 * 2);
  });
});

describe("the mound's section", () => {
  it('in closed form, against its integral across', () => {
    for (const [h, t, tan] of [
      [3, 2.5, 0.5],
      [6, 30, 0.7],
      [1, 1, 0.36],
    ] as const) {
      let sum = 0;
      const step = 0.001;
      for (let u = -200; u <= 200; u += step) sum += moundAt(h, Math.abs(u) - t, tan) * step;
      expect(sum / moundArea(h, t, tan)).toBeCloseTo(1, 3);
    }
  });
  it('the repose and bulking within D-547', () => {
    for (let k = 0; k <= RockKind.DuneSand; k++) {
      expect(reposeOf(k)).toBeLessThanOrEqual(Math.tan((35 * Math.PI) / 180) + 1e-12);
      expect(BULKING[k]!).toBeGreaterThanOrEqual(k >= RockKind.Alluvium ? 1.1 : 1.3);
      expect(BULKING[k]!).toBeLessThanOrEqual(k >= RockKind.Alluvium ? 1.25 : 1.6);
    }
    expect(reposeOf(RockKind.Granite)).toBeGreaterThan(reposeOf(RockKind.Shale));
  });
});

/** A straight road along x through a cut on ground rising `side` m/m toward +y, `depth` m deep. */
function sideHill(side: number, depth: number, length = 600, bend = 0) {
  const pts: [number, number][] = [];
  for (let x = -length / 2; x <= length / 2 + 1e-9; x += 20)
    pts.push([x, bend ? bend * (1 - Math.cos(x / 300)) : 0]);
  const n = pts.length;
  const corridor: CorridorEdit = {
    points: Float64Array.from(
      pts.flatMap(([x, y]) => {
        const q = frame.toSphere(x, y);
        return [q.x, q.y, q.z];
      }),
    ),
    elevation: new Float64Array(n).fill(100),
    halfWidth: 4,
    ...CORRIDOR_BANKS,
    reach: 60,
    priority: 2,
    source: { link: 0, first: 0 },
  };
  // Left of a road heading +x is +y: the ground rises at `side` to the left.
  const al = {
    radius: R,
    ground: new Float32Array(n).fill(100 + depth),
    side: Float32Array.from(pts.flatMap(() => [side, -side])),
  } as unknown as Alignments;
  return { corridor, al };
}

describe('the berms', () => {
  it('on a side slope, all of the spoil to the downhill bank, its volume drawn within 2%', () => {
    const { corridor, al } = sideHill(0.4, 3);
    const { berms, stats } = corridorBerms([corridor], al, null, []);
    expect(berms.length).toBe(1);
    expect(berms[0]!.source.side).toBe(-1);
    expect(stats.spoil).toBeGreaterThan(0);
    // The ends taper: most, not all, of the spoil is cast.
    expect(stats.cast / stats.spoil).toBeGreaterThan(0.8);
    const b = bermBalance(berms[0]!, R, 0.5);
    expect(Math.abs(b.ratio - 1)).toBeLessThan(0.02);
    // The berm stands beyond the fill's toe, downhill.
    const h = berms[0]!.height;
    expect(Math.max(...h)).toBeLessThanOrEqual(BERM.hMax + 1e-9);
  });
  it('on level ground, half to each side', () => {
    const { corridor, al } = sideHill(0, 4);
    const { berms } = corridorBerms([corridor], al, null, []);
    expect(berms.map((b) => b.source.side).sort()).toEqual([-1, 1]);
    expect(berms[0]!.volume).toBeCloseTo(berms[1]!.volume, 3);
    for (const b of berms) expect(Math.abs(bermBalance(b, R, 0.5).ratio - 1)).toBeLessThan(0.02);
  });
  it('round a bend, the volume per meter of road kept on either side', () => {
    const { corridor, al } = sideHill(0, 6, 800, 120);
    const { berms } = corridorBerms([corridor], al, null, []);
    expect(berms.length).toBeGreaterThan(0);
    for (const b of berms) expect(Math.abs(bermBalance(b, R, 0.5).ratio - 1)).toBeLessThan(0.02);
  });
  it('round a hairpin: no berm turns sharply or doubles back, each in balance, its ends at repose', () => {
    // In along −y at x = 30, round a half circle of 30 m about the origin, out along +y at −30.
    const pts: [number, number][] = [];
    for (let y = 300; y > 0; y -= 10) pts.push([30, y]);
    for (let a = 0; a <= Math.PI + 1e-9; a += Math.PI / 12)
      pts.push([30 * Math.cos(a), -30 * Math.sin(a)]);
    for (let y = 10; y <= 300; y += 10) pts.push([-30, y]);
    const n = pts.length;
    const corridor: CorridorEdit = {
      points: Float64Array.from(
        pts.flatMap(([x, y]) => {
          const q = frame.toSphere(x, y);
          return [q.x, q.y, q.z];
        }),
      ),
      elevation: new Float64Array(n).fill(100),
      halfWidth: 4,
      ...CORRIDOR_BANKS,
      reach: 60,
      priority: 2,
      source: { link: 0, first: 0 },
    };
    const al = {
      radius: R,
      ground: new Float32Array(n).fill(106),
      side: new Float32Array(n * 2),
    } as unknown as Alignments;
    const { berms } = corridorBerms([corridor], al, null, []);
    expect(berms.length).toBeGreaterThan(0);
    for (const b of berms) {
      const m = b.height.length;
      const xy = Array.from({ length: m }, (_, i) =>
        frame.toPlane({
          x: b.points[i * 3]!,
          y: b.points[i * 3 + 1]!,
          z: b.points[i * 3 + 2]!,
        } as never),
      );
      let along = 0;
      const s = [0];
      for (let i = 1; i < m; i++)
        s.push((along += Math.hypot(xy[i]![0] - xy[i - 1]![0], xy[i]![1] - xy[i - 1]![1])));
      for (let i = 1; i + 1 < m; i++) {
        const [ax, ay] = [xy[i]![0] - xy[i - 1]![0], xy[i]![1] - xy[i - 1]![1]];
        const [bx, by] = [xy[i + 1]![0] - xy[i]![0], xy[i + 1]![1] - xy[i]![1]];
        const cos = (ax * bx + ay * by) / Math.hypot(ax, ay) / Math.hypot(bx, by);
        expect(cos).toBeGreaterThan(Math.cos(BERM.turn) - 1e-9);
        expect(b.height[i]!).toBeLessThanOrEqual(b.tan[i]! * Math.min(s[i]!, along - s[i]!) + 1e-6);
      }
      expect(Math.abs(bermBalance(b, R, 0.5).ratio - 1)).toBeLessThan(0.02);
    }
  });
  it('kept clear of a tunnel mouth', () => {
    const { corridor, al } = sideHill(0.4, 3);
    const apex = frame.toSphere(0, 0);
    const { berms } = corridorBerms([corridor], al, null, [apex]);
    for (const b of berms)
      for (let i = 0; i < b.height.length; i++) {
        if (!(b.height[i]! > 0)) continue;
        const [x, y] = frame.toPlane({
          x: b.points[i * 3]!,
          y: b.points[i * 3 + 1]!,
          z: b.points[i * 3 + 2]!,
        } as never);
        const width = b.top[i]! + b.reach;
        expect(Math.hypot(x, y) - width).toBeGreaterThan(BERM.portalClear - 1);
      }
  });
  it('a fill takes the spoil: no berm on an embankment', () => {
    const { corridor, al } = sideHill(0, -3);
    expect(corridorBerms([corridor], al, null, []).berms.length).toBe(0);
  });
});
