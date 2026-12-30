/**
 * The other villages on piles (P-068, WP-2.202), beside Salreiberg (`pileVillage.test.ts`): a hamlet,
 * a large village and one in a lake, each on its recorded bed. Every one is carried, stands over the
 * highest water, starts on dry land and joins every door to its shore.
 */
import { describe, expect, it } from 'vitest';
import { timberMesh } from '../src/render/world/city/pileWorks';
import { growSettlement } from '../src/world/settlements/grown';
import { patchHeight } from '../src/world/settlements/grown/groundPatch';
import { kitOf, packFor } from '../src/world/settlements/grown/packs';
import { onPiles } from '../src/world/settlements/grown/piles/sites';
import { deckAt, PILES, pileTimbers } from '../src/world/structures/piles';
import { recorded } from './grownSites';
import { pileBody } from './pileBody';

describe.each([
  ['a hamlet', 10220, [2, 14], undefined],
  ['a large village', 131, [40, 70], undefined],
  ['a village in a lake', 11615, [2, 40], undefined],
  // In the wet tropics' houses, whose own posts are short there (WP-2.236).
  ['a hamlet of raised timber', 10220, [2, 14], 'raised-timber'],
  ['a large village of raised timber', 131, [40, 70], 'raised-timber'],
  ['a village of raised timber in a lake', 11615, [2, 40], 'raised-timber'],
] as const)('%s on piles', (_, id, [fewest, most], pack) => {
  const kept = recorded(id);
  const site = pack ? { ...kept, input: { ...kept.input, pack } } : kept;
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

  if (pack)
    it('has their floors a short stair over the decks', () => {
      expect(g.pack).toBe(pack);
      // The shrine's floor is low ashore too.
      for (const h of g.houses)
        expect(h.floorZ - h.lowZ).toBeCloseTo(h.type === 'shrine' ? 1 : 1.3, 9);
    });

  it('is furnished with parts its kit has', () => {
    const { parts } = kitOf(packFor(site.input)!)!;
    expect(g.lanterns.length).toBeGreaterThan(0);
    for (const p of [...g.props, ...work.boats])
      if (!p.part.includes(':')) expect(Object.keys(parts)).toContain(p.part);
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
    // The wet tropics' hall and shrine are roofs on posts, open all round.
    const open = pack ? g.houses.filter((h) => h.type === 'hall' || h.type === 'shrine').length : 0;
    expect(new Set(doors.map((d) => d.house)).size).toBe(g.houses.length - open);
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

describe('a body in a village of raised timber', () => {
  const kept = recorded(1385);
  const input = { ...kept.input, pack: 'raised-timber' };
  const plan = growSettlement(input, kept.patch, kept.seed, packFor(input)!, { radius: 500_000 });

  it('comes from the walkways up the stair to every door', () => {
    const { doors, walk } = plan.grown;
    const { nodes } = walk;
    const { body, go, ways, nodeAt } = pileBody(plan, kept.patch);
    const hub = nodeAt(0, 0);
    const before = ways(hub);
    expect(doors.length).toBeGreaterThan(20);
    for (const door of doors) {
      const way: number[] = [];
      const step = nodeAt(door.x + 0.6 * door.outX, door.y + 0.6 * door.outY);
      for (let k = step; k >= 0; k = before[k]!) way.unshift(k);
      expect(way[0], `${door.id} joins the court`).toBe(hub);
      const [first, ...rest] = way.slice(-7);
      const b = body(nodes[3 * first!]!, nodes[3 * first! + 1]!, 0, nodes[3 * first! + 2]! + 0.05);
      for (const k of rest)
        expect(go(b, nodes[3 * k]!, nodes[3 * k + 1]!), door.id).toBeLessThan(0.2);
      expect(go(b, door.x + 0.5 * door.outX, door.y + 0.5 * door.outY), door.id).toBeLessThan(0.5);
      expect(Math.abs(b.height - door.z), door.id).toBeLessThan(0.4);
    }
  }, 60_000);
});
