/**
 * Ground cover: what grows or lies at a point of the
 * ground, as a pure function the renderer and, later, the world share
 * (boulders taller than OBSTACLE_HEIGHT are landing obstacles, H3).
 *
 * - **Cells.** One cell per sample of the level-9 tile lattice (about 6 m on
 *   the world), named by cube face and global sample index, so any
 *   caller finds the same cells. Each cell has COVER_SLOTS candidate slots.
 * - **What may grow** comes from the site (`CoverSite`): the tile's cover code,
 *   moisture, annual mean temperature, slope, forest density, aridity and
 *   farmland, sampled once per cell by the caller. `coverMix` turns it into a
 *   probability per slot for each kit model; rock faces and scree mix toward
 *   boulders and pebbles, open land toward tufts, flowers and bushes, and
 *   closed forest has none (the canopy shell covers the ground).
 * - **Where** comes from integer hashes of the cell (`cellHash`, as the
 *   canopy's): each slot's position, kind, scale, turn and shade. Two
 *   low-frequency patterns over blocks of cells make clumps of grass and fields
 *   of boulders, and a third gives each meadow patch one flower color. No RNG
 *   stream is drawn, so no other stage changes.
 *
 * Masks that need the world beyond the site (water, roads, towns, pads)
 * belong to the caller, as for the trees.
 */
import { rng } from '../core/rng';
import type { WorldSeed } from '../core/rng';
import { Biome, TileCover } from './biomes';
import { CANOPY_THRESHOLD, cellHash, hashBits } from './canopy';

/** The kit (data/models/cover-*.json). */
export const COVER_KINDS = [
  'cover-tuft',
  'cover-tuft-dry',
  'cover-tussock',
  'cover-flowers-cream',
  'cover-flowers-yellow',
  'cover-flowers-violet',
  'cover-reeds',
  'cover-bush',
  'cover-bush-dry',
  'cover-boulder-small',
  'cover-boulder',
  'cover-boulder-large',
  'cover-boulder-lichen',
  'cover-slab',
  'cover-pebbles',
  // The near kit (WP-2.31), placed as the understory at a forest's edge and in its clearings
  // while `CoverSite.understory` is on (WP-2.54b, D-353).
  'cover-fern',
  'cover-fern-tall',
  'cover-stump',
  'cover-log-3',
  'cover-log-6',
  'cover-mushrooms-brown',
  'cover-mushrooms-red',
  'cover-stone',
] as const;
export type CoverKind = (typeof COVER_KINDS)[number];

/** Each kind's height at scale 1 (m): the top of its model (tests check them against the specs). */
export const COVER_HEIGHT: Readonly<Record<CoverKind, number>> = {
  'cover-tuft': 0.5,
  'cover-tuft-dry': 0.46,
  'cover-tussock': 0.72,
  'cover-flowers-cream': 0.32,
  'cover-flowers-yellow': 0.265,
  'cover-flowers-violet': 0.35,
  'cover-reeds': 1.365,
  'cover-bush': 0.873,
  'cover-bush-dry': 0.873,
  'cover-boulder-small': 0.39,
  'cover-boulder': 1.02,
  'cover-boulder-large': 1.57,
  'cover-boulder-lichen': 1.03,
  'cover-slab': 1.05,
  'cover-pebbles': 0.1,
  'cover-fern': 0.371,
  'cover-fern-tall': 0.86,
  'cover-stump': 0.95,
  'cover-log-3': 0.624,
  'cover-log-6': 0.758,
  'cover-mushrooms-brown': 0.15,
  'cover-mushrooms-red': 0.12,
  'cover-stone': 0.09,
};

/** Kinds that are rock: they keep their own color, never sway and never hide under snow. */
export const ROCK_KINDS: ReadonlySet<CoverKind> = new Set([
  'cover-boulder-small',
  'cover-boulder',
  'cover-boulder-large',
  'cover-boulder-lichen',
  'cover-slab',
  'cover-pebbles',
]);

/**
 * Kinds that are neither rock nor plant (WP-2.54b): wood and mushrooms keep their own color,
 * never sway, and take the boulders' ramp row (D-335 (c)).
 */
export const SOLID_KINDS: ReadonlySet<CoverKind> = new Set([
  'cover-stump',
  'cover-log-3',
  'cover-log-6',
  'cover-mushrooms-brown',
  'cover-mushrooms-red',
  'cover-stone',
]);

