/**
 * The painted light (WP-2.51, P-037), with the real lighting nodes on Dawn: the ramp's shader
 * matches its CPU twin; a face toward the sun takes all of the light either way, the light
 * wraps past the terminator, and `painted` 0 is today's Lambert; on the shadow side the sky's
 * light leans toward the shadow tint with its luminance kept.
 */
import { describe, expect, it } from 'vitest';
import { Fn, float, instanceIndex, instancedArray, normalize, select, vec3, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { DEG, PLANET_RADIUS } from '../../src/core/units';
import { Vec3d } from '../../src/core/vec3d';
import {
  paintedRamp,
  paintedRampCpu,
  PlanetLighting,
  RAMP,
  SHADOW_TINT,
  tintOfLuminanceOne,
} from '../../src/render/world/lighting/planetLighting';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const R = PLANET_RADIUS;
type V3 = Node<'vec3'>;

const luma = (c: number[]) => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;

describe('the painted ramp on the CPU', () => {
  it('is Lambert without wrap and softness, continuous, and whole toward the sun', () => {
    for (const x of [-1, -0.3, -0.01, 0, 0.01, 0.4, 1])
      expect(paintedRampCpu(x, 0, 0)).toBe(Math.max(x, 0));
    for (const c of Object.values(RAMP)) {
      expect(paintedRampCpu(1, c.wrap, c.soft)).toBeCloseTo(1, 12);
      // Continuous and rising through the eased band.
      let last = 0;
      for (let x = -1; x <= 1; x += 0.001) {
        const r = paintedRampCpu(x, c.wrap, c.soft);
        expect(r).toBeGreaterThanOrEqual(last - 1e-12);
        expect(r - last).toBeLessThan(0.002);
        last = r;
      }
    }
    // The ground's light reaches past the terminator: about 0.1 of N·L beyond it.
    expect(paintedRampCpu(-0.05, RAMP.ground.wrap, RAMP.ground.soft)).toBeGreaterThan(0.01);
    expect(paintedRampCpu(-0.2, RAMP.ground.wrap, RAMP.ground.soft)).toBe(0);
  });
});

describe.skipIf(!gpu)('the painted light (TSL on Dawn)', () => {
  it('matches its CPU twin, keeps the lit side and tints the shadow side', async () => {
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const lighting = new PlanetLighting(R);

    // The ramp's shader against its twin.
    const xs = Array.from({ length: 64 }, (_, i) => -1 + (2 * i) / 63);
    const rampOut = instancedArray(xs.length, 'float');
    const rampIn = instancedArray(Float32Array.from(xs), 'float');
    const rampKernel = Fn(() => {
      rampOut
        .element(instanceIndex)
        .assign(paintedRamp(rampIn.element(instanceIndex), float(0.1), float(0.15)));
    })().compute(xs.length);
    await head.renderer.computeAsync(rampKernel);
    const got = new Float32Array(await head.renderer.getArrayBufferAsync(rampOut.value));
    xs.forEach((x, i) => expect(got[i]!).toBeCloseTo(paintedRampCpu(x, 0.1, 0.15), 5));

    // Surfaces 100 m under a camera on +Y, the sun 10° up toward +X: one facing the sun, level
    // ground, one just past the terminator, one turned away; the second half in a mountain's
    // shadow.
    const eye = new Vec3d(0, R + 100, 0);
    const el = 10 * DEG;
    const past = el + 93 * DEG;
    const normals = [
      [Math.cos(el), Math.sin(el), 0],
      [0, 1, 0],
      [Math.cos(past), Math.sin(past), 0],
      [-Math.cos(el), -Math.sin(el), 0].map((v, i) => (i === 1 ? 0.3 : v)),
    ];
    const count = normals.length * 2;
    lighting.terrainShadow = () =>
      select(instanceIndex.greaterThanEqual(normals.length), float(0), float(1)) as Node<'float'>;
    const input = instancedArray(
      Float32Array.from([...normals, ...normals].flatMap((n) => [...n, 0])),
      'vec4',
    );
    const output = instancedArray(count, 'vec4');
    const kernel = Fn(() => {
      const normal = normalize(input.element(instanceIndex).xyz) as V3;
      const relative = vec3(0, -100, 0) as V3;
      output
        .element(instanceIndex)
        .assign(vec4(lighting.shadeDiffuse(vec3(1) as V3, normal, relative), 1));
    })().compute(count);
    const run = async (painted: number) => {
      lighting.painted.value = painted;
      lighting.update(eye, new Vec3d(Math.cos(el), Math.sin(el), 0));
      await head.renderer.computeAsync(kernel);
      const out = new Float32Array(await head.renderer.getArrayBufferAsync(output.value));
      const at = (i: number) => [out[i * 4]!, out[i * 4 + 1]!, out[i * 4 + 2]!];
      return {
        lit: normals.map((_, i) => at(i)),
        shade: normals.map((_, i) => at(normals.length + i)),
      };
    };
    const today = await run(0);
    const painted = await run(1);
    expect(gpu!.errors).toEqual([]);
    // A face toward the sun takes the same light.
    expect(luma(painted.lit[0]!)).toBeCloseTo(luma(today.lit[0]!), 4);
    // Level ground under a low sun takes more of it (the wrap), but stays under the face.
    expect(luma(painted.lit[1]!)).toBeGreaterThan(luma(today.lit[1]!));
    expect(luma(painted.lit[1]!)).toBeLessThan(luma(painted.lit[0]!));
    // Just past the terminator: sunlight today none, painted a little.
    expect(luma(painted.lit[2]!)).toBeGreaterThan(luma(today.lit[2]!) * 1.02);
    // In the mountain's shadow the luminance is kept and the light turns toward the shadow
    // tint, whatever hue it holds (the loop's muted green since 2026-12-16; was blue).
    const tint = tintOfLuminanceOne(SHADOW_TINT);
    const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    for (let k = 0; k < normals.length; k++) {
      expect(luma(painted.shade[k]!)).toBeCloseTo(luma(today.shade[k]!), 4);
      const s = luma(today.shade[k]!);
      const toward = tint.map((t, i) => t * s - today.shade[k]![i]!);
      const step = painted.shade[k]!.map((c, i) => c - today.shade[k]![i]!);
      expect(dot(step, toward)).toBeGreaterThan(0);
    }
    lighting.atmosphere.dispose();
    head.dispose();
  }, 120_000);
});
