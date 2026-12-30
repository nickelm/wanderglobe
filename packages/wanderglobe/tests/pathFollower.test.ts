/**
 * The footpaths laid after the opening as the player goes about (WP-2.174b): when the view waits for
 * them under the cover, when it takes them, how many workers lay them, and what the map draws.
 */
import { describe, expect, it, vi } from 'vitest';
import type { Vec3d } from '../src/core/vec3d';
import { KM } from '../src/core/units';
import { TrailFollower } from '../src/render/trailFollower';
import type { TrailMap, TrailView } from '../src/render/trailFollower';
import type { Alignments } from '../src/world/networks/alignments';
import type { LinkTask } from '../src/world/networks/link';
import type { PathLayer } from '../src/world/networks/pathLayer';
import type { PeakTrailLayer } from '../src/world/walk';
import { at, R } from './madeWorld';

function stage(o: { mode?: string; laid?: boolean; total?: number } = {}) {
  const s = {
    now: 1000,
    /** Whether the place asked for is laid already, and how far off the next path is. */
    laid: o.laid ?? false,
    edge: Infinity,
    waiting: null as ((laid: boolean) => void) | null,
    asked: 0,
    centers: 0,
    lines: [] as (string | null)[],
    takes: [] as (Alignments | null)[],
    drawn: [] as [number, number][],
    dashes: [] as number[],
    sealed: 0,
    stored: 0,
    again: 0,
  };
  const paths = {
    pace: 0,
    done: 0,
    total: o.total ?? 100,
    get busy() {
      return this.done < this.total;
    },
    whole: new Promise<Alignments>(() => undefined),
    store: null as (() => Promise<void>) | null,
    seal: () => void s.sealed++,
    near: () => {
      s.asked++;
      return s.laid ? null : new Promise<boolean>((done) => (s.waiting = done));
    },
    lay: vi.fn(() => Promise.resolve(true)),
    center: () => void s.centers++,
    take: () => ({ count: 7 }) as Alignments,
    edge: () => s.edge,
    laidSince: (from: number) => ({ count: paths.done - from }) as Alignments,
    unlaid: () => Array.from({ length: paths.total - paths.done }, () => ({}) as LinkTask),
    seen: { waits: [] as number[], takeovers: [] as number[] },
    dispose: vi.fn(),
  };
  const trails = {
    pace: 0,
    progress: { blocked: 1 },
    laid: () => [],
    onLaid: () => () => undefined,
    near: () => [],
    peek: () => undefined,
    waitsFor: () => [{ id: 5 }],
    trail: vi.fn(() => Promise.resolve(null)),
    roadsLaid: () => void s.again++,
    restore: () => Promise.resolve(),
    dispose: () => undefined,
  };
  const view: TrailView = {
    onFrame: null,
    addWalks: (_lines, part) => s.takes.push(part ?? null),
    cameraMode: o.mode ?? 'chase',
  };
  const map = {
    onFrame: null as TrailMap['onFrame'],
    selection: null as Vec3d | null,
    setTrails: () => undefined,
    addPaths: (al: Alignments) => void s.drawn.push([paths.done, al.count]),
    setUnlaid: (t: readonly LinkTask[]) => void s.dashes.push(t.length),
  };
  const f = new TrailFollower(view, map, trails as unknown as PeakTrailLayer, {
    radius: R,
    behindWalk: 1,
    onMap: 3,
    paths: paths as unknown as PathLayer,
    cover: (line) => s.lines.push(line),
    now: () => s.now,
  });
  const stand = (x: number, up = 2) => view.onFrame!(at(x, 0).scale(R + up));
  const arrive = async () => {
    s.waiting!(true);
    await Promise.resolve();
    await Promise.resolve();
  };
  return { s, f, view, paths, trails, map, stand, look: () => map.onFrame!(), arrive };
}

