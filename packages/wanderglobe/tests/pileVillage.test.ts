/**
 * The village on piles (P-068, WP-2.200): Salreiberg of seed 1983, on its recorded sea bed. What
 * the plan promises (every piece carried, every house on a deck, the same each time), and what a
 * body finds: a way from the shore to every door on its feet, room to swim under the decks, and
 * steps to climb out by, at low water and at high.
 */
import { describe, expect, it } from 'vitest';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { Group, MeshBasicNodeMaterial } from 'three/webgpu';
import { KitLibrary } from '../src/render/world/city/kitProps';
import { PILE_RANGES, PileWorks, timberMesh } from '../src/render/world/city/pileWorks';
import { KinematicBody } from '../src/world/body';
import { ObstacleField, structureSource, townSolids } from '../src/world/obstacles';
import { SettlementFrame } from '../src/world/settlements/frame';
import { growSettlement } from '../src/world/settlements/grown';
import { groundOperators } from '../src/world/settlements/grown/groundOps';
import { patchHeight } from '../src/world/settlements/grown/groundPatch';
import { packFor, packForStyle } from '../src/world/settlements/grown/packs';
import { onPiles } from '../src/world/settlements/grown/piles/sites';
import { Style } from '../src/world/settlements/types';
import { MASK_CELL, packPlan } from '../src/world/settlements/pack';
import { deckAt, PILES, pileTimbers } from '../src/world/structures/piles';
import type { Deck } from '../src/world/structures/piles';
import { recorded } from './grownSites';

const R = 500_000;
const site = recorded(1385);
const pack = packForStyle(site.input.style)!;
const grow = () => growSettlement(site.input, site.patch, site.seed, pack, { radius: R });
const plan = grow();
const g = plan.grown;
const work = g.piles!;
const bed = (x: number, y: number) => patchHeight(site.patch, x, y);
const high = work.highWater;

/** A plan point `u` along and `v` across a deck, as shares of its half sizes. */
function on(d: Deck, u: number, v: number, out = 0): [number, number] {
  const [c, s] = [Math.cos(d.angle), Math.sin(d.angle)];
  const a = u * (d.halfLength + out);
  const b = v * (d.halfWidth + out);
  return [d.x + a * c - b * s, d.y + a * s + b * c];
}

describe('who stands on piles', () => {
  it('is said by the settlement itself, and by nothing else of it', () => {
    expect(onPiles(site.input)).toBe(true);
    for (const id of [69, 386, 840]) expect(onPiles(recorded(id).input)).toBe(false);
    const { piles: _p, ...dry } = site.input;
    expect(growSettlement(dry, site.patch, site.seed, pack, { radius: R }).grown.piles).toBe(
      undefined,
    );
  });

  it('is a village as any other where the ground turns out dry', () => {
    const patch = { ...site.patch, water: site.patch.water.map(() => 0) as Uint8Array };
    const p = growSettlement(site.input, patch, site.seed, pack, { radius: R });
    expect(p.grown.piles).toBe(undefined);
    expect(p.grown.houses.length).toBeGreaterThan(10);
  });

  it('is built of timber in every style, and leaves the others their planner', () => {
    for (const style of [Style.Mediterranean, Style.Arid, Style.Tropical]) {
      expect(packFor({ style })).toBeNull();
      expect(packFor({ style, piles: true })).toBe(pack);
    }
  });
});

