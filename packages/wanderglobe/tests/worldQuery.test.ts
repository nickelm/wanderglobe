/**
 * The world queries on made ground (WP-2.118), no GPU: the slope over a footprint, the water of a
 * lake, a river 30 m wide and a ford, what a body can stand on, rays and sight lines, and the
 * levels the answers carry. `tests/gpu/worldQuery.test.ts` holds them against the ground drawn on
 * seed 1983.
 */
import { describe, expect, it } from 'vitest';
import { directionToCubeFace } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import {
  MAX_TILE_LEVEL,
  tileForDirection,
  tileKeyString,
  tileSampleDirection,
  TILE_BORDER,
  TILE_STRIDE,
  TILE_TEXELS,
} from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { DEG, PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import { TILE_SEGMENTS } from '../src/render/common/terrain/quadtree';
import { facetSampler } from '../src/render/common/terrain/tileMesh';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { drawnGround } from '../src/render/world/terrain/drawnGround';
import type { DrawnTiles } from '../src/render/world/terrain/drawnGround';
import { FORD, placeBridge } from '../src/render/world/infra/bridgeKit';
import type { BridgeLine } from '../src/render/world/infra/bridgeKit';
import { fordLine } from '../src/render/world/infra/bridgeLayer';
import { Biome, TileCover } from '../src/world/biomes';
import { KinematicBody } from '../src/world/body';
import type { BoreInterior } from '../src/world/edits/ground';
import {
  GroundLayers,
  lineOfSight,
  localFrame,
  NO_INTERIORS,
  offsetPoint,
} from '../src/world/edits';
import type { ChannelSource } from '../src/world/edits';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';
import { packAlignments } from '../src/world/networks/alignments';
import { CLASS_KEYS, NETWORK } from '../src/world/networks/link';
import type { AlignedLink } from '../src/world/networks/link';
import { FACETS } from '../src/world/query/ground';
import { groundOf, tileGround, WorldQuery } from '../src/world/query';
import { channelDepth, RIVER_SEGMENT_FIELDS } from '../src/world/riverIndex';

const R = PLANET_RADIUS;
/** A place clear of the cube's edges, and its frame. */
const O = new Vec3d(0.2, 0.3, 0.9).normalize();
const { east, north } = localFrame(O);
/** The direction `x` m east and `y` m north of the place, and back (the tangent plane). */
const at = (x: number, y: number) =>
  O.clone()
    .addScaled(east, x / R)
    .addScaled(north, y / R)
    .normalize();
const xOf = (d: Readonly<Vec3d>) => (east.dot(d) / O.dot(d)) * R;
const yOf = (d: Readonly<Vec3d>) => (north.dot(d) / O.dot(d)) * R;
/** The planet-centered position `h` m over the sea at (x, y). */
const pos = (x: number, y: number, h: number) => at(x, y).scale(R + h);

const query = (
  h: (x: number, y: number) => number,
  more: Partial<ConstructorParameters<typeof WorldQuery>[0]> = {},
) => new WorldQuery({ radius: R, ground: groundOf((d) => h(xOf(d), yOf(d))), ...more });

/** A straight river `width` m wide along y at x = 0, its indexed surface far off the ground. */
function riverAlong(width: number, surface: number): ChannelSource {
  const count = 8;
  const data = new Float64Array(count * RIVER_SEGMENT_FIELDS);
  for (let k = 0; k < count; k++) {
    const a = at(0, (k - count / 2 - 0.5) * 100);
    const b = at(0, (k - count / 2 + 0.5) * 100);
    data.set(
      [a.x, a.y, a.z, b.x, b.y, b.z, width, width, surface, surface, surface, surface],
      k * RIVER_SEGMENT_FIELDS,
    );
  }
  return {
    segments: { count, data, fields: RIVER_SEGMENT_FIELDS },
    forTile: () => Array.from({ length: count }, (_, k) => k),
  };
}

describe('the slope over a footprint', () => {
  const probe = (h: (x: number) => number, x: number) => Math.atan((h(x + 0.6) - h(x)) / 0.6) / DEG;

  it('ignores a 0.3 m rise that a 0.6 m probe reads as 27°', () => {
    // A stone 0.3 m high and 0.3 m across, its top flat, 0.6 m ahead of the feet.
    const stone = (x: number) => (Math.abs(x - 0.6) < 0.075 ? 0.3 : 0);
    expect(probe(stone, 0)).toBeGreaterThan(26);
    expect(probe(stone, 0)).toBeLessThan(27);
    const q = query((x) => 100 + stone(x));
    const s = q.slope(at(0, 0))!;
    expect(s.angle / DEG).toBeLessThan(0.01);
    expect(s.normal.dot(at(0, 0))).toBeCloseTo(1, 6);
    expect(s.down.length()).toBe(0);
    // Standing on it, both sides lie the same: level still.
    expect(q.slope(at(0.6, 0))!.angle / DEG).toBeLessThan(0.01);
    // And wherever the feet are on the way over it, it stays under D-700's limits (40°, 46°).
    let most = 0;
    for (let x = -1; x <= 2; x += 0.02) most = Math.max(most, q.slope(at(x, 0))!.angle / DEG);
    expect(most).toBeLessThan(17);
  });

  it('gives a plane its slope, its normal and its fall line', () => {
    const q = query((x, y) => 500 + 0.3 * x - 0.4 * y);
    const s = q.slope(at(0, 0))!;
    expect(s.slope).toBeCloseTo(0.5, 5);
    expect(s.angle).toBeCloseTo(Math.atan(0.5), 5);
    expect(s.down.dot(east)).toBeCloseTo(-0.6, 5);
    expect(s.down.dot(north)).toBeCloseTo(0.8, 5);
    expect(s.normal.length()).toBeCloseTo(1, 9);
    expect(s.normal.dot(O)).toBeCloseTo(1 / Math.hypot(1, 0.5), 5);
    expect(s.level).toBe(MAX_TILE_LEVEL);
  });

  it('reads as a kinematic body does', () => {
    const q = query((x, y) => 200 + 3 * Math.sin(x / 4) + 2 * Math.cos(y / 5));
    const body = new KinematicBody(R, q.body, {
      height: 1.8,
      footprint: 0.5,
      step: 0.4,
      stepDown: 0.5,
      climb: 1,
      probe: 0.6,
      stand: 1.03,
      gravity: 9.81,
    });
    for (const [x, y] of [
      [0, 0],
      [3, 7],
      [-12, 5],
    ] as const) {
      const d = at(x, y);
      const h = q.ground(d)!.height;
      const g = body.slopeAt(d, h)!;
      const s = q.slope(d, { feet: h })!;
      expect(s.slope).toBeCloseTo(g.slope, 9);
      expect(s.down.dot(g.down)).toBeCloseTo(1, 9);
    }
  });
});

/**
 * A level-6 data tile of a plain falling to the east through a lake's level and the sea's, as the
 * synthesizer writes it: the lake's level on every sample within the lake's reach.
 */
function tileOf(
  key: TileKey,
  height: (x: number, y: number) => number,
  lake: (x: number, y: number) => number | null,
  biome: (x: number, y: number) => number = () => Biome.TemperateGrassland,
): TileData {
  const n = TILE_STRIDE * TILE_STRIDE;
  const t: TileData = {
    key,
    height: new Float32Array(n),
    material: new Uint32Array(n),
    lake: new Float32Array(n),
    minHeight: 0,
    maxHeight: 0,
  };
  for (let j = 0; j < TILE_STRIDE; j++)
    for (let i = 0; i < TILE_STRIDE; i++) {
      const d = tileSampleDirection(key, i - TILE_BORDER, j - TILE_BORDER);
      const k = j * TILE_STRIDE + i;
      t.height[k] = height(xOf(d), yOf(d));
      t.lake[k] = lake(xOf(d), yOf(d)) ?? NO_LAKE;
      t.material[k] = biome(xOf(d), yOf(d)) | (128 << 24);
    }
  return t;
}

describe('the water: its level, its bed and its depth', () => {
  it('on a lake, over the bed its tile holds', () => {
    const key = tileForDirection(O, 6);
    // A bowl 1.2 km across and 12 m deep under a lake at 340 m, its rim above.
    const bowl = (x: number, y: number) => 328 + 20 * Math.min(1, Math.hypot(x, y) / 600) ** 2;
    const data = tileOf(key, bowl, (x, y) => (Math.hypot(x, y) < 700 ? 340 : null));
    const q = new WorldQuery({
      radius: R,
      ground: tileGround({
        radius: R,
        seed: 'lake',
        tile: (k) => (tileKeyString(k) === tileKeyString(key) ? data : null),
      }),
    });
    const w = q.water(O)!;
    expect(w.kind).toBe('lake');
    expect(w.surface).toBe(340);
    // The bed is the ground with its render detail (a few decimeters on level ground).
    expect(Math.abs(w.bed - 328)).toBeLessThan(0.5);
    expect(w.depth).toBe(w.surface - w.bed);
    expect(w.level).toBe(MAX_TILE_LEVEL);
    expect(q.ground(O)).toEqual({ height: w.bed, surface: 340, level: MAX_TILE_LEVEL });
    // A body's floor is the bed, under the water's level (D-702).
    expect(q.body.height(O)).toBe(w.bed);
    expect(q.body.waterLevel!(O)).toBe(340);
    // Beyond the shore it is dry.
    const dry = q.water(at(580, 0))!;
    expect(dry.kind).toBeNull();
    expect(dry.depth).toBe(0);
    expect(dry.surface).toBe(dry.bed);
    expect(q.body.waterLevel!(at(580, 0))).toBeNull();
  });

  it('on the sea, at 0 over the bed', () => {
    const q = query((x) => -0.1 * x);
    const w = q.water(at(50, 0))!;
    // `groundOf` has no water of its own unless it is given; the sea is the tiles'.
    expect(w.kind).toBeNull();
    const sea = new WorldQuery({
      radius: R,
      ground: groundOf(
        (d) => -0.1 * xOf(d),
        () => 0,
      ),
    });
    const s = sea.water(at(50, 0))!;
    expect(s.kind).toBe('sea');
    expect(s.surface).toBe(0);
    expect(s.bed).toBeCloseTo(-5, 4);
    expect(s.depth).toBeCloseTo(5, 4);
    expect(sea.water(at(-50, 0))!.kind).toBeNull();
  });

  it('on a river 30 m wide, on the drawn ground over its channel', () => {
    // A slope steep enough that the banks keep the channel's line (D-753), and an indexed
    // surface 150 m over the valley, as D-660 found: the drawn water is the river's.
    const ground = (_x: number, y: number) => 420 + 0.1 * y;
    const q = query(ground, { rivers: riverAlong(30, 576) });
    const w = q.water(at(0, 0))!;
    expect(w.kind).toBe('river');
    expect(w.surface).toBeCloseTo(420, 3);
    // The ragged edge moves the middle by nothing: the channel's full depth there.
    expect(channelDepth(30)).toBeCloseTo(1.6, 9);
    expect(w.depth).toBeCloseTo(1.6, 3);
    expect(w.bed).toBeCloseTo(418.4, 3);
    // Shallower toward the banks, and dry beyond them.
    let last = w.depth;
    let edge = 0;
    for (let x = 1; x <= 40; x += 1) {
      const a = q.water(at(x, 0))!;
      if (a.kind === null) {
        edge ||= x;
        continue;
      }
      expect(edge).toBe(0);
      expect(a.depth).toBeLessThan(last + 0.25);
      expect(a.surface).toBeCloseTo(420, 3);
      last = a.depth;
    }
    expect(edge).toBeGreaterThan(15 - 15 * 0.55);
    expect(edge).toBeLessThan(15 + 15 * 0.55 + 1);
    // A body swims it (over 1.1 m, D-702), and a wader is refused.
    const wader = { height: 1.8, radius: 0.35, wade: 1.1 };
    expect(q.walkable(at(0, 0), wader)).toMatchObject({ ok: false, blocked: 'water' });
    expect(q.walkable(at(40, 0), wader)).toMatchObject({ ok: true, blocked: null });
  });

  it("on a ford, under the stones' tops 5 cm over the water", () => {
    // A stream 5 m wide in a shallow dell.
    const ground = (x: number, y: number) => 300 + 0.08 * y + 0.01 * Math.abs(x);
    const q = query(ground, { rivers: riverAlong(5, 304) });
    const w = q.water(at(0, 0))!;
    expect(w.kind).toBe('river');
    expect(w.surface).toBeCloseTo(300, 3);
    expect(w.bed).toBeCloseTo(300 - channelDepth(5), 3);
    // The stones as the bridge kit lays them over the drawn ground (D-755): every top 5 cm over the
    // query's water, bank to bank, so a body on them is dry-shod.
    const points = [-3.7, 0, 3.7].map((x) => at(x, 0));
    const h = (d: Readonly<Vec3d>) => ground(xOf(d), yOf(d));
    const chord: BridgeLine = {
      points,
      deck: points.map((d) => h(d) + FORD.rise),
      ground: points.map(h),
      width: 1.5,
      style: 'ford',
      span: 5,
      river: true,
    };
    const stretch = { a: at(0, -400), b: at(0, 400), width: 5 };
    const stones = placeBridge(
      fordLine(chord, '0', 'ford', h, () => null, [stretch], R),
      R,
    );
    expect(stones.length).toBeGreaterThan(3);
    let wet = 0;
    for (const p of stones) {
      const d = p.at.clone().normalize();
      const under = q.water(d)!;
      expect(p.at.length() + FORD.top * p.y.length() - R - under.surface).toBeCloseTo(0.05, 3);
      if (under.kind === 'river') wet++;
    }
    expect(wet).toBeGreaterThan(stones.length / 2);
    // Beside the stones it is waded: at most 1.1 m deep, no swim.
    expect(w.depth).toBeLessThanOrEqual(1.1 + 1e-6);
  });
});

describe('the levels and the unknown', () => {
  it('reads a coarser tile where the finest is not held, says so, and never guesses', () => {
    const fine = tileForDirection(O, 6);
    const coarse = tileForDirection(O, 4);
    const plain = (x: number) => 200 + 0.02 * x;
    const held = new Map<string, TileData>();
    const asked: string[] = [];
    const q = new WorldQuery({
      radius: R,
      ground: tileGround({
        radius: R,
        seed: 'levels',
        tile: (k) => held.get(tileKeyString(k)),
        request: (k) => asked.push(tileKeyString(k)),
      }),
    });
    expect(q.ground(O)).toBeNull();
    expect(q.water(O)).toBeNull();
    expect(q.slope(O)).toBeNull();
    expect(q.surface(O)).toBeNull();
    expect(q.walkable(O, { height: 1.8, radius: 0.3 })).toBeNull();
    expect(q.body.height(O)).toBeNull();
    expect(q.body.layers!(O, 0, 1)).toBeNull();
    expect(q.sight(pos(0, 0, 210), pos(20, 0, 210))).toBeNull();
    expect(q.raycast(pos(0, 0, 210), O.clone().scale(-1), 50)).toEqual({ hit: null, known: false });
    q.request(O);
    expect(asked).toEqual([tileKeyString(fine)]);
    held.set(
      tileKeyString(coarse),
      tileOf(coarse, plain, () => null),
    );
    const c = q.ground(O)!;
    expect(c.level).toBe(4);
    expect(c.height).toBeCloseTo(200, 1);
    held.set(
      tileKeyString(fine),
      tileOf(fine, plain, () => null),
    );
    const f = q.ground(O)!;
    expect(f.level).toBe(MAX_TILE_LEVEL);
    expect(Math.abs(f.height - 200)).toBeLessThan(0.5);
  });

  it('takes the first source that knows', () => {
    const near = groundOf((d) => (Math.abs(xOf(d)) < 10 ? 50 : null));
    const far = groundOf(() => 40, null, 6);
    const q = new WorldQuery({ radius: R, ground: [near, far] });
    expect(q.ground(at(0, 0))).toEqual({ height: 50, surface: 50, level: MAX_TILE_LEVEL });
    expect(q.ground(at(20, 0))).toEqual({ height: 40, surface: 40, level: 6 });
  });

  it('draws its facets as the meshes do', () => {
    expect(FACETS).toBe(TILE_SEGMENTS);
    expect(Number.isInteger(TILE_TEXELS / FACETS)).toBe(true);
  });
});

describe("the renderer's source", () => {
  it('is the finest facets with the lift and the exaggeration, read anew when they change', () => {
    const key = tileForDirection(O, 6);
    // Rolling ground at about 340 m with a bowl in it that holds a lake at 325 m.
    const land = (x: number, y: number) =>
      340 + 0.02 * x + 4 * Math.sin(y / 30) - 30 * Math.exp(-(((x - 300) ** 2 + y * y) / 70 ** 2));
    const lake = (x: number, y: number) => (Math.hypot(x - 300, y) < 120 ? 325 : null);
    let data = tileOf(key, land, lake);
    let lift = 0.4;
    const opts: MeshOptions = {
      radius: R,
      reliefScale: 1,
      mode: 'biome',
      detail: new Noise3(rng('drawn', 'render-detail')),
      lakeShore: true,
      finestLift: () => lift,
    };
    const asked: string[] = [];
    let resident = true;
    const terrain = {
      currentWorld: { radius: R, seed: 'drawn' },
      meshOptions: () => opts,
      dataTile: () => (resident ? data : undefined),
      requestDataTile: (k: TileKey) => asked.push(tileKeyString(k)),
      exaggerationUniform: { value: 1 },
      liftVersion: 1,
    } satisfies DrawnTiles;
    const q = new WorldQuery({ radius: R, ground: drawnGround(terrain) });
    // Over the country, and close along the shore, where a facet runs from the water to the bank.
    const places = [
      ...Array.from({ length: 300 }, (_, k) => at(((k * 37) % 400) - 50, (k * 53) % 200)),
      ...Array.from({ length: 600 }, (_, k) => {
        const r = 40 + ((k * 7) % 41);
        return at(300 + r * Math.sin(k * 1.7), r * Math.cos(k * 1.7));
      }),
    ];
    expect(new Set(places.map((d) => tileKeyString(tileForDirection(d, 6)))).size).toBe(1);
    const agree = () => {
      const z = terrain.exaggerationUniform.value;
      for (const d of places) {
        const facets = facetSampler(tileForDirection(d, MAX_TILE_LEVEL), data, opts);
        expect(q.ground(d)!.surface).toBeCloseTo(facets(d) * z, 6);
      }
    };
    agree();
    const plain = q.ground(at(0, 0))!.height;
    // The furlongs rise: the renderer counts its version up.
    lift = 0.6;
    terrain.liftVersion++;
    agree();
    expect(q.ground(at(0, 0))!.height - plain).toBeCloseTo(0.2, 6);
    terrain.exaggerationUniform.value = 2;
    agree();
    expect(q.water(at(300, 0))!.surface).toBeCloseTo(650, 6);
    terrain.exaggerationUniform.value = 1;
    // Another world's tile in its place.
    data = tileOf(key, (x, y) => land(x, y) + 50, lake);
    agree();
    resident = false;
    expect(q.ground(at(0, 0))).toBeNull();
    q.request(at(0, 0));
    expect(asked).toEqual([tileKeyString(key)]);
  });
});

describe('what the surface is', () => {
  it('names the biome, the cover, the road and the water', () => {
    const key = tileForDirection(O, 6);
    const data = tileOf(
      key,
      () => 100,
      () => null,
      (x) => (x > 60 && x < 160 ? TileCover.Gravel : Biome.Taiga),
    );
    // A great road along y, 7 m to either side, then a footpath off it.
    const link = (cls: number, pts: [number, number][]): AlignedLink => {
      const n = pts.length;
      const points = new Float64Array(n * 3);
      pts.forEach(([x, y], i) => {
        const d = at(x, y);
        points.set([d.x, d.y, d.z], i * 3);
      });
      return {
        id: cls,
        network: cls > 3 ? NETWORK.Path : NETWORK.Road,
        line: 0,
        points,
        design: new Float32Array(n),
        ground: new Float32Array(n),
        structure: new Uint8Array(n),
        cls: new Uint8Array(n).fill(cls),
        crossings: new Float64Array(0),
        fellBack: 0,
        forced: 0,
        unrouted: 0,
      } as unknown as AlignedLink;
    };
    const roads = packAlignments(
      [
        link(CLASS_KEYS.indexOf('main'), [
          [0, -200],
          [0, 0],
          [0, 200],
        ]),
        link(CLASS_KEYS.indexOf('footpath'), [
          [0, 50],
          [200, 50],
        ]),
      ],
      R,
      { ms: 0, tiles: 0 },
    );
    const q = new WorldQuery({
      radius: R,
      ground: tileGround({ radius: R, seed: 'surface', tile: () => data }),
      roads,
    });
    expect(q.surface(at(0, 0))).toMatchObject({
      biome: Biome.Taiga,
      cover: null,
      road: 'main',
      water: null,
      rock: null,
      level: MAX_TILE_LEVEL,
    });
    expect(q.surface(at(6.9, 10))!.road).toBe('main');
    expect(q.surface(at(7.1, 10))!.road).toBeNull();
    // Where both lie, the road's class wins.
    expect(q.surface(at(3, 50))!.road).toBe('main');
    expect(q.surface(at(20, 50.7))!.road).toBe('footpath');
    // A gravel bank names the biome it lies in.
    expect(q.surface(at(110, 0))).toMatchObject({ cover: 'gravel', biome: Biome.Taiga });
    expect(q.surface(at(0, 0))!.forest).toBeCloseTo(128 / 255, 6);
  });
});

/** A straight bore along x under a ridge 60 m high, its floor at 100 m, 4 m to either side. */
function ridgeWithBore() {
  const ridge = (x: number) => 100 + 60 * Math.max(0, 1 - Math.abs(x) / 100);
  const xs = [-120, -60, 0, 60, 120];
  const bore: BoreInterior = {
    points: xs.map((x) => at(x, 0)),
    floor: xs.map(() => 100),
    s: xs.map((x) => x + 120),
    halfWidth: 4,
    spring: 3,
    faces: [20, 220],
    aprons: [10, 10],
    apronHalfWidths: [5, 5],
    pave: 0,
  };
  const layers = new GroundLayers(R, { ...NO_INTERIORS, bores: [bore] });
  return { ridge, layers };
}

describe('what a body can stand on', () => {
  const body = { height: 1.8, radius: 0.35, stand: Math.tan(46 * DEG) };

  it('refuses steep ground and takes the rest', () => {
    const q = query((x) => 100 + (x > 0 ? 1.2 * x : 0.5 * x));
    expect(q.walkable(at(-5, 0), body)).toMatchObject({ ok: true, blocked: null });
    const steep = q.walkable(at(5, 0), body)!;
    expect(steep).toMatchObject({ ok: false, blocked: 'slope' });
    expect(steep.slope).toBeCloseTo(1.2, 4);
  });

  it('knows a tunnel under the hill: its floor, its roof and the rock beside it', () => {
    const { ridge, layers } = ridgeWithBore();
    const q = query(ridge, { layers });
    // On the ridge over the bore, and in it.
    expect(q.walkable(at(50, 0), body)!.floor).toBeCloseTo(130, 4);
    const inside = q.walkable(at(50, 0), body, 100)!;
    expect(inside).toMatchObject({ ok: true, blocked: null });
    expect(inside.floor).toBeCloseTo(100, 6);
    expect(inside.room).toBeGreaterThan(3);
    expect(inside.room).toBeLessThan(8);
    expect(inside.slope).toBeLessThan(1e-3);
    // Too tall for it, and the rock past its wall, a body's radius off.
    expect(q.walkable(at(50, 0), { ...body, height: 9 }, 100)!.blocked).toBe('ceiling');
    expect(q.walkable(at(50, 3.8), body, 100)!.blocked).toBe('rock');
    expect(q.walkable(at(50, 6), body, 100)!.blocked).toBe('rock');
  });
});

describe('a ray', () => {
  it('meets a plane where it stands, with its normal', () => {
    const q = query((x) => 100 + 0.5 * x);
    // Down from 30 m over the slope at 45° toward it.
    const from = pos(0, 0, 130);
    const dir = east.clone().sub(at(0, 0)).normalize();
    const { hit, known } = q.raycast(from, dir, 200);
    expect(known).toBe(true);
    // 130 − s/√2 = 100 + 0.5 s/√2 → s = 20√2.
    expect(hit!.distance).toBeCloseTo(20 * Math.SQRT2, 1);
    expect(hit!.what).toBe('ground');
    expect(hit!.normal.dot(q.slope(at(20, 0))!.normal)).toBeCloseTo(1, 6);
    const d = hit!.point.clone().normalize();
    expect(Math.abs(hit!.point.length() - R - q.ground(d)!.height)).toBeLessThan(2e-3);
    // Short of it, nothing.
    expect(q.raycast(from, dir, 25)).toEqual({ hit: null, known: true });
  });

  it('finds the ground a fine march finds, over rough ground', () => {
    const rough = (x: number, y: number) =>
      200 + 12 * Math.sin(x / 23) + 7 * Math.sin(y / 17 + x / 31) + 1.5 * Math.sin(x / 3.1);
    const q = query(rough);
    for (let k = 0; k < 40; k++) {
      const a = (k * Math.PI) / 20;
      const from = pos(3 * k, -2 * k, 232);
      const up = from.clone().normalize();
      const f = localFrame(up);
      const dir = f.east
        .clone()
        .scale(Math.sin(a))
        .addScaled(f.north, Math.cos(a))
        .addScaled(up, -0.05 - 0.02 * (k % 7))
        .normalize();
      const { hit } = q.raycast(from, dir, 600);
      let fine = -1;
      for (let s = 0; s <= 600 && fine < 0; s += 0.02) {
        const p = from.clone().addScaled(dir, s);
        const h = p.length() - R;
        if (h < q.ground(p.normalize())!.height) fine = s;
      }
      expect(hit === null).toBe(fine < 0);
      if (hit) expect(Math.abs(hit.distance - fine)).toBeLessThan(0.05);
    }
  });

  it('passes the water unless it is asked to stop there', () => {
    const q = new WorldQuery({
      radius: R,
      ground: groundOf(
        () => 90,
        () => 100,
      ),
    });
    const down = O.clone().scale(-1);
    const bed = q.raycast(pos(0, 0, 120), down, 100).hit!;
    expect(bed.distance).toBeCloseTo(30, 2);
    expect(bed.what).toBe('ground');
    const top = q.raycast(pos(0, 0, 120), down, 100, { water: true }).hit!;
    expect(top.distance).toBeCloseTo(20, 2);
    expect(top.what).toBe('water');
  });

  it('runs through a tunnel and stops at its wall and its roof', () => {
    const { ridge, layers } = ridgeWithBore();
    const q = query(ridge, { layers });
    const eye = pos(-90, 0, 101.6);
    // Straight through the hill along the bore.
    const through = q.raycast(eye, pos(90, 0, 101.6).sub(eye).normalize(), 180);
    expect(through).toEqual({ hit: null, known: true });
    // To its side: the wall, 4 m off.
    const wall = q.raycast(eye, north, 50).hit!;
    expect(wall.what).toBe('interior');
    expect(wall.distance).toBeCloseTo(4, 1);
    // Up: the roof, and no farther.
    const roof = q.raycast(eye, at(-90, 0), 100).hit!;
    expect(roof.what).toBe('interior');
    expect(roof.distance).toBeLessThan(8);
  });

  it('takes the nearer of the ground and an obstacle', () => {
    const q = query(() => 100);
    const from = pos(0, 0, 102);
    const trunk = {
      raycast: (o: Readonly<Vec3d>, dir: Readonly<Vec3d>, reach: number) =>
        reach < 12
          ? null
          : {
              distance: 12,
              point: new Vec3d().copy(o).addScaled(dir, 12),
              normal: new Vec3d(-dir.x, -dir.y, -dir.z),
              what: 'trunk',
            },
    };
    q.obstacles = trunk;
    expect(q.raycast(from, east, 100).hit!.what).toBe('trunk');
    expect(q.raycast(from, east, 10).hit).toBeNull();
    expect(q.raycast(from, east, 100, { obstacles: false }).hit).toBeNull();
    const steep = east.clone().addScaled(O, -1).normalize();
    expect(q.raycast(from, steep, 100).hit!.what).toBe('ground');
    expect(q.sight(from, pos(20, 0, 102))).toBe(false);
    expect(q.sight(from, pos(20, 0, 102), { obstacles: false })).toBe(true);
    expect(q.sight(from, pos(10, 0, 102))).toBe(true);
  });
});

describe('a sight line', () => {
  it('is lineOfSight on a short line, and sees what a fine march sees', () => {
    const rough = (x: number, y: number) =>
      200 + 5 * Math.sin(x / 11) + 4 * Math.sin(y / 9 + x / 13) + 0.6 * Math.sin(x / 2.3);
    const q = query(rough);
    const heights = { height: (d: Readonly<Vec3d>) => q.ground(d)!.height };
    let seen = 0;
    let agree = 0;
    const n = 400;
    for (let k = 0; k < n; k++) {
      const x = ((k * 37) % 101) - 50;
      const y = ((k * 53) % 97) - 48;
      const a = k * 0.7;
      const long = 5 + (k % 29);
      const [u, v] = [x + long * Math.sin(a), y + long * Math.cos(a)];
      const from = pos(x, y, rough(x, y) + 0.9);
      const to = pos(u, v, rough(u, v) + 1.1);
      const s = q.sight(from, to)!;
      if (from.distanceTo(to) <= 32) expect(s).toBe(lineOfSight(from, to, R, heights));
      let clear = true;
      for (let i = 1; i < 600 && clear; i++) {
        const p = from
          .clone()
          .scale(1 - i / 600)
          .addScaled(to, i / 600);
        const h = p.length() - R;
        clear = h >= q.ground(p.normalize())!.height;
      }
      if (s) seen++;
      if (s === clear) agree++;
    }
    expect(seen).toBeGreaterThan(n * 0.1);
    expect(seen).toBeLessThan(n * 0.9);
    // The samples stand 1 m apart: a grazing crest may pass between two of them.
    expect(agree / n).toBeGreaterThan(0.97);
  });

  it('is stopped by a wall 3 m thick at any distance, both ways round', () => {
    const q = query((x) => 100 + (Math.abs(x) < 1.5 ? 8 : 0));
    for (const far of [5, 20, 60, 150, 240, 300, 900]) {
      expect(q.sight(pos(-far, 0, 102), pos(far, 0, 102))).toBe(false);
      expect(q.sight(pos(far, 0, 102), pos(-far, 0, 102))).toBe(false);
      expect(q.sight(pos(-far, 0, 110), pos(far, 0, 110))).toBe(true);
    }
  });

  it('sees along a tunnel and not through the hill beside it', () => {
    const { ridge, layers } = ridgeWithBore();
    const q = query(ridge, { layers });
    expect(q.sight(pos(-90, 0, 101.6), pos(90, 0, 101.4))).toBe(true);
    expect(q.sight(pos(-110, 30, 101.6), pos(110, 30, 101.4))).toBe(false);
    expect(q.sight(pos(-90, 0, 101.6), pos(-90, 0, 160))).toBe(false);
  });

  it('is as good as unhindered over open water, and stops under it', () => {
    const q = new WorldQuery({
      radius: R,
      ground: groundOf(
        () => 90,
        () => 100,
      ),
    });
    expect(q.sight(pos(0, 0, 100.4), pos(30, 0, 100.4))).toBe(true);
    expect(q.sight(pos(0, 0, 100.4), pos(30, 0, 95))).toBe(false);
  });
});

it('has the face coordinates of its place clear of every edge', () => {
  const uv = directionToCubeFace(O, { face: 0, u: 0, v: 0 });
  expect(Math.min(uv.u, uv.v, 1 - uv.u, 1 - uv.v)).toBeGreaterThan(0.1);
  // The lake's bowl lies within one data tile.
  const k = tileKeyString(tileForDirection(O, 6));
  for (const [x, y] of [
    [600, 0],
    [-10, 0],
  ] as const)
    expect(tileKeyString(tileForDirection(at(x, y), 6))).toBe(k);
  expect(offsetPoint(O, Math.PI / 2, 10, 0, R).distanceTo(at(10, 0)) * R).toBeLessThan(1e-3);
});
