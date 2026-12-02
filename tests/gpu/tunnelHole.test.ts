/** The terrain's openings at tunnel mouths (`RoadShading.tunnelHole`), run as a compute kernel on Dawn. */
import { describe, expect, it } from 'vitest';
import { Fn, float, instanceIndex, instancedArray, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { tileForDirection } from '../../src/core/tiles';
import { Vec3d } from '../../src/core/vec3d';
import { RiverTables } from '../../src/render/common/water/riverTables';
import { RoadShading } from '../../src/render/world/infra/roadShading';
import {
  insideMouth,
  tunnelFrame,
  tunnelMouthSegments,
  tunnelPoint,
  tunnelRecords,
} from '../../src/render/world/infra/tunnelRecords';
import { TunnelTables } from '../../src/render/world/infra/tunnelTables';
import { R, sampleAlignments, STRAIGHT, WINDING } from '../helpers/tunnelSample';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)('tunnel mouths in the terrain (TSL on Dawn)', () => {
  it('opens the ground inside the bore near a portal and nowhere else', async () => {
    for (const road of [STRAIGHT, WINDING]) {
      const al = sampleAlignments(road);
      const [t] = tunnelRecords(al);
      const mouths = tunnelMouthSegments([t!], R);
      // A road segment in front of the tables, as the terrain has: the mouths come after it.
      const a = tunnelPoint(t!, 0, R).normalize();
      const b = tunnelPoint(t!, 5, R).normalize();
      const roads = new RiverTables(
        { segments: { count: 1, data: Float64Array.from([a.x, a.y, a.z, b.x, b.y, b.z, 8, 8]) } },
        R,
      );
      const tables = new TunnelTables(roads, mouths, R);
      const shading = new RoadShading(tables, R);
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
      const pos = new Float32Array(cases.length * 4);
      const points: Vec3d[] = [];
      for (const [i, [face, s, u, v]] of cases.entries()) {
        const { r } = tunnelFrame(t!, face + s);
        const p = tunnelPoint(t!, face + s, R, v).addScaled(r, u);
        points.push(p);
        pos.set([p.x, p.y, p.z, 0], i * 4);
      }
      const head = await headlessRenderer(gpu!.device, 64, 64);
      const inPos = instancedArray(pos, 'vec4');
      const outBuf = instancedArray(cases.length, 'vec4');
      // Each point with the list of the level-9 tile under it, as a terrain mesh there gets.
      const ranges = points.map((p) => tables.rangeFor(tileForDirection(p.clone().normalize(), 9)));
      const rangeBuf = instancedArray(
        Float32Array.from(ranges.flatMap((g) => [g.start, g.count, 0, 0])),
        'vec4',
      );
      const kernel = Fn(() => {
        const p = inPos.element(instanceIndex);
        const g = rangeBuf.element(instanceIndex);
        const hole = shading.tunnelHole(p.xyz, g.x as Node<'float'>, g.y as Node<'float'>);
        outBuf.element(instanceIndex).assign(vec4(hole, float(0), float(0), float(0)));
      })().compute(cases.length);
      await head.renderer.computeAsync(kernel);
      const out = new Float32Array(await head.renderer.getArrayBufferAsync(outBuf.value));
      head.dispose();
      expect(gpu!.errors).toEqual([]);
      cases.forEach(([, s, u, v, want], i) => {
        const cpu = [...Array(mouths.count).keys()].some((k) =>
          insideMouth(mouths, k, points[i]!, R),
        );
        expect(cpu, `CPU: ${s} m in, ${u} m right, ${v} m up`).toBe(want);
        expect(ranges[i]!.count, 'every mouth is listed in its tile').toBeGreaterThan(0);
        expect(out[i * 4]! > 0.5, `GPU: ${s} m in, ${u} m right, ${v} m up`).toBe(want);
      });
    }
  });
});
