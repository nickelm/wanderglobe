/**
 * A thin layer over a raw GPUDevice for world-generation compute.
 *
 * Kernels are plain WGSL. In the browser the device is three's own
 * (`renderer.backend.device`), so results can feed render textures. In tests
 * and offline tools it comes from Dawn's Node bindings (the `webgpu` package).
 *
 * Linear dispatch: a kernel over `count` items uses 64-wide workgroups laid
 * out in 2D, because one dispatch dimension is capped at 65,535 workgroups
 * (6 · 2048² cells need about 393k). Kernels recover the linear index with
 * `linearId(gid, nwg)` from LINEAR_ID_WGSL.
 */

export const WORKGROUP_SIZE = 64;
const MAX_GROUPS_X = 32768;

/** Prepend to any kernel that uses linear dispatch. */
export const LINEAR_ID_WGSL = /* wgsl */ `
fn linearId(gid: vec3u, nwg: vec3u) -> u32 {
  return gid.x + gid.y * nwg.x * ${WORKGROUP_SIZE}u;
}
`;

export type Binding = GPUBuffer | { buffer: GPUBuffer; offset?: number; size?: number };

/** Kernels compiled together ahead of their use (`GpuContext.ahead`). */
const AHEAD_AT_ONCE = 3;

/** What a build asked of its largest kernels, for its report (`kernelLine`). */
export class GpuTally {
  /** Those compiled beside its stages (`GpuContext.kernelSoon`), and the longest any took (ms). */
  kernels = 0;
  compileMs = 0;
  /** Each of them that has a name, with its time (ms). */
  readonly each: [string, number][] = [];
  /** The bare ground's: the wait for its kernels, its dispatches, tiles' worth of samples, all its time. */
  waitedMs = 0;
  bareCalls = 0;
  bareTiles = 0;
  bareMs = 0;
}

export class GpuContext {
  private readonly pipelines = new Map<string, GPUComputePipeline>();
  private encoder: GPUCommandEncoder | null = null;
  private pendingDispatches = 0;
  private readonly always = new WeakMap<GPUComputePipeline, GPUBindGroupEntry>();

  /** Uncaptured device errors (validation, out of memory) since creation. */
  readonly errors: string[] = [];
  /** What was wrong with submissions of this context; without `scopes`, every error of the device. */
  private readonly failures: string[] = [];
  private scopes: Promise<void> = Promise.resolve();

  /**
   * `scopes`: whether the context tells its own failures from others' by an error scope round
   * every submission. A page needs it, whose renderer shares the device; Dawn's Node bindings
   * crash on scopes (webgpu 0.6.2, Windows), and there the device is the context's alone.
   */
  constructor(
    readonly device: GPUDevice,
    private readonly scoped = typeof document !== 'undefined',
  ) {
    device.addEventListener('uncapturederror', (e) => {
      const message = (e as GPUUncapturedErrorEvent).error.message;
      this.errors.push(message);
      if (!this.scoped) this.failures.push(message);
      console.error('WebGPU error:', message);
    });
  }

  /** Where the failures stand now, for `check`. */
  mark(): number {
    return this.failures.length;
  }

  /**
   * Throws if a submission of this context has failed since `mark` gave `since`. A buffer that
   * could not be allocated or a kernel the browser refuses drops every submission that uses it,
   * and the readback after it still succeeds, with zeros or stale numbers. Call it after that
   * readback.
   */
  async check(since: number, what: string): Promise<void> {
    await this.scopes;
    if (this.failures.length > since)
      throw new Error(`${what}: the GPU failed. ${this.failures.slice(since).join(' | ')}`);
  }

  /**
   * Compiles (once per source) a compute pipeline with an auto layout, and holds the browser's GPU
   * process while it does: nothing of the page is drawn meanwhile. A page asks for its kernels by
   * `kernelSoon`, which makes this one a look into the cache; tests and tools need not.
   */
  kernel(code: string, entryPoint = 'main', label?: string): GPUComputePipeline {
    const key = `${entryPoint}\n${code}`;
    let p = this.pipelines.get(key);
    if (!p) {
      const module = this.device.createShaderModule({ code, label });
      p = this.device.createComputePipeline({
        label,
        layout: 'auto',
        compute: { module, entryPoint },
      });
      this.pipelines.set(key, p);
    }
    return p;
  }

