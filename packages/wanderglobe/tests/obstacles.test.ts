/**
 * What stands on the ground, met by a body, a ray and a sight line (WP-2.119, D-703): the
 * kinematic body stops at trunks, buildings, town walls, railings and kerbs and slides along
 * them, crosses bridges, fords and gates, goes up a tunnel's mouth, and is let out of whatever it
 * is found in; the world queries see the same solids; the field keeps them round the bodies it is
 * told of. The placement against the drawn world is tests/gpu/obstacles.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { rng } from '../src/core/rng';
import { DEG } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { stoneSolids } from '../src/world/sites/stones';
import type { SiteStone } from '../src/world/sites/site';
import { KinematicBody } from '../src/world/body';
import type { BodyGround, BodySpec } from '../src/world/body';
import { archCount } from '../src/world/graph/bridges';
import {
  INSTANCE_FLOATS,
  TREE_HEIGHT,
  TREE_KINDS,
  TREE_TILE_LEVEL,
} from '../src/world/placement/trees';
import { buildModel } from '../src/render/common/models/builder';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { placeTrees, treeDataTile } from '../src/render/world/forest/forestLayer';
import { Biome } from '../src/world/biomes';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { tileForDirection, tileKey, tileKeyString, TILE_STRIDE } from '../src/core/tiles';
import { Noise3 } from '../src/core/noise';
import { modelSpec } from '../src/render/common/models/library';
import { GroundLayers, LayeredGround } from '../src/world/edits/ground';
import { corridorAt, corridorSegments, CORRIDOR_SEGMENT_FIELDS } from '../src/world/edits/corridor';
import { mouthCut, prepareMouth } from '../src/world/edits/mouth';
import { alignmentCorridors, mouthTerraform } from '../src/world/networks/alignments';
import {
  tunnelFrame,
  tunnelInteriors,
  tunnelPoint,
  tunnelRecords,
} from '../src/world/networks/tunnels';
import {
  bridgeSolids,
  coverSolid,
  gapTo,
  kerbSolids,
  ObstacleField,
  planOf,
  retainingSolids,
  round,
  structureSource,
  townSolids,
  townSource,
  treeSolids,
  treeSource,
} from '../src/world/obstacles';
import type { ObstacleSource, PutSolid, Solid } from '../src/world/obstacles';
import { groundOf, WorldQuery } from '../src/world/query';
import { SettlementFrame } from '../src/world/settlements/frame';
import { buildingColliders } from '../src/world/settlements/colliders';
import { packPlan } from '../src/world/settlements/pack';
import { planSettlement } from '../src/world/settlements/plan';
import { Style, Tier } from '../src/world/settlements/types';
import { pavedFloor } from '../src/render/world/infra/tunnelKit';
import { pavedKerb } from '../src/world/structures/paving';
import { BLOCK_LEVEL, inBlock } from '../src/world/obstacles/field';
import { box, topAt } from '../src/world/obstacles/solid';
import type { PlanPoint } from '../src/world/obstacles/solid';
import { FORD, placeBridge } from '../src/world/structures/bridges';
import type { BridgeLine, BridgeStyle } from '../src/world/structures/bridges';
import { placeRetainingWall } from '../src/world/structures/retainingWalls';
import { CENTER, frame, R, sampleAlignments, WINDING } from './helpers/tunnelSample';

const SPEC: BodySpec = {
  height: 1.8,
  footprint: 0.5,
  step: 0.35,
  stepDown: 0.3,
  climb: Math.tan(40 * DEG),
  probe: 0.5,
  stand: Math.tan(46 * DEG),
  gravity: 9.81,
};
const RADIUS = 0.35;
type Height = (x: number, y: number) => number;
const at = (x: number, y: number) => frame.toSphere(x, y);
const xy = (d: Readonly<Vec3d>) => frame.toPlane(d);

/** A field over fixed solids near the frame's middle. */
function fieldOf(fill: (put: PutSolid) => void, reach = 400): ObstacleField {
  return new ObstacleField({
    radius: R,
    reach,
    sources: [
      structureSource([{ center: CENTER, reach: 1000, solids: (put) => (fill(put), true) }], R),
    ],
  });
}
function bodyOn(ground: BodyGround, field: ObstacleField, x: number, y: number, feet = Infinity) {
  const b = new KinematicBody(R, ground, { ...SPEC });
  b.obstacles = field;
  field.follow(b);
  b.place(at(x, y), feet);
  field.settle();
  b.place(at(x, y), feet);
  return b;
}
const flat = (h: Height): BodyGround => ({ height: (d) => h(...xy(d)) });
/** A step of `b` `m` meters toward plan point (x, y), at most to it. */
function toward(b: KinematicBody, x: number, y: number, m = 0.05) {
  const go = at(x, y).sub(b.spot);
  const long = go.length() * R;
  return b.step(go.scale((Math.min(m, long) * R) / Math.max(1e-9, long) / 1), 1 / 60);
}
/** Walks to (x, y) for at most `steps`; how far it ended from there (m). */
function walkTo(
  b: KinematicBody,
  x: number,
  y: number,
  steps: number,
  each?: (b: KinematicBody) => void,
) {
  for (let i = 0; i < steps; i++) {
    toward(b, x, y);
    each?.(b);
    if (b.spot.distanceTo(at(x, y)) * R < 0.1) break;
  }
  return b.spot.distanceTo(at(x, y)) * R;
}
const plan = { u: 0, v: 0 };
const hit = { t: 0, nu: 0, nv: 0 };
/** How far the body's edge is inside a blocker that stands in its height (m, ≤ 0 outside). */
function inside(b: KinematicBody, f: ObstacleField): number {
  let deep = -Infinity;
  f.forEachNear(b.spot, 1, (s: Solid) => {
    if (s.cls !== 'block') return;
    planOf(s, b.spot, R, plan);
    const lift = s.grade * plan.u;
    if (s.top + lift <= b.height + 0.05 || s.base + lift >= b.height + SPEC.height) return;
    deep = Math.max(deep, RADIUS - gapTo(s, plan.u, plan.v, hit));
  });
  return deep;
}

