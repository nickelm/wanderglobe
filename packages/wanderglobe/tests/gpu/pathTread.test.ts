/** A path's tread, bank and spill in TSL, run as a compute kernel on Dawn. */
import { describe, expect, it } from 'vitest';
import { Fn, instancedArray, instanceIndex, vec3, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { pathTread, TREAD, TREAD_REACH } from '../../src/render/world/infra/pathTread';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

const gpu = await testGpu();

/** A footpath's half-width, and the slope it crosses, falling toward +x (rad). */
const HALF = 0.75;
const SLOPE = 0.6;
/** Places along the path, so that the noise averages out. */
const ALONG = 64;

describe.skipIf(!gpu)('path tread (TSL on Dawn)', () => {
  it('cuts a level tread into a slope, with its bank above and its spill below', async () => {
    const xs = [0, -HALF - 0.2, HALF + 0.5, -HALF - 1.2, TREAD_REACH + HALF];
    const cases = [0, SLOPE].flatMap((slope) =>
      [0, 1].flatMap((goat) => xs.map((x) => ({ slope, goat, x }))),
    );
    const n = cases.length * ALONG;
    const input = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const c = cases[Math.floor(i / ALONG)]!;
      input.set([c.x, (i % ALONG) * 2.7, c.slope, c.goat], i * 4);
    }
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const from = instancedArray(input, 'vec4');
    const out = instancedArray(n, 'vec4');
    const kernel = Fn(() => {
      const i = from.element(instanceIndex);
      const t = pathTread({
        x: i.x as F,
        halfWidth: i.x.mul(0).add(HALF) as F,
        across: vec3(1, 0, 0) as unknown as V3,
        from: vec3(i.x, 0, 0) as unknown as V3,
        goat: i.w as F,
        up: vec3(0, 1, 0) as unknown as V3,
        normal: vec3(i.z.sin(), i.z.cos(), 0) as unknown as V3,
        wrapped: vec3(i.x.add(1000), 1500, i.y.add(2000)) as unknown as V3,
        footprint: i.x.mul(0).add(0.03) as F,
      });
      out.element(instanceIndex).assign(vec4(t.tread, t.bank, t.spill, t.normal.y));
    })().compute(n);
    await head.renderer.computeAsync(kernel);
    const got = new Float32Array(await head.renderer.getArrayBufferAsync(out.value));
    head.dispose();
    expect(gpu!.errors).toEqual([]);
    /** The mean tread, bank, spill and the normal's rise along the path. */
    const mean = (slope: number, goat: number, x: number) => {
      const k = cases.findIndex((c) => c.slope === slope && c.goat === goat && c.x === x);
      return [0, 1, 2, 3].map((q) => {
        let sum = 0;
        for (let j = 0; j < ALONG; j++) sum += got[(k * ALONG + j) * 4 + q]!;
        return sum / ALONG;
      }) as [number, number, number, number];
    };
    const [middle, above, below, high, off] = xs as [number, number, number, number, number];
    // On level ground only the worn line is left.
    expect(mean(0, 0, middle)[0]).toBeGreaterThan(0.85);
    for (const x of xs) expect(mean(0, 0, x).slice(1, 3)).toEqual([0, 0]);
    // On a slope the tread lies nearly level, its bank uphill, its spill downhill.
    const tread = mean(SLOPE, 0, middle);
    expect(tread[0]).toBeGreaterThan(0.85);
    expect(tread[3]).toBeGreaterThan(Math.cos(SLOPE * (1 - TREAD.level) + 0.05));
    expect(mean(SLOPE, 0, above)[1]).toBeGreaterThan(0.2);
    expect(mean(SLOPE, 0, above)[2]).toBe(0);
    expect(mean(SLOPE, 0, below)[2]).toBeGreaterThan(0.05);
    expect(mean(SLOPE, 0, below)[1]).toBe(0);
    expect(mean(SLOPE, 0, high).slice(1, 3)).toEqual([0, 0]);
    // A goat path is broken here and there; nothing of either lies past its reach.
    expect(mean(0, 1, middle)[0]).toBeLessThan(mean(0, 0, middle)[0]);
    expect(mean(0, 1, middle)[0]).toBeGreaterThan(0.6);
    expect(mean(SLOPE, 0, off).slice(0, 3)).toEqual([0, 0, 0]);
  });
});