/**
 * Ground cover by how the profile treats it: `grass` (short tufts) may grow on a dirt road's
 * median and from the worn verge outward; `low` (flowers and pebbles) from the grass verge
 * outward; `tall` (everything else) keeps off the road's whole clearing, as before.
 */
export type CoverClass = 'grass' | 'low' | 'tall';

const COVER_CLASS: Partial<Record<CoverKind, CoverClass>> = {
  'cover-tuft': 'grass',
  'cover-tuft-dry': 'grass',
  'cover-flowers-cream': 'low',
  'cover-flowers-yellow': 'low',
  'cover-flowers-violet': 'low',
  'cover-pebbles': 'low',
};

export function coverClass(kind: CoverKind): CoverClass {
  return COVER_CLASS[kind] ?? 'tall';
}

/** Boulders at least this tall (m) are landing obstacles. */
export const OBSTACLE_HEIGHT = 0.8;

/** Candidate slots per cell. */
export const COVER_SLOTS = 5;

/** Cells per block of the clump and boulder-field patterns, and of the flower-color patches. */
const PATCH_CELLS = 5;
const FLOWER_CELLS = 9;

const SEED_SLOT = 0x6a09e6;
const SEED_LOOK = 0x3c6ef3;
const SEED_CLUMP = 0x510e52;
const SEED_FIELD = 0x9b05e8;
const SEED_FLOWER = 0x1f83d9;
const SEED_THICKET = 0x5be0cd;
const SEED_THICKET_FINE = 0x19137e;

/**
 * Bush incidence (the WP-2.79 follow-up, D-388, Niklas 2026-12-08: "I see them virtually
 * everywhere"). Since WP-2.79 drew bushes half as large again and darker, the open land's even
 * scatter read as bushes everywhere. Now the open land's bushes (meadow, scrub, moor, fell, desert
 * and the understory's `MORE_BUSHES`) grow only in thickets, a low-frequency pattern over the
 * cells, and bushes stay where land has a reason for them: a forest's margin, a field's verge
 * (hedgerows) and among rocks at the edge of scree and talus.
 */
export const BUSH_INCIDENCE = {
  /** The open land's bushes at a thicket's heart, as a share of the mix before (WP-2.54b). */
  open: 1.3,
  /** Cells per block of the thicket pattern (about 84 m), and of its finer octave (24 m). */
  thicketCells: 14,
  thicketFine: 4,
  /** The fine octave's weight in the pattern. */
  fineWeight: 0.28,
  /** The pattern's ramp: no open-land bushes below `from`, all of them above `to`. */
  from: 0.5,
  to: 0.8,
  /** Forest density where a forest's margin starts to grow bushes (was 0.2; the line is 0.42). */
  fringeFrom: 0.3,
  /** Bushes per slot on a field's verge (hedgerows), times the verge and the farmland. */
  verge: 0.03,
  /** Bushes per slot among rocks, where scree or talus thins out into soil. */
  rock: 0.03,
} as const;

/** The ground-cover hash seed of a world. */
export function coverSeed(worldSeed: WorldSeed): number {
  return Math.floor(rng(worldSeed, 'ground-cover').nextFloat() * 2 ** 32) >>> 0;
}

/** What `coverMix` needs at a cell. */
export interface CoverSite {
  /** The tile material's cover: a `Biome`, or a `TileCover` (beach, marsh, gravel). */
  cover: number;
  /** Moisture 0..1 (the climate's). */
  moisture: number;
  /** Annual mean temperature at the site (°C). */
  meanT: number;
  /** Slope of the drawn ground (m/m). */
  steep: number;
  /** Forest density 0..1. */
  forest: number;
  /** Aridity 0..1. */
  aridity: number;
  /** Farmland 0..1: fields, where only the verges keep tufts. */
  farmland: number;
  /** How near a field's boundary, 0..1: verges keep and gather tufts and flowers. */
  verge?: number;
  /** How near a river's or lake's edge, 0..1 (on dry ground): reeds and lush tufts. */
  bank?: number;
  /** How much cliff stands just above, 0..1: talus, boulders fallen from it. */
  talus?: number;
  /**
   * More bushes and the understory (WP-2.54b, D-353), 0..1: bushes in meadows, scrub, moor and
   * fell, and at a forest's edge and in its clearings ferns, stumps, logs, mushrooms and stones,
   * also a little way inside the closed canopy. 0 or absent: the mix before it.
   */
  understory?: number;
  /**
   * The thicket pattern here, 0..1 (D-388): the share of the open land's bushes that grows.
   * `coverInCell` fills it from the cell; absent, 1, a thicket's heart.
   */
  thicket?: number;
}

