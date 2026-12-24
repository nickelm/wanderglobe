import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { Biome } from '../src/world/biomes';
import { RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';
import { sectionsAt } from '../src/world/water/channelSection';
import { beaverDams, DAM_TUNING, moraine, placeDam } from '../src/world/water/dams';
import { levelAt } from '../src/world/water/falls';
import { LP, LP_FIELDS } from '../src/world/water/lines';
import { planWater, pushLine } from '../src/world/water/plan';
import { SegmentPool } from '../src/world/water/pool';
import { EX_FLAGS } from '../src/world/water/types';
import { waterInput } from './helpers/waterInput';
import { column, highestRise, LINE_RADIUS, waterLine } from './helpers/waterLine';

const slope = 0.006;
const river = (set?: (s: number) => { type?: number }) =>
  waterLine({ length: 9000, level: (s) => 200 - slope * s, set });

describe('a dam on a river', () => {
  it('holds a level pond up to where the river stands as high, and drops once', () => {
    const L = river();
    const { line, mark } = placeDam(L, 6000, 9, 'built', 12, 'mill')!;
    const level = levelAt(L, 6000) + 9;
    const surf = column(line, 'surf');
    const s = column(line, 'station');
    expect(mark).toMatchObject({ s: 6000, height: 9, kind: 'built', tag: 'mill' });
    expect(mark.length).toBeCloseTo(9 / slope, 6);
    expect(highestRise(surf)).toBeLessThanOrEqual(0);
    s.forEach((x, i) => {
      if (i > 0) expect(x).toBeGreaterThan(s[i - 1]!);
      // Level behind the dam; the old river before the pond and past the dam's foot.
      if (x >= 6000 - mark.length && x <= 6000) expect(surf[i]).toBeCloseTo(level, 9);
      else expect(surf[i]).toBeCloseTo(levelAt(L, x), 9);
    });
    // One drop, from the lip to the foot.
    const drops = surf.flatMap((w, i) => (i > 0 && surf[i - 1]! - w > 1 ? [i] : []));
    expect(drops).toHaveLength(1);
    const foot = drops[0]!;
    expect(s[foot - 1]).toBe(6000);
    expect(s[foot]).toBe(6012);
    expect(surf[foot - 1]! - surf[foot]!).toBeCloseTo(9 + slope * 12, 9);
    expect(line[(foot - 1) * LP_FIELDS + LP.type]! & EX_FLAGS.fall).toBeTruthy();
    expect(line[foot * LP_FIELDS + LP.type]! & EX_FLAGS.foot).toBeTruthy();
  });

  it('spreads its water over the valley and deepens it toward the dam', () => {
    const L = river();
    const { line, mark } = placeDam(L, 6000, 9, 'built', 12)!;
    expect(mark.width).toBeGreaterThan(5 * L[LP.width]!);
    expect(mark.width).toBeLessThanOrEqual(1.2 * DAM_TUNING.widest);
    const at = (x: number, k: keyof typeof LP) =>
      column(line, k)[column(line, 'station').findIndex((s) => s >= x)]!;
    expect(at(5700, 'width')).toBeGreaterThan(at(4700, 'width'));
    expect(at(5700, 'depth')).toBeGreaterThan(at(4700, 'depth'));
    // It leaves over the dam as a river, not as a lake.
    expect(at(6000, 'width')).toBeLessThan(2 * L[LP.width]!);
  });

  it('is refused where its water has no room: past the source, in a lake, over a fall', () => {
    expect(placeDam(river(), 1000, 9, 'built', 12)).toBeNull();
    expect(placeDam(river(), 10, 1, 'built', 12)).toBeNull();
    expect(placeDam(river(), 8995, 1, 'built', 12)).toBeNull();
    for (const type of [EX_FLAGS.drowned, EX_FLAGS.fall]) {
      const L = river((s) => (s === 5000 ? { type } : {}));
      expect(placeDam(L, 6000, 9, 'built', 12)).toBeNull();
      expect(placeDam(L, 6000, 3, 'built', 12)).not.toBeNull();
    }
  });
});

describe('the dams of the wild', () => {
  it('a beaver dam lifts and lowers the ground beside its step by no more than its height', () => {
    const slope = 0.02;
    const height = 1.2;
    const L = waterLine({
      length: 900,
      step: 25,
      width: 5,
      depth: 0.4,
      level: (s) => 200 - slope * s,
      set: () => ({ left: 0.5, right: 0.5, floor: 16, floorRight: 16, wall: 0.15 }),
    });
    const { line } = placeDam(L, 500, height, 'beaver', 2)!;
    const pool = new SegmentPool(64);
    pushLine(pool, line, LINE_RADIUS, 0.3, EX_FLAGS.stream);
    const source = { segments: pool.all, extra: pool.extra, forTile: () => [] };
    const ids = Array.from({ length: line.length / LP_FIELDS - 1 }, (_, i) => i);
    const out = { h: 0, water: 0 };
    for (let s = 440; s <= 560; s += 4)
      for (let y = -60; y <= 60; y += 4) {
        const d = new Vec3d(Math.sin((s - 900) / LINE_RADIUS), y / LINE_RADIUS, 1);
        d.z = Math.cos((s - 900) / LINE_RADIUS);
        d.normalize();
        const ground = 200 - slope * s + 0.5 + 0.02 * Math.abs(y);
        sectionsAt(source, ids, d, ground, LINE_RADIUS, out);
        if (Math.abs(y) > 24) expect(Math.abs(out.h - ground)).toBeLessThan(height + 0.5);
      }
  });

  it('beavers build low ones in a row on small streams of their country', () => {
    let built = 0;
    for (let cell = 0; cell < 60; cell++) {
      const L = waterLine({ length: 1900, width: 4, flood: 2, level: (s) => 90 - 0.008 * s });
      const dams = beaverDams(L, Biome.Taiga, 0.008, 3, cell);
      built += dams.length > 0 ? 1 : 0;
      expect(dams.length).toBeLessThanOrEqual(DAM_TUNING.beaver.most);
      dams.forEach((d, i) => {
        expect(d.height).toBeGreaterThanOrEqual(DAM_TUNING.beaver.height[0]);
        expect(d.height).toBeLessThanOrEqual(DAM_TUNING.beaver.height[1]);
        if (i > 0) expect(d.s - dams[i - 1]!.s).toBeGreaterThanOrEqual(DAM_TUNING.beaver.apart[0]);
      });
      expect(beaverDams(L, Biome.HotDesert, 0.008, 3, cell)).toEqual([]);
      expect(beaverDams(L, Biome.Taiga, 0.08, 3, cell)).toEqual([]);
    }
    expect(built / 60).toBeGreaterThan(0.1);
    expect(built / 60).toBeLessThan(0.6);
  });

  it('a moraine stands in an arc over its lake, highest at the outlet', () => {
    const at = new Vec3d(0, 0, 1);
    const strips = moraine(at, new Vec3d(1, 0, 0), 50, 12, 400, LINE_RADIUS, 4, 9);
    expect(strips).toHaveLength(8);
    for (const f of strips) if (f.kind === 'strip') expect(f.levelA).toBeGreaterThan(50);
    const [first, middle] = [strips[0]!, strips[4]!];
    if (first.kind !== 'strip' || middle.kind !== 'strip') throw new Error('not a strip');
    expect(middle.levelA).toBeGreaterThan(first.levelA);
    expect(middle.a.x).toBeGreaterThan(first.a.x);
  });
});

describe('a dam the plan is given', () => {
  it('stands on the river nearest to it, with its height and its name', () => {
    const input = waterInput();
    const plain = planWater(input);
    // A river's middle that leaves room: well over its mouth, on a slope that ends the pond.
    const F = RIVER_SEGMENT_FIELDS;
    const d = plain.pool.all.data;
    const count = plain.lines.length - 1;
    let best = -1;
    for (let k = 0; k < count; k++) {
      const [from, to] = [plain.lines[k]!, plain.lines[k + 1]!];
      const mid = Math.round(from + 0.5 * (to - from));
      if (to - from > 1000 && d[from * F + 8]! - d[mid * F + 8]! > 40) best = mid;
    }
    expect(best).toBeGreaterThanOrEqual(0);
    const at = { x: d[best * F]!, y: d[best * F + 1]!, z: d[best * F + 2]! };
    const plan = planWater({ ...input, dams: [{ at, height: 6, tag: 'the old mill' }] });
    const mine = plan.features.filter((f) => f.kind === 'dam' && f.form === 'built');
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ tag: 'the old mill', size: 6 });
    const off = Math.hypot(mine[0]!.x - at.x, mine[0]!.y - at.y, mine[0]!.z - at.z) * input.radius;
    expect(off).toBeLessThan(300);
    expect(plain.features.some((f) => f.kind === 'dam' && f.form === 'built')).toBe(false);
    // The river still falls all the way.
    const e = plan.pool.all.data;
    let climbs = 0;
    for (let k = 0; k < count; k++)
      for (let s = plan.lines[k]!; s < plan.lines[k + 1]!; s++)
        if (e[s * F + 9]! > e[s * F + 8]! || e[s * F + 11]! > e[s * F + 10]!) climbs++;
    expect(climbs).toBe(0);
  });
});
