/** What people keep about their houses (P-065, stage 5): where it stands, and that it is there. */
import { describe, expect, it } from 'vitest';
import kitJson from '../src/data/settlements/medieval-north.kit.json';
import { pointInPoly, segDist } from '../src/world/settlements/geom';
import { defaultPast, finishedGround, growSettlement } from '../src/world/settlements/grown';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { patchWater } from '../src/world/settlements/grown/groundPatch';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { footprint, footprintsMeet } from '../src/world/settlements/grown/lines';
import { PACKS } from '../src/world/settlements/grown/packs';
import { houseSolids } from '../src/world/settlements/grown/solids';
import type { GrownPlan, Prop } from '../src/world/settlements/grown/types';
import { scarred } from '../tools/grownScars';
import { place, plain, recorded } from './grownSites';
import type { Site } from './grownSites';

const SEED = 1983;
const NORTH = PACKS['medieval-north']!;
const kit = kitJson as unknown as KitManifest;
const FLOATS = new Set(['pier-bay', 'rowboat']);
/** Gates stand over their streets. */
const GATES = new Set(['town-gate', 'palisade-gate']);

const sites: [string, () => Site][] = [
  ['a town on the plain', () => place('town', 3000, plain())],
  ['a hamlet', () => place('hamlet', 40, plain(), { arterials: [] })],
  ['Bedeirstad, by a bay', () => recorded(386)],
  ['Krunness, a hill village', () => recorded(840)],
];
const grown = new Map<string, { site: Site; plan: GrownPlan }>();
const planOf = (name: string, make: () => Site): { site: Site; plan: GrownPlan } => {
  let g = grown.get(name);
  if (!g) {
    const site = make();
    grown.set(name, (g = { site, plan: growSettlement(site.input, site.patch, SEED, NORTH) }));
  }
  return g;
};

/** The ground a prop's own box covers: a tree's trunk, a kit part's collision boxes' reach. */
function foot(p: Prop) {
  if (p.part.includes(':')) return footprint(p.x, p.y, p.angle, 0.3 * p.scale, 0.3 * p.scale);
  const { size } = kit.parts[p.part]!;
  return footprint(p.x, p.y, p.angle, 0.45 * size[0] * p.stretch * p.scale, 0.12);
}
const count = (plan: GrownPlan, start: string): number =>
  plan.grown.props.filter((p) => p.part.startsWith(start)).length;

describe.each(sites)('the life of %s', (name, make) => {
  it('stands clear of houses, streets and doors, on dry ground', () => {
    const { site, plan } = planOf(name, make);
    const ground = finishedGround(plan, site.patch);
    const g = plan.grown;
    const houses = g.houses.map((h) => footprint(h.x, h.y, h.angle, h.halfLength, h.halfWidth));
    const steps = g.houses.flatMap((h) => {
      const c = Math.cos(h.angle);
      const s = Math.sin(h.angle);
      return composeHouse(h, NORTH, kit, g.past.stone).doors.map((d) => {
        const [ox, oy] = [c * d.out[0] + s * d.out[2], s * d.out[0] - c * d.out[2]];
        const x = h.x + c * d.at[0] + s * d.at[2] + 0.8 * ox;
        const y = h.y + s * d.at[0] - c * d.at[2] + 0.8 * oy;
        return footprint(x, y, Math.atan2(oy, ox), 0.6, 0.35);
      });
    });
    const wrong: string[] = [];
    for (const p of g.props) {
      if (!p.part.includes(':')) expect(kit.parts[p.part], p.part).toBeDefined();
      if (FLOATS.has(p.part) || GATES.has(p.part)) continue;
      const at = `${p.part} at ${p.x.toFixed(1)}, ${p.y.toFixed(1)}`;
      const f = foot(p);
      if (patchWater(site.patch, p.x, p.y)) wrong.push(`${at} in the water`);
      if (Math.abs(p.z - ground(p.x, p.y)) > 0.5) wrong.push(`${at} off the ground`);
      if (!p.solid) continue;
      if (houses.some((h) => footprintsMeet(f, h, -0.02))) wrong.push(`${at} in a house`);
      if (p.part !== 'garden-gate' && steps.some((d) => footprintsMeet(f, d, -0.02)))
        wrong.push(`${at} before a door`);
      plan.streets.forEach((s, k) => {
        const half = g.streets[k]!.halfWidth - 0.05;
        for (let i = 0; i + 3 < s.points.length; i += 2)
          if (
            segDist(p.x, p.y, s.points[i]!, s.points[i + 1]!, s.points[i + 2]!, s.points[i + 3]!)
              .d < half
          ) {
            wrong.push(`${at} in ${g.streets[k]!.name}`);
            break;
          }
      });
    }
    expect(wrong).toEqual([]);
  });

  it('opens its garden gates away from the porches', () => {
    const { plan } = planOf(name, make);
    const g = plan.grown;
    const walls = g.houses.flatMap((h) =>
      houseSolids(h, composeHouse(h, NORTH, kit, g.past.stone))
        .filter((q) => q.cls === 'block')
        .map((q) => footprint(q.x, q.y, q.angle, q.halfLength, q.halfWidth)),
    );
    const { at, half } = kit.parts['garden-gate']!.solids![2]!;
    /** Whether a body, 0.56 m wide, has no way between the open leaf and a house. */
    const tight = (p: Prop, angle: number): boolean => {
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      const [u, v] = [at[0] * p.stretch, at[2]];
      const x = p.x + c * u + s * v;
      const y = p.y + s * u - c * v;
      const f = footprint(x, y, angle, half[0] * p.stretch, half[2]);
      return walls.some((w) => footprintsMeet(f, w, 0.6));
    };
    const gates = g.props.filter((p) => p.part === 'garden-gate');
    // Between two houses neither side may have the room.
    const wrong = gates.filter((p) => tight(p, p.angle) && !tight(p, p.angle + Math.PI));
    expect(wrong.map((p) => `${p.x.toFixed(1)}, ${p.y.toFixed(1)}`)).toEqual([]);
    expect(gates.filter((p) => tight(p, p.angle)).length).toBeLessThanOrEqual(
      0.02 * gates.length + 1,
    );
  });

  it('has fences, gardens and wood in measure to its people', () => {
    const { plan } = planOf(name, make);
    const homes = plan.grown.houses.filter((h) => h.type !== 'shed').length;
    expect(count(plan, 'garden-bed')).toBeGreaterThan(0.5 * homes);
    expect(count(plan, 'fence') + count(plan, 'hedge') + count(plan, 'yard-wall')).toBeGreaterThan(
      3 * homes,
    );
    expect(count(plan, 'woodpile')).toBeGreaterThan(0.2 * homes);
    expect(count(plan, 'tree:')).toBeGreaterThan(0.3 * homes);
    expect(plan.grown.hearths.length / 3).toBeGreaterThan(0.6 * homes);
    // Nobody's yard holds more than a street can draw.
    expect(plan.grown.props.length).toBeLessThan(45 * homes);
  });

  it('is the same twice', () => {
    const { site, plan } = planOf(name, make);
    const again = growSettlement(site.input, site.patch, SEED, NORTH);
    expect(again.grown.props).toEqual(plan.grown.props);
    expect(again.grown.lanterns).toEqual(plan.grown.lanterns);
  });
});

