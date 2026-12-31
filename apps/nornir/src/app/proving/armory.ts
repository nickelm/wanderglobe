/**
 * Arms the starting sets do not have, for trying every weapon class on the proving ground
 * (P-051): the panel's _Weapon_ button goes on to them after the starting ones, and
 * `?weapon=maul` begins with one. Two names with a dot between them are a weapon in each hand,
 * the right one's first: `?weapon=sword.dagger`, and so any two of one hand's. Made by the item
 * generator, the same ones every time.
 */
import { rng } from '@nickelm/wanderglobe/core';
import { peopleById } from '../../game/character/peoples';
import type { People } from '../../game/character/peoples';
import type { PlayerCharacter } from '../../game/character/player';
import {
  deriveStyle,
  equip,
  generateItem,
  itemType,
  NOTHING,
  phonemeNameSource,
  startingArms,
} from '../../game/items';
import type { Item, PartCatalog } from '../../game/items';
import { changed } from '../character/wardrobe';

/** Item types in the main hand, or in the other one beside a sword, or in each hand. */
export const ARMORY = [
  'dagger',
  'mace',
  'greatsword',
  'greataxe',
  'maul',
  'orb',
  'tome',
  'sword.dagger',
  'mace.axe',
  'mace.shield',
  'spear',
] as const;
const SEED = 1983;

/** Whether an address names something of the armory: one of the round's, or any two weapons. */
export const inArmory = (what: string): boolean =>
  (ARMORY as readonly string[]).includes(what) || pairOf(what) !== null;

/** The two types of a weapon in each hand, or null. */
function pairOf(what: string): [string, string] | null {
  const [main, off, ...more] = what.split('.');
  const single = (t: string | undefined) => !!t && itemType(t)?.weaponClass === 'oneHanded';
  return single(main) && single(off) && more.length === 0 ? [main, off] : null;
}

/** An item of a type from the item generator, the same one for the same `path`. */
export const madeItem = (
  type: string,
  path: string,
  catalog: PartCatalog,
  people: People,
  level: number,
): Item | null =>
  generateItem(
    {
      stream: rng(SEED, 'nornir-proving').fork(path),
      style: deriveStyle(SEED, 'proving'),
      level,
      type,
      people,
    },
    catalog,
    phonemeNameSource(SEED, 'proving'),
  );

/** The character with `what` in its hands; null where its people cannot hold it. */
export function armedWith(
  c: PlayerCharacter,
  what: string,
  catalog: PartCatalog,
): PlayerCharacter | null {
  const people = peopleById(c.appearance.people)!;
  if (what === NOTHING || startingArms(people).some((a) => a.id === what))
    return changed(c, { weapon: what });
  if (!inArmory(what)) return null;
  const make = (type: string, path: string) => madeItem(type, path, catalog, people, 10);
  const pair = pairOf(what) ?? (what === 'mace.shield' ? ['mace', 'shield'] : null);
  if (pair) {
    const [main, off] = pair.map((type, i) => make(type, `${what}/${i}`));
    // Over a sword first, so that a quiver goes with its bow.
    const held = main && equip(changed(c, { weapon: 'sword' }).equipment, main, { people });
    const both = held?.ok && off && equip(held.equipment, off, { slot: 'offHand', people });
    return both && both.ok ? { ...c, equipment: both.equipment } : null;
  }
  const item = make(what, what);
  if (!item) return null;
  const base = item.weaponClass ? c : changed(c, { weapon: 'sword' });
  const on = equip(base.equipment, item, { people });
  return on.ok ? { ...base, equipment: on.equipment } : null;
}

/** What comes after `now` in the round of all arms, and the character with it. */
export function nextArms(
  c: PlayerCharacter,
  now: string,
  catalog: PartCatalog,
): { id: string; character: PlayerCharacter } {
  const people = peopleById(c.appearance.people)!;
  const all = [...startingArms(people).map((a) => a.id), ...ARMORY, NOTHING];
  const at = Math.max(0, all.indexOf(now));
  for (let i = 1; i <= all.length; i++) {
    const id = all[(at + i) % all.length];
    const character = armedWith(c, id, catalog);
    if (character) return { id, character };
  }
  return { id: now, character: c };
}
