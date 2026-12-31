/** The bars a player fills (WP-2.244): what stands where, the book, the edits, and what is kept. */
import { describe, expect, it } from 'vitest';
import {
  BAR_PLACES,
  bookOf,
  has,
  homesOf,
  isDeed,
  learn,
  move,
  NO_BARS,
  PLACES,
  put,
  readBars,
} from '../src/game/bars';
import { aim, bind, comboOf, isHeld, mayBind, readBinds, unbind, WHOMS } from '../src/game/bars';
import type { Bars, Deed, Having } from '../src/game/bars';
import { armorWorn, CLASS_IDS } from '../src/game/classes';
import type { ClassId } from '../src/game/classes';
import { arm, Combat } from '../src/game/combat';
import type { StyleMode } from '../src/game/combat';
import { BarsStore } from '../src/app/proving/barsStore';
import { Deeds } from '../src/app/proving/deedView';

const HELD: Partial<Record<ClassId, readonly string[]>> = {
  mage: ['staff'],
  summoner: ['staff'],
  priest: ['mace'],
  shaman: ['mace'],
  archer: ['bow'],
};

/** The player as one of a class, with what it may take in hand. */
function player(id: ClassId, level = 50, styles: StyleMode = 'lines', weapons = HELD[id]) {
  const combat = new Combat({ seed: 1, attempt: 1, styles });
  combat.add(combat.playerSpec());
  const of = { class: id, level, people: 'human' };
  const shield = id === 'tank' || id === 'priest' || id === 'shaman';
  arm(combat, 'player', of as never, {
    weapons: (weapons ?? ['sword']) as never,
    shield,
    armor: armorWorn(of as never, undefined),
  });
  const said: string[] = [];
  const deeds = new Deeds(combat, 'player', {
    swap: () => said.push('swap'),
    refuse: (text) => said.push(text),
  });
  if (id === 'archer') deeds.other = weapons ? 'Bow' : 'Spear';
  return { combat, deeds, said };
}
const all = (h: Having): Deed[] => bookOf(h).flatMap((c) => c.deeds);

describe('what stands on a new character’s bars', () => {
  it.each(CLASS_IDS)('%s: each thing on a place of its own, and all of them in the book', (id) => {
    for (const level of [1, 5, 20, 50]) {
      const { having } = player(id, level).deeds;
      const homes = homesOf(having);
      expect(new Set(homes.map(([, at]) => at)).size, `${level}`).toBe(homes.length);
      expect(new Set(homes.map(([d]) => d)).size).toBe(homes.length);
      for (const [d, at] of homes) {
        expect(at).toBeLessThan(PLACES);
        expect(has(having, d), d).toBe(true);
      }
      const { bars, added } = learn(NO_BARS, homes);
      expect(added.map(([d, at]) => [d, at])).toEqual(homes);
      expect(bars.places.filter(Boolean)).toHaveLength(homes.length);
    }
  });

  it('keeps the keys as they were', () => {
    const at = (id: ClassId, n: number, weapons?: readonly string[]) =>
      learn(NO_BARS, homesOf(player(id, 50, 'lines', weapons ?? HELD[id]).deeds.having)).bars
        .places[n];
    expect([0, 1, 2, 3, 4].map((n) => at('tank', n))).toEqual([
      'slot:plain',
      'slot:place',
      'slot:answer',
      'slot:follow',
      'ability:secondWind',
    ]);
    expect([5, 6, 7].map((n) => at('tank', n))).toEqual([
      'care:guard',
      'care:protect',
      'care:intercept',
    ]);
    expect(at('lightTank', 8)).toBe('surge');
    // The Runemaster's fourth spell and _Quick Cast_ had one key between them (4).
    expect([at('mage', 3), at('mage', 8)]).toEqual(['spell:shardBurst', 'quick']);
    expect(at('summoner', 3)).toBe('quick');
    expect(at('archer', 5)).toBe('swap');
    expect(at('priest', 9)).toBe('buffs');
    // Minus and equals, beside the letters.
    expect(at('priest', BAR_PLACES + 7)).toBe('rally');
    expect(at('tank', BAR_PLACES + 9)).toBe('free');
  });

  it('has the two abilities for who strikes at once', () => {
    const { having } = player('tank', 50, 'atOnce').deeds;
    expect(homesOf(having).slice(0, 2)).toEqual([
      ['ability:strike', 0],
      ['ability:hamstring', 1],
    ]);
  });
});

