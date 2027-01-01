import { describe, expect, it } from 'vitest';
import { pointInPoly, segDist } from '../src/world/settlements/geom';
import { defaultPast, finishedGround, growSettlement } from '../src/world/settlements/grown';

import { patchWater } from '../src/world/settlements/grown/groundPatch';
import { PACKS } from '../src/world/settlements/grown/packs';
import { hasRoom } from '../src/world/settlements/grown/stylePack';
import type { GrownPlan, SettlementPast } from '../src/world/settlements/grown/types';
import { checkPlan } from '../tools/grownChecks';
import { bay, hillside, made, place, plain, recorded, river, valley } from './grownSites';
import type { Site } from './grownSites';

const SEED = 1983;
const NORTH = PACKS['medieval-north']!;

const sites: [string, () => Site, number][] = [
  ['a village on the plain', () => place('plain', 500, plain()), SEED],
  ['a town on the plain', () => place('town', 3000, plain()), SEED],
  ['a village on a hillside of 15%', () => place('hill', 500, hillside()), SEED],
  ['a town in a valley', () => place('valley', 1500, valley()), SEED],
  [
    'a port in a bay',
    () =>
      place('bay', 900, bay(), {
        port: true,
        arterials: [{ points: [0, 60, 40, 700], roadClass: 0 }],
      }),
    SEED,
  ],
  [
    'a village by a river',
    () =>
      place('river', 700, river(), { rivers: [{ points: [70, -500, 70, 500], halfWidth: 26 }] }),
    SEED,
  ],
  ['a town on a hillside of 20%', () => place('steep', 2500, hillside(0.2)), 2],
  ['a hamlet', () => place('hamlet', 40, plain(), { arterials: [] }), SEED],
  ['Krunness, a hill village', () => recorded(840), SEED],
  ['Bedeirstad, by a bay', () => recorded(386), SEED],
  ['Taunmath, a mountain town', () => recorded(69), SEED],
];

const grown = new Map<string, { site: Site; plan: GrownPlan }>();
const planOf = (name: string): { site: Site; plan: GrownPlan } => {
  let g = grown.get(name);
  if (!g) {
    const [, make, seed] = sites.find((s) => s[0] === name)!;
    const site = make();
    grown.set(name, (g = { site, plan: growSettlement(site.input, site.patch, seed, NORTH) }));
  }
  return g;
};

describe.each(sites.map((s) => [s[0]]))('%s', (name) => {
  it('has its houses apart, dry, off the streets, their fronts to them', () => {
    const { site, plan } = planOf(name);
    const c = checkPlan(plan, site.patch);
    expect(c.homes).toBeGreaterThan(2);
    expect(c).toMatchObject({ overlaps: 0, onStreet: 0, wet: 0, unreached: 0, turned: 0 });
  });

  it('ends its steps where another street is paved', () => {
    const { streets, stairs } = planOf(name).plan.grown;
    const lines = planOf(name).plan.streets;
    let over = 0;
    for (const f of stairs)
      for (const t of [0.05, 0.5, 0.95]) {
        const x = f.x0 + (f.x1 - f.x0) * t;
        const y = f.y0 + (f.y1 - f.y0) * t;
        lines.forEach(({ points: p }, k) => {
          if (streets[k]!.name === streets[f.street]!.name) return;
          for (let i = 0; i + 3 < p.length; i += 2)
            if (segDist(x, y, p[i]!, p[i + 1]!, p[i + 2]!, p[i + 3]!).d < streets[k]!.halfWidth)
              return void over++;
        });
      }
    expect(over).toBe(0);
  });

  it('keeps streets within their grade, and steps within a stride', () => {
    const { plan } = planOf(name);
    const { streets, stairs } = plan.grown;
    plan.streets.forEach((s, i) => {
      const q = streets[i]!;
      expect(q.z).toHaveLength(s.points.length / 2);
      // A road from the world's graph keeps the grade it came with.
      if (q.role === 'main' || q.role === 'steps' || q.role === 'path') return;
      if (q.reason.includes('leaves the place') || q.role === 'street') return;
      expect(s.grade).toBeLessThanOrEqual(NORTH.layout.streets[q.role].maxGrade * 1.08);
    });
    for (const f of stairs) {
      expect(f.z1).toBeGreaterThanOrEqual(f.z0);
      expect((f.z1 - f.z0) / f.risers).toBeLessThanOrEqual(0.2);
      expect(streets[f.street]!.role).toBe('steps');
    }
  });

  it('lets no hill come in over the floor of a room', () => {
    const { site, plan } = planOf(name);
    const ground = finishedGround(plan, site.patch);
    for (const h of plan.grown.houses) {
      if (!hasRoom((PACKS[h.pack ?? plan.grown.pack] ?? NORTH).houses[h.type])) continue;
      const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
      for (const a of [-0.9, 0, 0.9])
        for (const b of [-0.9, 0, 0.9]) {
          const [u, v] = [a * h.halfLength, b * h.halfWidth];
          expect(ground(h.x + u * c - v * s, h.y + u * s + v * c)).toBeLessThan(h.floorZ + 0.1);
        }
    }
  });

  it('sets every floor over the finished ground', () => {
    const { site, plan } = planOf(name);
    const ground = finishedGround(plan, site.patch);
    for (const h of plan.grown.houses) {
      expect(h.lowZ).toBeLessThanOrEqual(h.floorZ);
      // A mill's wall goes down to the bed of its stream.
      expect(h.floorZ - h.lowZ).toBeLessThan(h.water === undefined ? 3.6 : 4.6);
      const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
      // Before the door, or before the temple's stoop.
      const before = NORTH.houses[h.type]?.whole?.before ?? 0;
      const out = h.halfWidth + before + 0.6;
      const door = ground(h.x + out * s, h.y - out * c);
      expect(Math.abs(door - h.frontZ!)).toBeLessThan(1e-3);
      expect(h.floorZ).toBeGreaterThan(door);
    }
    for (const w of plan.grown.walls) {
      expect(w.top).toHaveLength(w.points.length / 2);
      w.top.forEach((z, i) => expect(z).toBeGreaterThan(w.foot[i]!));
    }
  });

  it('tells itself as a settlement plan', () => {
    const { site, plan } = planOf(name);
    const { houses, plots, streets, quarters } = plan.grown;
    expect(plan.buildings).toHaveLength(houses.length);
    expect(plan.streets).toHaveLength(streets.length);
    expect(plan.parcels).toHaveLength(plots.length);
    houses.forEach((h, k) => {
      expect(h.id).toBe(`${plan.key}/building/${k}`);
      expect(plan.buildings[k]!.parcel).toBe(h.plot);
      expect(quarters[h.quarter]).toBeDefined();
    });
    for (const p of plan.parcels) expect(plan.blocks[p.block]).toBeDefined();
    // The commons lie under the settlement on dry ground: any place over them is a plot's or theirs.
    const first = 1 + Math.max(...plan.parcels.map((p) => p.block));
    const commons = plan.blocks.slice(first);
    expect(commons.length).toBeGreaterThan(0);
    for (const b of commons) {
      const [x0, y0, x1, y1] = [b.polygon[0]!, b.polygon[1]!, b.polygon[4]!, b.polygon[5]!];
      for (let x = x0 + 4; x < x1; x += 8) {
        expect(patchWater(site.patch, x, (y0 + y1) / 2)).toBe(false);
      }
    }
    for (const q of streets) expect(q.name && q.reason).toBeTruthy();
    // Pieces of one street bear one name, and no two streets the same.
    const names = new Map<string, string>();
    for (const q of streets) {
      expect(names.get(q.name) ?? q.reason).toBe(q.reason);
      names.set(q.name, q.reason);
    }
  });
});

