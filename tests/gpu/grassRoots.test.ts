import { describe, expect, it } from 'vitest';
import { GrassLayer } from '../../src/render/world/ground/grassLayer';
import { PlanetLighting } from '../../src/render/world/lighting/planetLighting';
import { TerrainRenderer } from '../../src/render/world/terrain/terrainRenderer';
import { headlessRenderer } from './renderer';
import { testGpu } from './device';

const gpu = await testGpu();

/**
 * The grass carpet's roots (WP-2.49's fixes): the compute pass evaluates the ground as the
 * terrain's fragment does, and grows grass where the ground is painted grass, none on rock or
 * under snow.
 */
describe.skipIf(!gpu)('grass roots', () => {
  it('take the ground albedo and keep off rock and snow', async () => {
    const errors: string[] = [];
    const device = gpu!.device;
    const create = device.createShaderModule.bind(device);
    device.createShaderModule = (d: GPUShaderModuleDescriptor) => {
      if (d.code.includes('undefined')) errors.push(d.code);
      return create(d);
    };
    const head = await headlessRenderer(device, 64, 64);
    const lighting = new PlanetLighting();
    const terrain = new TerrainRenderer(lighting);
    const grass = new GrassLayer(terrain, lighting);
    const probe = grass as unknown as {
      rootKernel(): Parameters<typeof head.renderer.compute>[0];
      gpu: {
        inputs: Record<string, { array: Float32Array; needsUpdate: boolean }>;
        albedo: { array: Float32Array };
        kind: { array: Float32Array };
      };
      u: { count: { value: number }; n: { value: number }; radius: { value: number } };
    };
    const R = 6.4e6;
    probe.u.radius.value = R;
    lighting.eye.value.set(0, R + 2, 0);
    // Nodes at the north pole's ground: green flat grassland, a 60° rock slope, red dry ground.
    const cases = [
      { slope: 0, color: [0.12, 0.2, 0.05] },
      { slope: 1.7, color: [0.12, 0.2, 0.05] },
      { slope: 0, color: [0.35, 0.12, 0.05] },
    ];
    const set = (name: string, k: number, v: number[]) =>
      probe.gpu.inputs[name]!.array.set(v, k * 4);
    cases.forEach((c, k) => {
      set('pos', k, [k * 3, 0, 0, 500]);
      set('up', k, [0, 1, 0, 1]);
      set('color', k, [...c.color, 0]);
      set('landform', k, [0.2, 0, 0, 0]);
      set('slope', k, [c.slope, 0, 0, 0]);
      set('wrapped', k, [100 + k * 3, 200, 300, 0]);
    });
    for (const v of Object.values(probe.gpu.inputs)) v.needsUpdate = true;
    probe.u.count.value = cases.length;
    probe.u.n.value = 3;
    const kernel = probe.rootKernel();
    await head.renderer.computeAsync(kernel);
    const albedo = new Float32Array(
      await head.renderer.getArrayBufferAsync(probe.gpu.albedo as never),
    );
    expect(errors).toEqual([]);
    // Flat green ground grows grass in its own (shaded) green; the steep slope is rock, the red
    // ground bare.
    expect(albedo[3]).toBeGreaterThan(0.5);
    expect(albedo[1]).toBeGreaterThan(albedo[0]!);
    expect(albedo[7]).toBeLessThan(0.2);
    expect(albedo[11]).toBeLessThan(0.4);
    // 40 °C colder: snow, and no grass through it.
    terrain.land.temperatureOffset.value = -40;
    await head.renderer.computeAsync(kernel);
    const cold = new Float32Array(
      await head.renderer.getArrayBufferAsync(probe.gpu.albedo as never),
    );
    expect(cold[3]).toBeLessThan(0.05);
    head.dispose();
  }, 120_000);
});