/** One tree's instance as `plantTrees` lays it, about the planet's middle. */
function tree(x: number, y: number, h: number, scale: number): Float32Array {
  const d = at(x, y);
  // About an origin near by, as float32 takes it.
  const o = d.clone().scale(R).sub(CENTER.clone().scale(R));
  const data = new Float32Array(INSTANCE_FLOATS);
  data.set([o.x, o.y, o.z, d.x, d.y, d.z, h, scale, 1.3, 1, 10, 10, 0]);
  return data;
}
const trees = (list: [string, number, number, number][], put: PutSolid) => {
  for (const [kind, x, y, scale] of list)
    treeSolids(`${kind}/whole`, tree(x, y, 100, scale), CENTER.clone().scale(R), () => true, put);
};

describe('trees and rocks', () => {
  it('has the built models’ heights in the placement’s table', () => {
    for (const kind of TREE_KINDS) {
      const m = buildModel(modelSpec(kind));
      let top = -Infinity;
      for (let i = 1; i < m.position.length; i += 3) top = Math.max(top, m.position[i]!);
      expect(TREE_HEIGHT[kind], kind).toBeCloseTo(top, 5);
    }
  });

  it('stops at every tall tree’s trunk and goes round it, whatever side it comes at', () => {
    for (const kind of TREE_KINDS) {
      if (kind === 'tree-shrub') continue;
      const f = fieldOf((put) => trees([[kind, 0, 0, 1]], put));
      // A palm's trunk is thin and leans: 0.6 m to its side a body walks past.
      for (const off of [0, 0.02, -0.2, kind === 'tree-palm-green' ? 0.3 : 0.6]) {
        const b = bodyOn(
          flat(() => 100),
          f,
          -4,
          off,
        );
        let deep = -Infinity;
        let met = false;
        for (let i = 0; i < 400; i++) {
          const r = toward(b, 6, off);
          met ||= r.contact?.what === 'tree';
          deep = Math.max(deep, inside(b, f));
        }
        expect(deep, kind).toBeLessThan(0.01);
        expect(met, kind).toBe(true);
        // Dead on it may be held at the bark; a hair to the side it slides past.
        if (off !== 0) expect(xy(b.spot)[0], `${kind} ${off}`).toBeGreaterThan(3);
        f.unfollow(b);
      }
    }
  });

  it('lets a body through a shrub, and up onto a low stump', () => {
    const f = fieldOf((put) => {
      trees([['tree-shrub', 0, 0, 1]], put);
      coverSolid('cover-stump', at(4, 0).scale(R + 100), at(4, 0), 100, 0.35, 0, put);
    });
    const b = bodyOn(
      flat(() => 100),
      f,
      -3,
      0,
    );
    let top = 0;
    expect(walkTo(b, 8, 0, 400, () => (top = Math.max(top, b.height)))).toBeLessThan(0.1);
    expect(top).toBeGreaterThan(100.1);
    expect(top).toBeLessThan(100.36);
  });

  it('stops at a boulder', () => {
    const f = fieldOf((put) =>
      coverSolid('cover-boulder-large', at(0, 0).scale(R + 100), at(0, 0), 100, 1, 0, put),
    );
    const b = bodyOn(
      flat(() => 100),
      f,
      -6,
      0.1,
    );
    let met = false;
    walkTo(b, 6, 0.1, 400, () => {
      met ||= b.last.contact?.what === 'rock';
      expect(inside(b, f)).toBeLessThan(0.01);
    });
    expect(met).toBe(true);
  });
});

/** A line `len` m long along x, a point every 10 m. */
function line(
  len: number,
  style: BridgeStyle,
  deck: number,
  ground: Height,
  extra: Partial<BridgeLine> = {},
): BridgeLine {
  const n = Math.round(len / 10);
  const xs = Array.from({ length: n + 1 }, (_, i) => -len / 2 + (i * len) / n);
  return {
    points: xs.map((x) => at(x, 0)),
    deck: xs.map(() => deck),
    ground: xs.map((x) => ground(x, 0)),
    groundAt: (d) => ground(...xy(d)),
    width: style === 'rope' ? 2 : style === 'timber' ? 3 : 8,
    style,
    ...extra,
  };
}

