/** The main window (WP-2.264): what its pages say of every class, and what is carried, worn and put on the bars. */
import { keyList } from '../src/app/interface/keyList';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_BINDINGS, TAB_ACTIONS, withInterface } from '../src/app/input/actions';
import type { TabAction } from '../src/app/input/actions';
import { ICONS } from '../src/app/interface/icons';
import { Bag } from '../src/app/proving/bag';
import { Deeds } from '../src/app/proving/deedView';
import { itemFacts, itemLook, kindOf } from '../src/app/proving/itemLook';
import { MainPages, NOT_IN_HAND } from '../src/app/proving/mainPages';
import { has, isDeed, itemDeed, itemOf, NO_BARS, put, readBars } from '../src/game/bars';
import { defaultPlayer } from '../src/game/character/player';
import type { PlayerCharacter } from '../src/game/character/player';
import { armorWorn, CLASS_IDS, trainable } from '../src/game/classes';
import type { ClassId } from '../src/game/classes';
import { arm, Combat } from '../src/game/combat';
import { carriedItem, ITEM_TYPES, putOn, SLOTS, stubPartCatalog, takeOff } from '../src/game/items';
import type { Carried, Item } from '../src/game/items';

afterEach(() => vi.restoreAllMocks());

const HELD: Partial<Record<ClassId, string>> = {
  mage: 'staff',
  summoner: 'staff',
  priest: 'mace',
  shaman: 'mace',
  archer: 'bow',
};

/** The pages of one of a class, with a bag of samples. */
function window_(id: ClassId, level: number, trains?: string) {
  const combat = new Combat({ seed: 1, attempt: 1, styles: 'lines' });
  combat.add(combat.playerSpec());
  const of = { class: id, level, people: 'human', trains } as never;
  arm(combat, 'player', of, {
    weapons: [HELD[id] ?? 'sword'] as never,
    shield: id === 'tank' || id === 'priest',
    armor: armorWorn(of, undefined),
  });
  const said: string[] = [];
  const deeds = new Deeds(combat, 'player', {
    swap: () => undefined,
    refuse: (text) => said.push(text),
  });
  let character: PlayerCharacter = defaultPlayer();
  // In the hands as in the fight.
  const { equipment } = character;
  const { mainHand, offHand: _, ...rest } = equipment.items;
  const type = HELD[id] ?? 'sword';
  const shield = ITEM_TYPES.find((t) => t.slot === 'offHand')!;
  if (mainHand)
    character = {
      ...character,
      equipment: {
        ...equipment,
        items: {
          ...rest,
          mainHand: { ...mainHand, type } as Item,
          ...(id === 'tank' || id === 'priest'
            ? { offHand: { ...mainHand, id: 'a-shield', slot: 'offHand', type: shield.id } as Item }
            : {}),
        },
      },
    };
  const bag = new Bag({ character: () => character, change: (c) => (character = c) });
  bag.fill(stubPartCatalog());
  deeds.bag = bag;
  const train = vi.fn();
  const ask = vi.fn();
  const pages = new MainPages({
    fight: {
      combat,
      playerClass: of,
      ready: 'full',
      follow: () => undefined,
      hud: { deeds, bare: false },
    } as never,
    bag,
    character: () => character,
    keysOf: (deed) => (deed === 'face' ? '7' : ''),
    refuse: (text) => said.push(text),
    train,
    script: () => undefined,
    ask,
    keyOf: (a) => (a === 'look' ? 'Alt I' : ''),
    isOn: (a) => (a === 'sky' ? false : null),
    keys: () => keyList(withInterface(DEFAULT_BINDINGS), [['F2', 'A note']]),
  });
  return { ask, pages, deeds, bag, said, train, worn: () => character.equipment };
}
const cardsOf = (pages: MainPages, tab: TabAction) => pages.page(tab).flatMap((s) => s.cards);

