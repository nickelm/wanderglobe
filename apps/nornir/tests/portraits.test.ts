/** The heroes' portraits (D-1707): what is drawn, once each, and what is kept of it. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { markOf, Portraits } from '../src/app/first/portraits';
import type { Painter } from '../src/app/first/portraits';
import type { ListedHero } from '../src/app/first/worldList';
import { defaultPlayer, recordOf } from '../src/game/character/player';
import { emptyEquipment } from '../src/game/items';
import type { HeroRecord } from '../src/game/hero';

const hero = (id: string, height = 1.75): ListedHero => {
  const c = recordOf(defaultPlayer());
  const character = { ...c, appearance: { ...c.appearance, name: id, height } };
  return { ok: true, id, notes: [], hero: { v: 1, id, character } as unknown as HeroRecord };
};
const gone = (id: string): ListedHero => ({ ok: false, id, name: id, reason: 'broken' });

function book(may = () => true, factory = new IDBFactory()) {
  const painted: string[] = [];
  const done = vi.fn();
  const painter: Painter = {
    paint: (c) => {
      if (c.appearance.name === 'Nobody') return Promise.reject(new Error('no body'));
      painted.push(c.appearance.name);
      return Promise.resolve(`data:${markOf(c)}`);
    },
    done,
  };
  const make = vi.fn(() => Promise.resolve(painter));
  const changed = vi.fn();
  return { p: new Portraits(make, changed, may, factory), painted, make, changed, done, factory };
}

describe('the portraits', () => {
  it('are drawn once each, and kept for the next visit', async () => {
    const a = book();
    await a.p.want([hero('Ingrid'), gone('Lost'), hero('Brokk')]);
    await a.p.want([hero('Ingrid'), hero('Brokk')]);
    expect(a.painted).toEqual(['Ingrid', 'Brokk']);
    expect(a.done).toHaveBeenCalledTimes(1);
    expect(a.p.of('Ingrid')).toMatch(/^data:/);
    const b = book(undefined, a.factory);
    await b.p.want([hero('Ingrid'), hero('Brokk')]);
    expect(b.make).not.toHaveBeenCalled();
    expect(b.p.of('Brokk')).toBe(a.p.of('Brokk'));
    expect(b.changed).toHaveBeenCalled();
  });

  it('are drawn anew for who looks otherwise, and go with the hero', async () => {
    const { p, painted } = book();
    await p.want([hero('Ingrid'), hero('Brokk')]);
    await p.want([hero('Ingrid', 1.9)]);
    expect(painted).toEqual(['Ingrid', 'Brokk', 'Ingrid']);
    expect(p.of('Brokk')).toBeNull();
  });

  it('are drawn anew for who wears something else', async () => {
    const { p, painted } = book();
    const h = hero('Ingrid');
    await p.want([h]);
    if (!h.ok) throw new Error('not read');
    const player = defaultPlayer();
    const bare = recordOf({ ...player, equipment: emptyEquipment() });
    const other = { ...h.hero.character, equipment: bare.equipment };
    await p.want([{ ...h, hero: { ...h.hero, character: other } }]);
    expect(painted).toEqual(['Ingrid', 'Ingrid']);
  });

  it('wait for their moment, and one that fails holds nobody up', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let may = false;
    const { p, painted, make } = book(() => may);
    await p.want([hero('Nobody'), hero('Brokk')]);
    expect(make).not.toHaveBeenCalled();
    may = true;
    await p.go();
    await p.go();
    expect(painted).toEqual(['Brokk']);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
