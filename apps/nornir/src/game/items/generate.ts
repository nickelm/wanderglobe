/**
 * Gear from a seed (P-051): one item, or a whole outfit that belongs together.
 *
 * Every draw comes from a stream the caller names (`gearStream`), and every property of an item
 * from its own fork of it, so a new property changes none of the others and the same stream, style
 * and catalog give the same item on every machine. A change to the catalog's parts may change
 * what a stream draws, so an item is stored whole and never regenerated from its seed.
 */
import { hashString64, rng } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import { canMake, ITEM_TYPES, itemType, partGoesOn, slotFitsPeople } from './catalog';
import type { ItemType, Part, PartCatalog, Wearer } from './catalog';
import { emptyEquipment, equip } from './equipment';
import { FITTING_METALS, materialsOf } from './materials';
import type { GearStyle } from './materials';
import { itemName } from './names';
import type { NameSource } from './names';
import {
  ARMOR_WEIGHTS,
  DYE_CHANNELS,
  ITEM_VERSION,
  MAX_ITEM_LEVEL,
  RARITIES,
  RARITY,
  SLOTS,
  WEAPON_CLASSES,
} from './types';
import type {
  ArmorWeight,
  DyeChannel,
  Equipment,
  Item,
  ItemMaterials,
  OffHandClass,
  Rarity,
  Slot,
  StatBlock,
  TrimId,
  WeaponClass,
} from './types';

/** The stream of one draw: `key` names it ("chest/12", "hero/93"), once per world. */
export function gearStream(seed: WorldSeed, key: string): Rng {
  return rng(seed, 'nornir-gear').fork(key);
}

export interface ItemRequest {
  /** The draw's own stream; only its seed and path count, not how far it has run. */
  stream: Rng;
  level: number;
  /** Left out, it is drawn. */
  slot?: Slot;
  /** An item type's id; it sets the slot. */
  type?: string;
  rarity?: Rarity;
  style: GearStyle;
  /** The people it is made for; left out, it may use any part. */
  people?: Wearer;
}

/** Tuning values of the looks. */
const LOOK = {
  /** The chance that a channel takes a material outside the style's palette. */
  offPalette: 0.25,
  /** The same in an outfit, whose pieces should match. */
  offPaletteOutfit: 0.05,
  /** The chance that a trimmed item wears the style's own trim. */
  styleTrim: 0.75,
};

/** Draws an index by weight; the weights need not sum to 1 and must not all be 0. */
function weighted<T>(r: Rng, items: readonly T[], weight: (x: T) => number): T {
  let left = r.nextFloat() * items.reduce((s, x) => s + weight(x), 0);
  for (const x of items) {
    left -= weight(x);
    if (left < 0) return x;
  }
  return items[items.length - 1];
}

const clampLevel = (level: number): number =>
  Math.max(1, Math.min(MAX_ITEM_LEVEL, Math.round(level)));

/** Draws a rarity from the tiers a level allows; a level out of range counts as the nearest. */
export function rollRarity(r: Rng, level: number): Rarity {
  const at = clampLevel(level);
  return weighted(
    r,
    RARITIES.filter((x) => at >= RARITY[x].minLevel),
    (x) => RARITY[x].weight,
  );
}

/** How much of a full suit's armor a slot carries. */
const ARMOR_SHARE: Partial<Record<Slot, number>> = {
  head: 0.15,
  shoulders: 0.12,
  chest: 0.28,
  hands: 0.09,
  legs: 0.2,
  feet: 0.09,
  cloak: 0.03,
  belt: 0.04,
};
/** A full suit's armor by weight at level 1 (points). */
const SUIT_ARMOR: Readonly<Record<ArmorWeight, number>> = {
  cloth: 40,
  leather: 70,
  mail: 105,
  plate: 145,
};
/** A blow's damage by class at level 1 (points). */
const WEAPON_DAMAGE: Readonly<Record<WeaponClass, number>> = {
  oneHanded: 8,
  twoHanded: 13,
  bow: 10,
  staff: 11,
};

/** Placeholder stats: a level and rarity curve for the interface to show, not a balance. */
function placeholderStats(type: ItemType, level: number, rarity: Rarity): StatBlock {
  const grow = RARITY[rarity].power * (1 + 0.12 * (level - 1));
  const points = (x: number): number => Math.max(1, Math.round(x * grow));
  const stats: StatBlock = {};
  const share = ARMOR_SHARE[type.slot];
  if (type.armorWeight && share) stats.armor = points(SUIT_ARMOR[type.armorWeight] * share);
  if (type.weaponClass) stats.damage = points(WEAPON_DAMAGE[type.weaponClass]);
  if (type.offHandClass === 'shield') stats.block = points(6);
  if (type.offHandClass === 'focus') stats.vigor = points(4);
  if (rarity !== 'common' && type.armorWeight) stats.health = points(2);
  return stats;
}

