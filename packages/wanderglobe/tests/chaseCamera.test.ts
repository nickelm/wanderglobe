/**
 * The chase camera behind the walker (WALKER_RIG): fixed behind, mouse up looks up, and pulled
 * in rather than lifted where the ground is in the way.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { localFrame } from '../src/world/edits/frame';
import { ChaseCamera, MIN_PULL } from '../src/render/world/camera/chaseCamera';
import { WALKER_RIG } from '../src/reference/walker';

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

  it('eases back out once the ground no longer blocks, and zooms between 2 and 25 m', () => {
    const c = camera();
    let high = 3;
    c.groundAt = (d) => (d.distanceTo(spot) * R > 1 ? high : 0);
    for (let k = 0; k < 10; k++) c.update(1 / 60);
    const pulled = c.eye.distanceTo(c.target.pos);
    expect(pulled).toBeLessThan(WALKER_RIG.groundDistance - 1);
    high = 0;
    c.update(1 / 60);
    // Not at once: a frame later it has moved only part of the way out.
    expect(c.eye.distanceTo(c.target.pos)).toBeLessThan(WALKER_RIG.groundDistance - 0.5);
    for (let k = 0; k < 120; k++) c.update(1 / 60);
    expect(c.eye.distanceTo(c.target.pos)).toBeGreaterThan(WALKER_RIG.groundDistance - 0.05);
    c.zoomBy(100);
    expect(c.zoom * WALKER_RIG.groundDistance).toBeCloseTo(25, 6);
    c.zoomBy(-100);
    expect(c.zoom * WALKER_RIG.groundDistance).toBeCloseTo(2, 6);
  });

  it('stands over a flat the tide has bared, and over a sea that has risen', () => {
    const bare = camera(-2.5);
    // Against the mean sea's level the eye would have no room at all.
    bare.update(1 / 60);
    expect(bare.eye.distanceTo(bare.target.pos)).toBeCloseTo(MIN_PULL, 6);
    const low = camera(-2.5);
    low.lowest = -4.5;
    const dry = camera();
    for (const c of [low, dry]) for (let k = 0; k < 120; k++) c.update(1 / 60);
    expect(heightOf(low) + 2.5).toBeCloseTo(heightOf(dry), 5);
    expect(low.height).toBeCloseTo(dry.height, 5);
    // The same against the layered ground.
    for (const [c, floor] of [
      [camera(-2.5), -2.5],
      [camera(), 0],
    ] as const) {
      c.lowest = -4.5;
      c.layersAt = () => ({ floor, ceiling: Infinity });
      for (let k = 0; k < 120; k++) c.update(1 / 60);
      expect(heightOf(c) - floor).toBeCloseTo(heightOf(dry), 5);
    }
    const high = camera(2);
    high.lowest = -4.5;
    high.look(0, -1000, 0.005);
    high.update(1 / 60);
    expect(heightOf(high)).toBeGreaterThan(2);
  });
});