describe('the eight pages', () => {
  it.each(CLASS_IDS)('%s: each page speaks at every level, and its buttons fit a slot', (id) => {
    for (const level of [1, 20, 50]) {
      const { pages } = window_(id, level);
      for (const tab of TAB_ACTIONS) {
        const sections = pages.page(tab);
        expect(sections.length, tab).toBeGreaterThan(0);
        const cards = sections.flatMap((s) => s.cards);
        expect(new Set(cards.map((c) => c.id)).size, `${tab}: ids`).toBe(cards.length);
        for (const c of cards) {
          expect(ICONS[c.icon], `${tab}: ${c.id}: ${c.icon}`).toBeDefined();
          expect(c.name, `${tab}: ${c.id}`).not.toBe('');
          expect(`${c.name}${c.line}${c.side}`).not.toMatch(/undefined|NaN|null|\[object/);
          if (c.share !== undefined) expect(c.share).toBeGreaterThanOrEqual(0);
          if (c.share !== undefined) expect(c.share).toBeLessThanOrEqual(1);
          if (c.button) expect(isDeed(c.button), String(c.button)).toBe(true);
          const more = pages.more(c.id);
          expect(more, c.id).not.toBeNull();
          expect([more!.lead, ...more!.facts].join()).not.toMatch(/undefined|NaN|null|\[object/);
        }
      }
    }
  });

  it.each(CLASS_IDS)('%s: what is a button can be done, and what is not learned is none', (id) => {
    const { pages, deeds } = window_(id, 20);
    for (const tab of ['abilities', 'styles', 'magic'].map((t) => tabOf(t)))
      for (const c of cardsOf(pages, tab)) {
        if (c.button && !pages.more(c.id)!.facts.includes(NOT_IN_HAND))
          expect(has(deeds.having, c.button as never), c.id).toBe(true);
        if (c.later) expect(c.button, c.id).toBeFalsy();
      }
  });

  it('has a section for each line of blows, and that of the weapon in hand stands open', () => {
    const { pages } = window_('lightTank', 50);
    const folds = pages.page(tabOf('styles')).filter((s) => s.folds);
    expect(folds.map((s) => s.name)).toEqual(['Sword', 'Axe', 'Hammer', 'Left axe', 'Parry']);
    expect(folds.filter((s) => s.folds === 'open').map((s) => s.name)).toEqual(['Sword']);
    expect(folds.at(-1)).toMatchObject({ note: 'no styles', cards: [{ id: 'parrying' }] });
    const magic = window_('shaman', 50).pages.page(tabOf('magic'));
    expect(magic.map((s) => s.name)).toEqual([
      'The best one now',
      'By level',
      'Mending',
      'Augmentation',
      'Subterranean',
    ]);
  });

  it('marks the bag, and nothing else, as a sample', () => {
    const { pages } = window_('tank', 50);
    const samples = TAB_ACTIONS.flatMap((t) => pages.page(t).filter((s) => s.sample));
    expect(samples.map((s) => s.name)).toEqual(['Bag']);
  });

  it('says where a thing stands on the bars', () => {
    const { pages } = window_('tank', 50);
    const face = cardsOf(pages, tabOf('abilities')).find((c) => c.button === 'face');
    expect(face?.keys).toBe('7');
  });

  it('sends a caster’s points to another line, and says what the line gives', () => {
    const { pages, train } = window_('priest', 50, trainable('priest')[0]);
    const lines = cardsOf(pages, tabOf('specialization'));
    const other = lines.find((c) => c.later && pages.more(c.id)!.acts.length)!;
    expect(other).toBeDefined();
    pages.does(other.id, pages.more(other.id)!.acts[0].id);
    expect(train).toHaveBeenCalledOnce();
  });
});

/** A tab by the end of its action's name. */
function tabOf(name: string): TabAction {
  const tab = TAB_ACTIONS.find((t) => t.toLowerCase().includes(name.slice(0, 5)));
  if (!tab) throw new Error(`No tab ${name}: ${TAB_ACTIONS.join()}`);
  return tab;
}

describe('what is carried', () => {
  const ids = ({ equipment, bag }: Carried) =>
    [...SLOTS.flatMap((s) => equipment.items[s] ?? []), ...bag].map((i) => i.id).sort();

  it('goes on and off, and nothing is lost or doubled', () => {
    const { bag, worn } = window_('tank', 50);
    let carried: Carried = { equipment: worn(), bag: bag.items };
    const all = ids(carried);
    expect(new Set(all).size).toBe(all.length);
    let changes = 0;
    for (let round = 0; round < 3; round++)
      for (const id of all) {
        const done = round === 1 ? takeOff(carried, id) : putOn(carried, id);
        if (!done.ok) continue;
        changes++;
        carried = done.carried;
        expect(ids(carried)).toEqual(all);
        expect(carriedItem(carried, id)?.id).toBe(id);
      }
    expect(changes).toBeGreaterThan(10);
  });

  it('a greatsword puts sword and shield into the bag', () => {
    const { bag, worn } = window_('tank', 50);
    const of = (type: string) =>
      [...bag.items, ...Object.values(worn().items as Record<string, Item>)].find(
        (i) => i?.type === type,
      )!.id;
    const sword = bag.items.find((i) => i.type === 'sword')!.id;
    expect(bag.wear(sword)).toBeNull();
    const shield = of('shield');
    if (!bag.wears(shield)) expect(bag.wear(shield)).toBeNull();
    expect(bag.wear(of('greatsword'))).toBeNull();
    expect(bag.wears(sword)).toBe(false);
    expect(bag.wears(shield)).toBe(false);
    expect(bag.items.map((i) => i.id)).toEqual(expect.arrayContaining([sword, shield]));
  });

  it('an axe goes into the left hand of those who train it, and nothing else does (D-1600)', () => {
    const left = (id: ClassId) => {
      const w = window_(id, 50);
      const sword = w.bag.items.find((i) => i.type === 'sword')!.id;
      expect(w.bag.wear(sword)).toBeNull();
      const inLeft = cardsOf(w.pages, 'tabInventory').filter((c) =>
        w.pages.more(c.id)?.acts.some((a) => a.id === 'left'),
      );
      return { ...w, inLeft };
    };
    const of = (id: ClassId) => left(id).inLeft.map((c) => c.line);
    expect(CLASS_IDS.filter((id) => of(id).length > 0)).toEqual(['lightTank', 'assassin']);
    expect(new Set(of('assassin'))).toEqual(new Set(['Axe']));
    const { inLeft, pages, worn } = left('assassin');
    pages.does(inLeft[0].id, 'left');
    const { mainHand, offHand } = worn().items;
    expect([mainHand?.type, offHand?.type]).toEqual(['sword', 'axe']);
  });

  it('refuses in words what cannot be done', () => {
    const { bag } = window_('tank', 50);
    expect(bag.wear('nothing-of-the-sort')).toBeTruthy();
    expect(bag.takeOff(bag.items[0].id)).toBeTruthy();
  });

  it('looks like something, whatever its type', () => {
    for (const { id, slot } of ITEM_TYPES) {
      const item = { id, type: id, slot, rarity: 'rare', stats: {} } as unknown as Item;
      expect(ICONS[itemLook(item).icon], id).toBeDefined();
      expect(kindOf(item)).not.toBe('');
      expect(itemFacts(item).join()).not.toMatch(/undefined|NaN/);
    }
  });
});

describe('an item on the bars', () => {
  it('is kept with them, and stands idle once it is gone', () => {
    const { bag, deeds } = window_('tank', 50);
    const deed = itemDeed(bag.items[0].id);
    expect(isDeed(deed)).toBe(true);
    expect(itemOf(deed)).toBe(bag.items[0].id);
    expect(readBars(JSON.parse(JSON.stringify(put(NO_BARS, 3, deed))))?.places[3]).toBe(deed);
    expect(has(deeds.having, deed)).toBe(true);
    expect(has(deeds.having, itemDeed('gone'))).toBe(false);
    expect(isDeed('item:')).toBe(false);
    expect(isDeed('item:<b>')).toBe(false);
  });

  it('is put on by its slot, and then says that it is worn', () => {
    const { bag, deeds, said } = window_('tank', 50);
    const helm = bag.items.find((i) => i.type === 'helm')!.id;
    deeds.act(itemDeed(helm));
    expect(bag.wears(helm)).toBe(true);
    expect(said).toEqual([]);
    expect(deeds.view(itemDeed(helm), '').look.held).toBe(true);
    deeds.act(itemDeed(helm));
    expect(bag.wears(helm)).toBe(true);
    expect(said).toHaveLength(1);
  });
});

describe('the Game tab', () => {
  it('opens what there is to set, by the action of its key', () => {
    const { pages, ask } = window_('tank', 10);
    const [settings] = pages.page('tabGame');
    const look = settings.cards.find((c) => c.name === 'Skin and size')!;
    expect(look.keys).toBe('Alt I');
    pages.does(look.id, 'do');
    expect(ask).toHaveBeenCalledWith('look');
  });

  it('lists the keys as they are, the page’s own at the end', () => {
    const lists = window_('tank', 10)
      .pages.page('tabGame')
      .filter((s) => s.keys);
    const all = new Map(lists.flatMap((s) => s.keys!.map((k) => [k.name, k.keys])));
    expect(all.get('Copy the view, for a report')).toBe('Alt P');
    expect(all.get('This page')).toBe('F1');
    expect(all.get('Sprint')).toBe('F');
    expect(lists.at(-1)!.keys).toEqual([{ name: 'A note', keys: 'F2' }]);
  });
});
