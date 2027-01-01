/**
 * What a character wears and holds, and the rules of putting it on (P-051).
 *
 * `equip` and `unequip` return a new `Equipment` and what came off, or a refusal with its reason;
 * they never change the one they are given. A two-handed weapon, a bow and a staff take both
 * hands: they push out what the off hand holds, and an off-hand piece pushes them out. A second
 * one-handed weapon goes in the off hand only beside a one-handed main weapon.
 */
import { isWeapon, WEAPONS } from '../rules';
import type { WeaponTypeId } from '../rules';
import { itemType, partFitsPeople, slotFitsPeople } from './catalog';
import type { ItemType, PartCatalog, Wearer } from './catalog';
import { BODY_REGIONS, EQUIPMENT_VERSION, SLOTS } from './types';
import type { BodyRegion, Equipment, Item, OffHandClass, Slot, WeaponClass } from './types';

/** Nothing worn, nothing held, hands at the sides. */
export function emptyEquipment(): Equipment {
  return { v: EQUIPMENT_VERSION, items: {}, drawn: false };
}

export type EquipRefusal =
  /** The item's type is not one this build knows. */
  | 'unknown-type'
  /** It is not made for that slot. */
  | 'wrong-slot'
  /** It is a weapon of both hands and cannot go in the off hand. */
  | 'needs-both-hands'
  /** A second weapon needs a one-handed weapon in the main hand first. */
  | 'needs-main-weapon'
  /** The slot or a part of it does not fit this people. */
  | 'people'
  /** This very item is already worn. */
  | 'already-worn'
  /** There is nothing in that slot (`unequip`). */
  | 'empty';

/** The refusals in words, for the interface. */
export const REFUSAL_TEXT: Readonly<Record<EquipRefusal, string>> = {
  'unknown-type': 'Nobody knows how to use this.',
  'wrong-slot': 'It does not go there.',
  'needs-both-hands': 'It takes both hands.',
  'needs-main-weapon': 'Hold a one-handed weapon in the main hand first.',
  people: 'It is not made for your people.',
  'already-worn': 'It is already worn.',
  empty: 'There is nothing to take off.',
};

export type EquipResult =
  { ok: true; equipment: Equipment; displaced: Item[] } | { ok: false; reason: EquipRefusal };

export interface EquipOptions {
  /** Where to put it; its type's own slot if left out. */
  slot?: Slot;
  /** The wearer's people: its slots are checked, and its parts where a catalog is given. */
  people?: Wearer;
  catalog?: PartCatalog;
}

/** Whether a weapon class takes both hands. */
export function takesBothHands(c: WeaponClass | undefined): boolean {
  return c === 'twoHanded' || c === 'bow' || c === 'staff';
}

/** What a type is in the off hand, or null if it cannot go there. */
function offHandClassOf(type: ItemType | undefined): OffHandClass | null {
  return type?.offHandClass ?? (type?.weaponClass === 'oneHanded' ? 'oneHanded' : null);
}

const refuse = (reason: EquipRefusal): EquipResult => ({ ok: false, reason });

/**
 * Puts an item on. A part the catalog does not know (an asset renamed since the item was made)
 * restricts nobody.
 */
export function equip(equipment: Equipment, item: Item, options: EquipOptions = {}): EquipResult {
  const type = itemType(item.type);
  if (!type) return refuse('unknown-type');
  const slot = options.slot ?? type.slot;
  if (slot !== type.slot) {
    if (slot !== 'offHand' || !type.weaponClass) return refuse('wrong-slot');
    if (takesBothHands(type.weaponClass)) return refuse('needs-both-hands');
  }
  if (SLOTS.some((s) => equipment.items[s]?.id === item.id)) return refuse('already-worn');
  if (!slotFitsPeople(slot, options.people)) return refuse('people');
  if (options.catalog && options.people)
    for (const id of item.parts) {
      const part = options.catalog.get(id);
      if (part && !partFitsPeople(part, options.people)) return refuse('people');
    }
  const main = equipment.items.mainHand;
  if (slot === 'offHand' && type.weaponClass && main?.weaponClass !== 'oneHanded')
    return refuse('needs-main-weapon');

  const items = { ...equipment.items };
  const displaced: Item[] = [];
  const clear = (s: Slot): void => {
    const old = items[s];
    if (old) displaced.push(old);
    delete items[s];
  };
  clear(slot);
  if (slot === 'mainHand' && takesBothHands(type.weaponClass)) clear('offHand');
  if (slot === 'offHand' && takesBothHands(main?.weaponClass)) clear('mainHand');
  items[slot] = item;
  return { ok: true, equipment: { ...equipment, items }, displaced };
}

/** Takes a slot's item off. A second weapon left in the off hand moves to the main hand. */
export function unequip(equipment: Equipment, slot: Slot): EquipResult {
  const old = equipment.items[slot];
  if (!old) return refuse('empty');
  const items = { ...equipment.items };
  delete items[slot];
  if (slot === 'mainHand' && items.offHand?.weaponClass === 'oneHanded') {
    items.mainHand = items.offHand;
    delete items.offHand;
  }
  return { ok: true, equipment: { ...equipment, items }, displaced: [old] };
}

