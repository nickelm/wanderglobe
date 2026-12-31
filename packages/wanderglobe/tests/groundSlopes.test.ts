/** The mean slope round a place, from the tiles (P-089). */
import { describe, expect, it } from 'vitest';
import { TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { groundSlopes } from '../src/world/gpu/groundSlopes';

/** Tiles on which the ground rises `rise` m from texel to texel. */
const ramp = (rise: number) => ({
  generate: (keys: readonly unknown[]) =>
    Promise.resolve(
      keys.map((key) => ({
        key,
        height: Float32Array.from(
          { length: TILE_STRIDE * TILE_STRIDE },
          (_, k) => rise * (k % TILE_STRIDE),
        ),
      })),
    ),
});

describe('groundSlopes', () => {
  const m = ((Math.PI / 2) * PLANET_RADIUS) / (TILE_TEXELS * 64);
  const places = [new Vec3d(0.1, 0.2, 0.97).normalize(), new Vec3d(-1, 0.01, 0.02).normalize()];

  it('is the rise over the run, in hundredths', async () => {
    const slopes = await groundSlopes(ramp(0.1 * m) as never, PLANET_RADIUS, places, 500);
    expect(slopes).toEqual([0.1, 0.1]);
    expect(await groundSlopes(ramp(0) as never, PLANET_RADIUS, places, 500)).toEqual([0, 0]);
  });

  it('stays within the tile of a place at its edge', async () => {
    const edge = new Vec3d(1e-6, 1e-6, 1).normalize();
    expect(await groundSlopes(ramp(0.2 * m) as never, PLANET_RADIUS, [edge], 500)).toEqual([0.2]);
  });
});
