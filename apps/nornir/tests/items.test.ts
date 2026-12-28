/**
 * Items and gear (P-051): the seeded generator against the stub part catalog, rarity, names,
 * materials and styles, and the tolerant reader.
 */
import { describe, expect, it } from 'vitest';
import {
  canMake,
  deriveStyle,
  DYE_MATERIALS,
  gearStream,
  generateItem,
  generateOutfit,
  ITEM_TYPES,
  itemPalette,
  itemProblems,
  itemType,
  materialsOf,
  MATERIAL_KINDS,
  partCatalog,
  phonemeNameSource,
  RARITIES,
  RARITY,
  readEquipment,
  readItem,
  rollRarity,
  SLOTS,
  stubPartCatalog,
  WEAPON_CLASSES,
  wornMaterial,
} from '../src/game/items';
import { WEAPONS } from '../src/game/rules';
import { PEOPLES } from '../src/game/character/peoples';
import type { Item, ItemRequest, Rarity, Slot } from '../src/game/items';

const SEED = 1983;
const catalog = stubPartCatalog();
const style = deriveStyle(SEED, 'stub-culture');
const names = phonemeNameSource(SEED, 'stub-culture');
const draw = (key: string, more: Partial<ItemRequest> = {}): Item | null =>
  generateItem({ stream: gearStream(SEED, key), level: 25, style, ...more }, catalog, names);
/** The stub without its lists of peoples: every ban is the people's own. */
const bare = partCatalog(catalog.parts.map((p) => ({ ...p, peoples: undefined })));
const small = { id: 'stub-small' };
const large = { id: 'stub-large' };
const json = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** HSL chroma share of a hex color: max − min of its channels, 0..1. */
const chroma = (hex: string): number => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  return Math.max(...c) - Math.min(...c);
};

describe('generated items', () => {
  it('have a speed of their own when they are weapons, within their type’s', () => {
    for (const type of ['spear', 'dagger'] as const) {
      const made = Array.from({ length: 60 }, (_, i) => draw(`speed/${i}`, { type })!.speed!);
      const [least, most] = WEAPONS[type].speeds;
      expect(Math.min(...made)).toBeGreaterThanOrEqual(least);
      expect(Math.max(...made)).toBeLessThanOrEqual(most);
      expect(new Set(made).size, type).toBeGreaterThan(5);
    }
    expect(draw('speed/hat', { type: 'hat' })!.speed).toBeUndefined();
  });

  it('have no part that does not go with the others', () => {
    const base = { types: ['shield'], covers: [], channels: [] } as const;
    const parts = partCatalog([
      { ...base, id: 'round', slot: 'face' },
      { ...base, id: 'kite', slot: 'face' },
      { ...base, id: 'hoop', slot: 'rim', goesWith: ['round'] },
    ]);
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const more = { level: 25, style, type: 'shield', rarity: 'legendary' } as const;
      const item = generateItem({ stream: gearStream(SEED, `hoop/${i}`), ...more }, parts, names)!;
      seen.add(item.parts.join());
      expect(itemProblems(item, parts)).toEqual([]);
      const wrong = { ...item, parts: ['kite', 'hoop'] };
      expect(itemProblems(wrong, parts)).toContain('part hoop does not go with the others');
    }
    expect([...seen].sort()).toEqual(['kite', 'round,hoop']);
  });

  const many = Array.from({ length: 1500 }, (_, i) =>
    draw(`many/${i}`, { level: 1 + (i % 50), people: i % 2 ? small : undefined }),
  ) as Item[];

  it('are the same for the same stream, however far it has run', () => {
    const a = draw('one');
    const used = gearStream(SEED, 'one');
    for (let i = 0; i < 7; i++) used.nextFloat();
    expect(generateItem({ stream: used, level: 25, style }, catalog, names)).toEqual(a);
    expect(draw('two')).not.toEqual(a);
    expect(
      generateItem({ stream: gearStream(4, 'one'), level: 25, style }, catalog, names),
    ).not.toEqual(a);
  });

  it('do not depend on the order of the manifest', () => {
    const turned = partCatalog([...catalog.parts].reverse());
    for (let i = 0; i < 30; i++) {
      const stream = gearStream(SEED, `order/${i}`);
      expect(generateItem({ stream, level: 25, style }, turned, names)).toEqual(draw(`order/${i}`));
    }
  });

  it('are valid against the catalog, in every slot, and round-trip through JSON', () => {
    const slots = new Set<string>();
    const types = new Set<string>();
    const ids = new Set<string>();
    many.forEach((item, i) => {
      expect(itemProblems(item, catalog, i % 2 ? small : undefined)).toEqual([]);
      expect(readItem(json(item))).toEqual({ item, notes: [] });
      expect(json(item)).toEqual(item);
      expect(item.wear).toBeLessThanOrEqual(RARITY[item.rarity].maxWear);
      slots.add(item.slot);
      types.add(item.type);
      ids.add(item.id);
    });
    expect(slots.size).toBe(SLOTS.length);
    expect(types.size).toBe(ITEM_TYPES.length);
    expect(ids.size).toBe(many.length);
  });

  it('take the slot, type and rarity asked for', () => {
    for (const slot of SLOTS) expect(draw(`slot/${slot}`, { slot })?.slot).toBe(slot);
    for (const type of ITEM_TYPES)
      for (const rarity of RARITIES) {
        const item = draw(`type/${type.id}`, { type: type.id, rarity })!;
        expect(itemProblems(item, catalog)).toEqual([]);
        expect(item.rarity).toBe(rarity);
      }
    expect(draw('x', { type: 'sword', slot: 'head' })).toBeNull();
    expect(draw('x', { type: 'nothing' })).toBeNull();
  });

  it('are null where the catalog has no parts for the people', () => {
    expect(draw('feet', { slot: 'feet', people: large })).toBeNull();
    expect(
      generateItem({ stream: gearStream(1, 'x'), level: 1, style }, partCatalog([]), names),
    ).toBe(null);
    for (let i = 0; i < 100; i++)
      expect(draw(`large/${i}`, { people: large })?.slot).not.toBe('feet');
  });

  it('differ in wear at every tier, whatever the style’s bias', () => {
    for (const wearBias of [-0.3, 0.3])
      for (const rarity of RARITIES) {
        const worn = new Set<number>();
        for (let i = 0; i < 60; i++)
          worn.add(draw(`wear/${i}`, { rarity, style: { ...style, wearBias } })!.wear);
        expect(worn.size).toBeGreaterThan(5);
      }
  });

  it('grow with level and rarity', () => {
    const armor = (level: number, rarity: Rarity): number =>
      draw('grow', { type: 'cuirass', level, rarity })!.stats.armor!;
    expect(armor(20, 'common')).toBeGreaterThan(armor(1, 'common'));
    expect(armor(50, 'legendary')).toBeGreaterThan(armor(50, 'common'));
  });
});

