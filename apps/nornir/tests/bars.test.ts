/** The bars a player fills (WP-2.244): what stands where, the book, the edits, and what is kept. */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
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
  partsOf,
  placedFor,
  put,
  readBars,
} from '../src/game/bars';
import type { Bars, Deed, Having, Whom } from '../src/game/bars';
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

  it('has the way to the enemy first, then what one fights with', () => {
    const at = (id: ClassId, n: number, weapons?: readonly string[]) =>
      learn(NO_BARS, homesOf(player(id, 50, 'lines', weapons ?? HELD[id]).deeds.having)).bars
        .places[n];
    for (const id of CLASS_IDS) {
      expect(at(id, 0), id).toBe('engage');
      const third = [0, 1, 2, 3].map((n) => at(id, 2 * BAR_PLACES + n));
      expect(third, id).toEqual(['ability:secondWind', 'face', 'stick', 'follow']);
    }
    expect([1, 2, 3, 4].map((n) => at('tank', n))).toEqual([
      'slot:plain',
      'slot:place',
      'slot:answer',
      'slot:follow',
    ]);
    expect([5, 6, 7].map((n) => at('tank', n))).toEqual([
      'care:guard',
      'care:protect',
      'care:intercept',
    ]);
    expect(at('lightTank', 8)).toBe('surge');
    expect([at('mage', 4), at('mage', 8)]).toEqual(['spell:shardBurst', 'quick']);
    expect(at('summoner', 4)).toBe('quick');
    expect(at('archer', 5)).toBe('swap');
    expect(at('priest', 9)).toBe('buffs');
    // Minus and equals, beside the letters.
    expect(at('priest', BAR_PLACES + 7)).toBe('rally');
    expect(at('tank', BAR_PLACES + 9)).toBe('free');
  });

  it('has the two abilities for who strikes at once', () => {
    const { having } = player('tank', 50, 'atOnce').deeds;
    expect(homesOf(having).slice(0, 3)).toEqual([
      ['engage', 0],
      ['ability:strike', 1],
      ['ability:hamstring', 2],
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

  it('says on a place whom it is for, and keeps that', () => {
    const b = put(NO_BARS, 3, placedFor('spell:greatHeal', 'weakest'));
    expect(b.places[3]).toBe('spell:greatHeal@weakest');
    expect(partsOf(b.places[3]!)).toEqual({ deed: 'spell:greatHeal', on: 'weakest' });
    expect(partsOf(placedFor('quick', 'usual'))).toEqual({ deed: 'quick', on: 'usual' });
    expect(readBars(JSON.parse(JSON.stringify(b)))).toEqual(b);
    const odd = ['quick@nobody', 'quick@usual', 'quick@me@me', 'gone@me', 'quick@me'];
    expect(readBars({ places: odd, seen: [] })!.places.filter(Boolean)).toEqual(['quick@me']);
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
    const again = new BarsStore(storage);
    expect(again.get('mage')).toEqual(start());
    expect(again.get('tank')).toBeNull();
    expect([...again.hidden]).toEqual([2]);
    again.set('mage', null);
    expect(new BarsStore(storage).get('mage')).toBeNull();
    for (const [k] of kept) kept.set(k, '{"bars": 7, "hidden": 3');
    expect(new BarsStore(storage).get('mage')).toBeNull();
    expect(new BarsStore(() => null).get('mage')).toBeNull();
  });
});

describe('whom a place is for', () => {
  it('goes to whom it names', () => {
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
    const to = (on: Whom, deed: Deed = 'spell:smallHeal') => {
      const me = combat.get('player');
      me.casting = null;
      me.gcdUntil = 0;
      deeds.press(deed, on);
      return (me.casting as { target: string } | null)?.target ?? said.splice(0).at(-1);
    };
    // Without a friendly target a heal is one's own, whoever is hurt.
    expect(to('usual')).toBe('player');
    expect(to('tank')).toBe('tank');
    expect(to('me')).toBe('player');
    expect(to('weakest')).toBe('mage');
    expect(to('chosen')).toBe('No friend chosen');
    deeds.choose('archer');
    expect(to('chosen')).toBe('archer');
    expect(to('usual')).toBe('archer');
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

  it('heals and strikes in turn without a change of either target', () => {
    const { combat, deeds } = player('priest');
    const add = (id: string, more: object = {}) =>
      combat.add({ ...combat.playerSpec(), id, name: id, ...more });
    const friend = add('friend');
    friend.health = friend.full / 4;
    add('foe', { side: 'hostile' });
    deeds.group = {
      members: [{ id: 'friend', fighter: friend }],
      assist: friend,
      byWeakness: () => [],
    } as never;
    const me = combat.get('player');
    me.target = 'foe';
    deeds.choose('friend');
    const stun = deeds.having.spec.spells!.find((s) => s.does?.kind === 'hold')!;
    for (const [deed, to] of [
      ['spell:smallHeal', 'friend'],
      [`spell:${stun.id}`, 'foe'],
      ['spell:smallHeal', 'friend'],
    ] as [Deed, string][]) {
      me.casting = null;
      me.gcdUntil = 0;
      me.spellAt.clear();
      deeds.act(deed);
      const cast = me.casting as { target: string } | null;
      if (cast) expect(cast.target, deed).toBe(to);
      expect([me.target, deeds.chosen], deed).toEqual(['foe', 'friend']);
    }
  });
});

describe('Face, Stick and Follow', () => {
  function going(id: ClassId, weapons?: readonly string[]) {
    const { combat } = player(id, 50, 'lines', weapons ?? HELD[id]);
    const went: string[] = [];
    const deeds = new Deeds(combat, 'player', {
      swap: () => undefined,
      refuse: (text) => went.push(text),
      go: (how, to) => went.push(`${how} ${to}`),
    });
    const mate = combat.add({ ...combat.playerSpec(), id: 'mate', name: 'mate' });
    deeds.group = { members: [{ id: 'mate', fighter: mate }], byWeakness: () => [] } as never;
    combat.add({ ...combat.playerSpec(), id: 'foe', name: 'foe', side: 'hostile' });
    const press = (d: Deed) => (deeds.act(d), went.at(-1));
    return { combat, deeds, press };
  }

  it('sticks with a blade in hand, and faces with spells or a bow', () => {
    const how: Partial<Record<ClassId, string>> = {};
    for (const id of CLASS_IDS) {
      const { combat, press } = going(id);
      expect(press('engage')).toBe('No target');
      combat.get('player').target = 'foe';
      how[id] = press('engage');
    }
    expect(how).toEqual({
      tank: 'stick foe',
      lightTank: 'stick foe',
      assassin: 'stick foe',
      mage: 'face foe',
      summoner: 'face foe',
      priest: 'face foe',
      shaman: 'face foe',
      archer: 'face foe',
    });
    const spear = going('archer', ['spear']);
    spear.combat.get('player').target = 'foe';
    expect(spear.press('engage')).toBe('stick foe');
  });

  it('lets a cast begin at once after a dead stop', () => {
    const { combat, deeds } = player('mage');
    const me = combat.get('player');
    const foe = combat.add({ ...combat.playerSpec(), id: 'foe', name: 'foe', side: 'hostile' });
    const { east, north } = localFrame(new Vec3d(0, 0, 1));
    const at = (e: number, n: number) =>
      new Vec3d(0, 0, 60_000).addScaled(east, e).addScaled(north, n);
    combat.pose('foe', at(0, 12), Math.PI);
    me.target = foe.id;
    const run = () => {
      for (let i = 0; i < 20; i++) {
        combat.pose('player', at(0.15 * i, 0), 0);
        combat.step(1 / 60);
      }
      deeds.act('spell:shardStrike');
      return me.casting?.spell.id ?? null;
    };
    expect(run()).toBeNull();
    combat.halt('player');
    deeds.act('spell:shardStrike');
    combat.step(1 / 60);
    expect(me.casting?.spell.id).toBe('shardStrike');
  });

  it('follows the friend first, else the enemy', () => {
    const { combat, deeds, press } = going('tank');
    expect(press('follow')).toBe('No target');
    combat.get('player').target = 'foe';
    expect(press('follow')).toBe('follow foe');
    deeds.choose('mate');
    expect(press('follow')).toBe('follow mate');
    expect(press('stick')).toBe('stick foe');
    combat.get('foe').health = 0;
    combat.get('foe').dead = true;
    expect(press('stick')).toBe('The target is down');
  });
});