describe('the book', () => {
  it.each(CLASS_IDS)('%s: every spell and every style, once, and each can be read back', (id) => {
    const { deeds } = player(id);
    const { having } = deeds;
    const deedsOf = all(having);
    expect(new Set(deedsOf).size).toBe(deedsOf.length);
    for (const s of having.spec.spells ?? []) expect(deedsOf).toContain(`spell:${s.id}`);
    for (const c of bookOf(having)) expect(c.deeds.length).toBeGreaterThan(0);
    for (const d of deedsOf) {
      expect(isDeed(d), d).toBe(true);
      const { name, look } = deeds.view(d, 'Alt 3');
      expect(name, d).not.toMatch(/^$|undefined|:/);
      expect(look.title, d).toContain('(Alt 3)');
    }
    // No two of them are called the same.
    expect(new Set(deedsOf.map((d) => deeds.title(d))).size).toBe(deedsOf.length);
  });

  it('is done from any place, or says why not', () => {
    for (const id of CLASS_IDS) {
      const { combat, deeds, said } = player(id);
      for (const d of all(deeds.having)) expect(() => deeds.act(d), `${id} ${d}`).not.toThrow();
      expect(said).not.toContain('You cannot do that now');
      // A style is held for the next swing by its own name.
      const [style] = deeds.having.spec.styles?.filter((s) => !s.opens) ?? [];
      if (!style || !has(deeds.having, `style:${style.id}`)) continue;
      const { held } = combat.get('player');
      deeds.act(`style:${style.id}`);
      expect(combat.get('player').held !== held || held === style.id).toBe(true);
    }
  });

  it('is refused what one has no more, and keeps its name', () => {
    const { deeds, said } = player('mage');
    deeds.act('care:guard');
    expect(said).toEqual(['You cannot do that now']);
    const { name, look } = player('tank').deeds.view('spell:shardStrike', '1');
    expect([name, look.short]).toEqual(['Shard strike', true]);
  });
});

describe('filling the bars', () => {
  const start = (): Bars => put(put(NO_BARS, 0, 'quick'), 11, 'surge');

  it('puts, moves, exchanges and clears', () => {
    let b = start();
    b = move(b, 0, 29);
    expect([b.places[0], b.places[29]]).toEqual([null, 'quick']);
    b = move(b, 29, 11);
    expect([b.places[29], b.places[11]]).toEqual(['surge', 'quick']);
    b = put(b, 11, null);
    expect(b.places.filter(Boolean)).toEqual(['surge']);
    expect(NO_BARS.places.every((p) => p === null)).toBe(true);
    for (const at of [-1, 30, 0.5]) {
      expect(put(b, at, 'quick')).toBe(b);
      expect(move(b, 29, at)).toBe(b);
    }
  });

  it('gives what is new its place, or the first free one, and never twice', () => {
    const b = put(NO_BARS, 4, 'swap');
    const one = learn(b, [
      ['quick', 4],
      ['surge', 8],
    ]);
    expect(one.added).toEqual([
      ['quick', 0],
      ['surge', 8],
    ]);
    // Taken off by the player it stays off.
    const off = put(one.bars, 0, null);
    expect(learn(off, [['quick', 4]])).toEqual({ bars: off, added: [] });
    const full = { places: NO_BARS.places.map((): Deed => 'free'), seen: [] };
    expect(learn(full, [['quick', 3]]).added).toEqual([['quick', null]]);
  });

  it('reads back what was written, and leaves out what it does not know', () => {
    const b = learn(NO_BARS, homesOf(player('shaman').deeds.having)).bars;
    expect(readBars(JSON.parse(JSON.stringify(b)))).toEqual(b);
    const odd = readBars({ places: ['quick', 'spell:gone', 7, 'toString'], seen: ['quick', 'x'] })!;
    expect(odd.places.filter(Boolean)).toEqual(['quick']);
    expect(odd.places).toHaveLength(PLACES);
    expect(odd.seen).toEqual(['quick']);
    for (const raw of [null, undefined, 7, {}, { places: {} }]) expect(readBars(raw)).toBeNull();
  });

  it('is kept for each class, with the bars that are hidden', () => {
    const kept = new Map<string, string>();
    const storage = () => ({
      getItem: (k: string) => kept.get(k) ?? null,
      setItem: (k: string, v: string) => void kept.set(k, v),
    });
    const store = new BarsStore(storage);
    store.set('mage', start());
    store.toggle(2);
    store.setBinds('priest', [{ keys: 'Shift+KeyE', deed: 'spell:greatHeal', on: 'under' }]);
    const again = new BarsStore(storage);
    expect(again.get('mage')).toEqual(start());
    expect(again.get('tank')).toBeNull();
    expect(again.binds('priest').map((b) => b.on)).toEqual(['under']);
    expect(again.binds('mage')).toEqual([]);
    expect([...again.hidden]).toEqual([2]);
    again.set('mage', null);
    expect(new BarsStore(storage).get('mage')).toBeNull();
    for (const [k] of kept) kept.set(k, '{"bars": 7, "hidden": 3');
    expect(new BarsStore(storage).get('mage')).toBeNull();
    expect(new BarsStore(() => null).get('mage')).toBeNull();
  });
});

