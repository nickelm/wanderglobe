/**
 * The layered ground (WP-2.35b, D-111): the floor, ceiling and wall queries over the terrain
 * outside its openings, a carved tunnel's bore and its open cuttings; the controller walking
 * through a sample tunnel on them; the chase camera's boom inside the bore.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { ReferenceController } from '../src/reference/controller';
import { ChaseCamera, MIN_PULL, PULL_INSET } from '../src/render/world/camera/chaseCamera';
import { WALKER_RIG } from '../src/reference/walker';
import { corridorAt, corridorSegments, CORRIDOR_SEGMENT_FIELDS } from '../src/world/edits/corridor';
import { GroundLayers, LayeredGround, NO_INTERIORS } from '../src/world/edits/ground';
import { archHeight, insideOpening } from '../src/world/edits/openings';
import { mouthCut, prepareMouth } from '../src/world/edits/mouth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import type { Alignments } from '../src/world/networks/alignments';
import {
  crownHeight,
  TUNNEL,
  tunnelDirection,
  tunnelFloor,
  tunnelFrame,
  tunnelInteriors,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import type { TunnelRecord } from '../src/world/networks/tunnels';
import { frame, R, sampleAlignments, STRAIGHT, WINDING } from './helpers/tunnelSample';
import type { SampleRoad } from './helpers/tunnelSample';
import { walkTunnel } from './helpers/tunnelWalk';

/** The terrain of a sample road: its ground under the corridor edits, as the one height function. */
function surfaceOf(al: Alignments, road: SampleRoad): (d: Readonly<Vec3d>) => number {
  const corridors = alignmentCorridors(al, null);
  const seg = corridorSegments(corridors);
  const ids: number[][] = corridors.map(() => []);
  for (let s = 0; s < seg.length / CORRIDOR_SEGMENT_FIELDS; s++)
    ids[seg[s * CORRIDOR_SEGMENT_FIELDS + 14]!]!.push(s);
  // The mouths' terraform (D-475) over the corridors, as applyTo composes them.
  const mouths = mouthTerraform(al).map((m) => prepareMouth(m, R));
  return (d) => {
    const [x, y] = frame.toPlane(d);
    let h = road.ground(x, y);
    for (const list of ids) {
      const e = corridorAt(seg, list, d, h, R);
      if (e) h += (e.target - h) * e.weight;
    }
    for (const m of mouths) h = mouthCut(m, d, h, R);
    return h;
  };
}

function sample(road: SampleRoad, inset = 0) {
  const al = sampleAlignments(road);
  const records = tunnelRecords(al);
  const t = records[0]!;
  const layers = new GroundLayers(R, tunnelInteriors(records, R));
  const surface = surfaceOf(al, road);
  return { al, t, layers, surface, ground: new LayeredGround(layers, surface, inset) };
}

/** The unit direction `u` m right of the bore's axis at arc length `s`. */
function across(t: TunnelRecord, s: number, u: number): Vec3d {
  const { r } = tunnelFrame(t, s);
  return tunnelPoint(t, s, R).addScaled(r, u).normalize();
}