describe('bridges and fords', () => {
  const gorge: Height = (x) => (Math.abs(x) > 40 ? 106.8 : 96);
  const kinds: [string, BridgeLine][] = [
    ['stone', line(96, 'stone', 107, gorge, { river: true, span: 76, arches: archCount(76) })],
    ['timber', line(96, 'timber', 107, gorge, { river: true, span: 76 })],
    ['rope', line(80, 'rope', 107, (x) => (Math.abs(x) >= 39 ? 106.8 : 60))],
  ];
  for (const [name, l] of kinds)
    it(`carries a body across a ${name} bridge from bank to bank, and holds it at the rails`, () => {
      const ground = (d: Readonly<Vec3d>) => l.groundAt!(d)!;
      const f = fieldOf((put) => bridgeSolids(placeBridge(l, R), R, ground, put));
      const b = bodyOn({ height: ground }, f, -60, 0);
      let low = Infinity;
      const left = walkTo(b, 60, 0, 6000, () => {
        if (Math.abs(xy(b.spot)[0]) < 38) low = Math.min(low, b.height);
      });
      expect(left).toBeLessThan(0.1);
      expect(low).toBeGreaterThan(100);
      // Sideways from the middle: the rail holds it on the deck, at every meter.
      for (const side of [-1, 1])
        for (let x = -30; x <= 30; x += 7.3) {
          const c = bodyOn({ height: ground }, f, x, 0, 108);
          const deck = c.height;
          expect(deck).toBeGreaterThan(100);
          walkTo(c, x + 0.4, side * 12, 250);
          expect(c.height, `${name} ${x}`).toBeGreaterThan(100);
          expect(Math.abs(xy(c.spot)[1])).toBeLessThan(l.width / 2 + 1);
          expect(c.last.contact?.what).toBe('rail');
          f.unfollow(c);
        }
      // Under the deck a body walks on the ground.
      const under = bodyOn({ height: ground }, f, 1, -9);
      expect(under.height).toBeCloseTo(ground(under.spot), 6);
    });

  it('leads a body up a path that bends at a rope bridge’s landing', () => {
    const l = line(80, 'rope', 107, (x) => (Math.abs(x) >= 39 ? 104.5 : 60));
    const ground = (d: Readonly<Vec3d>) => l.groundAt!(d)!;
    // The path comes from the south and leaves to the north, square to the bridge.
    const ways: [Vec3d[], Vec3d[]] = [
      [at(-43, -4), at(-43, -14), at(-43, -24)],
      [at(43, 4), at(43, 14), at(43, 24)],
    ];
    const f = fieldOf((put) => bridgeSolids(placeBridge(l, R), R, ground, put, ways));
    const b = bodyOn({ height: ground }, f, -43, -24);
    let low = Infinity;
    for (const [x, y] of [
      [-43, -14],
      [-43, -4],
      [-39, 0],
      [39, 0],
      [43, 4],
      [43, 14],
      [43, 24],
    ] as const) {
      expect(
        walkTo(b, x, y, 6000, () => {
          if (Math.abs(xy(b.spot)[0]) < 38) low = Math.min(low, b.height);
        }),
      ).toBeLessThan(0.1);
    }
    expect(low).toBeGreaterThan(100);
    expect(b.height).toBeCloseTo(104.5, 3);
  });

  it('crosses a ford on its stones, over the water', () => {
    const bed: Height = (x) => 199 + 0.01 * x;
    const l = line(14, 'ford', 199.06, bed, { width: 2.8, river: true, span: 12 });
    const stream = rng(5, 'test');
    const waterAt = (d: Readonly<Vec3d>) => ({
      level: bed(...xy(d)),
      edge: Math.abs(xy(d)[0]) < 7 ? -1 : 1,
    });
    const parts = placeBridge({ ...l, waterAt, random: () => stream.nextFloat() }, R);
    const ground = (d: Readonly<Vec3d>) => bed(...xy(d));
    const f = fieldOf((put) => bridgeSolids(parts, R, ground, put));
    const stones = parts
      .filter((p) => p.model === 'bridge-step-stone')
      .map((p) => xy(p.at.clone().normalize()));
    expect(stones.length).toBeGreaterThan(6);
    const b = bodyOn({ height: ground }, f, stones[0]![0] - 2, stones[0]![1]);
    let low = Infinity;
    for (const [x, y] of stones) {
      expect(walkTo(b, x, y, 200)).toBeLessThan(0.1);
      low = Math.min(low, b.height - ground(b.spot));
    }
    // On the stones all the way, never on the bed between them.
    for (const [x, y] of [...stones].reverse())
      walkTo(b, x, y, 200, () => (low = Math.min(low, b.height - ground(b.spot))));
    expect(low).toBeGreaterThan(FORD.rise * 0.6);
    const end = stones[0]!;
    expect(walkTo(b, end[0] - 3, end[1], 200)).toBeLessThan(0.1);
    expect(b.height).toBeCloseTo(ground(b.spot), 3);
  });
});

