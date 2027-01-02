/**
 * The forest layer's parts: which it wants round the eye, which it keeps once they are out of the
 * wanted set, and when it works the set out anew. The rules are pure; the layer runs here on a
 * stubbed terrain, without a GPU (its meshes are made and never drawn).
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { float } from 'three/tsl';
import { cubeFaceUvToDirection } from '../src/core/coords';
import { Noise3 } from '../src/core/noise';
import { rng } from '../src/core/rng';
import { tileKey, tileKeyString, TILE_STRIDE, TILE_TEXELS } from '../src/core/tiles';
import type { TileKey } from '../src/core/tiles';
import { PLANET_RADIUS } from '../src/core/units';
import { Vec3d } from '../src/core/vec3d';
import {
  CREST_PLACE,
  CROWN_SPACING,
  crestTrees,
  ForestLayer,
  INSTANCE_FLOATS,
  OPEN_SPACING,
  overKept,
  TREE_KEEP,
  TREE_SPLIT,
  TREE_TILE_LEVEL,
  treePartGoes,
  WANTED_STEP,
  wantedServes,
  wantedTreeParts,
} from '../src/render/world/forest/forestLayer';
import type { WantedPart, WantedSet } from '../src/render/world/forest/forestLayer';
import type { MeshOptions } from '../src/render/common/terrain/tileMesh';
import { Biome } from '../src/world/biomes';
import { NO_LAKE } from '../src/world/gpu/tileSynth';
import type { TileData } from '../src/world/gpu/tileSynth';

const R = PLANET_RADIUS;
const TILE = ((Math.PI / 2) * R) / (1 << TREE_TILE_LEVEL);

/** The eye `east` and `north` m along the ground from `from`, at the same height. */
function moved(from: Readonly<Vec3d>, east: number, north = 0): Vec3d {
  const radial = from.clone().normalize();
  const e = new Vec3d(0, 1, 0).cross(radial).normalize();
  const n = radial.clone().cross(e);
  return radial
    .clone()
    .addScaled(e, east / R)
    .addScaled(n, north / R)
    .normalize()
    .scale(from.length());
}

/** A part's center on the unit sphere. */
function centerOf({ tile: k, part }: WantedPart): Vec3d {
  const span = TILE_TEXELS / TREE_SPLIT;
  const size = TILE_TEXELS * (1 << k.level);
  return cubeFaceUvToDirection(
    k.face,
    (k.x * TILE_TEXELS + (part.i + 0.5) * span) / size,
    (k.y * TILE_TEXELS + (part.j + 0.5) * span) / size,
  );
}

const whole = (keys: Iterable<string>) => [...keys].filter((s) => !s.endsWith('c'));
const crests = (keys: Iterable<string>) => [...keys].filter((s) => s.endsWith('c'));

