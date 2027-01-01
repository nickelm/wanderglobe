/**
 * The guardians of the villages of three realms, at rest (P-090, WP-2.272 to WP-2.274): one beside the main way in of a
 * village, one outside each of up to four gates of a town, none in a hamlet; off the streets,
 * clear of houses and walls, and told to the game.
 */
import { describe, expect, it } from 'vitest';
import { growSettlement } from '../src/world/settlements/grown';
import { settlementGame } from '../src/world/settlements/grown/exports';
import { buildHouse, kitOf, PACKS } from '../src/world/settlements/grown/packs';
import type { StylePack } from '../src/world/settlements/grown/stylePack';
import type { GrownPlan } from '../src/world/settlements/grown/types';
import { pointInPoly } from '../src/world/settlements/geom';
import { Tier } from '../src/world/settlements/types';
import { bay, hillside, made, place, plain, recorded, valley } from './grownSites';
import type { Site } from './grownSites';

const REALMS = ['celtic-greens', 'norse-longhouses', 'medieval-north'] as const;
const posts = (p: GrownPlan) => p.grown.guardians ?? [];

const realms = REALMS.map((id) => {
  const pack = PACKS[id]!;
  const grow = ({ input, patch }: Site, seed = 5): GrownPlan =>
    growSettlement({ ...input, people: id }, patch, seed, pack);
  const villages: [string, GrownPlan][] = [
    ['on a bay', grow(place('bay', 220, bay(), { port: true }))],
    ['in a valley', grow(place('valley', 320, valley()))],
    ['on a slope', grow(place('slope', 260, hillside()))],
    ['on streams', grow(recorded(506))],
  ];
  return { id, pack, rule: pack.guardian!, villages, town: grow(recorded(69)) };
});
const all = realms.flatMap(({ id, pack, rule, villages, town }) =>
  [...villages, ['a walled town', town] as [string, GrownPlan]].map(([at, plan]) => ({
    name: `${id} ${at}`,
    plan,
    pack,
    rule,
  })),
);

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

/** The guardians a house hides from the road beside them. */
function hidden(plan: GrownPlan, pack: StylePack): string[] {
  const walls = plan.grown.houses.flatMap((h) => {
    const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
    return buildHouse(h, pack, plan.grown.past.stone).footprint.map((q) => {
      const line: number[] = [];
      for (let i = 0; i < q.length; i += 2)
        line.push(h.x + c * q[i]! - s * q[i + 1]!, h.y + s * q[i]! + c * q[i + 1]!);
      return line;
    });
  });
  return posts(plan)
    .filter((g) => {
      let [x, y, least] = [0, 0, Infinity];
      for (const { points: p } of plan.streets)
        for (let i = 0; i + 3 < p.length; i += 2)
          for (let k = 0; k <= 10; k++) {
            const px = p[i]! + (k / 10) * (p[i + 2]! - p[i]!);
            const py = p[i + 1]! + (k / 10) * (p[i + 3]! - p[i + 1]!);
            const d = Math.hypot(px - g.x, py - g.y);
            if (d < least) [x, y, least] = [px, py, d];
          }
      for (let k = 0; k <= 20; k++) {
        const [px, py] = [g.x + (k / 20) * (x - g.x), g.y + (k / 20) * (y - g.y)];
        if (walls.some((w) => pointInPoly(px, py, w))) return true;
      }
      return false;
    })
    .map((g) => g.id);
}

