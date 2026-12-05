/**
 * The lattice hash (D-258): `latticeHashNode` run as a compute kernel on Dawn against
 * `latticeHash` on the CPU, bit for bit, at lattice points near the origin, negative ones and
 * large ones up to the ends of the signed 32-bit range (beyond it, GPUs convert a float to an
 * integer differently: lavapipe does not saturate as WGSL says); and on the CPU, its range and
 * spread.
 */
import { describe, expect, it } from 'vitest';
import type { Node } from 'three/webgpu';
import { Fn, instanceIndex, instancedArray } from 'three/tsl';
import { rng } from '../../src/core/rng';
import {
  latticeBits,
  latticeHash,
  latticeHashBits,
  latticeHashBitsNode,
  latticeHashNode,
} from '../../src/render/common/latticeHash';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Lattice points as float32 whole numbers: small, negative, wrapped noise lattices, large. */
function points(n: number): number[][] {
  const r = rng(1983, 'lattice-hash-test');
  const f = Math.fround;
  const out: number[][] = [];
  const ends = [0, 1, -1, 2147483520, -2147483648, 16777216, -16777217, 4095, 4096];
  for (const x of ends)
    for (const y of ends.slice(0, 4)) out.push([x, y, Math.min(-x, 2147483520)]);
  while (out.length < n) {
    const k = out.length % 4;
    const coord = (): number => {
      if (k === 0) return Math.floor(r.nextFloat() * 64) - 32;
      if (k === 1) return Math.floor(r.nextFloat() * 4096);
      if (k === 2) return Math.floor((r.nextFloat() - 0.5) * 2e6);
      // Anywhere in the signed range, as float32 holds it (a whole number past 2²⁴).
      return f(Math.floor((r.nextFloat() - 0.5) * 2 ** 32));
    };
    const p = [coord(), coord(), coord()].map((c) =>
      Math.max(-2147483648, Math.min(c, 2147483520)),
    );
    out.push(p);
  }
  return out;
}

describe('the lattice hash on the CPU', () => {
  it('converts floats as WGSL does and stays in [0, 1)', () => {
    expect(latticeBits(-1)).toBe(0xffffffff);
    expect(latticeBits(-2147483648)).toBe(0x80000000);
    expect(latticeBits(-3e9)).toBe(0x80000000);
    expect(latticeBits(3e9)).toBe(0x7fffffff);
    expect(latticeBits(5.9)).toBe(5);
    expect(latticeBits(-5.9)).toBe(0xfffffffb);
    let sum = 0;
    const bins = new Array<number>(16).fill(0);
    for (let x = -20; x < 20; x++) {
      for (let y = -20; y < 20; y++) {
        for (let z = -5; z < 5; z++) {
          const h = latticeHash(x, y, z);
          expect(h).toBeGreaterThanOrEqual(0);
          expect(h).toBeLessThan(1);
          expect(Math.fround(h)).toBe(h);
          sum += h;
          bins[Math.floor(h * 16)]!++;
        }
      }
    }
    // Even: the mean near a half, each sixteenth near its share of 16,000 points.
    expect(Math.abs(sum / 16000 - 0.5)).toBeLessThan(0.01);
    for (const b of bins) expect(Math.abs(b - 1000)).toBeLessThan(120);
    // Neighbors along each axis do not correlate.
    let cx = 0;
    let cz = 0;
    for (let x = 0; x < 4000; x++) {
      cx += (latticeHash(x, 7, 3) - 0.5) * (latticeHash(x + 1, 7, 3) - 0.5);
      cz += (latticeHash(3, 7, x) - 0.5) * (latticeHash(3, 7, x + 1) - 0.5);
    }
    expect(Math.abs(cx / 4000) * 12).toBeLessThan(0.05);
    expect(Math.abs(cz / 4000) * 12).toBeLessThan(0.05);
  });
});

describe.skipIf(!gpu)('the lattice hash against its TSL (Dawn)', () => {
  it('gives the same bits on the GPU as on the CPU', async () => {
    const pts = points(4096);
    const n = pts.length;
    const data = new Float32Array(n * 4);
    pts.forEach((p, k) => data.set(p, k * 4));
    // The inputs as the GPU reads them: float32 whole numbers.
    pts.forEach((p, k) => p.forEach((_, a) => (p[a] = data[k * 4 + a]!)));
    const input = instancedArray(data, 'vec4');
    const bits = instancedArray(n, 'uint');
    const unit = instancedArray(n, 'float');
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const kernel = Fn(() => {
      const p = (input.element(instanceIndex) as unknown as V4).xyz as V3;
      bits.element(instanceIndex).assign(latticeHashBitsNode(p));
      unit.element(instanceIndex).assign(latticeHashNode(p));
    })().compute(n);
    await head.renderer.computeAsync(kernel);
    const gpuBits = new Uint32Array(await head.renderer.getArrayBufferAsync(bits.value));
    const gpuUnit = new Float32Array(await head.renderer.getArrayBufferAsync(unit.value));
    head.dispose();
    expect(gpu!.errors).toEqual([]);
    const misses: string[] = [];
    pts.forEach((p, k) => {
      const [x, y, z] = p as [number, number, number];
      if (gpuBits[k] !== latticeHashBits(x, y, z) || gpuUnit[k] !== latticeHash(x, y, z)) {
        misses.push(
          `${p.join(',')}: gpu ${gpuBits[k]} ${gpuUnit[k]} cpu ${latticeHashBits(x, y, z)}`,
        );
      }
    });
    expect(misses.slice(0, 10)).toEqual([]);
  });
});
