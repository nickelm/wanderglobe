/**
 * What a new character starts with (P-051): a few fixed sets of plain clothes in dyes the player
 * picks, and something to carry. They are data, not draws, so the default character is dressed
 * before any asset is loaded; a test holds the part ids against the manifest.
 *
 * A piece remembers the choice it came from in its `seed`, so the creator can take the choice up
 * again (`startingChoiceOf`).
 */
import { itemType, partIdFitsPeople, slotFitsPeople } from './catalog';
import type { PartCatalog, Wearer } from './catalog';
import { emptyEquipment, equip, takesBothHands } from './equipment';
import { DYE_MATERIALS, materialsOf } from './materials';
import { ITEM_VERSION, SLOTS } from './types';
import type { DyeChannel, Equipment, Item, ItemMaterials, Slot } from './types';

/** The dyes a player picks: material ids of two cloths and a leather. */
export interface StartingDyes {
  main: string;
  second: string;
  leather: string;
}
export type StartingDye = keyof StartingDyes;
export const STARTING_DYES = ['main', 'second', 'leather'] as const;

/** The materials on offer for each dye. */
export const startingMaterials = (dye: StartingDye): readonly string[] =>
  materialsOf(dye === 'leather' ? 'leather' : 'cloth');

/** A piece of a set: an item type, its parts, and a dye or a fixed material for each channel. */
interface Piece {
  type: string;
  parts: readonly string[];
  dyes: Partial<Record<DyeChannel, StartingDye | (string & {})>>;
  wear?: number;
  /** In the other hand, where it is a second weapon. */
  second?: boolean;
}

export interface StartingSet {
  id: string;
  name: string;
  /** Cut for these peoples alone; without the list, for all whose body has the common shape. */
  peoples?: readonly string[];
  pieces: readonly Piece[];
}

const TROUSERS: Piece = {
  type: 'trousers',
  parts: ['peasant.trousers'],
  dyes: { primary: 'second' },
};
const BREECHES: Piece = {
  type: 'breeches',
  parts: ['ranger.breeches'],
  dyes: { primary: 'leather', metal: 'metal.iron' },
};
const WORK_BOOTS: Piece = {
  type: 'boots',
  parts: ['peasant.boots'],
  dyes: { primary: 'leather', secondary: 'leather.tan' },
};
const TALL_BOOTS: Piece = {
  type: 'boots',
  parts: ['ranger.boots'],
  dyes: { primary: 'leather', secondary: 'leather.umber', metal: 'metal.iron' },
};
const BELT: Piece = {
  type: 'belt',
  parts: ['ranger.belt', 'buckle.square'],
  dyes: { primary: 'leather', secondary: 'leather.umber', metal: 'metal.iron' },
};
// ---- The troll's own ----
const LEG_WRAPS: Piece = {
  type: 'trousers',
  parts: ['troll.legwraps'],
  dyes: { primary: 'second', secondary: 'cloth.soot' },
};
const FOOT_WRAPS: Piece = {
  type: 'boots',
  parts: ['troll.footwraps'],
  dyes: { primary: 'leather', secondary: 'leather.tan' },
};
const VEST: Piece = {
  type: 'jerkin',
  parts: ['troll.vest'],
  dyes: { primary: 'leather', secondary: 'main', accent: 'second' },
  wear: 0.4,
};
const OLD_IRON: Piece['dyes'] = {
  primary: 'metal.iron',
  secondary: 'leather',
  metal: 'metal.iron',
};

const TUNIC: Piece = {
  type: 'tunic',
  parts: ['peasant.tunic'],
  dyes: { primary: 'main', secondary: 'second', metal: 'metal.iron', accent: 'second' },
};

