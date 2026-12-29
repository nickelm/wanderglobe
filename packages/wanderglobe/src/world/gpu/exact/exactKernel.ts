/**
 * Exact kernels (D-1010): a kernel whose every f32 operation gives the same bits on every GPU,
 * for the stages the rivers are made from. The kernel's WGSL is rewritten (`exactWgsl.ts`) to
 * call the library's operations (`exactLib.ts`), in one of two modes:
 *
 * - `guarded`, the hardware's own + − × kept apart from each other, wherever the probe
 *   (`exactProbe.ts`) finds that they round as the library assumes;
 * - `integer`, the same operations in u32 arithmetic, slower and fixed by the language.
 *
 * `await prepareExact(gpu)` probes a device once; `exactKernel(gpu, code)` then stands for
 * `gpu.kernel(code)`, dispatched like any other: the context binds the library's zero itself.
 */
import type { GpuContext } from '../gpuContext';
import { exactLibrary } from './exactLib';
import type { ExactMode } from './exactLib';
import { probeExact } from './exactProbe';
import { exactWgsl } from './exactWgsl';

interface ExactState {
  mode: ExactMode;
  zero: GPUBuffer;
  kernels: Map<string, GPUComputePipeline>;
  /** The rewritten texts, which take tens of milliseconds each. */
  texts: Map<string, ExactText>;
}

type ExactText = { code: string; zeroBinding: number };

const states = new WeakMap<GpuContext, Promise<ExactState>>();
const ready = new WeakMap<GpuContext, ExactState>();

/**
 * Probes a device, once; every stage with exact kernels awaits it. Resolves to the mode. Tests may
 * force a mode, for the kernels compiled from then on.
 */
export async function prepareExact(gpu: GpuContext, force?: ExactMode): Promise<ExactMode> {
  let p = force ? undefined : states.get(gpu);
  if (!p) {
    p = (async () => {
      const mode = force ?? ((await probeExact(gpu)) ? 'guarded' : 'integer');
      if (mode === 'integer' && !force)
        console.warn('Exact kernels: this GPU rounds its own way; in integers');
      const state: ExactState = {
        mode,
        zero: gpu.uniformFrom(new Uint32Array(4), 'exact.zero'),
        kernels: new Map(),
        texts: new Map(),
      };
      ready.set(gpu, state);
      return state;
    })();
    states.set(gpu, p);
    // A probe that could not be read back may be tried again.
    p.catch(() => states.delete(gpu));
  }
  return (await p).mode;
}

/**
 * Lets the exact kernels go once a world is made, where memory is short (a phone); whoever needs one
 * after that compiles it again, and so does the next world.
 */
export function releaseExact(gpu: GpuContext): void {
  const state = ready.get(gpu);
  if (!state) return;
  for (const p of state.kernels.values()) gpu.forget(p);
  state.kernels.clear();
  state.texts.clear();
}

/** The WGSL of an exact kernel in a mode, and where its zero is bound. */
export function exactSource(code: string, mode: ExactMode, entry = 'main'): ExactText {
  const k = exactWgsl(code, { entry });
  return { code: exactLibrary(k.uses, mode) + '\n' + k.code, zeroBinding: k.zeroBinding };
}

/** The exact form of a kernel's text for a device, and where it binds the zero. */
function textFor(state: ExactState, code: string, entry: string): ExactText {
  const key = `${entry}\n${code}`;
  let t = state.texts.get(key);
  if (!t) state.texts.set(key, (t = exactSource(code, state.mode, entry)));
  return t;
}

/** Compiles (once per source) the exact form of a kernel; `prepareExact` must have resolved. */
export function exactKernel(
  gpu: GpuContext,
  code: string,
  label?: string,
  entry = 'main',
): GPUComputePipeline {
  const state = ready.get(gpu);
  if (!state) throw new Error('prepareExact comes before the first exact kernel');
  const key = `${entry}\n${code}`;
  const p = state.kernels.get(key);
  if (p) return p;
  const source = textFor(state, code, entry);
  return keep(gpu, state, key, gpu.kernel(source.code, entry, label), source);
}

/**
 * `exactKernel` without holding anything up (`GpuContext.kernelSoon`): what a stage asks for before
 * it needs it, and what one that can wait awaits.
 */
export async function exactKernelSoon(
  gpu: GpuContext,
  code: string,
  label?: string,
  entry = 'main',
): Promise<GPUComputePipeline> {
  await prepareExact(gpu);
  const state = ready.get(gpu)!;
  const key = `${entry}\n${code}`;
  const p = state.kernels.get(key);
  if (p) return p;
  const source = textFor(state, code, entry);
  return keep(gpu, state, key, await gpu.kernelSoon(source.code, entry, label), source);
}

function keep(
  gpu: GpuContext,
  state: ExactState,
  key: string,
  p: GPUComputePipeline,
  source: ExactText,
): GPUComputePipeline {
  gpu.bindAlways(p, source.zeroBinding, state.zero);
  state.kernels.set(key, p);
  return p;
}