describe('a town', () => {
  const plan = packPlan(
    planSettlement(
      {
        key: 's9',
        name: 'Testgrad',
        center: [CENTER.x, CENTER.y, CENTER.z],
        population: 60_000,
        tier: Tier.Town,
        style: Style.Mediterranean,
        flavor: 1,
        outline: Array.from({ length: 32 }, () => 2400),
        arterials: [{ points: [-4000, 30, 4000, -30], roadClass: 0 }],
        rivers: [],
        coasts: [],
        port: false,
        ground: { height: () => 50, water: () => false },
      },
      11,
      { radius: R },
    ),
  );
  const sf = new SettlementFrame(plan.center, R);
  const dir = (x: number, y: number) => {
    const o: [number, number, number] = [0, 0, 0];
    sf.toSphere(x, y, o);
    return new Vec3d(...o);
  };
  const slope: Height = (x, y) => 300 + 0.03 * x - 0.02 * y;
  const ground = (d: Readonly<Vec3d>) => slope(...(sf.toPlane(d.x, d.y, d.z) as [number, number]));
  const field = (x: number, y: number) =>
    new ObstacleField({
      radius: R,
      reach: 150,
      sources: [
        structureSource(
          [
            {
              center: dir(x, y),
              reach: 200,
              solids: (put) => townSolids(plan, R, { x, y, reach: 200 }, slope, put),
            },
          ],
          R,
        ),
      ],
    });
  /** Walks straight from a to b in the plan; the body, and whether it met `what`. */
  const cross = (a: [number, number], b: [number, number], what: string, steps = 1200) => {
    const f = field(a[0], a[1]);
    const body = new KinematicBody(R, { height: ground }, { ...SPEC });
    body.obstacles = f;
    f.follow(body);
    body.place(dir(...a));
    f.settle();
    const to = dir(...b);
    let met = false;
    let deep = -Infinity;
    for (let i = 0; i < steps; i++) {
      const go = to.clone().sub(body.spot);
      const long = go.length() * R;
      if (long < 0.1) break;
      const r = body.step(go.scale(Math.min(1, 0.05 / long) * R), 1 / 60);
      met ||= r.contact?.what === what;
      deep = Math.max(deep, inside(body, f));
    }
    return { body, met, deep, left: body.spot.distanceTo(to) * R, f };
  };
  const wall = plan.wall!;

  it('keeps a body out of its buildings', () => {
    const all = buildingColliders(plan);
    let n = 0;
    for (let i = 0; i < all.length; i += Math.ceil(all.length / 40)) {
      const c = all[i]!;
      // At its long side, from just outside its wall.
      const nx = -Math.sin(c.angle);
      const ny = Math.cos(c.angle);
      const out = c.halfWidth + 0.6;
      const r = cross([c.x + nx * out, c.y + ny * out], [c.x, c.y], 'building', 120);
      expect(r.deep).toBeLessThan(0.02);
      expect(r.left).toBeGreaterThan(Math.min(c.halfWidth, c.halfLength) - 0.02);
      if (r.met) n++;
    }
    expect(n).toBeGreaterThan(20);
  });

  it('reads the ground under a block a part a frame, and ends with every record', () => {
    let reads = 0;
    const near = () => [{ center: plan.center as unknown as Vec3d, reach: 2400, plan }];
    const counted = (d: Readonly<Vec3d>) => (reads++, ground(d));
    const source = () => townSource(near, () => counted, R);
    const [x, y] = [buildingColliders(plan)[0]!.x, buildingColliders(plan)[0]!.y];
    const body = { spot: dir(x, y) };
    const f = new ObstacleField({ radius: R, sources: [source()] });
    f.follow(body);
    let most = 0;
    let frames = 0;
    for (; frames < 2000 && !f.ready(body.spot); frames++) {
      reads = 0;
      f.update();
      most = Math.max(most, reads);
    }
    expect(f.ready(body.spot)).toBe(true);
    expect(frames).toBeGreaterThan(f.stats.blocks);
    expect(most).toBeLessThanOrEqual(100);
    // As many as when it is all built at once.
    const g = new ObstacleField({ radius: R, sources: [source()] });
    g.follow(body);
    g.settle();
    expect(g.stats.solids).toBeGreaterThan(20);
    expect(f.stats).toEqual(g.stats);

    // The ground changes while a block is half read: nothing of the old one is left in it.
    const raised = (d: Readonly<Vec3d>) => ground(d) + 50;
    let now: (d: Readonly<Vec3d>) => number = counted;
    const src = townSource(near, () => now, R);
    const key = tileForDirection(body.spot, BLOCK_LEVEL);
    expect(src.build(key, () => {})).toBe('more');
    now = raised;
    const tops: number[] = [];
    let done: boolean | 'more';
    do {
      tops.length = 0;
      done = src.build(key, (s) => tops.push(s.top));
    } while (done === 'more');
    expect(done).toBe(true);
    const fresh: number[] = [];
    const other = townSource(near, () => raised, R);
    do {
      fresh.length = 0;
      done = other.build(key, (s) => fresh.push(s.top));
    } while (done === 'more');
    expect(tops).toEqual(fresh);
  });

  it('stops a body at its wall and lets it through every gate', () => {
    expect(wall.gates.length).toBeGreaterThan(1);
    for (const g of wall.gates) {
      // Through the passage: along the gate's way in, whichever its angle names.
      const ways = [g.angle, g.angle + Math.PI / 2].map((a) => {
        const r = cross(
          [g.x + Math.cos(a) * 14, g.y + Math.sin(a) * 14],
          [g.x - Math.cos(a) * 14, g.y - Math.sin(a) * 14],
          'gate',
        );
        return r.left < 0.2 && r.deep < 0.02;
      });
      expect(ways.filter(Boolean).length, `gate ${g.x},${g.y}`).toBe(1);
    }
    let walls = 0;
    for (const s of wall.sections) {
      const p = s.points;
      for (let i = 0; i + 3 < p.length; i += 2) {
        const len = Math.hypot(p[i + 2]! - p[i]!, p[i + 3]! - p[i + 1]!);
        if (len < 40 || walls > 40) continue;
        const nx = -(p[i + 3]! - p[i + 1]!) / len;
        const ny = (p[i + 2]! - p[i]!) / len;
        // Off a bay's middle and on a seam between two bays.
        for (const t of [0.37, 0.5]) {
          const x = p[i]! + (p[i + 2]! - p[i]!) * t;
          const y = p[i + 1]! + (p[i + 3]! - p[i + 1]!) * t;
          const k = wall.thickness / 2 + 1.5;
          const r = cross([x + nx * k, y + ny * k], [x - nx * k, y - ny * k], 'wall', 200);
          expect(r.left).toBeGreaterThan(wall.thickness);
          expect(r.deep).toBeLessThan(0.02);
          walls++;
        }
      }
    }
    expect(walls).toBeGreaterThan(20);
  }, 60_000);
});

