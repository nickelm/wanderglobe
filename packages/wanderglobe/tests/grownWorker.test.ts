/**
 * A grown settlement on its way to the world view (P-065): the planner's core grows it when it is
 * handed the ground, its packed plan carries it, and a body meets its houses, walls and trees.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '../src/core/vec3d';
import { CityCore } from '../src/workers/cityCore';
import type { FromCityWorker, ToCityWorker } from '../src/workers/cityProtocol';
import type { Solid } from '../src/world/obstacles/solid';
import { townSolids } from '../src/world/obstacles/solids';
import { SettlementFrame } from '../src/world/settlements/frame';
import { BUILDING_FIELDS } from '../src/world/settlements/pack';
import type { PackedPlan } from '../src/world/settlements/pack';
import { Style } from '../src/world/settlements/types';
import { recorded } from './grownSites';

const R = 1e6;
const site = recorded(386);
const N = 8;

function plan(style: Style, ground: boolean): PackedPlan {
  const core = new CityCore();
  core.handle({
    type: 'init',
    radius: R,
    seed: 1983,
    fieldSeed: 1983,
    n: N,
    height: new Float32Array(6 * N * N).fill(20),
    lake: new Float32Array(6 * N * N),
  } as ToCityWorker);
  const { ground: _g, ...input } = site.input;
  const { reply } = core.handle({
    type: 'plan',
    id: 1,
    input: { ...input, style },
    shore: null,
    ...(ground ? { patch: site.patch } : {}),
  });
  return (reply as Extract<FromCityWorker, { type: 'plan' }>).plan;
}

describe('the planner’s core', () => {
  const grown = plan(Style.Nordic, true);

  it('grows a settlement of a style with a pack on the ground it is handed', () => {
    const g = grown.grown!;
    expect(g.grown.houses.length).toBeGreaterThan(60);
    expect(grown.buildings.length / BUILDING_FIELDS).toBe(g.grown.houses.length);
    // What the arrays hold does not travel twice.
    expect([g.buildings.length, g.blocks.length, g.parcels.length]).toEqual([0, 0, 0]);
    expect(structuredClone(grown).grown!.grown.houses).toEqual(g.grown.houses);
  });

  it('gives the same plan each time', () => {
    expect(plan(Style.Nordic, true)).toEqual(grown);
  });

  it('plans by wards without the ground, and for a style without a pack', () => {
    expect(plan(Style.Nordic, false).grown).toBeUndefined();
    expect(plan(Style.Mediterranean, true).grown).toBeUndefined();
  });

  it('is solid where its houses stand and open before their doors', () => {
    const g = grown.grown!.grown;
    const solids: Solid[] = [];
    const never = () => {
      throw new Error('a grown plan stands at its own heights');
    };
    expect(townSolids(grown, R, { x: 0, y: 0, reach: 2000 }, never, (s) => solids.push(s))).toBe(
      true,
    );
    const frame = new SettlementFrame(grown.center, R);
    const hit = (x: number, y: number, h: number): Solid | undefined => {
      const out: [number, number, number] = [0, 0, 0];
      frame.toSphere(x, y, out);
      const d = new Vec3d(...out);
      return solids.find((s) => {
        if (s.cls !== 'block' || h < s.base || h > s.top) return false;
        const q = d.clone().addScaled(s.at, -1);
        if (s.radius > 0) return q.length() * R < s.radius;
        return (
          Math.abs(q.dot(s.ax)) * R < s.halfLength && Math.abs(q.dot(s.side)) * R < s.halfWidth
        );
      });
    };
    for (const h of g.houses) {
      if (h.state !== 'sound' || g.doors.some((d) => d.enters && g.houses[d.house] === h)) continue;
      expect(hit(h.x, h.y, h.floorZ + 1), h.id).toBeDefined();
    }
    const blocked = g.doors.filter((d) => hit(d.x + 0.6 * d.outX, d.y + 0.6 * d.outY, d.z + 1));
    expect(
      blocked.map((d) => `${d.id}: ${hit(d.x + 0.6 * d.outX, d.y + 0.6 * d.outY, d.z + 1)!.what}`),
    ).toEqual([]);
  });
});
