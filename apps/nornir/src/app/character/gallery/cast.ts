/**
 * Who stands in the gallery and what they wear (P-051), from a few words in the page's address:
 * the same words, the same people. Everything on offer is read from the peoples' table, the
 * starting sets, the item types and the asset catalog. Headless.
 */
import { rng } from '@nickelm/wanderglobe/core';
import {
  clampAppearance,
  defaultAppearance,
  randomAppearance,
  typicalLook,
} from '../../../game/character/appearance';
import type { Appearance, AvailableParts } from '../../../game/character/appearance';
import type { AnimOffHand } from '../../../game/animation';
import { BODY_FRAMES, peopleById, peopleIdNow, PEOPLES } from '../../../game/character/peoples';
import type { BodyFrame, People } from '../../../game/character/peoples';
import { shapeById, SHAPES } from '../../../game/character/shapes';
import type { FigureShape } from '../../../game/character/shapes';
import {
  ARMOR_WEIGHTS,
  canMake,
  defaultStart,
  deriveStyle,
  equip,
  generateItem,
  generateOutfit,
  ITEM_TYPES,
  NOTHING,
  phonemeNameSource,
  setDrawn,
  startingEquipment,
  startingSets,
  STARTING_SETS,
  WEAPON_CLASSES,
} from '../../../game/items';
import type {
  ArmorWeight,
  Equipment,
  ItemType,
  PartCatalog,
  Slot,
  WeaponClass,
} from '../../../game/items';

const SEED = 1983;
/** How many outfits of each weight the armor views show. */
export const OUTFITS_A_WEIGHT = 4;

/** Whose bodies: one frame, both of each people, or one after the other along the row. */
export type FrameChoice = BodyFrame | 'both' | 'mixed';
export const FRAME_CHOICES: readonly FrameChoice[] = ['mixed', ...BODY_FRAMES, 'both'];

export interface CastWish {
  /** The peoples' ids, in the row's order. */
  people: readonly string[];
  frame: FrameChoice;
  /** The builds stood side by side, each −1 slight to 1 heavy. */
  builds: readonly number[];
  /** See `outfitChoices`. */
  outfit: string;
  /** `none`, a weapon class, or the id of an item type for a hand. */
  weapon: string;
  drawn: boolean;
  /** Beside a one-handed weapon; left out, every other one has a shield, the rest nothing. */
  offHand?: AnimOffHand;
}

export interface Member {
  label: string;
  people: People;
  appearance: Appearance;
  equipment: Equipment;
}

/** The parts there are. */
export interface Stock {
  catalog: PartCatalog;
  available: AvailableParts;
}

/** The plainest clothes without the hat: what the clips are shown in, faces and limbs in sight. */
export const PLAIN = 'plain';

export interface Choice {
  id: string;
  name: string;
}

/** What `outfit` may be: the starting sets, outfits drawn by weight, random ones, bare. */
export function outfitChoices(): Choice[] {
  return [
    ...STARTING_SETS.map((s) => ({ id: s.id, name: s.name })),
    ...ARMOR_WEIGHTS.flatMap((w) =>
      Array.from({ length: OUTFITS_A_WEIGHT }, (_, i) => ({
        id: `${w}.${i + 1}`,
        name: `${w[0].toUpperCase()}${w.slice(1)} ${i + 1}`,
      })),
    ),
    ...Array.from({ length: 6 }, (_, i) => ({ id: `random.${i + 1}`, name: `Random ${i + 1}` })),
    { id: NOTHING, name: 'Underclothes' },
  ];
}

const inHand = (t: ItemType) => t.slot === 'mainHand' || t.slot === 'offHand';

/** What `weapon` may be: nothing, a class, or one kind of thing for a hand. */
export function weaponChoices(): Choice[] {
  return [
    { id: NOTHING, name: 'Empty hands' },
    ...WEAPON_CLASSES.map((c) => ({ id: c, name: words(c) })),
    ...ITEM_TYPES.filter((t) => inHand(t) && !isClass(t.id)).map((t) => ({
      id: t.id,
      name: t.nouns[0],
    })),
  ];
}