/** The same gear with the weapons out or put away. */
export function setDrawn(equipment: Equipment, drawn: boolean): Equipment {
  return equipment.drawn === drawn ? equipment : { ...equipment, drawn };
}

/** The body regions the worn parts hide: the character's mesh is built without them. */
export function coveredRegions(equipment: Equipment, catalog: PartCatalog): Set<BodyRegion> {
  const hidden = new Set<BodyRegion>();
  for (const slot of SLOTS)
    for (const id of equipment.items[slot]?.parts ?? [])
      for (const region of catalog.get(id)?.covers ?? []) hidden.add(region);
  // In the body's own order, so equal gear gives equal lists.
  return new Set(BODY_REGIONS.filter((r) => hidden.has(r)));
}

/** The places on the rig a held or carried item hangs from. */
export const SOCKETS = ['hand_r', 'hand_l', 'back', 'back_low', 'hip_l', 'hip_r'] as const;
export type Socket = (typeof SOCKETS)[number];

/** Where a held piece sits when it is out and when it is put away. */
export interface SocketPair {
  drawn: Socket;
  sheathed: Socket;
}

/** Sockets of the main hand by weapon class: a bow is held in the left hand, drawn by the right. */
export const MAIN_HAND_SOCKETS: Readonly<Record<WeaponClass, SocketPair>> = {
  oneHanded: { drawn: 'hand_r', sheathed: 'hip_l' },
  twoHanded: { drawn: 'hand_r', sheathed: 'back' },
  bow: { drawn: 'hand_l', sheathed: 'back' },
  staff: { drawn: 'hand_r', sheathed: 'back' },
};

/** Sockets of the off hand by class. */
export const OFF_HAND_SOCKETS: Readonly<Record<OffHandClass, SocketPair>> = {
  shield: { drawn: 'hand_l', sheathed: 'back' },
  focus: { drawn: 'hand_l', sheathed: 'hip_r' },
  oneHanded: { drawn: 'hand_l', sheathed: 'hip_r' },
};

/** Packs and quivers hang low, clear of what is sheathed on the back. */
export const BACK_SOCKET: Socket = 'back_low';

/** The items that hang from sockets rather than being worn as skin, with their sockets now. */
export function socketedItems(equipment: Equipment): { slot: Slot; item: Item; socket: Socket }[] {
  const out: { slot: Slot; item: Item; socket: Socket }[] = [];
  const at = equipment.drawn ? 'drawn' : 'sheathed';
  const { mainHand, offHand, back } = equipment.items;
  if (mainHand?.weaponClass)
    out.push({
      slot: 'mainHand',
      item: mainHand,
      socket: MAIN_HAND_SOCKETS[mainHand.weaponClass][at],
    });
  const off = offHand && offHandClassOf(itemType(offHand.type));
  if (offHand && off)
    out.push({ slot: 'offHand', item: offHand, socket: OFF_HAND_SOCKETS[off][at] });
  if (back) out.push({ slot: 'back', item: back, socket: BACK_SOCKET });
  return out;
}

/**
 * The weapons in the hands, the main one's first, by the ids that the rules of swing and blow know
 * them by (`../rules`): none, one, or one in each. A shield, a tome and an orb are no weapons, and a
 * sheathed weapon counts, for whoever strikes draws it.
 */
export function heldWeapons(equipment: Equipment): WeaponTypeId[] {
  const { mainHand, offHand } = equipment.items;
  return [mainHand, offHand].flatMap((i) => (i && isWeapon(i.type) ? [i.type] : []));
}

/** How fast the very weapons in the hands are (s), in the order of `heldWeapons`. */
export function heldSpeeds(equipment: Equipment): number[] {
  const { mainHand, offHand } = equipment.items;
  return [mainHand, offHand].flatMap((i) =>
    i && isWeapon(i.type) ? [i.speed ?? WEAPONS[i.type].speed] : [],
  );
}

/** What all that is worn and held takes off a swing (a fraction); the rules cap it. */
export const gearSwiftness = (equipment: Equipment): number =>
  Object.values(equipment.items).reduce((s, i) => s + (i?.stats.swiftness ?? 0), 0) / 100;

/** The health that what one wears adds (points), before the most that a level allows. */
export const gearHealth = (equipment: Equipment): number =>
  Object.values(equipment.items).reduce((s, i) => s + (i?.stats.health ?? 0), 0);

/** The weapon class that animates the body; `unarmed` with empty hands or a sheathed weapon. */
export type ActiveWeapon = WeaponClass | 'unarmed';

export function activeWeapon(equipment: Equipment): ActiveWeapon {
  return equipment.drawn ? (equipment.items.mainHand?.weaponClass ?? 'unarmed') : 'unarmed';
}

/** What the off hand holds out, for blocks, casts and second swings; null if nothing or sheathed. */
export function activeOffHand(equipment: Equipment): OffHandClass | null {
  const off = equipment.items.offHand;
  return equipment.drawn && off ? offHandClassOf(itemType(off.type)) : null;
}
