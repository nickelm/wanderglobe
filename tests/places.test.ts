/** The sightseeing places (`src/app/places.ts`): the registry, its poses and `?goto=`. */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { ObserverCamera } from '../src/render/world/camera/observerCamera';
import { headingTo } from '../src/render/world/camera/observerStations';
import { tunnelFloor, tunnelPoint, tunnelRecords } from '../src/render/world/infra/tunnelRecords';
import {
  bridgeView,
  nearestPlace,
  PLACE_KINDS,
  PLACE_SOURCES,
  placeRegistry,
  placesOf,
  PORTAL_VIEW,
  portalView,
  resolveGoto,
  viewPose,
} from '../src/app/places';
import type { Place } from '../src/app/places';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { R, sampleAlignments, STRAIGHT, WINDING } from './helpers/tunnelSample';

/** The angle (rad) between two compass headings. */
const turn = (a: number, b: number) => Math.abs(((a - b + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);

/** Every place faces itself: its view and its walk look at it, from a little way off. */
function expectInFront(p: Place, radius: number) {
  const d = p.view.spot.distanceTo(p.position) * radius;
  expect(d, p.label).toBeGreaterThan(5);
  expect(turn(p.view.heading, headingTo(p.view.spot, p.position)), p.label).toBeLessThan(15 * DEG);
  expect(p.view.pitch, p.label).toBeLessThan(0.4);
  expect(p.view.pitch, p.label).toBeGreaterThan(-0.7);
  expect(p.view.height, p.label).toBeGreaterThan(0);
  // A walk starts nearer than the view (or as near), facing the place or along the road to it.
  if (p.walk.spot.distanceTo(p.position) * radius > 1)
    expect(turn(p.walk.heading, headingTo(p.walk.spot, p.position)), p.label).toBeLessThan(
      35 * DEG,
    );
}

describe('the registry on seed 1983', () => {
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 1983 }, { grid: new CubeGrid(128) });
  // The roads' structures need the world's alignments, which take minutes to build: a sample
  // road through a hill stands in for them (tools/alignment.preview.ts measures a world's).
  const places = placeRegistry({
    radius: PLANET_RADIUS,
    alignments: sampleAlignments(WINDING),
    graph: w.graph,
  });

  it('holds tunnel portals, wonders, named features, cities and towns, each in front of its place', () => {
    const kinds = new Set(places.map((p) => p.kind));
    for (const k of ['tunnel', 'wonder', 'feature', 'city', 'town'] as const)
      expect(kinds, k).toContain(k);
    // Kinds come in PLACE_SOURCES order.
    const order = places.map((p) => PLACE_KINDS.indexOf(p.kind));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(PLACE_SOURCES.map((s) => s.kind)).toEqual([...PLACE_KINDS]);
    for (const p of places) {
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.description.length).toBeGreaterThan(0);
      expectInFront(p, PLANET_RADIUS);
    }
    // Named places keep their names; cities have them all.
    for (const p of placesOf(places, 'city')) expect(p.name).not.toBe('');
    expect(placesOf(places, 'wonder').length).toBe(w.graph.wonders.length);
  });

  it('frames cities from outside their streets', () => {
    for (const p of placesOf(places, 'city')) {
      const d = p.view.spot.distanceTo(p.position) * PLANET_RADIUS;
      expect(d).toBeGreaterThan(1000);
      expect(p.walk.spot.distanceTo(p.position)).toBeLessThan(
        p.view.spot.distanceTo(p.position) + 1e-9,
      );
    }
  });

  it('resolves ?goto= by kind and number, by index and by name', () => {
    const towns = placesOf(places, 'town');
    expect(resolveGoto('town:1', places)).toBe(towns[1]);
    expect(resolveGoto('town', places)).toBe(towns[0]);
    expect(resolveGoto('tunnel portal:1', places)).toBe(placesOf(places, 'tunnel')[1]);
    expect(resolveGoto('5', places)).toBe(places[5]);
    const city = placesOf(places, 'city')[0]!;
    expect(resolveGoto(city.name.toUpperCase(), places)).toBe(city);
    expect(resolveGoto(city.name.slice(0, 4), places)?.name.slice(0, 4)).toBe(
      city.name.slice(0, 4),
    );
    expect(resolveGoto('no such place anywhere', places)).toBeNull();
    expect(resolveGoto(null, places)).toBeNull();
    // The nearest of a list to a place is that place.
    expect(nearestPlace(towns, towns[2]!.position)).toBe(2);
    expect(nearestPlace([], city.position)).toBe(-1);
  });
});

describe('place poses', () => {
  it('put the free camera at the eye, looking at the target', () => {
    const ob = new ObserverCamera(R);
    const eye = new Vec3d(0.3, 0.5, 0.8).normalize().scale(R + 812);
    const up = eye.clone().normalize();
    const east = new Vec3d(0, 1, 0).cross(up).normalize();
    for (const [dx, dz] of [
      [60, -6],
      [-300, 40],
      [5, -2],
    ] as const) {
      const target = eye.clone().addScaled(east, dx).addScaled(up, dz);
      ob.setPose(viewPose(eye, target, R, 50 * DEG));
      expect(ob.eye.distanceTo(eye)).toBeLessThan(0.01);
      const want = target.clone().sub(eye).normalize();
      expect(ob.forward.dot(want)).toBeGreaterThan(0.99999);
    }
  });

  it('frame a portal from the road, in front of the face and looking into the mouth', () => {
    for (const road of [STRAIGHT, WINDING]) {
      const al = sampleAlignments(road);
      const t = tunnelRecords(al)[0]!;
      for (const end of [0, 1] as const) {
        const { eye, target } = portalView(al, t, end);
        const face = t.portals[end];
        expect(target.distanceTo(tunnelPoint(t, face, R, PORTAL_VIEW.aim))).toBeLessThan(1e-6);
        const d = eye.distanceTo(tunnelPoint(t, face, R, PORTAL_VIEW.height));
        expect(d).toBeGreaterThan(PORTAL_VIEW.least * 0.8);
        expect(d).toBeLessThan(PORTAL_VIEW.back + 1);
        const other = tunnelPoint(t, t.portals[1 - end]!, R);
        expect(eye.distanceTo(other)).toBeGreaterThan(target.distanceTo(other));
        if (road === STRAIGHT)
          expect(eye.length() - R - tunnelFloor(t, face)).toBeCloseTo(PORTAL_VIEW.height, 1);
      }
    }
  });

  it('see a bridge from the side, further for a longer span', () => {
    const al = sampleAlignments(STRAIGHT);
    const t = tunnelRecords(al)[0]!;
    const line = {
      points: t.points,
      deck: t.design,
      ground: t.design,
      width: 14,
      style: 'stone' as const,
    };
    const rec = (span: number) =>
      ({ line, span, length: span, kind: 1, crossing: 0, site: -1, name: '' }) as never;
    const near = bridgeView(rec(40), R);
    const far = bridgeView(rec(500), R);
    expect(near.eye.distanceTo(near.target)).toBeGreaterThan(55);
    expect(far.eye.distanceTo(far.target)).toBeGreaterThan(near.eye.distanceTo(near.target) * 5);
    const along = t.points.at(-1)!.clone().sub(t.points[0]!).normalize();
    const look = far.target.clone().sub(far.eye).normalize();
    expect(Math.abs(look.dot(along))).toBeLessThan(0.1);
  });
});
