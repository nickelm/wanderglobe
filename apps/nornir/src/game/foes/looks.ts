/**
 * What a foe of a people looks like and carries (WP-2.161): a random member of its people from
 * the foe's own stream, with what its kind lays on it, and an outfit from the items' generator in
 * the kind's own style, with the weapon and off hand of its row (`FoeNumbers.gear`). Headless:
 * the rules read the stature for the capsule and the weapons for the swing (`foeWeapons`), the
 * page draws the rest.
 *
 * A foe is told by what it does and carries, never by a skin color: a rövare is any member of any
 * people, in the colors of its people's bands (`foeStyle`). The draug has a look of its own, the
 * pallor and the faded clothes of the dead who will not lie still; it shows no wounds (the tone
 * rules). And every kobold that fights is old, so that nobody takes one for a child
 * (`PEOPLE_LOOKS`).
 */
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import { clampAppearance, NONE, randomAppearance } from '../character/appearance';
import type { Appearance, FaceSlider } from '../character/appearance';
import type { BodyFrame, People, Slider } from '../character/peoples';
import type { FigureShape } from '../character/shapes';
import {
  deriveStyle,
  equip,
  gearStream,
  generateItem,
  generateOutfit,
  outfitWeapon,
  SLOTS,
} from '../items';
import type {
  Equipment,
  FactionStyle,
  Item,
  NameSource,
  PartCatalog,
  Slot,
  WeaponClass,
} from '../items';
import { isWeapon } from '../rules';
import type { WeaponTypeId } from '../rules';
import type { FoeKind, KindId } from './kinds';
import { foeRow } from './numbers';
import type { FoeGear } from './numbers';

/** The level the foes' gear is made at: the first zone's. */
const GEAR_LEVEL = 1;

/** What is laid on a random member of a people: what is left out stays as it was drawn. */
interface FoeLook {
  /** The one body it has. */
  frame?: BodyFrame;
  hair?: { styles: readonly string[]; colors: readonly string[] };
  /** Grown by every one whose body and people can. */
  beard?: string;
  /** The one face it has. */
  face?: string;
  /** Where the drawn slider (−1 to 1) comes to lie: from the first to the second. */
  features?: Partial<Record<FaceSlider, readonly [number, number]>>;
  proportions?: Partial<Record<Slider, readonly [number, number]>>;
  /** The palest of its people's skins, shifted by `warm` (−1 cold to 1). */
  pallor?: { warm: number };
  /** What is not among its gear: whole slots, item types (`robe`) and optional parts (`pouch`). */
  without?: readonly string[];
  /** How often a slot that would be filled is left empty (0 to 1). */
  bare?: Partial<Record<Slot, number>>;
  /** How often what is in a slot is of another type than its row's weight gives (0 to 1). */
  odd?: Partial<Record<Slot, { type: string; chance: number }>>;
  /** By slot: the type every one of the kind wears there. */
  always?: Partial<Record<Slot, string>>;
  /** What is in both its hands: its weapon's type, and what now and then takes one's place. */
  pair?: { type: string; odd: readonly string[]; chance: number };
  /**
   * Its weapon's type, one of these by their shares. A one-handed one goes with what its row has in
   * the off hand, and a two-handed one takes the place of both.
   */
  arms?: readonly { type: string; share: number }[];
  /** The shape it goes into (P-056), and its coats: how often, and the leather its hide is dyed. */
  shape?: {
    id: string;
    furs: Readonly<Record<string, { share: number; hide: string }>>;
    /** The hide that a body wears as its own, a troll's kilt, is dyed as well. */
    kilt?: true;
  };
}