/** The clothes on offer; the first is the default. */
export const STARTING_SETS: readonly StartingSet[] = [
  {
    id: 'road',
    name: 'Traveling clothes',
    pieces: [
      { ...TUNIC, dyes: { ...TUNIC.dyes, primary: 'second', secondary: 'main', accent: 'main' } },
      BREECHES,
      TALL_BOOTS,
      {
        type: 'belt',
        parts: ['ranger.belt', 'buckle.square', 'pouch.flap'],
        dyes: BELT.dyes,
      },
      {
        type: 'mantle',
        parts: ['nornir.mantle'],
        dyes: { primary: 'main', secondary: 'second' },
      },
    ],
  },
  {
    id: 'cloak',
    name: 'Long cloak',
    pieces: [
      TUNIC,
      BREECHES,
      TALL_BOOTS,
      BELT,
      {
        type: 'cloak',
        parts: ['nornir.cloak', 'clasp.toggle'],
        dyes: { primary: 'second', secondary: 'main', accent: 'cloth.undyed' },
      },
    ],
  },
  {
    id: 'field',
    name: 'Work clothes',
    pieces: [
      TUNIC,
      TROUSERS,
      WORK_BOOTS,
      {
        type: 'sash',
        parts: ['nornir.sash'],
        dyes: { primary: 'second', secondary: 'main' },
      },
      { type: 'hat', parts: ['nornir.hat'], dyes: { primary: 'cloth.ochre', secondary: 'main' } },
    ],
  },
  {
    id: 'forest',
    name: 'Hunting leathers',
    pieces: [
      {
        type: 'jerkin',
        parts: ['ranger.jerkin'],
        dyes: { primary: 'leather', secondary: 'main', metal: 'metal.iron', accent: 'second' },
      },
      BREECHES,
      TALL_BOOTS,
      {
        type: 'gloves',
        parts: ['ranger.gloves', 'ranger.bracers'],
        dyes: { primary: 'leather', secondary: 'leather.umber', metal: 'metal.iron' },
      },
      { type: 'hood', parts: ['ranger.hood'], dyes: { primary: 'main', secondary: 'second' } },
      BELT,
    ],
  },
  {
    id: 'study',
    name: 'Robe',
    pieces: [
      { type: 'robe', parts: ['nornir.robe'], dyes: { primary: 'main', secondary: 'second' } },
      TROUSERS,
      {
        type: 'shoes',
        parts: ['nornir.shoes'],
        dyes: { primary: 'second', secondary: 'cloth.soot' },
      },
      {
        type: 'sash',
        parts: ['nornir.sash', 'pouch.drawstring'],
        dyes: { primary: 'second', secondary: 'main' },
      },
    ],
  },
  {
    id: 'watch',
    name: 'Old mail',
    pieces: [
      {
        type: 'hauberk',
        parts: ['nornir.hauberk'],
        dyes: { primary: 'metal.iron', secondary: 'leather' },
        wear: 0.6,
      },
      {
        type: 'mantle',
        parts: ['nornir.mantle'],
        dyes: { primary: 'main', secondary: 'second' },
      },
      TROUSERS,
      WORK_BOOTS,
      BELT,
    ],
  },
  { id: 'vest', name: 'Patched vest', peoples: ['troll'], pieces: [VEST] },
  {
    id: 'wraps',
    name: 'Hide and wrappings',
    peoples: ['troll'],
    pieces: [
      VEST,
      LEG_WRAPS,
      FOOT_WRAPS,
      {
        type: 'gloves',
        parts: ['troll.bracers'],
        dyes: { primary: 'leather', secondary: 'leather.tan' },
      },
    ],
  },
  {
    id: 'sack',
    name: 'Sackcloth smock',
    peoples: ['troll'],
    pieces: [
      {
        type: 'tunic',
        parts: ['troll.smock'],
        dyes: { primary: 'second', secondary: 'main', accent: 'cloth.ochre' },
        wear: 0.4,
      },
      LEG_WRAPS,
      FOOT_WRAPS,
      {
        type: 'hat',
        parts: ['troll.cap'],
        dyes: { primary: 'main', secondary: 'second' },
        wear: 0.4,
      },
    ],
  },
  {
    id: 'iron',
    name: 'Old iron',
    peoples: ['troll'],
    pieces: [
      { type: 'hauberk', parts: ['troll.harness'], dyes: OLD_IRON, wear: 0.6 },
      { type: 'chausses', parts: ['troll.greaves'], dyes: OLD_IRON, wear: 0.6 },
      { type: 'mailBoots', parts: ['troll.sabatons'], dyes: OLD_IRON, wear: 0.6 },
      { type: 'mailGloves', parts: ['troll.vambraces'], dyes: OLD_IRON, wear: 0.6 },
      { type: 'helm', parts: ['troll.pot'], dyes: OLD_IRON, wear: 0.6 },
    ],
  },
];

