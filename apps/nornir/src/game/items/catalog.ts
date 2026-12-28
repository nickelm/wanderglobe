/**
 * The item types, and the parts they are assembled from (P-051).
 *
 * A type (`ITEM_TYPES`) names its slot, how it is held, what each dye channel may be made of,
 * and its part slots: a sword is a blade, a guard and a grip, a helm may carry a crest. The parts
 * themselves come from the asset manifest of the import pipeline: the generator and the rules
 * take a `PartCatalog` and never name a part. `stubPartCatalog()` stands in for it in tests.
 */
import { DYE_CHANNELS, ITEM_VERSION, MAX_ITEM_LEVEL, RARITY, STAT_IDS, TRIM_IDS } from './types';
import type {
  ArmorWeight,
  BodyRegion,
  DyeChannel,
  Item,
  MaterialKind,
  OffHandClass,
  Slot,
  TrimId,
  WeaponClass,
} from './types';
import { DYE_MATERIALS } from './materials';
import { WEAPONS } from '../rules';
import type { WeaponTypeId } from '../rules';

/** One place in an item's assembly. */
export interface PartSlot {
  id: string;
  /** Without it the item cannot be made; an optional one is drawn by the rarity's `ornament`. */
  required: boolean;
}

/** The stuffs each channel may be made of; a channel left out is not used by the type. */
export type ChannelKinds = Partial<Record<DyeChannel, readonly MaterialKind[]>>;

/** A kind of item: every sword is one type, whatever its parts. */
export interface ItemType {
  id: string;
  slot: Slot;
  /** Nouns for its name, singular or plural as the piece is spoken of. */
  nouns: readonly string[];
  armorWeight?: ArmorWeight;
  weaponClass?: WeaponClass;
  /** A weapon's swing (s) before its bearer's quickness and haste: the rules' (`WEAPONS`). */
  speed?: number;
  offHandClass?: OffHandClass;
  parts: readonly PartSlot[];
  channels: ChannelKinds;
  /** The trims its pieces can show. */
  trims: readonly TrimId[];
}

/** A part of the asset catalog: one mesh, or one that a manifest will name. */
export interface Part {
  id: string;
  /** The part slot it fills (`PartSlot.id`). */
  slot: string;
  /** The item types it fits. */
  types: readonly string[];
  /** The armor weight it is made for; a part without one fits any. */
  weight?: ArmorWeight;
  /** The body regions it hides. */
  covers: readonly BodyRegion[];
  /** The dye channels its vertices use. */
  channels: readonly DyeChannel[];
  /** The peoples it was made for; a part without the list fits all. */
  peoples?: readonly string[];
  /**
   * For an optional part that does not go on every item of its types: the parts of which one must
   * be there, each of an earlier part slot (a round rim names the round shields' faces).
   */
  goesWith?: readonly string[];
}

/** Whether a part goes on what an item has already. */
export const partGoesOn = (part: Part, item: readonly string[]): boolean =>
  !part.goesWith || part.goesWith.some((id) => item.includes(id));

/**
 * Who wears it, as far as gear cares. The people records of `character/peoples.ts` fit this shape:
 * a people may be barred from whole slots and from single parts, and, where its body has a shape
 * of its own, from all that is worn and was not made for it by name (`others`).
 */
export interface Wearer {
  id: string;
  forbidden?: { slots: readonly string[]; parts: readonly string[]; others?: boolean };
}

/** The parts there are, looked up by id or by place. */
export interface PartCatalog {
  readonly parts: readonly Part[];
  get(id: string): Part | undefined;
  /** The parts that fit a type's part slot on a people, in the catalog's order. */
  fitting(type: ItemType, partSlot: string, people?: Wearer): readonly Part[];
}

/** Whether a people may wear a part: the part's own list and the people's must both allow it. */
export function partFitsPeople(part: Part, people: Wearer | undefined): boolean {
  if (!people) return true;
  if (part.peoples && !part.peoples.includes(people.id)) return false;
  if (people.forbidden?.others && !part.peoples && isWorn(part)) return false;
  return !people.forbidden?.parts.includes(part.id);
}

/**
 * Whether a people may wear a part of an item of a type. A part the catalog does not know, or
 * without a catalog any, is told by its id: what was cut for a people of its own shape bears that
 * people's name.
 */