/** What a kind lays on its members; a kind left out is any member of its people. */
const KIND_LOOKS: Partial<Record<KindId, FoeLook>> = {
  // An axe in each hand, now and then a sword or a mace in one of them. It fights bareheaded, its
  // hair to be seen, and wears the hide of the beast it takes after down its back (a troll, whom
  // no cloak fits, the vest of it: `foeOutfit`); it rages, it does not travel, so there is no pack
  // over that.
  barsark: {
    without: ['back', 'head'],
    always: { cloak: 'hideCloak' },
    pair: { type: 'axe', odd: ['sword', 'mace'], chance: 0.3 },
    // The hide on its back is of the coat it goes into: whoever looks knows the bear beforehand.
    shape: {
      id: 'bear',
      furs: {
        brown: { share: 0.45, hide: 'umber' },
        black: { share: 0.3, hide: 'black' },
        gray: { share: 0.2, hide: 'grey' },
        pale: { share: 0.05, hide: 'tan' },
      },
    },
  },
  // Told from a bärsärk before either changes: its hide is a wolf's, gray or black, and it holds
  // lighter weapons, a sword in one hand and most often a dagger in the other, and never the axe
  // that every bärsärk has. The rest is the bärsärk's: bareheaded, and nothing on its back.
  ulvhedin: {
    without: ['back', 'head'],
    always: { cloak: 'hideCloak' },
    pair: { type: 'sword', odd: ['dagger'], chance: 0.75 },
    // A wolf's brown and pale coats are left to those who are played: their hides are a bear's.
    shape: {
      id: 'wolf',
      furs: {
        gray: { share: 0.65, hide: 'grey' },
        black: { share: 0.35, hide: 'black' },
      },
      // On a troll the vest alone is little to tell it by from afar, beside a bärsärk's brown kilt.
      kilt: true,
    },
  },
  // Told from the other two before any changes: a hide of a boar's red-brown or tan, which hardly a
  // bärsärk has and no ulvhedin, and a mace in each hand and nothing else. No helmet is there with a
  // boar on its crest, so it is bareheaded as they are.
  galtbarsark: {
    without: ['back', 'head'],
    always: { cloak: 'hideCloak' },
    pair: { type: 'mace', odd: ['mace'], chance: 0 },
    // A boar's black-brown and gray are left to those who are played: their hides are the others'.
    shape: {
      id: 'boar',
      furs: {
        rust: { share: 0.7, hide: 'chestnut' },
        pale: { share: 0.3, hide: 'tan' },
      },
      kilt: true,
    },
  },
  // Told from those who rage by its mail, its helmet and a shield or a two-handed weapon, none of
  // which they have, and by the stag's hide on its back.
  huskarl: {
    without: ['back'],
    always: { cloak: 'hideCloak' },
    arms: [
      { type: 'sword', share: 0.2 },
      { type: 'axe', share: 0.2 },
      { type: 'mace', share: 0.15 },
      { type: 'greatsword', share: 0.15 },
      { type: 'greataxe', share: 0.15 },
      { type: 'maul', share: 0.15 },
    ],
    // A stag's gray and pale coats are left to those who are played.
    shape: {
      id: 'stag',
      furs: {
        red: { share: 0.7, hide: 'oxblood' },
        brown: { share: 0.3, hide: 'umber' },
      },
      kilt: true,
    },
  },
  // The members of a group (WP-2.220), dressed as the kinds of their classes are.
  tank: { without: ['back'], always: { cloak: 'hideCloak' } },
  lightTank: {
    without: ['back', 'head'],
    always: { cloak: 'hideCloak' },
    pair: { type: 'axe', odd: ['axe'], chance: 0 },
  },
  assassin: { without: ['back'], pair: { type: 'sword', odd: ['dagger'], chance: 1 } },
  // Pale and cold, gray-haired, and heavily built: the sagas' draug is swollen and strong. The
  // dead carry nothing for the road, and their skin shows: no hat, no gloves, and of the cloth
  // its row dresses it in the tunic, whose sleeves end at the elbow, never the robe. A sword is
  // what was laid in a mound with its owner, not a tool.
  draug: {
    hair: { styles: ['long', NONE], colors: ['#77736d', '#b9b5ad'] },
    features: { cheeks: [-1, -0.6], eyeSize: [-1, -0.4] },
    proportions: { build: [0.8, 0.8] },
    pallor: { warm: -1 },
    without: ['back', 'head', 'hands', 'robe', 'pouch', 'greataxe', 'maul'],
  },
};

/**
 * What a people lays on every foe of its own, whatever its kind. A kobold is as tall as a child, so
 * one that fights must be seen to be old at first sight and from afar: gray or white hair and a
 * beard, a hard and weathered face with a big nose, brow and jaw, small eyes, a small head on a
 * heavy body, and nothing on the head that would hide the hair and round it. They are all of the
 * masculine frame, the one that can grow a beard.
 */