export interface StartingArms {
  id: string;
  name: string;
  pieces: readonly Piece[];
}

const STEEL: Piece['dyes'] = {
  primary: 'metal.iron',
  secondary: 'leather.umber',
  metal: 'metal.iron',
  accent: 'bone.antler',
};
const AXE: Piece = {
  type: 'axe',
  parts: ['axe.head.bearded', 'axe.haft.straight'],
  dyes: { ...STEEL, secondary: 'wood.ash', accent: 'leather.umber' },
};
const SWORD: Piece = {
  type: 'sword',
  parts: ['sword.blade.arming', 'sword.guard.cross', 'sword.grip.cord', 'sword.pommel.lobed'],
  dyes: STEEL,
};

/** What a character may carry at the start; the first is the default. */
export const STARTING_ARMS: readonly StartingArms[] = [
  { id: 'sword', name: 'Sword', pieces: [SWORD] },
  {
    id: 'shield',
    name: 'Sword and shield',
    pieces: [
      SWORD,
      {
        type: 'shield',
        parts: ['shield.face.planked', 'shield.boss.dome', 'shield.rim.hide'],
        dyes: { primary: 'wood.oak', secondary: 'leather.umber', metal: 'metal.iron' },
      },
    ],
  },
  { id: 'axe', name: 'Axe', pieces: [AXE] },
  { id: 'dual', name: 'Two axes', pieces: [AXE, { ...AXE, second: true }] },
  {
    id: 'staff',
    name: 'Staff',
    pieces: [
      {
        type: 'staff',
        parts: ['staff.shaft.gnarled', 'staff.head.crook'],
        dyes: {
          primary: 'wood.oak',
          secondary: 'leather.umber',
          metal: 'metal.iron',
          accent: 'bone.antler',
        },
      },
    ],
  },
  {
    id: 'bow',
    name: 'Bow and quiver',
    pieces: [
      {
        type: 'bow',
        parts: ['bow.limbs.long', 'bow.grip.bound'],
        dyes: {
          primary: 'wood.yew',
          secondary: 'leather.umber',
          metal: 'metal.iron',
          accent: 'bone.antler',
        },
      },
      {
        type: 'quiver',
        parts: ['quiver.base.hunter'],
        dyes: {
          primary: 'leather',
          secondary: 'leather.umber',
          metal: 'metal.iron',
          accent: 'second',
        },
      },
    ],
  },
];

/** The id of no clothes and of empty hands. */
export const NOTHING = 'none';

export interface StartingChoice {
  /** A set's id, or `NOTHING` for the underclothes alone. */
  set: string;
  arms: string;
  dyes: StartingDyes;
}

export function defaultStart(): StartingChoice {
  return {
    set: STARTING_SETS[0].id,
    arms: STARTING_ARMS[0].id,
    dyes: { main: 'cloth.moss', second: 'cloth.undyed', leather: 'leather.chestnut' },
  };
}

/** Whether a piece fits a people; without a catalog by the people's own list alone. */
function fits(p: Piece, people: Wearer | undefined, catalog?: PartCatalog): boolean {
  const slot = itemType(p.type)!.slot;
  return (
    slotFitsPeople(slot, people) &&
    p.parts.every(
      (id) =>
        (!catalog || !!catalog.get(id)) &&
        (!people || partIdFitsPeople(id, p.type, people, catalog)),
    )
  );
}

/** The sets a people can start in: those whose piece for the chest was cut for it. */
export function startingSets(people?: Wearer, catalog?: PartCatalog): readonly StartingSet[] {
  return STARTING_SETS.filter(
    (s) =>
      (!people || (s.peoples?.includes(people.id) ?? !people.forbidden?.others)) &&
      s.pieces.some((p) => itemType(p.type)!.slot === 'chest' && fits(p, people, catalog)),
  );
}

/** What a people can carry at the start: that of which every piece fits. */
export function startingArms(people?: Wearer, catalog?: PartCatalog): readonly StartingArms[] {
  return STARTING_ARMS.filter((a) => a.pieces.every((p) => fits(p, people, catalog)));
}

