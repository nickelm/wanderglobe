/**
 * The terrain's openings (`RoadShading.openingHole`), run as a compute kernel on Dawn, against
 * their CPU twin (`insideOpening`): a tunnel's mouths, a mouth in a slope and a shaft, open and
 * closed (WP-2.35a).
 */
import { describe, expect, it } from 'vitest';
import { Fn, float, instanceIndex, instancedArray, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { tileForDirection } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import { rng } from '../../src/core/rng';
import { RiverTables } from '../../src/render/common/water/riverTables';
import { RoadShading } from '../../src/render/world/infra/roadShading';
import {
  tunnelFloor,
  tunnelFrame,
  tunnelMouthSegments,
  tunnelPoint,
  tunnelRecords,
} from '../../src/render/world/infra/tunnelRecords';
import { TunnelTables } from '../../src/render/world/infra/tunnelTables';
import {
  headingAxis,
  insideOpening,
  OpeningList,
  siteOpenings,
} from '../../src/world/edits/openings';
import type { Openings, Shaft, SlopeMouth } from '../../src/world/edits/openings';
import { localFrame } from '../../src/world/edits/frame';
import { CENTER, R, sampleAlignments, STRAIGHT, WINDING } from '../helpers/tunnelSample';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

/** A road segment in front of the openings, as the terrain's tables have. */
function roadTables(a: Vec3d, b: Vec3d) {
  return new RiverTables(
    { segments: { count: 1, data: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z, 8, 8]) } },
    R,
  );
}

/** The shader's verdict at each point, with the list of the level-9 tile under it. */
async function gpuHoles(tables: TunnelTables, points: readonly Vec3d[]): Promise<boolean[]> {
  const shading = new RoadShading(tables, R);
  const pos = new Float32Array(points.length * 4);
  points.forEach((p, i) => pos.set([p.x, p.y, p.z, 0], i * 4));
  const ranges = points.map((p) => tables.rangeFor(tileForDirection(p.clone().normalize(), 9)));
  const head = await headlessRenderer(gpu!.device, 64, 64);
  const inPos = instancedArray(pos, 'vec4');
  const outBuf = instancedArray(points.length, 'vec4');
  const rangeBuf = instancedArray(
    Float32Array.from(ranges.flatMap((g) => [g.start, g.count, 0, 0])),
    'vec4',
  );
  const kernel = Fn(() => {
    const p = inPos.element(instanceIndex);
    const g = rangeBuf.element(instanceIndex);
    const hole = shading.openingHole(p.xyz, g.x as Node<'float'>, g.y as Node<'float'>);
    outBuf.element(instanceIndex).assign(vec4(hole, float(0), float(0), float(0)));
  })().compute(points.length);
  await head.renderer.computeAsync(kernel);
  const out = new Float32Array(await head.renderer.getArrayBufferAsync(outBuf.value));
  head.dispose();
  expect(gpu!.errors).toEqual([]);
  return points.map((_, i) => out[i * 4]! > 0.5);
}

/** The CPU's verdict: inside an open opening of `tables`. */
function cpuHole(tables: TunnelTables, p: Readonly<Vec3d>): boolean {
  const o = tables.openings;
  for (let i = 0; i < o.count; i++)
    if (tables.open[i] === 1 && insideOpening(o, i, p, R)) return true;
  return false;
}

/**
 * Checks that the GPU agrees with the CPU at every point, except within 6 cm of the volume's
 * boundary (where the CPU's answer changes under a 6 cm nudge): float32 positions and float64
 * ones round apart there. Returns the points the CPU finds inside.
 */
function agree(tables: TunnelTables, points: readonly Vec3d[], gpuSays: readonly boolean[]) {
  let inside = 0;
  let edge = 0;
  points.forEach((p, i) => {
    const cpu = cpuHole(tables, p);
    if (cpu) inside++;
    if (cpu === gpuSays[i]) return;
    const nudged = [-1, 1].flatMap((s) =>
      [new Vec3d(1, 0, 0), new Vec3d(0, 1, 0), new Vec3d(0, 0, 1)].map((e) =>
        cpuHole(tables, p.clone().addScaled(e, 0.06 * s)),
      ),
    );
    expect(nudged.includes(gpuSays[i]!), `GPU and CPU disagree off the edge at point ${i}`).toBe(
      true,
    );
    edge++;
  });
  return { inside, edge };
}

