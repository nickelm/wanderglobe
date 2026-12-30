/**
 * Drawing without a wait for the GPU's compiler. three compiles a material's pipeline where it is
 * first drawn, and the page's GPU process stands still until it is done: on Direct3D for seconds a
 * material, 56 s of the first two minutes of a visit. With this on a renderer
 *
 * - every drawing pipeline is asked for beside the page (`createRenderPipelineAsync`), several at
 *   once, and an object is drawn from the first frame its pipeline is ready in;
 * - a material's shader text, tens to hundreds of milliseconds of the main thread for the large
 *   ones, is written between frames, a few milliseconds at a time as far as three lets go of it;
 * - what a draw left out is counted (`skipped`), so that a pass knows whether its picture is whole,
 *   and named (`waiting`), so that a cover may stay until what matters is there.
 *
 * What has been drawn once costs nothing more. Without it (a phone, whose browser has no memory for
 * many compilations at once; the tests and the preview tools, whose first frame is to be whole) three
 * draws as it always did.
 */
import type { ComputeNode, Material, WebGPURenderer } from 'three/webgpu';

/** The main thread's share between two breaths while shaders are written (ms). */
const STEP_MS = 6;

/* eslint-disable @typescript-eslint/no-explicit-any -- three's own inner parts, which it does not type */
type Inner = any;

/** A draw whose shader is not written yet: what `Renderer._renderObjectDirect` was called with. */
interface Job {
  args: [Inner, Material, Inner, Inner, Inner, Inner, Inner, Inner];
  side: number;
  key: string;
  context: Inner;
  /** The scene's lights in that draw: three takes them out again when the scene is drawn. */
  lit: Inner[];
  target: Inner;
  mrt: Inner;
  mapping: number;
  space: string;
}

const known = new WeakMap<WebGPURenderer, DrawingPipelines>();

export class DrawingPipelines {
  /** Draws left out so far, over all passes: a pass that leaves it unchanged drew everything. */
  skipped = 0;
  /** Kernels (`kernelReady`) that are being compiled. */
  kernelsAhead = 0;
  /** Materials whose text is written first, by name: the picture is nothing without them. */
  first: readonly string[] = [];
  /** The longest the main thread was held by one step of writing shaders (ms), and all of it. */
  readonly writing = { longest: 0, slowest: '', total: 0, shaders: 0 };
  private readonly jobs = new Map<string, Job>();
  /** Shaders that could not be written here: three draws those its own way, and says why. */
  private readonly failed = new Set<string>();
  private readonly compiling = new Map<string, number>();
  private readonly left = new Map<string, number>();
  private readonly kernels = new WeakMap<object, 'asked' | 'ready'>();
  private readonly kept = new WeakSet<object>();
  private busy = false;
  private frame = 0;

  /** The renderer's own, or null where three compiles as it draws. */
  static of(renderer: WebGPURenderer): DrawingPipelines | null {
    return known.get(renderer) ?? null;
  }

  /** Turns it on for a renderer that has been initialized. */
  static on(renderer: WebGPURenderer): DrawingPipelines {
    return known.get(renderer) ?? new DrawingPipelines(renderer);
  }

  private constructor(private readonly renderer: WebGPURenderer) {
    known.set(renderer, this);
    const r = renderer as Inner;
    const { backend } = r;
    const create = backend.createRenderPipeline.bind(backend);
    // An array to put promises in is all three asks for to compile beside the page (r187).
    backend.createRenderPipeline = (object: Inner, promises: Promise<void>[] | null) => {
      const list = promises ?? [];
      create(object, list);
      const { name } = object.material as Material;
      this.compiling.set(name, (this.compiling.get(name) ?? 0) + 1);
      const over = () => this.compiling.set(name, this.compiling.get(name)! - 1);
      Promise.all(list).then(over, over);
    };
    // An object that goes before it was ever drawn has no part yet in the uniforms its pass shares.
    // three counts one off all the same, and with the last of them frees what the others still read.
    const { _bindings: bindings } = r;
    const release = bindings.deleteForRender.bind(bindings);
    bindings.deleteForRender = (object: Inner) => {
      if (bindings.get(object).initialized === true) release(object);
      else bindings.delete(object);
    };
    // The draw asks for the same render object first of all: it is handed over, not looked up twice.
    const { _objects: objects } = r;
    const get = objects.get.bind(objects);
    let handed: Inner = null;
    objects.get = (...args: unknown[]) => {
      const object = handed ?? get(...args);
      handed = null;
      return object;
    };
    const draw = r._renderObjectDirect;
    const direct = r._handleObjectFunction === draw;
    r._renderObjectDirect = (...args: Job['args']) => {
      const object = this.objectOf(args);
      if (this.written(object, args)) {
        handed = object;
        draw.apply(r, args);
        if (this.drawn(object, args[1])) return;
      }
      this.skipped++;
      this.left.set(args[1].name || args[1].type, this.frame);
    };
    if (direct) r._handleObjectFunction = r._renderObjectDirect;
  }

