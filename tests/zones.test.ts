import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { cellCenterDirection } from '../src/world/rivers';
import { coarsePass } from '../src/world/coarsePass';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { NO_ZONE, RECIPE_LIMITS, segmentZones, zoneSettlements } from '../src/world/zones';
import { CubeGrid } from '../src/core/cubeGrid';
import { VILLAGE_MIN_POPULATION } from '../src/world/graph/graph';
import {
  makeZoneShift,
  zoneBlendOfSample,
  zoneCellOf,
  zoneCellOfSample,
} from '../src/render/common/zoneLook';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { TILE_TEXELS } from '../src/core/tiles';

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

  it("takes a sample's zone cell from its integer face coordinates (D-132)", () => {
    const uv = { face: 0, u: 0, v: 0 } as Parameters<typeof zoneCellOf>[2];
    const d = new Vec3d();
    for (const level of [0, 3, 6, 9]) {
      const samples = TILE_TEXELS * 2 ** level;
      for (let k = 0; k < 400; k++) {
        const face = k % 6;
        const gx = Math.floor((((k * 7919) % 1000) / 1000) * samples);
        const gy = Math.floor((((k * 104729) % 1000) / 1000) * samples);
        const cell = zoneCellOfSample(face, gx, gy, samples, N);
        // Off a cell's edge the projection agrees.
        const fx = (gx * N) / samples;
        const fy = (gy * N) / samples;
        if (fx % 1 > 1e-6 && fx % 1 < 1 - 1e-6 && fy % 1 > 1e-6 && fy % 1 < 1 - 1e-6) {
          cubeFaceUvToDirection(face as CubeFace, gx / samples, gy / samples, d);
          expect(cell).toBe(zoneCellOf(d, N, uv));
        }
      }
    }
    // On an edge, the cell at or above it; on the face's last edge, the cell below.
    const samples = TILE_TEXELS * 8;
    const edge = samples / N;
    expect(zoneCellOfSample(2, 3 * edge, 5 * edge, samples, N)).toBe((2 * N + 5) * N + 3);
    expect(zoneCellOfSample(2, 3 * edge - 1, 5 * edge - 1, samples, N)).toBe((2 * N + 4) * N + 2);
    expect(zoneCellOfSample(1, samples, samples, samples, N)).toBe((1 * N + N - 1) * N + N - 1);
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

  it('blends the shift between cells, so a cell draws no square (WP-2.44)', () => {
    const shift = makeZoneShift(zones, N);
    const samples = TILE_TEXELS << 10;
    const per = samples / N;
    const base: [number, number, number] = [0.6, 0.5, 0.3];
    // At a cell's center the cell itself; the weights sum to one everywhere.
    const center = zoneBlendOfSample(3, 40 * per + per / 2, 70 * per + per / 2, samples, N);
    expect(center.cells[0]).toBe((3 * N + 70) * N + 40);
    expect(center.weights[0]).toBe(1);
    // Across every row of samples the blended color moves by at most a small step from one
    // sample to the next, where the cell's own shift jumps at its edges.
    let worst = 0;
    let jump = 0;
    // Rows of 96 cells each, a 32nd of a cell per step.
    for (let row = 0; row < 24; row++) {
      const gy = Math.floor((((row * 7919) % 997) / 997) * samples);
      const x0 = ((row * 37) % (N - 96)) * per;
      let last = shift.blend(base, 2, x0, gy, samples);
      let lastCell = shift.cell(base, zoneCellOfSample(2, x0, gy, samples, N));
      for (let gx = x0 + per / 32; gx < x0 + 96 * per; gx += per / 32) {
        const w = zoneBlendOfSample(2, gx, gy, samples, N).weights;
        expect(Math.abs(w[0] + w[1] + w[2] + w[3] - 1)).toBeLessThan(1e-6);
        const now = shift.blend(base, 2, gx, gy, samples);
        const cell = shift.cell(base, zoneCellOfSample(2, gx, gy, samples, N));
        worst = Math.max(worst, ...now.map((v, i) => Math.abs(v - last[i]!)));
        jump = Math.max(jump, ...cell.map((v, i) => Math.abs(v - lastCell[i]!)));
        last = now;
        lastCell = cell;
      }
    }
    expect(jump).toBeGreaterThan(0.01);
    expect(worst).toBeLessThan(jump / 20);
  });
});
