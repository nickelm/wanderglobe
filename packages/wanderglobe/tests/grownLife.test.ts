/** What people keep about their houses (P-065, stage 5): where it stands, and that it is there. */
import { describe, expect, it } from 'vitest';
import kitJson from '../src/data/settlements/medieval-north.kit.json';
import { pointInPoly, segDist } from '../src/world/settlements/geom';
import { finishedGround, growSettlement } from '../src/world/settlements/grown';
import { composeHouse } from '../src/world/settlements/grown/compose';
import { patchWater } from '../src/world/settlements/grown/groundPatch';
import type { KitManifest } from '../src/world/settlements/grown/kitManifest';
import { footprint, footprintsMeet } from '../src/world/settlements/grown/lines';
import { PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan, Prop } from '../src/world/settlements/grown/types';
import { place, plain, recorded } from './grownSites';
import type { Site } from './grownSites';

const SEED = 1983;
const NORTH = PACKS['medieval-north']!;
const kit = kitJson as unknown as KitManifest;
const FLOATS = new Set(['pier-bay', 'rowboat']);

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
      if (FLOATS.has(p.part)) continue;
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
