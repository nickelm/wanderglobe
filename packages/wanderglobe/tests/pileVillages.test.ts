/**
 * The other villages on piles (P-068, WP-2.202), beside Salreiberg (`pileVillage.test.ts`): a hamlet,
 * a large village and one in a lake, each on its recorded bed. Every one is carried, stands over the
 * highest water, starts on dry land and joins every door to its shore.
 */
import { describe, expect, it } from 'vitest';
import { timberMesh } from '../src/render/world/city/pileWorks';
import { growSettlement } from '../src/world/settlements/grown';
import { patchHeight } from '../src/world/settlements/grown/groundPatch';
import { packFor } from '../src/world/settlements/grown/packs';
import { onPiles } from '../src/world/settlements/grown/piles/sites';
import { deckAt, PILES, pileTimbers } from '../src/world/structures/piles';
import { recorded } from './grownSites';

describe.each([
  ['a hamlet', 10220, [2, 14]],
  ['a large village', 131, [40, 70]],
  ['a village in a lake', 11615, [2, 40]],
] as const)('%s on piles', (_, id, [fewest, most]) => {
  const site = recorded(id);
  const grow = () =>
    growSettlement(site.input, site.patch, site.seed, packFor(site.input)!, { radius: 500_000 });
  const plan = grow();
  const g = plan.grown;
  const work = g.piles!;
  const bed = (x: number, y: number): number => patchHeight(site.patch, x, y);

  it('is said by the settlement, and the same each time', () => {
    expect(onPiles(site.input)).toBe(true);
    expect(JSON.stringify(grow())).toBe(JSON.stringify(plan));
  });

  it('has houses to its size, every one whole on a deck over the highest water', () => {
    expect(g.houses.length).toBeGreaterThanOrEqual(fewest);
    expect(g.houses.length).toBeLessThanOrEqual(most);
    for (const d of work.decks) expect(d.z - work.highWater).toBeGreaterThanOrEqual(1.5 - 1e-9);
    for (const h of g.houses) {
      const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
      for (const u of [-h.halfLength, h.halfLength])
        for (const v of [-h.halfWidth, h.halfWidth])
          expect(deckAt(work, h.x + u * c - v * s, h.y + u * s + v * c)).toBeCloseTo(h.lowZ, 9);
    }
  });

  it('stands every pile in the bed under a deck', () => {
    for (const p of work.piles) {
      expect(p.foot).toBeLessThan(bed(p.x, p.y) - 1);
      expect(p.top).toBeGreaterThan(deckAt(work, p.x, p.y)! - PILES.slab);
    }
  });

  it('starts on dry land, and its walkways join every door to that shore', () => {
    const ramp = work.slopes.find((q) => q.kind === 'ramp')!;
    expect(bed(ramp.x0, ramp.y0)).toBeGreaterThan(work.highWater);
    const { nodes, links } = g.walk;
    const near = (x: number, y: number): number => {
      let [best, d] = [0, Infinity];
      for (let k = 0; 3 * k < nodes.length; k++) {
        const e = Math.hypot(nodes[3 * k]! - x, nodes[3 * k + 1]! - y);
        if (e < d) [best, d] = [k, e];
      }
      return best;
    };
    const reached = new Set([near(ramp.x0, ramp.y0)]);
    for (let grew = true; grew;) {
      grew = false;
      for (let i = 0; i < links.length; i += 2)
        if (reached.has(links[i]!) !== reached.has(links[i + 1]!)) {
          reached.add(links[i]!).add(links[i + 1]!);
          grew = true;
        }
    }
    const doors = g.doors.filter((d) => d.main);
    expect(new Set(doors.map((d) => d.house)).size).toBe(g.houses.length);
    for (const d of doors)
      expect(reached.has(near(d.x + 0.6 * d.outX, d.y + 0.6 * d.outY)), `door ${d.id}`).toBe(true);
  });

  it('is drawn within the budget', () => {
    const triangles = ([0, 1, 2] as const).map((level) =>
      [...pileTimbers(work, level)].reduce((n, t) => n + timberMesh(t, level).index.length / 3, 0),
    );
    expect(triangles[0]! + triangles[1]! + triangles[2]!).toBeLessThan(90_000);
  });
});