export function partIdFitsPeople(
  id: string,
  type: string,
  people: Wearer,
  catalog?: PartCatalog,
): boolean {
  const part = catalog?.get(id);
  if (part) return partFitsPeople(part, people);
  if (people.forbidden?.others && typeIsWorn(type) && !id.startsWith(`${people.id}.`)) return false;
  return !people.forbidden?.parts.includes(id);
}

/** Whether a type or a part of one lies on the body; what is held or hung fits any hand. */
const typeIsWorn = (type: string): boolean => !HUNG.includes(TYPES_BY_ID.get(type)?.slot);
const isWorn = (part: Part): boolean => part.types.some(typeIsWorn);
const HUNG: readonly (Slot | undefined)[] = ['mainHand', 'offHand', 'back'];

/** Whether a people may use a slot at all. */
export function slotFitsPeople(slot: Slot, people: Wearer | undefined): boolean {
  return !people?.forbidden?.slots.includes(slot);
}

/**
 * A catalog over a list of parts, as a manifest gives them. A draw picks by position, so the
 * parts are kept in the order of their ids: a manifest written in another order gives the same
 * gear. Throws on two parts of one id, a mistake of the pipeline.
 */
export function partCatalog(list: readonly Part[]): PartCatalog {
  const parts = [...list].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const byId = new Map<string, Part>();
  for (const p of parts) {
    if (byId.has(p.id)) throw new Error(`part catalog: two parts named ${p.id}`);
    byId.set(p.id, p);
  }
  return {
    parts,
    get: (id) => byId.get(id),
    fitting: (type, partSlot, people) =>
      parts.filter(
        (p) =>
          p.slot === partSlot &&
          p.types.includes(type.id) &&
          (p.weight === undefined ||
            type.armorWeight === undefined ||
            p.weight === type.armorWeight) &&
          partFitsPeople(p, people),
      ),
  };
}

const need = (id: string): PartSlot => ({ id, required: true });
const may = (id: string): PartSlot => ({ id, required: false });

/** What armor of each weight is made of. */
const ARMOR_CHANNELS: Readonly<Record<ArmorWeight, ChannelKinds>> = {
  cloth: {
    primary: ['cloth'],
    secondary: ['cloth'],
    metal: ['metal'],
    accent: ['cloth'],
  },
  leather: {
    primary: ['leather'],
    secondary: ['cloth', 'leather'],
    metal: ['metal'],
    accent: ['cloth'],
  },
  mail: {
    primary: ['metal'],
    secondary: ['leather', 'cloth'],
    metal: ['metal'],
    accent: ['cloth'],
  },
  plate: {
    primary: ['metal'],
    secondary: ['leather', 'cloth'],
    metal: ['metal'],
    accent: ['cloth'],
  },
};

/**
 * How armor of each weight is worked along its edges: thread goes through cloth and leather, a
 * graver into plate. What is held or carried has no edge that a trim could follow.
 */
const ARMOR_TRIMS: Readonly<Record<ArmorWeight, readonly TrimId[]>> = {
  cloth: ['stitched', 'banded', 'runed'],
  leather: ['stitched', 'banded', 'studded', 'runed'],
  mail: ['banded', 'studded'],
  plate: ['banded', 'studded', 'filigree', 'runed'],
};

const BLADED: ChannelKinds = {
  primary: ['metal'],
  secondary: ['leather', 'cloth'],
  metal: ['metal'],
  accent: ['gem', 'bone'],
};
const HAFTED: ChannelKinds = {
  primary: ['metal'],
  secondary: ['wood'],
  metal: ['metal'],
  accent: ['leather', 'cloth', 'bone'],
};
const WOODEN: ChannelKinds = {
  primary: ['wood'],
  secondary: ['leather', 'cloth'],
  metal: ['metal'],
  accent: ['gem', 'bone'],
};
const CARRIED: ChannelKinds = {
  primary: ['leather', 'cloth'],
  secondary: ['leather'],
  metal: ['metal'],
  accent: ['cloth', 'bone'],
};

function armor(
  id: string,
  slot: Slot,
  armorWeight: ArmorWeight,
  nouns: readonly string[],
  parts: readonly PartSlot[],
): ItemType {
  const [channels, trims] = [ARMOR_CHANNELS[armorWeight], ARMOR_TRIMS[armorWeight]];
  return { id, slot, nouns, armorWeight, parts, channels, trims };
}

