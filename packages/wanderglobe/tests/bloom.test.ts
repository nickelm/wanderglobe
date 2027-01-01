import { describe, expect, it } from 'vitest';
import {
  bloomAt,
  bloomNoise,
  CLUSTER_CELL,
  DRIFT_CELL,
  growingSeason,
  localHalf,
  localYear,
  MEADOW_CELL,
  meadowShare,
  NUMBER_OPS,
} from '../src/render/world/ground/bloom';
import type { Bloom } from '../src/render/world/ground/bloom';
import { FLOWER_SORTS, sortIndex } from '../src/world/placement/flowerSorts';
import type { FlowerShape } from '../src/world/placement/flowerSorts';

/** The day of the year as a fraction after the northern spring equinox (day 79). */
const phase = (day: number) => ((((day - 79) / 365) % 1) + 1) % 1;

interface Where {
  mean: number;
  half: number;
  moisture: number;
  lat?: number;
  open?: number;
  wet?: number;
  woods?: number;
  spot?: { amount: number; sort: number };
}

/** The patterns at a place, kept: no day and no climate changes them. */
const patterns = new Map<
  string,
  Pick<Parameters<typeof bloomAt<number>>[1], 'meadow' | 'drift' | 'cluster'>
>();
function patternsAt(at: [number, number, number]) {
  const key = at.join();
  let found = patterns.get(key);
  if (!found) {
    found = {
      meadow: bloomNoise(...at, MEADOW_CELL),
      drift: bloomNoise(...at, DRIFT_CELL),
      cluster: bloomNoise(...at, CLUSTER_CELL)[0],
    };
    patterns.set(key, found);
  }
  return found;
}

function bloom(w: Where, day: number, at: [number, number, number] = [1, 2, 3]): Bloom<number> {
  const upY = Math.sin(((w.lat ?? 45) * Math.PI) / 180);
  return bloomAt(NUMBER_OPS, {
    climate: {
      mean: w.mean,
      half: localHalf(w.half, upY),
      moisture: w.moisture,
      year: localYear(phase(day), upY),
    },
    open: w.open ?? 1,
    wet: w.wet ?? 0,
    woods: w.woods ?? 0,
    ...patternsAt(at),
    detail: 0,
    spot: w.spot,
  });
}

/** Places some way apart on a sloping plane through the noise. */
const places = (n: number, step = 37) =>
  Array.from({ length: n * n }, (_, k): [number, number, number] => {
    const a = (k % n) * step;
    const b = Math.floor(k / n) * step;
    return [a % 4096, (b * 0.8 + a * 0.1) % 4096, (b * 0.6 + 900) % 4096];
  });

const COOL: Where = { mean: 8, half: 10, moisture: 0.6 };
const WARM: Where = { mean: 15, half: 9, moisture: 0.4 };
const HIGH: Where = { mean: -2, half: 10, moisture: 0.6 };
const DRY: Where = { mean: 20, half: 9, moisture: 0.2 };

/** Each sort's share of the flowers over many places, and how full they are in the mean. */
function census(w: Where, day: number) {
  const all = places(60);
  const by = Object.fromEntries(FLOWER_SORTS.map((s) => [s.name, 0])) as Record<
    FlowerShape,
    number
  >;
  let full = 0;
  for (const p of all) {
    const b = bloom(w, day, p);
    full += b.density / all.length;
    b.shares.forEach((s, k) => (by[FLOWER_SORTS[k]!.name] += (s * b.density) / all.length));
  }
  return { full, by };
}