describe('the wall', () => {
  it('closes its ring: bays from tower to tower, gates over the streets, their fronts outward', () => {
    const { plan } = planOf(...sites[0]!);
    const wall = plan.wall!;
    const of = (part: string): Prop[] => plan.grown.props.filter((p) => p.part === part);
    expect(of('town-gate')).toHaveLength(wall.gates.length);
    expect(of('town-wall-tower')).toHaveLength(wall.towers.length);
    const bays = of('town-wall-bay');
    const length = bays.reduce((n, p) => n + 7.2 * p.stretch * p.scale, 0);
    expect(length).toBeGreaterThan(wall.length);
    expect(length).toBeLessThan(wall.length * 1.03);
    const cx = wall.gates.reduce((n, g) => n + g.x, 0) / wall.gates.length;
    const cy = wall.gates.reduce((n, g) => n + g.y, 0) / wall.gates.length;
    for (const p of [...bays, ...of('town-gate')])
      expect(Math.sin(p.angle) * (p.x - cx) - Math.cos(p.angle) * (p.y - cy)).toBeGreaterThan(0);
  });

  it('is of timber round a smaller town, and shows a siege', () => {
    const small = place('small', 1300, plain());
    const p = growSettlement(small.input, small.patch, SEED, NORTH);
    expect(p.grown.palisade).toBe(true);
    const parts = new Set(p.grown.props.map((q) => q.part));
    expect(parts.has('palisade-bay') && parts.has('palisade-gate')).toBe(true);
    expect(parts.has('town-wall-bay')).toBe(false);
    const { site } = planOf(...sites[0]!);
    const past = scarred(defaultPast(site.input, site.patch, SEED));
    const hurt = growSettlement(site.input, site.patch, SEED, NORTH, { past });
    const gaps = hurt.grown.wallMarks!.filter((m) => m.kind === 'breached');
    expect(gaps.length).toBeGreaterThan(0);
    expect(hurt.grown.props.filter((q) => q.part === 'town-wall-ruin')).toHaveLength(
      2 * gaps.length,
    );
    for (const g of gaps)
      for (const q of hurt.grown.props)
        if (q.part === 'town-wall-bay')
          expect(Math.hypot(q.x - g.x, q.y - g.y)).toBeGreaterThan(g.length / 2);
  });
});

