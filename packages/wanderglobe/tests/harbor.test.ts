/**
 * The harbors of ports (WP-2.201) and of places on lakes (WP-2.237), on made shores and on Vaubaastby of seed 1983 as recorded: who
 * gets one and how large, that every deck is carried and every jetty's end reached on foot, that
 * a swimmer climbs out at low water and at high, that no house stands in the water, that
 * nothing changes where there is no port, and that a harbor draws no wall round empty ground.
 */
import { Group, MeshBasicNodeMaterial } from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { KitLibrary } from '../src/render/world/city/kitProps';
import { AFLOAT, PileWorks, timberMesh } from '../src/render/world/city/pileWorks';
import { KinematicBody } from '../src/world/body';
import { ObstacleField, structureSource, townSolids } from '../src/world/obstacles';
import { SettlementFrame } from '../src/world/settlements/frame';
import { finishedGround, growSettlement } from '../src/world/settlements/grown';
import { patchAreaOf, patchHeight } from '../src/world/settlements/grown/groundPatch';
import { HARBOR, jettiesFor, quayFor } from '../src/world/settlements/grown/harbor/site';
import { packForStyle } from '../src/world/settlements/grown/packs';
import type { GroundPatch, GrownPlan, Harbor } from '../src/world/settlements/grown/types';
import { packPlan } from '../src/world/settlements/pack';
import { deckAt, PILES, pileTimbers } from '../src/world/structures/piles';
import { made, place, recorded } from './grownSites';
import type { Site } from './grownSites';

const R = 500_000;
const TIDE = 0.5;

/** A shore to the south with a bay in it, that falls to 6 m under the sea. */
const shore = (south = 90): GroundPatch => ({
  ...made(
    700,
    (x, y) => Math.max(-6, Math.min(7, 0.075 * (y + south + 24 * Math.cos(x / 110)) + TIDE)),
    TIDE,
  ),
  highWater: TIDE,
});

const grow = (s: Site, seed = 1983): GrownPlan =>
  growSettlement(s.input, s.patch, seed, packForStyle(s.input.style)!, { radius: R });

const port = (people: number, patch = shore(), more: Partial<Site['input']> = {}): Site =>
  place(`port-${people}`, people, patch, { port: true, ...more });

const town = recorded(47);
const PLANS: [string, Site, GrownPlan][] = (
  [
    ['a hamlet', port(60)],
    ['a village', port(700)],
    ['Vaubaastby', town],
  ] as [string, Site][]
).map(([name, s]) => [name, s, grow(s)]);
const lengthOf = (h: Harbor): number => {
  let l = 0;
  for (let i = 2; i < h.quay.length; i += 2)
    l += Math.hypot(h.quay[i]! - h.quay[i - 2]!, h.quay[i + 1]! - h.quay[i - 1]!);
  return l;
};

describe('who has a harbor', () => {
  it('a port whose sea is in reach, and no other place', () => {
    for (const [name, , plan] of PLANS) expect(plan.grown.harbor, name).toBeDefined();
    const s = port(700);
    expect(grow({ ...s, input: { ...s.input, port: false } }).grown.harbor).toBeUndefined();
    expect(grow(port(700, shore(520))).grown.harbor).toBeUndefined();
    const inland = { ...made(500, () => 20), highWater: TIDE };
    expect(grow(port(700, inland)).grown.harbor).toBeUndefined();
  });

  it('none where the ground was read without the level of its high water', () => {
    const { highWater: _, ...old } = shore();
    expect(grow(port(700, old)).grown.harbor).toBeUndefined();
  });

  it('asks for the level of the water for a port alone', () => {
    const { input } = port(700);
    expect(patchAreaOf(input).highWater).toBe(0);
    expect(patchAreaOf({ ...input, port: false })).not.toHaveProperty('highWater');
  });

  it('a lake serves as the sea does, at its own level and without a tide', () => {
    const sea = shore();
    const lake = 40;
    const patch: GroundPatch = {
      ...sea,
      height: sea.height.map((h) => h - TIDE + lake),
      highWater: 0.3,
      lakeLevel: lake,
    };
    const h = grow(port(700, patch)).grown.harbor!;
    expect([h.level, h.highWater, h.lowWater]).toEqual([lake, lake, lake]);
    expect(h.top).toBeGreaterThan(lake + 1);
  });

  it('a place on a lake has one without being a port, on the lake alone (WP-2.237)', () => {
    const lake = 40;
    const { highWater: _, ...sea } = shore();
    const raised = { ...sea, height: sea.height.map((h) => h - TIDE + lake) };
    const at = (people: number, patch: GroundPatch) =>
      grow(port(people, patch, { port: false })).grown;
    for (const people of [60, 700]) {
      const g = at(people, { ...raised, lakeLevel: lake });
      expect([g.harbor!.level, g.harbor!.highWater, g.harbor!.lowWater]).toEqual([
        lake,
        lake,
        lake,
      ]);
      expect(g.harbor!.boats.length).toBeGreaterThan(0);
      for (const b of g.harbor!.boats)
        expect(lake - patchHeight(raised, b.x, b.y)).toBeGreaterThan(HARBOR.dries - 0.1);
      expect(at(people, raised).harbor).toBeUndefined();
      // The water in reach lies at another level than the lake: it is a river's or the sea.
      expect(at(people, { ...raised, lakeLevel: lake + 30 }).harbor).toBeUndefined();
    }
  });
});

