/**
 * What a game reads of a grown settlement (P-065, stage 8): every door can be walked to, by a flood
 * that knows nothing of the paths laid; shops, places and names hang together.
 */
import { describe, expect, it } from 'vitest';
import { growSettlement } from '../src/world/settlements/grown';
import { PACKS } from '../src/world/settlements/grown/packs';
import { pointInPoly, polyArea } from '../src/world/settlements/geom';
import { settlementGame } from '../src/world/settlements/grown/exports';
import type { GrownPlan } from '../src/world/settlements/grown/types';
import { SettlementFrame } from '../src/world/settlements/frame';
import { scarred } from '../tools/grownScars';
import { walkPlan } from '../tools/grownWalk';
import { place, plain, recorded } from './grownSites';
import type { Site } from './grownSites';

const SEED = 1983;
const NORTH = PACKS['medieval-north']!;
const sites: [string, () => Site][] = [
  ['a town on the plain', () => place('town', 1500, plain())],
  ['a hamlet', () => place('hamlet', 40, plain(), { arterials: [] })],
  ['Bedeirstad, by a bay', () => recorded(386)],
  ['Krunness, a hill village', () => recorded(840)],
];

describe.each(sites)('the ways and places of %s', (_, make) => {
  const site = make();
  const plan: GrownPlan = growSettlement(site.input, site.patch, SEED, NORTH);
  const g = plan.grown;

  it('lead to every door', () => {
    const w = walkPlan(plan, site.patch, NORTH);
    expect(w.shut.map((d) => d.id)).toEqual([]);
    expect(w.apart.map((d) => d.id)).toEqual([]);
    expect(w.crossed).toBeLessThan(0.01 * (g.walk.links.length / 2) + 1);
  });

  it('have a front door for every house that stands, with an id of its own', () => {
    expect(new Set(g.doors.map((d) => d.id)).size).toBe(g.doors.length);
    g.houses.forEach((h, k) => {
      const own = g.doors.filter((d) => d.house === k);
      if (h.state !== 'ruined' && h.state !== 'burnt' && h.type !== 'shed')
        expect(own.some((d) => d.main)).toBe(true);
      for (const d of own) {
        expect(Math.hypot(d.outX, d.outY)).toBeCloseTo(1, 6);
        // In its house's wall, looking away from the middle.
        expect((d.x - h.x) * d.outX + (d.y - h.y) * d.outY).toBeGreaterThan(0);
      }
    });
  });

  it('reach a game on the planet, where the plan has them', () => {
    const R = 1e6;
    const game = settlementGame(plan, R);
    const f = new SettlementFrame(plan.center, R);
    game.doors.forEach((d, k) => {
      const [x, y] = f.toPlane(...d.direction);
      expect(Math.hypot(x - g.doors[k]!.x, y - g.doors[k]!.y)).toBeLessThan(0.001);
      expect(Math.sin(d.heading)).toBeCloseTo(g.doors[k]!.outX, 6);
      expect(d.building).toBe(g.houses[g.doors[k]!.house]!.id);
    });
    expect(game.walk.nodes.length / 4).toBe(g.walk.nodes.length / 3);
    expect(game.spawns.length).toBe(g.spawns.length);
    // Plain data: it survives a message to a worker and a save.
    expect(structuredClone(game)).toEqual(game);
  });

  it('let a body into the inn alone', () => {
    const open = g.doors.filter((d) => d.enters);
    expect(open.length).toBeLessThanOrEqual(1 + g.houses.filter((h) => h.type === 'inn').length);
    for (const d of open) expect(g.houses[d.house]!.type).toBe('inn');
    if (g.houses.some((h) => h.type === 'inn')) expect(open.length).toBeGreaterThan(0);
  });

  it('name shops by what they sell, and stand people on free ground', () => {
    for (const s of g.shops) {
      expect(s.goods.length).toBeGreaterThan(0);
      expect(s.name.length).toBeGreaterThan(3);
      expect(g.doors.find((d) => d.id === s.door)!.house).toBe(s.house);
    }
    expect(g.spawns.filter((s) => s.kind === 'arrival')).toHaveLength(1);
    expect(new Set(g.spawns.map((s) => s.id)).size).toBe(g.spawns.length);
    for (const s of g.spawns)
      for (const h of g.houses) {
        const [dx, dy] = [s.x - h.x, s.y - h.y];
        if (Math.hypot(dx, dy) > 30) continue;
        const [c, z] = [Math.cos(h.angle), Math.sin(h.angle)];
        const inside =
          Math.abs(c * dx + z * dy) < h.halfLength && Math.abs(-z * dx + c * dy) < h.halfWidth;
        expect(inside).toBe(false);
      }
  });

  it('mark squares and greens as places to walk, counterclockwise', () => {
    const open = g.plots.filter((p) => ['market', 'green', 'quay'].includes(p.use));
    expect(g.walk.areas).toHaveLength(open.length);
    for (const a of g.walk.areas) expect(polyArea(a.outline)).toBeGreaterThan(0);
    for (const s of g.spawns.filter((q) => q.kind === 'square'))
      expect(g.walk.areas.some((a) => pointInPoly(s.x, s.y, a.outline))).toBe(true);
  });
});

describe('after a siege and a fire', () => {
  it('no one enters a ruin, and every door is still reached', () => {
    const site = place('hurt', 1500, plain());
    const base = growSettlement(site.input, site.patch, SEED, NORTH);
    const past = scarred(base.grown.past);
    const plan = growSettlement(site.input, site.patch, SEED, NORTH, { past });
    expect(plan.grown.houses.some((h) => h.state === 'burnt')).toBe(true);
    for (const s of plan.grown.shops)
      expect(['burnt', 'ruined', 'abandoned']).not.toContain(plan.grown.houses[s.house]!.state);
    expect(walkPlan(plan, site.patch, NORTH).shut).toEqual([]);
  });
});