describe('the wanted tree parts', () => {
  // The first eye of the walk measured in the browser (2027-01-01), the profile's ranges.
  const eye = new Vec3d(285906.7, 390485.6, -126057.7);
  const wanted = wantedTreeParts(eye, R, 2600, 5000);

  it('are whole within the impostors’ range and a tile, crest-only beyond, none both', () => {
    // The counts the layer had before the set moved into a function of its own.
    expect(whole(wanted.keys()).length).toBe(122);
    expect(crests(wanted.keys()).length).toBe(184);
    for (const s of crests(wanted.keys())) expect(wanted.has(s.slice(0, -1))).toBe(false);
    for (const [s, w] of wanted) expect(w.part.crestOnly === true).toBe(s.endsWith('c'));
  });

  it('keep a whole part that stands in the outer ring, in place of its crest-only twin', () => {
    const twin = crests(wanted.keys())[40]!;
    const standing = twin.slice(0, -1);
    const kept = wantedTreeParts(eye, R, 2600, 5000, (s) => s === standing);
    expect(kept.has(standing)).toBe(true);
    expect(kept.has(twin)).toBe(false);
    expect(kept.get(standing)!.part.crestOnly).toBeUndefined();
    expect(kept.size).toBe(wanted.size);
    // Nothing else changes, and a part that is not in the set is not wanted for standing.
    for (const s of wanted.keys()) if (s !== twin) expect(kept.has(s)).toBe(true);
    expect(wantedTreeParts(eye, R, 2600, 5000, (s) => s === 'nowhere').size).toBe(wanted.size);
  });

  it('keep whole only the nearest of the whole parts that stand in the outer ring', () => {
    const ring = crests(wanted.keys()).map((s) => s.slice(0, -1));
    expect(ring.length).toBeGreaterThan(3 * TREE_KEEP.whole);
    // All of them stand: so many stay whole, the others are wanted crest-only.
    const all = wantedTreeParts(eye, R, 2600, 5000, () => true);
    expect(all.size).toBe(wanted.size);
    const held = ring.filter((s) => all.has(s));
    expect(held.length).toBe(TREE_KEEP.whole);
    for (const s of ring) expect(all.has(`${s}c`)).toBe(!all.has(s));
    // The nearest: none held lies a part's diagonal farther than one that is not.
    const radial = eye.clone().normalize();
    const off = (s: string) => centerOf(wanted.get(`${s}c`)!).distanceTo(radial) * R;
    const cut = ring.filter((s) => !all.has(s));
    expect(Math.max(...held.map(off))).toBeLessThan(
      Math.min(...cut.map(off)) + (TILE / TREE_SPLIT) * Math.SQRT2,
    );
    // A smaller number holds a part of them, none holds none.
    const few = wantedTreeParts(eye, R, 2600, 5000, () => true, 5);
    const fewHeld = ring.filter((s) => few.has(s));
    expect(fewHeld.length).toBe(5);
    for (const s of fewHeld) expect(all.has(s)).toBe(true);
    expect([...wantedTreeParts(eye, R, 2600, 5000, () => true, 0).keys()].sort()).toEqual(
      [...wanted.keys()].sort(),
    );
  });

  it('want a crest-only part whole once it comes within the whole range', () => {
    const [key, part] = [...wanted].find(([s]) => s.endsWith('c'))!;
    const there = centerOf(part).scale(eye.length());
    // Its crest-only twin stands: the whole part has more trees and is wanted all the same.
    const near = wantedTreeParts(there, R, 2600, 5000, (s) => s === key);
    expect(near.has(key.slice(0, -1))).toBe(true);
    expect(near.has(key)).toBe(false);
  });

  it('serve until the eye has moved 40 m, or a range or the planet changes', () => {
    const set: WantedSet = { parts: wanted, eye, radius: R, fullRange: 2600, crestRange: 5000 };
    expect(wantedServes(set, eye, R, 2600, 5000)).toBe(true);
    expect(wantedServes(set, moved(eye, WANTED_STEP - 1), R, 2600, 5000)).toBe(true);
    expect(wantedServes(set, moved(eye, WANTED_STEP + 1), R, 2600, 5000)).toBe(false);
    expect(wantedServes(set, moved(eye, 0, -WANTED_STEP - 1), R, 2600, 5000)).toBe(false);
    expect(wantedServes(set, eye, R, 2500, 5000)).toBe(false);
    expect(wantedServes(set, eye, R, 2600, 5100)).toBe(false);
    expect(wantedServes(set, eye, R * 2, 2600, 5000)).toBe(false);
  });

  it('differ little 40 m on, and only beyond what is drawn', () => {
    const on = wantedTreeParts(moved(eye, WANTED_STEP), R, 2600, 5000);
    const added = [...on.keys()].filter((s) => !wanted.has(s));
    expect(added.length).toBeGreaterThan(0);
    expect(added.length).toBeLessThan(wanted.size * 0.05);
    // A part the later set adds has no tree within its range yet: half its diagonal short of
    // its center. (A whole part turned crest-only is kept whole by the layer.)
    const radial = eye.clone().normalize();
    const reach = (TILE / TREE_SPLIT) * Math.SQRT1_2;
    for (const s of added) {
      if (s.endsWith('c') && wanted.has(s.slice(0, -1))) continue;
      const nearest = centerOf(on.get(s)!).distanceTo(radial) * R - reach;
      expect(nearest).toBeGreaterThan(s.endsWith('c') ? 5000 : 2600);
    }
  });
});

