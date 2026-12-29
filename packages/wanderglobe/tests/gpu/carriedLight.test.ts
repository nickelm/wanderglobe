/**
 * The carried light on surfaces, with the real lighting nodes on Dawn: it lights a face toward it
 * and a ceiling, spares one turned away, ends at its reach, and off changes nothing.
 */
import { describe, expect, it } from 'vitest';
import { Fn, instanceIndex, instancedArray, vec3, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { PLANET_RADIUS } from '../../src/core/units';
import { Vec3d } from '../../src/core/vec3d';
import {
  CARRIED_LOOK,
  carriedFall,
  CarriedLight,
} from '../../src/render/world/lighting/carriedLight';
import { PlanetLighting } from '../../src/render/world/lighting/planetLighting';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
type V3 = Node<'vec3'>;

describe.skipIf(!gpu)('the carried light (TSL on Dawn)', () => {
  it('lights what faces it, within its reach', async () => {
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const eye = new Vec3d(0, PLANET_RADIUS + 2, 0);
    const night = new Vec3d(0, -1, 0);
    // Points (relative to the eye) and normals; the light hangs 3 m before the eye.
    const faces: [number[], number[]][] = [
      [
        [0, -2, -3],
        [0, 1, 0],
      ],
      [
        [0, 2, -3],
        [0, -1, 0],
      ],
      [
        [0, -2, -3],
        [0, -1, 0],
      ],
      [
        [0, 0, -30],
        [0, 0, 1],
      ],
    ];
    const input = instancedArray(
      Float32Array.from(faces.flatMap(([p, n]) => [...p, 0, ...n, 0])),
      'vec4',
    );
    const run = async (light: CarriedLight | null) => {
      const lighting = new PlanetLighting(PLANET_RADIUS);
      lighting.carried = light;
      lighting.update(eye, night);
      light?.update(eye);
      const output = instancedArray(faces.length, 'vec4');
      const kernel = Fn(() => {
        const p = input.element(instanceIndex.mul(2)).xyz as V3;
        const n = input.element(instanceIndex.mul(2).add(1)).xyz as V3;
        output.element(instanceIndex).assign(vec4(lighting.shadeDiffuse(vec3(1) as V3, n, p), 1));
      })().compute(faces.length);
      await head.renderer.computeAsync(kernel);
      const out = new Float32Array(await head.renderer.getArrayBufferAsync(output.value));
      return faces.map((_, i) => [...out.subarray(i * 4, i * 4 + 3)]);
    };
    const light = new CarriedLight();
    light.at.set(0, PLANET_RADIUS + 2, -3);
    const none = await run(null);
    const off = await run(light);
    light.level = 1;
    const on = await run(light);
    expect(gpu!.errors).toEqual([]);
    const share = CARRIED_LOOK.strength * carriedFall(2, light.half, light.end);
    faces.forEach((_, i) => {
      for (let c = 0; c < 3; c++) {
        expect(off[i]![c]!).toBeCloseTo(none[i]![c]!, 6);
        // The ground and the ceiling take all of it by their facing, the others nothing.
        const want = i < 2 ? share * CARRIED_LOOK.color[c]! : 0;
        expect(on[i]![c]! - none[i]![c]!).toBeCloseTo(want, 4);
      }
    });
    head.dispose();
  });
});
