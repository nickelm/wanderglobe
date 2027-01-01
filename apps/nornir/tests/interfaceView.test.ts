/** The interface's main view (P-084, WP-2.262): the slots, names over heads, and two targets at once. */
import { describe, expect, it } from 'vitest';
import { offOf } from '../src/app/interface/compass';
import { shareOf, stateOf } from '../src/app/interface/group';
import { ICONS } from '../src/app/interface/icons';
import { PLATES, platesOf } from '../src/app/interface/plates';
import { TILES } from '../src/app/interface/skin';
import type { PlateView } from '../src/app/interface/view';
import { lookOf } from '../src/app/proving/deedLook';
import { Deeds } from '../src/app/proving/deedView';
import { DEEDS } from '../src/game/bars';
import type { Deed } from '../src/game/bars';
import { arm } from '../src/game/combat';
import { foesArena } from './foesArena';

describe('the slots', () => {
  it('have a look for all one can do, each with an icon of the registry', () => {
    for (const deed of DEEDS) {
      const { icon, tile, aim } = lookOf(deed as Deed);
      expect(Object.keys(ICONS), deed).toContain(icon);
      expect(TILES, deed).toContain(tile);
      expect(['enemy', 'friend', 'self', 'none'], deed).toContain(aim);
    }
  });
});

describe('what is shown', () => {
  const plate = (id: string, more: Partial<PlateView> = {}): PlateView => ({
    id,
    name: id,
    side: 'enemy',
    chief: false,
    con: 'yellow',
    health: 1,
    away: 10,
    target: false,
    holds: [],
    at: { x: 0, y: 0 },
    ...more,
  });
  const both = { enemies: true, friends: true, own: true };

  it('names over heads: near ones, so many, and one’s target always', () => {
    const many = Array.from({ length: 50 }, (_, i) => plate(`e${i}`, { away: i + 1 }));
    const far = plate('far', { away: 200, target: true });
    const shown = platesOf([...many, far, plate('behind', { at: null })], both);
    expect(shown).toHaveLength(PLATES.most);
    expect(shown[0].id).toBe('far');
    expect(shown.at(-1)!.id).toBe('e28');
  });

  it('names apart for enemies and friends, and who is held with them off', () => {
    const all = [
      plate('foe'),
      plate('friend', { side: 'friend' }),
      plate('asleep', { holds: [{ id: 'sign.sleep', text: '9', harms: true }] }),
    ];
    const ids = (enemies: boolean, friends: boolean) =>
      platesOf(all, { enemies, friends, own: false }).map((p) => p.id);
    expect(ids(true, false)).toEqual(['foe', 'asleep']);
    expect(ids(false, true)).toEqual(['friend', 'asleep']);
    expect(ids(false, false)).toEqual(['asleep']);
  });

  it('one’s own name, on or off by itself', () => {
    const all = [plate('foe'), plate('me', { side: 'self', away: 0, con: null })];
    const ids = (own: boolean) =>
      platesOf(all, { enemies: false, friends: false, own }).map((p) => p.id);
    expect(ids(true)).toEqual(['me']);
    expect(ids(false)).toEqual([]);
  });

  it('a mark on the compass to the side it is on, also across north', () => {
    const deg = Math.PI / 180;
    expect(offOf(10 * deg, 350 * deg)).toBeCloseTo(20);
    expect(offOf(-20 * deg, 10 * deg)).toBeCloseTo(-30);
    expect(Math.abs(offOf(180 * deg, 0))).toBeCloseTo(180);
  });

  it('a cell of the group by how hurt its owner is', () => {
    expect([1, 0.74, 0.39, 0].map((h) => stateOf(h, h === 0))).toEqual([
      'well',
      'hurt',
      'low',
      'fallen',
    ]);
    expect([0.56, 0.001, 1].map(shareOf)).toEqual([56, 1, 100]);
  });
});

describe('two targets at once', () => {
  it('heals and strikes by turns, and changes neither target', () => {
    const a = foesArena(undefined, { styles: 'lines' });
    a.place(0, 0);
    const { combat: c, player: me } = a;
    arm(
      c,
      'player',
      { class: 'priest', level: 30, people: 'human' },
      { weapons: ['mace'], shield: true, armor: 'mail' },
    );
    const [mate] = a.spawn('tank', 3, -2, {
      count: 1,
      level: 30,
      people: 'human',
      friendOf: 'player',
    }).foes;
    const [foe] = a.spawn('barsark', 0, 1.6, { count: 1, level: 30, people: 'human' }).foes;
    const deeds = new Deeds(c, 'player', { swap: () => undefined, refuse: () => undefined });
    deeds.group = a.foes.companyOf('player');
    deeds.chosen = mate.id;
    c.select('player', foe.id);
    for (let i = 0; i < 4; i++) {
      // All are kept on their feet; and in reach: this is of targets, not of who wins.
      const [friend, enemy] = [c.get(mate.id), c.get(foe.id)];
      friend.health = 0.5 * friend.full;
      const keep = () => {
        [me.health, enemy.health] = [me.full, enemy.full];
        a.put(foe, 0, 1.6, 180);
      };
      const from = a.events.length;
      const since = () => a.events.slice(from);
      deeds.act('spell:instantHeal');
      if (i > 0) deeds.act('spell:smallHeal');
      const healed = () => since().some((e) => e.type === 'heal' && e.target === mate.id);
      const struck = () =>
        since().some((e) => (e.type === 'hit' || e.type === 'miss') && e.id === 'player');
      a.runUntil(12, healed, keep);
      expect(healed(), `heal ${i}`).toBe(true);
      a.runUntil(12, struck, keep);
      expect(struck(), `blow ${i}`).toBe(true);
      expect([me.target, deeds.chosen]).toEqual([foe.id, mate.id]);
    }
  });
});