/** One placed item: its kind, place in the cell (0..1), scale, turn (rad), shade and height (m). */
export interface CoverItem<K extends string = CoverKind> {
  kind: K;
  u: number;
  v: number;
  scale: number;
  angle: number;
  shade: number;
  height: number;
  /** A stone's color (linear) by its settlement's dust (`PlantedCover.tone`). */
  tone?: readonly [number, number, number];
  /** What its frame rises per meter along its own x and z (WP-2.231a): a log lies along its slope. */
  lean?: readonly [number, number];
}

type Mix = Partial<Record<CoverKind | 'flowers', number>>;

/** Open, green land: meadows. */
const MEADOW: Mix = {
  'cover-tuft': 0.72,
  flowers: 0.06,
  'cover-bush': 0.02,
  'cover-boulder-small': 0.003,
};
/** Dry grass and scrub. */
const DRY: Mix = {
  'cover-tuft-dry': 0.55,
  'cover-tussock': 0.12,
  'cover-bush-dry': 0.05,
  'cover-boulder-small': 0.015,
  'cover-pebbles': 0.03,
};
/** Desert: stones, a few dry bushes and tufts. */
const DESERT: Mix = {
  'cover-pebbles': 0.09,
  'cover-boulder-small': 0.03,
  'cover-bush-dry': 0.02,
  'cover-tuft-dry': 0.05,
  'cover-slab': 0.006,
};
/** Tundra: tussocks, lichen rocks. */
const TUNDRA: Mix = {
  'cover-tussock': 0.25,
  'cover-tuft': 0.15,
  'cover-boulder-lichen': 0.03,
  'cover-pebbles': 0.05,
};
/** Alpine meadows and fell. */
const ALPINE: Mix = {
  'cover-tuft': 0.25,
  'cover-tussock': 0.08,
  flowers: 0.03,
  'cover-boulder': 0.02,
  'cover-boulder-lichen': 0.03,
  'cover-boulder-small': 0.05,
  'cover-pebbles': 0.07,
};
/** Rock faces and scree: boulders and stones. */
const ROCK: Mix = {
  'cover-boulder-small': 0.1,
  'cover-boulder': 0.035,
  'cover-boulder-large': 0.01,
  'cover-pebbles': 0.14,
};
/** Talus below a cliff: boulders of every size, and stones. */
const TALUS: Mix = {
  'cover-boulder-small': 0.14,
  'cover-boulder': 0.08,
  'cover-boulder-large': 0.035,
  'cover-pebbles': 0.12,
};
/**
 * More bushes by climate (WP-2.54b, D-353), added to each mix with the understory on: scattered
 * shrubs in meadows, more in scrub, a few on moor, fell and in the desert.
 */
const MORE_BUSHES = {
  meadow: { 'cover-bush': 0.022 },
  dry: { 'cover-bush-dry': 0.05 },
  desert: { 'cover-bush-dry': 0.012 },
  tundra: { 'cover-bush': 0.012 },
  alpine: { 'cover-bush': 0.01 },
} as const satisfies Record<string, Mix>;
/**
 * The understory at a forest's edge, in its clearings and a little way under its canopy
 * (WP-2.54b, D-353): bushes, ferns, stumps, logs, mushrooms and stones, at full strength on the
 * canopy's line.
 */
const UNDERSTORY: Mix = {
  'cover-bush': 0.12,
  'cover-fern': 0.1,
  'cover-fern-tall': 0.035,
  'cover-stump': 0.006,
  'cover-log-3': 0.005,
  'cover-log-6': 0.003,
  'cover-mushrooms-brown': 0.012,
  'cover-mushrooms-red': 0.005,
  'cover-stone': 0.02,
};
/** How far under the closed canopy the understory reaches, as forest density over the line. */
const UNDERSTORY_DEPTH = 0.12;

