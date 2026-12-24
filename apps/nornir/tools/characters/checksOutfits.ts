/** What the clipping check dresses (P-051): whole outfits, and every two garments that touch. */
import { defaultAppearance } from '../../src/game/character/appearance';
import type { Appearance, AvailableParts } from '../../src/game/character/appearance';
import type { BodyFrame } from '../../src/game/character/peoples';
import { PEOPLES, peopleById } from '../../src/game/character/peoples';
import { emptyEquipment, ITEM_TYPES, partFitsPeople, slotFitsPeople } from '../../src/game/items';
import type { Equipment, Item, Part, PartCatalog, Slot } from '../../src/game/items';
import { dressed, gearCast } from './gearCast';

export interface Outfit {
  key: string;
  appearance: Appearance;
  equipment: Equipment;
}

/** Whole outfits of the generator on all peoples, lean, middling and heavy in turn. */
export function wholeOutfits(n: number, catalog: PartCatalog, available: AvailableParts): Outfit[] {
  return gearCast(n).map((c, i) => {
    const { appearance, equipment } = dressed(c, catalog, available);
    const proportions = { ...appearance.proportions, build: (i % 3) - 1 };
    return {
      key: `${c.key} ${c.people} ${c.frame} ${c.weight} build ${(i % 3) / 2}`,
      appearance: { ...appearance, proportions },
      equipment,
    };
  });
}

/** The slots whose garments can meet. */
const TOUCH: readonly (readonly [Slot, Slot])[] = [
  ['legs', 'chest'],
  ['legs', 'feet'],
  ['legs', 'belt'],
  ['legs', 'cloak'],
  ['chest', 'hands'],
  ['chest', 'belt'],
  ['chest', 'shoulders'],
  ['chest', 'head'],
  ['chest', 'cloak'],
  ['chest', 'feet'],
  ['belt', 'cloak'],
  ['shoulders', 'head'],
  ['shoulders', 'cloak'],
  ['head', 'cloak'],
];

/** An item of these parts alone, undyed: the checks look at shapes. */
export function plainItem(parts: readonly Part[]): Item {
  const type = ITEM_TYPES.find((t) => parts[0].types.includes(t.id))!;
  return {
    v: 1,
    id: parts.map((p) => p.id).join('+'),
    seed: 'check',
    slot: type.slot,
    type: type.id,
    ...(type.armorWeight ? { armorWeight: type.armorWeight } : {}),
    parts: parts.map((p) => p.id),
    materials: {},
    wear: 0,
    trim: 'none',
    rarity: 'common',
    name: type.id,
    stats: {},
    level: 1,
  };
}

const slotOf = (p: Part): Slot => ITEM_TYPES.find((t) => p.types.includes(t.id))!.slot;

/** Every two garments that touch, on one body each; the body turns from pair to pair. */
export function touchingPairs(
  garments: readonly Part[],
  available: AvailableParts,
  frame: BodyFrame,
  build: number,
): Outfit[] {
  const out: Outfit[] = [];
  const base = garments.filter((p) => p.slot === 'base');
  const wearers = PEOPLES.filter((p) => p.frames.includes(frame));
  for (const [a, b] of TOUCH)
    for (const p of base.filter((x) => slotOf(x) === a))
      for (const q of base.filter((x) => slotOf(x) === b)) {
        const people = wearers.find(
          (o) =>
            slotFitsPeople(a, o) &&
            slotFitsPeople(b, o) &&
            partFitsPeople(p, o) &&
            partFitsPeople(q, o),
        );
        if (!people) continue;
        const items = { [a]: plainItem([p]), [b]: plainItem([q]) };
        const appearance = defaultAppearance(people, { ...available, bodies: [{ frame }] });
        out.push({
          key: `${p.id} + ${q.id} ${frame} build ${(build + 1) / 2}`,
          appearance: {
            ...appearance,
            proportions: { ...appearance.proportions, build },
          },
          equipment: { ...emptyEquipment(), items },
        });
      }
  return out;
}

export const peopleOf = (o: Outfit) => peopleById(o.appearance.people)!;
