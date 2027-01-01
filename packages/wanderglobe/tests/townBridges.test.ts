/**
 * The bridges of settlements on two banks (WP-2.234), on made rivers and on Snatael of seed 1983
 * as its history settled it: who gets one and where, that it clears the water and stands on its
 * banks without a step, that nothing stands on it, that a body walks from a door on one bank to a
 * door on the other and not through its rails, and that nothing changes where there is none.
 */
import { describe, expect, it } from 'vitest';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { earthBridge } from '../src/render/world/city/earthBridge';
import { timberMesh } from '../src/render/world/city/pileWorks';
import { KinematicBody } from '../src/world/body';
import { ObstacleField, structureSource, townSolids } from '../src/world/obstacles';
import { SettlementFrame } from '../src/world/settlements/frame';
import { finishedGround, growSettlement, growTown } from '../src/world/settlements/grown';
import {
  BRIDGE,
  bridgeAt,
  bridgeGround,
  bridgeParts,
  deckHeight,
  lineOf,
  openings,
} from '../src/world/settlements/grown/bridges';
import type { TownBridge } from '../src/world/settlements/grown/bridges';
import { allCrossings, CROSSING, layCrossings } from '../src/world/settlements/grown/crossings';
import { patchHeight, patchWater } from '../src/world/settlements/grown/groundPatch';
import { groundOperators } from '../src/world/settlements/grown/groundOps';
import { footprint, footprintsMeet } from '../src/world/settlements/grown/lines';
import { PACKS } from '../src/world/settlements/grown/packs';
import { defaultPast } from '../src/world/settlements/grown/past';
import { tidyStreets } from '../src/world/settlements/grown/tidy';
import type { Town } from '../src/world/settlements/grown/town';
import type { GrownPlan } from '../src/world/settlements/grown/types';
import { FieldIndex, packPlan } from '../src/world/settlements/pack';
import { groundOnly } from '../src/workers/cityCore';
import { plain, place, recorded, river } from './grownSites';
import type { Site } from './grownSites';

const R = 500_000;
const NORTH = 'medieval-north';

const grow = (s: Site, pack = NORTH): GrownPlan =>
  growSettlement(s.input, s.patch, 1983, PACKS[pack]!, { radius: R });
const town = (s: Site): Town => {
  const past = defaultPast(s.input, s.patch, 1983);
  const { town: t } = growTown(s.input, s.patch, 1983, PACKS[NORTH]!, past, true);
  tidyStreets(t);
  return t;
};
const straight = [{ points: [-900, 0, 900, 0], roadClass: 0 }];
const across = (people: number, more: Partial<Site['input']> = {}): Site =>
  place(`bridge-${people}`, people, river(), { arterials: straight, ...more });

const snatael = recorded(506);
const PLANS: [string, Site, GrownPlan][] = (
  [
    ['Snatael', snatael, NORTH],
    ['a northern village', across(700), NORTH],
    ['an earthen village', across(700), 'earthen-courts'],
    ['a village on posts', across(700), 'raised-timber'],
  ] as [string, Site, string][]
).map(([name, s, pack]) => [name, s, grow(s, pack)]);

