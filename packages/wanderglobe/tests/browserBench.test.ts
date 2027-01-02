/**
 * The browser benchmark's run (src/app/bench/browserBench.ts) on a stand-in scene and renderer:
 * it settles at a path's first pose until nothing has loaded for a second, flies the path on
 * the frames' clock, records each frame and moves on to the next path, then reports.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { watchDraws } from '../src/dev/bench/benchStats';
import type { BenchHost } from '../src/dev/bench/browserBench';
import { BrowserBench } from '../src/dev/bench/browserBench';
import type { BenchPath } from '../src/dev/bench/path';
import { Vec3d } from '../src/core/vec3d';

const element = () => {
  const e = {
    style: {},
    className: '',
    textContent: '',
    onclick: null,
    children: [] as unknown[],
    append: (...c: unknown[]) => e.children.push(...c),
    appendChild: (c: unknown) => e.children.push(c),
  };
  return e;
};

const path = (name: string, seconds: number): BenchPath => ({
  name,
  description: name,
  seed: '1983',
  generatorVersion: 3,
  globalResolution: 512,
  keys: [
    { t: 0, lat: 0, lon: 0, height: 2, pitch: 0 },
    { t: seconds, lat: 0, lon: 0.001, height: 2, pitch: 0 },
  ],
});

function standIn() {
  const updater = () => ({ update: () => undefined, stats: { pending: 0, instances: 0 } });
  const places: { dir: Vec3d; t: number; heading: number; pitch: number }[] = [];
  const terrain = {
    update: () => undefined,
    stats: {
      drawn: 30,
      visited: 50,
      meshes: 60,
      dataTiles: 64,
      pending: 0,
      waiting: 0,
      settling: 0,
      deepest: 9,
      generated: 0,
      pages: 0,
      pagedOnly: 0,
      readBack: 0,
    },
  };
  const scene = {
    terrain,
    forest: { update: () => undefined, stats: { pending: 0, instances: 1234 } },
    groundCover: updater(),
    forestFloor: updater(),
    structures: updater(),
    cities: updater(),
    props: updater(),
    bridges: updater(),
    sites: updater(),
    tunnels: updater(),
    shadows: updater(),
    volumetrics: updater(),
    builds: { spentMs: 0 },
    draw: () => {
      // A frame of the scene: every section runs, and the renderer draws.
      for (const k of [
        'terrain',
        'forest',
        'groundCover',
        'forestFloor',
        'structures',
        'cities',
        'props',
        'bridges',
        'sites',
        'tunnels',
        'shadows',
        'volumetrics',
      ] as const)
        scene[k].update();
      renderer.info.render.drawCalls = 80;
      renderer.info.render.triangles = 600_000;
    },
    observer: {
      // As the observer has them: where it was last placed to look.
      heading: 0,
      pitch: 0,
      place(dir: Vec3d, heading: number, pitch: number) {
        places.push({ dir: dir.clone(), t: 0, heading, pitch });
        this.heading = heading;
        this.pitch = pitch;
      },
      // The eye as drawn: on the unit sphere's last placed direction, times a planet's radius.
      get eye() {
        const last = places[places.length - 1];
        return last ? last.dir.clone().scale(500_000) : new Vec3d(0, 0, 500_000);
      },
    },
  };
  const renderer = {
    info: {
      render: { drawCalls: 0, triangles: 0, frameCalls: 0 },
      memory: { total: 100 * 2 ** 20 },
      frame: 0,
      reset: () => {
        renderer.info.render.drawCalls = 0;
        renderer.info.render.triangles = 0;
      },
    },
    backend: { trackTimestamp: false },
    render: () => undefined,
    getRenderTarget: () => null,
    domElement: { width: 1280, height: 704 },
  };
  let time = 0;
  const host: BenchHost = {
    renderer: renderer as never,
    globe: scene as never,
    enter: () => (time = 1000),
    setTime: (t) => (time = t),
    pin: vi.fn(),
    generatorVersion: 3,
    weather: 'fair',
    adapter: 'stand-in',
  };
  return { host, scene, renderer, terrain, places, time: () => time };
}

describe('the browser benchmark', () => {
  beforeEach(() => {
    vi.stubGlobal('document', { createElement: element, body: element() });
    vi.stubGlobal('window', { devicePixelRatio: 1 });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('settles, flies each path on the frame clock and reports', async () => {
    const s = standIn();
    const bench = new BrowserBench(s.host, [path('one', 2), path('two', 1)]);
    const frame = 1000 / 60;
    let now = 0;
    // Tiles load for the first 20 frames.
    s.terrain.stats.pending = 3;
    bench.start(now);
    expect(s.host.pin).toHaveBeenCalledOnce();
    for (let i = 0; i < 2000 && !bench.done; i++) {
      now += frame;
      if (i === 20) s.terrain.stats.pending = 0;
      bench.beforeFrame(now, frame);
      s.scene.draw();
      s.renderer.info.frame++;
      bench.afterFrame(now);
      await Promise.resolve();
    }
    expect(bench.done).toBe(true);
    expect(bench.results.map((r) => r.path)).toEqual(['one', 'two']);
    const [one] = bench.results as {
      warmup: { settled: boolean; seconds: number };
      summary: {
        frames: number;
        interval: { p50: number };
        calls: { max: number };
        treesMax: number;
        moved: number;
        gpu: unknown;
        draws: unknown;
        untimed: unknown;
        layerDraws: { notShadow: { mean: number }; shadow?: unknown; grown?: unknown };
      };
      renderScale: number;
      samples: number | null;
      split: number;
      drawKeys: unknown[];
      frames: { t: number; heading?: number; pitch?: number; draws?: number[] }[];
    }[];
    // Settled a second after the tiles stopped loading.
    expect(one!.warmup.settled).toBe(true);
    expect(one!.warmup.seconds).toBeGreaterThan(1.3);
    expect(one!.warmup.seconds).toBeLessThan(1.5);
    // Two seconds of path at 60 frames a second: from the frame after the settled one to the end.
    expect(one!.summary.frames).toBeGreaterThanOrEqual(120);
    expect(one!.summary.frames).toBeLessThanOrEqual(122);
    expect(one!.frames[0]!.t).toBeCloseTo(1 / 60, 3);
    expect(one!.frames.at(-1)!.t).toBe(2);
    expect(one!.summary.interval.p50).toBeCloseTo(frame, 2);
    expect(one!.summary.calls.max).toBe(80);
    expect(one!.summary.treesMax).toBe(1234);
    // The eye moves along the path: 0.001 rad of longitude on a 500 km sphere, 500 m.
    expect(one!.summary.moved).toBeGreaterThan(400);
    expect(one!.summary.gpu).toBeNull();
    // Each frame says where the camera looked: east along the equator, level.
    expect(one!.frames[0]!.heading).toBeCloseTo(Math.PI / 2, 3);
    expect(one!.frames[0]!.pitch).toBe(0);
    expect(one!.frames[0]!.heading).toBe(Math.round(s.places.at(-1)!.heading * 1e4) / 1e4);
    // A renderer with no backend to wrap: no draws by material, no frame timed by part, and no
    // shadow pass to take from three's count.
    expect(one!.summary.draws).toBeNull();
    expect(one!.drawKeys).toEqual([]);
    expect(one!.frames[0]!.draws).toBeUndefined();
    expect(one!.split).toBe(0);
    expect(one!.summary.untimed).toBeNull();
    expect(one!.summary.layerDraws.notShadow.mean).toBe(80);
    expect(one!.summary.layerDraws.shadow).toBeUndefined();
    expect(one!.summary.layerDraws.grown).toBeUndefined();
    // What it was drawn with: 100 % where the host names no scale, and no samples to read.
    expect(one!.renderScale).toBe(1);
    expect(one!.samples).toBeNull();
    // The adapter check (D-120) names the adapter in every result.
    expect(
      (bench.results[0] as { machine: { adapterFacts: { name: string } } }).machine.adapterFacts
        .name,
    ).toBe('stand-in');
    // The camera ends where the path ends, and the clock with it.
    expect(s.places.at(-1)!.dir.distanceTo(latLonToDirection(0, 0.001))).toBeLessThan(1e-9);
    expect(s.time()).toBeCloseTo(1001, 6);
    expect(bench.table()).toMatch(/^\| path \|/);
    expect(bench.table().split('\n')).toHaveLength(4);
  });

  /** Flies one second of a path on a stand-in that draws as three does. */
  async function fly(s: ReturnType<typeof drawing>, options: { split?: number } = {}) {
    const bench = new BrowserBench(s.host, [path('one', 1)], options);
    const frame = 1000 / 60;
    let now = 0;
    bench.start(now);
    for (let i = 0; i < 2000 && !bench.done; i++) {
      now += frame;
      bench.beforeFrame(now, frame);
      s.scene.draw();
      s.renderer.info.frame++;
      bench.afterFrame(now);
      await Promise.resolve();
    }
    expect(bench.done).toBe(true);
    return bench.results[0] as unknown as DrawnResult;
  }

  it('counts the draws by pass and material and times three\u2019s path by part', async () => {
    const s = drawing();
    const one = await fly(s);
    const scene = 'Scene → post scene';
    const shadow = 'Scene (ortho) → ObjectShadowColor';
    // A pair of pass and material for each number of a frame's row, as they first drew; the
    // shadow pass's draws go by the objects' own material, not by the pass's.
    expect(one.drawKeys).toEqual([
      [shadow, 'trees'],
      [scene, 'trees'],
      [scene, 'MeshBasicNodeMaterial'],
      ['Mesh (ortho) → canvas', 'post final'],
    ]);
    for (const f of one.frames) {
      expect(f.draws).toEqual([2, 2, 1, 1]);
      expect(f.draws!.reduce((a, b) => a + b, 0)).toBe(f.calls);
    }
    const d = one.summary.draws!;
    expect(d.materials).toEqual([
      { material: 'trees', perFrame: 4 },
      { material: 'MeshBasicNodeMaterial', perFrame: 1 },
      { material: 'post final', perFrame: 1 },
    ]);
    expect(d.rest).toEqual({ materials: 0, perFrame: 0 });
    expect(d.passes.map((p) => [p.pass, p.renders, p.draws, p.empty])).toEqual([
      [scene, 1, 3, 1],
      [shadow, 1, 2, 0],
      ['Mesh (ortho) → canvas', 1, 1, 0],
    ]);
    expect(d.passes[0]!.materials).toEqual([
      { material: 'trees', perFrame: 2 },
      { material: 'MeshBasicNodeMaterial', perFrame: 1 },
    ]);
    // A pass's time on the page, and in the timed frames the share of three's path in it.
    for (const p of d.passes) {
      expect(p.ms).toBeGreaterThanOrEqual(0);
      expect(p.timed!.objectMs).toBeGreaterThanOrEqual(0);
      expect(p.timed!.objectMs).toBeLessThanOrEqual(p.timed!.ms);
    }
    // three's path by part, in one frame of seven: the parts this renderer has, in the path's
    // order, and the calls of each in a frame that was timed.
    const timed = one.frames.filter((f) => f.timed).length;
    expect(one.split).toBe(7);
    expect(timed).toBe(Math.ceil(one.frames.length / 7));
    expect(one.frames.map((f) => f.timed === true)).toEqual(one.frames.map((_, k) => k % 7 === 0));
    expect(d.timedFrames).toBe(timed);
    expect(typeof one.summary.splitCost).toBe('number');
    expect(Object.keys(d.three!)).toEqual([
      'matrices',
      'object',
      'geometries',
      'bindings',
      'bindings.shared',
      'backend.draw',
    ]);
    expect(d.three!.object!.calls).toBe(7);
    // The object whose refresh is of the shared uniforms alone goes the bindings' other way.
    expect(d.three!.geometries!.calls).toBe(6);
    expect(d.three!.bindings!.calls).toBe(6);
    expect(d.three!['bindings.shared']!.calls).toBe(1);
    expect(d.three!['backend.draw']!.calls).toBe(7);
    expect(d.three!.matrices!.calls).toBe(3);
    expect(d.three!.object!.ms).toBeGreaterThanOrEqual(d.three!['backend.draw']!.ms);
    // Outside the timed frames three's own methods are back in their places, with no timer on
    // them: such a frame costs what it did without the watch, but for the count of its draws.
    expect(s.plain.slice(-one.frames.length)).toEqual(one.frames.map((f) => !f.timed));
    expect(s.renderer._renderObjectDirect).toBe(s.direct);
    // The times over those frames apart, and the intervals that follow one of them.
    const u = one.summary.untimed!;
    expect(u.frames).toBe(one.frames.length - timed);
    expect(u.interval.p50).toBeCloseTo(1000 / 60, 2);
    expect(u.cpu.mean).toBeGreaterThanOrEqual(0);
    expect(u.sections.draw!.mean).toBeGreaterThanOrEqual(0);
    expect(Object.keys(u.sections)).toEqual(Object.keys(one.summary.sections));
    // Three's count less the shadow pass's (the scene and the quad), and the layers' own counts.
    const l = one.summary.layerDraws;
    expect(l.notShadow.mean).toBe(4);
    expect(l.shadow!.mean).toBe(2);
    expect(l.grownTrees!.mean).toBe(5);
    expect(l.grown!.mean).toBe(7);
    expect(l.grownBy).toEqual([1, 2, 0, 0, 0, 3, 1, 0]);
    expect(l.grownShadow!.mean).toBe(2);
    expect(l.cover).toBeUndefined();
    expect(one.frames[0]!.grownDrawsBy).toEqual([1, 2, 0, 0, 0, 3, 1, 0]);
    // What it was drawn with.
    expect(one.renderScale).toBe(0.75);
    expect(one.samples).toBe(4);
  });

  it('times three\u2019s path in every frame, or in none, where the run says so', async () => {
    const all = await fly(drawing(), { split: 1 });
    expect(all.split).toBe(1);
    expect(all.frames.every((f) => f.timed)).toBe(true);
    expect(all.summary.draws!.timedFrames).toBe(all.frames.length);
    expect(all.summary.draws!.three!.object!.calls).toBe(7);
    // No frame to compare the timed ones with, and none to summarize apart.
    expect(all.summary.splitCost).toBeNull();
    expect(all.summary.untimed).toBeNull();

    const s = drawing();
    const none = await fly(s, { split: 0 });
    // three's path is left as it was, and the draws are counted all the same.
    expect(s.renderer._renderObjectDirect).toBe(s.direct);
    expect(s.plain.every((p) => p)).toBe(true);
    expect(none.split).toBe(0);
    expect(none.frames.some((f) => f.timed)).toBe(false);
    expect(none.summary.draws!.timedFrames).toBe(0);
    expect(none.summary.draws!.three).toBeNull();
    expect(none.summary.draws!.passes[0]).not.toHaveProperty('timed');
    expect(none.summary.draws!.materials[0]).toEqual({ material: 'trees', perFrame: 4 });
    expect(none.summary.splitCost).toBeNull();
    expect(none.summary.untimed).toBeNull();
  });

  it('takes the timers off three\u2019s own methods between the timed frames', () => {
    const s = drawing();
    const bindings = s.renderer._bindings;
    const geometries = s.renderer._geometries;
    const shared = bindings.updateSharedForRender;
    const draw = s.renderer.backend.draw;
    const watch = watchDraws(s.renderer)!;
    // Timing from the start: every part of the stand-in has its timer.
    expect(watch.timing).toBe(true);
    expect(s.renderer._renderObjectDirect).not.toBe(s.direct);
    expect(bindings.updateForRender).not.toBe(s.bind);
    expect(bindings.updateSharedForRender).not.toBe(shared);
    // Something else wraps one of them after the watch, as a tool of its own would.
    const inner = geometries.updateForRender;
    let wrapped = 0;
    const outer = () => {
      wrapped++;
      return inner();
    };
    geometries.updateForRender = outer;
    s.scene.draw();
    expect(watch.calls).toMatchObject({ object: 7, geometries: 6, bindings: 6, 'backend.draw': 7 });
    expect(wrapped).toBe(6);

    // Not timing: the methods are the ones that were there, but the one wrapped since, which
    // stays and lets its calls through untimed. The draw is counted as before, under its count.
    watch.timing = false;
    watch.reset();
    expect(s.renderer._renderObjectDirect).toBe(s.direct);
    expect(bindings.updateForRender).toBe(s.bind);
    expect(bindings.updateSharedForRender).toBe(shared);
    expect(geometries.updateForRender).toBe(outer);
    expect(s.renderer.backend.draw).not.toBe(draw);
    s.scene.draw();
    expect(wrapped).toBe(12);
    expect(Object.values(watch.calls).every((n) => n === 0)).toBe(true);
    expect(Object.values(watch.ms).every((ms) => ms === 0)).toBe(true);
    expect([...watch.passes.values()].reduce((a, p) => a + p.draws, 0)).toBe(6);

    // Timing again: the timers are back, on the wrapped one as well.
    watch.timing = true;
    watch.reset();
    expect(s.renderer._renderObjectDirect).not.toBe(s.direct);
    s.scene.draw();
    expect(watch.calls).toMatchObject({ object: 7, geometries: 6, 'bindings.shared': 1 });
    expect(wrapped).toBe(18);

    // A watch that does not split three's path never times, whatever it is told.
    const t = drawing();
    const counting = watchDraws(t.renderer, false)!;
    counting.timing = true;
    expect(counting.timing).toBe(false);
    expect(t.renderer._renderObjectDirect).toBe(t.direct);
    t.scene.draw();
    expect(counting.calls).toEqual({});
    expect([...counting.passes.values()].reduce((a, p) => a + p.draws, 0)).toBe(6);
  });
});

