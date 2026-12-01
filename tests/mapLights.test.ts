import { describe, expect, it } from 'vitest';
import { lightRadiusPx, mapLightList, minLightRadiusPx } from '../src/render/map/mapLights';
import type { WorldGraph } from '../src/world/graph/graph';

describe('night lights', () => {
  it('sizes settlement lights by population, from hamlets to the largest cities', () => {
    expect(lightRadiusPx(50)).toBe(0.6);
    expect(lightRadiusPx(200)).toBe(0.9);
    expect(lightRadiusPx(2000)).toBeCloseTo(0.9, 12);
    expect(lightRadiusPx(8000)).toBeCloseTo(2.3, 12);
    expect(lightRadiusPx(5e6)).toBe(3.5);
    let prev = 0;
    for (let p = 100; p < 1e7; p *= 1.7) {
      expect(lightRadiusPx(p)).toBeGreaterThanOrEqual(prev);
      prev = lightRadiusPx(p);
    }
  });

  it('lists settlements on the terrain, never below sea level', () => {
    const graph = {
      settlements: {
        cells: Int32Array.from([0, 1, 2]),
        points: Float64Array.from([0, 0, 1, 1, 0, 0, 0, -1, 0]),
        population: Float32Array.from([1000, 64000, 3000]),
      },
    } as unknown as WorldGraph;
    const heights = (x: number, y: number) => (y < 0 ? -50 : 300 + x);
    const list = mapLightList(graph, heights);
    expect(list.count).toBe(3);
    expect(list.data.length).toBe(15);
    // Second settlement: direction, radius by population, height at its point.
    expect(Array.from(list.data.subarray(5, 10))).toEqual([1, 0, 0, lightRadiusPx(64000), 301]);
    // A settlement below sea level sits at sea level.
    expect(list.data[2 * 5 + 4]).toBe(0);
  });

  it('thins lights by map scale: every village at the floor, larger towns at the globe', () => {
    expect(minLightRadiusPx(100)).toBe(0);
    expect(minLightRadiusPx(300)).toBe(0);
    expect(minLightRadiusPx(1200)).toBeCloseTo(1.2, 12);
    expect(minLightRadiusPx(2600)).toBeGreaterThan(1.8);
    expect(minLightRadiusPx(1e6)).toBe(2.5);
    // At the ceiling a town of 16,000 shows, a village of 2,000 does not.
    expect(lightRadiusPx(16000)).toBeGreaterThan(minLightRadiusPx(2600));
    expect(lightRadiusPx(2000)).toBeLessThan(minLightRadiusPx(2600));
  });
});