function weapon(
  id: WeaponTypeId,
  weaponClass: WeaponClass,
  nouns: readonly string[],
  channels: ChannelKinds,
  parts: readonly PartSlot[],
): ItemType {
  const { speed } = WEAPONS[id];
  return { id, slot: 'mainHand', nouns, weaponClass, speed, parts, channels, trims: [] };
}

const HEADWEAR = [need('base'), may('crest'), may('brow')];
const SHOULDERS = [need('base'), may('layer')];
const CHEST = [need('base'), may('collar'), may('tabard')];
const HANDS = [need('base'), may('cuff')];
const LEGS = [need('base'), may('knee')];
const FEET = [need('base'), may('cuff')];
const SWORD = [need('blade'), need('guard'), need('grip'), may('pommel')];
const HAFT = [need('head'), need('haft'), may('charm')];

/** Every item type, by slot and weight. */
export const ITEM_TYPES: readonly ItemType[] = [
  armor('hood', 'head', 'cloth', ['Hood', 'Cowl'], HEADWEAR),
  armor('hat', 'head', 'cloth', ['Hat', 'Cap'], HEADWEAR),
  armor('leatherCap', 'head', 'leather', ['Cap', 'Headguard'], HEADWEAR),
  armor('coif', 'head', 'mail', ['Mail Coif', 'Mail Hood'], HEADWEAR),
  armor('helm', 'head', 'plate', ['Helm', 'Helmet'], HEADWEAR),

  armor('mantle', 'shoulders', 'cloth', ['Mantle', 'Shawl'], SHOULDERS),
  armor('shoulderPads', 'shoulders', 'leather', ['Shoulder Pads', 'Shoulderguards'], SHOULDERS),
  armor('mailShoulders', 'shoulders', 'mail', ['Mail Mantle', 'Mail Shoulders'], SHOULDERS),
  armor('pauldrons', 'shoulders', 'plate', ['Pauldrons', 'Shoulder Plates'], SHOULDERS),

  armor('tunic', 'chest', 'cloth', ['Tunic', 'Shirt'], CHEST),
  armor('robe', 'chest', 'cloth', ['Robe', 'Vestment'], CHEST),
  armor('jerkin', 'chest', 'leather', ['Jerkin', 'Vest'], CHEST),
  armor('hauberk', 'chest', 'mail', ['Hauberk', 'Mail Shirt'], CHEST),
  armor('cuirass', 'chest', 'plate', ['Cuirass', 'Breastplate'], CHEST),

  armor('wraps', 'hands', 'cloth', ['Mittens', 'Hand Wraps'], HANDS),
  armor('gloves', 'hands', 'leather', ['Gloves', 'Grips'], HANDS),
  armor('mailGloves', 'hands', 'mail', ['Mail Gloves', 'Mail Mittens'], HANDS),
  armor('gauntlets', 'hands', 'plate', ['Gauntlets', 'Plate Gloves'], HANDS),

  armor('trousers', 'legs', 'cloth', ['Trousers', 'Leggings'], LEGS),
  armor('breeches', 'legs', 'leather', ['Breeches', 'Leg Guards'], LEGS),
  armor('chausses', 'legs', 'mail', ['Chausses', 'Mail Leggings'], LEGS),
  armor('legPlates', 'legs', 'plate', ['Leg Plates', 'Greaves'], LEGS),

  armor('shoes', 'feet', 'cloth', ['Shoes', 'Slippers'], FEET),
  armor('boots', 'feet', 'leather', ['Boots', 'Walking Boots'], FEET),
  armor('mailBoots', 'feet', 'mail', ['Mail Boots', 'Mail Shoes'], FEET),
  armor('sabatons', 'feet', 'plate', ['Sabatons', 'Plate Boots'], FEET),

  armor('cloak', 'cloak', 'cloth', ['Cloak', 'Cape'], [need('base'), may('collar'), may('clasp')]),
  armor(
    'hideCloak',
    'cloak',
    'leather',
    ['Riding Cloak', 'Travel Cloak'],
    [need('base'), may('collar'), may('clasp')],
  ),

  armor('sash', 'belt', 'cloth', ['Sash', 'Waistband'], [need('base'), may('pouch')]),
  armor('belt', 'belt', 'leather', ['Belt', 'Girdle'], [need('base'), may('buckle'), may('pouch')]),
  armor('warBelt', 'belt', 'plate', ['War Belt', 'Plated Belt'], [need('base'), may('buckle')]),

  weapon('sword', 'oneHanded', ['Sword', 'Blade'], BLADED, SWORD),
  weapon('dagger', 'oneHanded', ['Dagger', 'Knife'], BLADED, SWORD),
  weapon('axe', 'oneHanded', ['Axe', 'Hatchet'], HAFTED, HAFT),
  weapon('mace', 'oneHanded', ['Mace', 'War Mace'], HAFTED, HAFT),
  weapon('greatsword', 'twoHanded', ['Greatsword', 'Longblade'], BLADED, SWORD),
  weapon('greataxe', 'twoHanded', ['Greataxe', 'Broadaxe'], HAFTED, HAFT),
  weapon('maul', 'twoHanded', ['Maul', 'Great Hammer'], HAFTED, HAFT),
  weapon('bow', 'bow', ['Bow', 'Hunting Bow'], WOODEN, [need('limbs'), need('grip'), may('charm')]),
  weapon('staff', 'staff', ['Staff', 'Stave'], WOODEN, [
    need('shaft'),
    need('head'),
    may('foot'),
    may('charm'),
  ]),
  // Held as a staff is, with the point to the front.
  weapon('spear', 'staff', ['Spear', 'Pike'], HAFTED, [need('shaft'), need('head'), may('charm')]),

  {
    id: 'shield',
    slot: 'offHand',
    nouns: ['Shield'],
    offHandClass: 'shield',
    parts: [need('face'), may('boss'), may('rim')],
    channels: {
      primary: ['wood', 'metal'],
      secondary: ['leather'],
      metal: ['metal'],
      accent: ['cloth'],
    },
    trims: [],
  },
  {
    id: 'tome',
    slot: 'offHand',
    nouns: ['Tome', 'Book'],
    offHandClass: 'focus',
    parts: [need('cover'), may('clasp')],
    channels: {
      primary: ['leather', 'cloth'],
      secondary: ['cloth'],
      metal: ['metal'],
      accent: ['gem', 'bone'],
    },
    trims: [],
  },
  {
    id: 'orb',
    slot: 'offHand',
    nouns: ['Orb', 'Seeing Orb'],
    offHandClass: 'focus',
    parts: [need('core'), may('mount')],
    channels: { primary: ['gem', 'bone'], secondary: ['leather', 'wood'], metal: ['metal'] },
    trims: [],
  },

  {
    id: 'pack',
    slot: 'back',
    nouns: ['Pack', 'Travel Pack'],
    parts: [need('base'), may('bedroll')],
    channels: CARRIED,
    trims: [],
  },
  {
    id: 'quiver',
    slot: 'back',
    nouns: ['Quiver', 'Arrow Case'],
    parts: [need('base'), may('charm')],
    channels: CARRIED,
    trims: [],
  },
];