  /** Kernels on their way (`kernelSoon`), by their key. */
  private readonly soon = new Map<string, Promise<GPUComputePipeline>>();
  /** What the build under way asked of its largest kernels. */
  readonly tally = new GpuTally();

  /**
   * `kernel` without holding anything up: compiled beside the caller's thread and the device's other
   * work, so that a stage may ask for its kernel long before it needs it. Rejects where the kernel
   * is refused. `label` lists it in the build's report.
   */
  kernelSoon(code: string, entryPoint = 'main', label?: string): Promise<GPUComputePipeline> {
    const key = `${entryPoint}\n${code}`;
    const made = this.pipelines.get(key);
    if (made) return Promise.resolve(made);
    let p = this.soon.get(key);
    if (!p) {
      const t0 = performance.now();
      const module = this.device.createShaderModule({ code, label });
      p = this.device
        .createComputePipelineAsync({ label, layout: 'auto', compute: { module, entryPoint } })
        .then((pipeline) => {
          this.tally.kernels++;
          const ms = performance.now() - t0;
          this.tally.compileMs = Math.max(this.tally.compileMs, ms);
          if (label) this.tally.each.push([label, ms]);
          // One the caller could not wait for is there already.
          const first = this.pipelines.get(key) ?? pipeline;
          this.pipelines.set(key, first);
          return first;
        })
        .finally(() => this.soon.delete(key));
      this.soon.set(key, p);
    }
    return p;
  }

  private readonly queue: (() => Promise<unknown>)[] = [];
  private under = 0;

  /**
   * Compiles kernels nobody waits for yet, in this order and at most `atOnce` together: each takes
   * a thread and much memory. A stage that needs one meanwhile asks for it by itself and is not held
   * up by the queue. A kernel that is refused fails whoever needs it, not this.
   */
  ahead(kernels: readonly (() => Promise<unknown>)[], atOnce = AHEAD_AT_ONCE): void {
    this.queue.push(...kernels);
    const next = (): void => {
      while (this.under < atOnce && this.queue.length > 0) {
        this.under++;
        const make = this.queue.shift()!;
        void make()
          .catch(() => undefined)
          .finally(() => {
            this.under--;
            next();
          });
      }
    };
    next();
  }

  /** Drops a kernel from the cache; it goes when nothing else holds it. */
  forget(pipeline: GPUComputePipeline): void {
    for (const [key, p] of this.pipelines) if (p === pipeline) this.pipelines.delete(key);
  }

  /** Binds `buffer` at `binding` in every dispatch of `pipeline`, beside the bindings given there. */
  bindAlways(pipeline: GPUComputePipeline, binding: number, buffer: GPUBuffer): void {
    this.always.set(pipeline, { binding, resource: { buffer } });
  }

  /** A zero-filled storage buffer that can be copied to and from. Size is rounded up to 4 bytes. */
  storage(byteLength: number, label?: string): GPUBuffer {
    return this.device.createBuffer({
      label,
      size: Math.max(4, Math.ceil(byteLength / 4) * 4),
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST,
    });
  }

  /** A storage buffer initialized from `data`. */
  storageFrom(data: ArrayBufferView, label?: string): GPUBuffer {
    const b = this.storage(data.byteLength, label);
    this.write(b, data);
    return b;
  }

  /** A uniform buffer initialized from `data` (padded to 16 bytes). */
  uniformFrom(data: ArrayBufferView, label?: string): GPUBuffer {
    const b = this.device.createBuffer({
      label,
      size: Math.max(16, Math.ceil(data.byteLength / 16) * 16),
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.write(b, data);
    return b;
  }

  write(buffer: GPUBuffer, data: ArrayBufferView, offset = 0): void {
    this.device.queue.writeBuffer(
      buffer,
      offset,
      data.buffer as ArrayBuffer,
      data.byteOffset,
      data.byteLength,
    );
  }

  /** Records one dispatch. Bindings go to group 0, in binding order. Call flush() to submit. */
  dispatch(
    pipeline: GPUComputePipeline,
    bindings: readonly Binding[],
    groups: readonly [number, number?, number?],
  ): void {
    const entries: GPUBindGroupEntry[] = bindings.map((b, binding) => ({
      binding,
      resource: 'buffer' in b ? b : { buffer: b },
    }));
    const more = this.always.get(pipeline);
    if (more) entries.push(more);
    const group = this.device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries });
    this.encoder ??= this.device.createCommandEncoder();
    const pass = this.encoder.beginComputePass();
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.dispatchWorkgroups(groups[0], groups[1] ?? 1, groups[2] ?? 1);
    pass.end();
    this.pendingDispatches++;
  }