describe('the bloom (WP-2.160b)', () => {
  it('fills about a sixth of the open land, another thinly, and leaves the rest', () => {
    const shares = places(120).map((p) =>
      meadowShare(NUMBER_OPS, bloomNoise(...p, MEADOW_CELL)[0], 0),
    );
    const part = (of: (v: number) => boolean) => shares.filter(of).length / shares.length;
    expect(part((v) => v > 0.5)).toBeGreaterThan(0.1);
    expect(part((v) => v > 0.5)).toBeLessThan(0.24);
    expect(part((v) => v > 0.02 && v <= 0.5)).toBeGreaterThan(0.08);
    expect(part((v) => v <= 0.02)).toBeGreaterThan(0.55);
  });

  it('follows the place’s own year: none in winter, the south half a year apart, the heights late', () => {
    for (const w of [COOL, WARM, HIGH]) {
      expect(census(w, 20).full, 'January').toBe(0);
      expect(census({ ...w, lat: -45 }, 20).full, 'January in the south').toBeGreaterThan(0.02);
    }
    expect(census(COOL, 150).full).toBeGreaterThan(0.05);
    expect(census({ ...COOL, lat: -45 }, 150 + 182).full).toBeCloseTo(census(COOL, 150).full, 2);
    // The first day of the year with flowers.
    const first = (w: Where) => {
      for (let day = 1; day < 365; day += 2) if (census(w, day).full > 0.005) return day;
      return 999;
    };
    expect(first(HIGH)).toBeGreaterThan(first(COOL) + 20);
    expect(first(COOL)).toBeGreaterThan(first(WARM));
  });

  it('has sorts of its own for each climate, and its weeks for each', () => {
    const lead = (w: Where, day: number) => {
      const { by } = census(w, day);
      return FLOWER_SORTS.map((s) => s.name)
        .filter((n) => by[n] > 0.004)
        .sort((a, b) => by[b] - by[a]);
    };
    expect(lead(COOL, 155).slice(0, 2).sort()).toEqual(['buttercup', 'daisy']);
    expect(lead(WARM, 150)).toContain('poppy');
    expect(lead(WARM, 150)).not.toContain('buttercup');
    expect(lead(WARM, 200)).toContain('cornflower');
    expect(lead(HIGH, 200)[0]).toBe('cushion');
    // Dry country: gold for some weeks after spring, then nothing.
    expect(lead(DRY, 95)[0]).toBe('gold');
    expect(census(DRY, 230).by.gold).toBe(0);
    // Moor: pink spikes late in summer.
    const moor = { mean: 5, half: 8, moisture: 0.7 };
    expect(census(moor, 235).by.spike).toBeGreaterThan(census(moor, 150).by.spike + 0.01);
    // A wood's blue comes before the meadow's flowers and is gone by summer.
    const wood = { ...COOL, mean: 10, open: 0, woods: 1 };
    expect(census(wood, 115).by.bell).toBeGreaterThan(0.05);
    expect(census(wood, 190).full).toBe(0);
    expect(census({ ...COOL, open: 1, wet: 1 }, 150).by.iris).toBeGreaterThan(0.01);
    expect(census(COOL, 150).by.iris).toBe(0);
  });

  it('always has something in flower where the year is even, and nothing where it never warms', () => {
    const even = { mean: 24, half: 1, moisture: 0.4, lat: 2 };
    for (const day of [10, 100, 200, 300]) expect(census(even, day).full).toBeGreaterThan(0.01);
    expect(growingSeason(NUMBER_OPS, { mean: -15, half: 6, moisture: 0.5, year: 0 }).on).toBe(0);
  });

  it('adds a spot’s own sort where no meadow is, in the warm months alone', () => {
    const bare = places(60).find((p) => bloom(COOL, 160, p).density === 0)!;
    const spot = { amount: 1, sort: sortIndex('daisy') };
    const b = bloom({ ...COOL, open: 0.3, spot }, 160, bare);
    expect(b.density).toBeGreaterThan(0.1);
    expect(b.shares[sortIndex('daisy')]).toBeGreaterThan(0.6);
    expect(bloom({ ...COOL, spot }, 20, bare).density).toBe(0);
  });

  it('names only sorts there are, which grow there, and shares that add up', () => {
    for (const p of places(30)) {
      const b = bloom(WARM, 150, p);
      if (b.density === 0) continue;
      expect(b.shares.reduce((a, s) => a + s, 0)).toBeCloseTo(1, 5);
      for (const k of b.sorts) {
        expect(FLOWER_SORTS[k]).toBeDefined();
        expect(FLOWER_SORTS[k]!.ground).toBe('open');
      }
    }
  });
});