const TYPES_BY_ID = new Map(ITEM_TYPES.map((t) => [t.id, t]));

/** The item type of an id, or undefined. */
export function itemType(id: string): ItemType | undefined {
  return TYPES_BY_ID.get(id);
}

/** Whether a catalog has the required parts of a type for a people. */
export function canMake(catalog: PartCatalog, type: ItemType, people?: Wearer): boolean {
  if (!slotFitsPeople(type.slot, people)) return false;
  return type.parts.every((s) => !s.required || catalog.fitting(type, s.id, people).length > 0);
}

/** What is wrong with an item against the types and a catalog, in words; empty if nothing. */
export function itemProblems(item: Item, catalog: PartCatalog, people?: Wearer): string[] {
  const out: string[] = [];
  const type = itemType(item.type);
  if (item.v !== ITEM_VERSION) out.push(`unknown version ${String(item.v)}`);
  if (!type) return [...out, `unknown type ${item.type}`];
  if (item.slot !== type.slot) out.push(`slot ${item.slot}, its type's is ${type.slot}`);
  if (!slotFitsPeople(item.slot, people)) out.push(`${people?.id} cannot use ${item.slot}`);
  if (item.weaponClass !== type.weaponClass) out.push('weapon class is not its type’s');
  if (item.armorWeight !== type.armorWeight) out.push('armor weight is not its type’s');
  const filled = new Set<string>();
  const used = new Set<DyeChannel>();
  for (const id of item.parts) {
    const part = catalog.get(id);
    if (!part) {
      out.push(`part ${id} is not in the catalog`);
      continue;
    }
    if (!type.parts.some((s) => s.id === part.slot) || !part.types.includes(type.id))
      out.push(`part ${id} does not fit a ${type.id}`);
    if (part.weight && type.armorWeight && part.weight !== type.armorWeight)
      out.push(`part ${id} is ${part.weight}`);
    if (!partFitsPeople(part, people)) out.push(`part ${id} is not made for ${people?.id}`);
    if (!partGoesOn(part, item.parts)) out.push(`part ${id} does not go with the others`);
    if (filled.has(part.slot)) out.push(`two parts for ${part.slot}`);
    filled.add(part.slot);
    for (const c of part.channels) if (type.channels[c]) used.add(c);
  }
  for (const s of type.parts) if (s.required && !filled.has(s.id)) out.push(`no part for ${s.id}`);
  for (const c of DYE_CHANNELS) {
    const id = item.materials[c];
    if (id === undefined) {
      if (used.has(c)) out.push(`no material for ${c}`);
      continue;
    }
    const m = DYE_MATERIALS[id];
    if (!m) out.push(`unknown material ${id}`);
    else if (!type.channels[c]?.includes(m.kind)) out.push(`${c} may not be ${m.kind}`);
  }
  if (!(item.wear >= 0 && item.wear <= 1)) out.push('wear is outside 0..1');
  if (!TRIM_IDS.includes(item.trim)) out.push('unknown trim');
  else if (item.trim !== 'none' && !type.trims.includes(item.trim))
    out.push(`a ${type.id} cannot be ${item.trim}`);
  if (!Object.hasOwn(RARITY, item.rarity)) out.push('unknown rarity');
  if (!item.name) out.push('no name');
  if (!Number.isInteger(item.level) || item.level < 1 || item.level > MAX_ITEM_LEVEL)
    out.push('level is out of range');
  for (const s of STAT_IDS) {
    const x = item.stats[s];
    if (x !== undefined && !(Number.isFinite(x) && x >= 0)) out.push(`stat ${s} is not a number`);
  }
  return out;
}

