/**
 * Nornir's character controller (WP-2.115) on synthetic ground: it moves on the engine's
 * kinematic body with today's values, and keeps the body's report of a landing (D-701) for the
 * fall's cost that WP-2.122 rules on.
 */
import { describe, expect, it } from 'vitest';
import { latLonToDirection } from '@nickelm/wanderglobe/core';
import { CHARACTER_TUNING, CharacterController } from '../src/game/character/controller';

const R = 500_000;
const start = latLonToDirection(0, 0);
const north = (d: { y: number }) => Math.asin(Math.max(-1, Math.min(1, d.y))) * R;

describe("Nornir's character controller", () => {
  it('runs at its run speed and refuses a wall', () => {
    const c = new CharacterController(R, { height: (d) => (north(d) > 3 ? 4 : 0) });
    c.place(start, 0);
    c.input.forward = 1;
    for (let k = 0; k < 60; k++) c.step(1 / 120);
    expect(c.speed).toBeCloseTo(CHARACTER_TUNING.run, 0);
    for (let k = 0; k < 120; k++) c.step(1 / 120);
    expect(north(c.spot)).toBeLessThan(3.05);
    expect(c.last.blocked).toBe('slope');
  });

  it('keeps the landing of a jump: its speed at impact and the height it equals', () => {
    const c = new CharacterController(R, { height: () => 10 });
    c.place(start, 0);
    expect(c.lastFall).toBeNull();
    c.input.jump = true;
    for (let k = 0; k < 240; k++) c.step(1 / 120);
    const v = Math.sqrt(2 * CHARACTER_TUNING.gravity * CHARACTER_TUNING.jumpHeight);
    expect(c.onGround).toBe(true);
    expect(c.lastFall!.speed).toBeGreaterThan(v * 0.95);
    expect(c.lastFall!.speed).toBeLessThan(v * 1.05);
    expect(c.lastFall!.height).toBeCloseTo(CHARACTER_TUNING.jumpHeight, 0);
  });

  it('wades no deeper than its limit', () => {
    const c = new CharacterController(R, {
      height: (d) => (north(d) > 2 ? 0.2 : 1),
      water: (d) => north(d) > 2,
    });
    c.place(start, 0);
    c.input.forward = 1;
    for (let k = 0; k < 240; k++) c.step(1 / 120);
    expect(north(c.spot)).toBeLessThan(2.05);
    expect(c.last.blocked).toBe('gate');
  });
});
