/**
 * The kinematic body (WP-2.115, D-700 to D-703) on synthetic ground: the step, the climb along
 * the move and the stand over the footprint as parameters, the ceiling, the fall's impact speed,
 * the water's floor, and what refuses a move.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { KinematicBody } from '../src/world/body';
import type { BodyGround, BodySpec } from '../src/world/body';
import { localFrame } from '../src/world/edits/frame';

const R = 500_000;
const start = latLonToDirection(0, 0);
/** Meters east and north of the start. */
const east = (d: Readonly<Vec3d>) => Math.atan2(d.x, d.z) * R;
const north = (d: Readonly<Vec3d>) => Math.asin(Math.max(-1, Math.min(1, d.y))) * R;

const SPEC: BodySpec = {
  height: 1.8,
  footprint: 0.5,
  step: 0.35,
  stepDown: 0.3,
  climb: Math.tan(40 * DEG),
  probe: 0.5,
  stand: Math.tan(46 * DEG),
  gravity: 9.81,
};

/** A body on the ground `h(east, north)`, put down at the start. */
function bodyOn(
  h: (e: number, n: number) => number,
  spec: Partial<BodySpec> = {},
  extra: Partial<BodyGround> = {},
) {
  const ground: BodyGround = { height: (d) => h(east(d), north(d)), ...extra };
  const b = new KinematicBody(R, ground, { ...SPEC, ...spec });
  b.place(start);
  return b;
}

/** Moves `b` `meters` a step toward compass `heading` (rad) for `steps` steps of `dt`. */
function walk(b: KinematicBody, heading: number, meters: number, steps: number, dt = 1 / 120) {
  const m = new Vec3d();
  let last = b.last;
  for (let i = 0; i < steps; i++) {
    const f = localFrame(b.spot);
    m.set(0, 0, 0)
      .addScaled(f.north, Math.cos(heading) * meters)
      .addScaled(f.east, Math.sin(heading) * meters);
    last = b.step(m, dt);
  }
  return last;
}

