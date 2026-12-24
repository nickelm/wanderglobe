import { beforeAll, describe, expect, it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { planGround } from '../src/world/water/drawnGround';
import type { DrawnGround } from '../src/world/water/drawnGround';
import { planWater } from '../src/world/water/plan';
import type { WaterPlan } from '../src/world/water/plan';
import { ChannelType, channelTypeOf, EX, EX_FLAGS, EXTRA_FIELDS } from '../src/world/water/types';
import { waterInput } from './helpers/waterInput';

const F = RIVER_SEGMENT_FIELDS;
const input = waterInput();
const R = input.radius;
let plan: WaterPlan;

beforeAll(() => {
  plan = planWater(input);
}, 60_000);

const data = () => plan.pool.all.data;
const typeOf = (s: number) => plan.pool.extra[s * EXTRA_FIELDS + EX.type]!;
const lengthOf = (s: number) => {
  const d = data();
  const o = s * F;
  return Math.hypot(d[o + 3]! - d[o]!, d[o + 4]! - d[o + 1]!, d[o + 5]! - d[o + 2]!) * R;
};
/** Every connected line of the plan: rivers, oxbow lakes and deltas' arms. */
const lines = () => [plan.lines, plan.oxbows, plan.arms].flatMap(ranges);
function ranges(starts: Uint32Array): [number, number][] {
  return Array.from({ length: starts.length - 1 }, (_, k) => [starts[k]!, starts[k + 1]!]);
}

/** The global grid's cell under `d`. */
function cellOf(d: Readonly<Vec3d>): number {
  const { n } = input;
  const q = directionToCubeFace(d);
  return (q.face * n + Math.floor(q.v * n)) * n + Math.floor(q.u * n);
}

/** Slope and correlation of log y over log x. */
function powerLaw(points: readonly [number, number][]): { exponent: number; r: number } {
  const n = points.length;
  const x = points.map((p) => Math.log(p[0]));
  const y = points.map((p) => Math.log(p[1]));
  const mx = x.reduce((a, v) => a + v, 0) / n;
  const my = y.reduce((a, v) => a + v, 0) / n;
  let xx = 0;
  let xy = 0;
  let yy = 0;
  for (let i = 0; i < n; i++) {
    xx += (x[i]! - mx) ** 2;
    xy += (x[i]! - mx) * (y[i]! - my);
    yy += (y[i]! - my) ** 2;
  }
  return { exponent: xy / xx, r: xy / Math.sqrt(xx * yy) };
}

/** Whether two arrays hold the same bits. */
const same = (a: Float32Array | Float64Array, b: Float32Array | Float64Array) =>
  Buffer.compare(Buffer.from(a.buffer), Buffer.from(b.buffer)) === 0;

describe('the water plan', () => {
  it('is the same, bit for bit, from the same world', () => {
    const again = planWater(waterInput());
    const used = (p: WaterPlan) => p.pool.all.data.subarray(0, p.pool.all.count * F);
    expect(again.pool.all.count).toBe(plan.pool.all.count);
    expect(same(used(again).slice(), used(plan).slice())).toBe(true);
    const extra = (p: WaterPlan) => p.pool.extra.slice(0, p.pool.all.count * EXTRA_FIELDS);
    expect(same(extra(again), extra(plan))).toBe(true);
    for (const k of ['lines', 'oxbows', 'arms', 'phases'] as const)
      expect(again[k], k).toEqual(plan[k]);
    expect(again.features).toEqual(plan.features);
    expect(again.forms).toEqual(plan.forms);
    expect(again.salt).toBe(plan.salt);
  });

  it('holds finite numbers only', () => {
    const { count } = plan.pool.all;
    expect(
      data()
        .subarray(0, count * F)
        .every(Number.isFinite),
    ).toBe(true);
    expect(plan.pool.extra.subarray(0, count * EXTRA_FIELDS).every(Number.isFinite)).toBe(true);
    for (const f of plan.features)
      for (const v of Object.values(f)) if (typeof v === 'number') expect(v).toEqual(v);
  });

  it('lets no water climb along a line, and joins its segments without a step', () => {
    const d = data();
    let climbs = 0;
    let gaps = 0;
    for (const [from, to] of lines())
      for (let s = from; s < to; s++) {
        const o = s * F;
        // Smooth and stepped surfaces alike.
        for (const w of [8, 10]) {
          if (d[o + w + 1]! > d[o + w]!) climbs++;
          if (s > from && d[o + w] !== d[o - F + w + 1]) gaps++;
        }
        for (let k = 0; s > from && k < 3; k++) if (d[o + k] !== d[o - F + 3 + k]) gaps++;
      }
    expect(climbs).toBe(0);
    expect(gaps).toBe(0);
  });

  it('stands level in lakes, and ends no river under the sea', () => {
    const d = data();
    const { lakeDepth } = input.drainage;
    let inLakes = 0;
    let level = 0;
    let lowest = Infinity;
    for (const [from, to] of ranges(plan.lines))
      for (let s = from; s < to; s++) {
        const o = s * F;
        lowest = Math.min(lowest, d[o + 9]!);
        if ((typeOf(s) & EX_FLAGS.drowned) === 0) continue;
        const c = cellOf(new Vec3d(d[o]!, d[o + 1]!, d[o + 2]!));
        if (lakeDepth[c]! <= 0.5) continue;
        inLakes++;
        if (Math.abs(d[o + 8]! - input.height[c]! - lakeDepth[c]!) < 0.05) level++;
      }
    expect(lowest).toBeGreaterThanOrEqual(0);
    expect(inLakes).toBeGreaterThan(20);
    expect(level / inLakes).toBeGreaterThan(0.95);
  });

  it("runs in a channel of its own where the ground drawn in a lake's cell stands dry", () => {
    // The land of lake cells drawn 3 m over the lake's level, as between two lakes of a chain.
    const { n, height, drainage } = input;
    const { lakeDepth } = drainage;
    const global = planGround(height, n, null);
    const dry = {
      sampler: () => (p: Readonly<Vec3d>) => {
        const c = cellOf(p);
        return lakeDepth[c]! > 0.5 ? height[c]! + lakeDepth[c]! + 3 : global(p);
      },
    } as unknown as DrawnGround;
    const other = planWater({ ...input, drawn: dry });
    const { data: d } = other.pool.all;
    const { extra } = other.pool;
    let inLakes = 0;
    let under = 0;
    for (const [from, to] of ranges(other.lines))
      for (let s = from; s < to; s++) {
        const o = s * F;
        const c = cellOf(new Vec3d(d[o]!, d[o + 1]!, d[o + 2]!));
        if (lakeDepth[c]! <= 0.5) continue;
        inLakes++;
        expect(extra[s * EXTRA_FIELDS + EX.type]! & EX_FLAGS.drowned).toBe(0);
        if (d[o + 8]! < height[c]! + lakeDepth[c]! + 3) under++;
      }
    expect(inLakes).toBeGreaterThan(20);
    // The steps of this ground at the cells' borders are steeper than a river cuts at once.
    expect(under / inLakes).toBeGreaterThan(0.95);
  });

  it('falls off no wall where small valleys end high over a deep one', () => {
    // Every river that others join runs 500 m under the land round its cells.
    const { n, height, rivers } = input;
    const deep = new Set<number>();
    const d0 = data();
    for (const j of rivers.downstream)
      if (j >= 0)
        for (let s = plan.lines[j]!; s < plan.lines[j + 1]!; s++)
          deep.add(cellOf(new Vec3d(d0[s * F]!, d0[s * F + 1]!, d0[s * F + 2]!)));
    const global = planGround(height, n, null);
    const sunk = {
      sampler: () => (p: Readonly<Vec3d>) => global(p) + (deep.has(cellOf(p)) ? 0 : 500),
    } as unknown as DrawnGround;
    const other = planWater({ ...input, drawn: sunk });
    const { data: d } = other.pool.all;
    let walls = 0;
    for (const [from, to] of ranges(other.lines))
      for (let s = from; s < to; s++) {
        const o = s * F;
        const type = other.pool.extra[s * EXTRA_FIELDS + EX.type]!;
        const drop = d[o + 8]! - d[o + 9]!;
        if (type & (EX_FLAGS.fall | EX_FLAGS.drowned)) continue;
        const length = Math.hypot(d[o + 3]! - d[o]!, d[o + 4]! - d[o + 1]!, d[o + 5]! - d[o + 2]!);
        if (drop > 4 && drop > 0.5 * length * R) walls++;
      }
    expect(walls).toBe(0);
  });

  it('ends every tributary at the place and the level of the river it joins', () => {
    const d = data();
    let joined = 0;
    input.rivers.downstream.forEach((j, k) => {
      if (j < 0) return;
      const last = (plan.lines[k + 1]! - 1) * F;
      const first = plan.lines[j]! * F;
      for (let i = 0; i < 3; i++) expect(d[last + 3 + i]).toBe(d[first + i]);
      expect(d[last + 9]).toBe(d[first + 8]);
      joined++;
    });
    expect(joined).toBeGreaterThan(5);
  });

  it('widens the rivers with the square root of their floods, and deepens them more slowly', () => {
    const { qbf, width, depth, meander, braid, multi, steep } = plan.reaches;
    const one: [number, number][] = [];
    const deep: [number, number][] = [];
    for (let i = 0; i < qbf.length; i++) {
      // One form at a time: a braided belt is three times as wide for the same water.
      if (braid[i]! + multi[i]! > 0.01 || steep[i]! > 0.01 || meander[i]! < 0.99) continue;
      one.push([qbf[i]!, width[i]!]);
      deep.push([qbf[i]!, depth[i]!]);
    }
    expect(one.length).toBeGreaterThan(100);
    const w = powerLaw(one);
    const z = powerLaw(deep);
    expect(w.exponent).toBeGreaterThan(0.45);
    expect(w.exponent).toBeLessThan(0.55);
    expect(w.r).toBeGreaterThan(0.95);
    expect(z.exponent).toBeGreaterThan(0.25);
    expect(z.exponent).toBeLessThan(w.exponent - 0.1);
    const all = powerLaw([...qbf].map((q, i) => [q, width[i]!]));
    expect(all.exponent).toBeGreaterThan(0.35);
  });

  it('has sane numbers of sane segments', () => {
    const d = data();
    const rivers = plan.lines[plan.lines.length - 1]!;
    expect(plan.lines.length).toBe(input.rivers.count + 1);
    expect(plan.oxbows[0]).toBe(rivers);
    expect(plan.arms[0]).toBe(plan.oxbows[plan.oxbows.length - 1]);
    expect(plan.arms[plan.arms.length - 1]).toBe(plan.pool.all.count);
    // The rivers run longer than their cells' lines, and not many times as long.
    const p = input.rivers.points;
    let cells = 0;
    let km = 0;
    for (let k = 0; k < input.rivers.count; k++)
      for (let i = input.rivers.offsets[k]! + 1; i < input.rivers.offsets[k + 1]!; i++)
        cells +=
          Math.hypot(
            p[i * 3]! - p[i * 3 - 3]!,
            p[i * 3 + 1]! - p[i * 3 - 2]!,
            p[i * 3 + 2]! - p[i * 3 - 1]!,
          ) * R;
    let longest = 0;
    const width = [Infinity, 0] as [number, number];
    for (let s = 0; s < rivers; s++) {
      const l = lengthOf(s);
      km += l;
      longest = Math.max(longest, l);
      width[0] = Math.min(width[0], d[s * F + 7]!);
      width[1] = Math.max(width[1], d[s * F + 7]!);
    }
    expect(longest).toBeLessThan(900);
    expect(width[0]).toBeGreaterThan(1);
    expect(width[1]).toBeLessThanOrEqual(1000);
    expect(km).toBeGreaterThan(0.9 * cells);
    expect(km).toBeLessThan(3 * cells);
  });

  it('makes the forms their places ask for', () => {
    const by = new Map<ChannelType, number>();
    for (let s = 0; s < plan.pool.all.count; s++) {
      const t = channelTypeOf(typeOf(s));
      by.set(t, (by.get(t) ?? 0) + lengthOf(s));
    }
    // Mountains, plains, outwash, a wetland and deltas are all there.
    for (const t of [
      ChannelType.Cascade,
      ChannelType.Meandering,
      ChannelType.Braided,
      ChannelType.Anastomosing,
      ChannelType.Distributary,
      ChannelType.Oxbow,
    ])
      expect(by.get(t) ?? 0, String(t)).toBeGreaterThan(1000);
    const typesOf = (starts: Uint32Array) =>
      new Set(
        ranges(starts).flatMap(([a, b]) =>
          Array.from({ length: b - a }, (_, i) => channelTypeOf(typeOf(a + i))),
        ),
      );
    expect(typesOf(plan.oxbows)).toEqual(new Set([ChannelType.Oxbow]));
    expect(typesOf(plan.arms)).toEqual(new Set([ChannelType.Distributary]));
  });
});
