/**
 * The map's settlements and infrastructure: roads, bridge symbols, the urban
 * fill's coverage texels, settlement glyphs and their labels.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection, projectToCubeFace } from '../src/core/coords';
import { CubeGrid } from '../src/core/cubeGrid';
import { DEG } from '../src/core/units';
import { cityModel, hamletModel, townModel, villageModel } from '../src/render/map/glyphGeometry';
import { layoutCityGlyphs } from '../src/render/map/infra/cityGlyphs';
import {
  buildInfraOverlays,
  ROAD_COLORS,
  ROAD_WIDTHS,
  CONTINENT_MAIN_ROAD,
  smoothPolyline,
} from '../src/render/map/infra/infraModel';
import { urbanTexels } from '../src/render/map/infra/urbanTexture';
import { buildLabels } from '../src/render/map/labels/labelModel';
import type { MapLabel } from '../src/render/map/labels/labelModel';
import { HERE_MARK, hereMark, MARK_SHAPES } from '../src/render/map/overlays/mapOverlayModel';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { TRACK_STYLE } from '../src/render/map/infra/pathModel';
import {
  polylinePoint,
  RoadClass,
  roadPolyline,
  settlementKind,
  URBAN_VERTICES,
} from '../src/world/graph/graph';
import { NETWORK } from '../src/world/networks/link';
import type { Alignments } from '../src/world/networks/alignments';

describe('map infrastructure on a generated world', () => {
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(128) });
  const o = buildInfraOverlays(w.graph);

  it('draws every road once in the Region band, no track (`buildPathOverlays`), and main roads at the Continent band too', () => {
    const all = o.lines.filter((l) => l.layer === 'roads');
    const region = all.filter((l) => l.bands.includes('region'));
    expect(region.length).toBe(w.graph.roads.count);
    expect(TRACK_STYLE.width).toBeLessThan(ROAD_WIDTHS[RoadClass.Local]!.width);
    const roads = region;
    expect(roads.every((l) => l.style.dash === 0)).toBe(true);
    for (const l of roads) expect(l.bands).toEqual(['region']);
    const cls = Array.from(w.graph.roads.roadClass);
    const main = cls.filter((c) => c === RoadClass.Main).length;
    const continent = all.filter((l) => l.bands.includes('continent'));
    expect(continent.length).toBe(main);
    for (const l of continent) expect(l.style.width).toBe(CONTINENT_MAIN_ROAD.width);
    expect(main).toBeGreaterThan(0);
    expect(main).toBeLessThan(cls.length);
    // Two styles: main roads wider, in a darker ink, after (over) the local roads.
    const widths = new Set(roads.map((l) => l.style.width));
    expect(widths).toEqual(
      new Set([ROAD_WIDTHS[RoadClass.Main]!.width, ROAD_WIDTHS[RoadClass.Local]!.width]),
    );
    expect(ROAD_WIDTHS[RoadClass.Main]!.width).toBeGreaterThan(ROAD_WIDTHS[RoadClass.Local]!.width);
    const lum = (c: number) => ((c >> 16) & 255) + ((c >> 8) & 255) + (c & 255);
    expect(lum(ROAD_COLORS[RoadClass.Main]!.ink)).toBeLessThan(
      lum(ROAD_COLORS[RoadClass.Local]!.ink),
    );
    const firstMain = roads.findIndex((l) => l.style.width === ROAD_WIDTHS[RoadClass.Main]!.width);
    expect(
      roads.slice(firstMain).every((l) => l.style.width === ROAD_WIDTHS[RoadClass.Main]!.width),
    ).toBe(true);
    // Casings darker than the ink, from the map's palette.
    for (const l of roads) expect(lum(l.style.casingColor!)).toBeLessThan(lum(l.style.color));
  });

  it('draws only roads as lines, and a symbol for every road bridge', () => {
    expect(new Set(o.lines.map((l) => l.layer))).toEqual(new Set(['roads']));
    for (const m of o.marks) expect(MARK_SHAPES).toContain(m.shape);
    expect(o.marks.filter((m) => m.shape === 'bridge').length).toBe(
      Array.from(w.graph.bridges.road).filter((r) => r >= 0).length,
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

  it('draws a road that is laid as it winds, and its bridges on it (WP-2.295)', () => {
    const { roads, bridges } = w.graph;
    const over = Array.from(bridges.road).findIndex((r) => r >= 0);
    const road = over >= 0 ? bridges.road[over]! : 0;
    const ends = roadPolyline(roads, road);
    const n = ends.length / 3;
    const a = polylinePoint(ends, 0);
    const b = polylinePoint(ends, n - 1);
    // A made record: the road from end to end by a point well off its coarse line.
    const R = w.graph.radius;
    const mid = [0, 1, 2].map((c) => (a[c]! + b[c]!) / 2 + (c === 1 ? 3000 / R : 0));
    const l = Math.hypot(...mid);
    const pts = [a, mid.map((x) => x / l), b];
    const origin = a.map((x) => x * R);
    const al = {
      radius: R,
      count: 1,
      network: Uint8Array.of(NETWORK.Road),
      line: Int32Array.of(road),
      offsets: Uint32Array.of(0, 3),
      origin: Float64Array.from(origin),
      offset: Float32Array.from(pts.flatMap((p) => p.map((x, c) => x! * R - origin[c]!))),
      design: Float32Array.of(10, 20, 30),
      crossings: new Float64Array(0),
      crossingLink: new Int32Array(0),
      crossingBridge: new Int32Array(0),
    } as unknown as Alignments;
    const laid = buildInfraOverlays(w.graph, al);
    const region = laid.lines.filter((x) => x.bands.includes('region'));
    expect(region.length).toBe(roads.count);
    const own = region.filter((x) => x.heights);
    expect(own).toHaveLength(1);
    expect(own[0]!.heights![0]).toBe(10);
    // Farther out the coarse lines stay.
    const far = (x: typeof o) => x.lines.filter((y) => y.bands.includes('continent'));
    expect(far(laid).length).toBe(far(o).length);
    if (over < 0) return;
    const mark = laid.marks.find((m) => m.key === `bridge:road:${over}`)!;
    const line = own[0]!.points;
    const off = Array.from({ length: line.length / 3 }, (_, i) =>
      Math.hypot(...polylinePoint(line, i).map((x, c) => x - mark.point[c]!)),
    );
    expect(Math.min(...off)).toBe(0);
  });

  it('labels settlements by kind, the hamlets not at all, and routes', () => {
    const labels = buildLabels(w.graph, () => 0);
    const cities = labels.filter((l) => l.style === 'city');
    expect(cities.length).toBeGreaterThan(0);
    // Every settlement but the hamlets has a label in its kind's style, and a mark.
    const s = w.graph.settlements;
    const byKind = new Map<string, MapLabel[]>();
    for (const l of labels) {
      if (l.settlement === undefined) continue;
      byKind.set(l.style, [...(byKind.get(l.style) ?? []), l]);
    }
    expect(byKind.has('hamlet')).toBe(false);
    for (const kind of ['city', 'town', 'village'] as const) {
      const n = Array.from(s.population).filter((p) => settlementKind(p) === kind).length;
      expect(byKind.get(kind)?.length ?? 0, kind).toBe(n);
      for (const l of byKind.get(kind) ?? []) expect(l.mark, kind).toBeGreaterThan(0);
    }
    // Every city above every town, every town above every village.
    const lo = (k: string) => Math.min(...byKind.get(k)!.map((l) => l.importance));
    const hi = (k: string) => Math.max(...byKind.get(k)!.map((l) => l.importance));
    expect(lo('city')).toBeGreaterThan(hi('town'));
    expect(lo('town')).toBeGreaterThan(hi('village'));
    const roads = labels.filter((l) => l.layer === 'roads');
    expect(roads.length).toBeGreaterThan(0);
    for (const l of roads) {
      expect(l.placement).toBe('line');
      expect(l.bands).toEqual(['region']);
    }
  });

  it('marks cities at both bands, towns, villages and hamlets only near the ground', () => {
    const sets = layoutCityGlyphs(w.graph.settlements, () => 0);
    const count = (kind: string, band: string) =>
      sets.find((x) => x.kind === kind && x.band === band)?.count ?? 0;
    expect(count('city', 'continent')).toBe(count('city', 'region'));
    for (const k of ['town', 'village', 'hamlet']) {
      expect(count(k, 'continent')).toBe(0);
      expect(count(k, 'region')).toBeGreaterThan(0);
    }
    // Glyphs grow with the kind.
    const width = (kind: string) =>
      sets.find((x) => x.kind === kind && x.band === 'region')!.shape[0]!;
    expect(width('hamlet')).toBeLessThan(width('village'));
    expect(width('village')).toBeLessThan(width('town'));
    expect(width('town')).toBeLessThan(width('city'));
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
    for (const make of [hamletModel, villageModel, townModel, cityModel]) {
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

describe("the view's mark on the map (WP-2.88)", () => {
  it('lies on the ground at the place, turned to the heading, in the figure mark color', () => {
    const d = latLonToDirection(40 * DEG, -20 * DEG);
    const p: [number, number, number] = [d.x, d.y, d.z];
    const north = hereMark('here', p, 0);
    const east = hereMark('here', p, 90 * DEG);
    expect(MARK_SHAPES).toContain(north.shape);
    expect(north.color).toBe(HERE_MARK.color);
    for (const m of [north, east]) {
      expect(Math.hypot(...m.axis)).toBeCloseTo(1, 9);
      expect(m.axis[0] * p[0] + m.axis[1] * p[1] + m.axis[2] * p[2]).toBeCloseTo(0, 9);
      expect(m.point[0]).toBeCloseTo(p[0], 12);
      expect(m.bands).toEqual(['globe', 'continent', 'region']);
    }
    // Heading 0 points north (toward +Y), 90° east (toward +X at longitude −20°'s east).
    expect(north.axis[1]).toBeGreaterThan(0.7);
    expect(east.axis[1]).toBeCloseTo(0, 9);
    const step = latLonToDirection(40 * DEG, -19.9 * DEG);
    const toEast = [step.x - d.x, step.y - d.y, step.z - d.z];
    expect(
      east.axis[0] * toEast[0]! + east.axis[1] * toEast[1]! + east.axis[2] * toEast[2]!,
    ).toBeGreaterThan(0);
  });
});
