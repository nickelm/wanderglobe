/** The effects' hookups: a tracked moving source makes one emitter per key. */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { EffectsSystem } from '../src/render/world/effects/effectsSystem';
import { PlanetLighting } from '../src/render/world/lighting/planetLighting';

const R = 1_000_000;

describe('a moving source in the effects', () => {
  const fx = new EffectsSystem(new PlanetLighting(R), R);

  it('keeps one emitter per key while tracked, and removes it on request', () => {
    const before = fx.emitterCount;
    const pos = new Vec3d(0, R + 500, 0);
    const vel = new Vec3d(40, 0, 0);
    fx.track('torch', 'signal-smoke', { pos, vel });
    fx.track('torch', 'signal-smoke', { pos: pos.clone().addScaled(vel, 1 / 60), vel });
    expect(fx.emitterCount).toBe(before + 1);
    fx.track('lamp', 'signal-smoke', { pos, vel });
    expect(fx.emitterCount).toBe(before + 2);
    fx.remove('torch');
    fx.remove('lamp');
    expect(fx.emitterCount).toBe(before);
  });
});
