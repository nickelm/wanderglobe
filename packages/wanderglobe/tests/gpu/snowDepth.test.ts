/**
 * The snow's depth on the CPU (WP-2.47): `snowDepthAt` against the vertex stage's
 * `LandShading.snowDepth` run as a compute kernel on Dawn, on the same inputs at sample points
 * of cold, temperate, steep, settled and roadside ground at several distances: they agree to
 * float rounding, the noise's lattice hash being exact on both (D-258).
 */
import { describe, expect, it } from 'vitest';
import type { Node } from 'three/webgpu';
import { Fn, instanceIndex, instancedArray, vec3 } from 'three/tsl';
import { rng } from '../../src/core/rng';
import { LandShading } from '../../src/render/world/terrain/landShading';
import {
  hash3,
  snowDepthAt,
  townsNear,
  snowParamsOf,
  SNOW_DEPTH_MAX,
} from '../../src/render/world/terrain/snowDepth';
import type { SnowDepthPoint } from '../../src/render/world/terrain/snowDepth';
import { WAVE_PERIOD } from '../../src/render/world/water/waterShading';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Sample points: four vec4s each (dir + distance, normal + height, wrapped + settled, climate) and the albedo + road gap. */
function samples(n: number): SnowDepthPoint[] {
  const r = rng(1983, 'snow-depth-test');
  // The hollows (WP-2.15a) from a stream of their own, so the other samples stay as they were.
  const lie = rng(1983, 'snow-depth-hollows');
  const out: SnowDepthPoint[] = [];
  for (let k = 0; k < n; k++) {
    // A direction anywhere, mostly at high latitudes where it is cold.
    const lat =
      (r.nextFloat() < 0.7 ? 0.6 + r.nextFloat() * 0.9 : r.nextFloat() * 3 - 1.5) *
      Math.sign(r.nextFloat() - 0.5);
    const lon = r.nextFloat() * 2 * Math.PI;
    const dir = {
      x: Math.cos(lat) * Math.sin(lon),
      y: Math.sin(lat),
      z: Math.cos(lat) * Math.cos(lon),
    };
    // The normal tipped from the up by a slope from flat to cliff.
    const tilt = r.nextFloat() < 0.6 ? r.nextFloat() * 0.3 : r.nextFloat() * 1.2;
    const ex = { x: Math.cos(lon), y: 0, z: -Math.sin(lon) };
    const nx = dir.x * Math.cos(tilt) + ex.x * Math.sin(tilt);
    const ny = dir.y * Math.cos(tilt) + ex.y * Math.sin(tilt);
    const nz = dir.z * Math.cos(tilt) + ex.z * Math.sin(tilt);
    const height = r.nextFloat() < 0.05 ? r.nextFloat() * 0.6 : 200 + r.nextFloat() * 4000;
    const settled = r.nextFloat() < 0.8 ? r.nextFloat() * 0.15 : r.nextFloat() * 0.5;
    const gap = r.nextFloat() < 0.8 ? 1e6 : r.nextFloat() * 14 - 2;
    const distance = r.nextFloat() < 0.7 ? r.nextFloat() * 400 : r.nextFloat() * 1400;
    const icy = r.nextFloat() < 0.1;
    out.push({
      distance,
      dir,
      height,
      normal: { x: nx, y: ny, z: nz },
      albedo: icy ? [0.45, 0.6, 0.72] : [0.2 + r.nextFloat() * 0.2, 0.25, 0.15],
      wrapped: [
        r.nextFloat() * WAVE_PERIOD,
        r.nextFloat() * WAVE_PERIOD,
        r.nextFloat() * WAVE_PERIOD,
      ],
      // Sea-level mean −20..+15 °C, half-range 2..20 K, moisture, valley floor.
      climate: [
        -20 + r.nextFloat() * 35,
        2 + r.nextFloat() * 18,
        r.nextFloat() * 0.6,
        r.nextFloat() * 1500,
      ],
      settled,
      hollow: lie.nextFloat() * 2 - 1,
      roadGap: () => gap,
    });
  }
  return out;
}

describe('the snow depth twin on the CPU', () => {
  it('hashes integer lattice points into [0, 1) and stays within the deepest snow', () => {
    for (let i = 0; i < 1000; i++) {
      const h = hash3(i % 17, (i * 7) % 256, (i * 13) % 1024);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThan(1);
    }
    const land = new LandShading();
    const s = snowParamsOf(land);
    for (const p of samples(400)) {
      const d = snowDepthAt(p, s);
      expect(d).toBeGreaterThanOrEqual(0);
      expect(d).toBeLessThanOrEqual(SNOW_DEPTH_MAX + 1e-9);
    }
    // Switched off, or past the range, there is none.
    const off = { ...s, depthScale: 0 };
    for (const p of samples(50)) expect(snowDepthAt(p, off)).toBe(0);
    for (const p of samples(50)) expect(snowDepthAt({ ...p, distance: 1300 }, s)).toBe(0);
  });

  it('lies flat in a village, whose own ground is drawn over the snow', () => {
    const land = new LandShading();
    const R = land.radius.value;
    const deep = samples(400).filter((p) => snowDepthAt(p, snowParamsOf(land)) > 0.05);
    expect(deep.length).toBeGreaterThan(10);
    for (const { dir, ...rest } of deep) {
      const list = new Float32Array([dir.x, dir.y, dir.z, 0, 0, 120, 0, 0]);
      const eye = { x: dir.x * R, y: dir.y * R, z: dir.z * R };
      townsNear([new Float32Array(8), list], eye, R, land.snowTowns);
      const s = snowParamsOf(land);
      expect(snowDepthAt({ dir, ...rest }, s)).toBe(0);
      // And as deep as ever a few hundred meters away.
      const [town] = land.snowTowns;
      town!.x += 400 / R;
      town!.y += 400 / R;
      const far = snowDepthAt({ dir, ...rest }, s);
      townsNear([], eye, R, land.snowTowns);
      expect(far).toBe(snowDepthAt({ dir, ...rest }, s));
    }
  });
});

