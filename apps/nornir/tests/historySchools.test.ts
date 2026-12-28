import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { decodeSnapshot } from '../src/history';
import type { Aspect } from '../src/history/record/types';
import { Land } from '../src/history/sim/land';
import { hybridOf, landmasses, SCHOOL_TUNING, schoolFields } from '../src/history/sim/schools';

const land = new Land(
  decodeSnapshot(
    readFileSync(join(import.meta.dirname, '../assets/history/snapshot-1983.json'), 'utf8'),
  ),
);
const mass = landmasses(land);

describe('schools of magic', () => {
  it('names a hybrid by what the two aspects share, whichever comes first', () => {
    expect(hybridOf('fire', 'deep')).toBe('steam');
    expect(hybridOf('fire', 'stone')).toBe('magma');
    expect(hybridOf('ice', 'storm')).toBe('blizzard');
    expect(hybridOf('bloom', 'deep')).toBe('mire');
    const aspects: Aspect[] = ['fire', 'ice', 'deep', 'storm', 'stone', 'bloom', 'sand'];
    const kinds = new Set<string>();
    aspects.forEach((a, i) =>
      aspects.slice(i + 1).forEach((b) => {
        expect(hybridOf(a, b)).toBe(hybridOf(b, a));
        kinds.add(hybridOf(a, b));
      }),
    );
    expect(kinds.size).toBe(21);
  });

  it('is strong over the whole of a continent that has one shard, as P-030 asks', () => {
    const [field] = schoolFields(land, [0]);
    const own = Array.from(mass.keys()).filter((i) => mass[i] === mass[0]);
    expect(field.home).toEqual(own);
    expect(field.strength[0]).toBe(1);
    for (const i of own) expect(field.strength[i]).toBeGreaterThan(SCHOOL_TUNING.home - 1e-6);
  });

  it('shares a continent among its shards, and fades past the border', () => {
    const own = Array.from(mass.keys()).filter((i) => mass[i] === mass[0]);
    const other = own[own.length - 1];
    const [a, b] = schoolFields(land, [0, other]);
    expect([...a.home, ...b.home].sort((x, y) => x - y)).toEqual(own);
    expect(a.home.length).toBeGreaterThan(0);
    for (const i of b.home) {
      expect(a.strength[i]).toBeLessThan(SCHOOL_TUNING.home);
      expect(b.strength[i]).toBeGreaterThan(a.strength[i]);
    }
    // Both strong somewhere, and somewhere only one of them.
    const { hybrid } = SCHOOL_TUNING;
    expect(own.some((i) => a.strength[i] > hybrid && b.strength[i] > hybrid)).toBe(true);
    expect(own.some((i) => a.strength[i] > hybrid && b.strength[i] < hybrid)).toBe(true);
  });
});