const PEOPLE_LOOKS: Readonly<Record<string, FoeLook>> = {
  vatte: {
    frame: 'masculine',
    hair: { styles: ['long', 'parted'], colors: ['#77736d', '#b9b5ad', '#ece8df'] },
    beard: 'beard',
    face: 'weathered',
    features: {
      jaw: [0.7, 1],
      cheeks: [-1, -0.6],
      nose: [0.7, 1],
      noseWidth: [0.3, 1],
      browTilt: [-1, -0.6],
      eyeSize: [-1, -0.8],
      lips: [-1, -0.6],
      ears: [0.4, 1],
    },
    proportions: {
      build: [0.7, 1],
      shoulders: [0.6, 1],
      head: [-1, -0.7],
      arms: [0.2, 0.8],
      hands: [0.3, 1],
    },
    without: ['head'],
  },
  // Poor and rough, whatever it has robbed: the vest over the kilt it never takes off, and of the
  // hides and the wrappings what it has found; now and then a cooking pot for a helm.
  troll: {
    bare: { head: 0.35, shoulders: 0.4, hands: 0.3, legs: 0.25, feet: 0.3 },
    odd: {
      head: { type: 'helm', chance: 0.3 },
      hands: { type: 'wraps', chance: 0.5 },
      legs: { type: 'trousers', chance: 0.6 },
    },
  },
};

/** Lays a look on an appearance; what it picks among, it picks from `r`. */
function layLook(a: Appearance, look: FoeLook, people: People, r: Rng): Appearance {
  const lay = <K extends string>(
    own: Record<K, number>,
    to: Partial<Record<K, readonly [number, number]>> = {},
  ): Record<K, number> => {
    const out = { ...own };
    for (const [k, [from, upTo]] of Object.entries(to) as [K, readonly [number, number]][])
      out[k] = from + (upTo - from) * (0.5 + 0.5 * own[k]);
    return out;
  };
  const frame = look.frame ?? a.body.frame;
  return clampAppearance(
    {
      ...a,
      body: { frame },
      hair: look.hair
        ? {
            style: r.fork('hair').pick(look.hair.styles),
            color: r.fork('hairColor').pick(look.hair.colors),
          }
        : a.hair,
      facialHair: look.beard && frame === 'masculine' ? look.beard : a.facialHair,
      face: look.face ?? a.face,
      features: lay(a.features, look.features),
      proportions: lay(a.proportions, look.proportions),
      skin: look.pallor
        ? { index: people.skin.length - 1, light: a.skin.light, warm: look.pallor.warm }
        : a.skin,
    },
    people,
  );
}

/** The looks laid on a foe, in their order: its kind's, and over it its people's. */
const looksOf = (kind: FoeKind, people: People): FoeLook[] =>
  [KIND_LOOKS[kind.id], PEOPLE_LOOKS[people.id]].filter((x) => x !== undefined);

/**
 * A foe's looks: a random member of `people` drawn from `stream` in sequence (the stream of the
 * foe's own looks), as its kind and its people's foes have it.
 */
export function foeAppearance(kind: FoeKind, people: People, stream: Rng): Appearance {
  let a = randomAppearance(stream, people);
  for (const look of looksOf(kind, people)) a = layLook(a, look, people, stream.fork('look'));
  return a;
}

/** The shape a foe of a kind goes into, in a coat drawn from `stream`; null for a kind without. */
export function foeShape(kind: FoeKind, stream: Rng): FigureShape | null {
  const shape = KIND_LOOKS[kind.id]?.shape;
  if (!shape) return null;
  const furs = Object.entries(shape.furs).map(([fur, { share }]) => ({ fur, share }));
  return { id: shape.id, fur: drawShare(furs, stream).fur };
}

/** One of a list, each as often as its share of the whole. */
function drawShare<T extends { share: number }>(of: readonly T[], stream: Rng): T {
  let left = stream.nextFloat() * of.reduce((sum, x) => sum + x.share, 0);
  return of.find((x) => (left -= x.share) < 0) ?? of[0];
}

/**
 * The leather that a foe's own hide is dyed, the kilt a troll never takes off: its coat's, where
 * its kind has it so; null leaves it as it is.
 */