describe.skipIf(!gpu)('the snow depth twin against the vertex stage (TSL on Dawn)', () => {
  it('matches LandShading.snowDepth within a few centimeters', async () => {
    const land = new LandShading();
    land.seasonPhase.value = 0.9;
    land.temperatureOffset.value = -2;
    const pts = samples(4096);
    // Two towns as large as countries, so that samples lie in them, at their edges and beyond.
    land.snowTowns[0]!.set(0, Math.sin(1.2), Math.cos(1.2), 0.15 * land.radius.value);
    land.snowTowns[3]!.set(Math.cos(1), -Math.sin(1), 0, 0.2 * land.radius.value);
    const n = pts.length;
    const data = new Float32Array(n * 20);
    pts.forEach((p, k) => {
      const o = k * 20;
      // The ground point relative to the camera: `distance` m away in a fixed direction.
      data.set([p.distance * 0.6, p.distance * 0.8, 0, 0], o);
      data.set([p.dir.x, p.dir.y, p.dir.z, p.height], o + 4);
      data.set([p.normal.x, p.normal.y, p.normal.z, p.settled], o + 8);
      data.set([p.wrapped[0]!, p.wrapped[1]!, p.wrapped[2]!, p.roadGap!()], o + 12);
      data.set([p.albedo[0]!, p.albedo[1]!, p.albedo[2]!, p.hollow!], o + 16);
    });
    const climate = new Float32Array(n * 4);
    pts.forEach((p, k) => climate.set(Array.from(p.climate), k * 4));
    const input = instancedArray(data, 'vec4');
    const clim = instancedArray(climate, 'vec4');
    const out = instancedArray(n, 'float');
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const kernel = Fn(() => {
      const at = (k: number) => input.element(instanceIndex.mul(5).add(k)) as unknown as V4;
      const a = at(0);
      const b = at(1);
      const c = at(2);
      const w = at(3);
      const e = at(4);
      out.element(instanceIndex).assign(
        land.snowDepth({
          at: vec3(a.x, a.y, a.z) as V3,
          dir: b.xyz as V3,
          height: b.w as F,
          normal: c.xyz as V3,
          albedo: e.xyz as V3,
          wrapped: w.xyz as V3,
          climate: clim.element(instanceIndex) as unknown as V4,
          settled: c.w as F,
          hollow: e.w as F,
          roadGap: () => w.w as F,
        }),
      );
    })().compute(n);
    await head.renderer.computeAsync(kernel);
    const gpuDepth = new Float32Array(await head.renderer.getArrayBufferAsync(out.value));
    head.dispose();
    expect(gpu!.errors).toEqual([]);

    const s = snowParamsOf(land);
    // The CPU from the float32 inputs the GPU read.
    const f = Math.fround;
    let snowy = 0;
    let worst = 0;
    const misses: string[] = [];
    pts.forEach((p, k) => {
      const q: SnowDepthPoint = {
        ...p,
        distance: Math.hypot(f(p.distance * 0.6), f(p.distance * 0.8)),
        height: f(p.height),
        settled: f(p.settled),
        hollow: f(p.hollow!),
        dir: { x: f(p.dir.x), y: f(p.dir.y), z: f(p.dir.z) },
        normal: { x: f(p.normal.x), y: f(p.normal.y), z: f(p.normal.z) },
        wrapped: Array.from(p.wrapped, f),
        climate: Array.from(p.climate, f),
        albedo: Array.from(p.albedo, f),
      };
      const cpu = snowDepthAt(q, s);
      const g = gpuDepth[k]!;
      if (g > 0.05) snowy++;
      const miss = Math.abs(cpu - g);
      worst = Math.max(worst, miss);
      if (miss > 1e-3) misses.push(`${k}: cpu ${cpu.toFixed(6)} gpu ${g.toFixed(6)}`);
    });
    // Enough of the samples lie in snow for the comparison to mean something.
    expect(snowy).toBeGreaterThan(n / 10);
    // The lattice hash is exact on the GPU and the CPU (D-258), so only the float arithmetic
    // after it differs: within a tenth of a millimeter everywhere before WP-2.80 (on lavapipe 4 µm at worst;
    // 3.9 cm with the earlier sine hash, which every GPU rounded in its own way). Since WP-2.80
    // the snow line's shift reads its noise at the point on a 1,000 km sphere in float32 on the
    // GPU (6 cm steps there), so a millimeter: 0.11 mm at worst on lavapipe.
    expect(misses.slice(0, 10)).toEqual([]);
    expect(worst).toBeLessThan(1e-3);
  });
});