describe('rarity', () => {
  const N = 20000;
  const count = (level: number): Record<Rarity, number> => {
    const r = gearStream(SEED, `rarity/${level}`);
    const n = Object.fromEntries(RARITIES.map((x) => [x, 0])) as Record<Rarity, number>;
    for (let i = 0; i < N; i++) n[rollRarity(r, level)]++;
    return n;
  };

  it('follows the table over many draws', () => {
    const n = count(50);
    const total = RARITIES.reduce((s, x) => s + RARITY[x].weight, 0);
    for (const x of RARITIES) {
      const p = RARITY[x].weight / total;
      // Within five standard deviations of the binomial.
      expect(Math.abs(n[x] / N - p)).toBeLessThan(5 * Math.sqrt((p * (1 - p)) / N));
    }
  });

  it('keeps the high tiers from low levels', () => {
    const n = count(2);
    expect([n.rare, n.epic, n.legendary]).toEqual([0, 0, 0]);
    expect(n.uncommon).toBeGreaterThan(0);
    for (const level of [0, -5]) expect(RARITIES).toContain(rollRarity(gearStream(1, 'a'), level));
  });
});

describe('names', () => {
  it('are varied and follow the rarity', () => {
    for (const rarity of RARITIES) {
      const seen = new Set<string>();
      for (let i = 0; i < 300; i++) {
        const { name } = draw(`name/${i}`, { rarity })!;
        expect(name).toMatch(/^[A-Z]/);
        expect(name).not.toMatch(/undefined| {2}|^ | $/);
        seen.add(name);
      }
      expect(seen.size).toBeGreaterThan(rarity === 'common' ? 80 : 200);
    }
  });

  it('name a common piece by its state and stuff, a legendary one by itself', () => {
    const plain = draw('gloves', { type: 'gloves', rarity: 'common' })!.name;
    expect(plain).toMatch(/^\w+ Leather (Gloves|Grips)$/);
    expect(draw('gloves', { type: 'gloves', rarity: 'legendary' })!.name).toMatch(/^\S+, the /);
  });

  it('differ by culture', () => {
    const say = (id: string): string[] => {
      const source = phonemeNameSource(SEED, id);
      return Array.from({ length: 20 }, (_, i) => source.proper(gearStream(SEED, `say/${i}`)));
    };
    expect(say('a')).toEqual(say('a'));
    expect(say('a')).not.toEqual(say('b'));
  });
});