/** The regions a piece in each slot hides in the stub; the manifest says it per part. */
const STUB_COVERS: Partial<Record<string, readonly BodyRegion[]>> = {
  hood: ['hair', 'ears'],
  hat: ['hair'],
  leatherCap: ['hair'],
  coif: ['hair', 'ears', 'neck'],
  helm: ['hair', 'ears'],
  tunic: ['torso', 'shoulders', 'upperArms'],
  robe: ['torso', 'shoulders', 'upperArms', 'forearms', 'hips', 'thighs'],
  jerkin: ['torso', 'shoulders'],
  hauberk: ['torso', 'shoulders', 'upperArms', 'hips'],
  cuirass: ['torso', 'shoulders'],
};
const STUB_COVERS_SLOT: Partial<Record<Slot, readonly BodyRegion[]>> = {
  hands: ['hands'],
  legs: ['hips', 'thighs', 'shins'],
  feet: ['feet'],
};

/**
 * A small invented catalog for tests: two parts for every part slot of every type, for all
 * peoples but on the feet, which only `stub-small` and `stub-middling` can cover.
 */
export function stubPartCatalog(): PartCatalog {
  const parts: Part[] = [];
  for (const type of ITEM_TYPES) {
    const channels = DYE_CHANNELS.filter((c) => type.channels[c]);
    for (const s of type.parts)
      for (const variant of ['a', 'b'])
        parts.push({
          id: `stub.${type.id}.${s.id}.${variant}`,
          slot: s.id,
          types: [type.id],
          ...(type.armorWeight ? { weight: type.armorWeight } : {}),
          covers:
            s.id === 'base' ? (STUB_COVERS[type.id] ?? STUB_COVERS_SLOT[type.slot] ?? []) : [],
          channels: s.required ? channels : channels.slice(-2),
          ...(type.slot === 'feet' ? { peoples: ['stub-small', 'stub-middling'] } : {}),
        });
  }
  return partCatalog(parts);
}
