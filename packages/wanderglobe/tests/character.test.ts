/**
 * The reference controller (src/reference/controller.ts) on its kinematic body: speeds,
 * backpedal, jump, steps, slopes and ledges on synthetic ground.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import { DEG } from '../src/core/units';
import type { Vec3d } from '../src/core/vec3d';
import { REFERENCE_TUNING, ReferenceController } from '../src/reference/controller';

const R = 500_000;
const start = latLonToDirection(0, 0);
/** Meters north of the start, along the meridian through it. */
const north = (d: Readonly<Vec3d>) => Math.asin(Math.max(-1, Math.min(1, d.y))) * R;

function run(ground: (m: number) => number, input: Partial<ReferenceController['input']>, s = 2) {
  const c = new ReferenceController(R, { height: (d) => ground(north(d)) });
  c.place(start, 0);
  Object.assign(c.input, input);
  const track: number[] = [];
  for (let k = 0; k < s * 120; k++) {
    c.step(1 / 120);
    track.push(c.height);
  }
  return { c, track };
}

describe('the reference controller', () => {
  it('runs at the run speed and backpedals at 55% of it', () => {
    const t = REFERENCE_TUNING;
    expect(run(() => 0, { forward: 1 }).c.speed).toBeCloseTo(t.run, 2);
    const back = run(() => 0, { forward: -1 }).c;
    expect(back.speed).toBeCloseTo(t.run * t.backpedal, 2);
    expect(north(back.spot)).toBeLessThan(0);
  });

  it('jumps about 1.5 m and lands again on flat ground', () => {
    const c = new ReferenceController(R, { height: () => 10 });
    c.place(start, 0);
    c.input.jump = true;
    let top = 0;
    for (let k = 0; k < 240; k++) {
      c.step(1 / 120);
      top = Math.max(top, c.height - 10);
    }
    expect(top).toBeGreaterThan(1.4);
    expect(top).toBeLessThan(1.6);
    expect(c.onGround).toBe(true);
    expect(c.height).toBe(10);
  });

  it('steps over a small rock, stops at a wall, and falls off a ledge', () => {
    const rock = run((m) => (m > 2 && m < 2.5 ? 0.25 : 0), { forward: 1 }).c;
    expect(north(rock.spot)).toBeGreaterThan(5);
    const wall = run((m) => (m > 2 ? 3 : 0), { forward: 1 }).c;
    expect(north(wall.spot)).toBeLessThan(2.1);
    const { c: ledge, track } = run((m) => (m > 2 ? -5 : 0), { forward: 1 });
    expect(ledge.height).toBe(-5);
    // It fell, not stepped: some steps lie between the two levels.
    expect(track.some((h) => h < -0.5 && h > -4.5)).toBe(true);
  });

  it('climbs a moderate slope and refuses one steeper than its limit', () => {
    const gentle = run((m) => Math.max(0, m) * Math.tan(30 * DEG), { forward: 1 }).c;
    expect(north(gentle.spot)).toBeGreaterThan(5);
    const steep = run((m) => Math.max(0, m - 1) * Math.tan(70 * DEG), { forward: 1 }).c;
    expect(north(steep.spot)).toBeLessThan(1.5);
  });
});