/** The stuffs of an item: the style's signature first, the rest of its palette, seldom others. */
function drawMaterials(
  r: Rng,
  type: ItemType,
  parts: readonly Part[],
  rarity: Rarity,
  style: GearStyle,
  offPalette: number,
): ItemMaterials {
  const out: ItemMaterials = {};
  const uses = (c: DyeChannel): boolean =>
    // The name reads the primary, so it is always there.
    c === 'primary' || parts.some((p) => p.channels.includes(c));
  for (const c of DYE_CHANNELS) {
    const may = type.channels[c];
    if (!may || !uses(c)) continue;
    // A common piece carries no gem where anything else will do.
    const plain = may.filter((k) => k !== 'gem');
    const kinds = rarity === 'common' && plain.length > 0 ? plain : may;
    const d = r.fork(c);
    const kind = d.pick(kinds);
    const carries = (id: string): boolean =>
      !(c === 'primary' && kind === 'metal' && FITTING_METALS.includes(id));
    const all = materialsOf(kind).filter(carries);
    const own = style.palette[kind].filter((id) => all.includes(id));
    const pool = own.length === 0 || d.chance(offPalette) ? all : own;
    // Two channels of one stuff should tell apart where the pool allows it.
    const fresh = pool.filter((id) => !Object.values(out).includes(id));
    const from = fresh.length > 0 ? fresh : pool;
    out[c] = pool === own ? weighted(d, from, (id) => 1 / (1 + from.indexOf(id))) : d.pick(from);
  }
  return out;
}

/** The trims an item can show: the edge's channel must have a material. */
function drawTrim(r: Rng, rarity: Rarity, style: GearStyle, materials: ItemMaterials): TrimId {
  if (!r.chance(RARITY[rarity].trim)) return 'none';
  const can: TrimId[] = [];
  if (materials.secondary) can.push('stitched', 'banded');
  if (materials.metal) can.push('studded', 'filigree');
  if (materials.accent) can.push('runed');
  if (can.includes(style.trim) && r.chance(LOOK.styleTrim)) return style.trim;
  return can.length > 0 ? r.pick(can) : 'none';
}

function makeItem(
  request: ItemRequest,
  type: ItemType,
  catalog: PartCatalog,
  names: NameSource,
  offPalette: number,
): Item {
  const { stream, style, people } = request;
  const level = clampLevel(request.level);
  const rarity = request.rarity ?? rollRarity(stream.fork('rarity'), level);
  const tier = RARITY[rarity];
  const parts: Part[] = [];
  for (const s of type.parts) {
    const r = stream.fork(`part/${s.id}`);
    const have = parts.map((p) => p.id);
    const fit = catalog.fitting(type, s.id, people).filter((p) => partGoesOn(p, have));
    if (fit.length > 0 && (s.required || r.chance(tier.ornament))) parts.push(r.pick(fit));
  }
  const materials = drawMaterials(stream.fork('materials'), type, parts, rarity, style, offPalette);
  // The bias is a share of the tier's range, or it would pin the high tiers to an end of theirs.
  const share = Math.max(0, Math.min(1, stream.fork('wear').nextFloat() + style.wearBias));
  const wear = Math.round(share * tier.maxWear * 100) / 100;
  const trim = drawTrim(stream.fork('trim'), rarity, style, materials);
  const seed = `${stream.seed}:${stream.path}`;
  const id = hashString64([seed, type.id, level, rarity, style.id, people?.id ?? ''].join('|'));
  return {
    v: ITEM_VERSION,
    id: `item-${id.toString(16).padStart(16, '0')}`,
    seed,
    slot: type.slot,
    type: type.id,
    ...(type.weaponClass ? { weaponClass: type.weaponClass } : {}),
    ...(type.armorWeight ? { armorWeight: type.armorWeight } : {}),
    parts: parts.map((p) => p.id),
    materials,
    wear,
    trim,
    rarity,
    name: itemName(stream.fork('name'), { type, rarity, materials, wear, trim }, names),
    stats: placeholderStats(type, level, rarity),
    level,
  };
}

/**
 * One item. Null where the catalog has no parts for what was asked: a slot this people cannot
 * wear, a type whose assets are not there yet.
 */
export function generateItem(
  request: ItemRequest,
  catalog: PartCatalog,
  names: NameSource,
): Item | null {
  const { stream, style, people } = request;
  if (request.type !== undefined) {
    const type = itemType(request.type);
    if (!type || (request.slot && request.slot !== type.slot) || !canMake(catalog, type, people))
      return null;
    return makeItem(request, type, catalog, names, LOOK.offPalette);
  }
  const makeable = ITEM_TYPES.filter((t) => canMake(catalog, t, people));
  const slots = SLOTS.filter((s) => makeable.some((t) => t.slot === s));
  if (slots.length === 0) return null;
  const slot = request.slot ?? stream.fork('slot').pick(slots);
  const types = makeable.filter((t) => t.slot === slot);
  if (types.length === 0) return null;
  const favor = (t: ItemType): number =>
    t.armorWeight ? Math.max(1e-3, style.weights[t.armorWeight]) : 1;
  const type = weighted(stream.fork('type'), types, favor);
  return makeItem(request, type, catalog, names, LOOK.offPalette);
}

