import { describe, expect, it } from 'vitest';
import type { CubeFace } from '../src/core/coords';
import { rng } from '../src/core/rng';
import { tileNumber, tileNumberAt, tileNumberWithin } from '../src/core/tileNumber';
import { tileForDirection, tileKey } from '../src/core/tiles';
import { Vec3d } from '../src/core/vec3d';

/** A direction anywhere, or close to a cube face's edge middle, where a face coordinate turns fastest. */
function directions(count: number): Vec3d[] {
  const r = rng(1983, 'tile-number-test');
  return Array.from({ length: count }, (_, i) => {
    const d = new Vec3d(r.nextFloat() - 0.5, r.nextFloat() - 0.5, r.nextFloat() - 0.5);
    if (i % 2) d.set((r.nextFloat() - 0.5) * 0.1, 1, 1 - r.nextFloat() * 0.02);
    return d.normalize();
  });
}

describe('tiles as numbers', () => {
  it('numbers every tile of the first levels once', () => {
    const seen = new Set<number>();
    for (let level = 0; level <= 4; level++)
      for (let face = 0; face < 6; face++)
        for (let y = 0; y < 1 << level; y++)
          for (let x = 0; x < 1 << level; x++)
            seen.add(tileNumber(tileKey(face as CubeFace, level, x, y)));
    const count = 6 * (1 + 4 + 16 + 64 + 256);
    expect(seen.size).toBe(count);
    expect(Math.min(...seen)).toBe(0);
    expect(Math.max(...seen)).toBe(count - 1);
  });

  it('names the tile of a direction', () => {
    for (const d of directions(3000))
      for (const level of [0, 3, 6, 9])
        expect(tileNumberAt(d, level)).toBe(tileNumber(tileForDirection(d, level)));
  });

  it('says a tile holds a direction’s surroundings only where it does', () => {
    const east = new Vec3d();
    const north = new Vec3d();
    const q = new Vec3d();
    let within = 0;
    let wrong = 0;
    for (const d of directions(20000))
      for (const [level, angle] of [
        [3, 2e-3],
        [6, 2e-3],
        [7, 2e-3],
        [8, 1.5e-4],
      ] as const) {
        const t = tileNumberWithin(d, level, angle);
        if (t < 0) continue;
        within++;
        east.set(0, 1, 0).cross(d).normalize();
        north.copy(d).cross(east);
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * 2 * Math.PI;
          q.copy(d)
            .addScaled(east, angle * Math.cos(a))
            .addScaled(north, angle * Math.sin(a))
            .normalize();
          if (tileNumberAt(q, level) !== t) wrong++;
        }
      }
    expect(wrong).toBe(0);
    // The shortcut is worth its test: most directions lie well inside their tile.
    expect(within).toBeGreaterThan(40000);
  });
});
