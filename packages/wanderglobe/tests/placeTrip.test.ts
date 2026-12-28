/**
 * The way to a place that shows a trail up a peak (WP-2.124a, `dev/placeTrip.ts`): the trail is laid
 * first, the player sees that something is waited for, and the view takes the trail at the jump.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { PlaceTrip } from '../src/dev/placeTrip';
import { placeRegistry, placesOf, resolveGoto, TRAIL_VIEW, trailPlace } from '../src/dev/places';
import type { Place } from '../src/dev/places';
import type { ReviewFile } from '../src/dev/reviewPlaces';
import { TrailFollower } from '../src/render/trailFollower';
import type { TrailMap, TrailView } from '../src/render/trailFollower';
import { PLANET_RADIUS } from '../src/core/units';
import { peakTrails } from '../src/world/graph/peakTrails';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import type { LaidTrail, PeakTrailLayer } from '../src/world/walk';
import { at, R } from './madeWorld';

/** A trail that goes 1,000 m east at 10%, but for a stretch of three legs up a slope of 60%. */
function windingTrail(peak: number): LaidTrail {
  const places: [number, number, number][] = [];
  for (let x = 0; x < 500; x += 10) places.push([x, 0, x / 10]);
  for (let leg = 0; leg < 3; leg++)
    for (let x = 0; x < 60; x += 10)
      places.push([500 + (leg % 2 ? 60 - x : x), leg * 25, 50 + leg * 25 + x / 3]);
  for (let x = 560; x < 1000; x += 10) places.push([x, 75, 145 + (x - 560) / 10]);
  return {
    peak,
    under: 0,
    points: Float64Array.from(places.flatMap(([x, y]) => at(x, y)).flatMap((d) => [d.x, d.y, d.z])),
    heights: Float32Array.from(places.map((p) => p[2])),
  } as LaidTrail;
}

function stage() {
  const laid = new Map<number, LaidTrail>();
  const waiting = new Map<number, { resolve(t: LaidTrail | null): void; reject(e: Error): void }>();
  const layer = {
    pace: 0,
    laid: () => [...laid.values()],
    onLaid: () => () => {},
    near: () => [],
    restore: () => Promise.resolve(),
    dispose: () => waiting.forEach((w) => w.reject(new Error('over'))),
    peek: (k: number) => laid.get(k),
    trail: (k: number) =>
      laid.has(k)
        ? Promise.resolve(laid.get(k)!)
        : new Promise((resolve, reject) => waiting.set(k, { resolve, reject })),
  };
  const shown: number[] = [];
  const view: TrailView = {
    onFrame: null,
    addWalks: (lines) => shown.push(...lines.map((l) => l.peak)),
  };
  const map: TrailMap = { onFrame: null, selection: null, setTrails: () => {} };
  let follower: TrailFollower | null = new TrailFollower(
    view,
    map,
    layer as unknown as PeakTrailLayer,
    { radius: R, behindWalk: 0 },
  );
  const said: string[] = [];
  const went: Place[] = [];
  const trip = new PlaceTrip(
    () => follower,
    (line) => said.push(line),
  );
  return {
    said,
    went,
    shown,
    go: (p: Place) => trip.to(p, (q) => went.push(q)),
    leave: () => trip.cancel(),
    stand: (x: number) => view.onFrame!(at(x, 0).scale(R + 2)),
    lay: async (k: number, t: LaidTrail | null) => {
      if (t) laid.set(k, t);
      waiting.get(k)!.resolve(t);
      await vi.advanceTimersByTimeAsync(0);
    },
    fail: async (k: number) => {
      waiting.get(k)!.reject(new Error('no worker'));
      await vi.advanceTimersByTimeAsync(0);
    },
    close: async () => {
      follower!.dispose();
      follower = null;
      await vi.advanceTimersByTimeAsync(0);
    },
  };
}

const place = (peak?: number, kind: Place['kind'] = 'review') => {
  const spot = new Vec3d(0, 0, 1);
  const view = { spot, heading: 0, pitch: 0, height: 2 };
  const of = { kind, name: '', label: 'a place', description: '', position: spot, view };
  const trail = peak === undefined ? {} : { peak, trail: 'the trail up Mount Stust' };
  return { ...of, walk: { spot, heading: 0 }, ...trail } as Place;
};