describe('the layered ground: floor, ceiling and walls', () => {
  const { t, surface, ground } = sample(STRAIGHT);
  const mid = (t.portals[0] + t.portals[1]) / 2;
  const F = tunnelFloor(t, mid);
  const d = tunnelDirection(t, mid);

  it('is the terrain alone where nothing is under it', () => {
    const plain = new LayeredGround(new GroundLayers(R, NO_INTERIORS), surface);
    const g = surface(d);
    expect(plain.floor(d, g + 5)).toBeCloseTo(g, 9);
    expect(plain.floor(d, g - 1)).toBe(-Infinity);
    expect(plain.ceiling(d, g)).toBe(Infinity);
    expect(plain.wall(d, g, 1.8)).toBe(false);
  });

  it('gives the bore’s floor under the feet in the tunnel, the hill’s on the hill', () => {
    const g = surface(d);
    expect(g).toBeGreaterThan(F + crownHeight(t.halfWidth) + 10);
    expect(ground.floor(d, F)).toBeCloseTo(F, 6);
    expect(ground.floor(d, F + 1)).toBeCloseTo(F, 6);
    expect(ground.top(d)).toBeCloseTo(g, 6);
    expect(ground.floor(d, g + 0.1)).toBeCloseTo(g, 6);
    // Halfway up the rock between the crown and the hill there is no floor within a step.
    expect(ground.floor(d, (F + g) / 2 + 5, 0.35)).toBeCloseTo(F, 6);
  });

  it('roofs the bore with its profile, and the open hill with nothing', () => {
    expect(ground.ceiling(d, F)).toBeCloseTo(F + crownHeight(t.halfWidth), 6);
    const u = t.halfWidth - 0.5;
    expect(ground.ceiling(across(t, mid, u), F)).toBeCloseTo(
      F + archHeight(t.halfWidth, TUNNEL.spring, u),
      2,
    );
    expect(ground.ceiling(d, surface(d))).toBe(Infinity);
  });

  it('walls the bore at its half-width, less a body’s inset', () => {
    expect(ground.wall(across(t, mid, t.halfWidth - 0.2), F, 1.8)).toBe(false);
    expect(ground.wall(across(t, mid, t.halfWidth + 0.2), F, 1.8)).toBe(true);
    expect(ground.floor(across(t, mid, t.halfWidth + 0.2), F, 0.35)).toBe(-Infinity);
    const body = sample(STRAIGHT, 0.3).ground;
    expect(body.wall(across(t, mid, t.halfWidth - 0.2), F, 1.8)).toBe(true);
    expect(body.wall(across(t, mid, t.halfWidth - 0.4), F, 1.8)).toBe(false);
    // A body too tall for the bore's wall at its foot.
    expect(ground.wall(across(t, mid, t.halfWidth - 0.05), F, TUNNEL.spring + 0.8)).toBe(true);
  });

  it('drops the hill inside the mouth’s opening, so the floor there is the bore’s', () => {
    const s = t.portals[0] + 4;
    const dm = tunnelDirection(t, s);
    const g = surface(dm);
    const Fm = tunnelFloor(t, s);
    // The hill over the mouth lies inside the opening, between the floor and the arch.
    expect(g).toBeGreaterThan(Fm + 0.5);
    expect(g).toBeLessThan(Fm + crownHeight(t.halfWidth));
    expect(
      insideOpening(
        ground.layers.interiors.openings,
        [...Array(ground.layers.interiors.openings.count).keys()].find((i) =>
          insideOpening(ground.layers.interiors.openings, i, dm.clone().scale(R + g), R),
        ) ?? 0,
        dm.clone().scale(R + g),
        R,
      ),
    ).toBe(true);
    expect(ground.top(dm)).toBeCloseTo(Fm, 6);
    expect(ground.ceiling(dm, Fm)).toBeCloseTo(Fm + crownHeight(t.halfWidth), 6);
  });

  it('paves the open cutting to the sky; its banks are the ground beside it', () => {
    const ap = t.approaches[0]!;
    const q = 2;
    const dq = ap.points[q]!;
    const z = ap.floor[q]!;
    expect(ap.depth[q]! > 0 && ap.depth[q + 1]! > 0).toBe(true);
    expect(ground.floor(dq, z, 0.35)).toBeCloseTo(z + TUNNEL.pave, 6);
    expect(ground.ceiling(dq, z + TUNNEL.pave)).toBe(Infinity);
    // A meter past the formation's edge, where the walls' masonry stood, the carved bank is
    // the ground itself: a surface to stand on, open to the sky (D-456).
    const { r } = tunnelFrame(t, t.portals[0]);
    const atBank = dq
      .clone()
      .addScaled(r, (ap.halfWidth + 1) / R)
      .normalize();
    const bank = surface(atBank);
    expect(bank).toBeGreaterThan(z);
    expect(ground.floor(atBank, bank + 0.1)).toBeCloseTo(bank, 6);
    expect(ground.ceiling(atBank, bank)).toBe(Infinity);
  });
});

describe('the drawn ground dipping into a bore (D-265)', () => {
  const { al, t, layers, surface } = sample(STRAIGHT);
  const mid = (t.portals[0] + t.portals[1]) / 2;
  const F = tunnelFloor(t, mid);
  // The hill sags to 2 m over the floor for 20 m across the bore's middle.
  const sag = (d: Readonly<Vec3d>) => {
    const [x] = frame.toPlane(d);
    return Math.abs(x) < 10 ? F + 2 : surface(d);
  };
  const ground = new LayeredGround(layers, sag, 0.3);

  it('is neither floor nor ceiling inside the bore, and the ground beside it', () => {
    const d = tunnelDirection(t, mid);
    expect(ground.floor(d, F, 0.35)).toBeCloseTo(F, 6);
    // The arch over the body's inset from the axis.
    expect(ground.ceiling(d, F)).toBeCloseTo(F + archHeight(t.halfWidth, TUNNEL.spring, 0.3), 6);
    // Over the bore's crown the sagging ground is open air; beside the bore it is the ground.
    expect(ground.top(d)).toBeCloseTo(F, 6);
    expect(ground.top(across(t, mid, t.halfWidth + 3))).toBeCloseTo(F + 2, 6);
    expect(al.count).toBe(1);
  });

  it('lets a body walk the bore through it', () => {
    const body = new ReferenceController(R, {
      height: (d) => ground.top(d),
      layers: (d, feet, reach) => ground.at(d, feet, reach),
    });
    const walk = walkTunnel(body, t, R);
    expect(walk.through).toBe(true);
    expect(walk.maxFloorError).toBeLessThan(0.06);
  });
});

