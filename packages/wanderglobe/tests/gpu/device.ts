/**
 * A real GPU for Vitest via Dawn's Node bindings (the `webgpu` package).
 * Resolves to null when no adapter is available (e.g. CI without a GPU), so
 * GPU tests can `describe.skipIf(!gpu)`.
 *
 * On a machine with two GPUs (the G14 of D-077), `GPU_POWER=low-power` asks Dawn for the
 * low-power adapter instead of the high-performance one, and `GPU_ADAPTER=<part of its name>`
 * picks an adapter by name (Dawn's `adapter=` option; a name that matches none makes Dawn list
 * them). Neither is set by default (WP-2.29). `LEAN_SHADERS=1` compiles the shaders as WebKit gets
 * them and refuses one over the limit WebKit holds them to (WP-2.153).
 */
import {
  PRIVATE_BYTES_MOST,
  leanShaders,
  variableBytes,
} from '../../src/render/common/shaderVariables';
import { trimUploads } from '../../src/render/common/textureUploads';
import { GpuContext } from '../../src/world/gpu/gpuContext';

let cached: Promise<GpuContext | null> | null = null;
let instance: GPU | null = null;

/** A device that refuses a shader with too many variables, as WebKit's does and Dawn's does not. */
function refusing(device: GPUDevice): GPUDevice {
  const create = device.createShaderModule.bind(device);
  device.createShaderModule = (d) => {
    const bytes = variableBytes(d.code);
    if (Math.max(bytes.private, bytes.function) > PRIVATE_BYTES_MOST)
      throw new Error(`${d.label ?? 'A shader'} holds ${JSON.stringify(bytes)} bytes of variables`);
    return create(d);
  };
  return device;
}

export function testGpu(): Promise<GpuContext | null> {
  cached ??= (async () => {
    try {
      const { create, globals } = await import('webgpu');
      Object.assign(globalThis, globals);
      // Keep a reference: if the GPU object is collected, Dawn tears down its instance.
      const env = typeof process === 'undefined' ? {} : process.env;
      instance = create(env.GPU_ADAPTER ? [`adapter=${env.GPU_ADAPTER}`] : []);
      const gpu = instance;
      const powerPreference =
        env.GPU_POWER === 'low-power' ? ('low-power' as const) : ('high-performance' as const);
      const adapter = await gpu.requestAdapter({ powerPreference });
      if (!adapter) return null;
      const device = await adapter.requestDevice({
        requiredLimits: {
          maxStorageBufferBindingSize: adapter.limits.maxStorageBufferBindingSize,
          maxBufferSize: adapter.limits.maxBufferSize,
          maxComputeWorkgroupsPerDimension: adapter.limits.maxComputeWorkgroupsPerDimension,
        },
      });
      return new GpuContext(
        env.LEAN_SHADERS === '1' ? trimUploads(leanShaders(refusing(device))) : device,
      );
    } catch (err) {
      console.warn('No WebGPU for tests:', err);
      return null;
    }
  })();
  return cached;
}

/**
 * What Dawn offers for each power preference (the adapter's info, no device), after
 * `testGpu`: on a machine with two GPUs, which one each preference picks (D-120).
 */
export async function testGpuAdapters(): Promise<
  { preference: GPUPowerPreference; info: GPUAdapterInfo | null }[]
> {
  await testGpu();
  if (!instance) return [];
  const out: { preference: GPUPowerPreference; info: GPUAdapterInfo | null }[] = [];
  for (const preference of ['high-performance', 'low-power'] as const) {
    const a = await instance.requestAdapter({ powerPreference: preference }).catch(() => null);
    out.push({ preference, info: a?.info ?? null });
  }
  return out;
}

/**
 * Runs `fn`, waits for the GPU, and throws if any device error was raised meanwhile.
 * Uses the uncapturederror event (GpuContext.errors) because error scopes crash
 * Dawn's Node bindings once a buffer has been mapped (webgpu 0.6.2, Windows).
 */
export async function expectNoGpuErrors<T>(gpu: GpuContext, fn: () => Promise<T>): Promise<T> {
  const before = gpu.errors.length;
  const result = await fn();
  await gpu.finish();
  if (gpu.errors.length > before) {
    throw new Error(`GPU errors: ${gpu.errors.slice(before).join(' | ')}`);
  }
  return result;
}
