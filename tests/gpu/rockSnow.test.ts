/**
 * Rock and snow per pixel with soft edges (WP-2.42c): LandShading's cover functions as a compute
 * kernel on Dawn.
 */
import { describe, expect, it } from 'vitest';
import { Fn, instanceIndex, instancedArray, vec4 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { LandShading, SOFT_EDGE } from '../../src/render/world/terrain/landShading';
import type { CoverEdge } from '../../src/render/world/terrain/landShading';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
type F = Node<'float'>;

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The soft edge on the CPU: a ring of `thin` below the threshold, each step blurred. */
const softEdge = (x: number, th: number, thin: number, ring: number, blur: number) =>
  Math.max(
    smoothstep(th - ring - blur, th - ring + blur, x) * thin,
    smoothstep(th - blur, th + blur, x),
  );

describe.skipIf(!gpu)('rock and snow with soft edges (TSL on Dawn)', () => {
  it('steps through a ring of thin cover, softened, and never per face', async () => {
    const land = new LandShading();
    // (steep, noise, temperature °C, unused); moisture 0.5 throughout.
    const cases: number[][] = [];
    for (let k = 0; k <= 40; k++) cases.push([k * 0.025, 0, 5 - k * 0.25, 0]);
    for (let k = 0; k < 20; k++) cases.push([0.5, (k % 5) * 0.1 - 0.2, -2.5, 0]);
    const n = cases.length;
    const input = instancedArray(Float32Array.from(cases.flat()), 'vec4');
    const out = instancedArray(n, 'vec4');
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const ring = 0.1;
    const blur = 0.02;
    const kernel = Fn(() => {
      const c = input.element(instanceIndex) as unknown as Node<'vec4'>;
      const [steep, noise, t] = [c.x, c.y, c.z] as F[];
      const moisture = vec4(0.5).x as F;
      const zero = vec4(0).x as F;
      const edge: CoverEdge = { ring: vec4(ring).x as F, blur: vec4(blur).x as F, rag: zero };
      out
        .element(instanceIndex)
        .assign(
          vec4(
            land.rockCover(steep!, noise!, zero, edge),
            land.rockCover(steep!, noise!, zero),
            land.snowCover(t!, steep!, moisture, zero, edge),
            land.snowCover(t!, steep!, moisture),
          ),
        );
    })().compute(n);
    await head.renderer.computeAsync(kernel);
    const r = new Float32Array(await head.renderer.getArrayBufferAsync(out.value));
    head.dispose();
    expect(gpu!.errors).toEqual([]);

    cases.forEach(([steep, noise, t], i) => {
      const [rockRing, rockPlain, snowRing, snowPlain] = r.subarray(i * 4, i * 4 + 4);
      const rockX = steep! + noise! * 0.15;
      const snowX =
        smoothstep(0, -5, t!) * (1 - smoothstep(0.55, 1.0, steep!)) * smoothstep(0.03, 0.2, 0.5);
      expect(rockRing).toBeCloseTo(softEdge(rockX, 0.52, SOFT_EDGE.thinRock, ring, blur), 4);
      expect(rockPlain).toBeCloseTo(softEdge(rockX, 0.52, 0, 0, 0.05), 4);
      expect(snowRing).toBeCloseTo(softEdge(snowX, 0.5, SOFT_EDGE.thin, ring, blur), 4);
      expect(snowPlain).toBeCloseTo(softEdge(snowX, 0.5, 0, 0, 0.05), 4);
    });
    // The ring shows: some points lie in it, at the thin cover.
    const rings = cases.map((_, i) => r[i * 4]!);
    expect(rings.some((v) => Math.abs(v - SOFT_EDGE.thinRock) < 1e-3)).toBe(true);
    // And the soft edge blends: some points lie strictly between the ring and full rock.
    expect(rings.some((v) => v > SOFT_EDGE.thinRock + 0.05 && v < 0.95)).toBe(true);
  });
});