/** A result of the stand-in that draws. */
interface DrawnResult {
  renderScale: number;
  samples: number | null;
  split: number;
  drawKeys: [string, string][];
  summary: {
    splitCost: number | null;
    sections: Record<string, { mean: number }>;
    untimed: {
      frames: number;
      interval: { p50: number };
      cpu: { mean: number };
      sections: Record<string, { mean: number }>;
      parts: Record<string, { mean: number }>;
    } | null;
    draws: {
      timedFrames: number;
      materials: { material: string; perFrame: number }[];
      rest: { materials: number; perFrame: number };
      passes: {
        pass: string;
        renders: number;
        draws: number;
        empty: number;
        ms: number;
        timed?: { ms: number; objectMs: number };
        materials: { material: string; perFrame: number }[];
      }[];
      three: Record<string, { ms: number; calls: number }> | null;
    } | null;
    layerDraws: Record<string, { mean: number } | undefined> & {
      notShadow: { mean: number };
      grownBy?: number[];
    };
  };
  frames: { calls: number; draws?: number[]; timed?: boolean; grownDrawsBy?: number[] }[];
}

/**
 * The stand-in with a renderer that draws as three r187 does: a render call walks the scene's
 * objects through `_renderObjectDirect`, which updates the geometry and the bindings, or for an
 * object whose refresh is of the shared uniforms alone the shared bindings, and hands the render
 * object to the backend's draw. A frame is the objects' shadow pass (two casters, drawn with the
 * pass's own material), the scene (three objects that draw and one with nothing to draw) and a
 * quad to the canvas. `plain` says of each frame drawn whether three's own methods were the
 * ones the renderer came with (`direct`, `bind`).
 */