describe('a tunnel’s mouth and a retaining wall', () => {
  for (const cls of ['main', 'local'] as const)
    it(`goes up the ramp into the bore of a ${cls} road, and not over the kerb`, () => {
      const road = { ...WINDING, cls };
      const al = sampleAlignments(road);
      const records = tunnelRecords(al);
      const t = records[0]!;
      const corridors = alignmentCorridors(al, null);
      const seg = corridorSegments(corridors);
      const ids: number[][] = corridors.map(() => []);
      for (let s = 0; s < seg.length / CORRIDOR_SEGMENT_FIELDS; s++)
        ids[seg[s * CORRIDOR_SEGMENT_FIELDS + 14]!]!.push(s);
      const mouths = mouthTerraform(al).map((m) => prepareMouth(m, R));
      const layered = new LayeredGround(new GroundLayers(R, tunnelInteriors(records, R)), (d) => {
        let h = road.ground(...xy(d));
        for (const list of ids) {
          const e = corridorAt(seg, list, d, h, R);
          if (e) h += (e.target - h) * e.weight;
        }
        for (const m of mouths) h = mouthCut(m, d, h, R);
        return h;
      });
      const ground: BodyGround = {
        height: (d) => layered.surface(d),
        layers: (d, feet, reach) => layered.at(d, feet, reach),
      };
      const f = fieldOf((put) => kerbSolids(t, R, put));
      const along = (s: number, u = 0) =>
        xy(tunnelPoint(t, s, R).addScaled(tunnelFrame(t, s).r, u).normalize());
      const face = t.portals[0];
      const reach = t.approaches[0]?.d.at(-1) ?? 10;
      // From the road before the paving, up it, through the face and 20 m into the bore.
      const [sx, sy] = along(face - reach - 3);
      const b = bodyOn(ground, f, sx, sy);
      let left = 0;
      for (let s = face - reach - 2; s <= face + 20; s += 2) {
        const [x, y] = along(s);
        left = walkTo(b, x, y, 200);
      }
      expect(left).toBeLessThan(0.1);
      expect(layered.at(b.spot, b.height, 0.1)!.ceiling).toBeLessThan(b.height + 12);
      // The kerbs met are the kerbs drawn: the drawn tops' corners lie on the solids' tops.
      const kerbs: Solid[] = [];
      kerbSolids(t, R, (q) => kerbs.push(q));
      const p: PlanPoint = { u: 0, v: 0 };
      let corners = 0;
      for (const end of [0, 1] as const) {
        const ap = t.approaches[end];
        const { K } = pavedKerb(t, ap?.halfWidth ?? 0, ap !== null);
        for (const tri of pavedFloor(t, t.portals[end], end === 0 ? 1 : -1, ap, R, 0))
          tri.q.forEach(([, , v], i) => {
            if (Math.abs(v - K) > 1e-6) return;
            const d = tri.p[i]!.clone();
            const h = d.length() - R;
            d.normalize();
            corners++;
            const on = kerbs.some((q) => {
              planOf(q, d, R, p);
              return (
                Math.abs(p.u) < q.halfLength + 0.05 &&
                Math.abs(p.v) < q.halfWidth + 0.05 &&
                Math.abs(topAt(q, p.u) - h) < 0.05
              );
            });
            expect(on).toBe(true);
          });
      }
      expect(corners).toBeGreaterThan(20);
      // Sideways on the paving: the kerb.
      const s = face - reach / 2;
      const [mx, my] = along(s);
      const c = bodyOn(ground, f, mx, my);
      for (const side of [-1, 1]) {
        c.place(at(mx, my));
        const [x, y] = along(s, side * 9);
        walkTo(c, x, y, 220);
        expect(c.last.contact?.what).toBe('kerb');
        const off = c.spot
          .clone()
          .sub(tunnelPoint(t, s, R).normalize())
          .dot(tunnelFrame(t, s).r);
        expect(Math.abs(off * R)).toBeLessThan(t.halfWidth + 1);
      }
    });

  it('stops at a retaining wall’s stone', () => {
    const pts = [-20, 0, 20].map((x) => at(x, 0));
    const north = at(0, 1).sub(at(0, 0)).normalize();
    const flatOf = (v: (i: number) => number) => Float64Array.from([0, 1, 2], (_, i) => v(i));
    const xyz = (v: readonly Vec3d[]) => Float64Array.from(v.flatMap((p) => [p.x, p.y, p.z]));
    const wall = {
      points: xyz(pts),
      top: flatOf(() => 104),
      foot: flatOf(() => 100),
      base: flatOf(() => 99),
      out: xyz([north, north, north]),
      side: 1 as const,
      corridor: 0,
      bore: 0,
    } as unknown as Parameters<typeof placeRetainingWall>[0];
    const f = fieldOf((put) => retainingSolids(placeRetainingWall(wall, R), R, put));
    for (const x of [-13, 0.05, 11]) {
      const b = bodyOn(
        flat(() => 100),
        f,
        x,
        10,
      );
      expect(walkTo(b, x, -5, 400)).toBeGreaterThan(4);
      expect(b.last.contact?.what).toBe('wall');
    }
  });
});