describe('the controller on the layered ground', () => {
  for (const [name, road] of [
    ['straight', STRAIGHT],
    ['winding and climbing', WINDING],
  ] as const) {
    it(`walks the ${name} sample tunnel end to end on its floor`, () => {
      const { t, layers, surface } = sample(road);
      const ground = new LayeredGround(layers, surface, 0.3);
      const body = new ReferenceController(R, {
        height: (d) => ground.top(d),
        layers: (d, feet, reach) => ground.at(d, feet, reach),
      });
      const walk = walkTunnel(body, t, R);
      expect(walk.through).toBe(true);
      expect(walk.entered).toBeLessThan(t.portals[0] + 1);
      expect(walk.left).toBeGreaterThanOrEqual(t.portals[1]);
      expect(walk.maxFloorError).toBeLessThan(0.06);
      expect(walk.minHeadroom).toBeGreaterThan(TUNNEL.spring);
    });
  }

  it('climbs over the hill instead, on the surface alone (before WP-2.35b)', () => {
    const { t, surface } = sample(STRAIGHT);
    const body = new ReferenceController(R, { height: (d) => surface(d) });
    const walk = walkTunnel(body, t, R, { maxSeconds: 200 });
    const crown = tunnelFloor(t, (t.portals[0] + t.portals[1]) / 2) + crownHeight(t.halfWidth);
    expect(walk.maxFloorError).toBeGreaterThan(crown - tunnelFloor(t, t.portals[0]));
  });

  it('stops a jump at the ceiling', () => {
    const { t, layers, surface } = sample(STRAIGHT);
    const ground = new LayeredGround(layers, surface, 0.3);
    const body = new ReferenceController(R, {
      height: (d) => ground.top(d),
      layers: (d, feet, reach) => ground.at(d, feet, reach),
    });
    body.tuning = { ...body.tuning, jumpHeight: 8 };
    const s = (t.portals[0] + t.portals[1]) / 2;
    const F = tunnelFloor(t, s);
    body.place(tunnelDirection(t, s), 0, F + 0.5);
    expect(body.height).toBeCloseTo(F, 6);
    body.input.jump = true;
    let top = F;
    for (let i = 0; i < 200; i++) {
      body.step(1 / 60);
      top = Math.max(top, body.height);
    }
    expect(top + body.tuning.bodyHeight).toBeLessThanOrEqual(F + crownHeight(t.halfWidth) + 1e-6);
    expect(body.onGround).toBe(true);
    expect(body.height).toBeCloseTo(F, 6);
  });
});

