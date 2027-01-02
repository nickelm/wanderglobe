/**
 * Plants that give way (WP-2.228b) on the GPU: the vertex stage's bend is its CPU twin's within a
 * millimeter, for a runner's wake, a walker and one who stands, and nothing moves with nobody near.
 * So does the swing of a tree's boughs (WP-2.228c).
 */
import { StorageBufferAttribute } from 'three/webgpu';
import type { Node, StorageBufferNode } from 'three/webgpu';
import { float, Fn, instanceIndex, storage, vec3, vec4 } from 'three/tsl';
import { expect, it, describe } from 'vitest';
import { rng } from '../../src/core/rng';
import { Vec3d } from '../../src/core/vec3d';
import { bentNode, showPassers, swungNode } from '../../src/render/world/ground/passerBend';
import { bentPoint, Passers, swungPoint } from '../../src/render/world/ground/passers';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const N = 4096;
type V4 = Node<'vec4'>;

describe.skipIf(!gpu)('the bend (GPU)', () => {
  it.each(['plants', 'boughs'] as const)('is its twin: %s', async (what) => {
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const r = rng(7, 'bend');
    const at = new StorageBufferAttribute(new Float32Array(N * 4), 4);
    const foot = new StorageBufferAttribute(new Float32Array(N * 4), 4);
    const out = new StorageBufferAttribute(new Float32Array(N * 4), 4);
    for (let i = 0; i < N; i++) {
      const f = [
        r.nextFloat() * 8 - 4,
        r.nextFloat() * 0.4 - 0.2,
        r.nextFloat() * 8 - 4,
        0.2 + r.nextFloat(),
      ];
      (foot.array as Float32Array).set(f, i * 4);
      const far = what === 'plants' ? 0.6 : 3;
      const [a, b] = [r.nextFloat() * 2 * Math.PI, far * r.nextFloat()];
      const p = [
        f[0]! + Math.cos(a) * b,
        f[1]! + f[3]! * far * r.nextFloat(),
        f[2]! + Math.sin(a) * b,
      ];
      (at.array as Float32Array).set([...p, r.nextFloat()], i * 4);
    }
    const row = (a: StorageBufferAttribute) =>
      storage(a, 'vec4', N) as unknown as StorageBufferNode<'vec4'>;
    const kernel = Fn(() => {
      const p = row(at).element(instanceIndex) as unknown as V4;
      const f = row(foot).element(instanceIndex) as unknown as V4;
      const stands = {
        foot: f.xyz as Node<'vec3'>,
        up: vec3(0, 1, 0),
        height: f.w as Node<'float'>,
        flex: p.w as Node<'float'>,
      };
      const bent = p.xyz.add(
        (what === 'plants' ? bentNode : swungNode)(p.xyz as Node<'vec3'>, stands),
      );
      row(out)
        .element(instanceIndex)
        .assign(vec4(bent, float(1)));
    })().compute(N);

    const R = 500_000;
    const eye = new Vec3d(0, R, 0);
    const passers = new Passers();
    /** The farthest the two are apart, and how far the points were moved on the average (m). */
    const compare = async () => {
      showPassers(passers);
      await head.renderer.computeAsync(kernel);
      const gpuOut = new Float32Array(await head.renderer.getArrayBufferAsync(out));
      let off = 0;
      let moved = 0;
      for (let i = 0; i < N; i++) {
        const v = (a: ArrayLike<number>): [number, number, number] => [
          a[i * 4]!,
          a[i * 4 + 1]!,
          a[i * 4 + 2]!,
        ];
        const p = v(at.array);
        const q = (what === 'plants' ? bentPoint : swungPoint)(passers, p, {
          foot: v(foot.array),
          up: [0, 1, 0],
          height: foot.array[i * 4 + 3]!,
          flex: at.array[i * 4 + 3]!,
        });
        const g = v(gpuOut);
        off = Math.max(off, Math.hypot(g[0] - q[0], g[1] - q[1], g[2] - q[2]));
        moved += Math.hypot(g[0] - p[0], g[1] - p[1], g[2] - p[2]) / N;
      }
      return { off, moved };
    };
    expect(await compare()).toEqual({ off: 0, moved: 0 });
    for (let k = -90; k <= 0; k++) {
      passers.set([
        { id: 'runs', feet: new Vec3d(k * 0.1, R, k * 0.03), radius: 0.35, height: 1.8 },
        { id: 'walks', feet: new Vec3d(2, R + 0.1, -2 - k * 0.02), radius: 0.35, height: 1.8 },
        { id: 'stands', feet: new Vec3d(-2, R, 3), radius: 0.8, height: 0.5, strength: 0.7 },
      ]);
      passers.update(eye, 1 / 60);
    }
    const bent = await compare();
    console.log(`apart by ${(bent.off * 1000).toFixed(3)} mm, moved ${bent.moved.toFixed(3)} m`);
    expect(bent.off).toBeLessThan(1e-3);
    expect(bent.moved).toBeGreaterThan(0.02);
    passers.enabled = false;
    passers.update(eye, 1 / 60);
    expect(await compare()).toEqual({ off: 0, moved: 0 });
    expect(gpu!.errors).toEqual([]);
  });
});
