import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { labelLandmasses, landmassStats, referenceSlope } from '../src/world/landmasses';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorldGraph } from '../src/world/graph/builder';
import { coarsePass } from '../src/world/coarsePass';
import {
  FeatureKind,
  graphBuffers,
  nodeDistance,
  pointLatLon,
  STRAIT_MAX_WIDTH,
} from '../src/world/graph/graph';
import { DEG } from '../src/core/units';
import { boxWorld, graphFingerprint } from './helpers/syntheticWorld';

const RES = 64;
const grid = new CubeGrid(RES);

describe('landmass statistics', () => {
  const world = coarsePass({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid }).world;
  const m = world.maps;
  const labels = labelLandmasses(grid, m.height, DEFAULT_PLANET_PARAMS.radius);
  const slope = referenceSlope(
    grid,
    m.height,
    DEFAULT_PLANET_PARAMS.reliefScale,
    DEFAULT_PLANET_PARAMS.radius,
  );
  const stats = landmassStats(
    grid,
    labels,
    m.height,
    m.biome,
    slope,
    DEFAULT_PLANET_PARAMS.reliefScale,
    DEFAULT_PLANET_PARAMS.radius,
  );

  it('gives every landmass a unit centroid on its own land, a coast and a terrain mix', () => {
    expect(stats.length).toBe(labels.landmasses.length);
    const big = stats[0]!;
    expect(Math.hypot(...big.centroid)).toBeCloseTo(1, 9);
    expect(big.coastlineLength).toBeGreaterThan(0);
    expect(big.latMax).toBeGreaterThanOrEqual(big.latMin);
    for (const s of stats) {
      const t = s.terrain;
      expect(t.plains + t.hills + t.mountains).toBeCloseTo(1, 6);
      for (const v of Object.values(t)) expect(v).toBeGreaterThanOrEqual(0);
    }
  });
});

describe('world graph on a synthetic strait', () => {
  // Continents A (west) and B (east); walls C1 and C2 leave a 6° (105 km) channel between them.
  const input = boxWorld(96, [
    { lat: [-10, 10], lon: [-45, -25] },
    { lat: [-10, 10], lon: [25, 45] },
    { lat: [3, 25], lon: [-15, 15] },
    { lat: [-25, -3], lon: [-15, 15] },
  ]);
  const g = buildWorldGraph(input);

  it('has four landmass nodes with port sites', () => {
    expect(g.nodes.length).toBe(4);
    for (const n of g.nodes) {
      expect(n.kind).toBe('landmass');
      expect(n.ports.cells.length).toBeGreaterThan(0);
    }
  });

  it('routes the lane between the continents through the channel and finds the strait', () => {
    const west = g.nodes.findIndex((n) => pointLatLon(n.centroid).lon < -20 * DEG);
    const east = g.nodes.findIndex((n) => pointLatLon(n.centroid).lon > 20 * DEG);
    const lane = g.lanes.find((l) => l.a === Math.min(west, east) && l.b === Math.max(west, east))!;
    expect(lane).toBeDefined();
    // Through the channel, not around the walls.
    expect(lane.length).toBeLessThan(1400e3);
    expect(lane.minWidth).toBeGreaterThan(80e3);
    expect(lane.minWidth).toBeLessThan(STRAIT_MAX_WIDTH);
    const strait = g.straits.find((c) => c.lanes.includes(lane.id))!;
    expect(strait).toBeDefined();
    expect(Math.abs(pointLatLon(strait.point).lat)).toBeLessThan(3 * DEG);
    expect(Math.abs(pointLatLon(strait.point).lon)).toBeLessThan(16 * DEG);
  });

  it('measures symmetric coast-to-coast node distances', () => {
    const N = g.nodes.length;
    for (let a = 0; a < N; a++) {
      expect(nodeDistance(g, a, a)).toBe(0);
      for (let b = 0; b < N; b++) expect(nodeDistance(g, a, b)).toBe(nodeDistance(g, b, a));
    }
  });
});

describe('world graph on generated worlds', () => {
  const g = coarsePass({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid }).graph;

  it('is deterministic', () => {
    const again = coarsePass({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid }).graph;
    expect(graphFingerprint(again)).toBe(graphFingerprint(g));
  });

  it('keeps node, lane and strait references consistent', () => {
    expect(g.nodes.length).toBeGreaterThan(0);
    g.nodes.forEach((n, i) => expect(n.id).toBe(i));
    // Landmasses first, then archipelagos.
    const firstArch = g.nodes.findIndex((n) => n.kind === 'archipelago');
    if (firstArch >= 0)
      expect(g.nodes.slice(firstArch).every((n) => n.kind === 'archipelago')).toBe(true);
    for (const l of g.lanes) {
      expect(l.a).toBeLessThan(l.b);
      expect(l.portA).toBeLessThan(g.nodes[l.a]!.ports.cells.length);
      expect(l.portB).toBeLessThan(g.nodes[l.b]!.ports.cells.length);
      expect(l.length).toBeGreaterThan(0);
    }
    for (const c of g.straits) {
      expect(c.lanes.length).toBeGreaterThan(0);
      for (const id of c.lanes) expect(g.lanes[id]).toBeDefined();
    }
  });

  it('chooses 5 to 15 named wonders, at most two of a kind, from its own stream', () => {
    const f = g.features;
    let candidates = 0;
    for (let i = 0; i < f.count; i++) if (f.kind[i] === FeatureKind.Wonder) candidates++;
    expect(g.wonders.length).toBeGreaterThanOrEqual(Math.min(5, candidates));
    expect(g.wonders.length).toBeLessThanOrEqual(15);
    const perKind = new Map<number, number>();
    for (const i of g.wonders) {
      expect(f.kind[i]).toBe(FeatureKind.Wonder);
      expect(f.names[i]!.length).toBeGreaterThan(3);
      perKind.set(f.measure[i]!, (perKind.get(f.measure[i]!) ?? 0) + 1);
    }
    for (const v of perKind.values()) expect(v).toBeLessThanOrEqual(2);
    expect([...g.wonders].sort((a, b) => a - b)).toEqual(g.wonders);
  });

  it('lists each typed array once for transfer', () => {
    const bufs = graphBuffers(g);
    expect(new Set(bufs).size).toBe(bufs.length);
    expect(bufs).toContain(g.nodeDistance.buffer);
  });
});