/** `twoHanded` as `Two handed`. */
export const words = (id: string): string => {
  const s = id.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

const isClass = (id: string): id is WeaponClass =>
  (WEAPON_CLASSES as readonly string[]).includes(id);

/** The peoples of a list in the address; all of them where it names none. */
export function peopleOf(text: string | null | undefined): string[] {
  const ids = (text ?? '')
    .split(',')
    .map(peopleIdNow)
    .filter((id) => peopleById(id));
  return ids.length ? ids : PEOPLES.map((p) => p.id);
}

/**
 * The shapes of a list in the address, `bear,bear.black,none`: a coat follows its shape's id, and
 * what is no shape leaves its place to the person. One after the other along the row, again and again.
 */
export function shapesOf(text: string | null | undefined): (FigureShape | null)[] {
  return (text ?? '').split(',').map((word) => {
    const [id, fur] = word.trim().split('.');
    return shapeById(id) ? { id, fur } : null;
  });
}

/** What `shape` may be: each coat of each shape, and a shape's coats side by side. */
export function shapeChoices(): Choice[] {
  return SHAPES.flatMap((s) => [
    ...s.furs.map((f) => ({
      id: `${s.id}.${f.id}`,
      name: `${words(s.name)}, ${f.name.toLowerCase()}`,
    })),
    { id: s.furs.map((f) => `${s.id}.${f.id}`).join(','), name: `${words(s.name)}, all coats` },
  ]);
}

/** The row of people a wish asks for. */
export function castRow(wish: CastWish, stock: Stock): Member[] {
  const out: Member[] = [];
  wish.people.forEach((id, k) => {
    const people = peopleById(id)!;
    const has = (f: BodyFrame) => people.frames.includes(f);
    const frames: BodyFrame[] =
      wish.frame === 'both'
        ? BODY_FRAMES.filter(has)
        : [wish.frame === 'mixed' ? BODY_FRAMES[k % BODY_FRAMES.length] : wish.frame];
    for (const f of frames) {
      const frame = has(f) ? f : people.frames[0];
      for (const build of wish.builds)
        out.push(member(people, frame, build, wish, stock, out.length));
    }
  });
  return out;
}

function member(
  people: People,
  frame: BodyFrame,
  build: number,
  wish: CastWish,
  stock: Stock,
  at: number,
): Member {
  const plain = defaultAppearance(people, stock.available);
  // Skins and faces differ along the row, so that the material is seen on more than one.
  const some = randomAppearance(
    rng(SEED, `gallery/${people.id}/${frame}`),
    people,
    stock.available,
  );
  const appearance = clampAppearance(
    {
      ...plain,
      ...typicalLook(people, frame),
      name: people.name,
      body: { frame },
      skin: some.skin,
      proportions: { ...plain.proportions, build },
    },
    people,
    stock.available,
  );
  const worn = weaponOn(
    outfitOf(wish.outfit, people, stock),
    wish.weapon,
    people,
    stock,
    at,
    wish.offHand,
  );
  const size = build === 0 ? 'regular' : build < 0 ? 'slight' : 'heavy';
  return {
    label:
      wish.people.length === 1 && wish.builds.length > 1
        ? size
        : `${people.name}${build === 0 ? '' : `, ${size}`}`,
    people,
    appearance,
    equipment: setDrawn(worn, wish.drawn),
  };
}

/** The clothes of an outfit's id, with nothing in the hands. */
export function outfitOf(id: string, people: People, stock: Stock): Equipment {
  if (id === PLAIN) {
    const worn = outfitOf(STARTING_SETS[0].id, people, stock);
    const items = { ...worn.items };
    delete items.head;
    return { ...worn, items };
  }
  const set = STARTING_SETS.find((s) => s.id === id);
  if (set || id === NOTHING) {
    const fits = startingSets(people, stock.catalog);
    const own = set && !fits.includes(set) ? (fits[0]?.id ?? NOTHING) : id;
    return startingEquipment({ ...defaultStart(), set: own, arms: NOTHING }, people, stock.catalog);
  }
  const [kind, n = '1'] = id.split('.');
  if (kind === 'item') {
    // One piece over the plainest clothes, which it takes the place of where it lies.
    const plain = outfitOf(PLAIN, people, stock);
    const type = ITEM_TYPES.find((t) => t.id === n);
    if (!type || !canMake(stock.catalog, type, people)) return plain;
    const item = generateItem(
      {
        stream: rng(SEED, `gallery/${id}`),
        level: 40,
        type: type.id,
        style: deriveStyle(SEED, `gallery/${id}`),
        people,
      },
      stock.catalog,
      phonemeNameSource(SEED, 'gallery'),
    );
    const on = item && equip(plain, item, { people, catalog: stock.catalog });
    return on?.ok ? on.equipment : plain;
  }
  const weight = ARMOR_WEIGHTS.find((w) => w === kind);
  const { equipment } = generateOutfit(
    {
      stream: rng(SEED, `gallery/outfit/${id}`),
      // The later ones are found by those of higher level, and carry more ornament.
      level: 8 + 22 * (Number(n) - 1),
      style: deriveStyle(SEED, `gallery/${id}`),
      weapon: 'none',
      people,
      ...(weight ? { weight: weight satisfies ArmorWeight } : {}),
    },
    stock.catalog,
    phonemeNameSource(SEED, 'gallery'),
  );
  return equipment;
}

/** Puts a weapon in the hand; of a class's kinds each one along the row holds the next. */
function weaponOn(
  worn: Equipment,
  weapon: string,
  people: People,
  stock: Stock,
  at: number,
  offHand?: AnimOffHand,
): Equipment {
  if (weapon === NOTHING || weapon === 'unarmed') return worn;
  const makes = (t: ItemType | undefined): t is ItemType =>
    !!t && canMake(stock.catalog, t, people);
  const types = ITEM_TYPES.filter((t) =>
    isClass(weapon) ? t.weaponClass === weapon : t.id === weapon,
  ).filter(makes);
  if (types.length === 0) return worn;
  const put = (e: Equipment, type: ItemType | undefined, slot?: Slot) => {
    if (!makes(type)) return e;
    const item = generateItem(
      {
        stream: rng(SEED, `gallery/${type.id}/${at}${slot ? '/second' : ''}`),
        level: 25 + 7 * at,
        type: type.id,
        style: deriveStyle(SEED, `gallery/arms/${at}`),
        people,
      },
      stock.catalog,
      phonemeNameSource(SEED, 'gallery'),
    );
    if (!item) return e;
    const on = equip(e, item, { slot, people, catalog: stock.catalog });
    return on.ok ? on.equipment : e;
  };
  const items = { ...worn.items };
  delete items.mainHand;
  delete items.offHand;
  const type = types[at % types.length];
  const armed = put({ ...worn, items }, type);
  if (type.weaponClass === 'bow')
    return put(
      armed,
      ITEM_TYPES.find((t) => t.id === 'quiver'),
    );
  // Every other one-handed fighter carries a shield, where nothing else is asked for.
  const beside = offHand ?? (at % 2 === 0 ? 'shield' : 'none');
  // Of two weapons the other hand's is the next kind along.
  if (type.weaponClass === 'oneHanded' && beside === 'dual')
    return put(armed, types[(at + 1) % types.length], 'offHand');
  if (type.weaponClass === 'oneHanded' && beside !== 'none')
    return put(
      armed,
      ITEM_TYPES.find((t) => t.offHandClass === beside),
    );
  return armed;
}

/** Someone of a crowd: any people, look, armor and weapon, by a number. */
export function anyone(i: number, stock: Stock): Member {
  const people = PEOPLES[i % PEOPLES.length];
  const r = rng(SEED, `gallery/crowd/${i}`);
  const appearance = randomAppearance(r.fork('look'), people, stock.available);
  const { equipment } = generateOutfit(
    {
      stream: r.fork('gear'),
      level: 10 + ((i * 17) % 50),
      style: deriveStyle(SEED, `gallery/town/${i % 3}`),
      weight: ARMOR_WEIGHTS[(i >> 1) % ARMOR_WEIGHTS.length],
      people,
    },
    stock.catalog,
    phonemeNameSource(SEED, 'gallery'),
  );
  return { label: appearance.name, people, appearance, equipment };
}