describe('the plan', () => {
  it('is the same each time', () => {
    expect(JSON.stringify(grow())).toBe(JSON.stringify(plan));
  });

  it('has the houses and the walkways the proposal asks for', () => {
    expect(g.houses.length).toBeGreaterThanOrEqual(28);
    expect(g.houses.length).toBeLessThanOrEqual(33);
    expect(g.houses.filter((h) => h.type === 'hall')).toHaveLength(1);
    const long = plan.metrics.streetLength;
    expect(long[3]).toBeGreaterThan(420);
    expect(long[3]).toBeLessThan(580);
    expect(long[4]).toBeGreaterThan(420);
    expect(long[4]).toBeLessThan(620);
    expect(work.boats.length).toBeGreaterThanOrEqual(5);
    expect(work.racks.length).toBeGreaterThanOrEqual(1);
    expect(work.slopes.filter((q) => q.kind === 'steps')).toHaveLength(5);
  });

  it('keeps every deck 1.5 m over the highest water', () => {
    for (const d of work.decks) {
      expect(d.z - high).toBeGreaterThanOrEqual(1.5 - 1e-9);
      expect(d.z - high).toBeLessThan(1.6);
    }
  });

  it('starts on the shore, over ground that high water leaves dry', () => {
    const ramp = work.slopes.find((q) => q.kind === 'ramp')!;
    expect(bed(ramp.x0, ramp.y0)).toBeGreaterThan(high);
    expect(ramp.z0).toBeLessThan(bed(ramp.x0, ramp.y0) - 0.2);
  });

  it('leaves the ground and the terrain paint alone', () => {
    expect(
      groundOperators(plan, new SettlementFrame(plan.center, R), {
        ref: 0,
        radius: R,
        patch: site.patch,
      }),
    ).toEqual([]);
    expect(plan.pads).toEqual([]);
    const packed = packPlan(plan);
    expect(packed.streetKinds).toHaveLength(0);
    expect(packed.streetPoints).toHaveLength(0);
    // The city layer looks for solids as far as the mask reaches: to the walkway's foot.
    const ramp = work.slopes.find((q) => q.kind === 'ramp')!;
    const wide = Math.hypot(
      Math.max(-packed.maskX0, packed.maskX0 + packed.maskNx),
      Math.max(-packed.maskY0, packed.maskY0 + packed.maskNy),
    );
    expect(wide * MASK_CELL).toBeGreaterThan(Math.hypot(ramp.x0, ramp.y0));
    // Its bounds hold every deck, so that the records near the shore are found.
    for (const d of work.decks) {
      expect(d.x).toBeGreaterThanOrEqual(packed.bounds[0]);
      expect(d.y).toBeLessThanOrEqual(packed.bounds[3]);
    }
  });
});

describe('what carries it', () => {
  it('stands every pile in the bed, its head in a deck or under a slope', () => {
    for (const p of work.piles) {
      expect(p.foot).toBeLessThan(bed(p.x, p.y) - 1);
      const over = deckAt(work, p.x, p.y);
      expect(over).not.toBeNull();
      expect(p.top).toBeLessThan(over!);
      expect(p.top).toBeGreaterThan(over! - PILES.slab);
    }
  });

  it('leaves no piece of a deck without a pile near it or a deck under its ends', () => {
    const most = Math.hypot(PILES.bent, PILES.across) / 2 + 0.6;
    for (const d of work.decks) {
      if (d.kind === 'gangway') {
        // It hangs between two others, and no farther than from bent to bent.
        const others = { decks: work.decks.filter((o) => o !== d), slopes: [] };
        expect(deckAt(others, ...on(d, 1, 0))).not.toBeNull();
        expect(deckAt(others, ...on(d, -1, 0))).not.toBeNull();
        expect(2 * d.halfLength).toBeLessThan(PILES.bent + 2.5);
        continue;
      }
      for (let u = -1; u <= 1; u += 0.1)
        for (const v of [-1, -0.5, 0, 0.5, 1]) {
          const [x, y] = on(d, u, v);
          expect(Math.min(...work.piles.map((p) => Math.hypot(p.x - x, p.y - y)))).toBeLessThan(
            most,
          );
        }
    }
  });

  it('stands every house whole on a platform, its foot in the planks', () => {
    for (const h of g.houses) {
      const [c, s] = [Math.cos(h.angle), Math.sin(h.angle)];
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ] as const) {
        const a = u * h.halfLength;
        const b = v * h.halfWidth;
        expect(deckAt(work, h.x + a * c - b * s, h.y + a * s + b * c)).toBeCloseTo(h.lowZ, 9);
      }
      expect(h.footing).toBeGreaterThan(0.1);
      expect(h.footing).toBeLessThan(PILES.slab);
    }
  });

  it('draws every deck, slope and pile at every level, within the budget', () => {
    const triangles = [0, 1, 2].map((level) => {
      const all = [...pileTimbers(work, level as 0 | 1 | 2)];
      expect(all.filter((t) => t.look === 'pile')).toHaveLength(work.piles.length);
      expect(all.filter((t) => t.look === 'deck').length).toBeGreaterThanOrEqual(
        work.decks.length + 1,
      );
      return all.reduce((n, t) => n + timberMesh(t, level as 0 | 1 | 2).index.length / 3, 0);
    });
    expect(triangles[0]! + triangles[1]! + triangles[2]!).toBeLessThan(60_000);
    expect(triangles[2]).toBeLessThan(triangles[1]!);
    expect(triangles[1]).toBeLessThan(triangles[0]!);
    expect(PILE_RANGES.far).toBe(12_000);
  });
});

