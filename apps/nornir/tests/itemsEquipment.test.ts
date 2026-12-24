/** Wearing and holding gear (P-051): the rules of equip, sockets, active weapon, hidden regions. */
import { describe, expect, it } from 'vitest';
import {
  activeOffHand,
  activeWeapon,
  coveredRegions,
  deriveStyle,
  emptyEquipment,
  equip,
  gearStream,
  generateItem,
  MAIN_HAND_SOCKETS,
  partFitsPeople,
  partIdFitsPeople,
  phonemeNameSource,
  setDrawn,
  socketedItems,
  SOCKETS,
  stubPartCatalog,
  unequip,
  WEAPON_CLASSES,
} from '../src/game/items';
import type { Equipment, EquipOptions, Item, Part } from '../src/game/items';

const catalog = stubPartCatalog();
const style = deriveStyle(7, 'c');
const names = phonemeNameSource(7, 'c');
let n = 0;
const make = (type: string): Item =>
  generateItem({ stream: gearStream(7, `e/${n++}`), level: 10, type, style }, catalog, names)!;
const wear = (e: Equipment, item: Item, o?: EquipOptions): { e: Equipment; off: Item[] } => {
  const r = equip(e, item, o);
  if (!r.ok) throw new Error(r.reason);
  return { e: r.equipment, off: r.displaced };
};
const reason = (e: Equipment, item: Item, o?: EquipOptions): string => {
  const r = equip(e, item, o);
  return r.ok ? 'ok' : r.reason;
};

describe('equip', () => {
  it('puts a piece in its slot, hands back the old one and leaves its input alone', () => {
    const start = emptyEquipment();
    const [a, b] = [make('helm'), make('hood')];
    const one = wear(start, a);
    const two = wear(one.e, b);
    expect(start.items).toEqual({});
    expect(one.e.items.head).toBe(a);
    expect(two.off).toEqual([a]);
    expect(two.e.items.head).toBe(b);
  });

  it('refuses the wrong slot, the same item twice and an unknown type', () => {
    const helm = make('helm');
    expect(reason(emptyEquipment(), helm, { slot: 'feet' })).toBe('wrong-slot');
    expect(reason(emptyEquipment(), make('shield'), { slot: 'mainHand' })).toBe('wrong-slot');
    expect(reason(emptyEquipment(), make('sword'), { slot: 'back' })).toBe('wrong-slot');
    expect(reason(wear(emptyEquipment(), helm).e, helm)).toBe('already-worn');
    expect(reason(emptyEquipment(), { ...helm, type: 'spoon' })).toBe('unknown-type');
  });

  it('gives both hands to two-handed weapons, bows and staves', () => {
    for (const type of ['greatsword', 'bow', 'staff']) {
      const [sword, shield, big] = [make('sword'), make('shield'), make(type)];
      const armed = wear(wear(emptyEquipment(), sword).e, shield).e;
      const took = wear(armed, big);
      expect(took.off).toEqual([sword, shield]);
      expect(took.e.items.offHand).toBeUndefined();
      const back = wear(took.e, shield);
      expect(back.off).toEqual([big]);
      expect(back.e.items.mainHand).toBeUndefined();
      expect(reason(armed, make(type), { slot: 'offHand' })).toBe('needs-both-hands');
    }
  });

  it('takes a second one-handed weapon only beside a first', () => {
    const [a, b] = [make('sword'), make('dagger')];
    expect(reason(emptyEquipment(), b, { slot: 'offHand' })).toBe('needs-main-weapon');
    expect(reason(wear(emptyEquipment(), make('bow')).e, b, { slot: 'offHand' })).toBe(
      'needs-main-weapon',
    );
    const both = wear(wear(emptyEquipment(), a).e, b, { slot: 'offHand' }).e;
    const left = unequip(both, 'mainHand');
    expect(left).toMatchObject({ ok: true, displaced: [a] });
    if (left.ok) expect(left.equipment.items).toEqual({ mainHand: b });
    expect(unequip(emptyEquipment(), 'mainHand')).toEqual({ ok: false, reason: 'empty' });
  });

  it('keeps to the peoples a part is made for', () => {
    const boots = make('boots');
    expect(reason(emptyEquipment(), boots, { people: { id: 'stub-large' }, catalog })).toBe(
      'people',
    );
    expect(reason(emptyEquipment(), boots, { people: { id: 'stub-small' }, catalog })).toBe('ok');
    const barred = { id: 'x', forbidden: { slots: ['feet'], parts: [] } };
    expect(reason(emptyEquipment(), boots, { people: barred })).toBe('people');
    const picky = { id: 'x', forbidden: { slots: [], parts: [make('helm').parts[0]] } };
    const helm = { ...make('helm'), parts: [...picky.forbidden.parts] };
    expect(reason(emptyEquipment(), helm, { people: picky, catalog })).toBe('people');
    // One of a shape of its own wears what names it, and holds what it likes.
    const own = { id: 'x', forbidden: { slots: [], parts: [], others: true } };
    const part = (more: Partial<Part>): Part => ({
      id: 'p',
      slot: 'base',
      types: ['boots'],
      covers: [],
      channels: [],
      ...more,
    });
    expect(partFitsPeople(part({}), own)).toBe(false);
    expect(partFitsPeople(part({ peoples: ['y'] }), own)).toBe(false);
    expect(partFitsPeople(part({ peoples: ['y', 'x'] }), own)).toBe(true);
    expect(partFitsPeople(part({ types: ['sword'], slot: 'blade' }), own)).toBe(true);
    expect(partFitsPeople(part({ types: ['pack'] }), own)).toBe(true);
    // A part known by its id alone is told by its name.
    expect(partIdFitsPeople('p', 'boots', own)).toBe(false);
    expect(partIdFitsPeople('p', 'boots', own, catalog)).toBe(false);
    expect(partIdFitsPeople('x.p', 'boots', own)).toBe(true);
    expect(partIdFitsPeople('p', 'sword', own)).toBe(true);
    expect(partIdFitsPeople('p', 'boots', { id: 'y' })).toBe(true);
    const renamed = { ...boots, parts: ['gone'] };
    expect(reason(emptyEquipment(), renamed, { people: { id: 'stub-large' }, catalog })).toBe('ok');
  });
});

