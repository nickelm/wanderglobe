import { describe, expect, it } from 'vitest';
import { DAY, DEG, HOUR } from '../src/core/units';
import { latLonToDirection } from '../src/core/coords';
import { EARTH_ORBIT, localSolarTime } from '../src/core/calendar';
import { placeRegistry, placesOf, resolveGoto } from '../src/dev/places';
import type { Summit } from '../src/world/geology/landformSites';
import {
  appendReviewPlace,
  camOf,
  clockTime,
  comparePackages,
  eyeOf,
  reviewEntriesFor,
  reviewEntryProblem,
  reviewIsStale,
  reviewLabel,
  reviewLine,
  reviewPose,
  reviewsElsewhere,
} from '../src/dev/reviewPlaces';
import type { ReviewEntry, ReviewFile } from '../src/dev/reviewPlaces';
import committed from '../src/dev/reviewPlaces.json';

const R = 500_000;
const entry = (over: Partial<ReviewEntry>): ReviewEntry => ({
  seed: '1983',
  package: 'WP-2.98a',
  date: '2026-12-16',
  name: 'a site',
  look: 'what to see',
  eye: { lat: 10, lon: 20, height: 1.7, heading: 90, pitch: -5 },
  ...over,
});

describe('review places (D-643)', () => {
  it('holds the committed file to its form', () => {
    const file = committed as ReviewFile;
    // Empty between packages: a package's entries go at its sign-off (D-643).
    expect(Array.isArray(file.places)).toBe(true);
    for (const e of file.places) expect(reviewEntryProblem(e), JSON.stringify(e)).toBe('');
  });

  it('orders packages as versions', () => {
    expect(comparePackages('WP-2.101a', 'WP-2.98a')).toBeGreaterThan(0);
    expect(comparePackages('WP-2.98b', 'WP-2.98a')).toBeGreaterThan(0);
    expect(comparePackages('WP-2.98', 'WP-2.98a')).toBeLessThan(0);
    expect(comparePackages('WP-3.1', 'WP-2.110')).toBeGreaterThan(0);
  });

  it("lists the world's seed's entries only, newest package first", () => {
    const file: ReviewFile = {
      places: [
        entry({ package: 'WP-2.97a', date: '2026-12-15', name: 'old' }),
        entry({ seed: '4', name: 'other world' }),
        entry({ name: 'first' }),
        entry({ name: 'second' }),
        entry({ package: 'WP-2.101a', name: 'newest' }),
      ],
    };
    expect(reviewEntriesFor(file, 1983).map((e) => e.name)).toEqual([
      'newest',
      'first',
      'second',
      'old',
    ]);
    expect(reviewEntriesFor(file, '4').map((e) => e.name)).toEqual(['other world']);
    expect(reviewEntriesFor(file, undefined)).toEqual([]);
  });

  it('keeps the places of the two sets of towns apart', () => {
    const file: ReviewFile = {
      places: [
        entry({ name: 'own' }),
        entry({ name: 'told', settled: 'given' }),
        entry({ name: 'land', settled: 'any' }),
      ],
    };
    expect(reviewEntriesFor(file, '1983').map((e) => e.name)).toEqual(['own', 'land']);
    expect(reviewEntriesFor(file, '1983', true).map((e) => e.name)).toEqual(['told', 'land']);
    expect([true, false].map((given) => reviewsElsewhere(file, '1983', given))).toEqual([1, 1]);
  });

  it('says which places an older history left behind', () => {
    const told = entry({ settled: 'given', history: 'nornir-10' });
    const undated = entry({ settled: 'given' });
    expect(reviewIsStale(told, 'nornir-10')).toBe(false);
    expect(reviewIsStale(told, 'nornir-11')).toBe(true);
    expect(reviewIsStale(undated, 'nornir-10')).toBe(true);
    // The land and the engine's own towns do not move with a history, and an unknown one says nothing.
    expect(reviewIsStale(entry({ settled: 'any' }), 'nornir-11')).toBe(false);
    expect(reviewIsStale(entry({}), 'nornir-11')).toBe(false);
    expect(reviewIsStale(told, undefined)).toBe(false);
    expect(reviewLine(told, 'nornir-10')).toBe('what to see');
    expect(reviewLine(told, 'nornir-11')).toMatch(/^Out of date: .*what to see$/);
    expect(reviewEntryProblem(told)).toBe('');
    expect(reviewEntryProblem(entry({ history: 'nornir-10' }))).not.toBe('');
    expect(reviewEntryProblem(entry({ settled: 'given', history: '10' }))).not.toBe('');
  });

  it('warns in the list of a place an older history left behind', () => {
    const file: ReviewFile = {
      places: [entry({ name: 'told', settled: 'given', history: 'nornir-10' })],
    };
    const line = (history: string) =>
      placesOf(
        placeRegistry({
          radius: R,
          seed: '1983',
          history,
          alignments: null,
          graph: {
            settlements: { given: new Int32Array(1), cells: [] },
            features: { count: 0, names: [] },
            wonders: [],
          } as unknown as Parameters<typeof placeRegistry>[0]['graph'],
          reviews: file,
        }),
        'review',
      ).map((p) => p.description);
    expect(line('nornir-10')).toEqual(['what to see']);
    expect(line('nornir-11')[0]).toMatch(/^Out of date/);
  });

  it('frames an eye over the ground and a fixed cam', () => {
    const eye = reviewPose(entry({}))!;
    expect(eye.spot.distanceTo(latLonToDirection(10 * DEG, 20 * DEG))).toBeLessThan(1e-12);
    expect(eye.heading).toBeCloseTo(90 * DEG, 12);
    expect(eye.pitch).toBeCloseTo(-5 * DEG, 12);
    expect(eye.height).toBe(1.7);
    expect(eye.altitude).toBeUndefined();
    const cam = reviewPose(entry({ eye: undefined, cam: '1.5,2.5,812.25,45,-3,50' }))!;
    expect(cam.altitude).toBe(812.25);
    expect(cam.heading).toBeCloseTo(45 * DEG, 12);
    // The helpers write what the poses read back.
    const d = latLonToDirection(26.322981 * DEG, -62.827785 * DEG);
    const e = eyeOf(d, -30 * DEG, 2 * DEG, 1.7);
    expect(e).toEqual({ lat: 26.322981, lon: -62.827785, height: 1.7, heading: 330, pitch: 2 });
    expect(camOf(1.5 * DEG, 2.5 * DEG, 812.25, 45 * DEG, -3 * DEG, 50 * DEG)).toBe(
      '1.500000,2.500000,812.25,45.00,-3.00,50.0',
    );
    expect(reviewEntryProblem(entry({ cam: '1,2' }))).not.toBe('');
    expect(reviewEntryProblem(entry({ look: '' }))).not.toBe('');
  });

  it('puts them in the registry under their label, and ?goto=review:n reaches them', () => {
    const summit: Summit = {
      name: 'Mount Test',
      at: latLonToDirection(5 * DEG, 5 * DEG),
      height: 4000,
      eye: latLonToDirection(5.1 * DEG, 5 * DEG),
      eyeGround: 1000,
      eyeHeight: 2,
      distance: 11_000,
      walk: latLonToDirection(5.05 * DEG, 5 * DEG),
    };
    const file: ReviewFile = {
      places: [
        entry({ name: 'on the ground' }),
        entry({ name: 'in a cutting', eye: undefined, cam: '10,20,300,0,0,50' }),
        entry({ name: 'the summit again', eye: undefined, place: 'summit' }),
        entry({ name: 'nothing there', eye: undefined, place: 'tunnel:3' }),
      ],
    };
    const places = placeRegistry({
      radius: R,
      seed: '1983',
      alignments: null,
      graph: null,
      summit,
      reviews: file,
    });
    const reviews = placesOf(places, 'review');
    // An entry naming a place this world lacks is left out.
    expect(reviews.map((p) => p.label)).toEqual([
      'Review: WP-2.98a — on the ground',
      'Review: WP-2.98a — in a cutting',
      'Review: WP-2.98a — the summit again',
    ]);
    expect(places[0]).toBe(reviews[0]);
    expect(reviews[0]!.view.altitude).toBeUndefined();
    expect(reviews[0]!.view.height).toBe(1.7);
    expect(reviews[1]!.view.altitude).toBe(300);
    const s = placesOf(places, 'summit')[0]!;
    expect(reviews[2]!.view).toEqual(s.view);
    expect(reviews[2]!.description).toBe('what to see');
    expect(resolveGoto('review:1', places)).toBe(reviews[1]);
    expect(resolveGoto('review', places)).toBe(reviews[0]);
    expect(resolveGoto('review place:2', places)).toBe(reviews[2]);
    expect(reviewLabel(file.places[0]!)).toBe('Review: WP-2.98a — on the ground');
    // Another world's seed lists none.
    expect(
      placesOf(
        placeRegistry({ radius: R, seed: 4, alignments: null, graph: null, reviews: file }),
        'review',
      ),
    ).toEqual([]);
  });

  it('sets the clock of an entry that names one, to a day and a local hour', () => {
    const cal = { startDay: 226, startTimeOfDay: 9 * HOUR };
    const lon = -79 * DEG;
    const t = clockTime({ day: 5, hour: 12.5 }, lon, EARTH_ORBIT, cal);
    expect(localSolarTime(t, lon, EARTH_ORBIT, cal) / HOUR).toBeCloseTo(12.5, 6);
    expect(Math.abs(t - 5 * DAY)).toBeLessThanOrEqual(DAY / 2);
    // Local midnight has passed when the world starts: the next one is taken.
    const first = clockTime({ day: 0, hour: 0 }, 0, EARTH_ORBIT, cal);
    expect(first).toBeCloseTo(15 * HOUR, 3);
    const file: ReviewFile = {
      places: [entry({ name: 'at low tide', clock: { day: 5, hour: 12.5 } }), entry({})],
    };
    const world = { radius: R, seed: '1983', alignments: null, graph: null, reviews: file };
    const places = placesOf(placeRegistry(world), 'review');
    expect(places.map((p) => p.view.clock)).toEqual([{ day: 5, hour: 12.5 }, undefined]);
    expect(reviewEntryProblem(entry({ clock: { day: 5, hour: 24 } }))).not.toBe('');
    expect(reviewEntryProblem(entry({ clock: { day: 5, hour: 12.5 } }))).toBe('');
  });

  it('adds or replaces an entry by seed, package and name', () => {
    const file: ReviewFile = { description: 'kept', places: [entry({ name: 'a' })] };
    const b = appendReviewPlace(file, entry({ name: 'b' }));
    expect(b.places.map((e) => e.name)).toEqual(['a', 'b']);
    const a2 = appendReviewPlace(b, entry({ name: 'a', look: 'new line' }));
    expect(a2.places.map((e) => e.look)).toEqual(['new line', 'what to see']);
    expect(a2.description).toBe('kept');
    expect(file.places.length).toBe(1);
  });
});