describe('a player’s own keys', () => {
  it('are written one way', () => {
    expect(comboOf({ code: 'KeyE' })).toBe('KeyE');
    expect(comboOf({ code: 'KeyE', shiftKey: true })).toBe('Shift+KeyE');
    expect(comboOf({ code: 'Digit1', ctrlKey: true, shiftKey: true })).toBe('Ctrl+Shift+Digit1');
    // AltGr.
    expect(comboOf({ code: 'Digit1', ctrlKey: true, altKey: true })).toBe('Alt+Digit1');
    expect(['ShiftLeft', 'ControlRight', 'AltLeft', 'KeyA'].map(isHeld)).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('are never the browser’s', () => {
    for (const k of ['Ctrl+KeyW', 'Ctrl+Shift+KeyN', 'Alt+F4', 'Escape', 'Shift+ShiftLeft', 'x+y'])
      expect(mayBind(k), k).toBe(false);
    for (const k of ['KeyF', 'Shift+KeyW', 'Alt+KeyW', 'Ctrl+Digit1', 'Numpad5', 'Minus'])
      expect(mayBind(k), k).toBe(true);
  });

  it('do one thing each', () => {
    const one = bind([], { keys: 'KeyF', deed: 'free', on: 'usual' });
    const two = bind(one, { keys: 'Shift+KeyE', deed: 'care:guard', on: 'tank' });
    const taken = bind(two, { keys: 'KeyF', deed: 'surge', on: 'usual' });
    expect(taken.map((b) => b.deed)).toEqual(['care:guard', 'surge']);
    expect(aim(taken, 'KeyF', 'assist')[1].on).toBe('assist');
    expect(unbind(taken, 'KeyF')).toHaveLength(1);
    expect(bind(one, { keys: 'Ctrl+KeyW', deed: 'surge', on: 'usual' })).toBe(one);
    expect(readBinds(JSON.parse(JSON.stringify(taken)))).toEqual(taken);
    const odd = [
      null,
      { keys: 'Escape', deed: 'free' },
      { keys: 'KeyF', deed: 'gone' },
      { keys: 'KeyG', deed: 'free', on: 'x' },
    ];
    expect(readBinds(odd)).toEqual([{ keys: 'KeyG', deed: 'free', on: 'usual' }]);
    expect(readBinds({})).toEqual([]);
  });

  it('go to whom they name', () => {
    const { combat, deeds, said } = player('priest');
    const mate = (id: string, cls: ClassId, hurt: number) => {
      const f = combat.add({ ...combat.playerSpec(), id, name: id });
      f.spec.class = cls;
      f.health = f.full * (1 - hurt);
      return { id, fighter: f };
    };
    const members = [
      mate('tank', 'tank', 0.1),
      mate('mage', 'mage', 0.6),
      mate('archer', 'archer', 0),
    ];
    const foe = combat.add({ ...combat.playerSpec(), id: 'foe', name: 'foe', side: 'hostile' });
    const [tank] = members;
    tank.fighter.target = 'foe';
    deeds.group = { members, assist: tank.fighter, byWeakness: () => [] } as never;
    const to = (on: (typeof WHOMS)[number], deed: Deed = 'spell:smallHeal') => {
      const me = combat.get('player');
      me.casting = null;
      me.gcdUntil = 0;
      deeds.press(deed, on);
      return (me.casting as { target: string } | null)?.target ?? said.splice(0).at(-1);
    };
    expect(to('usual')).toBe('mage');
    expect(to('tank')).toBe('tank');
    expect(to('me')).toBe('player');
    expect(to('weakest')).toBe('mage');
    expect(to('chosen')).toBe('No friend chosen');
    deeds.choose('archer');
    expect(to('chosen')).toBe('archer');
    expect(to('weakest')).toBe('mage');
    deeds.under = () => 'tank';
    expect(to('under')).toBe('tank');
    deeds.under = () => null;
    expect(to('under')).toBe('archer');
    // The main assist's target becomes one's own.
    deeds.press('slot:plain', 'assist');
    expect(combat.get('player').target).toBe(foe.id);
    expect(deeds.whoms('spell:groupHeal')).toEqual(['usual']);
    expect(deeds.whoms('spell:raise')).not.toContain('me');
  });
});