export function foeKilt(kind: FoeKind, shape: FigureShape | null): string | null {
  const look = KIND_LOOKS[kind.id]?.shape;
  const hide = look?.kilt && shape?.fur && look.furs[shape.fur]?.hide;
  return hide ? `leather.${hide}` : null;
}

/** One dress: the cloths by their places (`CLOTHS`), and the leather all of it is of. */
interface FoeDress {
  /** The style's own color, a light one, a dark one and one that stands against them. */
  cloth: readonly [string, string, string, string];
  /** What every leather piece is of, and the straps and hems on it. */
  leather: readonly [string, string];
  /** The metal of its mail and its blades; the style's own if left out. */
  metal?: string;
}

/**
 * The dresses of a kind. Which one a band wears is the world's draw: one of the list for a kind of
 * one people; for a kind of several, each people another one, so there are as many as peoples.
 */
const KIND_DRESSES: Partial<Record<KindId, readonly FoeDress[]>> = {
  // The hides' colors: a bear's brown, a wolf's gray, a stag's red-brown, an elk's, a black goat's.
  barsark: [
    { cloth: ['soot', 'undyed', 'soot', 'rust'], leather: ['umber', 'black'], metal: 'iron' },
    { cloth: ['slate', 'undyed', 'soot', 'rust'], leather: ['grey', 'black'], metal: 'iron' },
    { cloth: ['rust', 'undyed', 'soot', 'ochre'], leather: ['chestnut', 'umber'], metal: 'iron' },
    { cloth: ['ochre', 'undyed', 'soot', 'rust'], leather: ['tan', 'umber'], metal: 'iron' },
    { cloth: ['undyed', 'chalk', 'soot', 'rust'], leather: ['black', 'umber'], metal: 'iron' },
  ],
  // A wolf's colors, whatever people it is of: dark cloth, gray and black leather, no warm main.
  ulvhedin: [
    { cloth: ['soot', 'undyed', 'soot', 'chalk'], leather: ['grey', 'black'], metal: 'iron' },
    { cloth: ['slate', 'undyed', 'soot', 'chalk'], leather: ['black', 'grey'], metal: 'iron' },
    { cloth: ['undyed', 'chalk', 'soot', 'slate'], leather: ['black', 'grey'], metal: 'iron' },
    { cloth: ['chalk', 'undyed', 'soot', 'slate'], leather: ['grey', 'black'], metal: 'iron' },
    { cloth: ['pine', 'undyed', 'soot', 'chalk'], leather: ['grey', 'black'], metal: 'iron' },
  ],
  // The forest floor's, whatever people it is of: moss, ochre and undyed wool under red-brown and
  // tan leather, and none of the others' black and gray.
  galtbarsark: [
    { cloth: ['moss', 'undyed', 'soot', 'ochre'], leather: ['chestnut', 'tan'], metal: 'iron' },
    { cloth: ['ochre', 'undyed', 'soot', 'moss'], leather: ['chestnut', 'tan'], metal: 'iron' },
    { cloth: ['undyed', 'chalk', 'soot', 'moss'], leather: ['tan', 'chestnut'], metal: 'iron' },
    { cloth: ['rust', 'undyed', 'soot', 'moss'], leather: ['tan', 'chestnut'], metal: 'iron' },
    { cloth: ['chalk', 'undyed', 'soot', 'moss'], leather: ['chestnut', 'tan'], metal: 'iron' },
  ],
  // A heath's in autumn, whatever people it is of: heather, pine and chalk under dark red and brown.
  huskarl: [
    { cloth: ['heather', 'chalk', 'soot', 'pine'], leather: ['oxblood', 'umber'], metal: 'iron' },
    { cloth: ['pine', 'chalk', 'soot', 'heather'], leather: ['oxblood', 'umber'], metal: 'iron' },
    { cloth: ['chalk', 'undyed', 'soot', 'heather'], leather: ['oxblood', 'umber'], metal: 'iron' },
    { cloth: ['pine', 'undyed', 'soot', 'chalk'], leather: ['umber', 'oxblood'], metal: 'iron' },
    { cloth: ['heather', 'undyed', 'soot', 'chalk'], leather: ['umber', 'oxblood'], metal: 'iron' },
  ],
  // The road's muted colors, a cloth of its own to each and a leather that two share; the cold ones
  // are the draug's.
  rovare: [
    { cloth: ['rust', 'undyed', 'soot', 'ochre'], leather: ['tan', 'umber'] },
    { cloth: ['ochre', 'chalk', 'soot', 'rust'], leather: ['chestnut', 'black'] },
    { cloth: ['moss', 'undyed', 'soot', 'ochre'], leather: ['umber', 'tan'] },
    { cloth: ['undyed', 'chalk', 'soot', 'rust'], leather: ['black', 'chestnut'] },
    { cloth: ['heather', 'chalk', 'soot', 'moss'], leather: ['oxblood', 'black'] },
    { cloth: ['madder', 'undyed', 'soot', 'moss'], leather: ['umber', 'chestnut'] },
  ],
  // What the grave has left of a color: grays, a washed-out blue, a washed-out green; the legs
  // are gray, for blue ones look like a workman's of today.
  draug: [
    { cloth: ['slate', 'woad', 'slate', 'soot'], leather: ['grey', 'black'], metal: 'iron' },
    { cloth: ['woad', 'slate', 'slate', 'soot'], leather: ['grey', 'black'], metal: 'iron' },
    { cloth: ['pine', 'slate', 'slate', 'soot'], leather: ['grey', 'black'], metal: 'iron' },
  ],
};