describe('how large it is', () => {
  it('goes by the people: one jetty at a hamlet, a long quay with several at a city', () => {
    expect([60, 300, 1700, 6300, 55_000].map(jettiesFor)).toEqual([1, 1, 2, 3, 8]);
    const quays = [60, 1700, 6300, 55_000].map(quayFor);
    expect(quays).toEqual([...quays].sort((a, b) => a - b));
    expect(quays[0]).toBeLessThan(25);
    expect(quays[3]).toBeGreaterThan(200);
    const [hamlet, , large] = PLANS.map(([, , p]) => p.grown.harbor!);
    expect(hamlet!.jetties).toHaveLength(1);
    expect(hamlet!.cranes ?? []).toHaveLength(0);
    expect(large!.jetties.length).toBeGreaterThanOrEqual(2);
    expect(large!.cranes).toHaveLength(1);
    expect(lengthOf(large!)).toBeGreaterThan(2 * lengthOf(hamlet!));
  });
});

/** A plan point `u` along and `v` across a deck, as shares of its half sizes. */
function on(d: Harbor['decks'][number], u: number, v: number): [number, number] {
  const [c, s] = [Math.cos(d.angle), Math.sin(d.angle)];
  const [a, b] = [u * d.halfLength, v * d.halfWidth];
  return [d.x + a * c - b * s, d.y + a * s + b * c];
}

