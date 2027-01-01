/**
 * The trails up the peaks as the player goes about (WP-2.124a, `render/trailFollower.ts`): asked for
 * where the player picks or stands, shown on the map at once and in the view at a cut alone.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { buildTrailOverlays, PEAK_TRAIL_STYLE } from '../src/render/map/infra/pathModel';
import { TrailFollower } from '../src/render/trailFollower';
import type { TrailMap, TrailView } from '../src/render/trailFollower';
import type { LaidTrail, PeakTrailLayer } from '../src/world/walk';
import { at, R } from './madeWorld';

const trail = (peak: number, under = 0) => ({ peak, under }) as LaidTrail;

function stage(
  workers = 1,
  stored: LaidTrail[] = [],
  more: Partial<ConstructorParameters<typeof TrailFollower>[3]> = {},
) {
  const asked: Vec3d[] = [];
  const laid: LaidTrail[] = [];
  const told: ((t: LaidTrail) => void)[] = [];
  let over = false;
  const layer = {
    pace: 0,
    laid: () => [...laid],
    onLaid: (f: (t: LaidTrail) => void) => told.push(f),
    near: (d: Vec3d) => asked.push(d),
    restore: () => Promise.resolve().then(() => void laid.push(...stored)),
    dispose: () => void (over = true),
  };
  const cuts: number[][] = [];
  const view: TrailView = {
    onFrame: null,
    addWalks: (lines) => cuts.push(lines.map((l) => l.peak)),
  };
  let onMap: number[] = [];
  const map = {
    onFrame: null as TrailMap['onFrame'],
    selection: null as Vec3d | null,
    setTrails: (t: readonly LaidTrail[]) => void (onMap = t.map((l) => l.peak)),
  };
  const f = new TrailFollower(view, map, layer as unknown as PeakTrailLayer, {
    radius: R,
    behindWalk: workers,
    ...more,
  });
  return {
    f,
    layer,
    asked,
    cuts,
    map,
    view,
    onMap: () => onMap,
    over: () => over,
    lay: (t: LaidTrail) => {
      laid.push(t);
      for (const tell of told) tell(t);
    },
    /** A frame of the view `x` m east, `up` m over the ground. */
    stand: (x: number, up = 2) => view.onFrame!(at(x, 0).scale(R + up)),
    look: () => map.onFrame!(),
  };
}

