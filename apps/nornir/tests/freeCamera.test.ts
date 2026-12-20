/**
 * The free camera (WP-2.22): it takes over from the chase camera without a jump, flies at a
 * speed the wheel sets, stops at the ground unless collision is off, stores and recalls
 * bookmarks, copies a view that reads back, and glides back to the character.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from 'wanderglobe/internal/core/coords';
import { DEG } from 'wanderglobe/internal/core/units';
import { Vec3d } from 'wanderglobe/internal/core/vec3d';
import { localFrame } from 'wanderglobe/internal/world/edits/frame';
import { ChaseCamera } from 'wanderglobe/internal/render/world/camera/chaseCamera';
import { ObserverCamera } from 'wanderglobe/internal/render/world/camera/observerCamera';
import {
  FAST,
  FREE_CLEARANCE,
  FreeCamera,
  GLIDE_RANGE,
  GLIDE_SECONDS,
  MAX_SPEED,
  MIN_SPEED,
  START_SPEED,
  parseCam,
  viewQuery,
} from '../src/app/freeCamera';
import type { Action } from '../src/app/input/actions';
import type { Intent } from '../src/app/input/inputManager';
import { WALKER_RIG } from 'wanderglobe/internal/reference/walker';

const R = 500_000;
const spot = latLonToDirection(10 * DEG, 20 * DEG);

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
  ...over,
});

class MemoryStorage {
  readonly items = new Map<string, string>();
  getItem(k: string): string | null {
    return this.items.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.items.set(k, v);
  }
}

function chase(ground = 0) {
  const c = new ChaseCamera(R, WALKER_RIG);
  c.groundAt = () => ground;
  const t = c.target;
  t.pos.copy(spot).scale(R + ground + 1);
  t.up.copy(spot);
  t.forward.copy(localFrame(spot).north);
  t.onGround = true;
  c.look(0, 40, 0.005);
  c.update(1 / 60);
  return c;
}

function freeCamera(ground = 0, storage = new MemoryStorage()) {
  const ob = new ObserverCamera(R);
  ob.groundAt = () => ground;
  const free = new FreeCamera(
    ob,
    () => storage,
    () => '42',
  );
  return { ob, free, storage };
}

describe('the free camera', () => {
  it('takes over the chase camera’s eye, direction and field of view exactly', () => {
    const c = chase(120);
    const { ob, free } = freeCamera(120);
    free.enter({ eye: c.eye, forward: c.forward, fov: c.fov });
    expect(ob.eye.distanceTo(c.eye)).toBeLessThan(1e-6);
    expect(ob.forward.dot(c.forward)).toBeGreaterThan(1 - 1e-9);
    expect(ob.fov).toBeCloseTo(c.fov, 9);
  });

  it('flies at the wheel’s speed, ten times with Shift, within its limits', () => {
    const { ob, free } = freeCamera();
    ob.place(spot, 0, 0, 50);
    ob.update(0);
    free.enter(null);
    const at = (): Vec3d => ob.eye.clone();
    let a = at();
    free.apply(intent({ forward: 1 }), 0.001, 1);
    ob.update(1);
    expect(at().distanceTo(a)).toBeCloseTo(START_SPEED, 1);
    a = at();
    free.apply(intent({ forward: 1, fast: true }), 0.001, 1);
    ob.update(1);
    expect(at().distanceTo(a)).toBeCloseTo(START_SPEED * FAST, 0);
    // Four notches up double the speed; far enough either way hits the limits.
    free.apply(intent({ zoom: -4 }), 0.001, 0);
    expect(free.speed).toBeCloseTo(2 * START_SPEED, 6);
    free.apply(intent({ zoom: -1000 }), 0.001, 0);
    expect(free.speed).toBe(MAX_SPEED);
    free.apply(intent({ zoom: 1000 }), 0.001, 0);
    expect(free.speed).toBe(MIN_SPEED);
  });

  it('looks up when the mouse moves up, with or without a held button', () => {
    const { ob, free } = freeCamera();
    ob.place(spot, 0, 0, 50);
    free.enter(null);
    free.apply(intent({ look: { dx: 0, dy: -100 } }), 0.002, 0);
    expect(ob.pitch).toBeCloseTo(0.2, 6);
    free.apply(intent({ orbit: { dx: 0, dy: 50 } }), 0.002, 0);
    expect(ob.pitch).toBeCloseTo(0.1, 6);
  });

  it('stops at the ground with collision on, and passes under it with collision off', () => {
    const { ob, free } = freeCamera(300);
    ob.place(spot, 0, 0, 5);
    ob.update(0);
    free.enter(null);
    free.apply(intent({ descend: true }), 0.001, 0);
    for (let k = 0; k < 10; k++) ob.update(1);
    expect(ob.height).toBeCloseTo(FREE_CLEARANCE, 6);
    free.apply(intent({ descend: true }, ['collision']), 0.001, 0);
    expect(ob.collide).toBe(false);
    for (let k = 0; k < 10; k++) ob.update(1);
    expect(ob.height).toBeLessThan(-50);
    free.leave();
    expect(ob.collide).toBe(true);
  });

  it('stores a bookmark with Shift and a number, and recalls it with the number', () => {
    const { ob, free, storage } = freeCamera();
    ob.place(spot, 1, -0.3, 80);
    ob.update(0);
    free.enter(null);
    const stored = ob.eye.clone();
    free.apply(intent({ fast: true }, ['bookmark3']), 0.001, 0);
    expect(storage.items.has('wanderglobe.bookmarks.42')).toBe(true);
    ob.place(latLonToDirection(-30 * DEG, 100 * DEG), 0, 0, 2000);
    ob.update(0);
    free.apply(intent({}, ['bookmark3']), 0.001, 0);
    expect(ob.eye.distanceTo(stored)).toBeLessThan(1e-6);
    expect(ob.heading).toBeCloseTo(1, 9);
    // An empty slot leaves the view as it is.
    free.apply(intent({}, ['bookmark7']), 0.001, 0);
    expect(ob.eye.distanceTo(stored)).toBeLessThan(1e-6);
  });

  it('copies a view that reads back to the same camera', () => {
    const { ob, free } = freeCamera();
    ob.place(spot, 2, -0.4, 600);
    ob.update(0);
    free.enter(null);
    const ev = free.apply(intent({}, ['copyView']), 0.001, 0);
    expect(ev.copy).toContain('seed=42');
    const cam = parseCam(new URLSearchParams(ev.copy!).get('cam'));
    const back = new ObserverCamera(R);
    back.groundAt = () => 0;
    back.setPose(cam!);
    expect(back.eye.distanceTo(ob.eye)).toBeLessThan(1);
    expect(back.forward.dot(ob.forward)).toBeGreaterThan(0.9999);
    expect(parseCam('1,2,3')).toBe(null);
    expect(viewQuery('a b', ob.pose)).toContain('seed=a%20b');
  });

  it('glides back to the character’s camera, and cuts when it is far', () => {
    const c = chase();
    const { ob, free } = freeCamera();
    free.enter({ eye: c.eye, forward: c.forward, fov: c.fov });
    free.apply(intent({ forward: 1 }), 0.001, 0);
    for (let k = 0; k < 10; k++) ob.update(1);
    ob.input.forward = 0;
    expect(ob.eye.distanceTo(c.eye)).toBeGreaterThan(50);
    expect(free.returnTo(() => ({ eye: c.eye, forward: c.forward, fov: c.fov }))).toBe(true);
    let frames = 0;
    while (!free.updateGlide(1 / 60)) frames++;
    expect(frames).toBeLessThanOrEqual(Math.ceil(GLIDE_SECONDS * 60));
    expect(ob.eye.distanceTo(c.eye)).toBeLessThan(1e-6);
    ob.place(latLonToDirection(-30 * DEG, 100 * DEG), 0, 0, 50);
    ob.update(0);
    expect(ob.eye.distanceTo(c.eye)).toBeGreaterThan(GLIDE_RANGE);
    expect(free.returnTo(() => ({ eye: c.eye, forward: c.forward, fov: c.fov }))).toBe(false);
  });
});
