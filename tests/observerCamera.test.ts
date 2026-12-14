import { describe, expect, it } from 'vitest';
import { CubeGrid } from '../src/core/cubeGrid';
import { latLonToDirection } from '../src/core/coords';
import { DEG, KM } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  OBSERVER_INSET,
  OBSERVER_MAX_FOV,
  OBSERVER_MAX_HEIGHT,
  OBSERVER_MIN_FOV,
  OBSERVER_MIN_HEIGHT,
  ObserverCamera,
} from '../src/render/world/camera/observerCamera';
import {
  headingTo,
  WONDER_VIEW_DISTANCE,
  wonderStations,
} from '../src/render/world/camera/observerStations';
import type { ObserverStation } from '../src/render/world/camera/observerStations';
import { localFrame } from '../src/render/world/infra/infraScene';
import { GroundLayers, LayeredGround } from '../src/world/edits/ground';
import { corridorAt, corridorSegments, CORRIDOR_SEGMENT_FIELDS } from '../src/world/edits/corridor';
import { alignmentCorridors } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import {
  crownHeight,
  tunnelDirection,
  tunnelFloor,
  tunnelFrame,
  tunnelInteriors,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import { buildWorld } from '../src/world/worldBuild';
import { DEFAULT_PLANET_PARAMS } from '../src/world/params';
import { frame, sampleAlignments, STRAIGHT } from './helpers/tunnelSample';
import type { SampleRoad } from './helpers/tunnelSample';

const R = DEFAULT_PLANET_PARAMS.radius;

function station(over: Partial<ObserverStation> = {}): ObserverStation {
  return {
    key: 's',
    label: 'S',
    kind: 'wonder',
    point: latLonToDirection(40 * DEG, 10 * DEG),
    facing: 0,
    height: 20,
    pitch: 0,
    ...over,
  };
}

describe('ObserverCamera', () => {
  it('stands at the station, its eye height above the ground', () => {
    const c = new ObserverCamera(R);
    const s = station();
    c.setStation(s);
    c.groundHeight = 150;
    c.update(0);
    expect(c.eye.length()).toBeCloseTo(R + 170, 6);
    expect(c.eye.clone().normalize().dot(s.point)).toBeCloseTo(1, 12);
    expect(c.lat).toBeCloseTo(40 * DEG, 9);
    expect(c.lon).toBeCloseTo(10 * DEG, 9);
    expect(c.altitude).toBe(170);
  });

  it('looks along its heading and pitch, with an orthonormal frame', () => {
    const c = new ObserverCamera(R);
    const s = station({ facing: 90 * DEG, pitch: -10 * DEG });
    c.setStation(s);
    const { east, north } = localFrame(s.point);
    expect(c.forward.dot(east)).toBeCloseTo(Math.cos(10 * DEG), 9);
    expect(c.forward.dot(north)).toBeCloseTo(0, 9);
    expect(c.forward.dot(s.point)).toBeCloseTo(-Math.sin(10 * DEG), 9);
    expect(c.forward.length()).toBeCloseTo(1, 12);
    expect(c.up.length()).toBeCloseTo(1, 12);
    expect(c.forward.dot(c.up)).toBeCloseTo(0, 12);
    // Up leans toward the radial direction, never past it.
    expect(c.up.dot(s.point)).toBeCloseTo(Math.cos(10 * DEG), 9);
    expect(c.tilt).toBeCloseTo(80 * DEG, 9);
  });

  it('turns the head as mouse-look and clamps the pitch', () => {
    const c = new ObserverCamera(R);
    c.setStation(station());
    c.drag(100, 0, 0.001); // drag right: turn right
    expect(c.heading).toBeCloseTo(0.1, 9);
    c.drag(0, 50, 0.001); // drag down: look down
    expect(c.pitch).toBeCloseTo(-0.05, 9);
    c.drag(0, -1e6, 0.001);
    expect(c.pitch).toBeLessThan(Math.PI / 2);
    c.tiltBy(1e6);
    expect(c.pitch).toBeGreaterThan(-Math.PI / 2);
  });

  it('zooms the field of view within binocular and wide limits', () => {
    const c = new ObserverCamera(R);
    c.setStation(station());
    c.zoom(-10);
    expect(c.fov).toBe(OBSERVER_MIN_FOV);
    c.zoomAt(100);
    expect(c.fov).toBe(OBSERVER_MAX_FOV);
    // A new station resets the zoom.
    c.setStation(station());
    expect(c.fov).toBeGreaterThan(OBSERVER_MIN_FOV);
    expect(c.fov).toBeLessThan(OBSERVER_MAX_FOV);
  });

  it('climbs from standing to the world ceiling, and no further', () => {
    const c = new ObserverCamera(R);
    c.setStation(station());
    c.input.climb = 1;
    for (let i = 0; i < 200; i++) c.update(0.1);
    expect(c.height).toBe(OBSERVER_MAX_HEIGHT);
    c.input.climb = -1;
    for (let i = 0; i < 200; i++) c.update(0.1);
    expect(c.height).toBe(OBSERVER_MIN_HEIGHT);
    expect(c.near).toBeGreaterThanOrEqual(0.1);
    expect(c.near).toBeLessThanOrEqual(1);
    // The far plane reaches the horizon even from the ceiling.
    c.height = 20 * KM;
    c.update(0);
    expect(c.far).toBeGreaterThan(Math.sqrt(2 * R * 20 * KM));
  });

  it('flies where it looks, and never closer than 2 m to the ground', () => {
    const c = new ObserverCamera(R);
    c.groundAt = () => 100;
    c.setStation(station({ height: 20 }));
    expect(c.altitude).toBe(120);
    // Looking 30° down and pushing forward: it descends along the view, then stops at the floor.
    c.pitch = -30 * DEG;
    c.input.forward = 1;
    c.update(0.1);
    expect(c.altitude).toBeCloseTo(120 - 8 * Math.sin(30 * DEG), 6); // 80 m/s for 0.1 s
    for (let i = 0; i < 50; i++) c.update(0.1);
    expect(c.altitude).toBe(100 + OBSERVER_MIN_HEIGHT);
    // Looking up climbs.
    c.pitch = 30 * DEG;
    c.update(0.1);
    expect(c.altitude).toBeGreaterThan(102);
  });

  it('keeps its altitude over falling ground and is lifted by rising ground', () => {
    const c = new ObserverCamera(R);
    let ground = 100;
    c.groundAt = () => ground;
    c.setStation(station({ height: 50 }));
    expect(c.altitude).toBe(150);
    ground = 20; // a valley: no terrain following
    c.update(0.1);
    expect(c.altitude).toBe(150);
    expect(c.height).toBe(130);
    ground = 400; // a ridge: lifted to the floor at once
    c.update(0.1);
    expect(c.altitude).toBe(400 + OBSERVER_MIN_HEIGHT);
  });

  it('applies a station eye height once the ground is known', () => {
    const c = new ObserverCamera(R);
    let ground: number | null = null;
    c.groundAt = () => ground;
    c.setStation(station({ height: 19 }));
    expect(c.altitude).toBe(19); // over sea level until the ground loads
    ground = 300;
    c.update(0.016);
    expect(c.altitude).toBe(319);
    ground = 310;
    c.update(0.016);
    expect(c.altitude).toBe(319); // only once
  });

  it('moves along its heading, as far as it likes', () => {
    const c = new ObserverCamera(R);
    const s = station({ facing: 0 });
    c.setStation(s);
    c.walk(1000, 0);
    const { north } = localFrame(s.point);
    expect(c.spot.clone().sub(s.point).dot(north) * R).toBeCloseTo(1000, 0);
    // No leash: 300 km out in small steps.
    for (let i = 0; i < 300; i++) c.walk(1 * KM, 0);
    const d = Math.acos(Math.min(1, c.spot.dot(s.point))) * R;
    expect(d).toBeGreaterThan(300 * KM - 100);
    expect(c.distanceFromStation).toBeCloseTo(d, 6);
  });
  it('flies straight on a great circle, not a rhumb line that spirals into a pole', () => {
    const c = new ObserverCamera(R);
    const s = station({ point: latLonToDirection(60 * DEG, 10 * DEG), facing: 45 * DEG });
    c.setStation(s);
    const { east, north } = localFrame(s.point);
    const v0 = east
      .clone()
      .scale(Math.sin(45 * DEG))
      .addScaled(north, Math.cos(45 * DEG));
    const plane = s.point.clone().cross(v0).normalize();
    // 1,200 km in 1 km steps: a rhumb line at 45° would leave the plane by hundreds of km.
    for (let i = 0; i < 1200; i++) c.walk(1 * KM, 0);
    expect(Math.abs(c.spot.dot(plane)) * R).toBeLessThan(50);
    expect(Math.acos(Math.min(1, c.spot.dot(s.point))) * R).toBeGreaterThan(1199 * KM);
  });
});

/** The terrain of the sample road: its ground under the corridor edits, as the one height function. */
function surfaceOf(al: Alignments, road: SampleRoad): (d: Readonly<Vec3d>) => number {
  const corridors = alignmentCorridors(al, null);
  const seg = corridorSegments(corridors);
  const ids: number[][] = corridors.map(() => []);
  for (let s = 0; s < seg.length / CORRIDOR_SEGMENT_FIELDS; s++)
    ids[seg[s * CORRIDOR_SEGMENT_FIELDS + 14]!]!.push(s);
  return (d) => {
    const [x, y] = frame.toPlane(d);
    let h = road.ground(x, y);
    for (const list of ids) {
      const e = corridorAt(seg, list, d, h, R);
      if (e) h += (e.target - h) * e.weight;
    }
    return h;
  };
}

describe('the observer on the layered ground (a bore, D-443)', () => {
  const al = sampleAlignments(STRAIGHT);
  const t = tunnelRecords(al)[0]!;
  const surface = surfaceOf(al, STRAIGHT);
  const ground = new LayeredGround(
    new GroundLayers(R, tunnelInteriors(tunnelRecords(al), R)),
    surface,
    OBSERVER_INSET,
  );
  const mid = (t.portals[0] + t.portals[1]) / 2;
  const F = tunnelFloor(t, mid);
  const crown = crownHeight(t.halfWidth);

  /** An observer over the bore's line, `over` m over its floor, `at` m along it, facing along it. */
  function flyer(at: number, over: number): ObserverCamera {
    const c = new ObserverCamera(R);
    c.groundAt = surface;
    c.layersAt = (d, h, reach) => ground.at(d, h, reach);
    c.aboveAt = (d, feet) => ground.above(d, feet);
    c.clearance = 0.2;
    c.placeAt(tunnelPoint(t, at, R, over), tunnelFrame(t, at).f, 45 * DEG);
    return c;
  }

  it('flies through the bore under the hill, not lifted onto it', () => {
    const c = flyer(t.portals[0] - 20, 3);
    c.manualSpeed = 20;
    c.input.forward = 1;
    const bore = t.portals[1] - t.portals[0];
    for (let i = 0; i < bore + 40; i++) {
      c.update(1 / 20); // one meter a frame
      // Never lifted onto the hill over the bore, never sunk under its floor.
      expect(c.altitude).toBeGreaterThan(F - 0.5);
      expect(c.altitude).toBeLessThan(F + crown + 0.5);
    }
    const along = Math.acos(Math.min(1, c.spot.dot(tunnelDirection(t, t.portals[0])))) * R;
    expect(along).toBeGreaterThan(bore + 10);
    expect(c.altitude).toBeCloseTo(F + 3, 4);
  });

  it('stops under the crown, and does not pop onto the hill over it', () => {
    const c = flyer(mid, 1);
    c.manualSpeed = 10;
    c.input.climb = 1;
    for (let i = 0; i < 60; i++) c.update(1 / 30);
    // The ground's own ceiling over the axis (the arch at the eye's inset off the wall).
    const ceiling = ground.ceiling(tunnelDirection(t, mid), F)!;
    expect(c.altitude).toBeCloseTo(ceiling - 0.2, 5);
    expect(c.groundHeight).toBeCloseTo(F, 6);
  });

  it('rests over the bore’s floor when it descends onto it', () => {
    const c = flyer(mid, crown - 1);
    c.manualSpeed = 10;
    c.input.climb = -1;
    for (let i = 0; i < 60; i++) c.update(1 / 30);
    expect(c.altitude).toBeCloseTo(F + 0.2, 5);
  });

  it('stops at a wall from inside the bore, and stays in it', () => {
    const c = flyer(mid, 3);
    c.manualSpeed = 5;
    c.input.right = 1;
    for (let i = 0; i < 80; i++) c.update(1 / 30);
    const { r } = tunnelFrame(t, mid);
    const lateral = Math.asin(Math.max(-1, Math.min(1, r.dot(c.spot)))) * R;
    expect(lateral).toBeLessThan(t.halfWidth);
    expect(lateral).toBeGreaterThan(t.halfWidth - 2);
    // Not lifted onto the hill the wall holds back.
    expect(c.altitude).toBeCloseTo(F + 3, 5);
  });

  it('lifts onto the hill when it flies into the rock above the crown, as ever', () => {
    const c = flyer(t.portals[0] - 20, crown + 2);
    c.manualSpeed = 20;
    c.input.forward = 1;
    for (let i = 0; i < 80; i++) c.update(1 / 20);
    expect(c.altitude).toBeGreaterThan(F + crown + 10);
    expect(c.altitude).toBeLessThan(F + 61);
  });
});

describe('observer stations', () => {
  const w = buildWorld({ ...DEFAULT_PLANET_PARAMS, seed: 7 }, { grid: new CubeGrid(64) });
  it('frames each chosen wonder from a clear side', () => {
    const f = w.graph.features;
    const ids = w.graph.wonders;
    const st = wonderStations(f, ids, R);
    expect(st.length).toBe(ids.length);
    for (const [k, s] of st.entries()) {
      const i = ids[k]!;
      const anchor = new Vec3d(f.anchor[3 * i]!, f.anchor[3 * i + 1]!, f.anchor[3 * i + 2]!);
      expect(s.kind).toBe('wonder');
      expect(s.label).toContain(f.names[i]!);
      const want = f.measure[i] === 10 ? 1500 : f.measure[i] === 9 ? 5000 : WONDER_VIEW_DISTANCE;
      expect(s.point.distanceTo(anchor) * R).toBeCloseTo(want, -1);
      expect(Math.abs(s.facing - headingTo(s.point, anchor))).toBeLessThan(1e-9);
      expect(s.pitch).toBeLessThan(0);
    }
    // Low ground to the east: the observer stands east of the wonder.
    if (ids.length) {
      const i = ids[0]!;
      const a = new Vec3d(f.anchor[3 * i]!, f.anchor[3 * i + 1]!, f.anchor[3 * i + 2]!);
      const { east } = localFrame(a);
      const heightAt = (d: Readonly<Vec3d>) => 2000 - d.clone().sub(a).dot(east) * R * 0.1;
      const s = wonderStations(f, [i], R, heightAt)[0]!;
      expect(s.point.clone().sub(a).dot(east)).toBeGreaterThan(0);
    }
  });
});