/**
 * The style of a kind's gear on a people in the world of `seed`: a faction's, in the kind's
 * dress where it has some.
 */
export function foeStyle(kind: FoeKind, people: People, seed: WorldSeed): FactionStyle {
  const peoples = kind.peoples ?? [];
  const id = `foes/${kind.id}`;
  const style = deriveStyle(seed, peoples.length > 1 ? `${id}/${people.id}` : id, 'faction');
  const dresses = KIND_DRESSES[kind.id];
  if (!dresses) return style;
  const r = gearStream(seed, `foes/dress/${kind.id}`);
  const drawn = dresses.map((dress) => ({ dress, at: r.nextFloat() })).sort((x, y) => x.at - y.at);
  const { cloth, leather, metal } = drawn[Math.max(0, peoples.indexOf(people.id))].dress;
  const [main, second] = leather.map((x) => `leather.${x}`);
  return {
    ...style,
    palette: {
      ...style.palette,
      cloth: cloth.map((x) => `cloth.${x}`),
      // The main one twice: some outfits are of a style's second leather, and a band keeps to one.
      leather: [main, main, second],
      metal: metal ? [`metal.${metal}`, style.palette.metal[1]] : style.palette.metal,
    },
  };
}

/** What a kind on a people's body carries, by its row of the table; null for a bare body. */
export function foeGear(kind: FoeKind, people: People): FoeGear | null {
  return foeRow(kind.id, people.id, kind.peoples?.[0]).gear;
}

/** The two weapons of a kind that has a pair, the main hand's first: `stream` is its outfit's. */
function drawPair({ type, odd, chance }: NonNullable<FoeLook['pair']>, stream: Rng) {
  const r = stream.fork('pair');
  const other = r.fork('odd').chance(chance) ? r.fork('type').pick(odd) : type;
  return r.fork('hand').chance(0.5) ? [type, other] : [other, type];
}

/**
 * The weapons a foe has in its hands, the main one's first, drawn as its outfit is and from the
 * same `stream`, but without the catalog: the rules make its swing of them (WP-2.172), and
 * `foeOutfit` puts the same into its hands.
 */
export function foeWeapons(kind: FoeKind, people: People, stream: Rng): WeaponTypeId[] {
  const gear = foeGear(kind, people);
  if (!gear || gear.weapon === 'none') return [];
  const looks = looksOf(kind, people);
  const pair = looks.find((l) => l.pair)?.pair;
  const arms = looks.find((l) => l.arms)?.arms;
  const without = looks.flatMap((l) => l.without ?? []);
  const draw = (slot: 'mainHand' | 'offHand', c: WeaponClass) =>
    outfitWeapon(stream, slot, c, (t) => !without.includes(t.id)).id;
  const types = pair
    ? drawPair(pair, stream)
    : arms
      ? [drawShare(arms, stream.fork('arms')).type]
      : [
          gear.type ?? draw('mainHand', gear.weapon),
          ...(gear.offHand === 'oneHanded' ? [draw('offHand', 'oneHanded')] : []),
        ];
  return types.filter(isWeapon);
}