/** Marsh: reeds. */
const MARSH: Mix = { 'cover-reeds': 0.45, 'cover-tuft': 0.25 };
/** River gravel. */
const GRAVEL: Mix = { 'cover-pebbles': 0.35, 'cover-boulder-small': 0.05 };
/** Beach sand. */
const BEACH: Mix = { 'cover-pebbles': 0.02 };

function blend(a: Mix, b: Mix, t: number): Mix {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const out: Mix = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Mix>)
    out[k] = (a[k] ?? 0) * (1 - t) + (b[k] ?? 0) * t;
  return out;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Probability per slot of each kind at a site ('flowers' stands for the three
 * flower tufts, whose color the cell's patch picks). The sum stays under 1.
 */
export function coverMix(s: CoverSite): Mix {
  const more = s.understory ?? 0;
  if (s.forest >= CANOPY_THRESHOLD) {
    // Under the canopy: nothing, but for the understory just inside its edge.
    const inside = more > 0 ? smooth(UNDERSTORY_DEPTH, 0, s.forest - CANOPY_THRESHOLD) : 0;
    if (inside <= 0) return {};
    const hold = 1 - smooth(0.58, 0.72, s.steep);
    const out: Mix = {};
    for (const [k, p] of Object.entries(UNDERSTORY) as [keyof Mix, number][])
      out[k] = p * inside * more * hold;
    return out;
  }
  if (s.cover === TileCover.Marsh) return MARSH;
  if (s.cover === TileCover.Gravel) return GRAVEL;
  if (s.cover === TileCover.Beach) return BEACH;
  let veg: Mix;
  // More bushes (WP-2.54b): each mix with its bushes added, the mix before it without.
  const add = (m: Mix, extra: Mix): Mix => {
    if (more <= 0) return m;
    const out: Mix = { ...m };
    for (const [k, p] of Object.entries(extra) as [keyof Mix, number][])
      out[k] = (out[k] ?? 0) + p * more;
    return out;
  };
  const meadow = add(MEADOW, MORE_BUSHES.meadow);
  const dry = add(DRY, MORE_BUSHES.dry);
  switch (s.cover) {
    case Biome.HotDesert:
    case Biome.ColdDesert:
    case Biome.RockyDesert:
    case Biome.RedRockDesert:
    case Biome.FogDesert:
      veg = add(DESERT, MORE_BUSHES.desert);
      break;
    case Biome.Tundra:
    case Biome.Moorland:
      veg = add(TUNDRA, MORE_BUSHES.tundra);
      break;
    case Biome.Alpine:
      veg = add(ALPINE, MORE_BUSHES.alpine);
      break;
    case Biome.Shrubland:
    case Biome.Savanna:
      veg = blend(dry, meadow, smooth(0.35, 0.6, s.moisture));
      break;
    case Biome.IceSheet:
    case Biome.SeaIce:
    case Biome.DeepOcean:
    case Biome.Ocean:
    case Biome.Shelf:
      return {};
    default:
      // Grassland and the open land of forest biomes: meadow, drier toward arid ground.
      veg = blend(meadow, dry, smooth(0.3, 0.15, s.moisture) * (s.meanT > 4 ? 1 : 0));
  }
  // The open land's bushes grow in thickets (D-388).
  const open = BUSH_INCIDENCE.open * (s.thicket ?? 1);
  for (const k of ['cover-bush', 'cover-bush-dry'] as const)
    if (veg[k] !== undefined) veg = { ...veg, [k]: veg[k] * open };
  // The forest's fringe grows bushes, and with the understory on its ferns, wood and stones.
  const fringe = smooth(BUSH_INCIDENCE.fringeFrom, CANOPY_THRESHOLD, s.forest);
  if (fringe > 0) veg = { ...veg, 'cover-bush': (veg['cover-bush'] ?? 0) + 0.06 * fringe };
  if (fringe > 0 && more > 0) {
    const under: Mix = {};
    for (const [k, p] of Object.entries(UNDERSTORY) as [keyof Mix, number][]) under[k] = p * fringe;
    veg = add(veg, under);
  }
  // Fields keep tufts only along their verges, and the verges gather them.
  if (s.farmland > 0) {
    const verge = s.verge ?? 0;
    const keep = 1 - 0.9 * s.farmland * (1 - verge);
    const kept: Mix = {};
    for (const [k, p] of Object.entries(veg) as [keyof Mix, number][]) kept[k] = p * keep;
    const lush = verge * s.farmland;
    if (lush > 0) {
      kept['cover-tuft'] = (kept['cover-tuft'] ?? 0) + 0.12 * lush;
      kept.flowers = (kept.flowers ?? 0) + 0.03 * lush;
      // Hedgerows: bushes along the verges (D-388).
      kept['cover-bush'] = (kept['cover-bush'] ?? 0) + BUSH_INCIDENCE.verge * lush;
    }
    veg = kept;
  }
  // River and lake banks: reeds at the water's edge where it is warm enough, lush tufts.
  const bank = s.bank ?? 0;
  if (bank > 0) {
    const warm = smooth(0, 6, s.meanT);
    veg = blend(veg, { 'cover-reeds': 0.4 * warm, 'cover-tuft': 0.35 }, 0.85 * bank);
  }
  // Scree on steepish ground, sandstone where it is dry, lichen where cold and wet; below a
  // cliff, its talus.
  const steep = smooth(0.35, 0.55, s.steep);
  const talus = (s.talus ?? 0) * 0.9;
  const rocky = Math.max(steep, talus);
  let rock: Mix = talus > steep ? TALUS : ROCK;
  if (s.aridity > 0.4) rock = { ...rock, 'cover-slab': 0.02 * s.aridity + 0.02 * talus };
  else if (s.moisture > 0.35 && s.meanT < 8) rock = { ...rock, 'cover-boulder-lichen': 0.03 };
  // Bushes among the rocks where scree or talus thins out into soil (D-388).
  const among = smooth(0.1, 0.35, rocky) * (1 - smooth(0.5, 0.8, rocky));
  if (among > 0) {
    const bush = s.aridity > 0.4 ? 'cover-bush-dry' : 'cover-bush';
    rock = {
      ...rock,
      [bush]: (rock[bush] ?? 0) + (BUSH_INCIDENCE.rock * among) / Math.max(rocky, 0.1),
    };
  }
  const mix = blend(veg, rock, rocky);
  // Nothing stays put on a face steeper than about 30–35°:
  // rock faces, buttes' sides and steep hillsides stay bare.
  const hold = 1 - smooth(0.58, 0.72, s.steep);
  if (hold >= 1) return mix;
  const held: Mix = {};
  for (const [k, p] of Object.entries(mix) as [keyof Mix, number][]) held[k] = p * hold;
  return held;
}

/**
 * What the understory adds to a site's mix (WP-2.54b, D-353): the mix with it less the mix
 * without it, kind by kind. `coverInCell` draws these only in the slots the mix without it left
 * empty, so every item of before stays where and what it was.
 */
export function coverExtra(s: CoverSite): Mix {
  if (!(s.understory && s.understory > 0)) return {};
  const base = coverMix({ ...s, understory: 0 });
  const out: Mix = {};
  for (const [k, p] of Object.entries(coverMix(s)) as [keyof Mix, number][]) {
    const d = p - (base[k] ?? 0);
    if (d > 1e-9) out[k] = d;
  }
  return out;
}

/** Each kind's scale range. */
const SCALE: Readonly<Record<CoverKind, readonly [number, number]>> = {
  'cover-tuft': [1.05, 1.75],
  'cover-tuft-dry': [1.05, 1.7],
  'cover-tussock': [0.9, 1.5],
  'cover-flowers-cream': [1.0, 1.45],
  'cover-flowers-yellow': [1.0, 1.45],
  'cover-flowers-violet': [1.0, 1.45],
  'cover-reeds': [0.8, 1.25],
  'cover-bush': [0.7, 1.4],
  'cover-bush-dry': [0.7, 1.3],
  'cover-boulder-small': [0.7, 1.5],
  'cover-boulder': [0.7, 1.4],
  'cover-boulder-large': [0.8, 1.3],
  'cover-boulder-lichen': [0.7, 1.4],
  'cover-slab': [0.6, 1.2],
  'cover-pebbles': [0.8, 1.5],
  'cover-fern': [0.8, 1.3],
  'cover-fern-tall': [0.8, 1.2],
  'cover-stump': [0.7, 1.2],
  'cover-log-3': [0.8, 1.2],
  'cover-log-6': [0.8, 1.15],
  'cover-mushrooms-brown': [0.8, 1.5],
  'cover-mushrooms-red': [0.8, 1.4],
  'cover-stone': [0.7, 1.6],
};

const FLOWERS: readonly CoverKind[] = [
  'cover-flowers-cream',
  'cover-flowers-yellow',
  'cover-flowers-violet',
];

/** Value noise over blocks of `cells` cells, in [0, 1]. */
function patch(gx: number, gy: number, face: number, cells: number, seed: number): number {
  const x = gx / cells;
  const y = gy / cells;
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const tx = x - ix;
  const ty = y - iy;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const at = (a: number, b: number) => hashBits(cellHash(ix + a, iy + b, face, seed), 0);
  return (
    (at(0, 0) * (1 - sx) + at(1, 0) * sx) * (1 - sy) + (at(0, 1) * (1 - sx) + at(1, 1) * sx) * sy
  );
}

/**
 * The items of cell (gx, gy) of cube face `face`: global level-9 sample
 * indices. Appends to `out` and returns it.
 */
export function coverInCell(
  gx: number,
  gy: number,
  face: number,
  seed: number,
  site: CoverSite,
  out: CoverItem[] = [],
): CoverItem[] {
  // The thicket pattern (D-388): two octaves of value noise over blocks of cells.
  const B = BUSH_INCIDENCE;
  if (site.thicket === undefined) {
    const p =
      (1 - B.fineWeight) * patch(gx, gy, face, B.thicketCells, seed ^ SEED_THICKET) +
      B.fineWeight * patch(gx, gy, face, B.thicketFine, seed ^ SEED_THICKET_FINE);
    site = { ...site, thicket: smooth(B.from, B.to, p) };
  }
  const mix = coverMix({ ...site, understory: 0 });
  const entries = Object.entries(mix) as [keyof Mix, number][];
  // The understory's kinds (WP-2.54b), drawn only in the slots the mix left empty.
  const extra = Object.entries(coverExtra(site)) as [keyof Mix, number][];
  if (entries.length === 0 && extra.length === 0) return out;
  // Clumps of grass and fields of boulders: 0.25 to 1.75 times the mean.
  const clump = 0.25 + 1.5 * patch(gx, gy, face, PATCH_CELLS, seed ^ SEED_CLUMP);
  const field = 0.25 + 1.5 * patch(gx, gy, face, PATCH_CELLS, seed ^ SEED_FIELD);
  // One flower color per block of cells, so a meadow has patches of each.
  const flower =
    FLOWERS[
      cellHash(
        Math.floor(gx / FLOWER_CELLS),
        Math.floor(gy / FLOWER_CELLS),
        face,
        seed ^ SEED_FLOWER,
      ) % FLOWERS.length
    ]!;
  // Clumped, a slot's probabilities may add up past one: scale them back.
  let total = 0;
  for (const [k, p] of entries) total += p * (ROCK_KINDS.has(k as CoverKind) ? field : clump);
  const norm = total > 1 ? 1 / total : 1;
  for (let s = 0; s < COVER_SLOTS; s++) {
    const h = cellHash(gx, gy, face * COVER_SLOTS + s, seed ^ SEED_SLOT);
    const look = cellHash(gx, gy, face * COVER_SLOTS + s, seed ^ SEED_LOOK);
    let pick = hashBits(h, 0);
    let kind: CoverKind | null = null;
    for (const [k, p] of entries) {
      const name = k === 'flowers' ? flower : k;
      const q = p * (ROCK_KINDS.has(name) ? field : clump) * norm;
      if (pick < q) {
        kind = name;
        break;
      }
      pick -= q;
    }
    if (!kind)
      for (const [k, p] of extra) {
        const q = p * clump;
        if (pick < q) {
          kind = k as CoverKind;
          break;
        }
        pick -= q;
      }
    if (!kind) continue;
    const [lo, hi] = SCALE[kind];
    const scale = lo + (hi - lo) * hashBits(look, 0);
    out.push({
      kind,
      u: hashBits(h, 10),
      v: hashBits(h, 20),
      scale,
      angle: hashBits(look, 10) * 2 * Math.PI,
      shade: 0.88 + 0.24 * hashBits(look, 20),
      height: COVER_HEIGHT[kind] * scale,
    });
  }
  return out;
}

/** Whether an item stops a landing. */
export function isObstacle(item: CoverItem): boolean {
  return ROCK_KINDS.has(item.kind) && item.height >= OBSTACLE_HEIGHT;
}
