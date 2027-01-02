/**
 * The parchment map's sheet (WP-2.295): what is gathered of a world for it, without a canvas. The
 * pens are judged from pictures (`tools/parchment.preview.ts`).
 */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { gatherSheet } from '../src/render/map/parchment/gather';
import type { ParchmentSources } from '../src/render/map/parchment/gather';
import {
  contours,
  easeLine,
  lengthOf,
  smoothLine,
  thinLine,
} from '../src/render/map/parchment/ink';
import { parchmentLayout, toPixel } from '../src/render/map/parchment/layout';
import { marksOn } from '../src/render/map/parchment/parchmentMap';
import { sheetBuffers } from '../src/render/map/parchment/sheet';
import type { ParchmentLack, ParchmentSheet } from '../src/render/map/parchment/sheet';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { SettlementFrame } from '../src/world/settlements/frame';
import { buildWorld } from '../src/world/worldBuild';

describe('the sheet of a world that has nothing laid yet', () => {
  const params = { ...DEFAULT_PLANET_PARAMS, seed: 7 };
  const { graph } = buildWorld(params, { grid: new CubeGrid(128) });
  const s = graph.settlements;
  const main = graph.roads.cells[0]!;
  const home = Math.max(0, s.cells.indexOf(main));
  const center = new Vec3d(s.points[home * 3], s.points[home * 3 + 1], s.points[home * 3 + 2]);
  const sources: ParchmentSources = {
    radius: params.radius,
    seed: params.seed,
    reliefScale: params.reliefScale,
    graph,
    tile: () => undefined,
    coarse: (d) => 200 + 4000 * d.x,
    riversOf: () => [],
    segments: () => ({ data: new Float64Array(0), extra: null }),
    climate: null,
    ways: [],
    unlaid: () => 3,
    farmland: null,
    plan: () => null,
    stones: () => [],
  };
  const gather = (side: number) => {
    const lacks = new Set<ParchmentLack>();
    const run = gatherSheet(sources, { center, side }, lacks);
    let steps = 0;
    for (;;) {
      const r = run.next();
      steps++;
      if (r.done) return { sheet: r.value, lacks, steps };
    }
  };
  const plain = (x: ParchmentSheet) =>
    JSON.stringify(x, (_k, v: unknown) =>
      ArrayBuffer.isView(v) ? Array.from(v as unknown as ArrayLike<number>) : v,
    );

  it('draws what there is and says what it lacks', () => {
    const { sheet, lacks, steps } = gather(5000);
    expect([...lacks].sort()).toEqual(['ground', 'paths', 'plans', 'roads', 'streams']);
    // The graph's own lines stand in for the roads, and the town has its name.
    expect(sheet.waySign.length).toBeGreaterThan(0);
    expect(sheet.places.map((p) => p.name)).toContain(s.names[home]);
    expect(sheet.places.every((p) => !p.planned)).toBe(true);
    expect(sheet.side).toBe(5000);
    // In many small steps, so that a page can breathe between them.
    expect(steps).toBeGreaterThan(50);
  });

  it('is the same again, and can be sent to a worker', () => {
    const a = gather(5000).sheet;
    expect(plain(gather(5000).sheet)).toBe(plain(a));
    const buffers = sheetBuffers(a);
    expect(new Set(buffers).size).toBe(buffers.length);
    const sent = structuredClone(a, { transfer: buffers });
    expect(plain(sent)).toBe(plain(gather(5000).sheet));
  });
});

describe('the sheet on the picture', () => {
  it('has north up and its middle in the middle', () => {
    const l = parchmentLayout(1024, 5000);
    expect(toPixel(l, 0, 0)).toEqual([512, 512]);
    const [x, y] = toPixel(l, 2500, 2500);
    expect(x).toBeCloseTo(l.x0 + l.field);
    expect(y).toBeCloseTo(l.y0);
    expect(l.metersPerPixel * l.field).toBeCloseTo(5000);
  });
});

describe('a bare piece for a round map', () => {
  it('has its ground to the edge, and pens of its own size', () => {
    const l = parchmentLayout(504, 2250, { bare: true, ink: 1.3 });
    expect([l.x0, l.field, l.u]).toEqual([0, 504, 1.3]);
    expect(toPixel(l, -1125, 1125)).toEqual([0, 0]);
    expect(parchmentLayout(2048, 5000, { ink: 1.5 }).u).toBe(3);
  });
});

describe("a caller's marks", () => {
  it('lie where they are on the ground, and never from the far side of the globe', () => {
    const center = new Vec3d(0, 0, 1);
    const frame = new SettlementFrame([0, 0, 1], 500_000);
    const marks = marksOn(frame, center, [
      { at: { lat: 0.002, lon: 0 }, sign: 'camp', text: 'Robbers', reach: 300 },
      { at: new Vec3d(0.004, 0, 2), sign: 'place' },
      { at: new Vec3d(0, 0.002, -1), sign: 'monsters' },
    ]);
    expect(marks).toHaveLength(2);
    expect(marks[0]).toMatchObject({ sign: 'camp', text: 'Robbers', reach: 300 });
    expect(marks[0]!.y).toBeCloseTo(1000, -1);
    expect(marks[1]!.x).toBeCloseTo(1000, -1);
    expect(marks[1]).toMatchObject({ text: '', reach: 0 });
  });
});

describe('the lines of the pen', () => {
  it('closes a contour round a hill and ends one at the edge', () => {
    const n = 21;
    const hill = Float32Array.from({ length: n * n }, (_, o) => {
      const [i, j] = [o % n, Math.floor(o / n)];
      return 8 - Math.hypot(i - 10, j - 10);
    });
    const rings = contours(hill, n, 3);
    expect(rings).toHaveLength(1);
    const { points: ring, closed } = rings[0]!;
    expect(closed).toBe(true);
    for (let i = 0; i < ring.length; i += 2)
      expect(Math.hypot(ring[i]! - 10, ring[i + 1]! - 10)).toBeCloseTo(5, 0);
    expect(lengthOf(ring)).toBeGreaterThan(2 * Math.PI * 5 * 0.9);
    const slope = Float32Array.from({ length: n * n }, (_, o) => o % n);
    expect(contours(slope, n, 7.5).map((c) => c.closed)).toEqual([false]);
  });

  it('keeps the ends of a line it smooths, thins or eases', () => {
    const line = Array.from({ length: 40 }, (_, i) => [i * 3, i % 2 ? 2 : 0]).flat();
    for (const l of [smoothLine(line, 2), thinLine(line, 8), easeLine(line, 5)]) {
      expect(l.slice(0, 2)).toEqual(line.slice(0, 2));
      expect(l.slice(-2)).toEqual(line.slice(-2));
    }
  });
});
