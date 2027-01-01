/**
 * The villages of the Celtic realm (WP-2.266, P-087): a great tree or a ring of plain stones in the
 * middle of the green, pavilions one can walk to and teach in, slender towers, posts at the ways
 * in, and a turf bank round a town; none of it in a village of another pack.
 */
import { describe, expect, it } from 'vitest';
import { paletteColors, isPale } from '../src/render/world/city/kitProps';
import { bannerOf, BANNERS } from '../src/render/world/city/dyes';
import { isPackId } from '../src/world/settlements/packIds';
import { Style } from '../src/world/settlements/types';
import { growSettlement } from '../src/world/settlements/grown';
import { EXPECTED_GREENS } from '../src/world/settlements/grown/grammarParts';
import { buildHouse, kitOf, PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan } from '../src/world/settlements/grown/types';
import { bringLife } from '../src/world/settlements/grown/life';
import { finishedGround } from '../src/world/settlements/grown/levels';
import { pointInPoly } from '../src/world/settlements/geom';
import { rng } from '../src/core/rng';
import { validatePack } from '../src/world/settlements/grown/validate';
import { checkPlan } from '../tools/grownChecks';
import { walkPlan } from '../tools/grownWalk';
import { bay, hillside, place, plain, recorded, valley } from './grownSites';
import type { Site } from './grownSites';

const pack = PACKS['celtic-greens']!;
const kit = kitOf(pack)!;
const greens = pack.greens!;
const grow = ({ input, patch }: Site, seed = 5, by = pack): GrownPlan =>
  growSettlement(input, patch, seed, by);
const parts = (p: GrownPlan, ...ids: string[]) => p.grown.props.filter((q) => ids.includes(q.part));

const isTree = (part: string): boolean => /^tree:/.test(part);
/** The reach of a street tree's crown at scale 1 (m). */
const CROWN = 5;
/** How far a point lies from a line of points (m). */
const toLine = (q: ArrayLike<number>, x: number, y: number): number => {
  let least = Infinity;
  for (let i = 0; i + 3 < q.length; i += 2) {
    const [dx, dy] = [q[i + 2]! - q[i]!, q[i + 3]! - q[i + 1]!];
    const t = ((x - q[i]!) * dx + (y - q[i + 1]!) * dy) / Math.max(dx * dx + dy * dy, 1e-9);
    const c = Math.max(0, Math.min(1, t));
    least = Math.min(least, Math.hypot(q[i]! + c * dx - x, q[i + 1]! + c * dy - y));
  }
  return least;
};

/** The pavilions a worn way was found to lead from. */
const worn = new Set<object>();

const villages: [string, Site][] = [
  ['a hamlet on a plain', place('hamlet', 60, plain())],
  ['a hamlet on a slope', place('slope', 80, hillside())],
  ['a village on a bay', place('bay', 220, bay(), { port: true })],
  ['a village in a valley', place('valley', 320, valley())],
  ['a recorded village on streams', recorded(506)],
];
const towns: [string, Site][] = [['a recorded town', recorded(69)]];

describe('the pack', () => {
  it('is sound, all its parts are in the kit, and it flies green', () => {
    expect(validatePack(pack, kit)).toEqual([]);
    expect(isPackId(pack.id)).toBe(true);
    expect(bannerOf(Style.Nordic, pack.id)).toBe(BANNERS.green);
  });

  it('has its green’s parts as large as the grammar takes them to be', () => {
    for (const [id, e] of Object.entries(EXPECTED_GREENS)) {
      const p = kit.parts[id];
      expect(p, id).toBeDefined();
      expect(p!.class, id).toBe(e.cls);
      for (let j = 0; j < 3; j++) {
        expect(p!.size[j], `${id} ${j}`).toBeGreaterThan(0.95 * e.size[j]!);
        expect(p!.size[j], `${id} ${j}`).toBeLessThan(1.05 * e.size[j]!);
      }
    }
  });

  it('names what a kit lacks', () => {
    const bad = { ...pack, greens: { ...greens, tower: 'no-such-tower' } };
    expect(validatePack(bad, kit).join()).toContain('no-such-tower');
  });

  it('burns its own lamps pale, and no other kit part', () => {
    expect(Object.keys(kit.parts).filter(isPale).sort()).toEqual(
      [
        'bank-bay',
        'bank-end',
        'bank-gate',
        'bank-tower',
        'guardian-tree',
        'lamp-bough',
        'lamp-bracket',
        'lamp-hung',
        'lamp-ridge',
      ].concat(['pavilion-long', 'pavilion-round', 'spire-tower']),
    );
    expect(paletteColors(pack, 1).length).toBe(paletteColors(null, 1).length);
  });
});