describe.each(PLANS)('the harbor of %s', (_, site, plan) => {
  const g = plan.grown;
  const h = g.harbor!;
  const bed = (x: number, y: number): number => patchHeight(site.patch, x, y);
  const finished = finishedGround(plan, site.patch);

  it('is the same each time', () => {
    expect(JSON.stringify(grow(site))).toBe(JSON.stringify(plan));
  });

  it('stands clear of high water, and its boats float or lie on a shore that dries', () => {
    for (const d of h.decks) expect(d.z - h.highWater).toBeGreaterThanOrEqual(HARBOR.over - 1e-6);
    expect(h.boats.length).toBeGreaterThan(0);
    for (const b of h.boats) {
      const over = b.z + (h.rest ?? h.lowWater) - bed(b.x, b.y);
      expect(over).toBeGreaterThan(-0.2);
      if (h.rest !== undefined) expect(over).toBeLessThan(0.2);
    }
    // Every jetty reaches water at the middle of the tide.
    for (const j of h.jetties) expect(bed(j.x1, j.y1)).toBeLessThan(h.level);
  });

  it('carries every deck on piles that stand in the ground', () => {
    const most = Math.hypot(PILES.bent, PILES.across) / 2 + 0.6;
    for (const p of h.piles) {
      expect(p.foot).toBeLessThan(bed(p.x, p.y) - 0.5);
      const over = deckAt(h, p.x, p.y)!;
      expect(p.top).toBeLessThan(over);
      expect(p.top).toBeGreaterThan(over - PILES.slab);
    }
    for (const d of h.decks)
      for (let u = -1; u <= 1; u += 0.1)
        for (const v of [-1, 0, 1]) {
          const [x, y] = on(d, u, v);
          // Along the street it lies on the bank; over the water it stands on its piles.
          if (finished(x, y) > d.z - PILES.slab - 0.35) continue;
          expect(Math.min(...h.piles.map((p) => Math.hypot(p.x - x, p.y - y)))).toBeLessThan(most);
        }
  });

  it('keeps every house out of the water at high tide, and off the decks', () => {
    for (const q of g.houses) {
      const [c, s] = [Math.cos(q.angle), Math.sin(q.angle)];
      for (const u of [-1, 0, 1])
        for (const v of [-1, 0, 1]) {
          const x = q.x + u * q.halfLength * c - v * q.halfWidth * s;
          const y = q.y + u * q.halfLength * s + v * q.halfWidth * c;
          expect(bed(x, y)).toBeGreaterThan(h.highWater);
          expect(deckAt(h, x, y)).toBeNull();
        }
    }
    // Nothing of the town grows through the planks.
    for (const p of g.props) {
      const deck = deckAt(h, p.x, p.y);
      if (deck !== null) expect(p.z, p.part).toBeCloseTo(deck, 6);
    }
  });

  it('is drawn whole at every distance, its boats on the tide', () => {
    for (const level of [0, 1, 2] as const) {
      const all = [...pileTimbers(h, level)];
      expect(all.filter((t) => t.look === 'pile').length).toBeGreaterThanOrEqual(h.piles.length);
      expect(all.reduce((n, t) => n + timberMesh(t, level).index.length / 3, 0)).toBeLessThan(
        60_000,
      );
    }
    const f = new SettlementFrame(plan.center, R);
    const origin = new Vec3d(...f.toSphere(0, 0)).scale(R);
    const group = new Group();
    const w = new PileWorks(h, f, origin, new MeshBasicNodeMaterial(), group, new KitLibrary());
    while (w.step());
    const lift = (tide: number): number => {
      const eye = origin.clone().scale(1 + 10 / R);
      w.place(eye, 0, tide);
      return group.children.find((c) => c.name === 'grown:boats')!.position.length() / AFLOAT;
    };
    // The eye is over the origin, so the boats' distance under it falls as the water rises.
    expect(lift(0) - lift(1)).toBeCloseTo(h.highWater - h.level, 3);
    expect(lift(-1) - lift(1)).toBeCloseTo(h.highWater - (h.rest ?? h.lowWater), 3);
  });

  // ---- A body on it ----
  const frame = new SettlementFrame(plan.center, R);
  const at = (x: number, y: number): Vec3d => new Vec3d(...frame.toSphere(x, y));
  const xy = (d: Readonly<Vec3d>): [number, number] => frame.toPlane(d.x, d.y, d.z);
  const packed = packPlan(plan);
  const [mx, my] = [h.quay[0]!, h.quay[1]!];
  const solids = new ObstacleField({
    radius: R,
    reach: 60,
    sources: [
      structureSource(
        [
          {
            center: at(mx, my),
            reach: 1200,
            solids: (put) => townSolids(packed, R, { x: mx, y: my, reach: 1200 }, () => null, put),
          },
        ],
        R,
      ),
    ],
  });
  const body = (x: number, y: number, level: number, feet = Infinity): KinematicBody => {
    const b = new KinematicBody(
      R,
      { height: (d) => Math.max(finished(...xy(d)), level - 1.1), waterLevel: () => level },
      {
        height: 1.8,
        footprint: 0.5,
        step: 0.35,
        stepDown: 0.3,
        climb: Math.tan(40 * DEG),
        probe: 0.5,
        stand: Math.tan(46 * DEG),
        gravity: 9.81,
      },
    );
    b.obstacles = solids;
    solids.follow(b);
    b.place(at(x, y), feet);
    solids.settle();
    b.place(at(x, y), feet);
    if (feet < Infinity) {
      b.height = feet;
      b.onGround = true;
      b.step(new Vec3d(), 1 / 60);
    }
    return b;
  };
  const go = (b: KinematicBody, x: number, y: number, each?: () => void): number => {
    const to = at(x, y);
    let left = to.distanceTo(b.spot) * R;
    const most = 40 + left / 0.05;
    for (let k = 0; k < most && left > 0.12; k++) {
      solids.settle();
      b.step(to.clone().sub(b.spot).normalize().scale(Math.min(0.06, left)), 1 / 60);
      each?.();
      left = to.distanceTo(b.spot) * R;
    }
    return left;
  };

  it('is reached on foot from the heart: every jetty to its end without a jump or a gap', () => {
    const { nodes, links } = g.walk;
    const n = nodes.length / 3;
    const next: number[][] = Array.from({ length: n }, () => []);
    for (let i = 0; i < links.length; i += 2) {
      next[links[i]!]!.push(links[i + 1]!);
      next[links[i + 1]!]!.push(links[i]!);
    }
    const near = (x: number, y: number): number => {
      let best = 0;
      let d = Infinity;
      for (let k = 0; k < n; k++) {
        const e = Math.hypot(nodes[3 * k]! - x, nodes[3 * k + 1]! - y);
        if (e < d) [best, d] = [k, e];
      }
      return best;
    };
    const start = near(0, 0);
    const before = new Int32Array(n).fill(-1);
    const list = [start];
    before[start] = start;
    for (const a of list)
      for (const b of next[a]!)
        if (before[b]! < 0) {
          before[b] = a;
          list.push(b);
        }
    for (const j of h.jetties) {
      const end = near(j.x1, j.y1);
      expect(Math.hypot(nodes[3 * end]! - j.x1, nodes[3 * end + 1]! - j.y1)).toBeLessThan(0.1);
      expect(before[end], 'joined to the heart').toBeGreaterThanOrEqual(0);
      const way = [end];
      while (way[0] !== start) way.unshift(before[way[0]!]!);
      // The last stretch, from the harbor's street on: the streets have tests of their own.
      const last = way.slice(-Math.min(way.length, 40));
      const b = body(nodes[3 * last[0]!]!, nodes[3 * last[0]! + 1]!, h.highWater);
      let was = b.height;
      const smooth = (): void => {
        expect(b.onGround).toBe(true);
        expect(Math.abs(b.height - was)).toBeLessThan(0.36);
        expect(b.height).toBeGreaterThan(h.highWater);
        was = b.height;
      };
      for (const k of last)
        expect(go(b, nodes[3 * k]!, nodes[3 * k + 1]!, smooth)).toBeLessThan(0.3);
      expect(Math.abs(b.height - h.top)).toBeLessThan(0.08);
    }
  }, 60_000);

  it('lets a swimmer climb out by every steps, at low water and at high', () => {
    const steps = h.slopes.filter((q) => q.kind === 'steps');
    expect(steps.length).toBeGreaterThanOrEqual(h.jetties.length);
    let swum = 0;
    for (const level of [h.lowWater, h.highWater])
      for (const q of steps) {
        const l = Math.hypot(q.x1 - q.x0, q.y1 - q.y0);
        const [ox, oy] = [(q.x0 - q.x1) / l, (q.y0 - q.y1) / l];
        const [x, y] = [q.x0 + 2 * ox, q.y0 + 2 * oy];
        const deep = finished(x, y) < level - 1.1;
        if (deep) swum++;
        const b = deep ? body(x, y, level, level - 1.1) : body(x, y, level, finished(x, y));
        expect(go(b, q.x1 - 1.1 * ox, q.y1 - 1.1 * oy)).toBeLessThan(0.2);
        expect(Math.abs(b.height - h.top)).toBeLessThan(0.08);
      }
    expect(swum).toBeGreaterThan(0);
  });
});

describe('the wall of a harbor town', () => {
  it('leaves out the empty far bank of a stream that the harbor draws its line over', () => {
    // Stihaa of seed 1983 where it was founded ashore (WP-2.202): a stream passes its harbor.
    const s = recorded(58);
    const plan = grow(s, s.seed);
    expect(plan.grown.harbor).toBeTruthy();
    const { sections, gates } = plan.wall!;
    expect(gates.length).toBeGreaterThan(2);
    const lots = plan.grown.plots.map((p) => p.polygon);
    let total = 0;
    let idle = 0;
    for (const { points: p } of sections)
      for (let i = 0; i + 3 < p.length; i += 2) {
        const [x, y] = [(p[i]! + p[i + 2]!) / 2, (p[i + 1]! + p[i + 3]!) / 2];
        const long = Math.hypot(p[i + 2]! - p[i]!, p[i + 3]! - p[i + 1]!);
        total += long;
        const near = lots.some((l) =>
          l.some((_, k) => k % 2 === 0 && Math.hypot(l[k]! - x, l[k + 1]! - y) < 60),
        );
        if (!near) idle += long;
      }
    expect(total).toBeGreaterThan(1000);
    expect(idle).toBeLessThan(60);
  });
});
