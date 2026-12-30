/**
 * The wet lands' settlements as they are laid out (WP-2.229): the same twice, every door, stair
 * and landing within reach on foot, houses loosely set on posts that take the slope, steps and
 * boats where there is water and no house in it, trees off the roofs and the way in, a palisade
 * round a town and nothing round a village, and ground trodden only where people walk.
 */
import { describe, expect, it } from 'vitest';
import { MODEL_SPECS } from '../src/render/common/models/library';
import { DAMP_EARTH, dustOf } from '../src/render/world/city/dustTone';
import { segDist } from '../src/world/settlements/geom';
import { growSettlement } from '../src/world/settlements/grown';
import { DRESS_KINDS, PLANT_FIELDS } from '../src/world/settlements/grown/dressing';
import { patchWater } from '../src/world/settlements/grown/groundPatch';
import { kitOf, PACKS } from '../src/world/settlements/grown/packs';
import type { GrownPlan } from '../src/world/settlements/grown/types';
import { CHUNK, FIELD_TEXELS, FieldIndex, packPlan } from '../src/world/settlements/pack';
import { Ground } from '../src/world/settlements/types';
import { groundOnly } from '../src/workers/cityCore';
import { walkPlan } from '../tools/grownWalk';
import { hillside, made, place, plain, river } from './grownSites';
import type { Site } from './grownSites';

const raised = PACKS['raised-timber']!;
const kit = kitOf(raised)!;
const rolling = () => made(300, (x, y) => 60 + 0.05 * x + 4 * Math.sin(x / 80) * Math.cos(y / 90));
const sites: [string, Site, boolean][] = [
  ['a hamlet', place('hamlet', 45, plain(), { arterials: [] }), false],
  ['a village', place('plain', 500, plain()), false],
  ['a village on a hillside', place('slope', 400, hillside()), false],
  ['a village by a river', place('river', 500, river()), false],
  ['a town', place('town', 3000, rolling()), true],
  [
    'a city',
    place(
      'city',
      12_000,
      made(1100, (x, y) => 20 + 2 * Math.sin(x / 190) + y / 200),
    ),
    true,
  ],
];
const grow = (s: Site): GrownPlan => growSettlement(s.input, s.patch, 11, raised);

describe.each(sites)('%s', (name, site, town) => {
  const plan = grow(site);
  const g = plan.grown;
  const of = (part: string) => g.props.filter((p) => p.part === part);

  it('is the same twice', () => {
    expect(JSON.stringify(grow(site)) === JSON.stringify(plan)).toBe(true);
  });

  // A city's walk takes most of a minute, and more on a loaded machine.
  it('is within reach on foot: doors, stairs, verandas and landings', { timeout: 180_000 }, () => {
    const w = walkPlan(plan, site.patch, raised);
    expect(w).toMatchObject({ shut: [], lost: [], closed: [], apart: [], joined: 1 });
  });

  it('is made of its own kit, with its own trees', () => {
    for (const p of g.props) {
      if (p.part.startsWith('tree:')) {
        expect(['tree:palm-green', 'tree:broadleaf']).toContain(p.part);
        expect(MODEL_SPECS[`tree-${p.part.slice(5)}`], p.part).toBeDefined();
      } else if (!p.part.includes(':')) expect(kit.parts[p.part], p.part).toBeDefined();
    }
    expect(of('pounding-shed').length).toBeGreaterThan(g.houses.length > 60 ? 0 : -1);
  });

  it('keeps its trees off the roofs and off the streets', () => {
    const trees = g.props.filter((p) => p.part.startsWith('tree:'));
    expect(trees.length).toBeGreaterThan(g.houses.length * 0.5);
    let [under, inWay] = [0, 0];
    for (const p of trees) {
      for (const h of g.houses) {
        const [x, y] = [p.x - h.x, p.y - h.y];
        if (Math.abs(x) + Math.abs(y) > 60) continue;
        const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
        const out = Math.max(
          Math.abs(x * c + y * s) - h.halfLength,
          Math.abs(y * c - x * s) - h.halfWidth,
        );
        if (out < 0.8) under++;
      }
      plan.streets.forEach(({ points: q }, k) => {
        for (let i = 0; i + 3 < q.length; i += 2)
          if (segDist(p.x, p.y, q[i]!, q[i + 1]!, q[i + 2]!, q[i + 3]!).d < g.streets[k]!.halfWidth)
            inWay++;
      });
    }
    expect([under, inWay]).toEqual([0, 0]);
  });

  it('has a palisade where it is a town, and none where it is a village', () => {
    expect(of('town-wall-bay').length).toBe(0);
    const [bays, gates] = [of('palisade-bay').length, of('palisade-gate').length];
    if (!town) expect(bays + gates).toBe(0);
    else {
      expect(bays).toBeGreaterThan(20);
      expect(gates).toBeGreaterThan(0);
    }
  });

  it('stands on posts and not on cut ground', () => {
    if (name.includes('hillside')) {
      expect(g.houses.filter((h) => (h.rise ?? 0) > 0.3).length).toBeGreaterThan(5);
      expect(g.benches.length).toBeLessThan(g.houses.length * 0.6);
    }
    for (const h of g.houses) expect(h.rise ?? 0).toBeLessThan(2);
  });

  it('has every stretch of its ways drawn whole on the ground, as the worker lays it', () => {
    const index = new FieldIndex(groundOnly(packPlan(plan)));
    const texel = CHUNK / FIELD_TEXELS;
    let cut = 0;
    let all = 0;
    for (const s of plan.streets) {
      for (let i = 0; i + 3 < s.points.length; i += 2) {
        const x = (s.points[i]! + s.points[i + 2]!) / 2;
        const y = (s.points[i + 1]! + s.points[i + 3]!) / 2;
        const [i0, j0] = [Math.floor(x / texel - 0.5), Math.floor(y / texel - 0.5)];
        // What the shader measures: the nearest of the stretches its four texels name.
        let d = Infinity;
        for (const u of [i0, i0 + 1])
          for (const v of [j0, j0 + 1]) {
            const k = index.nearestSegment((u + 0.5) * texel, (v + 0.5) * texel, 40);
            if (k < 0) continue;
            const g = index.segment(k);
            d = Math.min(d, segDist(x, y, g[0]!, g[1]!, g[2]!, g[3]!).d - g[4]!);
          }
        all++;
        if (d > 0) cut++;
      }
    }
    // A few first steps off a wider way are half under its edge.
    expect(cut / all).toBeLessThan(0.01);
  });

  it('is trodden where people walk and green between', () => {
    const d = g.dressing!;
    expect(d.damp).toBe(true);
    expect(d.drifts.length).toBe(0);
    expect(d.plants.length / PLANT_FIELDS).toBeGreaterThan(g.houses.length);
    for (let o = 0; o < d.plants.length; o += PLANT_FIELDS)
      expect(['cover-fern', 'cover-fern-tall', 'cover-bush', 'cover-tuft']).toContain(
        DRESS_KINDS[d.plants[o]!],
      );
    const grounds = new Set(plan.blocks.map((b) => b.ground));
    expect(grounds.has(Ground.Paving)).toBe(false);
    expect(grounds.has(Ground.Croft)).toBe(true);
  });
});

