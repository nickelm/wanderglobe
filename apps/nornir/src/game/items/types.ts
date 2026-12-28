/**
 * Items as plain records (P-051): what a piece of gear is, in words and numbers a save can hold.
 *
 * An item is assembled from parts of an asset catalog (`catalog.ts`), dyed from the material
 * table (`materials.ts`), worn by `Equipment` (`equipment.ts`) and drawn by the app, which reads
 * the part ids and the resolved colors. Nothing here knows a mesh. Every record is JSON with a
 * version (`v`); `read.ts` reads them back and never throws.
 */

/** Each record's current version. */
export const ITEM_VERSION = 1;
export const EQUIPMENT_VERSION = 1;
export const STYLE_VERSION = 1;

/** The design's level cap (design.md, Section 9): levels run from 1 to this. */
export const MAX_ITEM_LEVEL = 50;

/** Where a piece is worn or held; one item each. */
export const SLOTS = [
  'head',
  'shoulders',
  'chest',
  'hands',
  'legs',
  'feet',
  'cloak',
  'mainHand',
  'offHand',
  'back',
  'belt',
] as const;
export type Slot = (typeof SLOTS)[number];

/** How a main-hand weapon is held and swung: the key of its animations. */
export const WEAPON_CLASSES = ['oneHanded', 'twoHanded', 'bow', 'staff'] as const;
export type WeaponClass = (typeof WEAPON_CLASSES)[number];

/** What the off hand may hold: a shield, a focus (tomes and orbs) or a second one-handed weapon. */
export type OffHandClass = 'shield' | 'focus' | 'oneHanded';

/** The weight of armor, lightest first. */
export const ARMOR_WEIGHTS = ['cloth', 'leather', 'mail', 'plate'] as const;
export type ArmorWeight = (typeof ARMOR_WEIGHTS)[number];

/**
 * The regions the body mesh is cut into. A worn part names those it covers, and the character's
 * mesh is built without them, so no skin shows through a sleeve.
 */
export const BODY_REGIONS = [
  'hair',
  'ears',
  'face',
  'neck',
  'shoulders',
  'torso',
  'upperArms',
  'forearms',
  'hands',
  'hips',
  'thighs',
  'shins',
  'feet',
] as const;
export type BodyRegion = (typeof BODY_REGIONS)[number];

/**
 * The four dye channels of a part: its main stuff, its second stuff (lining, straps, grip), its
 * metal fittings and its ornament. A vertex carries the channel's index in this list.
 */
export const DYE_CHANNELS = ['primary', 'secondary', 'metal', 'accent'] as const;
export type DyeChannel = (typeof DYE_CHANNELS)[number];

/** The stuffs a dye channel can be made of (`materials.ts`). */
export const MATERIAL_KINDS = ['cloth', 'leather', 'metal', 'wood', 'bone', 'gem'] as const;
export type MaterialKind = (typeof MATERIAL_KINDS)[number];

/** The material id (`cloth.madder`) of each channel an item uses. */
export type ItemMaterials = Partial<Record<DyeChannel, string>>;

/** How an item's edges are worked (`TRIMS` in `materials.ts`). */
export const TRIM_IDS = ['none', 'stitched', 'banded', 'studded', 'filigree', 'runed'] as const;
export type TrimId = (typeof TRIM_IDS)[number];

export const RARITIES = ['common', 'uncommon', 'rare', 'epic', 'legendary'] as const;
export type Rarity = (typeof RARITIES)[number];

/** What a tier of rarity means, in one row. */
export interface RarityInfo {
  label: string;
  /** The color of its name and its frame in the interface (sRGB hex). */
  color: string;
  /** Share of drops, against the sum of the tiers the level allows. */
  weight: number;
  /** The lowest item level it appears at. */
  minLevel: number;
  /** The chance that each optional part (a crest, a charm) is there. */
  ornament: number;
  /** The chance that the item carries a trim. */
  trim: number;
  /** The most wear a fresh find shows (0..1). */
  maxWear: number;
  /** Multiplies the item's placeholder stats. */
  power: number;
}

/** The one table of rarity: tuning values. */
export const RARITY: Readonly<Record<Rarity, RarityInfo>> = {
  common: {
    label: 'Common',
    color: '#c8c1b2',
    weight: 60,
    minLevel: 1,
    ornament: 0.1,
    trim: 0.05,
    maxWear: 0.9,
    power: 1,
  },
  uncommon: {
    label: 'Uncommon',
    color: '#83a866',
    weight: 26,
    minLevel: 1,
    ornament: 0.3,
    trim: 0.35,
    maxWear: 0.6,
    power: 1.15,
  },
  rare: {
    label: 'Rare',
    color: '#6794bd',
    weight: 10,
    minLevel: 3,
    ornament: 0.6,
    trim: 0.75,
    maxWear: 0.4,
    power: 1.35,
  },
  epic: {
    label: 'Epic',
    color: '#9877b8',
    weight: 3.2,
    minLevel: 10,
    ornament: 0.85,
    trim: 1,
    maxWear: 0.25,
    power: 1.6,
  },
  legendary: {
    label: 'Legendary',
    color: '#d39a4a',
    weight: 0.8,
    minLevel: 20,
    ornament: 1,
    trim: 1,
    maxWear: 0.15,
    power: 2,
  },
};

/**
 * Placeholder stats, in points; the character's attributes are not decided yet. Swiftness is the
 * rules': the percent a piece takes off its wearer's swing (`gearSwiftness`).
 */
export const STAT_IDS = ['armor', 'damage', 'block', 'health', 'vigor', 'swiftness'] as const;
export type StatId = (typeof STAT_IDS)[number];
export type StatBlock = Partial<Record<StatId, number>>;

/** One piece of gear. */
export interface Item {
  v: 1;
  /** Unique to the draw that made it. */
  id: string;
  /** The random stream it was drawn from, `seed:path`; a record of origin only. */
  seed: string;
  /** The slot its type is made for; a one-handed weapon may also go in the off hand. */
  slot: Slot;
  /** An `ItemType`'s id (`ITEM_TYPES`). */
  type: string;
  weaponClass?: WeaponClass;
  /** Armor only: weapons, packs and off-hand pieces have none. */
  armorWeight?: ArmorWeight;
  /** Part ids of the asset catalog, in the order of the type's part slots. */
  parts: string[];
  materials: ItemMaterials;
  /** 0 as made, 1 worn out: looks only, so far. */
  wear: number;
  trim: TrimId;
  rarity: Rarity;
  name: string;
  stats: StatBlock;
  /** Weapons only: its swing (s) before quickness and haste; without one, its type's. */
  speed?: number;
  level: number;
}

/** What a character wears and holds, and whether the weapons are out. */
export interface Equipment {
  v: 1;
  items: Partial<Record<Slot, Item>>;
  drawn: boolean;
}