describe('a body under the ground (the spawn under the ground, 2026-12-06)', () => {
  /**
   * A body on the layered ground over a surface that is first provisional (the height service's
   * grid, before the tiles load) and then the drawn one, `rise` m higher: as the app's walker is
   * put down and then finds the finest facets under its feet.
   */
  function rising(road: SampleRoad, rise: number) {
    const { t, layers, surface } = sample(road);
    let lift = 0;
    const ground = new LayeredGround(layers, (d) => surface(d) + lift, 0.3);
    const body = new ReferenceController(R, {
      height: (d) => ground.top(d),
      layers: (d, feet, reach) => ground.at(d, feet, reach),
      above: (d, feet) => ground.above(d, feet),
    });
    return { t, surface, ground, body, arrive: () => (lift = rise) };
  }

  it('gives the lowest surface over the feet: the bore’s floor under the hill, the hill over it', () => {
    const { t, surface, ground } = rising(STRAIGHT, 0);
    const mid = (t.portals[0] + t.portals[1]) / 2;
    const d = tunnelDirection(t, mid);
    const F = tunnelFloor(t, mid);
    expect(ground.above(d, F - 3)).toBeCloseTo(F, 6);
    expect(ground.above(d, F + 1)).toBeCloseTo(surface(d), 6);
    expect(ground.above(d, surface(d) + 1)).toBeNull();
  });

  it('lifts a body the drawn ground rose past onto it, and lets it walk', () => {
    const { t, surface, body, arrive } = rising(STRAIGHT, 20);
    // On the open hillside beside the bore, well off the road.
    const d = across(t, (t.portals[0] + t.portals[1]) / 2, 60);
    body.place(d, 0);
    expect(body.height).toBeCloseTo(surface(d), 6);
    arrive();
    body.step(1 / 60);
    expect(body.lifts).toBe(1);
    expect(body.onGround).toBe(true);
    expect(body.height).toBeCloseTo(surface(body.spot) + 20, 6);
    body.input.forward = 1;
    for (let i = 0; i < 60; i++) body.step(1 / 60);
    expect(body.spot.distanceTo(d) * R).toBeGreaterThan(2);
    expect(body.height).toBeCloseTo(surface(body.spot) + 20, 3);
  });

  it('waits where the ground is not known yet, then stands on its top', () => {
    const { t, surface } = sample(STRAIGHT);
    let known = false;
    const ground = new LayeredGround(sample(STRAIGHT).layers, (d) => (known ? surface(d) : null));
    const body = new ReferenceController(R, {
      height: (d) => ground.top(d),
      layers: (d, feet, reach) => ground.at(d, feet, reach),
      above: (d, feet) => ground.above(d, feet),
    });
    // Over the bore: the top is the hill, not the bore's floor under it.
    const d = tunnelDirection(t, (t.portals[0] + t.portals[1]) / 2);
    body.place(d, 0);
    expect(body.onGround).toBe(false);
    body.input.forward = 1;
    for (let i = 0; i < 10; i++) body.step(1 / 60);
    expect(body.spot.distanceTo(d)).toBe(0);
    known = true;
    body.step(1 / 60);
    expect(body.onGround).toBe(true);
    expect(body.height).toBeCloseTo(surface(body.spot), 3);
    for (let i = 0; i < 60; i++) body.step(1 / 60);
    expect(body.spot.distanceTo(d) * R).toBeGreaterThan(2);
  });

  it('leaves a body in the bore on its floor when the hill over it rises', () => {
    const { t, body, arrive } = rising(STRAIGHT, 20);
    const s = (t.portals[0] + t.portals[1]) / 2;
    const F = tunnelFloor(t, s);
    body.place(tunnelDirection(t, s), 0, F + 0.5);
    expect(body.height).toBeCloseTo(F, 6);
    arrive();
    for (let i = 0; i < 30; i++) body.step(1 / 60);
    expect(body.lifts).toBe(0);
    expect(body.height).toBeCloseTo(F, 6);
  });

  it('leaves a body in the open cutting on its paving when the ground beside it rises', () => {
    const { t, body, arrive } = rising(STRAIGHT, 20);
    const ap = t.approaches[0]!;
    const z = ap.floor[2]! + TUNNEL.pave;
    body.place(ap.points[2]!, 0, z + 0.2);
    expect(body.height).toBeCloseTo(z, 6);
    arrive();
    for (let i = 0; i < 30; i++) body.step(1 / 60);
    expect(body.lifts).toBe(0);
    expect(body.height).toBeCloseTo(z, 6);
  });
});

describe('the chase camera in a bore', () => {
  const { t, layers, surface } = sample(STRAIGHT);
  const s = (t.portals[0] + t.portals[1]) / 2;
  const F = tunnelFloor(t, s);
  const camGround = new LayeredGround(layers, surface, PULL_INSET);
  const pose = (cam: ChaseCamera, lookPitch = 0) => {
    const { u, f } = tunnelFrame(t, s);
    cam.target.pos.copy(tunnelPoint(t, s, R, 1.62));
    cam.target.forward.copy(f);
    cam.target.up.copy(u);
    cam.target.velocity.set(0, 0, 0);
    cam.target.onGround = true;
    cam.lookPitch = lookPitch;
    cam.reset();
    cam.update(1 / 60);
  };

  it('keeps the eye inside the bore, under its arch and off its walls', () => {
    const cam = new ChaseCamera(R, WALKER_RIG);
    cam.groundAt = surface;
    cam.layersAt = (d, h) => camGround.at(d, h);
    for (const pitch of [0, -0.6, 0.6]) {
      for (const zoom of [1, 3]) {
        cam.zoom = zoom;
        pose(cam, pitch);
        const r = cam.eye.length();
        const d = cam.eye.clone().scale(1 / r);
        const h = r - R;
        expect(h).toBeGreaterThan(F);
        expect(h).toBeLessThan(F + crownHeight(t.halfWidth));
        expect(camGround.clear(cam.eye, 0)).toBe(true);
        expect(camGround.floor(d, h)).toBeCloseTo(tunnelFloor(t, s), 0);
      }
    }
    // Zoomed out, the arch and the length of the bore hold the boom, not the hill.
    cam.zoom = 3;
    pose(cam, -0.9);
    expect(cam.eye.distanceTo(cam.target.pos)).toBeGreaterThan(1);
  });

  it('collapses onto the walker on the surface alone (before WP-2.35b)', () => {
    const cam = new ChaseCamera(R, WALKER_RIG);
    cam.groundAt = surface;
    pose(cam);
    expect(cam.eye.distanceTo(cam.target.pos)).toBeCloseTo(MIN_PULL, 6);
  });
});