  /** Call before a frame is drawn: `waiting` speaks of the draws since. */
  begin(): void {
    this.frame++;
  }

  /** The materials a draw since `begin` left out. */
  get waiting(): string[] {
    return [...this.left].filter(([, f]) => f === this.frame).map(([name]) => name);
  }

  /** Whether a material of this name is being written or compiled. */
  asked(name: string): boolean {
    if ((this.compiling.get(name) ?? 0) > 0) return true;
    return [...this.jobs.values()].some((job) => job.args[1].name === name);
  }

  /** Whether shaders are still to be written. */
  get writes(): boolean {
    return this.jobs.size > 0 || this.busy;
  }

  private objectOf(args: Job['args']): Inner {
    const r = this.renderer as Inner;
    const [object, material, scene, camera, lights, , clipping, pass] = args;
    return r._objects.get(
      object,
      material,
      scene,
      camera,
      lights,
      r._currentRenderContext,
      clipping,
      pass,
    );
  }

  /** Whether the draw's shader is written; asks for it if not. */
  private written(object: Inner, args: Job['args']): boolean {
    const r = this.renderer as Inner;
    const nodes = r._nodes;
    if (nodes.get(object).nodeBuilderState !== undefined) return true;
    const key = nodes.getForRenderCacheKey(object);
    if (nodes.nodeBuilderCache.has(key) || this.failed.has(key)) return true;
    if (!this.jobs.has(key)) {
      this.jobs.set(key, {
        args,
        side: args[1].side,
        key,
        context: r._currentRenderContext,
        lit: [...args[4].getLights()],
        target: r.getRenderTarget(),
        mrt: r.getMRT(),
        mapping: r.toneMapping,
        space: r.outputColorSpace,
      });
      void this.write();
    }
    return false;
  }

  /** Whether the draw went to the GPU. One whose pipeline failed never will, and is not waited for. */
  private drawn(object: Inner, material: Material): boolean {
    const { backend, _pipelines: pipelines } = this.renderer as Inner;
    const { pipeline } = pipelines.get(object);
    if (pipeline === undefined) return false;
    if (this.kept.has(pipeline)) return true;
    const made = backend.get(pipeline);
    if (!made.pipeline) return made.error === true;
    this.keep(pipeline, object, material);
    return true;
  }

  /**
   * Keeps a pipeline until its material goes. three lets it go with the last mesh that is drawn with
   * it, and compiles it again for the next: the grass has a new mesh every few meters.
   */
  private keep(pipeline: Inner, object: Inner, material: Material): void {
    this.kept.add(pipeline);
    const { _nodes: nodes, _pipelines: pipelines } = this.renderer as Inner;
    const key = nodes.getForRenderCacheKey(object);
    const state = object.getNodeBuilderState();
    const { vertexProgram, fragmentProgram } = pipeline;
    const held = [pipeline, vertexProgram, fragmentProgram, state];
    for (const h of held) h.usedTimes++;
    // Heard after three's own render objects have let go: they listen since they were made.
    const over = () => {
      material.removeEventListener('dispose', over);
      this.kept.delete(pipeline);
      for (const h of held) h.usedTimes--;
      if (pipeline.usedTimes === 0) pipelines._releasePipeline(pipeline);
      for (const p of [vertexProgram, fragmentProgram])
        if (p.usedTimes === 0) pipelines._releaseProgram(p);
      if (state.usedTimes === 0) nodes.nodeBuilderCache.delete(key);
    };
    material.addEventListener('dispose', over);
  }