/** The choice held to what a people can wear: another set or arms where its own do not fit. */
export function fitStart(
  c: StartingChoice,
  people?: Wearer,
  catalog?: PartCatalog,
): StartingChoice {
  const held = (id: string, from: readonly { id: string }[]): string =>
    id === NOTHING || from.some((x) => x.id === id) ? id : (from[0]?.id ?? NOTHING);
  const plain = defaultStart().dyes;
  const dye = (d: StartingDye) => (startingMaterials(d).includes(c.dyes[d]) ? c.dyes[d] : plain[d]);
  return {
    set: held(c.set, startingSets(people, catalog)),
    arms: held(c.arms, startingArms(people, catalog)),
    dyes: { main: dye('main'), second: dye('second'), leather: dye('leather') },
  };
}

/** How the seed of a piece of a starting set begins. */
export const ORIGIN = 'starting';

function item(p: Piece, key: string, choice: StartingChoice): Item {
  const type = itemType(p.type)!;
  const materials: ItemMaterials = {};
  for (const [c, d] of Object.entries(p.dyes) as [DyeChannel, string][])
    if (type.channels[c]) materials[c] = choice.dyes[d as StartingDye] ?? d;
  const { set, arms, dyes } = choice;
  return {
    v: ITEM_VERSION,
    id: `${ORIGIN}-${key}`,
    seed: [ORIGIN, set, arms, dyes.main, dyes.second, dyes.leather].join(':'),
    slot: type.slot,
    type: type.id,
    ...(type.weaponClass ? { weaponClass: type.weaponClass } : {}),
    ...(type.armorWeight ? { armorWeight: type.armorWeight } : {}),
    parts: [...p.parts],
    materials,
    wear: p.wear ?? 0.15,
    trim: 'none',
    rarity: 'common',
    name: `${DYE_MATERIALS[materials.primary!].label} ${type.nouns[0]}`,
    stats: {},
    level: 1,
  };
}

/** The gear of a choice on a people, the weapon put away. A piece that does not fit is left out. */
export function startingEquipment(
  choice: StartingChoice,
  people?: Wearer,
  catalog?: PartCatalog,
): Equipment {
  const c = fitStart(choice, people, catalog);
  let out = emptyEquipment();
  const put = (from: readonly { id: string; pieces: readonly Piece[] }[], id: string) => {
    for (const p of from.find((x) => x.id === id)?.pieces ?? []) {
      if (!fits(p, people, catalog)) continue;
      const key = `${id}-${p.type}${p.second ? '-second' : ''}`;
      const on = equip(out, item(p, key, c), { people, ...(p.second ? { slot: 'offHand' } : {}) });
      if (on.ok) out = on.equipment;
    }
  };
  put(STARTING_SETS, c.set);
  put(STARTING_ARMS, c.arms);
  return out;
}

/** The choice gear came from; null for gear that is not a whole starting outfit any more. */
export function startingChoiceOf(e: Equipment, people?: Wearer): StartingChoice | null {
  const worn = SLOTS.flatMap((s) => e.items[s] ?? []);
  if (worn.length === 0) return { ...defaultStart(), set: NOTHING, arms: NOTHING };
  const [origin, set, arms, main, second, leather] = worn[0].seed.split(':');
  if (origin !== ORIGIN || !main || !second || !leather) return null;
  const c = { set, arms, dyes: { main, second, leather } };
  const again = startingEquipment(c, people);
  const same = (s: Slot) => e.items[s]?.id === again.items[s]?.id;
  return SLOTS.every(same) && worn.every((i) => i.seed === worn[0].seed) ? c : null;
}

/** Gear without what a people cannot wear, and the pieces taken off. */
export function fitEquipment(
  e: Equipment,
  people: Wearer,
  catalog?: PartCatalog,
): { equipment: Equipment; removed: Item[] } {
  const removed: Item[] = [];
  const items = { ...e.items };
  for (const slot of SLOTS) {
    const i = items[slot];
    if (!i) continue;
    const ok =
      slotFitsPeople(slot, people) &&
      i.parts.every((id) => partIdFitsPeople(id, i.type, people, catalog));
    if (ok) continue;
    removed.push(i);
    delete items[slot];
  }
  if (removed.length === 0) return { equipment: e, removed };
  // A second weapon needs its first.
  if (items.offHand?.weaponClass && !items.mainHand) {
    removed.push(items.offHand);
    delete items.offHand;
  }
  if (items.offHand && takesBothHands(items.mainHand?.weaponClass)) delete items.offHand;
  return { equipment: { ...e, items }, removed };
}
