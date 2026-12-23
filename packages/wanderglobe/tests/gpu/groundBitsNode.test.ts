/**
 * What the shaders read of the ground's bits (WP-2.15a; world/groundBits.ts) against the CPU's, on
 * Dawn: a vertex's word and the half beside it, and a root's number.
 */
import { describe, expect, it } from 'vitest';
import type { Node } from 'three/webgpu';
import { Fn, instanceIndex, instancedArray, vec4 } from 'three/tsl';
import {
  fanNode,
  fanParentNode,
  fanUnitNode,
  hollowNode,
  landformNode,
  rootNode,
} from '../../src/render/common/groundBitsNode';
import { packGround, packRoot, unpackGround } from '../../src/world/groundBits';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();

describe.skipIf(!gpu)("the ground's bits in the shaders (TSL on Dawn)", () => {
  it('read as they do on the CPU', async () => {
    const n = 1024;
    const words = new Uint32Array(n * 2);
    const roots = new Float32Array(n);
    const want = Array.from({ length: n }, (_, k) => {
      const g = {
        aridity: (k % 16) / 15,
        glaciation: ((k >> 4) % 8) / 7,
        farm: (k >> 7) & 1,
        hollow: (2 * k) / (n - 1) - 1,
        hollowParent: 1 - (2 * k) / (n - 1),
        fan: k / (n - 1),
        fanParent: k % 3 ? k / (n - 1) : 0,
        unit: (k * 7) % 16,
      };
      const [word, half] = packGround(g);
      words.set([word, ((half << 16) | 0x3c00) >>> 0], k * 2);
      roots[k] = packRoot(g.farm, g.hollow, g.fan);
      return unpackGround(word, half);
    });
    const input = instancedArray(words, 'uint');
    const rootIn = instancedArray(roots, 'float');
    const outs = [0, 1, 2].map(() => instancedArray(n, 'vec4'));
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const kernel = Fn(() => {
      const w = input.element(instanceIndex.mul(2)) as unknown as Node<'uint'>;
      const b = input.element(instanceIndex.mul(2).add(1)) as unknown as Node<'uint'>;
      const r = rootNode(rootIn.element(instanceIndex) as unknown as Node<'float'>);
      outs[0]!
        .element(instanceIndex)
        .assign(vec4(hollowNode(w), hollowNode(w, true), fanNode(w), fanParentNode(w, b)));
      outs[1]!.element(instanceIndex).assign(vec4(landformNode(b), fanUnitNode(b)));
      outs[2]!.element(instanceIndex).assign(vec4(r.farm, r.hollow, r.fan, 0));
    })().compute(n);
    await head.renderer.computeAsync(kernel);
    const [a, l, r] = await Promise.all(
      outs.map(async (o) => new Float32Array(await head.renderer.getArrayBufferAsync(o.value))),
    );
    want.forEach((u, k) => {
      const near = (got: number, x: number) => expect(Math.abs(got - x)).toBeLessThan(1e-5);
      near(a![k * 4]!, u.hollow);
      near(a![k * 4 + 1]!, u.hollowParent);
      near(a![k * 4 + 2]!, u.fan);
      near(a![k * 4 + 3]!, u.fanParent);
      near(l![k * 4]!, u.aridity);
      near(l![k * 4 + 1]!, u.glaciation);
      near(l![k * 4 + 2]!, u.farm);
      near(l![k * 4 + 3]!, u.unit);
      near(r![k * 4]!, u.farm);
      near(r![k * 4 + 1]!, u.hollow);
      near(r![k * 4 + 2]!, u.fan);
    });
  });
});
