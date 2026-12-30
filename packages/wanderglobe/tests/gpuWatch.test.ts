import { describe, expect, it, vi } from 'vitest';
import { GpuContext } from '../src/world/gpu/gpuContext';
import { GpuWatch } from '../src/world/gpu/gpuWatch';

const settled = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

/** A device whose process and queue answer when they are told to, and a clock. */
function rig(scoped = true) {
  const scopes: (() => void)[] = [];
  const queue: (() => void)[] = [];
  const pipes: (() => void)[] = [];
  let t = 0;
  let hidden = false;
  const device = {
    createComputePipeline: vi.fn(() => 'made'),
    createRenderPipeline: vi.fn(() => 'made'),
    createComputePipelineAsync: vi.fn(() => new Promise((r) => pipes.push(() => r('made')))),
    createRenderPipelineAsync: vi.fn(() => new Promise((r) => pipes.push(() => r('made')))),
    pushErrorScope: vi.fn(),
    popErrorScope: vi.fn(() => new Promise((r) => scopes.push(() => r(null)))),
    queue: {
      onSubmittedWorkDone: vi.fn(() => new Promise<void>((r) => queue.push(r))),
      // An upload waits as long as the test says.
      writeBuffer: vi.fn(() => (t += upload)),
    },
  };
  let upload = 0;
  const said: string[] = [];
  const watch = new GpuWatch(device as never, {
    scoped,
    now: () => t,
    say: (line) => said.push(line),
    hidden: () => hidden,
  });
  /** Lets the time pass at the timer's beat, and ends the watch's own timer. */
  const pass = (ms: number) => {
    for (const to = t + ms; t < to;) {
      t = Math.min(to, t + 250);
      watch.tick();
    }
  };
  const answer = async (of: (() => void)[]) => {
    of.splice(0).forEach((f) => f());
    await settled();
  };
  return {
    device: device as unknown as GPUDevice,
    watch,
    said,
    scopes,
    queue,
    pipes,
    pass,
    answer,
    jump: (ms: number) => (t += ms),
    hide: (on: boolean) => (hidden = on),
    upload: (ms: number) => {
      upload = ms;
      (device.queue as unknown as { writeBuffer: () => void }).writeBuffer();
    },
  };
}

