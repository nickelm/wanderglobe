/**
 * Settlements near a border of style regions (WP-2.211, D-1267): a share of their houses is whole
 * of the neighbors' pack, scattered in a village and one quarter in a town, on lots laid out as
 * before, every door within reach, what is everybody's their own; and the renderer's cells hold
 * each house once.
 */
import { describe, expect, it } from 'vitest';
import { CELL, Level, sortCells } from '../src/render/world/city/kitCells';
import { growSettlement } from '../src/world/settlements/grown';
import { buildHouse, kitOf, PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan } from '../src/world/settlements/grown/types';
import type { SettlementInput } from '../src/world/settlements/types';
import { checkPlan } from '../tools/grownChecks';
import { walkPlan } from '../tools/grownWalk';
import { made, place, plain } from './grownSites';
import type { Site } from './grownSites';

const NORTH = 'medieval-north';
const EARTH = 'earthen-courts';
const sloped = () => made(300, (x, y) => 60 + 0.05 * x + 4 * Math.sin(x / 80) * Math.cos(y / 90));
const grow = (s: Site, pack: string, guests?: SettlementInput['guests']): GrownPlan =>
  growSettlement({ ...s.input, guests }, s.patch, 11, PACKS[pack]!);
/** What stays the settlement's own. */
const COMMON = ['inn', 'guildhall', 'shrine', 'hall', 'mill', 'smithy'];

const village = place('village', 600, sloped());
const town = place('town', 3000, plain());

describe.each([
  ['a northern village', village, NORTH, EARTH],
  ['a northern town', town, NORTH, EARTH],
  ['an earthen village', village, EARTH, NORTH],
  ['an earthen town', town, EARTH, NORTH],
] as const)('%s at a border', (_, site, own, other) => {
  const guests = { pack: other, share: 0.5, toward: [0.6, -0.8] as [number, number] };
  const plan = grow(site, own, guests);
  const alone = grow(site, own);
  const g = plan.grown;
  const theirs = g.houses.filter((h) => h.pack);
  const lots = (p: GrownPlan) => p.grown.plots.length;

  it('is the same twice, and as ever without neighbors or with none of their houses', () => {
    expect(JSON.stringify(grow(site, own, guests)) === JSON.stringify(plan)).toBe(true);
    const none = grow(site, own, { ...guests, share: 0 });
    expect(JSON.stringify(none) === JSON.stringify(alone)).toBe(true);
    expect(alone.grown.houses.some((h) => h.pack)).toBe(false);
  });

  it('keeps its own streets and lots', () => {
    expect(g.pack).toBe(own);
    expect(plan.streets.map((s) => s.points)).toEqual(alone.streets.map((s) => s.points));
    expect(lots(plan)).toBe(lots(alone));
  });

  it('has about its share of the neighbors’ houses, what is everybody’s its own', () => {
    const homes = g.houses.filter((h) => h.type !== 'shed');
    const share = homes.filter((h) => h.pack).length / homes.length;
    expect(share).toBeGreaterThan(0.33);
    expect(share).toBeLessThan(0.6);
    for (const h of theirs) {
      expect(h.pack).toBe(other);
      expect(PACKS[other]!.houses[h.type], h.type).toBeDefined();
      expect(COMMON).not.toContain(h.type);
    }
  });

  it('fits them on their lots, every door, court and stair within reach', () => {
    const c = checkPlan(plan, site.patch);
    expect(c).toMatchObject({ onStreet: 0, wet: 0, unreached: 0, turned: 0 });
    expect(c.overlaps).toBeLessThanOrEqual(checkPlan(alone, site.patch).overlaps);
    const w = walkPlan(plan, site.patch, PACKS[own]!);
    expect(w).toMatchObject({ shut: [], lost: [], closed: [] });
    expect(w.joined).toBeGreaterThan(0.995);
  });

  it('builds each from its own kit', () => {
    for (const h of theirs) {
      const b = buildHouse(h, PACKS[own]!, g.past.stone);
      expect(b.doors.some((d) => d.main) || h.type === 'shed', h.type).toBe(true);
      for (const p of b.parts) expect(kitOf(PACKS[other]!)!.parts[p.part], p.part).toBeDefined();
    }
  });

  it('draws every house once, by the kit it is of', () => {
    for (const level of [Level.Near, Level.Mid, Level.Far]) {
      const drawn = new Map<number, number>();
      for (const part of [false, true])
        for (const cell of sortCells(plan, level, part).values())
          for (const k of cell.houses)
            if (!!g.houses[k]!.pack === part) drawn.set(k, (drawn.get(k) ?? 0) + 1);
            else {
              // An earthen settlement's dust lies against its neighbors' houses too.
              expect(part).toBe(false);
              expect(own).toBe(EARTH);
              expect(level).not.toBe(Level.Far);
            }
      expect(CELL[level]).toBeGreaterThan(0);
      expect(drawn.size).toBe(g.houses.length);
      expect(Math.max(...drawn.values())).toBe(1);
    }
    for (const level of [Level.Paving, Level.Plants])
      expect(sortCells(plan, level, true).size).toBe(0);
  });

  it(site === town ? 'has them in one quarter, toward them' : 'has them among the others', () => {
    const homes = g.houses.filter((h) => h.type !== 'shed' && !COMMON.includes(h.type));
    // How often the nearest house is of the same kit as oneself.
    let same = 0;
    for (const h of homes) {
      let best = Infinity;
      let of: string | undefined;
      for (const q of homes) {
        const d = (q.x - h.x) ** 2 + (q.y - h.y) ** 2;
        if (q !== h && d < best) [best, of] = [d, q.pack];
      }
      if (of === h.pack) same++;
    }
    const middle = (list: readonly { x: number; y: number }[]) =>
      list.reduce((a, q) => a + q.x * 0.6 - q.y * 0.8, 0) / list.length;
    const alike = same / homes.length;
    if (site === town) {
      expect(alike).toBeGreaterThan(0.88);
      expect(middle(homes.filter((h) => h.pack))).toBeGreaterThan(
        middle(homes.filter((h) => !h.pack)) + 40,
      );
    } else expect(alike).toBeLessThan(0.75);
  });
});
