/**
 * The gear among what one finds (WP-3.39, D-1610): made by the item generator for who finds it, of a
 * weapon and a weight that one may use. Three foes of a first evening surely leave a piece, once to each
 * hero: a cloak, a weapon like the one in its hand, and something for its chest (`SURE`).
 */
import type { Rng } from '@nickelm/wanderglobe/core';
import { CLASSES, heaviestAt, WEAPON_LINE } from '../classes';
import type { Build, LineId } from '../classes';
import type { People } from '../character/peoples';
import { ARMOR_WEIGHTS, generateItem, ITEM_TYPES } from '../items';
import type {
  Equipment,
  GearStyle,
  Item,
  ItemType,
  NameSource,
  PartCatalog,
  Rarity,
} from '../items';
import { isWeapon } from '../rules';
import type { WeaponTypeId } from '../rules';

/** Who finds it. */
export interface Finder {
  of: Build;
  people: People;
  wears: Equipment;
}

/** What the generator works from: the parts there are, and the land's own style and names. */
export interface Makers {
  catalog: PartCatalog;
  style: GearStyle;
  names: NameSource;
}

/** The sure finds, each once to a hero. */
export const SURE = {
  cloak: { slots: ['cloak', 'head'], rarity: 'uncommon' },
  arms: { slots: ['mainHand'], rarity: 'uncommon' },
  chest: { slots: ['chest'], rarity: 'rare' },
} as const satisfies Record<string, { slots: readonly Slotted[]; rarity: Rarity }>;
export type SureId = keyof typeof SURE;

const WORN = ['head', 'shoulders', 'chest', 'hands', 'legs', 'feet', 'cloak', 'belt'] as const;
type Slotted = (typeof WORN)[number] | 'mainHand' | 'offHand';

function shuffled<T>(all: readonly T[], r: Rng): T[] {
  const out = [...all];
  for (let i = out.length - 1; i > 0; i--) {
    const k = r.int(i + 1);
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
}

/** The types of a slot that one may use, best first: the heaviest weight it may wear, or a like weapon. */
function usable(slot: Slotted, { of, wears }: Finder, r: Rng): readonly ItemType[] {
  const types = ITEM_TYPES.filter((t) => t.slot === slot);
  const { lines, damage } = CLASSES[of.class];
  if (slot === 'mainHand') {
    const held = wears.items.mainHand?.type;
    const like = types.filter((t) => t.id === held);
    if (like.length) return like;
    const has: readonly (LineId | null)[] = lines;
    const weapons = types.filter((t) => isWeapon(t.id));
    const trained = weapons.filter((t) => has.includes(WEAPON_LINE[t.id as WeaponTypeId]));
    // A caster trains no weapon and has its staff.
    return shuffled(trained.length ? trained : weapons.filter((t) => t.id in damage.with), r);
  }
  if (slot === 'offHand')
    return types.filter(
      (t) => t.id === 'shield' && (lines as readonly LineId[]).includes('shield'),
    );
  // A cloak is for everybody; a hide one is what a hunter wears.
  const most = slot === 'cloak' ? 1 : ARMOR_WEIGHTS.indexOf(heaviestAt(of));
  const weight = (t: ItemType) => ARMOR_WEIGHTS.indexOf(t.armorWeight ?? 'cloth');
  return shuffled(
    types.filter((t) => weight(t) <= most),
    r,
  ).sort((a, b) => weight(b) - weight(a));
}

/** A piece for one of these slots, the first of them that its finder's body takes. */
function made(
  slots: readonly Slotted[],
  level: number,
  stream: Rng,
  finder: Finder,
  { catalog, style, names }: Makers,
  rarity?: Rarity,
): Item | null {
  for (const slot of slots)
    for (const type of usable(slot, finder, stream.fork(`type/${slot}`))) {
      const item = generateItem(
        {
          stream,
          level,
          type: type.id,
          style,
          people: finder.people,
          ...(rarity ? { rarity } : {}),
        },
        catalog,
        names,
      );
      if (item) return item;
    }
  return null;
}

/** A piece of a foe's level, of any kind its finder can use. */
export const someGear = (level: number, stream: Rng, finder: Finder, makers: Makers): Item | null =>
  made(
    shuffled([...WORN, 'mainHand', 'offHand'], stream.fork('slots')),
    level,
    stream,
    finder,
    makers,
  );

export const sureGear = (
  what: SureId,
  level: number,
  stream: Rng,
  finder: Finder,
  makers: Makers,
): Item | null => made(SURE[what].slots, level, stream, finder, makers, SURE[what].rarity);
