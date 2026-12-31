/**
 * The proving page's cameras (WP-2.121): F9 detaches the free camera from the chase camera's
 * view and brings it back, with no jump of the view at either end and the character where it
 * stood (WP-2.22's criterion); T brings the character to the camera.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import type { Action } from '../src/app/input/actions';
import type { Intent } from '../src/app/input/inputManager';
import { GLIDE_SECONDS } from '../src/app/freeCamera';
import { PROVING_RIG, ProvingCameras } from '../src/app/proving/cameras';
import { ProvingPlayer } from '../src/app/proving/player';
import { ProvingGround } from '../src/game/proving';

const DT = 1 / 60;
const RPP = 0.002;

const intent = (over: Partial<Intent> = {}, pressed: Action[] = []): Intent => ({
  forward: 0,
  sidestep: 0,
  turn: 0,
  ascend: false,
  fast: false,
  descend: false,
  run: true,
  autorun: false,
  orbit: { dx: 0, dy: 0 },
  look: { dx: 0, dy: 0 },
  zoom: 0,
  clicks: [],
  pressed: new Set(pressed),
  binds: [],
  ...over,
});

function setup() {
  const ground = new ProvingGround();
  const player = new ProvingPlayer(ground);
  const cameras = new ProvingCameras(ground, { ...PROVING_RIG });
  player.place(0, -10, 0.4);
  const c = player.controller;
  /** One page frame: the character on its controls (none while detached), then the cameras. */
  const frame = (i: Intent = intent(), forward = 0) => {
    c.input.forward = cameras.detached ? 0 : forward;
    player.advance(DT);
    player.pose(cameras.chase.target);
    cameras.chase.update(DT);
    return cameras.frame(i, RPP, DT);
  };
  // The character walks a little, the chase camera settles behind it, and it stops.
  for (let k = 0; k < 60; k++) frame(intent(), 1);
  for (let k = 0; k < 60; k++) frame();
  return { ground, player, cameras, frame };
}

describe('the proving page’s free camera', () => {
  it('detaches from the chase camera’s view and returns to it without a jump', () => {
    const { player, cameras, frame } = setup();
    const c = player.controller;
    const spot = c.spot.clone();
    const heading = c.heading;
    const before = cameras.view;
    const eye0 = before.eye.clone();
    const fwd0 = before.forward.clone();
    const fov0 = before.fov;

    cameras.toggle();
    expect(cameras.mode).toBe('free');
    const v = cameras.view;
    expect(v.eye.distanceTo(eye0)).toBeLessThan(1e-6);
    expect(v.forward.dot(fwd0)).toBeGreaterThan(1 - 1e-9);
    expect(v.fov).toBeCloseTo(fov0, 9);

    // Flying off for two seconds, looking round; the character stays put.
    for (let k = 0; k < 120; k++) frame(intent({ forward: 1, look: { dx: 3, dy: -1 } }));
    expect(cameras.view.eye.distanceTo(eye0)).toBeGreaterThan(10);
    expect(c.spot.distanceTo(spot)).toBe(0);
    expect(c.heading).toBe(heading);

    // F9 again: the glide back moves the view smoothly and ends on the chase camera's.
    cameras.toggle();
    expect(cameras.mode).toBe('returning');
    let prev = cameras.view.eye.clone();
    let largest = 0;
    let frames = 0;
    while (cameras.detached) {
      frame();
      const e = cameras.view.eye;
      largest = Math.max(largest, e.distanceTo(prev));
      prev = e.clone();
      expect(++frames).toBeLessThan(200);
    }
    expect(frames).toBeLessThanOrEqual(Math.ceil(GLIDE_SECONDS / DT) + 1);
    // The way back is about 20 m over 36 frames; eased, no frame's step reaches 1 m.
    expect(largest).toBeLessThan(1);
    const back = cameras.view;
    expect(back.eye.distanceTo(eye0)).toBeLessThan(1e-6);
    expect(back.forward.dot(fwd0)).toBeGreaterThan(1 - 1e-9);
    expect(c.spot.distanceTo(spot)).toBe(0);
    expect(c.heading).toBe(heading);
    // The next frame draws from the chase camera where the glide left it.
    frame();
    expect(cameras.view.eye.distanceTo(eye0)).toBeLessThan(1e-6);
  });

  it('brings the character to the ground under the camera on T, and glides back behind it', () => {
    const { ground, player, cameras, frame } = setup();
    cameras.toggle();
    for (let k = 0; k < 60; k++) frame(intent({ forward: 1 }));
    const ev = frame(intent({}, ['teleport']));
    expect(ev.teleport).not.toBe(null);
    const here = ground.local(cameras.observer.spot);
    expect(ev.teleport!.x).toBeCloseTo(here.x, 9);
    expect(ev.teleport!.y).toBeCloseTo(here.y, 9);
    player.place(ev.teleport!.x, ev.teleport!.y, ev.teleport!.heading);
    cameras.chase.resetView();
    cameras.chase.reset();
    cameras.toggle();
    while (cameras.detached) frame();
    // The chase camera stands behind the character at its new place.
    const feet = new Vec3d()
      .copy(player.controller.spot)
      .scale(ground.radius + player.controller.height);
    expect(cameras.view.eye.distanceTo(feet)).toBeLessThan(10);
  });

  it('attaches at once on a reset', () => {
    const { cameras } = setup();
    cameras.toggle();
    cameras.attach();
    expect(cameras.mode).toBe('chase');
    expect(cameras.view).toBe(cameras.chase);
  });
});
