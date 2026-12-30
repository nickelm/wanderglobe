/**
 * The browser benchmark's run (src/app/bench/browserBench.ts) on a stand-in scene and renderer:
 * it settles at a path's first pose until nothing has loaded for a second, flies the path on
 * the frames' clock, records each frame and moves on to the next path, then reports.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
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
  const places: { dir: Vec3d; t: number }[] = [];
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
      place: (dir: Vec3d) => places.push({ dir: dir.clone(), t: 0 }),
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
      };
      frames: { t: number }[];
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
});