describe('the middle of a place', () => {
  it('has a well, and stalls and lanterns on a market', () => {
    const { plan } = planOf(...sites[0]!);
    const market = plan.grown.plots.find((p) => p.use === 'market')!;
    const on = (part: string): number =>
      plan.grown.props.filter((p) => p.part === part && pointInPoly(p.x, p.y, market.polygon))
        .length;
    expect(on('well-roofed')).toBe(1);
    expect(on('market-stall')).toBeGreaterThan(3);
    expect(count(plan, 'lantern-post')).toBeGreaterThan(10);
  });

  it('has a tree on the green and piers at the quay', () => {
    const { plan } = planOf(...sites[2]!);
    const green = plan.grown.plots.find((p) => p.use === 'green')!;
    expect(
      plan.grown.props.some(
        (p) => p.part.startsWith('tree:') && pointInPoly(p.x, p.y, green.polygon),
      ),
    ).toBe(true);
    expect(count(plan, 'pier-bay')).toBeGreaterThan(8);
    expect(count(plan, 'rowboat')).toBeGreaterThan(1);
  });

  it('keeps no props the pack does not ask for', () => {
    const site = place('modern', 500, plain());
    const plan = growSettlement(site.input, site.patch, SEED, PACKS.modern!);
    for (const p of plan.grown.props) expect(p.part).toMatch(/^(tree|plant):/);
  });
});

describe('a road that ends at the middle of the place', () => {
  // As the roads of the world do: each begins or ends at the settlement's own point.
  const bend = (x: number): number => 9 * Math.sin(x / 35) * Math.min(1, Math.abs(x) / 60);
  const line: number[] = [];
  for (let x = -900; x <= 0; x += 10) line.push(x, bend(x));
  it.each([
    ['ends', line],
    ['begins', line.map((_, i) => line[line.length - 2 - i + 2 * (i % 2)]!)],
  ])('is its main street, bends and all, where it %s there', (_, points) => {
    const { input, patch } = place('road', 1500, plain(), {
      arterials: [{ points, roadClass: 1 }],
      laid: [{ points, half: 2.5 }],
    });
    const plan = growSettlement(input, patch, SEED, NORTH);
    const off = points
      .filter((_, i) => i % 2 === 0)
      .map((x, i) => [x, points[2 * i + 1]!] as const)
      .filter(([x]) => x > -250 && x < -60)
      .map(([x, y]) =>
        Math.min(
          ...plan.streets.map(({ points: p }) => {
            let d = Infinity;
            for (let i = 0; i + 3 < p.length; i += 2)
              d = Math.min(d, segDist(x, y, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!).d);
            return d;
          }),
        ),
      );
    expect(off.length).toBeGreaterThan(15);
    expect(Math.max(...off)).toBeLessThan(0.5);
  });
});

describe('a laid road that leaves its simplified line by a few meters', () => {
  // Wider than the street and beside it, as the simplified line and the wear of carts leave it.
  const line: number[] = [];
  for (let x = -900; x <= 900; x += 12) line.push(x, 3 * Math.sin(x / 40));
  const more = {
    arterials: [{ points: [-900, 0, 0, 0, 900, 0], roadClass: 0 }],
    laid: [{ points: line, half: 4 }],
  };
  const grow = (laid: boolean): GrownPlan => {
    const { input, patch } = place('road', 1500, plain(), laid ? more : { ...more, laid: [] });
    return growSettlement(input, patch, SEED, NORTH);
  };
  const away = (x: number, y: number): number => {
    let d = Infinity;
    for (let i = 0; i + 3 < line.length; i += 2)
      d = Math.min(d, segDist(x, y, line[i]!, line[i + 1]!, line[i + 2]!, line[i + 3]!).d);
    return d;
  };
  const off = (p: Prop): number => away(p.x, p.y);
  const stands = (p: Prop): boolean => p.part.startsWith('tree:') || p.part === 'lantern-post';

  it('has no tree and no lantern on its paving, and keeps its avenue', () => {
    const [before, after] = [grow(false), grow(true)].map((p) => p.grown.props.filter(stands));
    expect(before!.filter((p) => off(p) < 4).length).toBeGreaterThan(5);
    expect(after!.filter((p) => off(p) < 4)).toEqual([]);
    const along = (l: Prop[]) => l.filter((p) => off(p) < 9).length;
    expect(along(after!)).toBeGreaterThan(0.8 * along(before!));
  });

  it('has the street on its line and as wide as its paving', () => {
    const plan = grow(true);
    const roads = plan.grown.streets.flatMap((g, k) => (g.role === 'main' ? [k] : []));
    expect(roads.length).toBeGreaterThan(1);
    for (const k of roads) {
      expect(plan.grown.streets[k]!.halfWidth).toBeGreaterThanOrEqual(4);
      const p = plan.streets[k]!.points;
      // The first meters swing out of the square.
      for (let i = 6; i < p.length; i += 2) expect(away(p[i]!, p[i + 1]!)).toBeLessThan(0.5);
    }
  });

  it('has no house on its paving, where the simplified line had some', () => {
    const over = (plan: GrownPlan): number =>
      plan.grown.houses.filter((h) => {
        const [c, q] = [Math.cos(h.angle), Math.sin(h.angle)];
        for (const u of [-1, -0.5, 0, 0.5, 1])
          for (const v of [-1, 0, 1]) {
            const [a, b] = [u * h.halfLength, v * h.halfWidth];
            if (away(h.x + a * c - b * q, h.y + a * q + b * c) < 3.95) return true;
          }
        return false;
      }).length;
    expect(over(grow(false))).toBeGreaterThan(3);
    expect(over(grow(true))).toBe(0);
  });
});
