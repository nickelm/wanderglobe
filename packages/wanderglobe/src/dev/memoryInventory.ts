/**
 * The memory the page asks for, by part (WP-2.153): a meter on the GPU device that counts every
 * buffer and texture from its creation to its `destroy`, and a walk over an object's typed arrays.
 * The app's `?memory` readout and the record of the last step reached show the totals; the tools
 * (`tools/memory.preview.ts`, `tools/browser.memory.mjs`) list the parts.
 *
 * The meter counts what is asked for: the driver's own padding, its compiled pipelines and the
 * canvas's swap chain are not in it, and a resource dropped without a `destroy` still counts
 * until the meter goes (three and the engine destroy theirs). Its cost is a table entry per
 * resource made, nothing per frame.
 */

/** One part of the inventory: the resources that share a name. */
export interface MemoryPart {
  /** `buffer <label>` or `texture <format> <label>`, digits as `#`, with the caller's note. */
  readonly name: string;
  bytes: number;
  count: number;
}

/** Bytes per texel of the formats the engine makes; compressed ones are not among them. */
const TEXEL_BYTES: Readonly<Record<string, number>> = {
  r8unorm: 1,
  r8snorm: 1,
  r8uint: 1,
  r8sint: 1,
  stencil8: 1,
  rg8unorm: 2,
  rg8snorm: 2,
  rg8uint: 2,
  rg8sint: 2,
  r16uint: 2,
  r16sint: 2,
  r16float: 2,
  depth16unorm: 2,
  rg32float: 8,
  rg32uint: 8,
  rg32sint: 8,
  rgba16float: 8,
  rgba16uint: 8,
  rgba16sint: 8,
  'depth32float-stencil8': 8,
  rgba32float: 16,
  rgba32uint: 16,
  rgba32sint: 16,
};

/** The bytes a texture of this descriptor holds: its mips, layers and samples (4 a texel where the format is not listed). */
export function textureBytes(d: GPUTextureDescriptor): number {
  const s = d.size;
  const [w = 1, h = 1, l = 1] =
    Symbol.iterator in (s as object)
      ? [...(s as Iterable<number>)]
      : [
          (s as GPUExtent3DDict).width,
          (s as GPUExtent3DDict).height ?? 1,
          (s as GPUExtent3DDict).depthOrArrayLayers ?? 1,
        ];
  let texels = 0;
  for (let m = 0; m < (d.mipLevelCount ?? 1); m++)
    texels +=
      Math.max(1, w >> m) * Math.max(1, h >> m) * (d.dimension === '3d' ? Math.max(1, l >> m) : l);
  return texels * (TEXEL_BYTES[d.format] ?? 4) * (d.sampleCount ?? 1);
}

/** The GPU memory asked for on a device since `meterGpuMemory`. */
export class GpuMemoryMeter {
  buffers = 0;
  textures = 0;
  /** The most at any one time. */
  peak = 0;
  private readonly byName = new Map<string, MemoryPart>();

  /** Buffers and textures together (bytes). */
  get bytes(): number {
    return this.buffers + this.textures;
  }

  /** The parts that hold anything, the largest first. */
  parts(): MemoryPart[] {
    return [...this.byName.values()]
      .filter((p) => p.count > 0)
      .map((p) => ({ ...p }))
      .sort((a, b) => b.bytes - a.bytes);
  }

  /** Counts a resource made (`count` 1) or destroyed (−1). */
  add(kind: 'buffer' | 'texture', name: string, bytes: number, count: 1 | -1): void {
    const key = `${kind} ${name.replace(/\d+/g, '#')}`.trim();
    let p = this.byName.get(key);
    if (!p) this.byName.set(key, (p = { name: key, bytes: 0, count: 0 }));
    p.bytes += count * bytes;
    p.count += count;
    if (kind === 'buffer') this.buffers += count * bytes;
    else this.textures += count * bytes;
    this.peak = Math.max(this.peak, this.bytes);
  }
}

/**
 * Meters `device` from here on. `note` adds to each resource's name (a tool's: who asked, from
 * the stack).
 */
export function meterGpuMemory(device: GPUDevice, note?: () => string): GpuMemoryMeter {
  const meter = new GpuMemoryMeter();
  const track = <T extends { destroy(): undefined }>(
    resource: T,
    kind: 'buffer' | 'texture',
    label: string,
    bytes: number,
  ): T => {
    const name = note ? `${label} | ${note()}` : label;
    meter.add(kind, name, bytes, 1);
    const destroy = resource.destroy.bind(resource);
    let live = true;
    resource.destroy = () => {
      if (live) meter.add(kind, name, bytes, -1);
      live = false;
      return destroy();
    };
    return resource;
  };
  const buffer = device.createBuffer.bind(device);
  device.createBuffer = (d) => track(buffer(d), 'buffer', d.label ?? '', d.size);
  const texture = device.createTexture.bind(device);
  device.createTexture = (d) =>
    track(
      texture(d),
      'texture',
      `${d.format}${(d.sampleCount ?? 1) > 1 ? ' multisampled' : ''} ${d.label ?? ''}`,
      textureBytes(d),
    );
  return meter;
}

/**
 * The bytes of the typed arrays reachable from `roots`, each buffer once under the root and the
 * property that reach it first (breadth first), the largest first. Closures' arrays, a worker's
 * and what the browser holds for the page's objects are not reachable and not counted.
 */
export function typedArrayParts(roots: Readonly<Record<string, unknown>>): MemoryPart[] {
  const seen = new Set<unknown>();
  const parts = new Map<string, MemoryPart>();
  type Item = readonly [path: string, value: unknown, depth: number];
  let queue: Item[] = Object.entries(roots).map(([k, v]) => [k, v, 1]);
  while (queue.length > 0) {
    const next: Item[] = [];
    for (const [path, v, depth] of queue) {
      if (v === null || typeof v !== 'object' || seen.has(v)) continue;
      seen.add(v);
      const buffer = ArrayBuffer.isView(v) ? v.buffer : v instanceof ArrayBuffer ? v : null;
      if (buffer) {
        if (buffer !== v && seen.has(buffer)) continue;
        seen.add(buffer);
        let p = parts.get(path);
        if (!p) parts.set(path, (p = { name: path, bytes: 0, count: 0 }));
        p.bytes += buffer.byteLength;
        p.count++;
        continue;
      }
      if (typeof EventTarget !== 'undefined' && v instanceof EventTarget) continue;
      if (v instanceof Map || v instanceof Set || Array.isArray(v)) {
        for (const x of v.values()) next.push([path, x, depth + 1]);
        continue;
      }
      for (const [k, x] of Object.entries(v))
        next.push([depth < 3 ? `${path}.${k}` : path, x, depth + 1]);
    }
    queue = next;
  }
  return [...parts.values()].sort((a, b) => b.bytes - a.bytes);
}