  /** Records a dispatch over `count` items with the 2D linear layout. */
  dispatchLinear(pipeline: GPUComputePipeline, bindings: readonly Binding[], count: number): void {
    this.dispatch(pipeline, bindings, linearGroups(count));
  }

  /** Records a buffer-to-buffer copy. */
  copy(src: GPUBuffer, dst: GPUBuffer, byteLength = src.size, srcOffset = 0, dstOffset = 0): void {
    this.encoder ??= this.device.createCommandEncoder();
    this.encoder.copyBufferToBuffer(src, srcOffset, dst, dstOffset, byteLength);
  }

  get pending(): number {
    return this.pendingDispatches;
  }

  /** Submits everything recorded so far. */
  flush(): void {
    if (!this.encoder) return;
    // An invalid buffer, kernel or bind group fails here, whatever made it invalid.
    if (this.scoped) this.device.pushErrorScope('validation');
    this.device.queue.submit([this.encoder.finish()]);
    if (this.scoped) this.keep(this.device.popErrorScope());
    this.encoder = null;
    this.pendingDispatches = 0;
  }

  private keep(scope: Promise<GPUError | null>): void {
    const before = this.scopes;
    this.scopes = scope.then(
      async (error) => {
        await before;
        if (!error) return;
        this.failures.push(error.message);
        this.errors.push(error.message);
        console.error('WebGPU error:', error.message);
      },
      // A lost device: its readbacks reject by themselves.
      () => before,
    );
  }

  /**
   * Submits recorded work and resolves when the GPU has finished it.
   *
   * Implemented as a 4-byte readback rather than queue.onSubmittedWorkDone(),
   * which crashes Dawn's Node bindings (webgpu 0.6.2, Windows). Queue order
   * guarantees the copy runs after all earlier submissions.
   */
  async finish(): Promise<void> {
    this.fence ??= this.storage(4, 'fence');
    await this.read(this.fence, 4);
  }

  private fence: GPUBuffer | null = null;

  /** Flushes, then copies `byteLength` bytes of `buffer` back to the CPU. */
  read(buffer: GPUBuffer, byteLength = buffer.size, offset = 0): Promise<ArrayBuffer> {
    return this.readWith(buffer, byteLength, offset, (mapped) => mapped.slice(0, byteLength));
  }

  /**
   * As `read`, but `take` reads the mapped memory itself, which is gone once it returns: for
   * large readbacks that are unpacked at once, without a copy in between.
   */
  async readWith<T>(
    buffer: GPUBuffer,
    byteLength: number,
    offset: number,
    take: (mapped: ArrayBuffer) => T,
  ): Promise<T> {
    const size = Math.ceil(byteLength / 4) * 4;
    const staging = this.device.createBuffer({
      size,
      usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST,
    });
    this.copy(buffer, staging, size, offset, 0);
    this.flush();
    await staging.mapAsync(GPUMapMode.READ);
    try {
      return take(staging.getMappedRange());
    } finally {
      staging.unmap();
      staging.destroy();
    }
  }
}

/**
 * A kernel its owner compiles beside everything else before the first dispatch (`ready`). Where
 * nobody waited for it, as in a test, `pipeline` compiles it on the spot.
 */
export class LazyKernel {
  private made: GPUComputePipeline | null = null;

  constructor(
    private readonly gpu: GpuContext,
    private readonly code: string,
    private readonly label: string,
  ) {}

  get pipeline(): GPUComputePipeline {
    return (this.made ??= this.gpu.kernel(this.code, 'main', this.label));
  }

  async ready(): Promise<void> {
    this.made ??= await this.gpu.kernelSoon(this.code, 'main', this.label);
  }
}

/** Workgroup counts for `count` items: 64-wide groups, x capped, the rest in y. */
export function linearGroups(count: number): [number, number] {
  const groups = Math.max(1, Math.ceil(count / WORKGROUP_SIZE));
  const x = Math.min(groups, MAX_GROUPS_X);
  return [x, Math.ceil(groups / x)];
}
