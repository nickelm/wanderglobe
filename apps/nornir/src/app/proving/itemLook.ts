/** How an item looks in a slot or on a card (P-084): its icon by its type, its color by its rarity, its facts. */
import { itemType, takesBothHands } from '../../game/items';
import type { Item, Rarity, Slot } from '../../game/items';
import { isWeapon, WEAPONS } from '../../game/rules';
import type { IconId } from '../interface/icons';
import type { SlotLook } from '../interface/slot';

export const SLOT_NAMES: Readonly<Record<Slot, string>> = {
  head: 'Head',
  shoulders: 'Shoulders',
  chest: 'Chest',
  hands: 'Hands',
  legs: 'Legs',
  feet: 'Feet',
  cloak: 'Back',
  mainHand: 'Main hand',
  offHand: 'Off hand',
  back: 'Pack',
  belt: 'Belt',
};

export const SLOT_ICONS: Readonly<Record<Slot, IconId>> = {
  head: 'helm',
  shoulders: 'shoulders',
  chest: 'armor',
  hands: 'glove',
  legs: 'legs',
  feet: 'boot',
  cloak: 'cloak',
  mainHand: 'sword',
  offHand: 'shield',
  back: 'bag',
  belt: 'belt',
};
const TYPE_ICONS: Readonly<Record<string, IconId>> = {
  dagger: 'dagger',
  axe: 'axe',
  greataxe: 'axe',
  mace: 'mace',
  maul: 'mace',
  bow: 'bow',
  staff: 'staff',
  spear: 'spear',
  tome: 'book',
  orb: 'ring',
  quiver: 'quiver',
};
const TILES: Readonly<Record<Rarity, SlotLook['tile']>> = {
  common: 'plain',
  uncommon: 'green',
  rare: 'blue',
  epic: 'violet',
  legendary: 'gold',
};

export const itemLook = (item: Item): SlotLook => ({
  icon: TYPE_ICONS[item.type] ?? SLOT_ICONS[item.slot],
  tile: TILES[item.rarity],
  aim: 'none',
});

/** What it is, in a word: `Greatsword`, `Hauberk`. */
export const kindOf = (item: Item): string => itemType(item.type)?.nouns[0] ?? item.type;

/** What of it counts in the rules; its other figures are placeholders and are left out. */
export function itemFacts({ type, weaponClass, armorWeight, stats, speed }: Item): string[] {
  return [
    ...(armorWeight ? [`${armorWeight[0].toUpperCase()}${armorWeight.slice(1)}`] : []),
    ...(isWeapon(type) ? [`Speed ${(speed ?? WEAPONS[type].speed).toFixed(1)} s`] : []),
    ...(takesBothHands(weaponClass) ? ['Both hands'] : []),
    ...(stats.health ? [`${stats.health} health`] : []),
    ...(stats.swiftness ? [`Swings ${stats.swiftness}% faster`] : []),
  ];
}
