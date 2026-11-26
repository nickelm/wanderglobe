/**
 * The map's settlements and infrastructure: roads, railways, symbols, the urban
 * fill's coverage texels, settlement glyphs and their labels.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection, projectToCubeFace } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import { DEG } from '../src/core/units';
import { cityModel, townModel, villageModel } from '../src/render/map/glyphGeometry';
import { layoutCityGlyphs } from '../src/render/map/infra/cityGlyphs';
import { buildInfraOverlays, smoothPolyline } from '../src/render/map/infra/infraModel';
import { urbanTexels } from '../src/render/map/infra/urbanTexture';
import { buildLabels } from '../src/render/map/labels/labelModel';
import { MARK_SHAPES } from '../src/render/map/overlays/mapOverlayModel';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { RoadClass, URBAN_VERTICES } from '../src/world/graph/graph';

describe('map infrastructure on a generated world', () => {
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(128) });
  const o = buildInfraOverlays(w.graph);

  it('draws every road in the Region band and motorways from the Continent band', () => {
    const roads = o.lines.filter((l) => l.layer === 'roads');
    const region = roads.filter((l) => l.bands.includes('region'));
    const continent = roads.filter((l) => l.bands.includes('continent'));
    expect(region.length).toBe(w.graph.roads.count);
    const motorways = Array.from(w.graph.roads.roadClass).filter((c) => c === RoadClass.Motorway);
    expect(continent.length).toBe(motorways.length);
    // Casings darker than the ink, from the map's palette.
    for (const l of roads) expect(l.style.casingColor).toBeDefined();
  });

  it('draws railways with ticks, and symbols for every site', () => {
    const rails = o.lines.filter((l) => l.layer === 'railways');
    expect(rails.length).toBe(2 * w.graph.railways.lines.count);
    expect(rails.some((l) => l.style.dash > 0 && !l.style.roundEnds)).toBe(true);
    const shapes = new Set(o.marks.map((m) => m.shape));
    for (const s of ['rail-yard', 'bridge'] as const) expect(shapes.has(s), s).toBe(true);
    for (const m of o.marks) expect(MARK_SHAPES).toContain(m.shape);
    expect(o.marks.filter((m) => m.shape === 'rail-yard').length).toBe(
      w.graph.railways.yards.cells.length,
    );
    // Bridges lie along a tangent of the ground; other symbols stand upright.
    for (const m of o.marks) {
      const len = Math.hypot(...m.axis);
      if (m.shape === 'bridge') {
        expect(len).toBeCloseTo(1, 5);
        const d = m.axis[0] * m.point[0] + m.axis[1] * m.point[1] + m.axis[2] * m.point[2];
        expect(Math.abs(d)).toBeLessThan(1e-6);
      } else expect(len).toBe(0);
    }
  });

  it('labels cities and routes', () => {
    const labels = buildLabels(w.graph, () => 0);
    const cities = labels.filter((l) => l.style === 'city');
    expect(cities.length).toBeGreaterThan(0);
    const roads = labels.filter((l) => l.layer === 'roads');
    expect(roads.length).toBeGreaterThan(0);
    for (const l of roads) {
      expect(l.placement).toBe('line');
      expect(l.bands).toEqual(['region']);
    }
  });

  it('marks cities at both bands, villages only near the ground', () => {
    const sets = layoutCityGlyphs(w.graph.settlements, () => 0);
    const count = (kind: string, band: string) =>
      sets.find((x) => x.kind === kind && x.band === band)?.count ?? 0;
    expect(count('city', 'continent')).toBe(count('city', 'region'));
    expect(count('village', 'continent')).toBe(0);
    expect(count('village', 'region')).toBeGreaterThan(0);
    const total = sets.filter((x) => x.band === 'region').reduce((s, x) => s + x.count, 0);
    expect(total).toBe(w.graph.settlements.cells.length);
  });
});

describe('map infrastructure helpers', () => {
  it('smooths polylines on the sphere and keeps their ends', () => {
    const pts = [0, 10, 20, 30].flatMap((lon, i) => {
      const d = latLonToDirection((i % 2) * DEG, lon * DEG);
      return [d.x, d.y, d.z];
    });
    const s = smoothPolyline(Float64Array.from(pts));
    expect(s.length / 3).toBeGreaterThan(4);
    expect(Array.from(s.subarray(0, 3))).toEqual(pts.slice(0, 3));
    expect(Array.from(s.subarray(s.length - 3))).toEqual(pts.slice(-3));
    for (let i = 0; i < s.length / 3; i++)
      expect(Math.hypot(s[i * 3]!, s[i * 3 + 1]!, s[i * 3 + 2]!)).toBeCloseTo(1, 12);
  });

  it('rasterizes urban polygons into coverage texels', () => {
    const n = 256;
    const c = latLonToDirection(0, 0); // +Z face center
    const r = 0.02; // rad
    const points = new Float64Array(URBAN_VERTICES * 3);
    for (let k = 0; k < URBAN_VERTICES; k++) {
      const a = (k / URBAN_VERTICES) * 2 * Math.PI;
      const d = c.clone();
      d.x += r * Math.cos(a);
      d.y += r * Math.sin(a);
      d.normalize();
      points.set([d.x, d.y, d.z], k * 3);
    }
    const tex = urbanTexels({ points, area: new Float32Array([0]) }, n, 1, 0);
    const uv = projectToCubeFace(c, 4);
    const at = (u: number, v: number) =>
      tex[4 * n * n + Math.floor(v * n) * n + Math.floor(u * n)]!;
    expect(at(uv.u, uv.v)).toBe(255);
    expect(at(uv.u + 0.2, uv.v)).toBe(0);
    let covered = 0;
    for (let i = 4 * n * n; i < 5 * n * n; i++) covered += tex[i]! / 255;
    // Disk of radius r on the face: (r / (π/2) · n)² · π texels, near the face center.
    const expected = Math.PI * ((r / (Math.PI / 2)) * n) ** 2;
    expect(covered).toBeGreaterThan(0.9 * expected);
    expect(covered).toBeLessThan(1.1 * expected);
  });

  it('draws towns larger than life, and villages at least a few texels across', () => {
    const n = 256;
    const ring = (r: number) => {
      const c = latLonToDirection(0, 0);
      const points = new Float64Array(URBAN_VERTICES * 3);
      for (let k = 0; k < URBAN_VERTICES; k++) {
        const a = (k / URBAN_VERTICES) * 2 * Math.PI;
        const d = c.clone();
        d.x += r * Math.cos(a);
        d.y += r * Math.sin(a);
        d.normalize();
        points.set([d.x, d.y, d.z], k * 3);
      }
      return { points, area: new Float32Array([0]) };
    };
    const sum = (t: Uint8Array) => t.reduce((s, x) => s + x / 255, 0);
    const big = ring(0.02);
    const ratio = sum(urbanTexels(big, n, 1.6, 0)) / sum(urbanTexels(big, n, 1, 0));
    expect(ratio).toBeGreaterThan(0.95 * 1.6 ** 2);
    expect(ratio).toBeLessThan(1.05 * 1.6 ** 2);
    // A village far below a texel still covers about π · 1.6² texels.
    const tiny = sum(urbanTexels(ring(1e-5), n, 1.6, 1.6));
    expect(tiny).toBeGreaterThan(0.8 * Math.PI * 1.6 ** 2);
    expect(tiny).toBeLessThan(1.2 * Math.PI * 1.6 ** 2);
  });

  it('builds closed settlement models standing on the ground', () => {
    for (const make of [villageModel, townModel, cityModel]) {
      const m = make();
      expect(m.position.length % 9).toBe(0);
      expect(m.part.length).toBe(m.position.length / 3);
      for (let i = 2; i < m.position.length; i += 3)
        expect(m.position[i]!).toBeGreaterThanOrEqual(0);
      for (let i = 0; i < m.position.length; i += 3)
        expect(Math.hypot(m.position[i]!, m.position[i + 1]!)).toBeLessThan(0.7);
      expect(Array.from(m.part)).toContain(1);
    }
  });
});