describe('what is drawn of it', () => {
  const f = new SettlementFrame(plan.center, R);
  const origin = new Vec3d(...f.toSphere(0, 0)).scale(R);
  const group = new Group();
  const works = new PileWorks(
    work,
    f,
    origin,
    new MeshBasicNodeMaterial(),
    group,
    new KitLibrary(),
  );
  while (works.step());
  const over = (m: number) => origin.clone().scale((R + m) / R);
  const drawn = (away: number, tide = 0) => {
    works.place(over(away), away, tide);
    return group.children.filter((c) => c.visible).map((c) => c.name);
  };

  it('is a few whole meshes, the far one to the end of the range', () => {
    expect(works.built).toBe(true);
    expect(drawn(0)).toHaveLength(4);
    const near = works.count(over(0), null);
    expect(near.draws).toBeLessThanOrEqual(10);
    expect(near.triangles).toBeLessThan(60_000);
    expect(drawn(2000)).toEqual(['grown:decks:2']);
    expect(drawn(11_900)).toEqual(['grown:decks:2']);
    expect(drawn(12_100)).toEqual([]);
  });

  it('lifts the boats with the tide, and nothing else', () => {
    const at = (tide: number) => {
      drawn(0, tide);
      return new Map(group.children.map((c) => [c.name, c.position.length()]));
    };
    const [low, mean, up] = [at(-1), at(0), at(1)];
    expect(up.get('grown:boats')! - mean.get('grown:boats')!).toBeCloseTo(high, 4);
    expect(low.get('grown:boats')! - mean.get('grown:boats')!).toBeCloseTo(high, 4);
    for (const level of [0, 1, 2])
      expect(up.get(`grown:decks:${level}`)).toBe(low.get(`grown:decks:${level}`));
  });
});

// ---- A body on it ------------------------------------------------------------------------------

const frame = new SettlementFrame(plan.center, R);
const at = (x: number, y: number): Vec3d => new Vec3d(...frame.toSphere(x, y));
const xy = (d: Readonly<Vec3d>): [number, number] => frame.toPlane(d.x, d.y, d.z);
const packed = packPlan(plan);
const field = () =>
  new ObstacleField({
    radius: R,
    reach: 60,
    sources: [
      structureSource(
        [
          {
            center: at(50, 130),
            reach: 1200,
            solids: (put) => townSolids(packed, R, { x: 50, y: 130, reach: 1200 }, () => null, put),
          },
        ],
        R,
      ),
    ],
  });
const solids = field();

/** A body on the bed, or afloat 1.1 m under the water at `level` as the game's swimmer is. */
function body(x: number, y: number, level: number, feet = Infinity): KinematicBody {
  const b = new KinematicBody(
    R,
    { height: (d) => Math.max(bed(...xy(d)), level - 1.1), waterLevel: () => level },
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
    // Put down on the sea; the game's swimmer hangs in it.
    b.height = feet;
    b.onGround = true;
    b.step(new Vec3d(), 1 / 60);
  }
  return b;
}

/** Moves to (x, y) in steps of 6 cm; how far off it ended (m). */
function go(b: KinematicBody, x: number, y: number, each?: () => void): number {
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
}

/** The way over the plan's walk network from a node to every other: each node's last before it. */
function ways(from: number): Int32Array {
  const { nodes, links } = g.walk;
  const n = nodes.length / 3;
  const next: [number, number][][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < links.length; i += 2) {
    const [a, b] = [links[i]!, links[i + 1]!];
    const d = Math.hypot(nodes[3 * a]! - nodes[3 * b]!, nodes[3 * a + 1]! - nodes[3 * b + 1]!);
    next[a]!.push([b, d]);
    next[b]!.push([a, d]);
  }
  const far = new Float64Array(n).fill(Infinity);
  const before = new Int32Array(n).fill(-1);
  const open = new Set([from]);
  far[from] = 0;
  while (open.size) {
    const a = [...open].reduce((p, q) => (far[q]! < far[p]! ? q : p));
    open.delete(a);
    for (const [b, d] of next[a]!)
      if (far[a]! + d < far[b]!) {
        far[b] = far[a]! + d;
        before[b] = a;
        open.add(b);
      }
  }
  return before;
}

/** The nearest node of the walk network to a point. */
function nodeAt(x: number, y: number): number {
  const { nodes } = g.walk;
  let best = 0;
  let d = Infinity;
  for (let k = 0; 3 * k < nodes.length; k++) {
    const e = Math.hypot(nodes[3 * k]! - x, nodes[3 * k + 1]! - y);
    if (e < d) [best, d] = [k, e];
  }
  return best;
}