describe.each(all)('$name', ({ plan, pack, rule }) => {
  it('has its guardian by the street, clear of houses, and as one prop each', () => {
    const at = posts(plan);
    expect(at.length).toBeGreaterThan(0);
    expect(plan.grown.props.filter((p) => p.part === rule.part).length).toBe(at.length);
    for (const g of at) {
      const here = plan.grown.props.find((p) => p.x === g.x && p.y === g.y);
      expect(here?.part).toBe(rule.part);
      const d = toStreet(plan, g.x, g.y);
      expect(d).toBeGreaterThan(rule.foot - 0.05);
      expect(d).toBeLessThan(rule.foot + 13.25);
      // No wall of a house stands within its reach.
      plan.grown.houses.forEach((h) => {
        const b = buildHouse(h, pack, plan.grown.past.stone);
        const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
        for (const q of b.footprint)
          for (let i = 0; i < q.length; i += 2) {
            const [x, y] = [h.x + c * q[i]! - s * q[i + 1]!, h.y + s * q[i]! + c * q[i + 1]!];
            expect(Math.hypot(x - g.x, y - g.y)).toBeGreaterThan(rule.crown);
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

  it('is seen from the road beside it: no house stands between', () => {
    expect(hidden(plan, pack)).toEqual([]);
  });

  it('tells the game where they rest', () => {
    const told = settlementGame(plan, 1e6).guardians;
    expect(told.map((g) => g.id)).toEqual(posts(plan).map((g) => g.id));
    told.forEach((g, i) => {
      expect(g.part).toBe(rule.part);
      expect(g.height).toBe(posts(plan)[i]!.z);
      expect(Math.hypot(...g.direction)).toBeCloseTo(1, 9);
    });
  });
});

describe.each(realms)('$id', ({ villages, town, pack, rule }) => {
  it('has one in a village, whose front looks away from the houses', () => {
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

  it('has at most four in a town, each outside its own gate', () => {
    const at = posts(town);
    const ring = town.wall!.sections.flatMap((s) => Array.from(s.points));
    expect(at.length).toBe(Math.min(4, town.wall!.gates.length));
    expect(new Set(at.map((g) => g.gate)).size).toBe(at.length);
    for (const g of at) {
      const gate = town.wall!.gates.find((w) => w.name === g.gate)!;
      expect(Math.hypot(gate.x - g.x, gate.y - g.y)).toBeLessThan(120);
      expect(pointInPoly(g.x, g.y, ring)).toBe(false);
    }
  });

  it('has none in a hamlet', () => {
    const { input, patch } = place('hamlet', 40, plain());
    const plan = growSettlement(input, patch, 5, pack);
    expect(plan.tier).toBeGreaterThan(Tier.Village);
    expect(posts(plan)).toEqual([]);
  });

  it('builds it of a part whose foot lies on the ground the rule keeps', () => {
    const { min, max, solids } = kitOf(pack)!.parts[rule.part]!;
    // What its solids cover, and all but a loose stone, a paw or a root of the rest.
    for (const s of solids!)
      for (const k of [0, 2]) expect(Math.abs(s.at[k]!) + s.half[k]!).toBeLessThan(rule.foot + 0.3);
    // `Life.put` leaves a little over a third of the fall open on the low side.
    expect(-min[1]).toBeGreaterThan(0.35 * rule.tilt);
    expect(max[1]).toBeGreaterThan(3.5);
  });
});

it('stands by the road, further out, where houses line it outside a gate', () => {
  const ground = made(900, (x, y) => 20 + 0.6 * Math.sin(x / 90) + 0.5 * Math.cos(y / 70));
  const points = [900, 30, 300, -25, 0, 0];
  const { input, patch } = place('town', 3290, ground, {
    arterials: [{ points, roadClass: 0 }],
    laid: [{ points, half: 4 }],
    ways: [2.94],
  });
  const pack = PACKS['medieval-north']!;
  const plan = growSettlement({ ...input, people: pack.id }, patch, 3, pack);
  const at = posts(plan).map((g) => {
    const gate = plan.wall!.gates.find((w) => w.name === g.gate)!;
    return Math.hypot(gate.x - g.x, gate.y - g.y);
  });
  expect(at.length).toBe(4);
  expect(at.filter((d) => d > 40).length).toBeGreaterThan(0);
  expect(hidden(plan, pack)).toEqual([]);
  for (const g of posts(plan)) expect(toStreet(plan, g.x, g.y)).toBeLessThan(16.6);
});

it('stands nowhere where the pack names none', () => {
  const { input, patch } = place('valley', 320, valley());
  const people = 'raised-timber';
  const plan = growSettlement({ ...input, people }, patch, 5, PACKS[people]!);
  expect(plan.grown.guardians).toBeUndefined();
  expect(settlementGame(plan, 1e6).guardians).toEqual([]);
});

it("stands nowhere where the people are not the pack's own (D-1530)", () => {
  const { input, patch } = place('valley', 320, valley());
  for (const people of [undefined, 'norse-longhouses']) {
    const plan = growSettlement({ ...input, people }, patch, 5, PACKS['medieval-north']!);
    expect(plan.grown.guardians).toBeUndefined();
    expect(plan.grown.props.some((p) => p.part === 'guardian-hound')).toBe(false);
  }
});

it('has a light in the tree alone', () => {
  const lamp = ({ pack, rule }: (typeof realms)[number]) =>
    kitOf(pack)!.parts[rule.part]!.anchors?.lamp !== undefined;
  expect(realms.map(lamp)).toEqual([true, false, false]);
});
