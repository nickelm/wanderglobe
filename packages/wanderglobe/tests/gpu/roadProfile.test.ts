/**
 * The road profile in TSL (WP-2.30), run as a compute kernel on Dawn: the frame across and along
 * a road, held to centimeters with the eye at the planet's radius; the dirt road's median, ruts
 * and verges; puddles only when wet; setts; and the plain road where pixels are large.
 */
import { describe, expect, it } from 'vitest';
import { Fn, float, instanceIndex, instancedArray, int, uniform, vec3, vec4 } from 'three/tsl';
import { Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { latLonToDirection } from '../../src/core/coords';
import { tileForDirection } from '../../src/core/tiles';
import { DEG, PLANET_RADIUS } from '../../src/core/units';
import { RiverTables } from '../../src/render/common/water/riverTables';
import { GAUGE, ROAD_PROFILES } from '../../src/render/world/infra/roadProfile';
import { RoadEye, roadProfile, RoadShading } from '../../src/render/world/infra/roadShading';
import { RoadSurface } from '../../src/world/graph/graph';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

type F = Node<'float'>;

describe.skipIf(!gpu)('the road profile (TSL on Dawn)', () => {
  it('draws a used road across and along it, and the plain road from afar', async () => {
    const R = PLANET_RADIUS;
    // A 5 m dirt road along the equator, an 8 m road of setts 1 km north of it.
    const seg = (lat: number, w: number) => {
      const a = latLonToDirection(lat, 10 * DEG);
      const b = latLonToDirection(lat, 10.05 * DEG);
      return [a.x, a.y, a.z, b.x, b.y, b.z, w, w];
    };
    const data = Float64Array.from([...seg(0, 5), ...seg(1000 / R, 8)]);
    const codes = Uint8Array.from([RoadSurface.Dirt, RoadSurface.Paved]);
    const tables = new RiverTables({ segments: { count: 2, data, codes } }, R);
    const shading = new RoadShading(tables, R);
    // Samples: (north offset m, east offset m, footprint m, wetness).
    const samples: [number, number, number, number][] = [];
    const across = [0, GAUGE / 2, 1.6, 2.3, 3.9, 6];
    for (const o of across) samples.push([o, 0, 0.01, 0]);
    samples.push([0, 0, 2, 0]); // the median from afar: the plain road
    // Along the near rut, dry (swept across it, ±12 cm) and wet (along its floor).
    for (let k = 0; k < 64; k++) samples.push([GAUGE / 2 + ((k % 9) - 4) * 0.03, k * 0.5, 0.01, 0]);
    for (let k = 0; k < 64; k++) samples.push([GAUGE / 2, k * 0.5, 0.01, 0.6]);
    // Along the setts' middle, in 2 cm steps.
    for (let k = 0; k < 40; k++) samples.push([1000 + 1, k * 0.02, 0.005, 0]);
    const n = samples.length;
    // The eye 1.7 m over the dirt road's middle: positions relative to it, in float64 first.
    const lon0 = 10.025 * DEG;
    const eye = latLonToDirection(0, lon0).scale(R + 1.7);
    const roadEye = new RoadEye();
    roadEye.set(eye);
    const pos = new Float32Array(n * 4);
    const rng = new Float32Array(n * 4);
    samples.forEach(([north, east, fp, wet], i) => {
      const dir = latLonToDirection(north / R, lon0 + east / R);
      const rel = dir.clone().scale(R).sub(eye);
      pos.set([rel.x, rel.y, rel.z, fp], i * 4);
      const range = tables.rangeFor(tileForDirection(dir, 9));
      rng.set([range.start, range.count, wet, 0], i * 4);
    });
    const eyeU = uniform(new Vector3(eye.x, eye.y, eye.z));
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const inPos = instancedArray(pos, 'vec4');
    const inRng = instancedArray(rng, 'vec4');
    const out = instancedArray(n * 2, 'vec4');
    const kernel = Fn(() => {
      const p = inPos.element(instanceIndex);
      const g = inRng.element(instanceIndex);
      const relative = p.xyz;
      const planet = relative.add(eyeU);
      const up = planet.normalize();
      const near = { id: int(-1).toVar(), gap: float(1e9).toVar() };
      // Its result is used below, or TSL would leave the loop (and `near`) out.
      const c = shading
        .coverage(planet, g.x as F, g.y as F, p.w as F, undefined, undefined, near)
        .toVar();
      const f = shading.frame(relative, up, roadEye, near.id);
      const o = roadProfile({
        ...f,
        up,
        wrapped: relative.add(vec3(1000, 1500, 2000)),
        footprint: p.w as F,
        distance: float(5),
        wetness: g.z as F,
      });
      out.element(instanceIndex.mul(2)).assign(vec4(f.x, o.road, o.grass, o.shade));
      out
        .element(instanceIndex.mul(2).add(1))
        .assign(vec4(o.water, o.gradient.length(), f.code, c.x));
    })().compute(n);
    await head.renderer.computeAsync(kernel);
    const got = new Float32Array(await head.renderer.getArrayBufferAsync(out.value));
    head.dispose();
    expect(gpu!.errors).toEqual([]);
    const at = (i: number) => ({
      x: got[i * 8]!,
      road: got[i * 8 + 1]!,
      grass: got[i * 8 + 2]!,
      shade: got[i * 8 + 3]!,
      water: got[i * 8 + 4]!,
      slope: got[i * 8 + 5]!,
      code: got[i * 8 + 6]!,
    });
    // The frame: the signed distance across, north positive, to within 2 cm.
    across.forEach((o, i) => expect(Math.abs(at(i).x - o)).toBeLessThan(0.02));
    // Across the dirt road: the grass median, a rut (darker, its walls tilted), the packed track,
    // the grass verge, then the open ground.
    const dirt = ROAD_PROFILES[RoadSurface.Dirt];
    expect(at(0).code).toBe(RoadSurface.Dirt);
    expect(at(0).road).toBeLessThan(0.05);
    expect(at(0).grass).toBeGreaterThan(0.95);
    expect(at(1).road).toBeGreaterThan(0.95);
    expect(at(1).shade).toBeLessThan(dirt.packed * 0.9);
    expect(at(2).road).toBeGreaterThan(0.95);
    expect(at(2).shade).toBeGreaterThan(1);
    expect(at(3).road).toBeGreaterThan(0.95);
    expect(at(4).road).toBeLessThan(0.05);
    expect(at(4).grass).toBeGreaterThan(0.95);
    expect(at(5).road + at(5).grass).toBe(0);
    // From afar the median and the shading give way to the plain road.
    expect(at(6).road).toBeGreaterThan(0.95);
    expect(at(6).grass).toBe(0);
    expect(at(6).shade).toBeCloseTo(1, 2);
    expect(at(6).slope).toBe(0);
    // Along the rut: no water when dry; pools, not a channel, when wet.
    const base = across.length + 1;
    const dry = Array.from({ length: 64 }, (_, k) => at(base + k));
    const wet = Array.from({ length: 64 }, (_, k) => at(base + 64 + k));
    expect(dry.every((s) => s.water === 0)).toBe(true);
    expect(wet.some((s) => s.water > 0.5)).toBe(true);
    expect(wet.some((s) => s.water < 0.1)).toBe(true);
    // The rut's walls tilt.
    expect(dry.some((s) => s.slope > 0.2)).toBe(true);
    // Setts: courses of 15 cm along the road, each its own shade, in darker joints.
    const setts = Array.from({ length: 40 }, (_, k) => at(base + 128 + k));
    expect(setts.every((s) => s.code === RoadSurface.Paved)).toBe(true);
    const shades = new Set(setts.map((s) => s.shade.toFixed(3)));
    expect(shades.size).toBeGreaterThan(4);
    expect(Math.min(...setts.map((s) => s.shade))).toBeLessThan(0.7);
  });
});
