/**
 * The ground the scene's cameras keep over under the tide: the water's level or the bared bed where
 * the app's queries give one, the drawn surface everywhere else.
 */
import { describe, expect, it, vi } from 'vitest';
import { latLonToDirection } from '../src/core/coords';
import type { Vec3d } from '../src/core/vec3d';
import { WorldScene } from '../src/render/world/worldScene';
import { HIGHEST_TIDE } from '../src/world/water/tides';

const spot = latLonToDirection(0.1, 0.2);

/** `WorldScene.cameraGround` over a surface drawn at `drawn` m, without a renderer. */
function cameraGround(
  drawn: number | null,
  tideSurface: ((d: Readonly<Vec3d>) => number | null) | null,
): number | null {
  const scene = Object.create(WorldScene.prototype) as {
    cameraGround(d: Readonly<Vec3d>): number | null;
  };
  Object.assign(scene, { terrain: { drawnSurfaceAt: () => drawn }, tideSurface });
  return scene.cameraGround(spot);
}

describe('the ground under the cameras', () => {
  it('is the water at the tide’s level, or the bed it has bared', () => {
    expect(cameraGround(0, () => 1.4)).toBe(1.4);
    expect(cameraGround(0, () => -2.5)).toBe(-2.5);
    // Dry ground, and a view whose app gives no tide.
    expect(cameraGround(0.7, () => null)).toBe(0.7);
    expect(cameraGround(0, null)).toBe(0);
    expect(cameraGround(null, () => 1)).toBeNull();
  });

  it('asks nothing of the ground no tide reaches', () => {
    const ask = vi.fn(() => 1);
    expect(cameraGround(HIGHEST_TIDE + 1, ask)).toBe(HIGHEST_TIDE + 1);
    expect(ask).not.toHaveBeenCalled();
  });
});
