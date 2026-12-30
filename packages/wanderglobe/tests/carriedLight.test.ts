/** The light a game carries (carriedLight.ts): its reach, its exposure and its wisp by the camera. */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import {
  CARRIED_LOOK,
  CarriedGlow,
  carriedFall,
  CarriedLight,
  wispShown,
} from '../src/render/world/lighting/carriedLight';

const eye = new Vec3d(0, 500_000, 0);

describe('the carried light', () => {
  it('falls to about a half at its half distance, and softly to nothing at its end', () => {
    const { half, end } = CARRIED_LOOK;
    const at = (d: number) => carriedFall(d, half, end);
    expect(at(0)).toBe(1);
    expect(at(half)).toBeGreaterThan(0.42);
    expect(at(half)).toBeLessThan(0.5);
    expect(end).toBeGreaterThanOrEqual(15);
    expect(end).toBeLessThanOrEqual(20);
    expect(at(end)).toBe(0);
    expect(at(end + 5)).toBe(0);
    for (let d = 0.1; d < end; d += 0.1) expect(at(d)).toBeLessThan(at(d - 0.1));
    // No edge to see: next to nothing is left a meter before the end.
    expect(at(end - 1)).toBeLessThan(0.001);
    // The ground round whoever carries it is lit plainly, and what is near is not burnt out.
    expect(CARRIED_LOOK.strength * at(2.2)).toBeGreaterThan(0.4);
    expect(CARRIED_LOOK.strength).toBeLessThan(1.3);
  });

  it('is off until it is raised, then stands about the eye at its level', () => {
    const light = new CarriedLight();
    light.at.set(2, 500_001, -3);
    light.update(eye);
    expect(light.lit).toBe(false);
    light.level = 0.5;
    light.update(eye);
    expect(light.lit).toBe(true);
    const p = light.place.value;
    expect([p.x, p.y, p.z]).toEqual([2, 1, -3]);
    expect(p.w).toBeCloseTo(0.5 * light.strength, 12);
    // In a tunnel, where the view opens by three stops, it is turned down by as much.
    light.update(eye, 8);
    expect(p.w).toBeCloseTo((0.5 * light.strength) / 8, 12);
  });

  it('shows its wisp only while it is lit and away from the camera', () => {
    const light = new CarriedLight();
    const glow = new CarriedGlow(light);
    light.at.set(0, 500_000, -4);
    glow.update(eye);
    expect(glow.mesh.visible).toBe(false);
    light.level = 1;
    glow.update(eye);
    expect(glow.mesh.visible).toBe(true);
    expect(glow.mesh.position.z).toBe(-4);
    light.at.set(0, 500_000, -0.3);
    glow.update(eye);
    expect(glow.mesh.visible).toBe(false);
    expect(wispShown(CARRIED_LOOK.near[0])).toBe(0);
    expect(wispShown(CARRIED_LOOK.near[1])).toBe(1);
    glow.dispose();
  });
});