describe('a place the player goes to', () => {
  it('is covered until its paths are laid, and they come in one takeover', async () => {
    const { s, f, paths, stand, arrive } = stage();
    await f.ready;
    stand(0);
    expect(s.lines).toEqual(['Laying the paths…']);
    expect(f.covered).toBe(true);
    for (let i = 0; i < 5; i++) stand(i);
    expect(s.takes).toHaveLength(0);
    await arrive();
    stand(5);
    expect(s.takes).toHaveLength(1);
    expect(f.lastCut.paths).toBe(7);
    expect([paths.seen.waits.length, paths.seen.takeovers.length]).toEqual([1, 1]);
    // The first frames after it are covered too.
    expect(f.covered).toBe(true);
    for (let i = 0; i < 4; i++) stand(5);
    expect(f.covered).toBe(false);
    expect(s.lines).toEqual(['Laying the paths…', null]);
    // Nothing more while the player looks on.
    for (let x = 0; x < 1500; x += 100) stand(x);
    expect(s.takes).toHaveLength(1);
  });

  it('is not covered where they are laid already', () => {
    const { s, stand } = stage({ laid: true });
    stand(0);
    expect(s.lines).toEqual([]);
    expect(s.takes).toHaveLength(1);
    // A jump.
    stand(50 * KM);
    expect(s.takes).toHaveLength(2);
  });

  it('is shown without them after 20 s, and they are not asked for again at once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { s, f, stand } = stage();
    stand(0);
    s.now += 21_000;
    stand(0);
    expect(s.takes).toHaveLength(1);
    for (let i = 0; i < 4; i++) stand(0);
    expect(f.covered).toBe(false);
    s.edge = 0;
    for (let x = 0; x < 1000; x += 100) stand(x);
    expect(s.asked).toBe(1);
    s.now += 61_000;
    for (let x = 1000; x < 1400; x += 100) stand(x);
    expect(s.asked).toBe(2);
    expect(f.covered).toBe(true);
    // The map ends the wait.
    f['map'].onFrame!();
    expect(f.covered).toBe(false);
    warn.mockRestore();
  });

  it('is asked for as it is picked, and once', () => {
    const { s, map, look } = stage();
    look();
    expect(s.asked).toBe(0);
    map.selection = at(8000, 0);
    look();
    look();
    expect(s.asked).toBe(1);
  });

  it('has no cover from high up', () => {
    const { s, stand } = stage();
    stand(0, 500 * KM);
    stand(100 * KM, 500 * KM);
    expect(s.lines).toEqual([]);
    expect(s.asked).toBe(0);
  });
});

describe('the edge of the paths', () => {
  const walkOn = (g: ReturnType<typeof stage>) => {
    g.stand(0);
    g.s.edge = 4 * KM;
    g.stand(100);
    expect(g.s.takes).toHaveLength(1);
    g.stand(300);
    for (let i = 0; i < 6; i++) g.stand(300);
  };
  it('brings the next ones under a brief cover for a walker', () => {
    const g = stage({ laid: true });
    walkOn(g);
    expect(g.s.takes).toHaveLength(2);
    expect(g.s.lines).toEqual(['Laying the paths…', null]);
  });
  it('waits for no ground there: it moves with the walker', () => {
    const g = stage({ laid: true });
    g.stand(0);
    for (let i = 0; i < 6; i++) g.stand(0);
    g.s.lines.length = 0;
    Object.assign(g.view, { standsAt: () => false });
    g.s.edge = 4 * KM;
    for (let i = 0; i < 8; i++) g.stand(300);
    expect(g.s.lines).toEqual(['Laying the paths…', null]);
  });
  it('brings them uncovered to a free camera', () => {
    const g = stage({ laid: true, mode: 'fly' });
    walkOn(g);
    expect(g.s.takes).toHaveLength(2);
    expect(g.s.lines).toEqual([]);
  });
  it('is left alone while it is 5 km off', () => {
    const { s, stand } = stage({ laid: true });
    stand(0);
    s.edge = 5.1 * KM;
    for (let x = 0; x < 3000; x += 100) stand(x);
    expect(s.takes).toHaveLength(1);
    // The queue follows the player.
    expect(s.centers).toBe(2);
  });
});

