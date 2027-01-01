/**
 * The guardians of the villages, at rest (P-090, WP-2.272): one beside the main way in of a
 * village, one outside each of up to four gates of a town, none in a hamlet; off the streets,
 * clear of houses and walls, and told to the game.
 */
import { describe, expect, it } from 'vitest';
import { growSettlement } from '../src/world/settlements/grown';
import { settlementGame } from '../src/world/settlements/grown/exports';
import { buildHouse, kitOf, PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan } from '../src/world/settlements/grown/types';
import { pointInPoly } from '../src/world/settlements/geom';
import { Tier } from '../src/world/settlements/types';
import { bay, hillside, place, plain, recorded, valley } from './grownSites';
import type { Site } from './grownSites';

const pack = PACKS['celtic-greens']!;
const part = pack.guardian!.part;
const grow = ({ input, patch }: Site, seed = 5, by = pack): GrownPlan =>
  growSettlement(input, patch, seed, by);
const posts = (p: GrownPlan) => p.grown.guardians ?? [];
const CROWN = 4.2;

const villages: [string, GrownPlan][] = [
  ['on a bay', grow(place('bay', 220, bay(), { port: true }))],
  ['in a valley', grow(place('valley', 320, valley()))],
  ['on a slope', grow(place('slope', 260, hillside()))],
  ['on streams', grow(recorded(506))],
];
const town = grow(recorded(69));

/** The least way from a point to a street's edge (m). */
function toStreet(p: GrownPlan, x: number, y: number): number {
  let least = Infinity;
  p.streets.forEach((s, k) => {
    const q = s.points;
    for (let i = 0; i + 3 < q.length; i += 2) {
      const [dx, dy] = [q[i + 2]! - q[i]!, q[i + 3]! - q[i + 1]!];
      const t = ((x - q[i]!) * dx + (y - q[i + 1]!) * dy) / Math.max(dx * dx + dy * dy, 1e-9);
      const c = Math.max(0, Math.min(1, t));
      const d = Math.hypot(q[i]! + c * dx - x, q[i + 1]! + c * dy - y);
      least = Math.min(least, d - p.grown.streets[k]!.halfWidth);
    }
  });
  return least;
}

describe.each([...villages, ['a walled town', town] as [string, GrownPlan]])('%s', (_, plan) => {
  it('has its guardian by the street, clear of houses, and as one prop each', () => {
    const at = posts(plan);
    expect(at.length).toBeGreaterThan(0);
    expect(plan.grown.props.filter((p) => p.part === part).length).toBe(at.length);
    for (const g of at) {
      expect(plan.grown.props.some((p) => p.part === part && p.x === g.x && p.y === g.y)).toBe(
        true,
      );
      const d = toStreet(plan, g.x, g.y);
      expect(d).toBeGreaterThan(1.7);
      expect(d).toBeLessThan(15);
      // No wall of a house stands within its crown.
      plan.grown.houses.forEach((h) => {
        const b = buildHouse(h, pack, plan.grown.past.stone);
        const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
        for (const q of b.footprint)
          for (let i = 0; i < q.length; i += 2) {
            const [x, y] = [h.x + c * q[i]! - s * q[i + 1]!, h.y + s * q[i]! + c * q[i + 1]!];
            expect(Math.hypot(x - g.x, y - g.y)).toBeGreaterThan(CROWN);
          }
      });
    }
  });

  it('is seen from the way: no tree stands before it', () => {
    for (const g of posts(plan))
      for (const t of plan.grown.props.filter((p) => p.part.startsWith('tree:'))) {
        const [dx, dy] = [t.x - g.x, t.y - g.y];
        const d = Math.hypot(dx, dy);
        expect(d).toBeGreaterThan(9);
        const before = (dx * Math.cos(g.facing) + dy * Math.sin(g.facing)) / d;
        if (d < 14) expect(before).toBeLessThan(0.97);
      }
  });

  it('tells the game where they rest', () => {
    const told = settlementGame(plan, 1e6).guardians;
    expect(told.map((g) => g.id)).toEqual(posts(plan).map((g) => g.id));
    told.forEach((g, i) => {
      expect(g.part).toBe(part);
      expect(g.height).toBe(posts(plan)[i]!.z);
      expect(Math.hypot(...g.direction)).toBeCloseTo(1, 9);
    });
  });
});

describe('a village', () => {
  it('has one, whose hollow looks away from the houses', () => {
    for (const [name, plan] of villages) {
      expect(plan.wall, name).toBeNull();
      const [g, more] = posts(plan);
      expect(more).toBeUndefined();
      expect(g!.gate).toBeNull();
      const { x, y } = plan.grown.founded;
      const out = Math.cos(g!.facing) * (g!.x - x) + Math.sin(g!.facing) * (g!.y - y);
      expect(out, name).toBeGreaterThan(0);
    }
  });
});

describe('a town', () => {
  it('has at most four, each outside its own gate', () => {
    const at = posts(town);
    const ring = town.wall!.sections.flatMap((s) => Array.from(s.points));
    expect(at.length).toBe(Math.min(4, town.wall!.gates.length));
    expect(new Set(at.map((g) => g.gate)).size).toBe(at.length);
    for (const g of at) {
      const gate = town.wall!.gates.find((w) => w.name === g.gate)!;
      expect(Math.hypot(gate.x - g.x, gate.y - g.y)).toBeLessThan(40);
      expect(pointInPoly(g.x, g.y, ring)).toBe(false);
    }
  });
});

describe('no guardian', () => {
  it('stands in a hamlet', () => {
    const plan = grow(place('hamlet', 40, plain()));
    expect(plan.tier).toBeGreaterThan(Tier.Village);
    expect(posts(plan)).toEqual([]);
  });

  it('stands where the pack names none', () => {
    const plan = grow(place('valley', 320, valley()), 5, PACKS['medieval-north']!);
    expect(plan.grown.guardians).toBeUndefined();
    expect(settlementGame(plan, 1e6).guardians).toEqual([]);
  });
});

it('is a part of the kit with a light in it', () => {
  expect(kitOf(pack)!.parts[part]!.anchors?.lamp).toBeDefined();
});
