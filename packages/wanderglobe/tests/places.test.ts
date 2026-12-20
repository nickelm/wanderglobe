/** The sightseeing places (`src/app/places.ts`): the registry, its poses and `?goto=`. */
import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { Vec3d } from '../src/core/vec3d';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { ObserverCamera } from '../src/render/world/camera/observerCamera';
import { headingTo } from '../src/render/world/camera/observerStations';
import { tunnelFloor, tunnelPoint, tunnelRecords } from '../src/world/networks/tunnels';
import {
  bridgeView,
  FOOT_VIEW,
  footBack,
  footView,
  nearestPlace,
  PLACE_KINDS,
  PLACE_SOURCES,
  placeRegistry,
  placesOf,
  PORTAL_VIEW,
  portalView,
  resolveGoto,
  viewPose,
} from '../src/dev/places';
import type { Place } from '../src/dev/places';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { buildWorld } from '../src/world/worldBuild';
import { R, sampleAlignments, STRAIGHT, WINDING } from './helpers/tunnelSample';
import { markPlan } from './helpers/pathSample';
import { alignedPoint, packAlignments } from '../src/world/networks/alignments';
import { CROSSING_FIELDS, pathLink } from '../src/world/networks/link';
import { bridgeRecords, fordRecords } from '../src/render/world/infra/bridgeRecords';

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