describe('a body in the village', () => {
  it('walks from the shore to every door without a jump, a gap or wet feet', () => {
    const { nodes } = g.walk;
    const ramp = work.slopes.find((q) => q.kind === 'ramp')!;
    const start = nodeAt(ramp.x0, ramp.y0);
    const before = ways(start);
    const deck = Math.min(...work.decks.map((d) => d.z));
    // Up the walkway once; then from the hall's court to each door.
    const hub = nodeAt(0, 0);
    const path = (to: number): number[] => {
      const out: number[] = [];
      for (let k = to; k >= 0; k = before[k]!) out.push(k);
      return out.reverse();
    };
    const main = path(hub);
    expect(main[0]).toBe(start);
    const dx = (ramp.x0 - ramp.x1) / Math.hypot(ramp.x0 - ramp.x1, ramp.y0 - ramp.y1);
    const dy = (ramp.y0 - ramp.y1) / Math.hypot(ramp.x0 - ramp.x1, ramp.y0 - ramp.y1);
    const b = body(ramp.x0 + 6 * dx, ramp.y0 + 6 * dy, 0);
    expect(b.height).toBeCloseTo(bed(ramp.x0 + 6 * dx, ramp.y0 + 6 * dy), 1);
    let last = b.height;
    const smooth = () => {
      expect(b.onGround).toBe(true);
      expect(Math.abs(b.height - last)).toBeLessThan(0.36);
      last = b.height;
    };
    for (const k of main) expect(go(b, nodes[3 * k]!, nodes[3 * k + 1]!, smooth)).toBeLessThan(0.2);
    expect(b.height).toBeGreaterThan(deck - 0.01);
    const dry = () => {
      smooth();
      expect(b.height).toBeGreaterThan(deck - 0.01);
    };
    const all = ways(hub);
    const mains = g.doors.filter((d) => d.main);
    expect(new Set(mains.map((d) => d.house)).size).toBe(g.houses.length);
    for (const door of mains) {
      const to = nodeAt(door.x + 0.6 * door.outX, door.y + 0.6 * door.outY);
      const way: number[] = [];
      for (let k = to; k >= 0; k = all[k]!) way.push(k);
      expect(way.at(-1), `${door.id} joins the court`).toBe(hub);
      const there = [...way].reverse();
      for (const k of there)
        expect(go(b, nodes[3 * k]!, nodes[3 * k + 1]!, dry), door.id).toBeLessThan(0.2);
      const x = door.x + 0.5 * door.outX;
      const y = door.y + 0.5 * door.outY;
      expect(go(b, x, y, dry), door.id).toBeLessThan(0.5);
      for (const k of way)
        expect(go(b, nodes[3 * k]!, nodes[3 * k + 1]!, dry), door.id).toBeLessThan(0.2);
    }
  }, 120_000);

  it.each([
    ['low', -high],
    ['high', high],
  ])('swims under the decks and climbs out by every steps at %s water', (_, level) => {
    // Across under the walkways, between two bents.
    const walks = work.decks.filter((d) => d.kind === 'walk' && bed(d.x, d.y) < -1);
    expect(walks.length).toBeGreaterThan(8);
    let under = 0;
    for (const d of walks) {
      const n = Math.ceil((2 * (d.halfLength - PILES.inset)) / PILES.bent - 0.01);
      const u = (n % 2 ? 0 : 1 / n) * ((d.halfLength - PILES.inset) / d.halfLength);
      const [ax, ay] = on(d, u, 1, 3);
      const [bx, by] = on(d, u, -1, 3);
      // Clear of the platforms on both sides, where only the walkway's own piles matter.
      if (deckAt(work, ax, ay, 0.5) !== null || deckAt(work, bx, by, 0.5) !== null) continue;
      const b = body(ax, ay, level, level - 1.1);
      expect(b.height).toBeLessThan(level - 0.8);
      expect(go(b, bx, by)).toBeLessThan(0.2);
      expect(b.height).toBeLessThan(level - 0.8);
      under++;
    }
    expect(under).toBeGreaterThan(5);
    for (const q of work.slopes) {
      if (q.kind !== 'steps') continue;
      const l = Math.hypot(q.x1 - q.x0, q.y1 - q.y0);
      const [ox, oy] = [(q.x0 - q.x1) / l, (q.y0 - q.y1) / l];
      const b = body(q.x0 + 4 * ox, q.y0 + 4 * oy, level, level - 1.1);
      expect(b.height).toBeLessThan(level - 0.8);
      expect(go(b, q.x1 - 1.2 * ox, q.y1 - 1.2 * oy)).toBeLessThan(0.2);
      expect(b.height).toBeCloseTo(deckAt(work, q.x1 - ox, q.y1 - oy)!, 3);
      expect(b.onGround).toBe(true);
    }
  });
});
