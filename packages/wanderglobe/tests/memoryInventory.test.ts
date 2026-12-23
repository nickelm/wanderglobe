/** The memory inventory (WP-2.153): what a texture holds, the device's meter, an object's arrays. */
import { describe, expect, it } from 'vitest';
import { meterGpuMemory, textureBytes, typedArrayParts } from '../src/dev/memoryInventory';

const usage = 0;

describe('textureBytes', () => {
  it('counts mips, layers, samples and the format', () => {
    expect(textureBytes({ size: [4, 4], format: 'rgba8unorm', usage })).toBe(64);
    expect(textureBytes({ size: [4, 4], format: 'rgba8unorm', usage, mipLevelCount: 3 })).toBe(84);
    expect(textureBytes({ size: [4, 4, 6], format: 'rg8unorm', usage })).toBe(192);
    expect(textureBytes({ size: { width: 8 }, format: 'rgba16float', usage })).toBe(64);
    expect(textureBytes({ size: [2, 2], format: 'rgba16float', usage, sampleCount: 4 })).toBe(128);
    expect(
      textureBytes({
        size: [4, 4, 4],
        format: 'r8unorm',
        usage,
        dimension: '3d',
        mipLevelCount: 2,
      }),
    ).toBe(72);
  });
});

describe('meterGpuMemory', () => {
  it('counts what is made and lets go of what is destroyed, once', () => {
    const device = {
      createBuffer: () => ({ destroy: () => undefined }),
      createTexture: () => ({ destroy: () => undefined }),
    } as unknown as GPUDevice;
    const m = meterGpuMemory(device);
    const a = device.createBuffer({ label: 'tile.3', size: 100, usage });
    const b = device.createBuffer({ label: 'tile.4', size: 50, usage });
    device.createTexture({ label: 'frame', size: [2, 2], format: 'r8unorm', usage });
    expect([m.buffers, m.textures, m.bytes, m.peak]).toEqual([150, 4, 154, 154]);
    expect(m.parts()[0]).toEqual({ name: 'buffer tile.#', bytes: 150, count: 2 });
    a.destroy();
    a.destroy();
    b.destroy();
    expect([m.bytes, m.peak]).toEqual([4, 154]);
    expect(m.parts().map((p) => p.name)).toEqual(['texture r#unorm frame']);
  });
});

describe('typedArrayParts', () => {
  it('counts each buffer once, under the property that reaches it first', () => {
    const shared = new Float32Array(10);
    const world = { height: shared, list: [new Uint8Array(3), new Uint8Array(4)] };
    const view = { world, copy: shared.subarray(2), map: new Map([['a', new Uint16Array(8)]]) };
    const parts = typedArrayParts({ world, view });
    expect(parts).toEqual([
      { name: 'world.height', bytes: 40, count: 1 },
      { name: 'view.map', bytes: 16, count: 1 },
      { name: 'world.list', bytes: 7, count: 2 },
    ]);
  });
});