export interface OutfitRequest {
  stream: Rng;
  level: number;
  style: GearStyle;
  people?: Wearer;
  /** Drawn from the style if left out. */
  weight?: ArmorWeight;
  /** `none` for empty hands; drawn from the classes the catalog has if left out. */
  weapon?: WeaponClass | 'none';
  /** With a one-handed weapon only; `none` leaves the hand free; drawn if left out. */
  offHand?: OffHandClass | 'none';
  /** One rarity for every piece; drawn for each if left out. */
  rarity?: Rarity;
}

/** The chance that an outfit fills each slot; the slots not named are always filled. */
const OUTFIT_CHANCE: Partial<Record<Slot, number>> = {
  head: 0.75,
  shoulders: 0.6,
  cloak: 0.5,
  back: 0.35,
};

const weaponTypes = (c: WeaponClass): ItemType[] => ITEM_TYPES.filter((t) => t.weaponClass === c);
const offHandTypes = (c: OffHandClass): ItemType[] =>
  c === 'oneHanded' ? weaponTypes(c) : ITEM_TYPES.filter((t) => t.offHandClass === c);

/**
 * A whole outfit: one main weight, the style's colors, and a weapon with what belongs to it (a
 * quiver with a bow). A slot the catalog cannot fill for this people stays empty and is listed in
 * `missing`.
 */
export function generateOutfit(
  request: OutfitRequest,
  catalog: PartCatalog,
  names: NameSource,
): { equipment: Equipment; missing: Slot[] } {
  const { stream, level, style, people, rarity } = request;
  const weight =
    request.weight ??
    weighted(stream.fork('weight'), ARMOR_WEIGHTS, (w) => Math.max(1e-3, style.weights[w]));
  const makes = (types: readonly ItemType[]): boolean =>
    types.some((t) => canMake(catalog, t, people));
  const classes = WEAPON_CLASSES.filter((c) => makes(weaponTypes(c)));
  const weapon =
    request.weapon ?? stream.fork('weapon').pick(classes.length > 0 ? classes : WEAPON_CLASSES);
  const offHands = (['shield', 'focus', 'oneHanded', 'none'] as const).filter(
    (o) => o === 'none' || (slotFitsPeople('offHand', people) && makes(offHandTypes(o))),
  );
  const offHand =
    weapon !== 'oneHanded'
      ? 'none'
      : (request.offHand ??
        weighted(stream.fork('offHand'), offHands, (o) =>
          o === 'shield' ? 4 : o === 'none' ? 2 : 1,
        ));
  let equipment = emptyEquipment();
  const missing: Slot[] = [];

  const wear = (slot: Slot, wanted: readonly ItemType[]): void => {
    const r = stream.fork(`slot/${slot}`);
    const types = wanted.filter((t) => canMake(catalog, t, people));
    if (types.length === 0) {
      missing.push(slot);
      return;
    }
    const type = r.fork('type').pick(types);
    const item = makeItem(
      { stream: r, level, style, people, rarity },
      type,
      catalog,
      names,
      LOOK.offPaletteOutfit,
    );
    const put = equip(equipment, item, { slot, people, catalog });
    if (put.ok) equipment = put.equipment;
    else missing.push(slot);
  };

  for (const slot of SLOTS) {
    if (slot === 'mainHand') {
      if (weapon !== 'none') wear(slot, weaponTypes(weapon));
    } else if (slot === 'offHand') {
      if (offHand !== 'none') wear(slot, offHandTypes(offHand));
    } else if (slot === 'back' && weapon === 'bow') {
      wear(slot, [itemType('quiver')!]);
    } else if (stream.fork(`has/${slot}`).chance(OUTFIT_CHANCE[slot] ?? 1)) {
      wear(
        slot,
        slot === 'back' ? [itemType('pack')!] : nearestWeight(slot, weight, catalog, people),
      );
    }
  }
  return { equipment, missing };
}

/** The makeable types of a slot in the weight closest to the wanted one, the lighter on a tie. */
function nearestWeight(
  slot: Slot,
  weight: ArmorWeight,
  catalog: PartCatalog,
  people: Wearer | undefined,
): ItemType[] {
  const types = ITEM_TYPES.filter((t) => t.slot === slot && canMake(catalog, t, people));
  const want = ARMOR_WEIGHTS.indexOf(weight);
  const away = (t: ItemType): number => {
    const step = ARMOR_WEIGHTS.indexOf(t.armorWeight ?? 'cloth') - want;
    return Math.abs(step) + (step > 0 ? 0.5 : 0);
  };
  const best = Math.min(...types.map(away));
  return types.filter((t) => away(t) === best);
}
