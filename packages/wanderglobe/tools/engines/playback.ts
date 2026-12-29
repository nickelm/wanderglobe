/**
 * A `GPUDevice` that computes nothing: it notes what the CPU gives the kernels, and answers a
 * read of a global map with one recorded before. The real pipeline runs over it in an engine that
 * has no WebGPU, so every number that reaches a kernel is compared: the ones written into its
 * text and the ones in its buffers.
 */
import { GpuContext } from '../../src/world/gpu/gpuContext';
import { Fingerprint } from '../../src/world/water/fingerprint';

interface Buffer {
  label: string;
  size: number;
  usage: number;
  /** Of a staging buffer: what was last copied into it. */
  holds: string;
  destroy(): void;
  mapAsync(): Promise<void>;
  getMappedRange(): ArrayBuffer;
  unmap(): void;
}

export interface Notes {
  /** Every shader's source, in the order they were made. */
  shaders: string[];
  /** Per label the fingerprint of everything written under it, in order. */
  writes: Map<string, Fingerprint>;
}

/** WebGPU's flags, which only a secure page has. */
export function needGpuConstants(): void {
  const g = globalThis as Record<string, unknown>;
  g.GPUBufferUsage ??= {
    MAP_READ: 1,
    MAP_WRITE: 2,
    COPY_SRC: 4,
    COPY_DST: 8,
    INDEX: 16,
    VERTEX: 32,
    UNIFORM: 64,
    STORAGE: 128,
    INDIRECT: 256,
    QUERY_RESOLVE: 512,
  };
  g.GPUMapMode ??= { READ: 1, WRITE: 2 };
}

/** `maps`: what reading the global map `grid.<name>` gives; every other read gives zeros. */
export function playbackGpu(maps: Record<string, Float32Array | undefined>): {
  gpu: GpuContext;
  notes: Notes;
} {
  const notes: Notes = { shaders: [], writes: new Map() };
  const nothing = () => {};
  const pass = {
    setPipeline: nothing,
    setBindGroup: nothing,
    dispatchWorkgroups: nothing,
    end: nothing,
  };
  const encoder = {
    beginComputePass: () => pass,
    copyBufferToBuffer: (from: Buffer, _at: number, to: Buffer) => {
      to.holds = from.label;
    },
    finish: () => ({}),
  };
  const device = {
    addEventListener: nothing,
    createShaderModule: ({ code }: { code: string }) => {
      notes.shaders.push(code);
      return {};
    },
    createComputePipeline: () => ({ getBindGroupLayout: () => ({}) }),
    createComputePipelineAsync: () => Promise.resolve({ getBindGroupLayout: () => ({}) }),
    createBindGroup: () => ({}),
    createCommandEncoder: () => encoder,
    createBuffer: ({ label = '', size, usage }: GPUBufferDescriptor): Buffer => ({
      label,
      size,
      usage,
      holds: '',
      destroy: nothing,
      mapAsync: () => Promise.resolve(),
      getMappedRange() {
        const map = maps[this.holds.replace(/^grid\./, '')];
        if (!map) return new ArrayBuffer(size);
        if (map.byteLength !== size) throw new RangeError(`${this.holds}: ${size} bytes asked for`);
        return map.slice().buffer;
      },
      unmap: nothing,
    }),
    queue: {
      submit: nothing,
      writeBuffer: (to: Buffer, at: number, data: ArrayBuffer, from: number, length: number) => {
        const print = notes.writes.get(to.label) ?? new Fingerprint();
        print.word(at).bits(new Uint8Array(data, from, length));
        notes.writes.set(to.label, print);
      },
    },
  };
  return { gpu: new GpuContext(device as unknown as GPUDevice, false), notes };
}
