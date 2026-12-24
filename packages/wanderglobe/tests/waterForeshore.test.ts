import { describe, expect, it } from 'vitest';
import { cubeFaceUvToDirection } from '../src/core/coords';
import type { CubeFace } from '../src/core/coords';
import { Vec3d } from '../src/core/vec3d';
import { Coast } from '../src/world/water/coast';
import { FORESHORE, foreshoreHeight, tideWords } from '../src/world/water/foreshore';

describe('the ground between the tides', () => {
  it('is a rising map of the height that keeps the shoreline and the ground beyond', () => {
    for (const range of [0.15, 1, 3.5, 9])
      for (const k of [FORESHORE.least, 0.5, 1]) {
        let last = -Infinity;
        for (let h = -150; h <= 150; h += 0.05) {
          const g = foreshoreHeight(h, range, k);
          expect(g).toBeGreaterThan(last);
          expect(Math.sign(g)).toBe(Math.sign(h));
          expect(Math.abs(g)).toBeLessThanOrEqual(Math.abs(h) + 1e-12);
          last = g;
        }
        expect(foreshoreHeight(0, range, k)).toBe(0);
        // The flat ends at high and at low water; the ground is itself again further up.
        const top = (0.5 * range) / k;
        expect(foreshoreHeight(top, range, k)).toBeCloseTo(0.5 * range, 9);
        const back = FORESHORE.back * top;
        expect(foreshoreHeight(back + 1, range, k)).toBe(back + 1);
        expect(foreshoreHeight(-back - 1, range, k)).toBe(-back - 1);
      }
  });

  it('packs the coast’s tide into the free bits, gentler where the waves are small', () => {
    // One ocean with a round continent, and a sound between it and a long island on one side.
    const n = 128;
    const R = 500_000;
    const height = new Float32Array(6 * n * n);
    const d = new Vec3d();
    for (let c = 0; c < height.length; c++) {
      const face = Math.floor(c / (n * n)) as CubeFace;
      cubeFaceUvToDirection(face, ((c % n) + 0.5) / n, ((Math.floor(c / n) % n) + 0.5) / n, d);
      const island = d.x > 0.2 && d.z > 0.44 && d.z < 0.5;
      height[c] = d.z > 0.55 || island ? 60 : d.z > 0.4 ? -20 : -400;
    }
    const coast = new Coast(height, n, R, 'foreshore');
    const words = tideWords(coast, height, n);
    expect(tideWords(coast, height, n)).toEqual(words);
    const at = (x: number, y: number, z: number): { range: number; gentle: number } => {
      const l = Math.hypot(x, y, z);
      let best = -1;
      let near = -2;
      for (let c = 0; c < height.length; c++) {
        const face = Math.floor(c / (n * n)) as CubeFace;
        cubeFaceUvToDirection(face, ((c % n) + 0.5) / n, ((Math.floor(c / n) % n) + 0.5) / n, d);
        const dot = (d.x * x + d.y * y + d.z * z) / l;
        if (dot > near) {
          near = dot;
          best = c;
        }
      }
      const w = words[best]!;
      expect(w & ~0xf0ff00).toBe(0);
      const p = new Vec3d(x / l, y / l, z / l);
      const range = ((w >> 8) & 255) * FORESHORE.unit;
      expect(Math.abs(range - coast.tidalRange(p))).toBeLessThan(0.35 * coast.tidalRange(p) + 0.05);
      return { range, gentle: ((w >> 20) & 15) / 15 };
    };
    const sound = at(0.854, 0, 0.52);
    const open = at(-0.842, 0, 0.54);
    expect(sound.gentle).toBeGreaterThan(open.gentle + 0.2);
  });
});