describe('never stuck', () => {
  const r0 = rng(11, 'obstacle-test');
  const f = fieldOf((put) => {
    for (let i = 0; i < 260; i++) {
      const x = (r0.nextFloat() - 0.5) * 60;
      const y = (r0.nextFloat() - 0.5) * 60;
      if (i % 3) trees([['tree-oak', x, y, 0.6 + r0.nextFloat()]], put);
      else
        coverSolid(
          'cover-boulder',
          at(x, y).scale(R + 100),
          at(x, y),
          100,
          1,
          6 * r0.nextFloat(),
          put,
        );
    }
  });
  const hills: Height = (x, y) => 100 + 0.8 * Math.sin(x / 7) * Math.cos(y / 9);

  it('lets a body out of whatever it is put down in, and does not throw it', () => {
    let buried = 0;
    let out = 0;
    for (let i = 0; i < 300; i++) {
      const b = bodyOn(flat(hills), f, (r0.nextFloat() - 0.5) * 50, (r0.nextFloat() - 0.5) * 50);
      const from = b.spot.clone();
      if (inside(b, f) <= 0.01) {
        f.unfollow(b);
        continue;
      }
      buried++;
      for (let k = 0; k < 60; k++) {
        const was = b.spot.clone();
        b.step(new Vec3d(0, 0, 0), 1 / 60);
        expect(b.spot.distanceTo(was) * R).toBeLessThan(0.3);
      }
      if (inside(b, f) < 0.02) out++;
      expect(b.spot.distanceTo(from) * R).toBeLessThan(6);
      f.unfollow(b);
    }
    expect(buried).toBeGreaterThan(40);
    // A slit narrower than the body between two solids can hold it; it still can walk out (below).
    expect(out / buried).toBeGreaterThan(0.9);
  });

  it('keeps a wandering body moving through a crowd of trunks and rocks', () => {
    for (let run = 0; run < 12; run++) {
      const b = bodyOn(flat(hills), f, (r0.nextFloat() - 0.5) * 50, (r0.nextFloat() - 0.5) * 50);
      let heading = 0;
      let still = 0;
      let worst = 0;
      for (let k = 0; k < 3000; k++) {
        if (k % 40 === 0) heading = 2 * Math.PI * r0.nextFloat();
        const [x, y] = xy(b.spot);
        // Back toward the middle from the rim, every other turn: a nook may open the other way.
        const home = Math.hypot(x, y) > 26 && Math.floor(k / 40) % 2 === 0;
        const pull = home ? Math.atan2(-y, -x) : heading;
        toward(b, x + 5 * Math.cos(pull), y + 5 * Math.sin(pull), 0.08);
        still = b.last.moved + b.last.pushed < 0.002 ? still + 1 : 0;
        worst = Math.max(worst, still);
        if (k > 60) expect(inside(b, f)).toBeLessThan(0.12);
      }
      // Held only till it turns to where the nook opens: a few turns of 40 steps.
      expect(worst).toBeLessThan(400);
      f.unfollow(b);
    }
  });
});

describe('the placed lists as sources (made ground)', () => {
  it('gives every placed tree once, those jittered over a part’s edge too', () => {
    const tile = tileKey(4, TREE_TILE_LEVEL, 308, 288);
    const k = treeDataTile(tile);
    const n = TILE_STRIDE * TILE_STRIDE;
    const data: TileData = {
      key: k,
      height: new Float32Array(n).fill(200),
      material: new Uint32Array(n).fill(Biome.Taiga | (204 << 24)),
      lake: new Float32Array(n).fill(NO_LAKE),
      minHeight: 200,
      maxHeight: 200,
    };
    const opts: MeshOptions = {
      radius: R,
      reliefScale: 0.157,
      mode: 'biome',
      detail: new Noise3(rng(1, 'test-detail')),
    };
    const climate = (_d: Readonly<Vec3d>, out: Float32Array) => (out.set([0, 10, 0.6, 100]), out);
    const seen = new Map<string, ReturnType<typeof placeTrees>>();
    const src = treeSource((t, i, j) => {
      const id = `${tileKeyString(t)}/${i}${j}`;
      if (!seen.has(id)) seen.set(id, placeTrees(t, data, opts, 1983, { climate }, { i, j }));
      return seen.get(id)!;
    });
    const solids: Solid[] = [];
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        const block = tileKey(4, 12, tile.x * 8 + x, tile.y * 8 + y);
        expect(src.build(block, (s) => solids.push(s))).toBe(true);
      }
    let placed = 0;
    for (const p of seen.values())
      for (const [, d] of p.lists) placed += d.length / INSTANCE_FLOATS;
    expect(placed).toBeGreaterThan(1000);
    expect(solids.length).toBe(placed);
    expect(new Set(solids.map((s) => `${s.at.x},${s.at.y},${s.at.z}`)).size).toBe(placed);
  });
});