describe.each([...villages, ...towns])('%s', (_, site) => {
  const plan = grow(site);

  it('stands apart, dry, off the road, and every door and pavilion is reached on foot', () => {
    const c = checkPlan(plan, site.patch);
    expect([c.overlaps, c.onStreet, c.wet, c.unreached]).toEqual([0, 0, 0, 0]);
    const w = walkPlan(plan, site.patch, pack);
    expect([w.shut, w.apart]).toEqual([[], []]);
    const taught = plan.grown.places.filter((p) => p.kind === 'practice yard' && p.keeper);
    // Who teaches stands on each pavilion's floor.
    for (const p of parts(plan, greens.round))
      expect(
        taught.some(
          (q) =>
            Math.hypot(q.keeper!.x - p.x, q.keeper!.y - p.y) < 1 &&
            Math.abs(q.keeper!.z - p.z - 0.2) < 1e-6,
        ),
      ).toBe(true);
  });

  it('keeps its pavilions, towers and stones off its houses and trees', () => {
    const { houses } = plan.grown;
    for (const p of parts(plan, greens.long, greens.round, greens.tower, ...greens.stones))
      for (const h of houses)
        expect(Math.hypot(h.x - p.x, h.y - p.y)).toBeGreaterThan(
          Math.min(h.halfLength, h.halfWidth),
        );
  });

  it('wears a way to its pavilions, and no grass grows through their floors', () => {
    const halls = parts(plan, greens.long, greens.round);
    const floors = plan.grown.floors ?? [];
    expect(floors.length).toBe(halls.length);
    for (const p of halls) {
      const own = floors.filter(
        ([ax, ay, bx, by, r]) =>
          Math.hypot((ax + bx) / 2 - p.x, (ay + by) / 2 - p.y) < 0.01 && r > 1,
      );
      expect(own.length).toBe(1);
      // From its front, half its width out, to a street's middle.
      const [nx, ny] = [Math.sin(p.angle), -Math.cos(p.angle)];
      const half = own[0]![4] + 0.2;
      for (const w of plan.grown.trodden ?? [])
        if (Math.hypot(w[0]! - p.x - nx * half, w[1]! - p.y - ny * half) < 0.05) {
          worn.add(p);
          const end = [w[w.length - 2]!, w[w.length - 1]!] as const;
          expect(Math.min(...plan.streets.map((t) => toLine(t.points, ...end)))).toBeLessThan(0.05);
        }
    }
  });

  it('has none of it under another pack', () => {
    const other = grow(site, 5, PACKS['medieval-north']!);
    expect(other.grown.props.filter((p) => isPale(p.part) || /^stone-/.test(p.part))).toEqual([]);
  });
});

it('wears a way to most pavilions', () => {
  expect(worn.size).toBeGreaterThan(5);
});

describe('a green', () => {
  it('has a great tree with lit lamps in it, or a ring of stones, and both occur', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const plan = grow(villages[2]![1], seed);
      const stones = parts(plan, ...greens.stones);
      const hung = parts(plan, greens.hung);
      expect(stones.length > 0).not.toBe(hung.length > 0);
      seen.add(stones.length ? 'stones' : 'tree');
      if (stones.length) {
        expect(stones.length).toBeGreaterThanOrEqual(5);
        const [x, y] = [0, 1].map(
          (k) => stones.reduce((n, p) => n + (k ? p.y : p.x), 0) / stones.length,
        ) as [number, number];
        for (const p of stones) expect(Math.hypot(p.x - x, p.y - y)).toBeLessThan(9);
        expect(new Set(stones.map((p) => p.scale)).size).toBe(stones.length);
      }
      for (const p of hung) {
        const l = plan.grown.lanterns;
        let least = Infinity;
        for (let i = 0; i < l.length; i += 3)
          least = Math.min(least, Math.hypot(l[i]! - p.x, l[i + 1]! - p.y));
        expect(least).toBeLessThan(0.01);
      }
    }
    expect([...seen].sort()).toEqual(['stones', 'tree']);
  });
});

describe('a tower', () => {
  it('stands clear of the crowns of the trees round it', () => {
    const site = place('plain', 150, plain());
    const half = kit.parts[greens.tower]!.size[2] / 2;
    let trees = 0;
    for (const seed of [2, 3, 6, 7]) {
      const plan = grow(site, seed);
      for (const p of parts(plan, greens.tower))
        for (const t of plan.grown.props.filter((q) => isTree(q.part))) {
          trees++;
          expect(Math.hypot(t.x - p.x, t.y - p.y)).toBeGreaterThan(CROWN * t.scale + half - 0.01);
        }
    }
    expect(trees).toBeGreaterThan(20);
  });
});

describe('a way in', () => {
  it('has a carved post on each side of the street', () => {
    let pairs = 0;
    for (const [, site] of villages) {
      const plan = grow(site);
      const posts = parts(plan, greens.post);
      for (const p of posts) {
        const near = Math.min(...plan.streets.map((t) => toLine(t.points, p.x, p.y)));
        expect(near).toBeLessThan(9);
        if (posts.some((q) => q !== p && Math.hypot(q.x - p.x, q.y - p.y) < 14)) pairs++;
      }
      expect(posts.length).toBeLessThanOrEqual(8);
    }
    expect(pairs).toBeGreaterThanOrEqual(4);
  });
});