describe('what the body and its animation read', () => {
  it('hides the regions the worn parts cover, in the body’s order', () => {
    expect(coveredRegions(emptyEquipment(), catalog).size).toBe(0);
    let e = wear(emptyEquipment(), make('boots')).e;
    e = wear(e, make('tunic')).e;
    e = wear(e, make('sword')).e;
    expect([...coveredRegions(e, catalog)]).toEqual(['shoulders', 'torso', 'upperArms', 'feet']);
  });

  it('names the active weapon class, unarmed when empty or sheathed', () => {
    expect(activeWeapon(setDrawn(emptyEquipment(), true))).toBe('unarmed');
    let e = wear(emptyEquipment(), make('sword')).e;
    e = wear(e, make('tome')).e;
    expect([activeWeapon(e), activeOffHand(e)]).toEqual(['unarmed', null]);
    e = setDrawn(e, true);
    expect([activeWeapon(e), activeOffHand(e)]).toEqual(['oneHanded', 'focus']);
  });

  it('hangs held items from their sockets, no two on one', () => {
    let e = wear(emptyEquipment(), make('sword')).e;
    e = wear(e, make('axe'), { slot: 'offHand' }).e;
    e = wear(e, make('pack')).e;
    const at = (x: Equipment): string[] => socketedItems(x).map((s) => s.socket);
    expect(at(e)).toEqual(['hip_l', 'hip_r', 'back_low']);
    expect(at(setDrawn(e, true))).toEqual(['hand_r', 'hand_l', 'back_low']);
    for (const c of WEAPON_CLASSES) {
      expect(SOCKETS).toContain(MAIN_HAND_SOCKETS[c].drawn);
      expect(SOCKETS).toContain(MAIN_HAND_SOCKETS[c].sheathed);
    }
  });
});
