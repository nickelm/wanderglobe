/**
 * Reading stored gear back (P-051), in the manner of the save's `game` field
 * (`save/gameState.ts`): never throws; what cannot be read is left out or set to its default with
 * a note in words.
 *
 * Part ids are kept as they are: whether an asset still exists is the catalog's to say
 * (`itemProblems`), not the save's.
 */
import { isWeapon, WEAPONS } from '../rules';
import { itemType } from './catalog';
import { emptyEquipment, equip } from './equipment';
import { DYE_MATERIALS } from './materials';
import {
  DYE_CHANNELS,
  EQUIPMENT_VERSION,
  ITEM_VERSION,
  MAX_ITEM_LEVEL,
  RARITIES,
  SLOTS,
  STAT_IDS,
  TRIM_IDS,
} from './types';
import type { Equipment, Item, ItemMaterials, StatBlock } from './types';

const isObject = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);
const finite = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const text = (x: unknown): x is string => typeof x === 'string' && x.length > 0;
const oneOf = <T extends string>(list: readonly T[], x: unknown): T | undefined =>
  list.find((y) => y === x);

/** A read item, or null with the reason in the notes. */
export interface ItemRead {
  item: Item | null;
  notes: string[];
}

/** Reads a stored item. Its slot, weapon class and weight are its type's, whatever was stored. */
export function readItem(raw: unknown): ItemRead {
  const notes: string[] = [];
  const lost = (why: string): ItemRead => ({ item: null, notes: [...notes, why] });
  if (!isObject(raw)) return lost('an item was unreadable');
  const called = text(raw.name) ? `“${raw.name}”` : 'an item';
  if (raw.v !== ITEM_VERSION)
    return lost(
      finite(raw.v) ? `${called} is of another version (${raw.v})` : `${called} had no version`,
    );
  if (!text(raw.id)) return lost(`${called} had no id`);
  const type = text(raw.type) ? itemType(raw.type) : undefined;
  if (!type) return lost(`${called} is of a kind this build does not know`);

  const parts = Array.isArray(raw.parts) ? raw.parts.filter(text) : [];
  if (!Array.isArray(raw.parts) || parts.length !== raw.parts.length)
    notes.push(`${called} had unreadable parts`);
  const materials: ItemMaterials = {};
  const storedMaterials = isObject(raw.materials) ? raw.materials : {};
  if (!isObject(raw.materials)) notes.push(`${called} had unreadable materials`);
  for (const c of DYE_CHANNELS) {
    const id = storedMaterials[c];
    if (id === undefined) continue;
    if (text(id) && Object.hasOwn(DYE_MATERIALS, id)) materials[c] = id;
    else notes.push(`${called} had an unknown material`);
  }
  const rarity = oneOf(RARITIES, raw.rarity);
  if (!rarity) notes.push(`${called} had no known rarity; read as common`);
  const stats: StatBlock = {};
  const storedStats = isObject(raw.stats) ? raw.stats : {};
  for (const s of STAT_IDS) {
    const x = storedStats[s];
    if (finite(x)) stats[s] = Math.max(0, x);
  }
  if (!isObject(raw.stats) || STAT_IDS.some((s) => storedStats[s] !== undefined && !(s in stats)))
    notes.push(`${called} had unreadable stats`);
  const trim = oneOf(TRIM_IDS, raw.trim);
  if (!trim) notes.push(`${called} had no known trim; read as plain`);
  if (!finite(raw.wear)) notes.push(`${called} had no wear; read as new`);
  const speeds = isWeapon(type.id) ? WEAPONS[type.id].speeds : null;
  if (!text(raw.name)) notes.push(`an item had no name; read as “${type.nouns[0]}”`);
  if (!finite(raw.level)) notes.push(`${called} had no level; read as level 1`);
  return {
    item: {
      v: ITEM_VERSION,
      id: raw.id,
      seed: text(raw.seed) ? raw.seed : '',
      slot: type.slot,
      type: type.id,
      ...(type.weaponClass ? { weaponClass: type.weaponClass } : {}),
      ...(type.armorWeight ? { armorWeight: type.armorWeight } : {}),
      parts,
      materials,
      wear: finite(raw.wear) ? Math.max(0, Math.min(1, raw.wear)) : 0,
      trim: trim ?? 'none',
      rarity: rarity ?? 'common',
      name: text(raw.name) ? raw.name : type.nouns[0],
      stats,
      level: finite(raw.level) ? Math.max(1, Math.min(MAX_ITEM_LEVEL, Math.round(raw.level))) : 1,
      // One made before weapons had speeds of their own has its type's.
      ...(speeds && finite(raw.speed)
        ? { speed: Math.max(speeds[0], Math.min(speeds[1], raw.speed)) }
        : {}),
    },
    notes,
  };
}

/** Read equipment, and the items that could be read but not worn where they were stored. */
export interface EquipmentRead {
  equipment: Equipment;
  loose: Item[];
  notes: string[];
}

/**
 * Reads stored equipment. Each piece goes on by the rules of `equip`; one that breaks them (a
 * shield beside a bow, a boot on the head) or lies in a slot this build does not have is handed
 * back in `loose`, so no readable item is lost.
 */
export function readEquipment(raw: unknown): EquipmentRead {
  const notes: string[] = [];
  const loose: Item[] = [];
  let equipment = emptyEquipment();
  if (raw === undefined || raw === null) return { equipment, loose, notes };
  if (!isObject(raw) || !isObject(raw.items)) {
    notes.push('the equipment was unreadable; nothing is worn');
    return { equipment, loose, notes };
  }
  if (raw.v !== EQUIPMENT_VERSION) {
    notes.push('the equipment is of another version; nothing is worn');
    return { equipment, loose, notes };
  }
  for (const slot of SLOTS) {
    const stored = raw.items[slot];
    if (stored === undefined) continue;
    const read = readItem(stored);
    notes.push(...read.notes);
    if (!read.item) continue;
    const put = equip(equipment, read.item, { slot });
    // The main hand is read before the off hand, so what pushes it out is the piece at fault.
    if (put.ok && put.displaced.length === 0) equipment = put.equipment;
    else {
      loose.push(read.item);
      notes.push(`“${read.item.name}” could not be worn where it was stored`);
    }
  }
  for (const [slot, stored] of Object.entries(raw.items)) {
    if (oneOf(SLOTS, slot)) continue;
    const read = readItem(stored);
    notes.push(...read.notes);
    if (!read.item) continue;
    loose.push(read.item);
    notes.push(`“${read.item.name}” was stored in a slot this build does not have`);
  }
  return { equipment: { ...equipment, drawn: raw.drawn === true }, loose, notes };
}
