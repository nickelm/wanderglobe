/**
 * What the pipelines of a device are made of (WP-2.175's follow-up): the length of their WGSL, its
 * loops, its texture reads and its functions, with the time of each creation and the main thread's
 * time for three's node builds. The counts stand in for a compiler that is not here: Direct3D's
 * inlines every call and may unroll a loop, so its time follows them, not the time measured on a
 * software driver. `dir` also gets each distinct shader's text, named by its label and its hash.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import type { WebGPURenderer } from 'three/webgpu';

export interface ShaderCount {
  hash: string;
  bytes: number;
  loops: number;
  reads: number;
  functions: number;
}
export interface PipelineRow {
  name: string;
  sync: boolean;
  kernel: boolean;
  at: number;
  stages: ShaderCount[];
}

const many = (code: string, re: RegExp) => code.match(re)?.length ?? 0;

export function countShader(code: string): ShaderCount {
  return {
    hash: createHash('sha256').update(code).digest('hex').slice(0, 10),
    bytes: code.length,
    loops: many(code, /\b(for|while|loop)\b\s*[({]/g),
    reads: many(code, /\btexture(Sample|Load|Gather)\w*\(/g),
    functions: many(code, /^\s*fn /gm),
  };
}

/**
 * Says which calls of a device, its queue and all they make held the main thread for over `ms`: a
 * driver that is compiling may keep any of them waiting.
 */
function sayHeld(of: object, ms = 500, seen = new Set<object>()): void {
  const proto = Object.getPrototypeOf(of) as Record<string, unknown> & object;
  if (seen.has(proto) || proto === Object.prototype || of instanceof Promise) return;
  if (!of.constructor.name.startsWith('GPU')) return;
  seen.add(proto);
  for (const name of Object.getOwnPropertyNames(proto)) {
    const { value, writable } = Object.getOwnPropertyDescriptor(proto, name)!;
    if (name === 'constructor' || typeof value !== 'function' || !writable) continue;
    const call = value as (...args: unknown[]) => unknown;
    proto[name] = function (this: object, ...args: unknown[]) {
      const t = performance.now();
      const out = call.apply(this, args);
      const took = performance.now() - t;
      if (took > ms)
        console.log(
          `${of.constructor.name}.${name} held the main thread for ${took.toFixed(0)} ms`,
        );
      if (out !== null && typeof out === 'object') sayHeld(out, ms, seen);
      return out;
    };
  }
}

/** Follows `device` from now on; `rows` in the order asked for. */
export function logPipelines(device: GPUDevice, dir?: string): PipelineRow[] {
  const rows: PipelineRow[] = [];
  const texts = new WeakMap<GPUShaderModule, ShaderCount>();
  if (dir) mkdirSync(dir, { recursive: true });
  const seen = new Set<object>();
  sayHeld(device, 500, seen);
  sayHeld(device.queue, 500, seen);
  const shader = device.createShaderModule.bind(device);
  device.createShaderModule = (d) => {
    const made = shader(d);
    const count = countShader(d.code);
    texts.set(made, count);
    if (dir)
      writeFileSync(
        `${dir}/${(d.label || 'none').replace(/[^\w-]+/g, '-')}.${count.hash}.wgsl`,
        d.code,
      );
    return made;
  };
  const note = (label: string | undefined, sync: boolean, kernel: boolean, m: unknown[]) =>
    rows.push({
      name: (label ?? 'none')
        .replace(/^(render|compute)Pipeline_(compute_)?/, '')
        .replace(/_\d+$/, ''),
      sync,
      kernel,
      at: performance.now(),
      stages: m.flatMap((s): ShaderCount[] => {
        const c = s ? texts.get((s as GPUProgrammableStage).module) : undefined;
        return c ? [c] : [];
      }),
    });
  const render = device.createRenderPipeline.bind(device);
  device.createRenderPipeline = (d) => {
    note(d.label, true, false, [d.vertex, d.fragment]);
    return render(d);
  };
  const renderSoon = device.createRenderPipelineAsync.bind(device);
  device.createRenderPipelineAsync = (d) => {
    note(d.label, false, false, [d.vertex, d.fragment]);
    return renderSoon(d);
  };
  const compute = device.createComputePipeline.bind(device);
  device.createComputePipeline = (d) => {
    note(d.label, true, true, [d.compute]);
    return compute(d);
  };
  const computeSoon = device.createComputePipelineAsync.bind(device);
  device.createComputePipelineAsync = (d) => {
    note(d.label, false, true, [d.compute]);
    return computeSoon(d);
  };
  return rows;
}

/** The main thread's time for each node build of `renderer` (ms), by the material's name. */
export function logBuilds(renderer: WebGPURenderer): { name: string; ms: number }[] {
  const builds: { name: string; ms: number }[] = [];
  type Builder = { build(): unknown; material: { name?: string } | null };
  const debug = renderer.debug as unknown as {
    onNodeBuilderCreated: ((b: Builder) => void) | null;
  };
  debug.onNodeBuilderCreated = (b) => {
    const build = b.build.bind(b);
    b.build = () => {
      const t = performance.now();
      const made = build();
      builds.push({ name: b.material?.name || 'a kernel', ms: performance.now() - t });
      return made;
    };
  };
  return builds;
}

export function pipelineLines(rows: readonly PipelineRow[]): string[] {
  return rows.map((r) => {
    const s = r.stages.map(
      (c) => `${c.hash} ${(c.bytes / 1000).toFixed(1)}k l${c.loops} t${c.reads}`,
    );
    return `  ${r.sync ? 'sync ' : 'async'} ${r.kernel ? 'kernel ' : 'drawing'} ${r.name.padEnd(34)} ${s.join(' | ')}`;
  });
}
