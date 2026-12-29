/** The shores kept with a world answer as the kernel's own tiles do (WP-2.175). */
import { describe, expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { TILE_STRIDE } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';
import { shoreWater } from '../src/world/settlements/shore';
import { keptShore, packShore, unpackShore } from '../src/world/settlements/storedShore';

const S = TILE_STRIDE;
const key: TileKey = { face: 2, level: 6, x: 11, y: 40 };

/** A bay with skerries, some samples at exactly 0. */
const height = Float32Array.from({ length: S * S }, (_, i) => {
  const x = i % S;
  const y = Math.floor(i / S);
  const h = 12 * Math.sin(x / 19) * Math.cos(y / 23) + 3 * Math.sin((x * y) / 97);
  return Math.abs(h) < 0.05 ? 0 : h;
});

describe('the stored shores', () => {
  it('say of every point what the whole tile says', () => {
    const packed = packShore({ key, height });
    const whole = shoreWater([{ key, height }]);
    const kept = shoreWater([unpackShore(packed)]);
    const r = rng(7, 'stored-shore');
    let wet = 0;
    for (let k = 0; k < 40_000; k++) {
      const d = cubeFaceUvToDirection(
        key.face,
        (key.x + r.nextFloat()) / 64,
        (key.y + r.nextFloat()) / 64,
        new Vec3d(),
      );
      const is = whole(d);
      if (is) wet++;
      expect(kept(d)).toBe(is);
    }
    expect(wet).toBeGreaterThan(10_000);
    expect(wet).toBeLessThan(30_000);
    // A bit a sample, and the heights along the shore alone.
    expect(packed.dry.length + packed.line.byteLength).toBeLessThan(height.byteLength / 2);
  });

  it('are given whole or not at all', () => {
    const shores = structuredClone(new Map([[5, [packShore({ key, height })]]]));
    expect(keptShore(shores, 5, [key])).toHaveLength(1);
    expect(keptShore(shores, 5, [key, { ...key, x: 12 }])).toBeNull();
    expect(keptShore(shores, 6, [key])).toBeNull();
  });
});