describe('a whole part cut down to its crests', () => {
  it('holds the trees that stand proud, in their order, with their shapes', () => {
    const tree = (crest: number, id: number) => {
      const v = new Array<number>(INSTANCE_FLOATS).fill(id);
      v[12] = crest;
      return v;
    };
    const fir = [tree(0, 1), tree(CREST_PLACE, 2), tree(3, 3), tree(40, 4)];
    const cut = crestTrees({
      tile: tileKey(4, TREE_TILE_LEVEL, 308, 288),
      part: { i: 1, j: 0 },
      origin: new Vec3d(1, 2, 3),
      lists: new Map([
        ['tree-fir/crown', Float32Array.from(fir.flat())],
        ['tree-oak/whole', Float32Array.from(tree(CREST_PLACE - 0.01, 5))],
        ['tree-birch/whole', Float32Array.from(tree(7, 6))],
      ]),
      shapes: new Map([['tree-fir/crown', Uint8Array.from([9, 8, 7, 6])]]),
    });
    expect(cut.part).toEqual({ i: 1, j: 0, crestOnly: true });
    expect(cut.origin).toEqual(new Vec3d(1, 2, 3));
    // A list with no tree on a crest is none, as a crest-only placement makes none.
    expect([...cut.lists.keys()]).toEqual(['tree-fir/crown', 'tree-birch/whole']);
    expect([...cut.lists.get('tree-fir/crown')!]).toEqual([...fir[1]!, ...fir[3]!]);
    expect([...cut.lists.get('tree-birch/whole')!]).toEqual(tree(7, 6));
    expect([...cut.shapes!.entries()]).toEqual([['tree-fir/crown', Uint8Array.from([8, 6])]]);
    // Without shapes, none.
    expect(
      crestTrees({ tile: cut.tile, part: { i: 0, j: 0 }, origin: cut.origin, lists: new Map() })
        .shapes,
    ).toBeUndefined();
  });
});