describe('the way to a place', () => {
  afterEach(() => void vi.useRealTimers());

  it('waits for the trail it shows, says so until it is there, and shows it at the jump', async () => {
    vi.useFakeTimers();
    const s = stage();
    s.stand(0);
    const p = place(3);
    s.go(p);
    await vi.advanceTimersByTimeAsync(3100);
    expect(s.went).toEqual([]);
    expect(s.said).toEqual(Array(3).fill('Laying the trail up Mount Stust…'));
    await s.lay(3, windingTrail(3));
    expect(s.went).toEqual([p]);
    // 100 m on is no jump of the eye by itself, and still the trail comes with it.
    s.stand(100);
    expect(s.shown).toEqual([3]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(s.said).toHaveLength(3);
    // The second time it is there at once.
    s.go(p);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.went).toHaveLength(2);
    expect(s.said).toHaveLength(3);
  });

  it('goes at once where no trail is shown', () => {
    const s = stage();
    s.go(place());
    expect(s.went).toHaveLength(1);
    expect(s.said).toEqual([]);
  });

  it('goes all the same where the trail cannot be laid or there is none', async () => {
    vi.useFakeTimers();
    const s = stage();
    s.go(place(3));
    await s.fail(3);
    s.go(place(4));
    await s.lay(4, null);
    expect(s.went.map((p) => p.peak)).toEqual([3, 4]);
  });

  it('goes to the newest place asked for, and nowhere once the world is closed', async () => {
    vi.useFakeTimers();
    const s = stage();
    s.go(place(3));
    s.go(place(4));
    await s.lay(3, windingTrail(3));
    expect(s.went).toEqual([]);
    await s.lay(4, windingTrail(4));
    expect(s.went.map((p) => p.peak)).toEqual([4]);
    s.go(place(5));
    await s.close();
    expect(s.went).toHaveLength(1);
  });
});

describe('a wait for a trail', () => {
  afterEach(() => void vi.useRealTimers());

  it('ends when the player goes elsewhere, and says no more', async () => {
    vi.useFakeTimers();
    const s = stage();
    // The trails of earlier visits are read first.
    await vi.advanceTimersByTimeAsync(0);
    s.stand(0);
    s.go(place(3));
    s.leave();
    await vi.advanceTimersByTimeAsync(PlaceTrip.longest * 2);
    expect(s.said).toHaveLength(1);
    await s.lay(3, windingTrail(3));
    expect(s.went).toEqual([]);
    // The player stands where they went, looking on: the trail waits for the next cut.
    s.stand(100);
    expect(s.shown).toEqual([]);
  });

  it('brings no trail into the sight of a player who still waits for a newer place', async () => {
    vi.useFakeTimers();
    const s = stage();
    // The trails of earlier visits are read first.
    await vi.advanceTimersByTimeAsync(0);
    s.stand(0);
    s.go(place(3));
    s.go(place(4));
    await s.lay(3, windingTrail(3));
    s.stand(100);
    expect(s.shown).toEqual([]);
    await s.lay(4, windingTrail(4));
    s.stand(200);
    expect(s.shown).toEqual([3, 4]);
  });

  it('has an end: the player goes without the trail, once', async () => {
    vi.useFakeTimers();
    const s = stage();
    s.go(place(3));
    await vi.advanceTimersByTimeAsync(PlaceTrip.longest - 1);
    expect(s.went).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(s.went.map((p) => p.peak)).toEqual([3]);
    const said = s.said.length;
    await s.lay(3, windingTrail(3));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(s.went).toHaveLength(1);
    expect(s.said).toHaveLength(said);
  });
});

describe('the places that show a trail', () => {
  it('see a trail from the line, up its winding stretch, and start a walk at its foot', () => {
    const line = windingTrail(3);
    const p = trailPlace(place(3, 'trail'), line, R);
    const [foot, bends] = [at(0, 0), at(530, 40)];
    expect(p.walk.spot.distanceTo(foot) * R).toBeLessThan(1);
    expect(p.position.distanceTo(bends) * R).toBeLessThan(60);
    const off = p.view.spot.distanceTo(p.position) * R;
    expect(off).toBeGreaterThan(TRAIL_VIEW.from / 3);
    expect(off).toBeLessThan(TRAIL_VIEW.to);
    expect(p.view.pitch).toBeGreaterThan(0);
    // Any other place that shows a trail keeps its own view.
    const review = place(3);
    expect(trailPlace(review, line, R)).toBe(review);
  });

  it('are one per peak with a trail, and the review places that name one', () => {
    const { graph } = buildWorld(
      { ...DEFAULT_PLANET_PARAMS, seed: 1983 },
      { grid: new CubeGrid(128) },
    );
    const w = { radius: PLANET_RADIUS, seed: 1983, alignments: null, graph };
    expect(placesOf(placeRegistry(w), 'trail')).toEqual([]);
    peakTrails(graph, null, PLANET_RADIUS);
    const pairs = graph.peakTrails!;
    const name = graph.features.names[pairs.peak[1]!]!;
    const eye = { lat: 1, lon: 2, height: 2, heading: 3, pitch: 4 };
    const e = { seed: '1983', package: 'WP-2.124a', date: '2026-12-25', look: 'the trail', eye };
    const reviews: ReviewFile = {
      places: [
        { ...e, name: 'a', trail: name },
        { ...e, name: 'b', trail: 'Mount Nowhere' },
      ],
    };
    const places = placeRegistry({ ...w, reviews });
    const trails = placesOf(places, 'trail');
    expect(trails.map((p) => p.peak)).toEqual([...pairs.peak]);
    expect(trails[1]!.label).toBe(`The trail up ${name}`);
    expect(resolveGoto('peak trail:1', places)).toBe(trails[1]);
    expect(resolveGoto(name, places)!.kind).not.toBe('trail');
    expect(placesOf(places, 'review').map((p) => p.peak)).toEqual([pairs.peak[1], undefined]);
  });
});