describe('a body that the rising water lifts under a deck', () => {
  // A deck 3 m wide along x with a rail on each side, 0.6 m thick, its underside `under` m high.
  const deck = (under: number, put: PutSolid) => {
    const put1 = (
      what: string,
      cls: 'step' | 'block',
      y: number,
      half: number,
      b: number,
      t: number,
    ) =>
      put(box(what, cls, at(0, y), frame.toSphere(1, y).sub(at(0, y)).normalize(), 12, half, b, t));
    put1('bridge', 'step', 0, 1.5, under, under + 0.6);
    for (const y of [-1.6, 1.6]) put1('rail', 'block', y, 0.1, under + 0.6, under + 1.6);
    // A post under its edge.
    put(round('post', 'block', at(4, 1.6), 0.2, -3, under));
  };
  /** Afloat, its feet at `water.feet`, over a bank that rises to the east. */
  const afloat = (under: number, x = 0, y = 0) => {
    const water = { feet: under - 1.9 };
    const bank = (e: number) => 0.25 * (e - 6);
    const field = fieldOf((put) => deck(under, put));
    const b = bodyOn(
      flat((e) => Math.max(water.feet, bank(e))),
      field,
      x,
      y,
      water.feet,
    );
    const rise = (feet: number) => {
      while (water.feet < feet) {
        water.feet = Math.min(feet, water.feet + 0.01);
        b.step(new Vec3d(), 1 / 60);
      }
    };
    return { b, water, rise };
  };

  it('swims out from under it, past its rails, but not through its posts', () => {
    for (const room of [1.6, 0.8, 0.1])
      for (const [x, y] of [
        [0, 6],
        [0, -6],
        [2, 5],
      ] as const) {
        const { b, rise } = afloat(2);
        rise(2 - room);
        expect(b.height).toBeCloseTo(2 - room, 9);
        expect(xy(b.spot)[1]).toBeCloseTo(0, 6);
        expect(walkTo(b, x, y, 400)).toBeLessThan(0.11);
        expect(b.headroom()).toBe(Infinity);
        // Out again, it is as tall as ever: the deck's side holds it.
        walkTo(b, x, 0, 400);
        expect(Math.abs(xy(b.spot)[1])).toBeGreaterThan(1.5 + RADIUS - 0.02);
      }
    const { b, rise } = afloat(2, 4, 0);
    rise(1.2);
    let met = false;
    for (let k = 0; k < 100; k++) met ||= toward(b, 4, 6).contact?.what === 'post';
    expect(met).toBe(true);
  });

  it('is not lifted into the deck by a jump, nor climbs into it up the bank', () => {
    const { b, rise } = afloat(2);
    rise(1);
    b.jump(6);
    for (let k = 0; k < 60; k++) {
      b.step(new Vec3d(), 1 / 60);
      expect(b.height).toBeLessThan(1.01);
    }
    let last = b.last.blocked;
    for (let k = 0; k < 600; k++) {
      last = toward(b, 14, 0).blocked;
      expect(b.height).toBeLessThan(1.05);
    }
    expect(last).toBe('ceiling');
    expect(xy(b.spot)[0]).toBeGreaterThan(9);
    // Back over the level it is free.
    expect(walkTo(b, 0, 0, 600)).toBeLessThan(0.11);
  });

  it('does not walk in under a deck that is too low for it', () => {
    const { b } = afloat(2, 0, 4);
    b.obstacles = null;
    b.ground.layers = (d, feet, reach) => {
      const g = b.ground.height(d)!;
      const low = Math.abs(xy(d)[1]) < 1.5;
      return g <= feet + reach
        ? { floor: g, ceiling: low ? g + 1.7 : Infinity }
        : { floor: -Infinity, ceiling: -Infinity };
    };
    for (let k = 0; k < 200; k++) toward(b, 0, 0);
    expect(b.last.blocked).toBe('ceiling');
    expect(xy(b.spot)[1]).toBeGreaterThan(1.49);
  });
});

describe('the world queries over the obstacles', () => {
  const f = fieldOf((put) => {
    trees([['tree-oak', 10, 0, 1]], put);
    put(round('rock', 'block', at(0, 10), 1, 97, 101.2));
    bridgeSolids(
      placeBridge(
        line(60, 'stone', 107, () => 100, { span: 40, arches: 1 }),
        R,
      ).map((p) => ({
        ...p,
        at: p.at.clone().add(at(0, 60).sub(at(0, 0)).scale(R)),
      })),
      R,
      () => 100,
      put,
    );
  });
  const q = new WorldQuery({ radius: R, ground: groundOf(() => 100), obstacles: f });
  f.follow({ spot: CENTER });
  f.settle();
  const eye = (x: number, y: number, h: number) => at(x, y).scale(R + h);

  it('hits a trunk, and the ground past it with the obstacles left out', () => {
    const dir = at(30, 0).sub(at(0, 0)).normalize();
    const tree = q.raycast(eye(0, 0, 101.6), dir, 30)!.hit!;
    expect(tree.what).toBe('tree');
    expect(tree.distance).toBeGreaterThan(8);
    expect(tree.distance).toBeLessThan(10);
    const bare = q.raycast(eye(0, 0, 101.6), dir, 30, { obstacles: false });
    expect(bare.hit?.what).not.toBe('tree');
  });

  it('loses sight behind a trunk and a boulder, not over it', () => {
    expect(q.sight(eye(0, 0, 101.6), eye(20, 0, 101.6))).toBe(false);
    expect(q.sight(eye(0, 0, 101.6), eye(20, 0, 101.6), { obstacles: false })).toBe(true);
    expect(q.sight(eye(0, 5, 101), eye(0, 15, 101))).toBe(false);
    expect(q.sight(eye(0, 5, 102), eye(0, 15, 102))).toBe(true);
  });

  it('stands on a deck, under it and not in a trunk', () => {
    const body = { height: 1.8, radius: 0.35, stand: 1 };
    expect(q.walkable(at(0, 60), body, 107)).toMatchObject({ ok: true });
    expect(q.floorAt(at(0, 60), 107, 0.35)!.floor).toBeGreaterThan(106);
    expect(q.walkable(at(10, 0), body)).toMatchObject({ ok: false, blocked: 'obstacle' });
    expect(q.walkable(at(14, 0), body)).toMatchObject({ ok: true });
    // The ground a body reads is the bare one: it takes the obstacles by itself.
    expect(q.body.height(at(0, 60))).toBe(100);
  });
});

