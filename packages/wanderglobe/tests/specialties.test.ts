/** What each city is known for (WP-2.203): no neighbors alike, from the graph alone. */
import { describe, expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import type { WorldGraph } from '../src/world/graph/graph';
import { neighborCities, SPECIALTIES, specialtiesOf } from '../src/world/settlements/specialties';

/** Cities strewn over a planet, then a few towns. */
function world(seed: number, cities: number): Pick<WorldGraph, 'settlements' | 'nodes'> {
  const r = rng(seed, 'test');
  const n = cities + 5;
  const points = new Float64Array(3 * n);
  for (let i = 0; i < n; i++) {
    const y = r.range(-0.8, 0.8);
    const a = r.range(0, 2 * Math.PI);
    const q = Math.sqrt(1 - y * y);
    points.set([q * Math.cos(a), y, q * Math.sin(a)], 3 * i);
  }
  return {
    settlements: {
      cells: new Int32Array(n),
      points,
      population: Float32Array.from({ length: n }, (_, i) => (i < cities ? 60000 - i : 5000)),
      node: new Int32Array(n),
      flags: Uint8Array.from({ length: n }, () => r.int(8)),
      names: [],
    },
    nodes: [
      { terrain: { plains: 0.4, hills: 0.2, mountains: 0.1, forest: 0.3, desert: 0, ice: 0 } },
    ] as unknown as WorldGraph['nodes'],
  };
}

describe('specialties', () => {
  it.each([
    [1, 0],
    [2, 1],
    [3, 3],
    [4, 24],
    [5, 80],
    [6, 300],
  ])('of world %i with %i cities differ between neighbors', (seed, cities) => {
    const w = world(seed, cities);
    const goods = specialtiesOf(w);
    expect(goods.length).toBe(cities);
    neighborCities(w).forEach((near, i) => {
      if (cities > 1) expect(near.length).toBeGreaterThan(0);
      for (const j of near) expect(goods[j]).not.toBe(goods[i]);
    });
    expect(specialtiesOf(w)).toEqual(goods);
    if (cities >= 80) expect(new Set(goods).size).toBeGreaterThan(SPECIALTIES.length * 0.7);
  });
});
