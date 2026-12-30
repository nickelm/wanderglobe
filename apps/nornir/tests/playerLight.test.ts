/** The player's light (playerLight.ts): its key, its fade, where it floats and how it trails. */
import { describe, expect, it } from 'vitest';
import { DEG, latLonToDirection, Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import { actionsFor, CONTEXT_ACTIONS, DEFAULT_BINDINGS } from '../src/app/input/actions';
import type { InputContext } from '../src/app/input/actions';
import { LIGHT_RULES, PlayerLight } from '../src/app/playerLight';
import type { LightBearer } from '../src/app/playerLight';

const R = 500_000;
const spot = latLonToDirection(20 * DEG, 30 * DEG);
const bearer = (over: Partial<LightBearer> = {}): LightBearer => ({
  spot,
  height: 100,
  heading: 0,
  eye: 1.7,
  radius: R,
  ceiling: Infinity,
  ...over,
});
const lit = () => ({ at: new Vec3d(), level: 0 });

/** Walks north at `speed` for `seconds` in frames of `dts`, in turn; the light's way behind (m). */
function walk(speed: number, seconds: number, dts: number[]): number[] {
  const light = new PlayerLight();
  light.drift = 0;
  light.toggle();
  const out = lit();
  const { north, east } = localFrame(spot);
  const behind: number[] = [];
  let t = 0;
  for (let k = 0; t < seconds; k++) {
    const dt = dts[k % dts.length]!;
    t += dt;
    const at = spot
      .clone()
      .scale(R)
      .addScaled(north, speed * t)
      .normalize();
    light.update(dt, bearer({ spot: at }), out);
    const feet = at.clone().scale(R + 100);
    behind.push(feet.sub(out.at).dot(north));
    expect(Math.abs(feet.dot(east))).toBeLessThan(1);
  }
  return behind;
}

describe("the player's light", () => {
  it('is on T on the ground, in the air and in the water, and never beside another T', () => {
    const onT = actionsFor(DEFAULT_BINDINGS, { key: 'KeyT' });
    const live = (c: InputContext) => onT.filter((a) => CONTEXT_ACTIONS[c].includes(a));
    for (const c of ['ground', 'air', 'swim'] as const) expect(live(c)).toEqual(['playerLight']);
    expect(live('freeCamera')).toEqual(['teleport']);
    expect(live('ui')).toEqual([]);
  });

  it('is off at first, and fades in and out over 0.3 s', () => {
    const light = new PlayerLight();
    const out = lit();
    light.update(1, bearer(), out);
    expect(out.level).toBe(0);
    expect(light.toggle()).toBe(true);
    light.update(LIGHT_RULES.fade / 2, bearer(), out);
    expect(out.level).toBeCloseTo(0.5, 6);
    light.update(LIGHT_RULES.fade / 2, bearer(), out);
    expect(out.level).toBeCloseTo(1, 6);
    expect(light.toggle()).toBe(false);
    light.update(LIGHT_RULES.fade / 2, bearer(), out);
    expect(out.level).toBeCloseTo(0.5, 6);
    light.update(LIGHT_RULES.fade, bearer(), out);
    expect(out.level).toBe(0);
  });

  it('floats over the right shoulder, and under a low ceiling', () => {
    const light = new PlayerLight();
    light.drift = 0;
    light.toggle();
    const out = lit();
    const { north, east } = localFrame(spot);
    const look = (b: LightBearer) => {
      for (let k = 0; k < 120; k++) light.update(1 / 60, b, out);
      const d = out.at.clone().sub(spot.clone().scale(R + 100));
      return { up: d.dot(spot), right: d.dot(east), ahead: d.dot(north) };
    };
    const open = look(bearer());
    expect(open.right).toBeCloseTo(LIGHT_RULES.right, 2);
    expect(open.ahead).toBeCloseTo(-LIGHT_RULES.back, 2);
    expect(open.up - 1.7).toBeCloseTo(LIGHT_RULES.over, 2);
    // Facing east its right is south.
    expect(look(bearer({ heading: 90 * DEG })).ahead).toBeCloseTo(-LIGHT_RULES.right, 2);
    const low = look(bearer({ ceiling: 102 }));
    expect(low.up).toBeLessThan(2 - LIGHT_RULES.room + 1e-3);
    expect(low.up).toBeGreaterThan(1);
  });

  it('wanders round its place like a wisp, softly, and never up into a ceiling', () => {
    const { wander, room } = LIGHT_RULES;
    const { north, east } = localFrame(spot);
    for (const ceiling of [Infinity, 102]) {
      const [light, still] = [new PlayerLight(), new PlayerLight()];
      still.drift = 0;
      const [out, place] = [lit(), lit()];
      light.toggle();
      still.toggle();
      const most = { across: 0, along: 0, up: 0 };
      let before: Vec3d | null = null;
      for (let k = 0; k < 60 * 60; k++) {
        light.update(1 / 60, bearer({ ceiling }), out);
        still.update(1 / 60, bearer({ ceiling }), place);
        const d = out.at.clone().sub(place.at);
        most.across = Math.max(most.across, Math.abs(d.dot(east)));
        most.along = Math.max(most.along, Math.abs(d.dot(north)));
        most.up = Math.max(most.up, Math.abs(d.dot(spot)));
        expect(out.at.clone().dot(spot) - R).toBeLessThan(ceiling - room + 1e-3);
        // Never faster than a slow walk's half.
        if (before) expect(out.at.distanceTo(before) * 60).toBeLessThan(0.7);
        before = out.at.clone();
      }
      for (const way of ['across', 'along', 'up'] as const) {
        expect(most[way]).toBeGreaterThan(0.7 * wander[way]);
        expect(most[way]).toBeLessThanOrEqual(wander[way] + 1e-6);
      }
    }
  });

  it('trails evenly, however uneven the frames', () => {
    const speed = 6;
    const end = walk(speed, 3, [1 / 60, 1 / 25, 1 / 144, 1 / 60, 1 / 33]).slice(-40);
    for (const b of end) expect(b).toBeCloseTo(speed * LIGHT_RULES.trail + LIGHT_RULES.back, 2);
  });

  it('never falls far behind, and jumps along with the character', () => {
    for (const b of walk(40, 2, [1 / 60])) expect(b).toBeLessThan(LIGHT_RULES.farthest + 0.6);
    const light = new PlayerLight();
    light.toggle();
    const out = lit();
    light.update(0.1, bearer(), out);
    const there = latLonToDirection(-40 * DEG, 100 * DEG);
    light.update(0.016, bearer({ spot: there }), out);
    expect(out.at.distanceTo(there.clone().scale(R + 100))).toBeLessThan(3);
  });
});