function drawing() {
  const s = standIn();
  type Material = { name: string; type: string };
  type Thing = { material: Material; count: number; shared?: boolean };
  type Target = { texture: { name: string }; width: number; height: number };
  const trees = { name: 'trees', type: 'MeshBasicNodeMaterial' };
  const unnamed = { name: '', type: 'MeshBasicNodeMaterial' };
  const depth = { name: 'ObjectShadowDepth', type: 'NodeMaterial' };
  const things: Thing[] = [
    { material: trees, count: 9 },
    { material: trees, count: 4 },
    { material: unnamed, count: 1, shared: true },
    { material: trees, count: 0 },
  ];
  const world = { name: '', type: 'Scene', things, updateMatrixWorld: () => undefined };
  const quad = {
    name: '',
    type: 'Mesh',
    things: [{ material: { name: 'post final', type: 'NodeMaterial' }, count: 1 }],
    updateMatrixWorld: () => undefined,
  };
  let target: Target | null = null;
  /** The pass's own material, and how many of the scene's objects it draws. */
  let pass: { material: Material; most: number } | null = null;
  const info = s.renderer.info;
  const renderer = Object.assign(s.renderer, {
    samples: 4,
    _geometries: { updateForRender: () => undefined },
    _bindings: { updateForRender: () => undefined, updateSharedForRender: () => undefined },
    backend: {
      trackTimestamp: false,
      draw: (object: { object: Thing }, i: typeof info) => {
        if (object.object.count > 0) i.render.drawCalls++;
      },
    },
    _renderObjectDirect(object: Thing, material: Material) {
      const drawn = { object, material };
      if (object.shared) renderer._bindings.updateSharedForRender();
      else {
        renderer._geometries.updateForRender();
        renderer._bindings.updateForRender();
      }
      renderer.backend.draw(drawn, info);
    },
    getRenderTarget: () => target,
    render(scene: typeof world | typeof quad) {
      scene.updateMatrixWorld();
      scene.things
        .slice(0, pass?.most)
        .forEach((t) => renderer._renderObjectDirect(t, pass?.material ?? t.material));
    },
  });
  const direct = renderer._renderObjectDirect;
  const bind = renderer._bindings.updateForRender;
  const plain: boolean[] = [];
  const ortho = { type: 'OrthographicCamera' };
  const scene = Object.assign(s.scene, {
    forest: { ...s.scene.forest, grown: { stats: { draws: 5 } } },
    grown: { stats: { draws: 7, drawsBy: [1, 2, 0, 0, 0, 3, 1, 0], shadowDraws: 2 } },
    objectShadows: { stats: { draws: 2 } },
    draw: () => {
      plain.push(
        renderer._renderObjectDirect === direct && renderer._bindings.updateForRender === bind,
      );
      const render = renderer.render as (scene: object, camera: object) => void;
      target = { texture: { name: 'ObjectShadowColor' }, width: 2048, height: 2048 };
      pass = { material: depth, most: 2 };
      render(world, ortho);
      target = { texture: { name: 'post scene' }, width: 1280, height: 704 };
      pass = null;
      render(world, { type: 'PerspectiveCamera' });
      target = null;
      render(quad, ortho);
    },
  });
  const host: BenchHost = { ...s.host, renderScale: () => 0.75 };
  return { ...s, host, scene, renderer, direct, bind, plain };
}
