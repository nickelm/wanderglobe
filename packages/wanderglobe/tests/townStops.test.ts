/** A review place in a grown settlement finds its door, its room or its street in the plan. */
import { describe, expect, it } from 'vitest';
import { TOWN_SIGHTS, townStop } from '../src/dev/townStops';
import type { TownSight } from '../src/dev/townStops';
import { Vec3d } from '../src/core/vec3d';
import { SettlementFrame } from '../src/world/settlements/frame';
import { growSettlement } from '../src/world/settlements/grown';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { House } from '../src/world/settlements/grown/types';
import { place, plain } from './grownSites';

const R = 1e6;
const site = place('town', 1500, plain());
const plan = growSettlement(site.input, site.patch, 1983, PACKS['medieval-north']!);
const frame = new SettlementFrame(plan.center, R);
const near = new Vec3d(...frame.toSphere(40, 60)).normalize();

/** The house a point is in, but for its eaves. */
const houseAt = (x: number, y: number): House | undefined =>
  plan.grown.houses.find((h) => {
    const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
    const [dx, dy] = [x - h.x, y - h.y];
    return Math.abs(c * dx + s * dy) < h.halfLength && Math.abs(c * dy - s * dx) < h.halfWidth;
  });

describe('a review place in a settlement', () => {
  it.each(TOWN_SIGHTS.filter((s) => s !== 'specialty' && s !== 'bell tower'))(
    'finds its %s',
    (sight: TownSight) => {
      const v = townStop(plan, R, sight, near, 1)!;
      expect(v).not.toBeNull();
      const [x, y] = frame.toPlane(v.spot.x, v.spot.y, v.spot.z);
      const [dx, dy] = [Math.sin(v.heading), Math.cos(v.heading)];
      const type = sight.split(' ')[0]!;
      if (sight.endsWith('room') || sight.endsWith('kitchen')) {
        const h = houseAt(x, y);
        expect(h?.type).toBe(type);
        expect(v.altitude).toBeCloseTo(h!.floorZ + 1.7, 6);
        expect(houseAt(x + 3 * dx, y + 3 * dy)).toBe(h);
        return;
      }
      expect(houseAt(x, y)).toBeUndefined();
      expect(v.altitude).toBeUndefined();
      const ahead = Array.from({ length: 40 }, (_, i) =>
        houseAt(x + (i * dx) / 2, y + (i * dy) / 2),
      );
      const first = ahead.find((h) => h);
      if (sight.endsWith('door') || sight === 'smithy') expect(first?.type).toBe(type);
      if (sight === 'street') expect(first).toBeUndefined();
    },
  );

  it('finds the bell tower of a large town alone, over the roofs (WP-2.251)', () => {
    const big = place('large town', 4200, plain());
    const grown = growSettlement(big.input, big.patch, 1983, PACKS['medieval-north']!);
    const f = new SettlementFrame(grown.center, R);
    const v = townStop(grown, R, 'bell tower', new Vec3d(...f.toSphere(0, 0)).normalize(), 0)!;
    const hall = grown.grown.houses.find((h) => h.type === 'guildhall')!;
    expect(hall.tower).toBe(true);
    const [x, y] = f.toPlane(v.spot.x, v.spot.y, v.spot.z);
    expect(Math.sin(v.heading)).toBeCloseTo((hall.x - x) / Math.hypot(hall.x - x, hall.y - y), 5);
    expect(v.pitch).toBeGreaterThan(0);
    expect(plan.grown.houses.some((h) => h.tower)).toBe(false);
    expect(townStop(plan, R, 'bell tower', near, 0)).toBeNull();
  });

  it('has none where the settlement has not what it shows', () => {
    const bare = { ...plan, grown: { ...plan.grown, houses: [], doors: [], places: [] } };
    expect(townStop(bare, R, 'inn door', near, 0)).toBeNull();
    expect(townStop(bare, R, 'smithy', near, 0)).toBeNull();
    expect(townStop(bare, R, 'notice board', near, 0)).toBeNull();
  });
});
