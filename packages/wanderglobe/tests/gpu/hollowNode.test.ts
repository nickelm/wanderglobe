/**
 * What the shaders read of a packed hollow (WP-2.15a) against `unpackHollow`, on Dawn: every own
 * and parent's value with and without the farmable bit.
 */
import { describe, expect, it } from 'vitest';
import type { Node } from 'three/webgpu';
import { Fn, instanceIndex, instancedArray, vec4 } from 'three/tsl';
import { farmNode, hollowNode } from '../../src/render/common/hollowNode';
import { packHollow, unpackHollow } from '../../src/world/groundHollow';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
type F = Node<'float'>;

describe.skipIf(!gpu)('a packed hollow in the shaders (TSL on Dawn)', () => {
  it('reads as it does on the CPU', async () => {
    const words: number[] = [];
    for (const farm of [0, 1])
      for (let own = -15; own <= 15; own++)
        for (let parent = -15; parent <= 15; parent++) words.push(packHollow(farm, own, parent));
    const input = instancedArray(new Float32Array(words), 'float');
    const out = instancedArray(words.length, 'vec4');
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const kernel = Fn(() => {
      const x = input.element(instanceIndex) as unknown as F;
      out.element(instanceIndex).assign(vec4(farmNode(x), hollowNode(x), hollowNode(x, true), 0));
    })().compute(words.length);
    await head.renderer.computeAsync(kernel);
    const got = new Float32Array(await head.renderer.getArrayBufferAsync(out.value));
    words.forEach((w, k) => {
      const u = unpackHollow(w);
      expect(got[k * 4]).toBe(u.farm);
      expect(got[k * 4 + 1]).toBeCloseTo(u.own, 5);
      expect(got[k * 4 + 2]).toBeCloseTo(u.parent, 5);
    });
  });
});
