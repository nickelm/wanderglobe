/**
 * Arms the starting sets do not have, for trying every weapon class on the proving ground
 * (P-051): the panel's _Weapon_ button goes on to them after the starting ones, and
 * `?weapon=maul` begins with one. Made by the item generator, the same ones every time.
 */
import { rng } from '@nickelm/wanderglobe/core';
import { peopleById } from '../../game/character/peoples';
import type { PlayerCharacter } from '../../game/character/player';
import {
  deriveStyle,
  equip,
  generateItem,
  NOTHING,
  phonemeNameSource,
  startingArms,
} from '../../game/items';
import type { PartCatalog } from '../../game/items';
import { changed } from '../character/wardrobe';

/** Item types in the main hand, or in the other one beside a sword. */
export const ARMORY = ['greatsword', 'greataxe', 'maul', 'orb', 'tome'] as const;
const SEED = 1983;

/** The character with `what` in its hands; null where its people cannot hold it. */
export function armedWith(
  c: PlayerCharacter,
  what: string,
  catalog: PartCatalog,
): PlayerCharacter | null {
  const people = peopleById(c.appearance.people)!;
  if (what === NOTHING || startingArms(people).some((a) => a.id === what))
    return changed(c, { weapon: what });
  if (!(ARMORY as readonly string[]).includes(what)) return null;
  const type = what;
  const item = generateItem(
    {
      stream: rng(SEED, 'nornir-proving').fork(what),
      style: deriveStyle(SEED, 'proving'),
      level: 20,
      type,
      people,
    },
    catalog,
    phonemeNameSource(SEED, 'proving'),
  );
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