/** Points scattered round a site: `n` within a box `half` m each way and `up` m up from `at`. */
function scatter(at: Vec3d, n: number, half: number, lo: number, hi: number, seed: number) {
  const r = rng(seed, 'opening-scatter');
  const { east, north } = localFrame(at);
  const out: Vec3d[] = [];
  for (let k = 0; k < n; k++) {
    const x = (r.nextFloat() * 2 - 1) * half;
    const y = (r.nextFloat() * 2 - 1) * half;
    const z = lo + r.nextFloat() * (hi - lo);
    out.push(
      at
        .clone()
        .scale(R + z)
        .addScaled(east, x)
        .addScaled(north, y),
    );
  }
  return out;
}

/** The sample sites near the sample road's center: a mouth in a slope, a shaft. */
function sampleSites(): { slope: SlopeMouth; shaft: Shaft } {
  const { east, north } = localFrame(CENTER);
  const at = (e: number, n: number) =>
    CENTER.clone()
      .addScaled(east, e / R)
      .addScaled(north, n / R)
      .normalize();
  const slopeAt = at(2000, 2000);
  const slope: SlopeMouth = {
    kind: 'slope',
    at: slopeAt,
    axis: headingAxis(slopeAt, 0.7),
    floor: 412.5,
    halfWidth: 3,
    spring: 2.4,
    depth: 14,
    apron: 2.5,
  };
  const shaft: Shaft = { kind: 'shaft', at: at(-2000, 2000), floor: 380, top: 401, radius: 3.5 };
  return { slope, shaft };
}

