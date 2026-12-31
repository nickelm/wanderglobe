/**
 * What a character carries (P-084, WP-2.264): what it wears, and what lies in its bag. An item goes from
 * one to the other and back; nothing is lost on the way. Pure functions.
 */
import { equip, unequip } from './equipment';
import type { EquipOptions, EquipRefusal } from './equipment';
import { SLOTS } from './types';
import type { Equipment, Item, Slot } from './types';

export interface Carried {
  readonly equipment: Equipment;
  readonly bag: readonly Item[];
}
export type CarryResult = { ok: true; carried: Carried } | { ok: false; reason: EquipRefusal };

/** Where an item is worn or held, null for one that is not. */
export const wornAt = ({ items }: Equipment, id: string): Slot | null =>
  SLOTS.find((s) => items[s]?.id === id) ?? null;

export const carriedItem = ({ equipment, bag }: Carried, id: string): Item | null =>
  bag.find((i) => i.id === id) ?? equipment.items[wornAt(equipment, id)!] ?? null;

/** Puts on an item of the bag, or takes it in hand; what was in its way goes into the bag. */
export function putOn(c: Carried, id: string, options: EquipOptions = {}): CarryResult {
  if (wornAt(c.equipment, id)) return { ok: false, reason: 'already-worn' };
  const item = c.bag.find((i) => i.id === id);
  if (!item) return { ok: false, reason: 'empty' };
  const on = equip(c.equipment, item, options);
  if (!on.ok) return on;
  const rest = c.bag.filter((i) => i !== item);
  return { ok: true, carried: { equipment: on.equipment, bag: [...rest, ...on.displaced] } };
}

/** Takes off what is worn, into the bag. */
export function takeOff(c: Carried, id: string): CarryResult {
  const slot = wornAt(c.equipment, id);
  if (!slot) return { ok: false, reason: 'empty' };
  const off = unequip(c.equipment, slot);
  if (!off.ok) return off;
  return { ok: true, carried: { equipment: off.equipment, bag: [...c.bag, ...off.displaced] } };
}
