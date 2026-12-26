/**
 * The walker on the input layer: fixed steps, a pose drawn between them, turning on the keys.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { TURN_RATE, Walker } from '../src/reference/walker';

const R = 500_000;
const target = () => ({
  pos: new Vec3d(),
  forward: new Vec3d(),
  up: new Vec3d(),
  velocity: new Vec3d(),
  onGround: false,
});

describe('the walker', () => {
  const start = latLonToDirection(10 * DEG, 20 * DEG);
  const make = () => {
    const w = new Walker(R);
    w.groundAt = () => 0;
    w.setPlace(start, 0);
    return w;
  };

  it('moves in fixed steps and draws the pose between the last two', () => {
    const w = make();
    w.input.forward = 1;
    for (let k = 0; k < 240; k++) w.step(1 / 120);
    const before = w.spot.clone();
    w.step(1 / 120);
    const t = target();
    w.pose(0.5, t);
    const half = before.clone().add(w.spot).normalize();
    expect(w.renderSpot.distanceTo(half) * R).toBeLessThan(1e-3);
    // Running north at full speed after two seconds: the last step is speed / 120 long.
    expect(w.spot.distanceTo(before) * R).toBeCloseTo(w.speed / 120, 3);
    expect(w.spot.y).toBeGreaterThan(start.y);
    expect(t.onGround).toBe(true);
  });

  it('turns on the keys at TURN_RATE, clockwise positive', () => {
    const w = make();
    w.input.turn = 1;
    for (let k = 0; k < 60; k++) w.step(1 / 120);
    expect(w.heading).toBeCloseTo(TURN_RATE / 2, 6);
    w.pose(1, target());
    expect(w.renderHeading).toBeCloseTo(w.heading, 9);
  });

  it('is drawn on the ground a tide bares, and over a sea it swims in', () => {
    const t = target();
    const over = (w: Walker) => {
      w.pose(1, t);
      return [w.renderBase, t.pos.length() - R - 1.62, w.feet().length() - R];
    };
    const w = new Walker(R);
    w.body.place(start, 0);
    w.groundAt = () => -2;
    for (let k = 0; k < 240; k++) w.step(1 / 120);
    expect(w.body.height).toBe(-2);
    // The mean sea by default, whatever the ground.
    for (const h of over(w)) expect(h).toBeCloseTo(0, 6);
    w.seaAt = () => -Infinity;
    for (const h of over(w)) expect(h).toBeCloseTo(-2, 6);
    w.seaAt = () => 1.5;
    for (const h of over(w)) expect(h).toBeCloseTo(1.5, 6);
  });
});