describe('a town', () => {
  const plan = grow(towns[0]![1]);

  it('has a bank of turf with gates and towers, no masonry wall and no palisade', () => {
    expect(parts(plan, 'bank-bay').length).toBeGreaterThan(50);
    expect(parts(plan, 'bank-gate').length).toBe(plan.wall!.gates.length);
    expect(plan.grown.props.filter((p) => /^(town-|palisade)/.test(p.part))).toEqual([]);
  });

  it('sets its towers apart from each other and from the bank’s own', () => {
    const by = grow(place('bay', 2600, bay(), { port: true }), 3);
    const towers = parts(by, greens.tower);
    expect(towers.length).toBeGreaterThan(1);
    for (const p of towers) {
      for (const q of towers)
        if (q !== p) expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeGreaterThan(69.9);
      for (const w of by.wall!.towers)
        expect(Math.hypot(w.x - p.x, w.y - p.y)).toBeGreaterThan(15.9);
    }
  });

  it('keeps its pavilions and towers within the bank', () => {
    // The village's life laid once more within a ring that has the green at its edge.
    const [, site] = villages[3]!;
    const village = grow(site);
    const { x, y } = village.grown.founded;
    const life = (ring?: number[]) =>
      bringLife({
        plan: village,
        builds: village.grown.houses.map((h) => buildHouse(h, pack, village.grown.past.stone)),
        pack,
        kit,
        ground: finishedGround(village, site.patch),
        wet: () => false,
        rng: rng('1', 'test'),
        ring,
      }).props.filter((p) => [greens.long, greens.round, greens.tower].includes(p.part));
    const ring = [x - 5, y - 90, x + 130, y - 90, x + 130, y + 90, x - 5, y + 90];
    const out = (p: { x: number; y: number }) => !pointInPoly(p.x, p.y, ring);
    expect(life().some(out)).toBe(true);
    expect(life(ring).length).toBeGreaterThan(1);
    expect(life(ring).some(out)).toBe(false);
  });
});

describe('an oval house', () => {
  const plan = grow(villages[3]![1]);
  const cottages = plan.grown.houses.filter((h) => h.type === 'cottage' || h.type === 'farmhouse');
  const built = cottages.map((h) => buildHouse(h, pack, plan.grown.past.stone));
  const round = built.filter((b) => b.parts.some((p) => /^end-/.test(p.part)));

  it('is what most of a village lives in', () => {
    expect(round.length).toBeGreaterThan(cottages.length * 0.6);
  });

  it('keeps its door in the straight middle, stays on its plot, and is closed by its own roof', () => {
    for (const b of round) {
      const h = cottages[built.indexOf(b)]!;
      const main = b.masses[0]!;
      const long = Math.max(main.x1 - main.x0, main.z1 - main.z0);
      expect(long).toBeGreaterThan(4.19);
      const ends = b.parts.filter((p) => /^end-/.test(p.part));
      const cones = b.parts.filter((p) => /-hip-cone$/.test(p.part));
      expect(cones.length).toBe(ends.length);
      for (const p of ends) {
        // Out to the end of the record's own rectangle, and no farther.
        const out = 3.6 * p.scale[2];
        const reach = Math.max(Math.abs(p.at[0]), Math.abs(p.at[2])) + out;
        expect(reach).toBeCloseTo(h.halfLength, 5);
      }
      for (const p of cones) {
        // The cone's point lies on the ridge.
        const top = p.at[1] + 4.29 * p.scale[1];
        expect(Math.abs(top - main.top)).toBeLessThan(0.2);
      }
      for (const d of b.doors.filter((q) => q.main)) {
        expect(d.at[0]).toBeGreaterThan(main.x0);
        expect(d.at[0]).toBeLessThan(main.x1);
      }
    }
  });

  it('stands in no other pack', () => {
    for (const other of Object.values(PACKS))
      if (other.id !== pack.id)
        for (const rule of Object.values(other.houses)) expect(rule!.oval ?? 0).toBe(0);
  });
});

describe('its houses', () => {
  const plan = grow(villages[3]![1]);

  it('are of daubed wattle and stone, some with ivy, and none has it over a door or a window', () => {
    const built = plan.grown.houses.map((h) => buildHouse(h, pack, plan.grown.past.stone));
    const n = (id: string) => built.filter((b) => b.parts.some((p) => p.part === id)).length;
    expect(n('wall-wattle-bay')).toBeGreaterThan(plan.grown.houses.length * 0.4);
    expect(n('ivy-wall')).toBeGreaterThan(plan.grown.houses.length * 0.15);
    for (const b of built)
      for (const p of b.parts.filter((q) => q.part === 'ivy-wall'))
        for (const o of b.parts.filter(
          (q) => /^(door|window)-/.test(q.part) && q.at[1] >= 0 && q.at[1] < 2.2,
        ))
          expect(Math.hypot(o.at[0] - p.at[0], o.at[2] - p.at[2])).toBeGreaterThan(0.9);
  });
});