describe('the field’s upkeep', () => {
  it('keeps the records round the named bodies, and builds again what changed', () => {
    let version: object | null = null;
    let built = 0;
    const src: ObstacleSource = {
      version: () => version,
      build(b, put) {
        built++;
        const d = at(5, 0);
        if (new Set([b.x]).size) put(round('tree', 'block', d, 0.5, 90, 110));
        return true;
      },
    };
    const f = new ObstacleField({ radius: R, sources: [src] });
    const body = { spot: at(0, 0) };
    f.update();
    expect(f.stats.blocks).toBe(0);
    f.follow(body);
    f.update();
    expect(f.ready(body.spot)).toBe(false);
    expect(f.stats.pending).toBeGreaterThan(0);
    version = {};
    // One build a frame.
    f.update();
    expect(built).toBe(1);
    for (let i = 0; i < 12; i++) f.update();
    expect(f.ready(body.spot)).toBe(true);
    const all = built;
    for (let i = 0; i < 40; i++) f.update();
    expect(built).toBe(all);
    version = {};
    for (let i = 0; i < 60; i++) f.update();
    expect(built).toBe(2 * all);
    expect(f.stats.solids).toBe(f.stats.blocks);
    f.unfollow(body);
    for (let i = 0; i < 200; i++) f.update();
    expect(f.stats).toEqual({ blocks: 0, solids: 0, pending: 0 });
    let n = 0;
    f.forEachNear(body.spot, 50, () => n++);
    expect(n).toBe(0);
  });

  it('keeps what stands where the ground changed until it is built again', () => {
    let height = 1;
    let built = 0;
    const f = new ObstacleField({
      radius: R,
      sources: [
        {
          version: () => 'the same',
          build(b, put) {
            built++;
            if (inBlock(b)(CENTER)) put(round('tree', 'block', CENTER, 0.5, 0, height));
            return true;
          },
        },
      ],
    });
    const body = { spot: at(0, 0) };
    f.follow(body);
    f.settle();
    const all = built;
    const tops: number[] = [];
    const look = () => {
      tops.length = 0;
      f.forEachNear(body.spot, 5, (s) => tops.push(s.top));
      return tops[0];
    };
    expect(look()).toBe(1);
    height = 2;
    f.renew(() => false);
    for (let i = 0; i < 40; i++) f.update();
    expect(built).toBe(all);
    f.renew((b) => inBlock(b)(CENTER));
    expect(f.ready(body.spot)).toBe(false);
    expect(look()).toBe(1);
    for (let i = 0; i < 40; i++) f.update();
    expect(built).toBeLessThan(all + 9);
    expect(built).toBeGreaterThan(all);
    expect(f.ready(body.spot)).toBe(true);
    expect(look()).toBe(2);
  });
});

describe("a site's stones (P-079)", () => {
  const dir = (x: number, y: number) => {
    const d = at(x, y);
    return [d.x, d.y, d.z] as const;
  };
  /** A broken wall across the way to the north, 1.2 m high, with a gap at x = 9; a sill beside it. */
  const stones: SiteStone[] = [-6, -2, 2, 6, 12].map((x) => ({
    dir: dir(x, 5),
    heading: Math.PI / 2,
    size: [4.2, 0.9, 1.2],
    lean: x === 2 ? 0.15 : 0,
    shape: 'wall',
    what: 'old wall',
  }));
  stones.push({
    dir: dir(30, 5),
    heading: Math.PI / 2,
    size: [4, 0.6, 0.25],
    lean: 0,
    shape: 'wall',
    what: 'sill',
  });
  const field = () => fieldOf((put) => stoneSolids(stones, () => 0, R, put));

  it('stop a body at a wall, let it through the gap and over a low sill', () => {
    for (const [x, through] of [
      [0, false],
      [-4, false],
      [9, true],
      [30, true],
    ] as const) {
      const f = field();
      const b = bodyOn(
        flat(() => 0),
        f,
        x,
        0,
      );
      let deep = -Infinity;
      walkTo(b, x, 10, 400, (o) => (deep = Math.max(deep, inside(o, f))));
      const y = xy(b.spot)[1]!;
      if (through) expect(y, `at ${x}`).toBeGreaterThan(9.5);
      else expect(y, `at ${x}`).toBeLessThan(5);
      expect(deep, `at ${x}`).toBeLessThan(0.02);
    }
  });
});