describe('footbridges and fords (WP-2.6 part F)', () => {
  // The sample path of the paths' tests: two footpaths over a wide stream (footbridges), one
  // over a narrow one (a ford) and a trail that wades with nothing.
  const PR = PLANET_RADIUS;
  const al = packAlignments(
    [
      pathLink({ ...markPlan('footpath', true), id: 1 }, PR),
      pathLink({ ...markPlan('footpath', false), id: 2 }, PR),
      pathLink({ ...markPlan('footpath', true), id: 3 }, PR),
      pathLink({ ...markPlan('trail', true), id: 4 }, PR),
    ],
    PR,
    { ms: 0, tiles: 0 },
  );
  const places = placeRegistry({ radius: PR, alignments: al, graph: null });

  it('lists every footbridge and ford once, in the record’s crossing order, apart from the bridges', () => {
    const feet = placesOf(places, 'footbridge');
    const fords = placesOf(places, 'ford');
    expect(feet).toHaveLength(2);
    expect(fords).toHaveLength(1);
    // A footbridge is no road's rope bridge.
    expect(placesOf(places, 'rope')).toHaveLength(0);
    // In the records' order, which is the crossings'.
    const recs = bridgeRecords(al).filter((r) => r.foot);
    expect(recs.map((r) => r.crossing)).toEqual(
      [...recs.map((r) => r.crossing)].sort((a, b) => a - b),
    );
    feet.forEach((p, i) => {
      const v = footView(al, recs[i]!.line, recs[i]!.crossing);
      expect(p.position.distanceTo(v.target.clone().normalize())).toBeLessThan(1e-12);
    });
    expect(
      fords[0]!.position.distanceTo(
        footView(al, fordRecords(al)[0]!.line, fordRecords(al)[0]!.crossing)
          .target.clone()
          .normalize(),
      ),
    ).toBeLessThan(1e-12);
    // The same record, the same list.
    const again = placeRegistry({ radius: PR, alignments: al, graph: null });
    expect(again.map((p) => p.label)).toEqual(places.map((p) => p.label));
    expect(feet.map((p) => p.label)).toEqual(['footbridge 0', 'footbridge 1']);
    expect(resolveGoto('footbridge:1', places)).toBe(feet[1]);
    expect(resolveGoto('ford', places)).toBe(fords[0]);
  });

  it('frames each from its path at walking height, looking along the crossing', () => {
    const crossings = [
      ...bridgeRecords(al)
        .filter((r) => r.foot)
        .map((r) => ({ line: r.line, c: r.crossing })),
      ...fordRecords(al).map((f) => ({ line: f.line, c: f.crossing })),
    ];
    const list = [...placesOf(places, 'footbridge'), ...placesOf(places, 'ford')];
    list.forEach((p, i) => {
      expectInFront(p, PR);
      const { line, c } = crossings[i]!;
      const k = al.crossingLink[c]!;
      const { eye, target, height } = footView(al, line, c);
      // The eye stands on the path's stored line (the painted chords), `footBack` m back
      // along it from the crossing's first point (more for a wider crossing; the sample
      // path runs nearly straight, so the chord measures it), at walking height over the
      // stored ground there.
      const first = line.points[0]!;
      const e = eye.clone().normalize();
      const o = al.offsets[k]!;
      let off = Infinity;
      let ground = NaN;
      for (let j = o; j + 1 < al.offsets[k + 1]!; j++) {
        const a = alignedPoint(al, k, j);
        const b = alignedPoint(al, k, j + 1);
        const ab = b.clone().sub(a);
        const t = Math.max(0, Math.min(1, e.clone().sub(a).dot(ab) / ab.dot(ab)));
        const d = a.clone().addScaled(ab, t).distanceTo(e) * PR;
        if (d < off) {
          off = d;
          ground = al.ground[j]! + (al.ground[j + 1]! - al.ground[j]!) * t;
        }
      }
      expect(off, p.label).toBeLessThan(0.01);
      expect(eye.length() - PR - ground).toBeCloseTo(height, 3);
      // Walking height, raised over the crossing's water where it stands above the eye's
      // ground, by at most `lift`.
      const o9 = c * CROSSING_FIELDS;
      const water = al.crossings[o9 + 7]! - al.crossings[o9 + 9]!;
      expect(height).toBeCloseTo(
        FOOT_VIEW.eye + Math.max(0, Math.min(FOOT_VIEW.lift, water - ground)),
        3,
      );
      expect(e.distanceTo(first) * PR).toBeGreaterThan(footBack(line) * 0.97);
      expect(e.distanceTo(first) * PR).toBeLessThan(footBack(line) + 1e-6);
      expect(footBack(line)).toBeCloseTo(FOOT_VIEW.back + FOOT_VIEW.share * line.span!, 9);
      expect(p.view.height).toBe(height);
      expect(Math.abs(p.view.pitch)).toBeLessThanOrEqual(FOOT_VIEW.pitch + 1e-12);
      // Looking along the crossing: the far end ahead, within a few degrees of the view.
      expect(
        turn(p.view.heading, headingTo(p.view.spot, line.points.at(-1)!)),
        p.label,
      ).toBeLessThan(5 * DEG);
      // The near end lies between the eye and the target.
      expect(e.distanceTo(first)).toBeLessThan(e.distanceTo(target.clone().normalize()));
      // A walk starts at the eye, facing the crossing.
      expect(p.walk.spot.distanceTo(p.view.spot)).toBeLessThan(1e-12);
    });
  });

  it('steps on straight where the path ends before the eye’s distance', () => {
    // The footbridge's path cut to start 2 stored points (20 m) before its crossing's run.
    const full = markPlan('footpath', true);
    const cut = 42;
    const x = full.crossings[0]!;
    const plan = {
      ...full,
      points: full.points.slice(cut * 3),
      s: full.s.slice(cut).map((v) => v - cut * 10),
      ground: full.ground.slice(cut),
      cls: full.cls.slice(cut),
      forced: full.forced.slice(cut),
      crossings: [
        {
          ...x,
          lo: x.lo - cut,
          hi: x.hi - cut,
          record: [x.record[0]! - cut * 10, ...x.record.slice(1)],
        },
      ],
    };
    const short = packAlignments([pathLink(plan, PR)], PR, { ms: 0, tiles: 0 });
    const [rec] = bridgeRecords(short).filter((r) => r.foot);
    const [place] = placesOf(
      placeRegistry({ radius: PR, alignments: short, graph: null }),
      'footbridge',
    );
    expect(rec && place).toBeTruthy();
    const { eye } = footView(short, rec!.line, rec!.crossing);
    const e = eye.clone().normalize();
    const first = rec!.line.points[0]!;
    const start = alignedPoint(short, 0, short.offsets[0]!);
    // Past the path's first point, still the full distance back, facing the crossing.
    expect(e.distanceTo(first) * PR).toBeGreaterThan(footBack(rec!.line) * 0.97);
    expect(e.distanceTo(first)).toBeGreaterThan(start.distanceTo(first));
    expectInFront(place!, PR);
  });

  it('holds none without a record', () => {
    const none = placeRegistry({ radius: PR, alignments: null, graph: null });
    expect(placesOf(none, 'footbridge')).toHaveLength(0);
    expect(placesOf(none, 'ford')).toHaveLength(0);
  });
});
