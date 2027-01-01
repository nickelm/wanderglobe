import { describe, expect, it } from 'vitest';
import { Vec3d } from '../../src/core/vec3d';
import {
  bloomAt,
  bloomNoise,
  CLUSTER_CELL,
  DRIFT_CELL,
  localHalf,
  localYear,
  MEADOW_CELL,
  NUMBER_OPS,
} from '../../src/render/world/ground/bloom';
import { GrassLayer } from '../../src/render/world/ground/grassLayer';
import { PlanetLighting } from '../../src/render/world/lighting/planetLighting';
import { TerrainRenderer } from '../../src/render/world/terrain/terrainRenderer';
import { testGpu } from './device';
import { headlessRenderer } from './renderer';

const gpu = await testGpu();
const N = 125;
const R = 6.4e6;

/** A plain of the cool grassland at the pole, whose meadow pattern is as full or as empty as asked. */
function plain(full: boolean): [number, number, number] {
  for (let k = 0; k < 4000; k++) {
    const at: [number, number, number] = [(k * 97) % 3900, 200, (k * 61) % 3900];
    const ring = [0, 31, 62, 93, 124].flatMap((a) =>
      [0, 62, 124].map((b) => bloomNoise(at[0] + a, at[1], at[2] + b, MEADOW_CELL)[0]),
    );
    if (full ? ring.every((v) => v > 0.7) : ring.every((v) => v < 0.45)) return at;
  }
  throw new Error('no such plain');
}

/**
 * The flowers (WP-2.160b) on the GPU: the carpet's roots find the bloom its rule gives on the CPU,
 * and the heads' pass places bunches where it is full, and draws nothing where it is not.
 */
describe.skipIf(!gpu)('the flowers', () => {
  it('stand where the rule says, in the view alone, and not without a meadow or in winter', async () => {
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const lighting = new PlanetLighting();
    const terrain = new TerrainRenderer(lighting);
    const grass = new GrassLayer(terrain, lighting);
    const probe = grass as unknown as {
      rootKernel(): Parameters<typeof head.renderer.compute>[0];
      gpu: {
        inputs: Record<string, { array: Float32Array; needsUpdate: boolean }>;
        kind: { array: Float32Array };
      };
      u: { count: { value: number }; n: { value: number }; radius: { value: number } };
    };
    probe.u.radius.value = R;
    lighting.eye.value.set(0, R + 2, 0);
    terrain.land.bloom.strength.value = 1;
    terrain.land.seasonPhase.value = (160 - 79) / 365;
    const kernel = probe.rootKernel();
    const sow = async (at: [number, number, number], color = [0.12, 0.2, 0.05]) => {
      const set = (name: string, k: number, v: number[]) =>
        probe.gpu.inputs[name]!.array.set(v, k * 4);
      for (let k = 0; k < N * N; k++) {
        const [x, z] = [k % N, Math.floor(k / N)];
        set('pos', k, [x - 62, 0, z - 62, 500]);
        set('up', k, [0, 1, 0, 1]);
        set('color', k, [...color, 0]);
        set('landform', k, [0.2, 0, 0, 0]);
        set('slope', k, [0, 0, 0, 0]);
        set('wrapped', k, [at[0] + x, at[1], at[2] + z, 0]);
      }
      for (const v of Object.values(probe.gpu.inputs)) v.needsUpdate = true;
      probe.u.count.value = N * N;
      probe.u.n.value = N;
      await head.renderer.computeAsync(kernel);
      const a = await head.renderer.getArrayBufferAsync(probe.gpu.kind as never);
      return new Float32Array(a).subarray(N * N * 4);
    };
    const field = { i0: 0, j0: 0, n: N, anchor: new Vec3d(0, R, 0) };
    const eye = new Vec3d(0, R + 1.7, 0);
    const place = async (view?: Parameters<typeof grass.flowers.update>[2]) => {
      grass.flowers.update(eye, field, view, head.renderer);
      return grass.flowers.count(head.renderer);
    };

    const rich = plain(true);
    const bloom = await sow(rich);
    // The rule at each node by its CPU twin: density and sorts.
    let sum = 0;
    let off = 0;
    let sorts = 0;
    let cpuSum = 0;
    let lead = 0;
    for (let k = 0; k < N * N; k += 7) {
      const w: [number, number, number] = [rich[0] + (k % N), rich[1], rich[2] + Math.floor(k / N)];
      const b = bloomAt(NUMBER_OPS, {
        climate: {
          mean: 8.75,
          half: localHalf(10, 1),
          moisture: 0.5,
          year: localYear((160 - 79) / 365, 1),
        },
        open: 1,
        wet: 0,
        woods: 0,
        meadow: bloomNoise(...w, MEADOW_CELL),
        drift: bloomNoise(...w, DRIFT_CELL),
        cluster: bloomNoise(...w, CLUSTER_CELL)[0],
        detail: 0,
      });
      sum += bloom[k * 4]!;
      cpuSum += b.density;
      off += Math.abs(bloom[k * 4]! - b.density);
      sorts++;
      if (bloom[k * 4 + 1]! % 16 === b.sorts[0]) lead++;
    }
    expect(sum / sorts).toBeGreaterThan(0.4);
    // Apart by the detail noise and the grass's own share alone.
    expect(off / sorts).toBeLessThan(0.12);
    expect(sum / cpuSum).toBeGreaterThan(0.8);
    expect(lead / sorts).toBeGreaterThan(0.9);

    const round = await place();
    console.log(`bunches round the eye ${round}, ${grass.flowers.stats.triangles} triangles`);
    expect(round).toBeGreaterThan(5000);
    const seen = await place({
      eye,
      forward: new Vec3d(1, 0, 0),
      up: new Vec3d(0, 1, 0),
      fovY: Math.PI / 3,
      aspect: 1.6,
    });
    console.log(`in the view ${seen}, ${grass.flowers.stats.triangles} triangles`);
    expect(seen).toBeLessThan(round * 0.4);
    expect(seen).toBeGreaterThan(round * 0.12);

    // The soil of a heath or a steppe flowers too, if less.
    const heath = await sow(rich, [0.3, 0.27, 0.12]);
    let full = 0;
    for (let k = 0; k < N * N; k++) full += heath[k * 4]! / (N * N);
    console.log(`on a heath's soil ${full.toFixed(2)} full`);
    expect(full).toBeGreaterThan(0.2);
    await sow(rich);

    // Switched off and on again: the same.
    grass.flowers.release();
    expect(grass.flowers.stats.bunches).toBe(0);
    expect(await place()).toBe(round);

    terrain.land.seasonPhase.value = (20 - 79 + 365) / 365;
    await sow(rich);
    expect(await place()).toBe(0);
    terrain.land.seasonPhase.value = (160 - 79) / 365;
    await sow(plain(false));
    expect(await place()).toBe(0);
    head.dispose();
  }, 600_000);
});