describe('who builds a bridge', () => {
  it('a place with houses on both banks, where its broadest street crosses', () => {
    for (const [name, , plan] of PLANS) expect(plan.grown.bridges?.length, name).toBeGreaterThan(0);
    const [, , plan] = PLANS[0]!;
    expect(plan.grown.bridges).toHaveLength(1);
    expect(plan.grown.streets[plan.grown.bridges![0]!.street]!.role).toBe('street');
  });

  it('none where a laid road goes over a brook on its own bank', () => {
    const brooks = [{ points: [60, -900, 60, 900], halfWidth: 1.5 }];
    const laid = [{ points: [-900, 0, 900, 0], half: 4 }];
    const onRoad = (more: Partial<Site['input']>): number => {
      const s = place('brook', 1500, plain(), { arterials: straight, brooks, ...more });
      return (grow(s).grown.bridges ?? []).filter((b) => Math.abs(b.y0 + b.y1) / 2 < 4).length;
    };
    expect(onRoad({})).toBeGreaterThan(0);
    expect(onRoad({ laid })).toBe(0);
  });

  it('none on dry ground or on one bank, whose streets stay as they were laid', () => {
    // The river 70 m east of the heart, and a road that keeps to the near bank.
    const near = [{ points: [-300, -900, 0, 0, -300, 900], roadClass: 0 }];
    for (const s of [
      place('dry', 700, plain()),
      place('bank', 60, river(), { arterials: near }),
      across(12),
    ]) {
      const t = town(s);
      const before = JSON.stringify([t.net.ways, t.net.joints]);
      expect(allCrossings(t).runs.every((r) => !r.two)).toBe(true);
      expect(layCrossings(t)).toHaveLength(0);
      expect(JSON.stringify([t.net.ways, t.net.joints])).toBe(before);
      const { grown } = grow(s);
      expect(grown).not.toHaveProperty('bridges');
      expect(grown.streets.some((q) => 'bridge' in q)).toBe(false);
    }
  });

  it("leaves a river to a laid road's own bridge", () => {
    const { points } = straight[0]!;
    // The river's line as the world gives it, and the road laid over it.
    const line: number[] = [];
    for (let y = -480; y <= 480; y += 20) line.push(70 + 25 * Math.sin(y / 120), y);
    const rivers = line.flatMap((_, i) =>
      i % 2 || i + 3 >= line.length
        ? []
        : [{ points: line.slice(i, i + 4), halfWidth: 26, level: 0 }],
    );
    const s = across(700, { rivers, laid: [{ points, half: 3 }] });
    const { runs, needed } = allCrossings(town(s));
    const laid = runs.filter((r) => r.laid);
    expect(laid.length).toBeGreaterThan(0);
    for (const i of needed)
      for (const q of laid)
        expect(Math.hypot(runs[i]!.x - q.x, runs[i]!.y - q.y)).toBeGreaterThan(CROSSING.road);
  });

  it('keeps two that lead to the same houses well apart', () => {
    const t = town(across(3000));
    const { runs, needed } = allCrossings(t);
    const chosen = [...needed].map((i) => runs[i]!);
    expect(chosen.length).toBeGreaterThan(0);
    // Whoever is joined by one already gets a second only a good way off.
    chosen.forEach((a, i) =>
      chosen
        .slice(0, i)
        .forEach((b) => expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(CROSSING.apart)),
    );
  });
});

