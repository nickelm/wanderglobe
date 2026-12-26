import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { sectionsAt } from '../src/world/water/channelSection';
import { pushLine } from '../src/world/water/plan';
import type { LineEnds } from '../src/world/water/plan';
import { SegmentPool } from '../src/world/water/pool';
import { EX, EX_FLAGS, EXTRA_FIELDS } from '../src/world/water/types';
import { LINE_RADIUS, waterLine } from './helpers/waterLine';

const LENGTH = 1200;
const BOTH = EX_FLAGS.runsUp | EX_FLAGS.runsDown;

/** A stream that runs straight down ground of height `ground(s)`, a point every 28 m, as on a link. */
function stream(ground: (s: number) => number, beyond?: LineEnds) {
  const L = waterLine({
    length: LENGTH,
    step: LENGTH / 43,
    width: 3,
    depth: 0.4,
    flood: 2,
    level: (s) => ground(s) - 2,
    set: () => ({ left: 0.5, right: 0.5, floor: 15, floorRight: 15, wall: 0.3, cut: 1.5 }),
  });
  const pool = new SegmentPool(64);
  pushLine(pool, L, LINE_RADIUS, 0.3, EX_FLAGS.stream, beyond);
  return pool;
}

const type = (pool: SegmentPool, s: number) => pool.extra[s * EXTRA_FIELDS + EX.type]!;

/** The greatest bend (m) of the ground's change over 8 m along the stream, 12 to 60 m beside it. */
function roughest(pool: SegmentPool, ground: (s: number) => number, from: number, to: number) {
  const source = { segments: pool.all, extra: pool.extra, forTile: () => [] };
  const ids = Array.from({ length: pool.all.count }, (_, i) => i);
  const out = { h: 0, water: 0 };
  let most = 0;
  for (let y = 12; y <= 60; y += 4) {
    const change: number[] = [];
    for (let s = from; s <= to; s += 4) {
      const lon = (s - LENGTH) / LINE_RADIUS;
      const d = new Vec3d(Math.sin(lon), y / LINE_RADIUS, Math.cos(lon)).normalize();
      change.push(sectionsAt(source, ids, d, ground(s), LINE_RADIUS, out).h - ground(s));
    }
    for (let i = 1; i + 1 < change.length; i++)
      most = Math.max(most, Math.abs(change[i - 1]! - 2 * change[i]! + change[i + 1]!));
  }
  return most;
}

describe('the banks of a stream on steep ground (D-1055)', () => {
  it('leave no row of bumps beside it, however steep the wall', () => {
    for (const slope of [0.2, 0.5, 1, 1.5, 2.2]) {
      // A wall that curves a little, so that the line keeps its points.
      const ground = (s: number) => 4000 - slope * (s + 40 * Math.sin(s / 260));
      const pool = stream(ground);
      expect(pool.all.count).toBeGreaterThan(8);
      const now = roughest(pool, ground, 100, 1100);
      // Without the marks, as it was.
      for (let s = 0; s < pool.all.count; s++)
        pool.extra[s * EXTRA_FIELDS + EX.type] = type(pool, s) & ~BOTH;
      const before = roughest(pool, ground, 100, 1100);
      expect(now, `slope ${slope}`).toBeLessThan(0.5);
      expect(before, `slope ${slope}, without the marks`).toBeGreaterThan(5 * slope);
    }
  });

  it('build no ledge where the wall falls sideways too', () => {
    const across = 0.8;
    const ground = (s: number) => 4000 - s - 40 * Math.sin(s / 260);
    const rise = (pool: SegmentPool) => {
      const source = { segments: pool.all, extra: pool.extra, forTile: () => [] };
      const ids = Array.from({ length: pool.all.count }, (_, i) => i);
      const out = { h: 0, water: 0 };
      let most = 0;
      for (let s = 100; s <= 1100; s += 4)
        for (let y = 4; y <= 60; y += 2) {
          const lon = (s - LENGTH) / LINE_RADIUS;
          const d = new Vec3d(Math.sin(lon), -y / LINE_RADIUS, Math.cos(lon)).normalize();
          const h = ground(s) - across * y;
          most = Math.max(most, sectionsAt(source, ids, d, h, LINE_RADIUS, out).h - h);
        }
      return most;
    };
    const pool = stream(ground);
    expect(rise(pool)).toBeLessThan(1);
    for (let s = 0; s < pool.all.count; s++)
      pool.extra[s * EXTRA_FIELDS + EX.type] = type(pool, s) & ~BOTH;
    expect(rise(pool)).toBeGreaterThan(8);
  });

  it('run on only into a reach that falls as they do', () => {
    // Down a wall and out onto a plain.
    const foot = 700;
    const ground = (s: number) => 900 - 0.001 * s + Math.max(0, foot - s);
    const pool = stream(ground, [1, NaN]);
    const n = pool.all.count;
    const steep = Array.from({ length: n }, (_, s) => s).filter(
      (s) => pool.all.data[s * 12 + 10]! - pool.all.data[s * 12 + 11]! > 20,
    );
    const last = steep[steep.length - 1]!;
    expect(steep.length).toBeGreaterThan(1);
    expect(type(pool, 0) & BOTH).toBe(BOTH);
    // At the wall's foot the steep bank would cut into the plain's.
    expect(type(pool, last) & EX_FLAGS.runsDown).toBe(0);
    // The line's own end leads nowhere.
    expect(type(pool, n - 1) & EX_FLAGS.runsDown).toBe(0);
  });
});