describe('the grown planner', () => {
  it('gives the same plan twice, and another for another seed', () => {
    const site = place('twice', 600, hillside());
    const [a, b] = [0, 1].map(() => growSettlement(site.input, site.patch, SEED, NORTH));
    expect(a).toEqual(b);
    const c = growSettlement(site.input, site.patch, SEED + 1, NORTH);
    expect(c.grown.houses.map((h) => h.x)).not.toEqual(a!.grown.houses.map((h) => h.x));
  });

  it('ends a track at the shore of a bay it leads over', () => {
    const patch = made(500, (x) => Math.min(3, 0.05 * (110 - x) + 0.3));
    const site = place('track over a bay', 420, patch, { arterials: [], ways: [0, Math.PI] });
    const plan = growSettlement(site.input, patch, SEED, NORTH);
    expect(plan.streets.length).toBeGreaterThan(2);
    for (const q of plan.streets)
      for (let k = 0; k < q.points.length; k += 2)
        expect(patchWater(patch, q.points[k]!, q.points[k + 1]!)).toBe(false);
    // Its bed no longer falls to the sea's floor, which dug the dry ground before it.
    const ground = finishedGround(plan, patch);
    for (let y = -200; y <= 200; y += 4)
      for (let x = 60; x <= 112; x += 4)
        if (!patchWater(patch, x, y)) expect(ground(x, y), `${x}, ${y}`).toBeGreaterThan(0);
  });

  it('builds for its people', () => {
    const homes = (name: string): number =>
      planOf(name).plan.grown.houses.filter((h) => h.type !== 'barn' && h.type !== 'shed').length;
    expect(homes('a village on the plain')).toBeGreaterThanOrEqual(80);
    expect(homes('a village on the plain')).toBeLessThanOrEqual(120);
    expect(homes('a town on the plain')).toBeGreaterThanOrEqual(380);
    expect(homes('a town on the plain')).toBeLessThanOrEqual(520);
    expect(homes('a hamlet')).toBeLessThanOrEqual(12);
  });

  it('gives a village its shrine, inn, smithy and hall, and a town a wall with gates', () => {
    const types = new Set(planOf('a village on the plain').plan.grown.houses.map((h) => h.type));
    for (const t of ['shrine', 'inn', 'smithy', 'hall'] as const) expect(types).toContain(t);
    const { plan } = planOf('a town on the plain');
    expect(plan.wall!.gates.length).toBeGreaterThanOrEqual(2);
    expect(plan.wall!.towers.length).toBeGreaterThan(6);
    expect(plan.grown.plots.some((p) => p.use === 'market')).toBe(true);
    expect(planOf('a village on the plain').plan.wall).toBeNull();
  });

  it('keeps the ground along the inside of its wall as pasture', () => {
    const { plan, site } = planOf('a town on the plain');
    let open = 0;
    let bare = 0;
    for (const { points: p } of plan.wall!.sections)
      for (let i = 0; i + 1 < p.length; i += 2) {
        const r = Math.hypot(p[i]!, p[i + 1]!);
        const [x, y] = [p[i]! * (1 - 22 / r), p[i + 1]! * (1 - 22 / r)];
        if (patchWater(site.patch, x, y)) continue;
        open++;
        const street = plan.streets.some(({ points: q }, k) =>
          q.some(
            (_, n) =>
              n % 2 === 0 &&
              n + 3 < q.length &&
              segDist(x, y, q[n]!, q[n + 1]!, q[n + 2]!, q[n + 3]!).d <
                plan.grown.streets[k]!.halfWidth + 1,
          ),
        );
        if (!street && !plan.blocks.some((b) => pointInPoly(x, y, b.polygon))) bare++;
      }
    expect(open).toBeGreaterThan(20);
    expect(bare).toBe(0);
  });

  it('gives a city its quarters, an outgrown wall and suburbs beyond the standing one', () => {
    const site = place('city', 9000, plain());
    const plan = growSettlement(site.input, site.patch, SEED, NORTH);
    const { quarters, houses, oldWalls } = plan.grown;
    expect(checkPlan(plan, site.patch)).toMatchObject({ overlaps: 0, onStreet: 0, unreached: 0 });
    const kinds = new Set(quarters.map((q) => q.kind));
    for (const k of ['market', 'heart', 'craft', 'homes', 'suburb'] as const)
      expect(kinds).toContain(k);
    expect(new Set(quarters.map((q) => q.name)).size).toBe(quarters.length);
    expect(oldWalls!.length).toBeGreaterThan(0);
    expect(plan.wall!.gates.length).toBeGreaterThanOrEqual(3);
    // Trades keep together, and the heart is richer than the suburbs.
    const mean = (kind: string): number => {
      const own = houses.filter((h) => quarters[h.quarter]?.kind === kind);
      return own.reduce((n, h) => n + h.wealth, 0) / own.length;
    };
    const shops = (kind: string): number => {
      const own = houses.filter((h) => quarters[h.quarter]?.kind === kind && h.type !== 'shed');
      return own.filter((h) => h.type === 'workshop').length / own.length;
    };
    expect(shops('craft')).toBeGreaterThan(2 * shops('homes'));
    expect(mean('heart')).toBeGreaterThan(mean('suburb'));
  });

  it('grows from the first era to the last', () => {
    const { eras, houses, streets } = planOf('a town on the plain').plan.grown;
    expect(eras.length).toBeGreaterThanOrEqual(3);
    eras.forEach((e, i) => i && expect(e.year).toBeGreaterThan(eras[i - 1]!.year));
    for (const h of houses) expect(h.era).toBeLessThan(eras.length);
    // Every era left houses, and the first ways are the oldest.
    for (let k = 0; k < eras.length; k++) expect(houses.some((h) => h.era === k)).toBe(true);
    expect(streets[0]!.era).toBe(0);
  });

  it('keeps organic streets from running straight, and lays a grid from a grid pack', () => {
    const site = place('grid', 900, plain());
    const north = growSettlement(site.input, site.patch, SEED, NORTH);
    const modern = growSettlement(site.input, site.patch, SEED, PACKS.modern!);
    const c = checkPlan(modern, site.patch);
    expect(c).toMatchObject({ overlaps: 0, onStreet: 0, wet: 0, unreached: 0, turned: 0 });
    expect(modern.metrics.gridOrder).toBeGreaterThan(north.metrics.gridOrder + 0.1);
    expect(modern.wall).toBeNull();
  });

  it('shows what befell it', () => {
    const site = place('scars', 1500, plain());
    const base = defaultPast(site.input, site.patch, SEED);
    const now = base.presentYear;
    const past: SettlementPast = {
      ...base,
      state: 'declining',
      population: [
        { year: now - 900, people: 60 },
        { year: now - 500, people: 600 },
        { year: now - 200, people: 1900 },
        { year: now, people: 1500 },
      ],
      events: [
        { year: now - 40, kind: 'decline', weight: 0.7, text: '' },
        { year: now - 10, kind: 'siege', weight: 0.9, text: '' },
        { year: now - 3, kind: 'fire', weight: 0.8, text: '' },
      ],
    };
    const plan = growSettlement(site.input, site.patch, SEED, NORTH, { past });
    const states = new Set(plan.grown.houses.map((h) => h.state));
    for (const s of ['burnt', 'abandoned', 'scorched'] as const) expect(states).toContain(s);
    expect(plan.grown.plots.some((p) => p.use === 'burnt')).toBe(true);
    expect(plan.grown.wallMarks?.[0]?.kind).toBe('breached');
  });
});