describe.each(PLANS)('the bridges of %s', (name, site, plan) => {
  const g = plan.grown;
  const bridges = g.bridges!;
  const finished = finishedGround(plan, site.patch);
  const bed = (x: number, y: number): number => patchHeight(site.patch, x, y);
  const on = (b: TownBridge, q: number, v = 0): [number, number] => {
    const { dx, dy } = lineOf(b);
    return [b.x0 + dx * q - dy * v, b.y0 + dy * q + dx * v];
  };

  it('are built in the way of the place', () => {
    const style = name === 'an earthen village' ? 'earth' : 'timber';
    for (const b of bridges) expect(b.style).toBe(style);
  });

  it('clear the flood, and give boats air where the water carries them', () => {
    for (const b of bridges) {
      let under = -Infinity;
      for (let q = b.wet[0]; q <= b.wet[1]; q += 0.25) {
        const clear = deckHeight(b, q) - BRIDGE.slab - b.water;
        expect(clear).toBeGreaterThan(BRIDGE.flood - 0.1);
        under = Math.max(under, clear);
      }
      if (b.wet[1] - b.wet[0] > 1.6 * BRIDGE.boats) expect(under).toBeGreaterThan(BRIDGE.air - 0.1);
    }
  });

  it('reach dry ground at both ends, meet the street there and climb gently', () => {
    for (const b of bridges) {
      const { length } = lineOf(b);
      const n = b.z.length - 1;
      expect(patchWater(site.patch, b.x0, b.y0)).toBe(false);
      expect(patchWater(site.patch, b.x1, b.y1)).toBe(false);
      expect(Math.abs(b.z[0]! - finished(b.x0, b.y0))).toBeLessThan(0.1);
      expect(Math.abs(b.z[n]! - finished(b.x1, b.y1))).toBeLessThan(0.1);
      for (let k = 0; k < n; k++)
        expect((Math.abs(b.z[k + 1]! - b.z[k]!) * n) / length).toBeLessThan(0.2);
      const s = plan.streets[b.street]!.points;
      expect([s[0], s[1], ...s.slice(-2)]).toEqual([b.x0, b.y0, b.x1, b.y1]);
      expect(g.streets[b.street]!.z).toEqual(b.z);
    }
  });

  it('stand on the bed, which stays as it is', () => {
    for (const b of bridges) {
      for (const row of b.bents) expect(row.foot).toBeLessThan(bed(...on(b, row.at)) - 1);
      for (let k = 1; k < b.bents.length; k++)
        expect(b.bents[k]!.at - b.bents[k - 1]!.at).toBeLessThanOrEqual(
          BRIDGE.bent[b.style] + 0.01,
        );
    }
    const ops = groundOperators(plan, new SettlementFrame(plan.center, R), {
      ref: 1,
      radius: R,
      patch: site.patch,
    });
    const without = groundOperators(
      {
        ...plan,
        streets: plan.streets.filter((_, k) => !g.streets[k]!.bridge),
        grown: { ...g, streets: g.streets.filter((s) => !s.bridge) },
      },
      new SettlementFrame(plan.center, R),
      { ref: 1, radius: R, patch: site.patch },
    );
    expect(ops).toHaveLength(without.length);
  });

  it('are kept clear: no house, tree, fence or lamp stands on them or before them', () => {
    for (const b of bridges) {
      const f = bridgeGround(b, 2);
      for (const h of g.houses)
        expect(footprintsMeet(f, footprint(h.x, h.y, h.angle, h.halfLength, h.halfWidth), 0)).toBe(
          false,
        );
      for (const p of g.props) expect(bridgeAt(b, p.x, p.y, 0.1), p.part).toBeNull();
      for (let i = 0; i < g.lanterns.length; i += 3)
        expect(bridgeAt(b, g.lanterns[i]!, g.lanterns[i + 1]!)).toBeNull();
    }
  });

  it('leave the bed under them unpainted, and the street painted before them', () => {
    const field = new FieldIndex(groundOnly(packPlan(plan)));
    for (const b of bridges) {
      const { length } = lineOf(b);
      const { kind } = field.street(...on(b, length / 2), 0.1);
      expect(kind).toBe(255);
      expect(field.street(b.x0, b.y0, 1).kind).not.toBe(255);
    }
  });

  it('are drawn at every distance, with few triangles', () => {
    for (const b of bridges) {
      const count = ([0, 1, 2] as const).map((level) =>
        b.style === 'earth'
          ? [...earthBridge(b, level)].reduce((n, t) => n + t.mesh.index.length / 3, 0)
          : [...bridgeParts(b, level)].reduce(
              (n, t) => n + timberMesh(t, level).index.length / 3,
              0,
            ),
      );
      // A molded bridge takes more than one of planks, and is as long as its river.
      expect(count[0]).toBeLessThan(b.style === 'earth' ? 3000 + 180 * lineOf(b).length : 6000);
      expect(count[1]).toBeLessThan(0.6 * count[0]! + 1500);
      expect(count[2]).toBeGreaterThan(20);
      expect(count[2]).toBeLessThanOrEqual(count[0]!);
    }
  });

  it('of earth stand on arches under the deck, over the water, and are whole meshes', () => {
    for (const b of bridges.filter((q) => q.style === 'earth')) {
      const arches = openings(b);
      // One between every two piers, so that no water is dammed.
      expect(arches).toHaveLength(b.bents.length - 1);
      for (const o of arches) {
        expect(o.spring + o.rise).toBeGreaterThan(b.water + 0.3);
        for (let i = 1; i < 40; i++) {
          const t = i / 20 - 1;
          const q = (o.from + o.to) / 2 + (t * (o.to - o.from)) / 2;
          const under = o.spring + o.rise * Math.sqrt(1 - t * t);
          expect(under).toBeLessThan(deckHeight(b, q) - 0.9 * BRIDGE.slab);
        }
      }
      for (const level of [0, 1, 2] as const)
        for (const { mesh } of earthBridge(b, level)) {
          expect(mesh.position.every(Number.isFinite)).toBe(true);
          expect(mesh.wear!.every(Number.isFinite)).toBe(true);
          for (let i = 0; i < mesh.normal.length; i += 3)
            expect(Math.hypot(...mesh.normal.slice(i, i + 3))).toBeCloseTo(1, 3);
          // The packing holds 64 m to either side.
          expect(mesh.position.every((v) => Math.abs(v) < 64)).toBe(true);
        }
    }
  });

  // ---- A body on them ----
  const frame = new SettlementFrame(plan.center, R);
  const at = (x: number, y: number): Vec3d => new Vec3d(...frame.toSphere(x, y));
  const xy = (d: Readonly<Vec3d>): [number, number] => frame.toPlane(d.x, d.y, d.z);
  const packed = packPlan(plan);
  const solids = new ObstacleField({
    radius: R,
    reach: 60,
    sources: [
      structureSource(
        [
          {
            center: at(0, 0),
            reach: 1200,
            solids: (put) => townSolids(packed, R, { x: 0, y: 0, reach: 1200 }, () => null, put),
          },
        ],
        R,
      ),
    ],
  });
  const body = (x: number, y: number, feet: number): KinematicBody => {
    const b = new KinematicBody(
      R,
      { height: (d) => finished(...xy(d)), waterLevel: () => -1e4 },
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
    b.height = feet;
    b.onGround = true;
    b.step(new Vec3d(), 1 / 60);
    return b;
  };
  const go = (b: KinematicBody, x: number, y: number, each?: () => void): number => {
    const to = at(x, y);
    let left = to.distanceTo(b.spot) * R;
    const most = 60 + left / 0.05;
    for (let k = 0; k < most && left > 0.12; k++) {
      solids.settle();
      b.step(to.clone().sub(b.spot).normalize().scale(Math.min(0.06, left)), 1 / 60);
      each?.();
      left = to.distanceTo(b.spot) * R;
    }
    return left;
  };

  it('carry a body from a door on one bank to a door on the other', () => {
    const { nodes, links } = g.walk;
    const n = nodes.length / 3;
    const next: number[][] = Array.from({ length: n }, () => []);
    for (let i = 0; i < links.length; i += 2) {
      next[links[i]!]!.push(links[i + 1]!);
      next[links[i + 1]!]!.push(links[i]!);
    }
    const b = bridges[0]!;
    const { dx, dy, length } = lineOf(b);
    const along = (x: number, y: number): number => (x - b.x0) * dx + (y - b.y0) * dy;
    const near = (x: number, y: number): [number, number] => {
      let best = 0;
      let least = Infinity;
      for (let k = 0; k < n; k++) {
        const e = Math.hypot(nodes[3 * k]! - x, nodes[3 * k + 1]! - y);
        if (e < least) [best, least] = [k, e];
      }
      return [best, least];
    };
    /** The ways from the middle of the bridge to every node: the node before each. */
    const [middle] = near(...on(b, length / 2));
    const before = new Int32Array(n).fill(-1);
    before[middle] = middle;
    const list = [middle];
    for (const a of list)
      for (const c of next[a]!)
        if (before[c]! < 0) {
          before[c] = a;
          list.push(c);
        }
    /** The way from the bridge to the main door soonest reached on a bank. */
    const doorway = (bank: (u: number) => boolean): number[] => {
      const steps = new Set(
        g.doors
          .filter((q) => q.main && bank(along(q.x, q.y)))
          .map((q) => near(q.x + q.outX * 0.75, q.y + q.outY * 0.75))
          .filter(([, d]) => d < 0.6)
          .map(([k]) => k),
      );
      const way = [list.find((k) => steps.has(k))!];
      expect(way[0], 'a door on each bank').toBeDefined();
      while (way[0] !== middle) way.unshift(before[way[0]!]!);
      return way;
    };
    const way = [...doorway((u) => u < 0).reverse(), ...doorway((u) => u > length).slice(1)];
    const first = way[0]!;
    const walker = body(nodes[3 * first]!, nodes[3 * first + 1]!, nodes[3 * first + 2]!);
    let was = walker.height;
    let over = 0;
    for (const k of way)
      expect(
        go(walker, nodes[3 * k]!, nodes[3 * k + 1]!, () => {
          const [x, y] = xy(walker.spot);
          const deck = bridgeAt(b, x, y);
          expect(Math.abs(walker.height - was)).toBeLessThan(0.36);
          was = walker.height;
          if (deck === null) return;
          over++;
          expect(Math.abs(walker.height - deck)).toBeLessThan(0.12);
          const u = along(x, y);
          if (u > b.wet[0] && u < b.wet[1])
            expect(walker.height).toBeGreaterThan(b.water + BRIDGE.slab);
        }),
        // A body stops against the door itself.
      ).toBeLessThan(k === way[way.length - 1] ? 0.8 : 0.3);
    expect(over).toBeGreaterThan(length / 0.07);
  }, 60_000);

  it('hold a body in by their rails', () => {
    for (const b of bridges) {
      const { length } = lineOf(b);
      const q = length / 2;
      const [x, y] = on(b, q);
      for (const side of [-1, 1]) {
        const walker = body(x, y, deckHeight(b, q) + 0.02);
        go(walker, ...on(b, q, side * (b.halfWidth + 3)));
        expect(bridgeAt(b, ...xy(walker.spot))).not.toBeNull();
        expect(Math.abs(walker.height - deckHeight(b, q))).toBeLessThan(0.15);
      }
    }
  });
});
