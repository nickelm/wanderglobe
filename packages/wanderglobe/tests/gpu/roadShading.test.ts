/** Road and pavement coverage in TSL, run as a compute kernel on Dawn. */
import { describe, expect, it } from 'vitest';
import { Fn, float, instanceIndex, instancedArray, int, vec4 } from 'three/tsl';
import { Vec3d } from '../../src/core/vec3d';
import { hexToLinear } from '../../src/render/common/models/palettes';
import { roadCode } from '../../src/render/world/infra/causeways';
import { MASONRY, masonry, RoadShading } from '../../src/render/world/infra/roadShading';
import type { Node } from 'three/webgpu';
import { latLonToDirection } from '../../src/core/coords';
import { tileForDirection } from '../../src/core/tiles';
import { DEG, PLANET_RADIUS } from '../../src/core/units';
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

  it('faces a causeway’s fill bank in stone: away from the road, on its slope, within its fill', async () => {
    const R = PLANET_RADIUS;
    // An 8 m gravel road on a 12 m causeway along the equator, and a plain gravel road 2 km
    // north of it.
    const seg = (lat: number, w: number) => {
      const a = latLonToDirection(lat, 10 * DEG);
      const b = latLonToDirection(lat, 10.05 * DEG);
      return [a.x, a.y, a.z, b.x, b.y, b.z, w, w];
    };
    const data = Float64Array.from([...seg(0, 8), ...seg(2000 / R, 8)]);
    const codes = Uint8Array.from([roadCode(RoadSurface.Gravel, 12), RoadSurface.Gravel]);
    const tables = new RiverTables({ segments: { count: 2, data, codes } }, R);
    const shading = new RoadShading(tables, R);
    const range = tables.rangeFor(tileForDirection(latLonToDirection(0, 10.025 * DEG), 9));
    // (north offset m, slope angle deg, facing north +1 / south −1 / level 0)
    const bank = Math.atan(1 / 1.5) / DEG;
    const cases: [number, number, number][] = [
      [2, 0, 0], // on the road
      [10, bank, 1], // on the bank, facing away: stone
      [-10, bank, -1], // the other bank, facing south: stone
      [10, bank, -1], // a cut facing the road: earth
      [10, 0, 0], // level ground beside the road: earth
      [10, 10, 1], // a gentle slope: earth
      [40, bank, 1], // beyond a 12 m fill's bank: earth
      [2010, bank, 1], // beside the plain road: earth
    ];
    const pos = new Float32Array(cases.length * 4);
    const nrm = new Float32Array(cases.length * 4);
    cases.forEach(([o, deg, side], i) => {
      const d = latLonToDirection(o / R, 10.025 * DEG);
      const north = latLonToDirection(o / R + 1e-6, 10.025 * DEG)
        .sub(d)
        .normalize();
      const a = deg * DEG;
      const n = new Vec3d()
        .copy(d)
        .scale(Math.cos(a))
        .addScaled(north, side * Math.sin(a));
      const p = d.clone().scale(R + 50);
      pos.set([p.x, p.y, p.z, 0.05], i * 4);
      nrm.set([n.x, n.y, n.z, Math.tan(a)], i * 4);
    });
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const inPos = instancedArray(pos, 'vec4');
    const inNrm = instancedArray(nrm, 'vec4');
    const outBuf = instancedArray(cases.length, 'vec4');
    const kernel = Fn(() => {
      const p = inPos.element(instanceIndex);
      const n = inNrm.element(instanceIndex);
      const b = {
        normal: n.xyz,
        up: p.xyz.normalize(),
        steep: n.w,
        face: float(0).toVar(),
        along: float(0).toVar(),
      };
      const c = shading.coverage(
        p.xyz,
        float(range.start) as Node<'float'>,
        float(range.count) as Node<'float'>,
        p.w,
        undefined,
        b as never,
      );
      outBuf.element(instanceIndex).assign(vec4(c.x, c.w, b.face, b.along));
    })().compute(cases.length);
    await head.renderer.computeAsync(kernel);
    const out = new Float32Array(await head.renderer.getArrayBufferAsync(outBuf.value));
    head.dispose();
    expect(gpu!.errors).toEqual([]);
    const face = (i: number) => out[i * 4 + 2]!;
    expect(out[0]).toBeCloseTo(1, 3); // the road itself, its surface kept under the fill
    expect(out[1]).toBe(RoadSurface.Gravel);
    expect(face(0)).toBe(0);
    expect(face(1)).toBeCloseTo(1, 3);
    expect(face(2)).toBeCloseTo(1, 3);
    for (const i of [3, 4, 5, 6, 7]) expect(face(i), `case ${i}`).toBe(0);
    // Along the 5.4 km segment in whole 1.6 m blocks: the middle at half of them.
    const blocks = Math.round((0.05 * DEG * R) / MASONRY.block);
    expect(out[1 * 4 + 3]!).toBeCloseTo(blocks / 2, 0);
  });

  it('finds the path whose edge is nearest, as the full coverage does, and none past its fade', async () => {
    const R = PLANET_RADIUS;
    const seg = (north: number, w: number) => {
      const a = latLonToDirection(north / R, 10 * DEG);
      const b = latLonToDirection(north / R, 10.05 * DEG);
      return [a.x, a.y, a.z, b.x, b.y, b.z, w, w];
    };
    const data = Float64Array.from([...seg(0, 0.6), ...seg(10, 4), ...seg(30, 0.6)]);
    const codes = new Uint8Array(3).fill(RoadSurface.Trail);
    const tables = new RiverTables({ segments: { count: 3, data, codes } }, R);
    const shading = new RoadShading(tables, R);
    const range = tables.rangeFor(tileForDirection(latLonToDirection(0, 10.025 * DEG), 9));
    // (north m, footprint m): at 4.6 m the wide path's middle is farther off, its edge nearer.
    const cases = [
      [0.1, 0.1],
      [4.6, 0.1],
      [20.5, 0.1],
      [22, 0.1],
      [0.1, 5],
    ] as const;
    const input = new Float32Array(cases.length * 4);
    cases.forEach(([o, fp], i) => {
      const d = latLonToDirection(o / R, 10.025 * DEG).scale(R + 50);
      input.set([d.x, d.y, d.z, fp], i * 4);
    });
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const inBuf = instancedArray(input, 'vec4');
    const outBuf = instancedArray(cases.length, 'vec4');
    const kernel = Fn(() => {
      const p = inBuf.element(instanceIndex);
      const [start, count] = [range.start, range.count].map((v) => float(v) as Node<'float'>);
      const near = { id: int(-1).toVar(), gap: float(1e9).toVar() };
      const c = shading.coverage(p.xyz, start!, count!, p.w, undefined, undefined, near);
      const path = shading.nearestPath(p.xyz, start!, count!, p.w, float(1).greaterThan(0));
      const kept = near.gap.add(c.x.mul(0));
      outBuf
        .element(instanceIndex)
        .assign(vec4(near.id.toFloat(), kept, path.id.toFloat(), path.gap));
    })().compute(cases.length);
    await head.renderer.computeAsync(kernel);
    const out = new Float32Array(await head.renderer.getArrayBufferAsync(outBuf.value));
    head.dispose();
    expect(gpu!.errors).toEqual([]);
    expect(cases.map((_, i) => out[i * 4 + 2])).toEqual([0, 1, 1, 2, -1]);
    for (let i = 0; i < 4; i++) {
      expect(out[i * 4 + 2]).toBe(out[i * 4]);
      expect(out[i * 4 + 3]).toBeCloseTo(out[i * 4 + 1]!, 2);
    }
  });

  it('lays masonry in courses and joints, and its mean where a pixel spans them', async () => {
    // (height m, along blocks, footprint m)
    const cases: [number, number, number][] = [
      [0.35, 0.25, 0.01], // inside a stone
      [0.7, 0.25, 0.01], // on a bed joint
      [0.35, 0.0, 0.01], // on a head joint
      [1.05, 0.0, 0.01], // a course up, offset half a block: inside a stone
      [0.7, 0.25, 2], // far away: the mean
    ];
    const input = new Float32Array(cases.length * 4);
    cases.forEach(([h, a, f], i) => input.set([h, a, f, 0], i * 4));
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const inBuf = instancedArray(input, 'vec4');
    const outBuf = instancedArray(cases.length, 'vec4');
    const kernel = Fn(() => {
      const q = inBuf.element(instanceIndex);
      outBuf.element(instanceIndex).assign(vec4(masonry(q.x, q.y, q.z), 1));
    })().compute(cases.length);
    await head.renderer.computeAsync(kernel);
    const out = new Float32Array(await head.renderer.getArrayBufferAsync(outBuf.value));
    head.dispose();
    expect(gpu!.errors).toEqual([]);
    const rgb = (i: number) => [out[i * 4]!, out[i * 4 + 1]!, out[i * 4 + 2]!];
    const mortar = hexToLinear(MASONRY.mortar);
    const stones = MASONRY.stones.map(hexToLinear);
    const isStone = (c: number[]) =>
      stones.some((s) => s.every((v, k) => Math.abs(v - c[k]!) < 1e-3));
    expect(isStone(rgb(0))).toBe(true);
    expect(rgb(1)[0]).toBeCloseTo(mortar[0], 3);
    expect(rgb(2)[0]).toBeCloseTo(mortar[0], 3);
    expect(isStone(rgb(3))).toBe(true);
    const mean = rgb(4);
    expect(isStone(mean)).toBe(false);
    expect(mean[0]).toBeGreaterThan(mortar[0]);
  });
});
