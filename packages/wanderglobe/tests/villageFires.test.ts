/**
 * What lights a village by night, by its people (P-098, WP-2.297): the Norse burn a great fire in
 * the open middle and a basket of fire at each way in, the English set lamps close along their
 * streets and a pair at each way in.
 */
import { describe, expect, it } from 'vitest';
import {
  LANTERN_LIGHTS,
  LANTERN_LOOK,
  LanternLights,
} from '../src/render/world/city/lanternLights';
import { burnsAt, OPEN_LIGHT, openFiresOf, waver } from '../src/render/world/city/openFires';
import { SettlementFrame } from '../src/world/settlements/frame';
import { defaultPast, finishedGround, growSettlement } from '../src/world/settlements/grown';
import { lampStep } from '../src/world/settlements/grown/night';
import { kitOf, PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan, House } from '../src/world/settlements/grown/types';
import { bay, hillside, place, recorded, valley } from './grownSites';
import type { Site } from './grownSites';

const grow = (id: string, { input, patch }: Site): GrownPlan =>
  growSettlement({ ...input, people: id }, patch, 5, PACKS[id]!);
const sites: [string, () => Site][] = [
  ['on a bay', () => place('bay', 220, bay(), { port: true })],
  ['in a valley', () => place('valley', 320, valley())],
  ['on a slope', () => place('slope', 260, hillside())],
  ['a walled town', () => recorded(69)],
];
const of = (p: GrownPlan, part: string) => p.grown.props.filter((q) => q.part === part);

/** How far a point is from a house's walls (m). */
function toHouse(h: House, x: number, y: number): number {
  const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
  const [dx, dy] = [x - h.x, y - h.y];
  return Math.hypot(
    Math.max(0, Math.abs(c * dx + s * dy) - h.halfLength),
    Math.max(0, Math.abs(c * dy - s * dx) - h.halfWidth),
  );
}
const nearest = (p: GrownPlan, x: number, y: number): number =>
  Math.min(...p.grown.houses.map((h) => toHouse(h, x, y)));

describe('Norse fires', () => {
  for (const [at, site] of sites) {
    const { input, patch } = site();
    const plan = grow('norse-longhouses', { input, patch });
    const ground = finishedGround(plan, patch);
    it(`burn in a village ${at}, clear of its houses`, () => {
      const great = of(plan, 'fire-ring');
      expect(great).toHaveLength(1);
      const [fire] = great;
      expect(nearest(plan, fire!.x, fire!.y)).toBeGreaterThan(6.4);
      // People sit round it, and come to it.
      const seats = of(plan, 'log-seat');
      expect(seats.length).toBeGreaterThan(2);
      for (const q of seats) {
        const d = Math.hypot(q.x - fire!.x, q.y - fire!.y);
        expect(d).toBeGreaterThan(2.3);
        expect(d).toBeLessThan(4);
      }
      // All of it lies on the ground, on a slope too: no end of a log is buried or hangs.
      for (const q of [fire!, ...seats])
        for (const u of [-1, 1]) {
          const [x, y] = [q.x + u * Math.cos(q.angle), q.y + u * Math.sin(q.angle)];
          expect(Math.abs(q.z + u * q.grade - ground(x, y))).toBeLessThan(0.12);
        }
      const places = plan.grown.places.filter((q) => q.kind === 'great fire');
      expect(places).toHaveLength(1);
      expect(Math.hypot(places[0]!.x - fire!.x, places[0]!.y - fire!.y)).toBeLessThan(3);
      const baskets = of(plan, 'fire-basket');
      expect(baskets.length).toBeGreaterThan(0);
      expect(baskets.length).toBeLessThan(5);
      for (const q of baskets) expect(nearest(plan, q.x, q.y)).toBeGreaterThan(3.9);
      // No tree's crown hangs over it.
      for (const t of plan.grown.props.filter((q) => q.part.startsWith('tree:')))
        expect(Math.hypot(t.x - fire!.x, t.y - fire!.y)).toBeGreaterThan(5);
    });
  }

  it('are the same twice, and the drawn fires are where the plan has them', () => {
    const [a, b] = [0, 1].map(() => grow('norse-longhouses', place('valley', 320, valley())));
    expect(a!.grown.props).toEqual(b!.grown.props);
    const kit = kitOf(PACKS['norse-longhouses']!);
    const frame = new SettlementFrame([0, 0.6, 0.8], 500_000);
    const fires = openFiresOf(kit, a!.grown.props, frame);
    expect(fires.filter((f) => f.great)).toHaveLength(1);
    expect(fires.length).toBe(1 + of(a!, 'fire-basket').length);
    for (const f of fires) {
      // along × out points up.
      const up = f.along.clone().cross(f.out);
      const at = f.at;
      const l = at.length();
      expect((up.x * at.x + up.y * at.y + up.z * at.z) / l).toBeCloseTo(1, 4);
      expect(l - 500_000).toBeCloseTo(f.z, 2);
    }
    expect(openFiresOf(kitOf(PACKS['celtic-greens']!), of(a!, 'well-roofed'), frame)).toEqual([]);
  });

  it('do not burn where nobody lives', () => {
    const { input, patch } = place('valley', 320, valley());
    const pack = PACKS['norse-longhouses']!;
    const past = defaultPast(input, patch, 5);
    const emptied = past.presentYear - 120;
    past.state = 'ruined';
    past.population = [
      ...past.population.filter((p) => p.year < emptied),
      { year: emptied, people: 0 },
      { year: past.presentYear, people: 0 },
    ];
    const dead = growSettlement({ ...input, people: pack.id }, patch, 5, pack, { past });
    const lived = dead.grown.houses.filter(
      (h) => h.state !== 'ruined' && h.state !== 'abandoned' && h.state !== 'burnt',
    );
    expect(dead.grown.houses.length).toBeGreaterThan(20);
    expect(lived.length).toBeLessThan(dead.grown.houses.length / 2);
    expect(of(dead, 'fire-ring')).toHaveLength(0);
    expect(of(dead, 'fire-basket')).toHaveLength(0);
  });
});

