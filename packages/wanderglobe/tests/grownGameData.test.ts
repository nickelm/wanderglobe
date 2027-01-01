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

  it('let a body into the inns, the guild hall and the temple alone', () => {
    const entered = ['inn', 'guildhall', 'temple'];
    const open = g.doors.filter((d) => d.enters);
    for (const d of open) expect(entered).toContain(g.houses[d.house]!.type);
    // One door to each that stands.
    const rooms = g.houses.filter((h) => entered.includes(h.type));
    expect(new Set(open.map((d) => d.house)).size).toBe(open.length);
    expect(open.length).toBe(rooms.length);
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

  it('offer places on the walking net, each stood before and faced', () => {
    const { nodes, links } = g.walk;
    // What hangs together with the first street's node.
    const next: number[][] = Array.from({ length: nodes.length / 3 }, () => []);
    for (let i = 0; i < links.length; i += 2) {
      next[links[i]!]!.push(links[i + 1]!);
      next[links[i + 1]!]!.push(links[i]!);
    }
    const seen = new Set([0]);
    for (const k of seen) for (const n of next[k]!) seen.add(n);
    expect(new Set(g.places.map((p) => p.id)).size).toBe(g.places.length);
    for (const p of g.places) {
      expect(seen.has(p.node), `${p.id} hangs apart`).toBe(true);
      const at = [0, 1, 2].map((i) => nodes[3 * p.node + i]!);
      expect(Math.hypot(at[0]! - p.x, at[1]! - p.y), p.id).toBeLessThan(0.01);
      expect(Math.abs(at[2]! - p.z), p.id).toBeLessThan(0.05);
      if (!p.keeper) continue;
      const [dx, dy] = [p.keeper.x - p.x, p.keeper.y - p.y];
      expect(Math.hypot(dx, dy), p.id).toBeLessThan(5);
      expect(dx * Math.cos(p.facing) + dy * Math.sin(p.facing), p.id).toBeGreaterThan(0);
      expect(dx * Math.cos(p.keeper.facing) + dy * Math.sin(p.keeper.facing), p.id).toBeLessThan(0);
    }
    const has = (kind: string) => g.places.filter((p) => p.kind === kind).length;
    const sound = (type: string) =>
      g.houses.filter(
        (h) => h.type === type && !['burnt', 'ruined', 'abandoned'].includes(h.state),
      );
    expect(has('forge')).toBe(sound('smithy').length);
    expect(has('bar')).toBe(sound('inn').length);
    expect(has('stall')).toBe(g.props.filter((p) => p.part === 'market-stall').length);
    if (sound('smithy').length) expect(has('practice yard')).toBeGreaterThan(0);
    if (sound('guildhall').length)
      for (const kind of ['high seat', 'sparring floor', 'racks', 'notice board'])
        expect(
          g.places.some((p) => p.kind === kind && p.inside),
          kind,
        ).toBe(true);
    // Equal seeds, equal places.
    const again = growSettlement(site.input, site.patch, SEED, NORTH) as GrownPlan;
    expect(again.grown.places).toEqual(g.places);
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