describe('the trails as the player goes about', () => {
  it('come into the view when the map closes or the eye jumps, never while the player looks', () => {
    const s = stage();
    s.lay(trail(1));
    s.stand(0);
    expect(s.cuts).toEqual([[1]]);
    s.lay(trail(2));
    for (let x = 0; x < 5000; x += 100) s.stand(x);
    expect(s.cuts).toHaveLength(1);
    expect(s.onMap()).toEqual([1, 2]);
    s.look();
    s.stand(5000);
    expect(s.cuts).toEqual([[1], [2]]);
    // A jump to another place; and a cut with nothing new brings nothing.
    s.lay(trail(3));
    s.stand(9000);
    s.look();
    s.stand(9000);
    expect(s.cuts).toEqual([[1], [2], [3]]);
  });

  it('of earlier visits are there once read, where frames were drawn before', async () => {
    const s = stage(1, [trail(7)]);
    // The visit starts in the walk: the first frame comes before the store has answered.
    s.stand(0);
    expect(s.cuts).toEqual([]);
    await s.f.ready;
    s.stand(1);
    expect(s.cuts).toEqual([[7]]);
    s.lay(trail(8));
    s.stand(2);
    expect(s.cuts).toHaveLength(1);
  });

  it('leave out one that ends far under its peak, on the map too', () => {
    const s = stage();
    s.lay(trail(1, 299));
    s.lay(trail(2, 301));
    s.stand(0);
    expect(s.cuts).toEqual([[1]]);
    expect(s.onMap()).toEqual([1]);
  });

  it('are asked for where the player picks, arrives and has walked on to', () => {
    const s = stage();
    s.look();
    expect(s.asked).toHaveLength(0);
    s.map.selection = at(8000, 0);
    s.look();
    s.look();
    expect(s.asked).toHaveLength(1);
    s.stand(8000);
    expect(s.asked).toHaveLength(2);
    for (let x = 8000; x <= 10_100; x += 50) s.stand(x);
    expect(s.asked).toHaveLength(3);
    // From orbit no place is near.
    s.stand(30_000, 50_000);
    expect(s.asked).toHaveLength(3);
  });

  it('are laid behind the walk by the profile’s workers, and while the map is open by one', () => {
    const phone = stage(0);
    phone.stand(0);
    expect(phone.layer.pace).toBe(0);
    phone.look();
    expect(phone.layer.pace).toBe(1);
    phone.stand(0);
    expect(phone.layer.pace).toBe(0);
    const computer = stage(1);
    computer.stand(0);
    expect(computer.layer.pace).toBe(1);
  });

  it('wait under a cover for the ground a body stands on, and nothing is laid behind it', () => {
    let now = 0;
    const stands = { yes: false };
    const covers: (string | null)[] = [];
    const s = stage(2, [], {
      now: () => now,
      cover: (line) => covers.push(line),
    });
    Object.assign(s.view, { cameraMode: 'chase', standsAt: () => stands.yes });
    s.stand(0);
    expect(covers).toEqual(['Laying the ground…']);
    expect(s.view.hurry).toBe(true);
    expect(s.layer.pace).toBe(0);
    for (let i = 0; i < 20; i++) s.stand(0);
    expect(covers).toHaveLength(1);
    stands.yes = true;
    s.stand(0);
    expect(covers).toEqual(['Laying the ground…', null]);
    expect(s.view.hurry).toBe(false);
    s.stand(0);
    expect(s.layer.pace).toBe(2);
    // Ground refined later, as the player walks, brings no cover back.
    stands.yes = false;
    for (let x = 0; x < 3000; x += 100) s.stand(x);
    expect(covers).toHaveLength(2);
    // Ground that never comes does not hold the player for good.
    s.stand(9000);
    expect(covers).toHaveLength(3);
    now += 46_000;
    for (let i = 0; i < 6; i++) s.stand(9000);
    expect(covers.at(-1)).toBeNull();
    // A free camera waits for no ground.
    Object.assign(s.view, { cameraMode: 'free' });
    s.stand(20_000);
    expect(covers).toHaveLength(4);
  });

  it('wait without a limit while the fine ground compiles, then as long as for any ground', () => {
    let now = 0;
    const view = { stands: false, compiling: true };
    const covers: (string | null)[] = [];
    const s = stage(2, [], { now: () => now, cover: (line) => covers.push(line) });
    Object.assign(s.view, { cameraMode: 'chase', standsAt: () => view.stands });
    Object.defineProperty(s.view, 'groundCompiling', { get: () => view.compiling });
    s.stand(0);
    // Ten minutes of compiling: far over the ground's patience, and the cover stays.
    for (let i = 0; i < 60; i++) {
      now += 10_000;
      s.stand(0);
    }
    expect(covers.slice(0, 2)).toEqual([
      'Laying the ground…',
      'Preparing the ground for this machine…',
    ]);
    // The time it has taken, since a compilation tells nothing else.
    expect(covers.at(-1)).toMatch(/^Preparing the ground for this machine… 9:\d\d$/);
    expect(s.view.hurry).toBe(true);
    // Compiled: the ground has its usual time from then on.
    view.compiling = false;
    now += 40_000;
    s.stand(0);
    expect(covers.at(-1)).toBe('Laying the ground…');
    view.stands = true;
    s.stand(0);
    expect(covers.at(-1)).toBeNull();
    expect(s.view.hurry).toBe(false);
    // A free camera waits for no kernel: nobody stands on that ground.
    view.compiling = true;
    view.stands = false;
    Object.assign(s.view, { cameraMode: 'free' });
    const before = covers.length;
    for (let i = 0; i < 8; i++) s.stand(20_000);
    expect(covers.slice(before).some((c) => c?.startsWith('Preparing'))).toBe(false);
  });

  it('let the ground go first in a flight, and are asked for again where it has got to', async () => {
    let now = 0;
    const asked: number[] = [];
    const taken: number[] = [];
    let lay = () => {};
    const paths = {
      done: 0,
      busy: true,
      yields: false,
      pace: 0,
      seen: { waits: [], takeovers: [] },
      center: () => {},
      edge: () => 0,
      near: (d: Vec3d) => {
        asked.push(Math.round(d.distanceTo(at(0, 0)) * R));
        return new Promise<boolean>((r) => (lay = () => r(true)));
      },
      take: (d: Vec3d) => {
        taken.push(Math.round(d.distanceTo(at(0, 0)) * R));
        return { count: 1 };
      },
      laidSince: () => ({}),
      unlaid: () => [],
      seal: () => {},
      dispose: () => {},
    };
    const s = stage(1, [], { now: () => now, paths: paths as never });
    Object.assign(s.layer, { progress: { blocked: 0 }, roadsLaid: () => {} });
    Object.assign(s.view, { cameraMode: 'free' });
    await s.f.ready;
    s.stand(0);
    // At a cut there is a cover, and nothing goes before them.
    expect(paths.yields).toBe(false);
    lay();
    await new Promise((r) => setTimeout(r, 0));
    for (let i = 0; i < 6; i++) s.stand(0);
    for (let x = 0; x <= 3000; x += 1000) s.stand(x);
    expect(paths.yields).toBe(true);
    const before = asked.length;
    now += 21_000;
    s.stand(4000);
    s.stand(4500);
    expect(asked).toHaveLength(before + 1);
    expect(asked.at(-1)).toBe(4500);
    lay();
    await new Promise((r) => setTimeout(r, 0));
    s.stand(4500);
    expect(taken.at(-1)).toBe(4500);
    // While the page draws something else, nothing is laid; the map's next frame goes on.
    paths.pace = 3;
    s.f.rest();
    expect([paths.pace, paths.yields, s.layer.pace]).toEqual([0, true, 0]);
    s.look();
    expect([paths.pace, paths.yields]).toEqual([1, false]);
    // On the map the tiles take turns with the frames: two light ones between their calls.
    const spare = () => (paths as unknown as { spare(): boolean }).spare();
    const frames = (...ms: number[]) => {
      for (const t of ms) {
        now += t;
        s.look();
      }
    };
    expect(spare()).toBe(false);
    frames(16, 90, 16);
    expect(spare()).toBe(false);
    frames(16);
    expect([spare(), spare()]).toEqual([true, false]);
    frames(30, 30);
    expect(spare()).toBe(true);
    // The walk has its own say (`hold`).
    s.stand(4500);
    expect([spare(), spare()]).toEqual([true, true]);
  });

  it('end with their world', () => {
    const s = stage();
    s.lay(trail(1));
    s.f.dispose();
    expect(s.over()).toBe(true);
    expect(s.onMap()).toEqual([]);
    expect(s.view.onFrame).toBeNull();
    expect(s.map.onFrame).toBeNull();
  });

  it('are drawn on the map as footpaths', () => {
    const points = Float64Array.from(
      Array.from({ length: 50 }, (_, i) => at(i * 100, 0)).flatMap((d) => [d.x, d.y, d.z]),
    );
    const heights = Float32Array.from({ length: 50 }, (_, i) => 1000 + 10 * i);
    const { lines } = buildTrailOverlays(
      [
        { points, heights },
        { points: points.slice(0, 3), heights },
      ],
      R,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]!.bands).toEqual(['region']);
    // A casing keeps it legible on dark rock.
    expect(lines[0]!.style).toBe(PEAK_TRAIL_STYLE);
    expect(PEAK_TRAIL_STYLE.casing).toBeGreaterThan(0);
    expect([...lines[0]!.points.slice(0, 3)]).toEqual([...points.slice(0, 3)]);
    // It lies at the trail's own heights all along, 100 m to the point.
    const on = [...lines[0]!.heights!];
    expect(on).toHaveLength(lines[0]!.points.length / 3);
    expect(on.length).toBeGreaterThan(12);
    expect(on[0]).toBe(1000);
    expect(on.at(-1)).toBe(1490);
    on.forEach((h, i) => expect(Math.abs(h - 1000 - (490 * i) / (on.length - 1))).toBeLessThan(6));
  });
});