describe('English lamps', () => {
  it('stand closer than the dark between them, and in pairs at the ways in', () => {
    const pack = PACKS['medieval-north']!;
    expect(lampStep(pack, 'main')).toBe(30);
    expect(lampStep(pack, 'street')).toBe(45);
    expect(lampStep(pack, 'path')).toBe(Infinity);
    expect(lampStep(PACKS['celtic-greens']!, 'main')).toBe(Infinity);
    for (const [at, site] of sites.slice(0, 3)) {
      const plan = grow('medieval-north', site());
      const posts = of(plan, 'lantern-post');
      expect(of(plan, 'fire-ring'), at).toHaveLength(0);
      const pairs = posts.filter((a) =>
        posts.some((b) => b !== a && Math.hypot(a.x - b.x, a.y - b.y) < 11),
      );
      expect(pairs.length, at).toBeGreaterThan(1);
    }
  });
});

describe('the light of an open fire', () => {
  it('sinks to embers after midnight, a basket burning until dawn', () => {
    for (const h of [18, 21, 23.9, 0.1]) expect(burnsAt(true, h)).toBe(1);
    expect(burnsAt(true, 2)).toBeLessThan(0.8);
    for (const h of [3.5, 5, 7]) expect(burnsAt(true, h)).toBeCloseTo(OPEN_LIGHT.embers, 5);
    for (const h of [18, 0, 5]) expect(burnsAt(false, h)).toBe(1);
    for (let t = 0; t < 60; t += 0.3)
      expect(Math.abs(waver(t, 0.4) - 1)).toBeLessThanOrEqual(OPEN_LIGHT.flicker + 1e-9);
  });

  it('comes before the lanterns no farther off than it reaches', () => {
    const lights = new LanternLights();
    lights.begin();
    for (let i = 0; i < 2 * LANTERN_LIGHTS; i++) lights.add(20 + i, 0, 0);
    lights.add(0, 0, 34, OPEN_LIGHT.color, { end: 20, strength: 3 });
    lights.finish(1);
    expect(lights.count).toBe(LANTERN_LIGHTS);
    const first = lights.values[0]!;
    expect(first.z).toBe(34);
    expect(first.w).toBeCloseTo(3 * Math.min(1, (36 - (34 * 11) / 20) / 9), 5);
    expect(lights.values[LANTERN_LIGHTS]!.w).toBe(-20);
    expect(lights.values[LANTERN_LIGHTS + 1]!.w).toBe(LANTERN_LOOK.end);
  });
});
