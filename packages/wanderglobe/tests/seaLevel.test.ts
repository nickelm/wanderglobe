/**
 * The painted sea at low tide (`render/world/water/seaLevel.ts`): it lies under the water's surface
 * wherever that is drawn, at no other time does it leave its level, and it gives way without a step.
 */
import { describe, expect, it } from 'vitest';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { LOW_SEA, LowSea, paintedSea, seaDrop } from '../src/render/world/water/seaLevel';
import { SHEET_LOD } from '../src/render/world/water/surface/sheetTiles';
import { localFrame } from '../src/world/edits/frame';
import { tideMove, tideShare } from '../src/world/water/tides';

const R = PLANET_RADIUS;
const eye = new Vec3d(0.3, 0.5, 0.8).normalize();
const { east, north } = localFrame(eye);
const spot = (e: number, n: number) =>
  eye
    .clone()
    .addScaled(east, e / R)
    .addScaled(north, n / R)
    .normalize();
/** A coast whose range grows by a meter in 3 km. */
const coast = {
  tidalRange: (d: Readonly<Vec3d>) => 4 + (d.dot(east) * R) / 3000 - (d.dot(north) * R) / 9000,
};

describe('the painted sea at low tide', () => {
  it('stays where it is at mean tide, over it, and without a coast', () => {
    expect(seaDrop(coast, eye, R, 0)).toBeNull();
    expect(seaDrop(coast, eye, R, 0.7)).toBeNull();
    expect(seaDrop(coast, eye, R, Number.NaN)).toBeNull();
    expect(seaDrop(undefined, eye, R, -1)).toBeNull();
  });

  it('sinks under the water’s surface at every place and height near the eye', () => {
    for (const tide of [-1, -0.5, -0.05]) {
      const { drop, high } = seaDrop(coast, eye, R, tide)!;
      for (let e = -6500; e <= 6500; e += 1300)
        for (let n = -6500; n <= 6500; n += 1300) {
          if (Math.hypot(e, n) > LOW_SEA.range[1]) continue;
          const range = coast.tidalRange(spot(e, n));
          for (let level = 0; level < 4; level += 0.25) {
            const surface = -tide * 0.5 * range * tideShare(level, range);
            const paint = drop * Math.min(1, Math.max(0, 1 - level / high));
            expect(paint, `${e}, ${n} at ${level} m, tide ${tide}`).toBeGreaterThanOrEqual(surface);
          }
        }
      // But not much farther than the widest range asks.
      expect(drop).toBeLessThan(-tide * 0.5 * (4 + 7000 / 2800) * 1.1 + 0.1);
    }
  });

  it('moves without a step as the tide turns and the eye travels', () => {
    let last = 0;
    for (let tide = -0.001; tide > -1; tide -= 0.001) {
      const { drop } = seaDrop(coast, eye, R, tide)!;
      expect(drop - last).toBeGreaterThan(0);
      expect(drop - last).toBeLessThan(0.01);
      last = drop;
    }
    last = seaDrop(coast, eye, R, -1)!.drop;
    for (let e = 10; e < 3000; e += 10) {
      const { drop } = seaDrop(coast, spot(e, 0), R, -1)!;
      expect(Math.abs(drop - last)).toBeLessThan(0.01);
      last = drop;
    }
  });

  it('sinks as far out as the sheets of water reach, and no farther', () => {
    // The sheets give way to the paint between 60 and 95% of their range.
    expect(LOW_SEA.range[0]).toBeCloseTo(0.6 * SHEET_LOD.range, 6);
    expect(LOW_SEA.range[1]).toBeCloseTo(0.95 * SHEET_LOD.range, 6);
  });

  it('starts, and is put back, at no drop at all', () => {
    const low = new LowSea();
    expect(low.drop.value).toBe(0);
    low.set({ drop: 2, high: 2.2 });
    expect([low.drop.value, low.high.value]).toEqual([2, 2.2]);
    low.set({ drop: 0, high: 2.2, rise: 1.5 });
    // High tide: the sea stands over its level, and nothing has sunk.
    expect([low.drop.value, low.sunk]).toEqual([-1.5, 0]);
    low.set(null);
    expect([low.drop.value, low.sunk]).toEqual([0, 0]);
    expect(low.high.value).toBeGreaterThan(0);
  });
});

describe('the painted sea where no surface of its own is drawn over it', () => {
  it('stands at the level a body floats at, under the mean and over it', () => {
    expect(paintedSea(coast, eye, 0)).toBeNull();
    expect(paintedSea(null, eye, -1)).toBeNull();
    for (const tide of [-1, -0.4, 0.4, 1]) {
      const { drop, rise, high } = paintedSea(coast, eye, tide)!;
      expect(Math.min(drop, rise)).toBe(0);
      const range = coast.tidalRange(eye);
      for (let level = 0; level < 4; level += 0.25) {
        // As `LowSea.sink` moves a deep vertex.
        const share = Math.min(1, Math.max(0, 1 - level / high));
        expect((rise - drop) * share).toBeCloseTo(tideMove(level, 100, range, tide, 1), 9);
      }
    }
  });
});
