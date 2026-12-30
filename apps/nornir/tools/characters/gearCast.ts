/**
 * The dressed people the gear sheets draw and the checks measure (P-051): whole outfits from the
 * generator, spread over peoples, bodies, armor weights, weapons and rarities, in the styles of
 * three made-up cultures and a faction. The same at every run.
 */
import { rng } from '@nickelm/wanderglobe/core';
import { randomAppearance } from '../../src/game/character/appearance';
import type { Appearance, AvailableParts } from '../../src/game/character/appearance';
import { peopleById } from '../../src/game/character/peoples';
import type { BodyFrame } from '../../src/game/character/peoples';
import {
  ARMOR_WEIGHTS,
  deriveStyle,
  generateOutfit,
  phonemeNameSource,
  RARITIES,
} from '../../src/game/items';
import type {
  ArmorWeight,
  Equipment,
  GearStyle,
  OffHandClass,
  PartCatalog,
  Rarity,
  WeaponClass,
} from '../../src/game/items';

export const GEAR_SEED = 1983;

export const STYLES: readonly GearStyle[] = [
  deriveStyle(GEAR_SEED, 'culture-1'),
  deriveStyle(GEAR_SEED, 'culture-2'),
  deriveStyle(GEAR_SEED, 'culture-3'),
  deriveStyle(GEAR_SEED, 'faction-1', 'faction'),
];

export interface GearCast {
  key: string;
  people: string;
  frame: BodyFrame;
  style: number;
  weight: ArmorWeight;
  weapon: WeaponClass | 'none';
  offHand: OffHandClass | 'none';
  rarity?: Rarity;
  level: number;
}

const PEOPLE = ['human', 'dvarg', 'alv', 'vatte', 'firbolg', 'troll'] as const;
const ARMS: readonly (readonly [WeaponClass, OffHandClass | 'none'])[] = [
  ['oneHanded', 'shield'],
  ['twoHanded', 'none'],
  ['bow', 'none'],
  ['oneHanded', 'focus'],
  ['staff', 'none'],
  ['oneHanded', 'oneHanded'],
  ['oneHanded', 'none'],
];

/** `n` outfits of mixed kind; every one named by its place in the list. */
export function gearCast(n: number, styles = STYLES.length): GearCast[] {
  return Array.from({ length: n }, (_, i): GearCast => {
    const people = PEOPLE[(i + Math.floor(i / 6)) % PEOPLE.length];
    const [weapon, offHand] = ARMS[(i * 3) % ARMS.length];
    return {
      key: `gear/${i}`,
      people,
      frame: people !== 'troll' && (i >> 1) % 2 ? 'feminine' : 'masculine',
      style: Math.floor((i * styles) / n),
      weight: ARMOR_WEIGHTS[i % 4],
      weapon,
      offHand,
      rarity: RARITIES[Math.floor(i / 4) % 5],
      level: 3 + Math.floor(((i * 17) % 60) / 2),
    };
  });
}

export function dressed(
  c: GearCast,
  catalog: PartCatalog,
  available: AvailableParts,
): { appearance: Appearance; equipment: Equipment } {
  const people = peopleById(c.people)!;
  const appearance = randomAppearance(rng(GEAR_SEED, `look/${c.key}`), people, {
    ...available,
    bodies: [{ frame: c.frame }],
  });
  const style = STYLES[c.style];
  const { equipment } = generateOutfit(
    {
      stream: rng(GEAR_SEED, `outfit/${c.key}`),
      level: c.level,
      style,
      people,
      weight: c.weight,
      weapon: c.weapon,
      offHand: c.offHand,
      ...(c.rarity ? { rarity: c.rarity } : {}),
    },
    catalog,
    phonemeNameSource(GEAR_SEED, style.id),
  );
  return { appearance, equipment };
}