it('goes down to the river: steps, boats, and no house in the water', () => {
  const site = place('river', 500, river());
  const g = grow(site).grown;
  const steps = g.props.filter((p) => p.part === 'landing-steps');
  expect(steps.length).toBeGreaterThan(1);
  for (const p of steps) {
    const at = (a: number) =>
      patchWater(site.patch, p.x - Math.sin(p.angle) * -a, p.y + Math.cos(p.angle) * -a);
    expect([at(4), at(-4)]).toEqual([true, false]);
  }
  expect(g.props.some((p) => p.part === 'rowboat')).toBe(true);
  for (const h of g.houses)
    for (const [u, v] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const) {
      const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
      const [a, b] = [u * h.halfLength, v * h.halfWidth];
      expect(patchWater(site.patch, h.x + c * a - s * b, h.y + s * a + c * b)).toBe(false);
    }
});

it('has damp earth: darker than a dry land’s dust, and browner than the bare clay', () => {
  const open = [0.2, 0.3, 0.12] as const;
  const [wet, dry] = [dustOf(open, 25, 0.8, 0, true), dustOf(open, 25, 0.8)];
  const sum = (t: readonly number[]) => t[0]! + t[1]! + t[2]!;
  expect(sum(wet.seen)).toBeLessThan(sum(dry.seen));
  expect(wet.seen[0]! / wet.seen[1]!).toBeLessThan(2.4);
  expect(sum(DAMP_EARTH)).toBeLessThan(1);
});

describe.each([
  ['raised-timber', 'medieval-north'],
  ['raised-timber', 'earthen-courts'],
  ['medieval-north', 'raised-timber'],
  ['earthen-courts', 'raised-timber'],
])('a %s village with houses of %s', (host, guest) => {
  const site = place('slope', 600, rolling(), {
    guests: { pack: guest, share: 0.35, toward: [0, 1] },
  });
  const plan = growSettlement(site.input, site.patch, 11, PACKS[host]);

  it('has whole houses of both, and a way to every door', () => {
    const { houses } = plan.grown;
    const theirs = houses.filter((h) => h.pack);
    expect(theirs.length).toBeGreaterThan(10);
    for (const h of theirs) expect(h.pack).toBe(guest);
    // Only a house on posts takes a slope with them.
    for (const h of houses) if (h.rise !== undefined) expect(h.pack ?? host).toBe('raised-timber');
    const w = walkPlan(plan, site.patch, PACKS[host]!);
    expect(w).toMatchObject({ shut: [], lost: [], closed: [], apart: [], joined: 1 });
  });
});
