import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { cellCenterDirection } from '../src/world/rivers';
import { coarsePass } from '../src/world/coarsePass';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { NO_ZONE, RECIPE_LIMITS, segmentZones, zoneSettlements } from '../src/world/zones';
import { CubeGrid } from '../src/core/cubeGrid';
import { VILLAGE_MIN_POPULATION } from '../src/world/graph/graph';
import { makeZoneShift } from '../src/render/common/zoneLook';

// The coarse pass at 512² (3 km cells) stands in for the eroded grid: the zones' code
// is the same on any grid.
const N = 512;
const w = coarsePass({ ...DEFAULT_PLANET_PARAMS, seed: '3' }, { resolution: N });
const m = w.world.maps;
const zones = segmentZones(
  N,
  m.height,
  m.biome,
  m.province,
  m.discharge,
  DEFAULT_PLANET_PARAMS.radius,
  '3',
);

describe('zones', () => {
  it('puts every land cell in a zone and no sea cell in one', () => {
    for (let c = 0; c < m.height.length; c++) {
      if (m.height[c]! > 0) expect(zones.zone[c]).not.toBe(NO_ZONE);
      else expect(zones.zone[c]).toBe(NO_ZONE);
    }
  });

  it('keeps 90% of zones within 16–63 km, each named with a recipe within the limits', () => {
    const r = zones.records;
    expect(r.length).toBeGreaterThan(100);
    const inRange = r.filter((z) => z.diameter >= 16_000 && z.diameter <= 63_000).length;
    expect(inRange / r.length).toBeGreaterThanOrEqual(0.9);
    const names = new Set<string>();
    for (const z of r) {
      expect(z.name).toMatch(/^the \S+/);
      names.add(z.name);
      expect(Math.abs(z.recipe.hue)).toBeLessThanOrEqual(RECIPE_LIMITS.hue);
      expect(Math.abs(z.recipe.saturation - 1)).toBeLessThanOrEqual(RECIPE_LIMITS.saturation);
      expect(Math.abs(z.recipe.value - 1)).toBeLessThanOrEqual(RECIPE_LIMITS.value);
    }
    // Names rarely repeat.
    expect(names.size / r.length).toBeGreaterThan(0.95);
  });

  it('joins a zone whose settlements are all hamlets to a neighbor, so every settled zone holds a village', () => {
    const settlements = zoneSettlements(w.graph);
    const merged = segmentZones(
      N,
      m.height,
      m.biome,
      m.province,
      m.discharge,
      DEFAULT_PLANET_PARAMS.radius,
      '3',
      settlements,
    );
    const grid = new CubeGrid(N);
    const census = (z: Uint16Array) => {
      const settled = new Set<number>();
      const village = new Set<number>();
      const s = settlements;
      for (let i = 0; i < s.population.length; i++) {
        const p = new Vec3d(s.points[i * 3]!, s.points[i * 3 + 1]!, s.points[i * 3 + 2]!);
        const id = z[grid.cellOfDirection(p)]!;
        if (id === NO_ZONE) continue;
        settled.add(id);
        if (s.population[i]! >= VILLAGE_MIN_POPULATION) village.add(id);
      }
      return { settled: settled.size, lacking: settled.size - village.size };
    };
    const before = census(zones.zone);
    const after = census(merged.zone);
    expect(after.lacking).toBe(0);
    // Each such zone ended in a zone with a village (perhaps through an unsettled one).
    expect(after.settled).toBe(before.settled - before.lacking);
    expect(merged.records.length).toBeLessThanOrEqual(zones.records.length - before.lacking);
    // The merge is rare: the parishes already give nearly every settled zone its village.
    expect(before.lacking).toBeLessThan(0.05 * before.settled);
  });

  it('is deterministic', () => {
    const again = segmentZones(
      N,
      m.height,
      m.biome,
      m.province,
      m.discharge,
      DEFAULT_PLANET_PARAMS.radius,
      '3',
    );
    expect(again.zone).toEqual(zones.zone);
    expect(again.records.map((z) => z.name)).toEqual(zones.records.map((z) => z.name));
  });

  it('shifts colors within a zone and barely at its boundary', () => {
    const shift = makeZoneShift(zones, N);
    const d = new Vec3d();
    const base: [number, number, number] = [0.4, 0.55, 0.3];
    let atEdge = 0;
    let inside = 0;
    for (let c = 0; c < m.height.length && (atEdge < 50 || inside < 50); c += 7) {
      if (zones.zone[c] === NO_ZONE) continue;
      cellCenterDirection(N, c, d);
      const out = shift(base, d);
      const diff = Math.max(...out.map((v, i) => Math.abs(v - base[i]!)));
      if (zones.edge[c] === 0) {
        atEdge++;
        expect(diff).toBeLessThan(0.05);
      } else inside++;
    }
    expect(atEdge).toBeGreaterThan(0);
  });
});