const isSlot = (id: string): boolean => (SLOTS as readonly string[]).includes(id);

/** The catalog as one foe's gear is drawn from it: only what its looks allow, `r` their draws. */
function catalogFor(looks: readonly FoeLook[], catalog: PartCatalog, r: Rng): PartCatalog {
  const without = new Set(looks.flatMap((l) => l.without ?? []));
  const odd = new Map<string, string>();
  for (const l of looks) {
    for (const [slot, chance] of Object.entries(l.bare ?? {}))
      if (r.fork(`bare/${slot}`).chance(chance)) without.add(slot);
    for (const [slot, { type, chance }] of Object.entries(l.odd ?? {}))
      if (r.fork(`odd/${slot}`).chance(chance)) odd.set(slot, type);
  }
  if (without.size === 0 && odd.size === 0) return catalog;
  return {
    parts: catalog.parts,
    get: (id) => catalog.get(id),
    fitting(type, part, wearer) {
      // A maul has a head too: what names a slot means the slot.
      const named = isSlot(part) ? [type.slot, type.id] : [type.slot, type.id, part];
      if (named.some((x) => without.has(x))) return [];
      if ((odd.get(type.slot) ?? type.id) !== type.id) return [];
      return catalog.fitting(type, part, wearer);
    },
  };
}

/**
 * A foe's outfit: common pieces in the kind's own style (`foes/<kind>`, a faction's colors from
 * the world's seed), with the row's weapon and off hand, as worn as the row says. A slot the
 * catalog cannot fill for the people, or the looks leave out, stays empty. `stream` is the foe's
 * own for its outfit, `shape` the one it goes into (`foeShape`), which its hide is of.
 */
export function foeOutfit(
  kind: FoeKind,
  people: People,
  stream: Rng,
  seed: WorldSeed,
  parts: PartCatalog,
  names: NameSource,
  shape: FigureShape | null = null,
  /** What is in its main hand in place of its row's: a Hunter's spear (WP-2.220). */
  instead: WeaponTypeId | null = null,
): Equipment {
  const looks = looksOf(kind, people);
  const catalog = catalogFor(looks, parts, stream.fork('looks'));
  const gear = foeGear(kind, people);
  const style = foeStyle(kind, people, seed);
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
  /** Puts a piece of one type on in place of what was drawn. */
  const wears = (path: string, type: string, slot?: Slot) => {
    const item = generateItem(
      { stream: stream.fork(path), level: GEAR_LEVEL, type, rarity: 'common', style, people },
      catalog,
      names,
    );
    const put = item ? equip(equipment, item, { slot, people, catalog }) : null;
    if (put?.ok) equipment = put.equipment;
  };
  // The kind's one weapon in place of the class's draw.
  if (gear.type !== undefined) wears('weapon', gear.type);
  for (const { always, pair } of looks) {
    for (const [slot, type] of Object.entries(always ?? {})) wears(`always/${slot}`, type);
    if (!pair) continue;
    const [main, off] = drawPair(pair, stream);
    wears('pair/main', main, 'mainHand');
    wears('pair/off', off, 'offHand');
  }
  // What the rules swing is what is seen, also where the catalog lacks some type and the outfit has
  // drawn among fewer.
  const [main] = foeWeapons(kind, people, stream);
  if (main && equipment.items.mainHand?.type !== main) wears('weapon', main);
  if (instead && equipment.items.mainHand?.type !== instead) wears(`instead/${instead}`, instead);
  const items: Partial<Record<Slot, Item>> = {};
  for (const [slot, item] of Object.entries(equipment.items) as [Slot, Item][])
    items[slot] = { ...item, wear: gear.wear };
  const hide = shape?.fur && KIND_LOOKS[kind.id]?.shape?.furs[shape.fur]?.hide;
  // Its cloak is of the hide of the beast; on a body that no cloak fits, what is on its trunk is.
  const back: Slot = items.cloak ? 'cloak' : 'chest';
  const worn = items[back];
  if (hide && worn) {
    const materials = { ...worn.materials, primary: `leather.${hide}` };
    items[back] = { ...worn, materials };
  }
  return { ...equipment, items };
}