describe('the kinematic body', () => {
  it('steps up a rise under its step whatever its slope, and not one over it', () => {
    const low = bodyOn((_, n) => (n > 1 ? 0.3 : 0));
    walk(low, 0, 0.05, 60);
    expect(north(low.spot)).toBeGreaterThan(2.5);
    expect(low.height).toBeCloseTo(0.3, 9);
    const high = bodyOn((_, n) => (n > 1 ? 0.5 : 0));
    const r = walk(high, 0, 0.05, 60);
    expect(north(high.spot)).toBeLessThan(1.05);
    expect(r.blocked).toBe('slope');
    // The step is a parameter.
    const tall = bodyOn((_, n) => (n > 1 ? 0.5 : 0), { step: 0.6 });
    walk(tall, 0, 0.05, 60);
    expect(north(tall.spot)).toBeGreaterThan(2.5);
  });

  it('reads the climb along the move against its parameter', () => {
    const ramp = (deg: number) => (_: number, n: number) =>
      Math.max(0, n - 1) * Math.tan(deg * DEG);
    const gentle = bodyOn(ramp(35));
    walk(gentle, 0, 0.05, 100);
    expect(north(gentle.spot)).toBeGreaterThan(4);
    const steep = bodyOn(ramp(45));
    expect(walk(steep, 0, 0.05, 100).blocked).toBe('slope');
    expect(north(steep.spot)).toBeLessThan(1.5);
    // A looser limit climbs it.
    const goat = bodyOn(ramp(45), { climb: Math.tan(50 * DEG) });
    walk(goat, 0, 0.05, 100);
    expect(north(goat.spot)).toBeGreaterThan(4);
    // Across a 60° slope, along its contour, the climb is nil: the move is taken (D-700).
    const across = bodyOn((_, n) => n * Math.tan(60 * DEG));
    walk(across, 90 * DEG, 0.05, 100);
    expect(east(across.spot)).toBeGreaterThan(4);
  });

  it('stands to its stand limit over the footprint, and gives the fall line', () => {
    const slope = (deg: number) => (_: number, n: number) => 100 + n * Math.tan(deg * DEG);
    const ok = bodyOn(slope(40));
    let r = walk(ok, 90 * DEG, 0.01, 2);
    expect(r.onGround).toBe(true);
    expect(r.standing).toBe(true);
    expect(r.slope).toBeCloseTo(Math.tan(40 * DEG), 6);
    const steep = bodyOn(slope(50));
    r = walk(steep, 90 * DEG, 0.01, 2);
    expect(r.onGround).toBe(true);
    expect(r.standing).toBe(false);
    // Downhill is south.
    const g = steep.slopeAt(steep.spot, steep.height)!;
    expect(g.down.dot(localFrame(steep.spot).north)).toBeCloseTo(-1, 6);
    // The full gradient: a slope of 40° north and 40° east is steeper than either.
    const diag = bodyOn((e, n) => 100 + (e + n) * Math.tan(40 * DEG));
    r = walk(diag, 0, 0, 1);
    expect(r.slope).toBeCloseTo(Math.SQRT2 * Math.tan(40 * DEG), 6);
    expect(r.standing).toBe(false);
    // With no stand limit nothing is read.
    const any = bodyOn(slope(50), { stand: Infinity });
    r = walk(any, 0, 0, 1);
    expect(r.standing).toBe(true);
    expect(r.slope).toBeNaN();
  });

  it('refuses to go under a low ceiling and stops a jump at one', () => {
    // A roof 2.5 m over the ground from 1 m north on, 1.6 m from 3 m on.
    const roof = (n: number) => (n > 3 ? 1.6 : n > 1 ? 2.5 : Infinity);
    const b = bodyOn(
      () => 0,
      {},
      {
        layers: (d) => ({ floor: 0, ceiling: roof(north(d)) }),
      },
    );
    const r = walk(b, 0, 0.05, 100);
    expect(r.blocked).toBe('ceiling');
    expect(north(b.spot)).toBeGreaterThan(2.9);
    expect(north(b.spot)).toBeLessThan(3.01);
    // Under the 2.5 m roof a jump at 6 m/s stops at it.
    const j = bodyOn(() => 0, {}, { layers: () => ({ floor: 0, ceiling: 2.5 }) });
    j.jump(6);
    let hit = false;
    let top = 0;
    for (let i = 0; i < 240; i++) {
      const s = j.step(new Vec3d(), 1 / 120);
      hit ||= s.hitCeiling;
      top = Math.max(top, j.height);
    }
    expect(hit).toBe(true);
    expect(top + SPEC.height).toBeLessThanOrEqual(2.5 + 1e-9);
    expect(j.onGround).toBe(true);
  });

  it('reports a fall by its speed at impact and the height it equals', () => {
    // Off a 20 m ledge at 1 m north.
    const b = bodyOn((_, n) => (n > 1 ? -20 : 0));
    let landed = null;
    let wasAir = false;
    for (let i = 0; i < 4000 && !landed; i++) {
      const r = walk(b, 0, 0.004, 1, 1 / 1000);
      wasAir ||= !r.onGround;
      if (r.landed) landed = { ...r.landed };
    }
    expect(wasAir).toBe(true);
    expect(landed).not.toBeNull();
    const v = Math.sqrt(2 * 9.81 * 20);
    expect(landed!.speed).toBeGreaterThan(v * 0.99);
    expect(landed!.speed).toBeLessThan(v * 1.01);
    expect(landed!.height).toBeCloseTo((landed!.speed * landed!.speed) / (2 * 9.81), 9);
    expect(landed!.depth).toBe(0);
    // A jump on flat ground lands at its own speed, give or take a step.
    const j = bodyOn(() => 0);
    j.jump(5);
    let jl = null;
    for (let i = 0; i < 2000 && !jl; i++) {
      const r = j.step(new Vec3d(), 1 / 1000);
      if (r.landed) jl = { ...r.landed };
    }
    expect(jl!.speed).toBeCloseTo(5, 1);
    // Following the ground down a gentle slope is no fall.
    const down = bodyOn((_, n) => -n * Math.tan(10 * DEG));
    for (let i = 0; i < 200; i++) expect(walk(down, 0, 0.05, 1).landed).toBeNull();
    expect(down.onGround).toBe(true);
  });

  it('enters water, stands on the bed under it, and reports the depth', () => {
    // A pool 2 m deep from 1 m north on, its surface at 0.
    const bed = (n: number) => (n > 1 ? -2 : 0.1);
    const b = bodyOn(
      (_, n) => bed(n),
      {},
      {
        waterLevel: (d) => (north(d) > 0.5 ? 0 : null),
      },
    );
    let r = walk(b, 0, 0.02, 20);
    expect(r.water).toBeNull();
    expect(r.depth).toBe(0);
    let landed = null;
    for (let i = 0; i < 400; i++) {
      r = walk(b, 0, 0.02, 1);
      if (r.landed) landed = { ...r.landed };
    }
    expect(north(b.spot)).toBeGreaterThan(5);
    expect(b.height).toBe(-2);
    expect(r.water).toBe(0);
    expect(r.depth).toBeCloseTo(2, 9);
    expect(landed?.depth).toBeCloseTo(2, 9);
  });

  it('refuses unknown ground, walls and what its host gates, and waits to be put down', () => {
    const unknown = new KinematicBody(R, { height: (d) => (north(d) > 1 ? null : 0) }, SPEC);
    unknown.place(start);
    expect(walk(unknown, 0, 0.05, 60).blocked).toBe('unknown');
    const wall = bodyOn(
      () => 0,
      {},
      {
        layers: (d) => ({ floor: north(d) > 1 ? -Infinity : 0, ceiling: Infinity }),
      },
    );
    expect(walk(wall, 0, 0.05, 60).blocked).toBe('wall');
    expect(north(wall.spot)).toBeLessThan(1.01);
    const gated = bodyOn(() => 0);
    gated.gate = (to) => north(to) < 1;
    expect(walk(gated, 0, 0.05, 60).blocked).toBe('gate');
    // Put down where the ground is not known: it waits, then stands.
    let known = false;
    const w = new KinematicBody(R, { height: () => (known ? 7 : null) }, SPEC);
    w.place(start);
    expect(w.waiting).toBe(true);
    walk(w, 0, 0.05, 10);
    expect(w.spot.distanceTo(start)).toBe(0);
    known = true;
    walk(w, 0, 0, 1);
    expect(w.waiting).toBe(false);
    expect(w.onGround).toBe(true);
    expect(w.height).toBe(7);
  });

  it('lifts a body the ground rose past onto the floor over it', () => {
    // The layered ground's semantics over one surface: no floor within reach under it.
    let lift = 0;
    const b = bodyOn(
      () => lift,
      {},
      {
        layers: (_, feet, reach) => ({
          floor: lift <= feet + reach ? lift : -Infinity,
          ceiling: Infinity,
        }),
        above: (_, feet) => (lift > feet ? lift : null),
      },
    );
    expect(b.height).toBe(0);
    lift = 5;
    const r = walk(b, 0, 0, 1);
    expect(r.lifted).toBe(true);
    expect(b.lifts).toBe(1);
    expect(b.height).toBe(5);
  });
});
