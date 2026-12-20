/**
 * Ground cover, bushes and rocks in the paint (WP-2.54b): the switches, the kit's parts, and the
 * placement of more bushes and the understory.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { buildModel } from '../src/render/common/models/builder';
import { MODEL_SPECS } from '../src/render/common/models/library';
import {
  BUSH_LOOK,
  COVER_LOOK,
  COVER_PART,
  COVER_PLACEMENT,
  coverPaintParts,
  coverPartOf,
  PAINT_COVER,
  parseCoverPaint,
  setCoverPaint,
} from '../src/render/world/ground/coverPaint';
import { coverGeometry, ROOTED_KINDS } from '../src/render/world/ground/groundCoverLayer';
import { CARPET_WATER } from '../src/render/world/ground/groundRoots';
import { BENCH_LAYERS } from '../src/app/bench/benchStats';
import { Biome } from '../src/world/biomes';
import { CANOPY_THRESHOLD } from '../src/world/canopy';
import {
  COVER_KINDS,
  coverExtra,
  coverInCell,
  coverMix,
  ROCK_KINDS,
  SOLID_KINDS,
} from '../src/world/groundCover';
import type { CoverItem, CoverSite } from '../src/world/groundCover';

const MEADOW: CoverSite = {
  cover: Biome.TemperateGrassland,
  moisture: 0.5,
  meanT: 10,
  steep: 0.05,
  forest: 0.1,
  aridity: 0,
  farmland: 0,
};

function block(site: CoverSite, n = 40, seed = 1234): CoverItem[] {
  const out: CoverItem[] = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) coverInCell(1000 + x, 2000 + y, 2, seed, site, out);
  return out;
}

const sum = (m: Record<string, number | undefined>) =>
  Object.values(m).reduce<number>((a, b) => a + (b ?? 0), 0);

describe('ground cover in the paint', () => {
  afterEach(() => setCoverPaint(true));

  it('parses and sets its switches', () => {
    expect(parseCoverPaint('')).toBe(true);
    expect(parseCoverPaint('off')).toBe(false);
    expect(parseCoverPaint('roots,rocks')).toEqual(['roots', 'rocks']);
    expect(() => parseCoverPaint('roots,moss')).toThrow(/moss/);
    const version = COVER_PLACEMENT.version;
    setCoverPaint(['roots', 'rocks']);
    expect(Object.values(PAINT_COVER).map((u) => u.value)).toEqual([1, 0, 0, 1, 0]);
    expect(COVER_PLACEMENT.more).toBe(0);
    expect(COVER_PLACEMENT.version).toBe(version + 1);
    expect(coverPaintParts()).toEqual(['roots', 'rocks']);
    expect(CARPET_WATER.rivers).toBe(false);
    expect(CARPET_WATER.shore.value).toBe(0);
    // Setting the same placement again does not place the cover again.
    setCoverPaint(['roots']);
    expect(COVER_PLACEMENT.version).toBe(version + 1);
    setCoverPaint(true);
    expect(coverPaintParts()).toHaveLength(7);
    expect(CARPET_WATER.rivers).toBe(true);
  });

  it('names its parts among the benchmarks’ layers', () => {
    for (const name of [
      'paintCover',
      'coverRoots',
      'coverUp',
      'bushes',
      'understory',
      'rocks',
      'coverWater',
    ])
      expect(BENCH_LAYERS[name]).toBeTypeOf('function');
    BENCH_LAYERS.rocks!(null as never);
    expect(PAINT_COVER.rocks.value).toBe(0);
    expect(PAINT_COVER.roots.value).toBe(1);
  });

  it('switches the review’s bushes and sway back (WP-2.79)', () => {
    expect(COVER_LOOK.bushes.value).toBe(1);
    expect(COVER_LOOK.sway.value).toBe(1);
    expect(BUSH_LOOK.scale).toBeCloseTo(1.5);
    BENCH_LAYERS.bushLook!(null as never);
    BENCH_LAYERS.tuftSway!(null as never);
    expect(COVER_LOOK.bushes.value).toBe(0);
    expect(COVER_LOOK.sway.value).toBe(0);
    COVER_LOOK.bushes.value = COVER_LOOK.sway.value = 1;
  });

  it('tells each part of the kit', () => {
    expect(coverPartOf('mid', false)).toBe(COVER_PART.plant);
    expect(coverPartOf('mid', true)).toBe(COVER_PART.rock);
    expect(coverPartOf('rock', false)).toBe(COVER_PART.rock);
    expect(coverPartOf('bark', false)).toBe(COVER_PART.bark);
    expect(coverPartOf('wood', false)).toBe(COVER_PART.wood);
    expect(coverPartOf('cap', false)).toBe(COVER_PART.cap);
    expect(coverPartOf('stem', false)).toBe(COVER_PART.stem);
    expect(coverPartOf('flower', false)).toBe(COVER_PART.bloom);
    // A log's bark lies along x a little over the ground: its axis.
    const log = coverGeometry(buildModel(MODEL_SPECS['cover-log-6']!), false);
    expect(log.axisY).toBeGreaterThan(0.15);
    expect(log.axisY).toBeLessThan(0.4);
    expect(new Set(log.part)).toEqual(new Set([COVER_PART.bark, COVER_PART.wood]));
    // Mushrooms are caps and stems; stones rock; a tuft green.
    const mush = coverGeometry(buildModel(MODEL_SPECS['cover-mushrooms-red']!), false);
    expect(new Set(mush.part)).toEqual(new Set([COVER_PART.cap, COVER_PART.stem]));
    const stone = coverGeometry(buildModel(MODEL_SPECS['cover-stone']!), false);
    expect(new Set(stone.part)).toEqual(new Set([COVER_PART.rock]));
    const tuft = coverGeometry(buildModel(MODEL_SPECS['cover-tuft']!), false);
    expect(new Set(tuft.part)).toEqual(new Set([COVER_PART.plant]));
  });

  it('roots the plants only', () => {
    for (const kind of COVER_KINDS)
      expect(ROOTED_KINDS.has(kind), kind).toBe(!ROCK_KINDS.has(kind) && !SOLID_KINDS.has(kind));
    expect(ROOTED_KINDS.has('cover-bush')).toBe(true);
    expect(ROOTED_KINDS.has('cover-fern')).toBe(true);
  });

  it('places the mix of before without the understory', () => {
    const sites: CoverSite[] = [
      MEADOW,
      { ...MEADOW, forest: CANOPY_THRESHOLD - 0.05 },
      { ...MEADOW, cover: Biome.Shrubland, moisture: 0.2, aridity: 0.5 },
      { ...MEADOW, cover: Biome.Tundra },
    ];
    for (const s of sites) {
      expect(coverMix({ ...s, understory: 0 })).toEqual(coverMix(s));
      expect(block({ ...s, understory: 0 }, 10)).toEqual(block(s, 10));
    }
  });

  it('grows more bushes, and an understory at the forest’s edge', () => {
    const bushes = (items: CoverItem[]) =>
      items.filter((i) => i.kind === 'cover-bush' || i.kind === 'cover-bush-dry').length;
    expect(bushes(block({ ...MEADOW, understory: 1 }))).toBeGreaterThan(
      1.6 * bushes(block(MEADOW)),
    );
    const dry = { ...MEADOW, cover: Biome.Shrubland, moisture: 0.2, aridity: 0.5 };
    expect(bushes(block({ ...dry, understory: 1 }))).toBeGreaterThan(1.5 * bushes(block(dry)));
    const edge = { ...MEADOW, forest: CANOPY_THRESHOLD - 0.01, understory: 1 };
    const items = block(edge);
    for (const kind of ['cover-fern', 'cover-stump', 'cover-log-3', 'cover-stone'] as const)
      expect(items.filter((i) => i.kind === kind).length, kind).toBeGreaterThan(0);
    // Just inside the canopy too, and none deep inside it.
    expect(block({ ...edge, forest: CANOPY_THRESHOLD + 0.02 }).length).toBeGreaterThan(0);
    expect(block({ ...edge, forest: CANOPY_THRESHOLD + 0.2 })).toHaveLength(0);
    // The understory only adds, in the slots left empty: every item of before stays.
    for (const forest of [0, 0.3, CANOPY_THRESHOLD - 0.01, CANOPY_THRESHOLD + 0.01])
      for (const cover of [Biome.TemperateGrassland, Biome.Shrubland, Biome.Tundra]) {
        const site = { ...MEADOW, cover, forest };
        const before = block(site, 12);
        const after = block({ ...site, understory: 1 }, 12);
        const key = (i: CoverItem) => `${i.kind} ${i.u} ${i.v} ${i.scale}`;
        const kept = new Set(after.map(key));
        for (const item of before) expect(kept.has(key(item)), key(item)).toBe(true);
        expect(sum(coverExtra(site))).toBe(0);
        expect(sum(coverExtra({ ...site, understory: 1 }))).toBeGreaterThan(0);
      }
  });
});