describe.skipIf(!gpu)('openings in the terrain (TSL on Dawn)', () => {
  it("opens the ground inside a tunnel's mouths and nowhere else", async () => {
    for (const road of [STRAIGHT, WINDING]) {
      const al = sampleAlignments(road);
      const [t] = tunnelRecords(al);
      const mouths = tunnelMouthSegments([t!], R);
      const tables = new TunnelTables(
        roadTables(tunnelPoint(t!, 0, R).normalize(), tunnelPoint(t!, 5, R).normalize()),
        mouths,
        R,
      );
      tables.setAllOpen(true);
      // (face, arc length in from it, offset right, height over the floor, expected)
      const cases: [number, number, number, number, boolean][] = [];
      for (const [face, dir] of [
        [t!.portals[0], 1],
        [t!.portals[1], -1],
      ] as const) {
        const at: [number, number, number, boolean][] = [
          [4, 0, 2, true], // inside the bore near the mouth
          [1, -4, 0.5, true], // low by the left wall
          [10, 3, 4.5, true], // under the arch
          [4, 0, -0.5, true], // just under the floor
          [4, 0, 6.8, false], // above the crown
          [4, 7, 2, false], // beyond the wall
          [-3, 3, 1, true], // in the cutting before the portal, over the floor (a coarse tile)
          [-15, -5, 12, true], // in the cutting, high between its walls
          [-6, 0, 0.01, false], // in the cutting, at the floor: the ground under the paving stays
          [-6, 0, 0.05, true], // at the paving's top: open, so no facet pokes through it (WP-2.14c)
          [-6, 8, 2, false], // beyond the cutting's wall
          [-6, 0, 60, false], // far over the walls
          [30, 0, 2, false], // far into the hill
          [6, 0, -3, false], // well under the floor
        ];
        for (const [s, u, v, e] of at) cases.push([face, dir * s, u, v, e]);
      }
      const points = cases.map(([face, s, u, v]) => {
        const { r } = tunnelFrame(t!, face + s);
        return tunnelPoint(t!, face + s, R, v).addScaled(r, u);
      });
      const out = await gpuHoles(tables, points);
      cases.forEach(([, s, u, v, want], i) => {
        const where = `${s} m in, ${u} m right, ${v} m up`;
        expect(cpuHole(tables, points[i]!), `CPU: ${where}`).toBe(want);
        expect(tables.rangeFor(tileForDirection(points[i]!.clone().normalize(), 9)).count).toBe(
          mouths.count,
        );
        expect(out[i], `GPU: ${where}`).toBe(want);
      });
      // And a cloud round each face: the two agree off the volume's edge.
      const cloud = [t!.portals[0], t!.portals[1]].flatMap((face, k) => {
        const z = tunnelFloor(t!, face);
        return scatter(tunnelPoint(t!, face, R).normalize(), 1500, 24, z - 4, z + 20, 7 + k);
      });
      const res = agree(tables, cloud, await gpuHoles(tables, cloud));
      expect(res.inside).toBeGreaterThan(20);
    }
  });

  it('opens a mouth in a slope and a shaft, and only while they are open', async () => {
    const { slope, shaft } = sampleSites();
    const list = new OpeningList();
    siteOpenings(slope, R, 0, list);
    siteOpenings(shaft, R, 1, list);
    const openings: Openings = list.build();
    const tables = new TunnelTables(roadTables(CENTER, CENTER), openings, R);
    tables.setAllOpen(true);
    const ax = slope.axis;
    const right = ax.clone().cross(slope.at).normalize();
    const inSlope = (along: number, across: number, up: number) =>
      slope.at
        .clone()
        .addScaled(ax, along / R)
        .normalize()
        .scale(R + slope.floor + up)
        .addScaled(right, across);
    const { east } = localFrame(shaft.at);
    const inShaft = (out: number, z: number) =>
      shaft.at
        .clone()
        .scale(R + z)
        .addScaled(east, out);
    const crown = slope.spring + Math.min(2.8, slope.halfWidth);
    const cases: [string, Vec3d, boolean][] = [
      ['slope: inside, near the face', inSlope(2, 0, 1.5), true],
      ['slope: deep in, by a wall', inSlope(12, 2.7, 1), true],
      ['slope: under the arch', inSlope(6, 1, crown - 0.5), true],
      ['slope: over the crown', inSlope(6, 0, crown + 1), false],
      ['slope: beyond a wall', inSlope(6, 4, 1), false],
      ['slope: past the end', inSlope(16, 0, 1), false],
      ['slope: the apron, over the floor', inSlope(-1.5, 0, 1), true],
      ['slope: the apron, at the floor', inSlope(-1.5, 0, 0.01), false],
      ['slope: the apron, over the springing', inSlope(-1.5, 0, slope.spring + 0.5), false],
      ['shaft: in it, low', inShaft(0, shaft.floor + 1), true],
      ['shaft: by its wall, high', inShaft(3.6, shaft.top - 1), true],
      ['shaft: beyond its wall', inShaft(4.2, (shaft.floor + shaft.top) / 2), false],
      ['shaft: under its floor', inShaft(0, shaft.floor - 2), false],
      ['shaft: over its top', inShaft(0, shaft.top + 2), false],
    ];
    const points = cases.map((c) => c[1]);
    const open = await gpuHoles(tables, points);
    cases.forEach(([what, p, want], i) => {
      expect(cpuHole(tables, p), `CPU, ${what}`).toBe(want);
      expect(open[i], `GPU, ${what}`).toBe(want);
    });
    // Clouds round both: the two agree off the volume's edge.
    const cloud = [
      ...scatter(slope.at, 2500, 20, slope.floor - 3, slope.floor + 9, 11),
      ...scatter(shaft.at, 2500, 7, shaft.floor - 3, shaft.top + 3, 12),
    ];
    const res = agree(tables, cloud, await gpuHoles(tables, cloud));
    expect(res.inside).toBeGreaterThan(400);
    // The shaft closed (its plug, 1), the slope's mouth open: the shaft holds no hole.
    for (const i of tables.plugs.get(1)!) tables.setOpen(i, false);
    const closed = await gpuHoles(tables, points);
    cases.forEach(([what, p, want], i) => {
      const expected = what.startsWith('shaft') ? false : want;
      expect(cpuHole(tables, p), `CPU, closed shaft, ${what}`).toBe(expected);
      expect(closed[i], `GPU, closed shaft, ${what}`).toBe(expected);
    });
    const resClosed = agree(tables, cloud, await gpuHoles(tables, cloud));
    expect(resClosed.inside).toBeLessThan(res.inside);
  });
});