describe('what is laid meanwhile', () => {
  it('has every worker under the map and the profile’s behind the walk, the paths first', () => {
    const { s, paths, trails, stand, look } = stage({ laid: true });
    look();
    expect([paths.pace, trails.pace]).toEqual([3, 1]);
    stand(0);
    expect([paths.pace, trails.pace]).toEqual([1, 0]);
    const before = s.again;
    paths.done = 100;
    stand(1);
    expect(trails.pace).toBe(1);
    // The trails that waited for the last of them are looked at again.
    expect(s.again).toBe(before + 1);
  });

  it('is drawn on the open map now and then, and the dashes go down more seldom', () => {
    const { s, paths, look } = stage();
    expect(s.dashes).toEqual([100]);
    s.now += 6000;
    paths.done = 10;
    look();
    paths.done = 15;
    look();
    expect(s.drawn).toEqual([[10, 10]]);
    s.now += 5000;
    look();
    s.now += 5000;
    look();
    expect(s.drawn).toEqual([
      [10, 10],
      [15, 5],
    ]);
    // Some 20,000 dashes are not made again for every few lines.
    expect(s.dashes).toEqual([100]);
    s.now += 20_000;
    look();
    expect(s.dashes).toEqual([100, 85]);
    // With the last path they all go at once.
    paths.done = 100;
    s.now += 5000;
    look();
    expect(s.dashes).toEqual([100, 85, 0]);
  });

  it('is made whole and stored under the map or at a cut, never in a walk', () => {
    const { s, paths, stand, look } = stage({ laid: true });
    stand(0);
    const at0 = s.sealed;
    paths.done = 100;
    paths.store = () => Promise.resolve(void s.stored++);
    for (let x = 0; x < 1500; x += 100) stand(x);
    expect([s.sealed, s.stored]).toEqual([at0, 0]);
    look();
    expect([s.sealed, s.stored]).toEqual([at0 + 1, 1]);
  });

  it('lays the footpaths a trail waits for before it', async () => {
    const { f, s, paths, trails } = stage();
    paths.done = 3;
    await f.arrive(1);
    expect(paths.lay).toHaveBeenCalledWith([{ id: 5 }]);
    expect(s.again).toBe(1);
    expect(trails.trail).toHaveBeenCalledWith(1);
  });

  it('ends with its world', () => {
    const { f, s, stand, paths } = stage();
    stand(0);
    f.dispose();
    expect(paths.dispose).toHaveBeenCalled();
    expect(s.lines.at(-1)).toBeNull();
    expect(s.dashes.at(-1)).toBe(0);
  });
});

describe('the old ways of a host (WP-3.8b)', () => {
  /** A stage with old ways, laid where `laid` says. */
  const withOld = (laid: boolean) => {
    const st = stage({ laid: true });
    const old = { laid, edge: Infinity, done: (_: boolean) => undefined as void, disposed: 0 };
    const part = { count: 3 } as Alignments;
    const paths = {
      near: () => (old.laid ? null : new Promise<boolean>((done) => (old.done = done))),
      take: () => part,
      edge: () => old.edge,
      dispose: () => void old.disposed++,
    };
    const lines = vi.fn(() => [{ points: new Float64Array(0), left: new Float32Array(0) }]);
    const add = vi.spyOn(st.view, 'addWalks');
    st.f.setOldWays({ paths: paths as unknown as PathLayer, lines });
    return { ...st, old, part, lines, add };
  };

  it('come under the paths’ cover, in the same takeover', async () => {
    const { s, f, old, part, lines, add, stand } = withOld(false);
    await f.ready;
    stand(0);
    expect(f.covered).toBe(true);
    expect(s.takes).toHaveLength(0);
    old.done(true);
    await new Promise((r) => setTimeout(r));
    stand(0);
    expect(s.takes).toHaveLength(1);
    expect(lines).toHaveBeenCalledWith(part);
    expect(add.mock.calls[0]![2]).toHaveLength(1);
  });

  it('come at their own edge too', () => {
    const { s, old, stand } = withOld(true);
    stand(0);
    s.now += 10_000;
    stand(1);
    expect(s.takes).toHaveLength(1);
    old.edge = 4 * KM;
    for (let i = 0; i < 8; i++) stand(300);
    expect(s.takes).toHaveLength(2);
  });

  it('bring no cover to a walk they come in the middle of before they are laid', async () => {
    const { s, f, old, paths, lines, stand } = withOld(false);
    f.setOldWays(null);
    stand(0);
    for (let i = 0; i < 6; i++) stand(0);
    s.lines.length = 0;
    old.edge = 0;
    const way = { near: () => new Promise<boolean>((done) => (old.done = done)) };
    f.setOldWays({
      paths: { ...paths, take: () => null, dispose: () => undefined, edge: () => old.edge, ...way } as unknown as PathLayer, // prettier-ignore
      lines,
    });
    for (let x = 0; x < 1500; x += 100) stand(x);
    expect(s.lines).toEqual([]);
    old.done(true);
    way.near = () => Promise.resolve(true);
    await new Promise((r) => setTimeout(r));
    stand(1500);
    expect(s.lines).toEqual(['Laying the paths…']);
  });

  it('end with their world, and where others take their place', () => {
    const { f, old } = withOld(true);
    f.setOldWays(null);
    expect(old.disposed).toBe(1);
  });
});
