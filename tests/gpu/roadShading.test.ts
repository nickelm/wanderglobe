/** Road and pavement coverage in TSL, run as a compute kernel on Dawn. */
import { describe, expect, it } from 'vitest';
import { Fn, float, instanceIndex, instancedArray, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { latLonToDirection } from '../../src/core/coords';
import { tileForDirection } from '../../src/core/tiles';
import { DEG, PLANET_RADIUS } from '../../src/core/units';
import { RoadShading } from '../../src/render/world/infra/roadShading';
import { RiverTables } from '../../src/render/common/water/riverTables';
import { RoadSurface } from '../../src/world/graph/graph';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)('road coverage (TSL on Dawn)', () => {
  it('draws roads and concrete by width, and flags concrete and each road surface', async () => {
    const R = PLANET_RADIUS;
    // A 10 m dirt road along the equator, a 45 m concrete pavement 1 km north of it (negative
    // width), and a 6 m gravel road 2 km north.
    const seg = (lat: number, w: number) => {
      const a = latLonToDirection(lat, 10 * DEG);
      const b = latLonToDirection(lat, 10.05 * DEG);
      return [a.x, a.y, a.z, b.x, b.y, b.z, w, w];
    };
    const data = Float64Array.from([...seg(0, 10), ...seg(1000 / R, -45), ...seg(2000 / R, 6)]);
    const codes = Uint8Array.from([RoadSurface.Dirt, RoadSurface.Paved, RoadSurface.Gravel]);
    const tables = new RiverTables({ segments: { count: 3, data, codes } }, R);
    const shading = new RoadShading(tables, R);
    shading.style.legibility.value = 0;
    shading.style.minPixels.value = 1;
    const range = tables.rangeFor(tileForDirection(latLonToDirection(0, 10.025 * DEG), 9));
    // North offsets from the equator (m), footprint 1 m.
    const offsets = [0, 4, 8, 1000, 1020, 1030, 2000, 2003, 2004];
    const input = new Float32Array(offsets.length * 4);
    offsets.forEach((o, i) => {
      const d = latLonToDirection(o / R, 10.025 * DEG).scale(R + 50);
      input.set([d.x, d.y, d.z, 1], i * 4);
    });
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const inBuf = instancedArray(input, 'vec4');
    const outBuf = instancedArray(offsets.length, 'vec4');
    const kernel = Fn(() => {
      const p = inBuf.element(instanceIndex);
      const c = shading.coverage(
        p.xyz,
        float(range.start) as Node<'float'>,
        float(range.count) as Node<'float'>,
        p.w,
      );
      outBuf.element(instanceIndex).assign(vec4(c.x, c.y, c.w, 0));
    })().compute(offsets.length);
    await head.renderer.computeAsync(kernel);
    const out = new Float32Array(await head.renderer.getArrayBufferAsync(outBuf.value));
    head.dispose();
    const at = (i: number) => [out[i * 4]!, out[i * 4 + 1]!, out[i * 4 + 2]!];
    expect(gpu!.errors).toEqual([]);
    expect(at(0)[0]).toBeCloseTo(1, 3); // road centerline: dirt
    expect(at(0)[1]).toBe(0);
    expect(at(0)[2]).toBe(RoadSurface.Dirt);
    expect(at(1)[0]).toBeGreaterThan(0.9); // inside the 5 m half-width
    expect(at(2)[0]).toBe(0); // beyond it
    expect(at(3)[0]).toBeCloseTo(1, 3); // pavement centerline: concrete
    expect(at(3)[1]).toBeCloseTo(1, 3);
    expect(at(4)[1]).toBeGreaterThan(0.9); // inside the 22.5 m half-width
    expect(at(5)[0]).toBe(0);
    expect(at(6)[0]).toBeCloseTo(1, 3); // the gravel road: its 3 m half-width survives the code
    expect(at(6)[2]).toBe(RoadSurface.Gravel);
    expect(at(7)[0]).toBeGreaterThan(0.4); // on its edge
    expect(at(7)[0]).toBeLessThan(0.6);
    expect(at(8)[0]).toBe(0);
  });
});
