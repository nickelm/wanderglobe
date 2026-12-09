/**
 * The geology's rock kinds (P-040, WP-2.69): fifteen bedrocks and five covers, their families,
 * their profiles and the lithology byte each maps onto for today's readers.
 *
 * The profiles are P-040's table: erodibility K on the stream-power incision (sandstone 0.9),
 * the talus factor on the global grid's critical slope of 0.6, the steepest face a rock holds in
 * the tiles, and solubility. WP-2.69 records them; the erosion reads them from WP-2.70, the tile
 * kernel from WP-2.71. Every figure is a tuning value chosen for look.
 */
import { Rock } from '../lithology';

export const RockKind = {
  None: 0,
  Granite: 1,
  Gneiss: 2,
  Schist: 3,
  Slate: 4,
  Quartzite: 5,
  Marble: 6,
  Sandstone: 7,
  Shale: 8,
  Limestone: 9,
  Dolomite: 10,
  Evaporite: 11,
  Basalt: 12,
  Tuff: 13,
  Serpentine: 14,
  Conglomerate: 15,
  // Covers: unconsolidated deposits over bedrock, with a thickness.
  Alluvium: 16,
  Loess: 17,
  Till: 18,
  AshFall: 19,
  DuneSand: 20,
} as const;
export type RockKind = (typeof RockKind)[keyof typeof RockKind];
export const ROCK_KIND_COUNT = 21;
/** The first cover; every kind from here on is a cover. */
export const FIRST_COVER = RockKind.Alluvium;

export const ROCK_KIND_NAMES: readonly string[] = [
  'none',
  'granite',
  'gneiss',
  'schist',
  'slate',
  'quartzite',
  'marble',
  'sandstone',
  'shale',
  'limestone',
  'dolomite',
  'evaporite',
  'basalt',
  'tuff',
  'serpentine',
  'conglomerate',
  'alluvium',
  'loess',
  'till',
  'ash fall',
  'dune sand',
];

export const RockFamily = {
  None: 0,
  Intrusive: 1,
  Metamorphic: 2,
  Sedimentary: 3,
  Volcanic: 4,
  Ultramafic: 5,
  Cover: 6,
} as const;
export type RockFamily = (typeof RockFamily)[keyof typeof RockFamily];

export const ROCK_FAMILY: readonly RockFamily[] = [
  RockFamily.None,
  RockFamily.Intrusive,
  RockFamily.Metamorphic,
  RockFamily.Metamorphic,
  RockFamily.Metamorphic,
  RockFamily.Metamorphic,
  RockFamily.Metamorphic,
  RockFamily.Sedimentary,
  RockFamily.Sedimentary,
  RockFamily.Sedimentary,
  RockFamily.Sedimentary,
  RockFamily.Sedimentary,
  RockFamily.Volcanic,
  RockFamily.Volcanic,
  RockFamily.Ultramafic,
  RockFamily.Sedimentary,
  RockFamily.Cover,
  RockFamily.Cover,
  RockFamily.Cover,
  RockFamily.Cover,
  RockFamily.Cover,
];

export const isCover = (k: number): boolean => k >= FIRST_COVER;

/** Bedded sedimentary rock: the kinds that may carry the lithology byte's `LAYERED` bit. */
export const BEDDED: ReadonlySet<number> = new Set([
  RockKind.Sandstone,
  RockKind.Shale,
  RockKind.Limestone,
  RockKind.Dolomite,
  RockKind.Evaporite,
  RockKind.Conglomerate,
]);

export interface RockProfile {
  /** Erodibility on the stream-power incision (sandstone 0.9). */
  k: number;
  /** Factor on the global grid's critical slope of 0.6. */
  talus: number;
  /** The steepest face the rock holds in the tiles (rad, as degrees here for reading). */
  faceDeg: number;
  /** Solubility: drives karst (limestone 1). */
  solubility: number;
}

/** P-040's rock profiles, indexed by `RockKind`; covers take soft values. */
export const ROCK_PROFILES: readonly RockProfile[] = [
  { k: 1, talus: 1, faceDeg: 45, solubility: 0 }, // none
  { k: 0.35, talus: 1.6, faceDeg: 75, solubility: 0 }, // granite
  { k: 0.45, talus: 1.4, faceDeg: 65, solubility: 0 }, // gneiss
  { k: 0.8, talus: 1.1, faceDeg: 55, solubility: 0 }, // schist
  { k: 0.6, talus: 1.3, faceDeg: 70, solubility: 0 }, // slate
  { k: 0.25, talus: 1.6, faceDeg: 80, solubility: 0 }, // quartzite
  { k: 0.5, talus: 1.5, faceDeg: 75, solubility: 0.6 }, // marble
  { k: 0.9, talus: 1.5, faceDeg: 85, solubility: 0 }, // sandstone
  { k: 2.2, talus: 0.6, faceDeg: 35, solubility: 0 }, // shale
  { k: 0.5, talus: 1.6, faceDeg: 85, solubility: 1 }, // limestone
  { k: 0.4, talus: 1.6, faceDeg: 88, solubility: 0.4 }, // dolomite
  { k: 3, talus: 0.5, faceDeg: 30, solubility: 3 }, // evaporite
  { k: 0.4, talus: 1.6, faceDeg: 85, solubility: 0 }, // basalt
  { k: 1.8, talus: 1.3, faceDeg: 80, solubility: 0 }, // tuff
  { k: 1.2, talus: 0.8, faceDeg: 45, solubility: 0 }, // serpentine
  { k: 0.8, talus: 1.4, faceDeg: 80, solubility: 0 }, // conglomerate
  { k: 2.0, talus: 0.6, faceDeg: 35, solubility: 0 }, // alluvium
  { k: 2.0, talus: 0.7, faceDeg: 60, solubility: 0 }, // loess (stands in steep walls)
  { k: 1.25, talus: 0.8, faceDeg: 40, solubility: 0 }, // till
  { k: 1.8, talus: 0.7, faceDeg: 40, solubility: 0 }, // ash fall
  { k: 2.5, talus: 0.55, faceDeg: 33, solubility: 0 }, // dune sand
];

/**
 * The lithology byte's rock for each kind (`lithology.ts`), so today's readers (the biomes, the
 * landform masks, the props, the wonders, the erodibility) keep working until they read the
 * rock function (D-395). Alluvium and dune sand are not in the byte: where they cover the ground
 * the byte shows the bedrock beneath (`legacyCover`).
 */
export const LEGACY_ROCK: readonly Rock[] = [
  Rock.None,
  Rock.Granite, // granite
  Rock.Granite, // gneiss
  Rock.Schist, // schist
  Rock.Schist, // slate
  Rock.Granite, // quartzite: hard, acidic, crystalline to the old table
  Rock.Limestone, // marble
  Rock.Sandstone,
  Rock.Shale,
  Rock.Limestone,
  Rock.Limestone, // dolomite
  Rock.Shale, // evaporite
  Rock.Basalt,
  Rock.Ash, // tuff
  Rock.Schist, // serpentine
  Rock.Sandstone, // conglomerate
  Rock.None, // alluvium: not in the byte
  Rock.Loess,
  Rock.Till,
  Rock.Ash, // ash fall
  Rock.None, // dune sand: not in the byte
];

/** Whether a cover shows in the lithology byte (loess, till and ash fall, which the byte knew). */
export const legacyCover = (k: number): boolean =>
  k === RockKind.Loess || k === RockKind.Till || k === RockKind.AshFall;
