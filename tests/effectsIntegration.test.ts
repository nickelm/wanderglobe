/**
 * The effects' hookups: a tracked moving source makes one emitter per key, and ribbons
 * form only where the air lets them.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { EffectsSystem } from '../src/render/world/effects/effectsSystem';
import { contrailForms } from '../src/render/world/effects/ribbons';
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

describe('trails in the effects', () => {
  const fx = new EffectsSystem(new PlanetLighting(R), R);
  const points = (key: string, alt: number, forms: boolean) => {
    fx.ribbons.clear();
    for (let i = 0; i < 20; i++) {
      const p = new Vec3d(i * 25, R + alt, 0);
      fx.ribbons.trail(key, 'contrail', p, forms, fx.time);
    }
    fx.ribbons.update(fx.time, new Vec3d(0, R + alt, -2000));
    return fx.ribbons.points;
  };

  it('forms a trail only where the air is cold enough', () => {
    expect(contrailForms(10_000, 15)).toBe(true);
    expect(contrailForms(3_000, 15)).toBe(false);
    expect(points('a', 10_000, contrailForms(10_000, 15))).toBeGreaterThan(0);
    expect(points('b', 3_000, contrailForms(3_000, 15))).toBe(0);
  });
});