  /** Writes the shaders asked for, one after the other, with a breath between the steps. */
  private async write(): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    await breath();
    const nodes = (this.renderer as Inner)._nodes;
    for (let job = this.next(); job; job = this.next()) {
      let state = this.enter(job);
      let since = performance.now();
      const step = () => {
        const took = performance.now() - since;
        this.writing.total += took;
        if (took > this.writing.longest) {
          this.writing.longest = took;
          this.writing.slowest = job!.args[1].name;
        }
        return took;
      };
      try {
        const [object, material, scene, camera, lights, group, clipping, pass] = job.args;
        const drawn = (this.renderer as Inner)._objects.get(
          object,
          material,
          scene,
          camera,
          lights,
          job.context,
          clipping,
          pass,
        );
        drawn.drawRange = object.geometry.drawRange;
        drawn.group = group;
        await nodes.getForRenderAsync(drawn, async () => {
          if (performance.now() - since < STEP_MS) return;
          state();
          step();
          await breath();
          state = this.enter(job!);
          since = performance.now();
        });
        this.writing.shaders++;
      } catch (error) {
        this.failed.add(job.key);
        console.error(`The shader of ${job.args[1].name}`, error);
      } finally {
        state();
        step();
        this.jobs.delete(job.key);
      }
      await breath();
    }
    this.busy = false;
  }

  private next(): Job | undefined {
    let best: Job | undefined;
    let at = Infinity;
    for (const job of this.jobs.values()) {
      const i = this.first.indexOf(job.args[1].name);
      const rank = i < 0 ? this.first.length : i;
      if (rank < at) [best, at] = [job, rank];
    }
    return best;
  }

  /** Puts the renderer in the state the draw was asked in; gives what takes it back. */
  private enter(job: Job): () => void {
    const r = this.renderer as Inner;
    const material = job.args[1];
    const lights = job.args[4];
    const was = {
      lit: lights.getLights(),
      context: r._currentRenderContext,
      target: r.getRenderTarget(),
      face: r.getActiveCubeFace(),
      level: r.getActiveMipmapLevel(),
      mrt: r.getMRT(),
      mapping: r.toneMapping,
      space: r.outputColorSpace,
      side: material.side,
    };
    r.setRenderTarget(job.target);
    r.setMRT(job.mrt);
    r.toneMapping = job.mapping;
    r.outputColorSpace = job.space;
    r._currentRenderContext = job.context;
    r._callDepth++;
    lights.setLights(job.lit);
    // three changes it for the two passes of a double-sided, transparent material.
    material.side = job.side as Material['side'];
    return () => {
      r._callDepth--;
      lights.setLights(was.lit);
      r._currentRenderContext = was.context;
      r.setRenderTarget(was.target, was.face, was.level);
      r.setMRT(was.mrt);
      r.toneMapping = was.mapping;
      r.outputColorSpace = was.space;
      material.side = was.side;
    };
  }

  /** Whether a kernel can be dispatched without a wait; has it compiled beside the page if not. */
  ready(kernel: ComputeNode): boolean {
    const state = this.kernels.get(kernel);
    if (state === undefined) {
      this.kernels.set(kernel, 'asked');
      this.kernelsAhead++;
      const { backend, _pipelines: pipelines } = this.renderer as Inner;
      (this.renderer as Inner)
        .compileComputeAsync(kernel)
        .then(
          // One that failed (three has said why) is never ready: three could not dispatch it.
          () => {
            const { pipeline } = pipelines.get(kernel);
            if (pipeline && backend.get(pipeline).pipeline) this.kernels.set(kernel, 'ready');
          },
          (e: unknown) => console.error(`The kernel ${kernel.name} was not compiled`, e),
        )
        .finally(() => this.kernelsAhead--);
    }
    return state === 'ready';
  }
}

/**
 * Whether a kernel can be dispatched without holding the GPU process for its compilation: whoever is
 * told no asks again in a later frame. Always yes without `DrawingPipelines`.
 */
export function kernelReady(
  renderer: { compute(node: ComputeNode): unknown },
  kernel: ComputeNode,
): boolean {
  return DrawingPipelines.of(renderer as WebGPURenderer)?.ready(kernel) ?? true;
}

/** A turn for whatever waits on the main thread; not through a timer, which browsers slow down. */
function breath(): Promise<void> {
  return new Promise((done) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      done();
    };
    port2.postMessage(null);
  });
}
