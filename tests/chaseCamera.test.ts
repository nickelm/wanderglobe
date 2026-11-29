/**
 * The chase camera behind the walker (WALKER_RIG): fixed behind, mouse up looks up, and pulled
 * in rather than lifted where the ground is in the way.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { localFrame } from '../src/world/edits/frame';
import { ChaseCamera, MIN_PULL } from '../src/render/world/camera/chaseCamera';
import { WALKER_RIG } from '../src/app/walker';

const R = 500_000;
const spot = latLonToDirection(10 * DEG, 20 * DEG);

function camera(ground = 0) {
  const c = new ChaseCamera(R, WALKER_RIG);
  c.groundAt = () => ground;
  c.stickyLook = true;
  const { north } = localFrame(spot);
  const t = c.target;
  t.pos.copy(spot).scale(R + ground + 1);
  t.up.copy(spot);
  t.forward.copy(north);
  t.velocity.set(0, 0, 0);
  t.onGround = true;
  return c;
}

const heightOf = (c: ChaseCamera) => c.eye.length() - R;

describe('the walker’s chase camera', () => {
  it('stays fixed behind the walker as it turns, with no lag', () => {
    const c = camera();
    c.update(1 / 60);
    const { east } = localFrame(spot);
    c.target.forward.copy(east);
    c.update(1 / 60);
    // Behind an east-facing walker: the eye lies west of it, at once.
    expect(c.eye.clone().sub(c.target.pos).dot(east)).toBeLessThan(-3);
  });

  it('looks up when the mouse moves up, and stays where it was left', () => {
    const c = camera();
    c.update(1 / 60);
    const level = heightOf(c);
    c.look(0, -80, 0.005);
    for (let k = 0; k < 30; k++) c.update(1 / 60);
    // The eye goes down behind the walker; the view tilts up.
    expect(heightOf(c)).toBeLessThan(level);
    expect(c.forward.dot(spot)).toBeGreaterThan(0);
  });

  it('pulls in toward the walker where the ground is in the way, never under it', () => {
    const c = camera();
    c.look(0, -1000, 0.005);
    c.update(1 / 60);
    const d = c.eye.distanceTo(c.target.pos);
    expect(d).toBeLessThan(WALKER_RIG.groundDistance);
    expect(d).toBeGreaterThanOrEqual(MIN_PULL - 1e-9);
    expect(heightOf(c)).toBeGreaterThan(0);
  });
});
