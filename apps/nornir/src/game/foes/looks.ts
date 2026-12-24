/**
 * What a foe of a people looks like and carries (WP-2.161): a random member of its people from
 * the foe's own stream, with what its kind lays on it, and an outfit from the items' generator in
 * the kind's own style, with the weapon and off hand of its row (`FoeNumbers.gear`). Headless:
 * the rules read the stature for the capsule, the page draws the rest.
 *
 * A foe is told by what it does and carries, never by a skin color: a rövare is any member of any
 * people. The draug alone has a look of its own, the pallor and the worn-out gear of the dead who
 * will not lie still; it shows no wounds (the tone rules).
 */
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import { clampAppearance, randomAppearance } from '../character/appearance';
import type { Appearance } from '../character/appearance';
import type { People } from '../character/peoples';
import { deriveStyle, equip, generateItem, generateOutfit } from '../items';
import type { Equipment, Item, NameSource, PartCatalog, Slot } from '../items';
import type { FoeKind, FoeKindId } from './kinds';
import { FOES, foeVariant } from './numbers';
import type { FoeGear } from './numbers';

/** The level the foes' gear is made at: the first zone's. */
const GEAR_LEVEL = 1;

/** What a kind lays on a random member of its people; a kind left out is any member. */
const KIND_LOOKS: Partial<Record<FoeKindId, (a: Appearance, people: People) => Appearance>> = {
  // Pale and cold, and heavily built: the sagas' draug is swollen and strong.
  draug: (a, people) => ({
    ...a,
    skin: { index: people.skin.length - 1, light: a.skin.light, warm: -1 },
    proportions: { ...a.proportions, build: 0.8 },
  }),
};

/**
 * A foe's looks: a random member of `people` drawn from `stream` in sequence (the stream of the
 * foe's own looks), as its kind has it.
 */
export function foeAppearance(kind: FoeKind, people: People, stream: Rng): Appearance {
  const a = randomAppearance(stream, people);
  const look = KIND_LOOKS[kind.id];
  return look ? clampAppearance(look(a, people), people) : a;
}

/** What a kind on a people's body carries, by its row of the table; null for a bare body. */
export function foeGear(kind: FoeKind, people: People): FoeGear | null {
  return FOES.variants[foeVariant(kind.id, people.id, kind.peoples?.[0])].gear;
}

/**
 * A foe's outfit: common pieces in the kind's own style (`foes/<kind>`, a faction's colors from
 * the world's seed), with the row's weapon and off hand, as worn as the row says. A slot the
 * catalog cannot fill for the people stays empty. `stream` is the foe's own for its outfit.
 */
export function foeOutfit(
  kind: FoeKind,
  people: People,
  stream: Rng,
  seed: WorldSeed,
  catalog: PartCatalog,
  names: NameSource,
): Equipment {
  const gear = foeGear(kind, people);
  const style = deriveStyle(seed, `foes/${kind.id}`, 'faction');
  let { equipment } = generateOutfit(
    {
      stream,
      level: GEAR_LEVEL,
      style,
      people,
      weight: gear?.weight,
      weapon: gear?.weapon ?? 'none',
      offHand: gear?.offHand ?? 'none',
      rarity: 'common',
    },
    catalog,
    names,
  );
  if (!gear) return equipment;
  if (gear.type !== undefined) {
    // The kind's one weapon in place of the class's draw.
    const item = generateItem(
      {
        stream: stream.fork('weapon'),
        level: GEAR_LEVEL,
        type: gear.type,
        rarity: 'common',
        style,
        people,
      },
      catalog,
      names,
    );
    const put = item ? equip(equipment, item, { people, catalog }) : null;
    if (put?.ok) equipment = put.equipment;
  }
  const items: Partial<Record<Slot, Item>> = {};
  for (const [slot, item] of Object.entries(equipment.items) as [Slot, Item][])
    items[slot] = { ...item, wear: gear.wear };
  return { ...equipment, items };
}