describe('the watch over the GPU', () => {
  it('tells a slow kernel by its name, what it held up, and only after the opening', async () => {
    const r = rig();
    r.device.createComputePipeline({ label: 'early' } as never);
    r.jump(4000);
    await r.answer(r.scopes);
    expect(r.said).toEqual([]);
    r.watch.opened();
    r.device.createComputePipeline({ label: 'the big one' } as never);
    r.device.createRenderPipeline({ label: 'renderPipeline_terrain_12' } as never);
    const first = r.scopes.shift()!;
    r.jump(400);
    r.watch.tick();
    r.jump(400);
    r.watch.tick();
    r.jump(400);
    r.watch.tick();
    first();
    await settled();
    // The second had the process for 300 ms alone, after the first.
    r.jump(300);
    await r.answer(r.scopes);
    r.watch.tick();
    void r.device.createComputePipelineAsync({ label: 'beside' } as never);
    r.pass(2000);
    await r.answer(r.pipes);
    expect(r.said).toEqual([
      '[gpu] the kernel the big one took 1.2 s to compile, and nothing was drawn meanwhile (sync)',
      '[gpu] the kernel beside took 2.0 s to compile, beside the page (async)',
    ]);
    expect(r.watch.made.map((c) => [c.name, c.sync, c.ms])).toEqual([
      ['early', true, 4000],
      ['the big one', true, 1200],
      ['terrain', true, 300],
      ['beside', false, 2000],
    ]);
    expect(r.watch.pending).toBe(0);
    r.watch.closed();
  });

  it('tells a held process from a queue full of work, and asks one question at a time', async () => {
    const r = rig();
    r.watch.opened();
    r.pass(3000);
    expect(r.queue).toHaveLength(1);
    await r.answer(r.scopes);
    await r.answer(r.queue);
    expect(r.said.pop()).toMatch(/no answer for 2\.8 s: the GPU process was held for 2\.8 s/);
    r.pass(250);
    await r.answer(r.scopes);
    r.pass(1500);
    await r.answer(r.queue);
    expect(r.said.pop()).toMatch(/no answer for 1\.5 s: the GPU was at work/);
    r.pass(250);
    await r.answer(r.scopes);
    await r.answer(r.queue);
    expect(r.said).toEqual([]);
    expect(r.watch.report()).toContain('without an answer for over 1 s: 2 times, 4.3 s in all');
    r.pass(1000);
    r.pass(10_000);
    expect(r.said.pop()).toMatch(/still waiting: the GPU process is held/);
    r.watch.closed();
  });

  it('does not blame the GPU for a busy page, nor for a hidden one', async () => {
    const r = rig();
    r.watch.opened();
    r.pass(500);
    expect(r.queue).toHaveLength(1);
    // The page's thread stands for 5 s, and hears the answers before its timer.
    r.jump(5000);
    await r.answer(r.scopes);
    await r.answer(r.queue);
    expect(r.said).toEqual([]);
    r.watch.tick();
    expect(r.said.pop()).toMatch(/the page's own thread was busy for 4\.8 s/);
    r.hide(true);
    r.jump(60_000);
    r.watch.tick();
    expect(r.said).toEqual([]);
    r.watch.closed();
  });

  it('tells a page that waits in an upload from a busy one, and hides no compilation behind it', async () => {
    const r = rig();
    r.watch.opened();
    r.pass(250);
    await r.answer(r.scopes);
    await r.answer(r.queue);
    // The ground compiles for 22 s, and the next upload does not return before it is done.
    r.device.createRenderPipeline({ label: 'renderPipeline_ground_7' } as never);
    r.upload(10);
    r.upload(22_000);
    await r.answer(r.scopes);
    r.watch.tick();
    expect(r.said).toEqual([
      '[gpu] the drawing pipeline ground took 22.0 s to compile, and nothing was drawn meanwhile (sync)',
      '[gpu] the page stood still for 21.8 s: its calls waited for the GPU process (writeBuffer 22.0 s)',
    ]);
    expect(r.watch.report()).toContain('writeBuffer 1 times, 22.0 s in all, 22.0 s at most');
    // Its own work the next time, with a short wait in it.
    r.said.length = 0;
    r.upload(300);
    r.jump(3000);
    r.watch.tick();
    expect(r.said).toEqual([
      "[gpu] the page's own thread was busy for 3.0 s (not the GPU); its calls waited for the GPU process too (writeBuffer 0.3 s)",
    ]);
    r.watch.closed();
  });

  it('asks nothing where the device crashes on questions, and still counts', () => {
    const r = rig(false);
    r.watch.opened();
    r.device.createComputePipeline({} as never);
    expect(r.scopes).toHaveLength(0);
    expect(r.watch.made).toMatchObject([{ name: 'an unnamed kernel', sync: true }]);
    expect(r.watch.report()).toContain('after the opening');
  });
});

describe('kernels ahead', () => {
  const context = () => {
    const pipes: { label: string; end: (ok: boolean) => void }[] = [];
    const device = {
      addEventListener: () => {},
      createShaderModule: () => ({}),
      createComputePipeline: vi.fn(() => ({})),
      createComputePipelineAsync: vi.fn(
        ({ label }: { label: string }) =>
          new Promise((ok, no) =>
            pipes.push({ label, end: (good) => (good ? ok({ label }) : no(new Error(label))) }),
          ),
      ),
    };
    return { gpu: new GpuContext(device as unknown as GPUDevice, false), device, pipes };
  };

  it('compile a few at a time, in turn, and one that is needed does not queue', async () => {
    const { gpu, device, pipes } = context();
    const ask = (name: string) => () => gpu.kernelSoon(name, 'main', name);
    gpu.ahead(['a', 'b', 'c', 'd', 'e'].map(ask), 2);
    const out = () => pipes.map((p) => p.label);
    expect(out()).toEqual(['a', 'b']);
    // A stage needs d now.
    const d = ask('d')();
    expect(out()).toEqual(['a', 'b', 'd']);
    // One the device refuses holds up nobody.
    pipes[0]!.end(false);
    await settled();
    expect(out()).toEqual(['a', 'b', 'd', 'c']);
    pipes[2]!.end(true);
    expect(await d).toMatchObject({ label: 'd' });
    pipes[1]!.end(true);
    pipes[3]!.end(true);
    await settled();
    await settled();
    // d is there already: it is not made twice, and no kernel was made holding the page up.
    expect(out()).toEqual(['a', 'b', 'd', 'c', 'e']);
    expect(gpu.kernel('d', 'main')).toMatchObject({ label: 'd' });
    expect(device.createComputePipeline).not.toHaveBeenCalled();
  });
});