describe('the parts kept out of the wanted set', () => {
  const margin = TREE_KEEP.margin * TILE;

  it('go only after the frames and the seconds, and only from beyond the margin', () => {
    const { frames, seconds } = TREE_KEEP;
    expect(treePartGoes(frames + 1, seconds + 1, margin + 1, margin)).toBe(true);
    // A fast page: the frames pass in a second.
    expect(treePartGoes(frames + 1, 1, margin + 1, margin)).toBe(false);
    // A stalled page or a slow headless frame: the seconds pass in a frame.
    expect(treePartGoes(1, seconds + 100, margin + 1, margin)).toBe(false);
    // At the rim: kept however long, for the eye that comes back.
    expect(treePartGoes(1e6, 1e6, margin - 1, margin)).toBe(false);
    // Its twin is wanted in its place.
    expect(treePartGoes(frames + 1, seconds + 1, Infinity, margin)).toBe(true);
    expect(treePartGoes(frames, seconds + 1, Infinity, margin)).toBe(false);
  });

  it('stay within the margin as the eye wanders 600 m', () => {
    const eye = new Vec3d(285906.7, 390485.6, -126057.7);
    const before = wantedTreeParts(eye, R, 2600, 5000);
    const reach = 5000 + TILE;
    let left = 0;
    for (const [east, north] of [
      [600, 0],
      [-600, 0],
      [0, 600],
      [-424, -424],
    ] as const) {
      const to = moved(eye, east, north);
      const radial = to.clone().normalize();
      const after = wantedTreeParts(to, R, 2600, 5000, (s) => before.has(s));
      for (const [s, part] of before) {
        if (after.has(s)) continue;
        left++;
        // No whole part turned crest-only, and each part that left the set is kept.
        expect(after.has(`${s}c`)).toBe(false);
        if (!after.has(s.slice(0, -1)))
          expect(centerOf(part).distanceTo(radial) * R - reach).toBeLessThan(margin);
      }
    }
    expect(left).toBeGreaterThan(20);
  });

  it('are at most so many: the longest unwanted go first, of those the farthest', () => {
    const kept = [
      { id: 'a', usedAt: 5, beyond: 100 },
      { id: 'b', usedAt: 1, beyond: 100 },
      { id: 'c', usedAt: 1, beyond: Infinity },
      { id: 'd', usedAt: 9, beyond: 900 },
      { id: 'e', usedAt: 1, beyond: 400 },
    ];
    expect(overKept([...kept], 5)).toEqual([]);
    expect(overKept([...kept], 4).map((k) => k.id)).toEqual(['c']);
    expect(overKept([...kept], 1).map((k) => k.id)).toEqual(['c', 'e', 'b', 'a']);
    const many = Array.from({ length: TREE_KEEP.most + 7 }, (_, i) => ({ usedAt: i, beyond: 0 }));
    expect(overKept(many).map((k) => k.usedAt)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

describe('the forest layer’s parts', () => {
  const opts: MeshOptions = {
    radius: R,
    reliefScale: 0.157,
    mode: 'biome',
    detail: new Noise3(rng(1, 'test-detail')),
  };
  /** Hummocks round 200 m under thin woodland: a few trees a part, some of them on a crest. */
  const datas = new Map<string, TileData>();
  const data = (k: TileKey): TileData => {
    let d = datas.get(tileKeyString(k));
    if (!d) {
      const n = TILE_STRIDE * TILE_STRIDE;
      const height = new Float32Array(n);
      for (let i = 0; i < n; i++)
        height[i] =
          200 +
          30 * Math.sin((i % TILE_STRIDE) * 0.9) * Math.cos(Math.floor(i / TILE_STRIDE) * 0.7);
      d = {
        key: k,
        height,
        material: new Uint32Array(n).fill((Biome.Taiga | (Math.round(0.15 * 255) << 24)) >>> 0),
        lake: new Float32Array(n).fill(NO_LAKE),
        minHeight: 170,
        maxHeight: 230,
      };
      datas.set(tileKeyString(k), d);
    }
    return d;
  };
  /** Whether the terrain has its data tiles: without them nothing is placed. */
  let loaded = true;
  const terrain = {
    exaggerationUniform: float(1),
    currentWorld: { seed: 1983 },
    meshOptions: () => opts,
    canopy: { treeReach: { value: 0 }, nearRadius: { value: 0 } },
    dataTile: (k: TileKey) => (loaded ? data(k) : null),
    requestDataTile: () => {},
  };
  /** How often the climate was asked: a placement asks it for every tree, nothing else does. */
  let sampled = 0;
  const climate = {
    sampleAt: (_d: unknown, out: Float32Array) => {
      sampled++;
      out.set([0, 10, 0.6, 100]);
      return out;
    },
  };
  const land = { seasonPhase: { value: 0.5 }, temperatureOffset: { value: 0 } };

  interface Part {
    usedAt: number;
    crestOnly: boolean;
    lists: { key: string; data: Float32Array }[];
  }
  /** A part's trees, and those of them that stand proud. */
  const trees = (part: Part, proud = false) => {
    let n = 0;
    for (const { data } of part.lists)
      for (let i = 0; i < data.length; i += INSTANCE_FLOATS)
        if (!proud || data[i + 12]! >= CREST_PLACE) n++;
    return n;
  };
  let layer: ForestLayer;
  let parts: Map<string, Part>;
  const kept = () => (layer as unknown as { wanted: WantedSet | null }).wanted;
  // Short ranges, so the set is some sixty parts: whole to 400 m and a tile, crests to 1500 m.
  const FULL = 400;
  const CRESTS = 1500;
  const home = centerOf({
    tile: tileKey(4, TREE_TILE_LEVEL, 308, 288),
    part: { i: 0, j: 0 },
  }).scale(R + 202);
  /** The layer's clock (ms). */
  let clock = 1000;
  /** Frames at `eye`, the clock `seconds` on at each. */
  const frames = (eye: Readonly<Vec3d>, count = 1, seconds = 0) => {
    for (let f = 0; f < count; f++) {
      clock += seconds * 1000;
      layer.update(eye, 2);
    }
  };
  /** Frames at `eye` until nothing is pending, and one more. */
  const settle = (eye: Readonly<Vec3d>) => {
    for (let f = 0; f < 50; f++) {
      frames(eye);
      if (layer.stats.pending === 0) break;
    }
    expect(layer.stats.pending).toBe(0);
    frames(eye);
  };

  beforeAll(() => {
    vi.spyOn(performance, 'now').mockImplementation(() => clock);
    layer = new ForestLayer(terrain as never, {} as never, climate as never, land as never);
    layer.tiers.range.value = FULL;
    layer.tiers.crestRange.value = CRESTS;
    layer.buildBudgetMs = 1e6;
    // A coarse lattice places a part quickly; which trees stand is not what these tests ask.
    layer.setSpacing(4 * CROWN_SPACING, 4 * OPEN_SPACING);
    parts = (layer as unknown as { tiles: Map<string, Part> }).tiles;
  });
  beforeEach(() => {
    loaded = true;
  });
  afterAll(() => {
    layer.dispose();
    vi.restoreAllMocks();
  });

  it('places what it wants, and has nothing pending then', () => {
    loaded = false;
    frames(home);
    expect(layer.stats.pending).toBeGreaterThan(0);
    expect(parts.size).toBe(0);
    loaded = true;
    settle(home);
    const wanted = wantedTreeParts(home, R, FULL, CRESTS);
    expect([...parts.keys()].sort()).toEqual([...wanted.keys()].sort());
    expect(whole(parts.keys()).length).toBeGreaterThan(10);
    expect(crests(parts.keys()).length).toBeGreaterThan(10);
    expect(layer.stats.tiles).toBe(wanted.size);
    // Placed parts are sorted into their meshes in the same frame: some trees draw.
    expect(layer.stats.instances).toBeGreaterThan(0);
  });

  it('keeps the wanted set between frames, and works it out anew when its inputs change', () => {
    settle(home);
    const set = kept()!;
    frames(home, 3);
    frames(moved(home, WANTED_STEP - 5), 3);
    expect(kept()).toBe(set);
    // The eye has moved on.
    const there = moved(home, WANTED_STEP + 5);
    settle(there);
    const on = kept()!;
    expect(on).not.toBe(set);
    expect(on.eye.distanceTo(there)).toBe(0);
    frames(there, 3);
    expect(kept()).toBe(on);
    // A range.
    layer.tiers.crestRange.value = CRESTS + 100;
    settle(there);
    const wider = kept()!;
    expect(wider).not.toBe(on);
    expect(wider.crestRange).toBe(CRESTS + 100);
    expect(wider.parts.size).toBeGreaterThan(on.parts.size);
    layer.tiers.crestRange.value = CRESTS;
    settle(there);
    expect(kept()!.crestRange).toBe(CRESTS);
    // The impostors' switch: the whole parts reach to the mesh trees' range alone.
    layer.tiers.enabled.value = 0;
    settle(there);
    expect(kept()!.fullRange).toBe(layer.meshRange.value);
    expect(crests(kept()!.parts.keys())).toEqual([]);
    layer.tiers.enabled.value = 1;
    // Parts marked old, and the layer cleared.
    settle(home);
    const settled = kept()!;
    frames(home, 3);
    expect(kept()).toBe(settled);
    layer.dropWhere(() => false);
    expect(kept()).toBeNull();
    settle(home);
    const again = kept()!;
    layer.clear();
    expect(kept()).toBeNull();
    settle(home);
    expect(kept()).not.toBe(again);
    expect([...kept()!.parts.keys()].sort()).toEqual([...again.parts.keys()].sort());
  });

  it('keeps a whole part that passes into the outer ring, and places a crest-only one whole as it nears', () => {
    layer.clear();
    settle(home);
    const before = new Map(parts);
    const to = moved(home, 800);
    settle(to);
    const plain = wantedTreeParts(to, R, FULL, CRESTS);
    let outward = 0;
    let inward = 0;
    for (const s of plain.keys()) {
      const base = s.endsWith('c') ? s.slice(0, -1) : s;
      if (s.endsWith('c') && before.has(base)) {
        // Whole before and in the outer ring now: the same part, and no twin beside it.
        outward++;
        expect(parts.get(base)).toBe(before.get(base));
        expect(parts.has(s)).toBe(false);
      } else if (!s.endsWith('c') && before.has(`${s}c`)) {
        inward++;
        expect(parts.get(s)!.crestOnly).toBe(false);
      }
    }
    expect(outward).toBeGreaterThan(3);
    expect(inward).toBeGreaterThan(3);
    // Every part in the set is placed once: whole or crest-only.
    expect(layer.stats.pending).toBe(0);
    for (const s of plain.keys()) {
      const base = s.endsWith('c') ? s.slice(0, -1) : s;
      expect(Number(parts.has(base)) + Number(parts.has(`${base}c`))).toBeGreaterThanOrEqual(1);
    }
  });

  it('cuts whole parts down to their crests when a smaller range leaves them out, at no placement', () => {
    layer.clear();
    layer.tiers.range.value = FULL + 800;
    settle(home);
    const before = new Map(parts);
    const fresh = wantedTreeParts(home, R, FULL, CRESTS);
    const ring = crests(fresh.keys())
      .map((s) => s.slice(0, -1))
      .filter((s) => before.has(s));
    expect(ring.length).toBeGreaterThan(10);
    // The range comes down, and the ground is not there: nothing can be placed.
    layer.tiers.range.value = FULL;
    loaded = false;
    const asked = sampled;
    frames(home, 2);
    expect(sampled).toBe(asked);
    expect(layer.stats.pending).toBe(0);
    // As a layer new at that range has them: no whole part is kept beyond it.
    expect([...parts.keys()].sort()).toEqual([...fresh.keys()].sort());
    let proud = 0;
    for (const s of ring) {
      const cut = parts.get(`${s}c`)!;
      expect(cut.crestOnly).toBe(true);
      expect(trees(cut)).toBe(trees(before.get(s)!, true));
      expect(trees(cut, true)).toBe(trees(cut));
      proud += trees(cut);
    }
    expect(proud).toBeGreaterThan(0);
    // The parts still within the range are the ones that stood.
    for (const s of whole(fresh.keys())) expect(parts.get(s)).toBe(before.get(s));
    // Placed instead, the ring's parts hold the same trees, but for a landmark on a crest,
    // which a crest-only placement leaves out.
    const cut = new Map(parts);
    loaded = true;
    layer.clear();
    settle(home);
    for (const s of ring) {
      const placed = parts.get(`${s}c`)!;
      const extra = trees(cut.get(`${s}c`)!) - trees(placed);
      expect(extra === 0 || extra === 1).toBe(true);
      for (const { key, data } of placed.lists) {
        const has = cut.get(`${s}c`)!.lists.find((l) => l.key === key)!.data;
        if (has.length === data.length) expect(has).toEqual(data);
      }
    }
  });

  it('keeps every part through a jump there and back within the frames, and so many past them', () => {
    layer.clear();
    settle(home);
    const first = new Map(parts);
    const away = moved(home, 40_000);
    // There for less than the frames, on ground that is not there yet, and back.
    loaded = false;
    frames(away, TREE_KEEP.frames - 1, 1 / 60);
    for (const [s, part] of first) expect(parts.get(s)).toBe(part);
    frames(home);
    expect(layer.stats.pending).toBe(0);
    // Two places' parts out of the set: all kept within the frames, so many past them, the
    // longest unwanted gone first.
    loaded = true;
    settle(away);
    frames(away, 1, 1);
    const second = new Map([...parts].filter(([s]) => !first.has(s)));
    expect(first.size + second.size).toBeGreaterThan(TREE_KEEP.most);
    const third = moved(home, 0, 40_000);
    loaded = false;
    frames(third, 1, 1 / 60);
    expect(parts.size).toBe(first.size + second.size);
    frames(third, TREE_KEEP.frames + 1, 1 / 60);
    expect(parts.size).toBe(TREE_KEEP.most);
    for (const [s, part] of second) expect(parts.get(s)).toBe(part);
    loaded = true;
  });

  it('places no part twice as the eye wanders, at any frame rate', () => {
    for (const seconds of [1 / 120, 1 / 20, 2]) {
      layer.clear();
      settle(home);
      /** Every part placed so far, by key. */
      const placed = new Map(parts);
      const check = () => {
        for (const [s, part] of parts) {
          // The same part as before, or a new one: never a crest-only part after its whole one.
          if (placed.has(s)) expect(part, s).toBe(placed.get(s));
          else if (s.endsWith('c')) expect(placed.has(s.slice(0, -1)), s).toBe(false);
          placed.set(s, part);
        }
      };
      // Out 600 m and back, twice, far longer each way than the frames and the seconds.
      for (const east of [600, 0, 600, 0]) {
        const to = moved(home, east);
        const stay = Math.ceil((3 * TREE_KEEP.seconds) / seconds) + 3 * TREE_KEEP.frames;
        for (let f = 0; f < stay; f += 60) {
          frames(to, 60, seconds);
          check();
        }
        expect(layer.stats.pending).toBe(0);
      }
      // The rim's parts came and went with the eye.
      expect(placed.size).toBeGreaterThan(wantedTreeParts(home, R, FULL, CRESTS).size + 5);
    }
  });

  it('lets a part go once it is far out of the set, by frames and seconds both', () => {
    layer.clear();
    settle(home);
    const before = [...parts.keys()];
    // Far away: nothing of the first set is within the margin.
    const away = moved(home, 40_000);
    // The frames pass and the seconds do not (a fast page): all kept.
    frames(away, TREE_KEEP.frames + 50, 0.001);
    for (const s of before) expect(parts.has(s)).toBe(true);
    // The seconds pass too.
    frames(away, 1, TREE_KEEP.seconds);
    for (const s of before) expect(parts.has(s)).toBe(false);
    expect(layer.stats.tiles).toBe(wantedTreeParts(away, R, FULL, CRESTS).size);

    // The seconds pass and the frames do not (a slow frame): all kept, until the frames have passed.
    layer.clear();
    settle(home);
    frames(away, 2, 10 * TREE_KEEP.seconds);
    for (const s of before) expect(parts.has(s)).toBe(true);
    frames(away, TREE_KEEP.frames, 0);
    for (const s of before) expect(parts.has(s)).toBe(false);
  });

  it('draws a whole part marked old until its crest-only twin is placed', () => {
    layer.clear();
    settle(home);
    const before = new Map(parts);
    const to = moved(home, 800);
    settle(to);
    const ring = crests(wantedTreeParts(to, R, FULL, CRESTS).keys())
      .map((s) => s.slice(0, -1))
      .filter((s) => before.has(s));
    expect(ring.length).toBeGreaterThan(3);
    // What stands on the parts changes (a settlement's plan), and the ground is not there yet.
    layer.dropWhere(() => true);
    loaded = false;
    frames(to, 5, 1);
    expect(layer.stats.pending).toBeGreaterThan(0);
    for (const s of ring) {
      expect(parts.get(s)).toBe(before.get(s));
      expect(parts.get(s)!.usedAt).toBe(clock);
      expect(parts.has(`${s}c`)).toBe(false);
    }
    // Their twins placed, the whole parts are no longer used, and go in their time.
    loaded = true;
    settle(to);
    const placedAt = clock;
    frames(to, 5, 1);
    for (const s of ring) {
      expect(parts.has(`${s}c`)).toBe(true);
      expect(parts.get(s)!.usedAt).toBeLessThanOrEqual(placedAt);
    }
    frames(to, TREE_KEEP.frames + 1, 1);
    for (const s of ring) expect(parts.has(s)).toBe(false);
    expect(layer.stats.pending).toBe(0);
  });

  it('lets go of everything when it is cleared, as the layers’ switches do, and builds it again', () => {
    settle(home);
    expect(parts.size).toBeGreaterThan(0);
    // The trees' switch.
    layer.enabled = false;
    layer.clear();
    frames(home);
    expect(parts.size).toBe(0);
    expect(layer.group.visible).toBe(false);
    layer.enabled = true;
    settle(home);
    const wanted = wantedTreeParts(home, R, FULL, CRESTS);
    expect([...parts.keys()].sort()).toEqual([...wanted.keys()].sort());
    // The impostors' switch: without them only the mesh trees' parts, with them all again.
    layer.tiers.enabled.value = 0;
    layer.clear();
    settle(home);
    const near = wantedTreeParts(home, R, layer.meshRange.value, layer.meshRange.value);
    expect([...parts.keys()].sort()).toEqual([...near.keys()].sort());
    layer.tiers.enabled.value = 1;
    layer.clear();
    settle(home);
    expect([...parts.keys()].sort()).toEqual([...wanted.keys()].sort());
  });
});
