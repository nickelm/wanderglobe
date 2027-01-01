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
      // A village's green on trodden ground, and where a stream runs through it.
      { slope: 0, color: [0.35, 0.12, 0.05], green: 1 },
      { slope: 0, color: [0.35, 0.12, 0.05], green: 1, grows: 0 },
    ];
    const set = (name: string, k: number, v: number[]) =>
      probe.gpu.inputs[name]!.array.set(v, k * 4);
    cases.forEach((c, k) => {
      set('pos', k, [k * 3, 0, 0, 500]);
      set('up', k, [0, 1, 0, c.grows ?? 1]);
      set('color', k, [...c.color, 0]);
      set('landform', k, [0.2, 0, 0, 0]);
      set('slope', k, [c.slope, 0, 0, c.green ?? 0]);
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
    // A green is grass whatever its ground, but never in the water.
    expect(albedo[15]).toBeGreaterThan(0.9);
    expect(albedo[19]).toBeLessThan(0.05);
    // 40 °C colder: snow, and no grass through it.
    terrain.land.temperatureOffset.value = -40;
    await head.renderer.computeAsync(kernel);
    const cold = new Float32Array(
      await head.renderer.getArrayBufferAsync(probe.gpu.albedo as never),
    );
    expect(cold[3]).toBeLessThan(0.05);
    head.dispose();
  }, 120_000);

  it('grow the forest floor’s tufts in its brown under the canopy (WP-2.54a)', async () => {
    const head = await headlessRenderer(gpu!.device, 64, 64);
    const lighting = new PlanetLighting();
    const terrain = new TerrainRenderer(lighting);
    const grass = new GrassLayer(terrain, lighting);
    const probe = grass as unknown as {
      rootKernel(): Parameters<typeof head.renderer.compute>[0];
      gpu: {
        inputs: Record<string, { array: Float32Array; needsUpdate: boolean }>;
        albedo: { array: Float32Array };
      };
      u: { count: { value: number }; n: { value: number }; radius: { value: number } };
    };
    const R = 6.4e6;
    probe.u.radius.value = R;
    lighting.eye.value.set(0, R + 2, 0);
    // Flat green ground in full forest (density 1), at nodes 23 m apart: most under the closed
    // canopy, some in its glades.
    const n = 32;
    const set = (name: string, k: number, v: number[]) =>
      probe.gpu.inputs[name]!.array.set(v, k * 4);
    for (let k = 0; k < n; k++) {
      set('pos', k, [k * 23, 0, 0, 500]);
      set('up', k, [0, 1, 0, 1]);
      set('color', k, [0.12, 0.2, 0.05, 1]);
      set('landform', k, [0.2, 0, 0, 0]);
      set('slope', k, [0, 0, 0, 0]);
      set('wrapped', k, [100 + k * 23, 200, 300, 0]);
    }
    for (const v of Object.values(probe.gpu.inputs)) v.needsUpdate = true;
    probe.u.count.value = n;
    probe.u.n.value = 6;
    const kernel = probe.rootKernel();
    const run = async () => {
      await head.renderer.computeAsync(kernel);
      return new Float32Array(await head.renderer.getArrayBufferAsync(probe.gpu.albedo as never));
    };
    terrain.land.forestFloor.value = 0;
    const before = await run();
    terrain.land.forestFloor.value = 1;
    const floor = await run();
    // Under the closed canopy no grass grew before (D-304): the nodes where none grows.
    const under = [...Array(n).keys()].filter((k) => before[k * 4 + 3]! < 0.01);
    expect(under.length).toBeGreaterThan(n / 4);
    const mean = (a: Float32Array, c: number) =>
      under.reduce((s, k) => s + a[k * 4 + c]!, 0) / under.length;
    // With the floor: tufts in patches, in a color darker than the canopy's green and browner
    // (red over green higher).
    expect(mean(floor, 3)).toBeGreaterThan(0.1);
    const y = (a: Float32Array) => 0.2126 * mean(a, 0) + 0.7152 * mean(a, 1) + 0.0722 * mean(a, 2);
    expect(y(floor)).toBeLessThan(y(before));
    expect(mean(floor, 0) / mean(floor, 1)).toBeGreaterThan(mean(before, 0) / mean(before, 1));
    head.dispose();
  }, 120_000);
});