describe('materials and styles', () => {
  it('are muted, and every kind has some', () => {
    for (const kind of MATERIAL_KINDS) expect(materialsOf(kind).length).toBeGreaterThan(2);
    for (const m of Object.values(DYE_MATERIALS)) {
      expect(m.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(chroma(m.color)).toBeLessThan(m.kind === 'gem' ? 0.5 : 0.42);
    }
  });

  it('fade with wear and resolve every channel', () => {
    const fresh = wornMaterial('cloth.madder', 0)!;
    const old = wornMaterial('cloth.madder', 1)!;
    expect(fresh.color).toBe(DYE_MATERIALS['cloth.madder'].color);
    expect(chroma(old.color)).toBeLessThan(chroma(fresh.color));
    expect(wornMaterial('constructor', 0)).toBeNull();
    const item = draw('palette', { type: 'cuirass', rarity: 'legendary' })!;
    const palette = itemPalette(item);
    expect(Object.keys(palette.channels)).toHaveLength(4);
    expect(palette.trim?.color).toMatch(/^#[0-9a-f]{6}$/);
    const bare = itemPalette({ materials: {}, wear: 0, trim: 'none' });
    expect(bare.trim).toBeNull();
    expect(bare.channels.metal).toEqual(bare.channels.primary);
  });

  it('derive a style from the seed and id', () => {
    expect(deriveStyle(SEED, 'stub-culture')).toEqual(style);
    expect(json(style)).toEqual(style);
    expect(deriveStyle(SEED, 'other')).not.toEqual({ ...style, id: 'other' });
    expect(deriveStyle(SEED, 'x', 'faction').kind).toBe('faction');
    for (let i = 0; i < 200; i++) {
      const s = deriveStyle(i, 'c');
      expect(json(s)).toEqual(s);
      for (const kind of MATERIAL_KINDS)
        for (const id of s.palette[kind]) expect(DYE_MATERIALS[id].kind).toBe(kind);
    }
  });

  it('show in the gear: most cloaks take the style’s cloth', () => {
    let own = 0;
    for (let i = 0; i < 400; i++)
      if (style.palette.cloth.includes(draw(`dye/${i}`, { type: 'cloak' })!.materials.primary!))
        own++;
    expect(own / 400).toBeGreaterThan(0.7);
  });
});

describe('outfits', () => {
  const outfit = (key: string, more: Partial<Parameters<typeof generateOutfit>[0]> = {}) =>
    generateOutfit({ stream: gearStream(SEED, key), level: 15, style, ...more }, catalog, names);

  it('are deterministic, valid and round-trip', () => {
    for (let i = 0; i < 150; i++) {
      const o = outfit(`o/${i}`);
      expect(o.missing).toEqual([]);
      expect(outfit(`o/${i}`)).toEqual(o);
      for (const slot of SLOTS) {
        const item = o.equipment.items[slot];
        if (item) expect(itemProblems(item, catalog)).toEqual([]);
      }
      expect(readEquipment(json(o.equipment))).toEqual({
        equipment: o.equipment,
        loose: [],
        notes: [],
      });
    }
  });

  it('keep to the weight and weapon asked for', () => {
    const o = outfit('plate', { weight: 'plate', weapon: 'oneHanded', offHand: 'oneHanded' });
    expect(o.equipment.items.chest?.armorWeight).toBe('plate');
    expect(o.equipment.items.offHand?.weaponClass).toBe('oneHanded');
    expect(outfit('none', { weapon: 'none' }).equipment.items.mainHand).toBeUndefined();
    for (const weapon of WEAPON_CLASSES) {
      const { items } = outfit(`w/${weapon}`, { weapon }).equipment;
      expect(items.mainHand?.weaponClass).toBe(weapon);
      if (weapon !== 'oneHanded') expect(items.offHand).toBeUndefined();
      if (weapon === 'bow') expect(items.back?.type).toBe('quiver');
    }
  });

  it('draw only weapons the catalog has, and say so when one was asked for', () => {
    const has = (types: string[]) =>
      partCatalog(
        catalog.parts.filter((p) => {
          const type = itemType(p.types[0])!;
          return !(type.weaponClass || type.offHandClass) || types.includes(type.id);
        }),
      );
    const arm = (types: string[], i: number, more = {}) =>
      generateOutfit(
        { stream: gearStream(SEED, `arm/${i}`), level: 15, style, ...more },
        has(types),
        names,
      );
    const off = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const { equipment, missing } = arm(['sword', 'tome'], i);
      expect(missing).toEqual([]);
      expect(equipment.items.mainHand?.type).toBe('sword');
      off.add(equipment.items.offHand?.type ?? 'none');
    }
    expect([...off].sort()).toEqual(['none', 'sword', 'tome']);
    expect(arm(['sword'], 0, { weapon: 'staff' }).missing).toEqual(['mainHand']);
    expect(arm(['sword'], 0, { weapon: 'oneHanded', offHand: 'shield' }).missing).toEqual([
      'offHand',
    ]);
    expect(arm([], 0).missing).toContain('mainHand');
  });

  it('leave out what a people cannot wear', () => {
    const o = outfit('large', { people: large });
    expect(o.missing).toEqual(['feet']);
    expect(o.equipment.items.feet).toBeUndefined();
    expect(canMake(catalog, itemType('boots')!, large)).toBe(false);
  });
});

describe('the peoples of the character system', () => {
  it('are dressed by their own bans', () => {
    for (const people of PEOPLES) {
      for (let i = 0; i < 20; i++) {
        const { equipment } = generateOutfit(
          { stream: gearStream(SEED, `people/${i}`), level: 15, style, people },
          bare,
          names,
        );
        for (const slot of people.forbidden.slots)
          expect(equipment.items[slot as Slot]).toBeUndefined();
        for (const item of Object.values(equipment.items))
          expect(itemProblems(item, bare, people)).toEqual([]);
      }
    }
  });
});

describe('the reader', () => {
  it('never throws and leaves out what is no item', () => {
    const good = json(draw('read')!);
    for (const raw of [
      undefined,
      null,
      3,
      'x',
      [],
      {},
      { ...good, v: 9 },
      { ...good, id: 4 },
      { ...good, type: 'spoon' },
    ]) {
      const read = readItem(raw);
      expect(read.item).toBeNull();
      expect(read.notes).toHaveLength(1);
    }
  });

  it('mends what it can, with notes', () => {
    const good = json(draw('mend', { type: 'sword' })!);
    const { item, notes } = readItem({
      ...good,
      slot: 'head',
      wear: 7,
      rarity: 'mythic',
      trim: 5,
      level: 'high',
      parts: ['a', 2],
      materials: { primary: 'metal.none', metal: 'metal.iron' },
      stats: { damage: -3, armor: NaN, luck: 4 },
    });
    expect(item).toMatchObject({
      slot: 'mainHand',
      wear: 1,
      rarity: 'common',
      trim: 'none',
      level: 1,
      parts: ['a'],
      materials: { metal: 'metal.iron' },
      stats: { damage: 0 },
    });
    // Parts, one material, rarity, trim, the stats, level.
    expect(notes).toHaveLength(6);
  });

  it('says so for every field it has to replace', () => {
    const good = json(draw('field', { type: 'sword' })!);
    for (const bad of [
      { wear: 'x' },
      { trim: 'x' },
      { materials: 4 },
      { stats: [] },
      { stats: { damage: 'x' } },
      { name: 3 },
    ]) {
      const { item, notes } = readItem({ ...good, ...bad });
      expect(item).not.toBeNull();
      expect(notes).toHaveLength(1);
    }
  });

  it('hands back an item from a slot this build does not have', () => {
    const helm = json(draw('ring', { type: 'helm' })!);
    const read = readEquipment({ v: 1, items: { finger: helm }, drawn: false });
    expect(read.equipment.items).toEqual({});
    expect(read.loose).toEqual([helm]);
    expect(read.notes).toHaveLength(1);
  });

  it('reads broken equipment, and hands back what cannot be worn', () => {
    for (const raw of [4, [], {}, { v: 1 }, { v: 2, items: {} }]) {
      const read = readEquipment(raw);
      expect(read.equipment.items).toEqual({});
      expect(read.notes).toHaveLength(1);
    }
    expect(readEquipment(undefined).notes).toEqual([]);
    expect(readEquipment(null).notes).toEqual([]);
    const bow = draw('bow', { type: 'bow' })!;
    const shield = draw('shield', { type: 'shield' })!;
    const boots = draw('boots', { type: 'boots' })!;
    const read = readEquipment(
      json({ v: 1, drawn: 'yes', items: { mainHand: bow, offHand: shield, head: boots, tail: 3 } }),
    );
    expect(read.equipment).toEqual({ v: 1, items: { mainHand: bow }, drawn: false });
    expect(read.loose).toEqual([boots, shield]);
    expect(read.notes).toHaveLength(3);
  });
});
