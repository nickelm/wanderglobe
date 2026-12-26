/**
 * The ground the painted sea covers at high tide where no surface of water is drawn (`FloodReach`,
 * `LowSea.risenAt`) against the ground the world queries call under water: the picture and the walk
 * have to agree on where a body floats and how high.
 */
import { describe, expect, it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import { tileForDirection } from '../src/core/tiles';
import { HOUR, MINUTE } from '../src/core/units';
import type { Vec3d } from '../src/core/vec3d';
import { FloodReach, floodShare, paintedSea } from '../src/render/world/water/seaLevel';
import { groundOf, WorldQuery } from '../src/world/query';
import { tidePhase } from '../src/world/water/tides';
import { SAMPLE_RADIUS as R, samplePoint } from './helpers/channels';
import { input } from './waterSheets';

const here = samplePoint(2600, -900);
/** The first spring high water at the sample's coast. */
let HIGH = 0;
for (let t = 0; t < 16 * 24 * HOUR; t += 5 * MINUTE)
  if (tidePhase(here, t) > tidePhase(here, HIGH)) HIGH = t;

const clock = { t: HIGH };
const queryOver = (coast: NonNullable<typeof input.coast>, ground = input.ground) =>
  new WorldQuery({
    radius: R,
    ground: groundOf(ground, (d) => (ground(d) <= 0 ? 0 : null)),
    tide: { now: () => clock.t, coast },
  });
/** How much of the sea's rise reaches a direction, as the vertices of the tile there have it. */
function shareAt(reach: FloodReach, d: Readonly<Vec3d>, level: number): number {
  const t = tileForDirection(d, level);
  const { u, v } = directionToCubeFace(d);
  const n = 2 ** level;
  const [x, y] = [u * n - t.x, v * n - t.y];
  const packed = reach.tile(t);
  const f = (k: number) => floodShare(packed, k);
  return (f(0) * (1 - x) + f(1) * x) * (1 - y) + (f(2) * (1 - x) + f(3) * x) * y;
}

describe('the painted sea at high tide and the walk', () => {
  it('stand at one level, and cover the same ground by the sea', () => {
    const coast = input.coast!;
    const query = queryOver(coast);
    const reach = new FloodReach(coast, R, Infinity);
    let wet = 0;
    let dry = 0;
    for (const hours of [0, 1.5, 2.5]) {
      clock.t = HIGH + hours * HOUR;
      const eye = samplePoint(2400, -2500);
      const { rise, drop } = paintedSea(coast, eye, tidePhase(eye, clock.t))!;
      expect(drop).toBe(0);
      expect(rise).toBeCloseTo(query.seaLevel(eye), 6);
      for (let x = 1500; x < 2720; x += 20)
        for (let y = -3500; y < -1500; y += 250) {
          const d = samplePoint(x, y);
          const g = input.ground(d);
          const level = rise * shareAt(reach, d, 12);
          if (Math.abs(level - g) < 0.02) continue;
          const w = query.water(d)!;
          expect(w.kind, `${x}, ${y}: ground ${g}, paint ${level}`).toBe(level > g ? 'sea' : null);
          if (level > g) {
            wet++;
            expect(w.surface).toBeCloseTo(level, 1);
          } else dry++;
        }
    }
    expect(wet).toBeGreaterThan(200);
    expect(dry).toBeGreaterThan(200);
  });

  it('leave ground dry that lies as low but far from the sea', () => {
    // A plain 0.4 m over the sea, which begins at x = 0.
    const east = samplePoint(1000, 0).sub(samplePoint(-1000, 0)).normalize();
    const start = samplePoint(0, 0).dot(east) * R;
    const plain = (d: Readonly<Vec3d>) => (d.dot(east) * R > start ? -1 : 0.4);
    const coast = { tidalRange: () => 3, heightAt: plain };
    clock.t = HIGH;
    const query = queryOver(coast, plain);
    const reach = new FloodReach(coast, R, Infinity);
    // The lattice's cells: between a corner in reach and one out of it the paint slopes down.
    const cell = ((Math.PI / 2) * R) / 2 ** 10;
    for (let x = -5000; x < 0; x += 50) {
      const d = samplePoint(x, 0);
      const share = shareAt(reach, d, 11);
      if (x > -1500 + 1.5 * cell) {
        expect(share, `${x}`).toBe(1);
        expect(query.water(d)!.kind).toBe('sea');
      } else if (x < -1500 - 1.5 * cell) {
        expect(share, `${x}`).toBe(0);
        expect(query.water(d)!.kind).toBeNull();
      }
    }
  });
});
