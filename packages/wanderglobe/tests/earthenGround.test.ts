/**
 * The ground of an earthen settlement (WP-2.210): its dust, tufts and stones lie where nobody
 * walks, the same twice, with every way and door left as it was; a northern plan has none; and the
 * dust's color lies between the open ground's and the soil's.
 */
import { describe, expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import { driftMesh, driftsByHouse } from '../src/render/world/city/drifts';
import { dustOf, soilTone } from '../src/render/world/city/dustTone';
import type { Tone } from '../src/render/world/city/dustTone';
import { segDist } from '../src/world/settlements/geom';
import { growSettlement } from '../src/world/settlements/grown';
import {
  DRESS_KINDS,
  DRIFT_FIELDS,
  DRIFT_OPEN,
  PLANT_FIELDS,
} from '../src/world/settlements/grown/dressing';
import { packFor, PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan } from '../src/world/settlements/grown/types';
import { Ground, Style } from '../src/world/settlements/types';
import { worldSwitches } from '../src/world/open/openWorld';
import { made, place } from './grownSites';

const earth = PACKS['earthen-courts']!;
const land = made(260, (x, y) => 40 + 0.03 * x + 3 * Math.sin(x / 70) * Math.cos(y / 90));
const site = place('test/earthen', 320, land);
const grow = (pack = earth): GrownPlan => growSettlement(site.input, site.patch, 7, pack);
const plan = grow();
const g = plan.grown;
const { plants, drifts } = g.dressing!;

function* rows(a: Float32Array, n: number): Generator<number[]> {
  for (let o = 0; o < a.length; o += n) yield [...a.subarray(o, o + n)];
}

describe('the dressing of an earthen settlement', () => {
  it('is there, finite, and the same twice', () => {
    expect(plants.length / PLANT_FIELDS).toBeGreaterThan(g.houses.length);
    expect(drifts.length / DRIFT_FIELDS).toBeGreaterThan(g.houses.length);
    expect([...plants, ...drifts].every(Number.isFinite)).toBe(true);
    for (const [kind] of rows(plants, PLANT_FIELDS)) expect(DRESS_KINDS[kind!]).toBeDefined();
    expect(grow().grown.dressing).toEqual(g.dressing);
  });

  it('leaves doors, ways, lanes and the feet of stairs free of plants and stones', () => {
    const { nodes, links } = g.walk;
    /** The least room, over what it must be, and where. */
    let least = Infinity;
    let where = '';
    for (const [kind, x, y] of rows(plants, PLANT_FIELDS) as Generator<[number, number, number]>) {
      const near = (d: number, what: string) => {
        if (d < least) [least, where] = [d, `${DRESS_KINDS[kind]} by a ${what} at ${x}, ${y}`];
      };
      for (const d of g.doors) near(Math.hypot(d.x - x, d.y - y) - 0.45, 'door');
      for (let i = 0; i + 1 < links.length; i += 2) {
        const [a, b] = [links[i]! * 3, links[i + 1]! * 3];
        near(segDist(x, y, nodes[a]!, nodes[a + 1]!, nodes[b]!, nodes[b + 1]!).d - 0.5, 'way');
      }
      // At a wall that stands on the lane a tuft may grow, never toward its middle.
      plan.streets.forEach(({ points: p }, k) => {
        for (let q = 0; q + 3 < p.length; q += 2) {
          const { d } = segDist(x, y, p[q]!, p[q + 1]!, p[q + 2]!, p[q + 3]!);
          near(d - 0.5 * g.streets[k]!.halfWidth, 'lane');
        }
      });
    }
    expect(least, where).toBeGreaterThan(0);
  });

  it('lays drifts against their own house, low enough to walk over', () => {
    for (const d of rows(drifts, DRIFT_FIELDS)) {
      const [k, x0, y0, x1, y1, reach, high, h0, h1, floor] = d as [
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
        number,
      ];
      const h = g.houses[k]!;
      const far = Math.hypot(h.halfLength, h.halfWidth) * 1.8 + 2;
      expect(Math.hypot(x0 - h.x, y0 - h.y)).toBeLessThan(far);
      expect(Math.hypot(x1 - h.x, y1 - h.y)).toBeLessThan(far);
      expect(reach).toBeLessThan(1.2);
      expect(Math.max(high, h0, h1)).toBeLessThan(0.45);
      if (floor > DRIFT_OPEN / 2) expect(Math.abs(floor - h.floorZ)).toBeLessThan(0.6);
    }
  });

  it('turns drifts into meshes that look up, near the ground, lighter at middle distance', () => {
    const ground = (x: number, y: number) =>
      40 + 0.03 * x + 3 * Math.sin(x / 70) * Math.cos(y / 90);
    const by = driftsByHouse(drifts);
    expect([...by.values()].flat().length).toBe(drifts.length / DRIFT_FIELDS);
    const [k, list] = [...by][0]!;
    const near = driftMesh(drifts, list, g.houses[k]!, ground, 0);
    const mid = driftMesh(drifts, list, g.houses[k]!, ground, 1);
    expect(mid.index.length).toBeLessThan(near.index.length);
    for (let i = 1; i < near.normal.length; i += 3) expect(near.normal[i]).toBeGreaterThan(0.15);
    expect([...near.position].every(Number.isFinite)).toBe(true);
    // No taller nor wider than its plan says by more than its swells.
    const high = Math.max(...list.map((o) => Math.max(...drifts.subarray(o + 6, o + 9))));
    const tall = (m: typeof near) => {
      let top = -Infinity;
      for (let i = 0; i < m.position.length; i += 3) {
        const [x, up, z] = m.position.subarray(i, i + 3) as unknown as [number, number, number];
        const h = g.houses[k]!;
        const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
        const z0 = ground(h.x + c * x + s * z, h.y + s * x - c * z) - h.floorZ;
        top = Math.max(top, up - z0);
      }
      return top;
    };
    // Those on a court's floor lie higher than the open ground by up to the plinth.
    expect(tall(near)).toBeLessThan(1.45 * high + 0.6);
  });

  it('comes with bare yards, and only where the walls are earthen', () => {
    const north = grow(PACKS['medieval-north']!);
    expect('dressing' in north.grown).toBe(false);
    expect(plan.blocks.some((b) => b.ground === Ground.Yard)).toBe(true);
    // Laid last, from a stream of its own: nothing drawn before it knows of it.
    expect(rng(7, 'settlements/grown/dressing')).toBeDefined();
  });
});

describe('a pack asked for by name', () => {
  it('takes the place of the style, and no style asks for it by itself', () => {
    expect(packFor({ style: Style.Arid, pack: 'earthen-courts' })?.id).toBe('earthen-courts');
    expect(packFor({ style: Style.Arid })).toBeNull();
    expect(packFor({ style: Style.Mediterranean })).toBeNull();
    expect(packFor({ style: Style.Nordic })?.id).toBe('medieval-north');
  });

  it('is asked for by ?earthen, off by default', () => {
    const at = (value: string | null) => worldSwitches((k) => (k === 'earthen' ? value : null));
    expect(at(null).earthen).toBe(false);
    expect(at('0').earthen).toBe(false);
    expect(at('').earthen).toBe(true);
    expect(at('1').earthen).toBe(true);
  });
});

describe('the dust', () => {
  const sand: Tone = [0.76, 0.37, 0.1];
  const grass: Tone = [0.27, 0.45, 0.09];
  const spread = (a: Tone, b: Tone) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  it('is mostly the desert on bare ground and mostly the soil under growth', () => {
    const dry = dustOf(sand, 28, 0.05);
    expect(spread(dry.seen, sand)).toBeLessThan(0.25);
    const green = dustOf(grass, 22, 0.5);
    expect(spread(green.seen, soilTone(22, 0.5))).toBeLessThan(spread(green.seen, grass));
    // Red where the terrain's own roads are red.
    expect(soilTone(22, 0.3, 0.9)[0]).toBeGreaterThan(2 * soilTone(22, 0.3, 0.9)[1]);
  });

  it('gives the terrain the tone that its own tint for moisture turns into the one seen', () => {
    const { seen, ground } = dustOf(sand, 28, 0.125);
    expect(ground[0] * 1.12).toBeCloseTo(seen[0], 6);
    expect(ground[2] * 0.9).toBeCloseTo(seen[2], 6);
  });
});
