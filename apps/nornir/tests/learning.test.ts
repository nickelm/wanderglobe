/** What teaches a hero, and what does so once (WP-3.38). */
import { describe, expect, it } from 'vitest';
import { CLIMB } from '../src/game/hero/climb';
import { Learning } from '../src/game/hero/learning';

const hero = (at = 1) => {
  const me = { level: at, rises: [] as number[], on: true };
  const learning = new Learning({
    on: () => me.on,
    level: () => me.level,
    rise: (l) => {
      me.level = l;
      me.rises.push(l);
    },
  });
  learning.begin('1983');
  return { me, learning };
};

describe('a hero', () => {
  it('learns from what it felled, by its share', () => {
    const { learning } = hero(3);
    expect(learning.felled('a stag', 3, 1)).toEqual([{ text: 'a stag', points: 100 }]);
    learning.felled('a stag', 3, 0.5);
    expect(learning.learned.into).toBe(150);
    expect(learning.felled('a stag', 3, 0)).toEqual([]);
  });

  it('rises, and says so once', () => {
    const { me, learning } = hero();
    for (let k = 1; k < CLIMB.needs[0]; k++) learning.felled('a fox', 1, 1);
    expect(me.rises).toEqual([]);
    expect(learning.felled('a fox', 1, 1)[0].rose).toBe(2);
    expect(me.rises).toEqual([2]);
  });

  it('learns from a place and from its leader once, in each world', () => {
    const { learning } = hero(4);
    expect(learning.at('lager', 'The camp')[0].points).toBe(CLIMB.place);
    expect(learning.at('lager', 'The camp')).toEqual([]);
    expect(learning.felled('the leader', 5, 1, 'lager')).toHaveLength(2);
    expect(learning.felled('the leader', 5, 1, 'lager')).toHaveLength(1);
    const { learned } = learning;
    learning.begin('4', learned);
    expect(learning.at('lager', 'The camp')).toHaveLength(1);
    learning.begin('1983', learned);
    expect(learning.at('lager', 'The camp')).toEqual([]);
  });

  it('learns nothing on a visit, and marks nothing as seen', () => {
    const { me, learning } = hero();
    me.on = false;
    expect(learning.at('lager', 'The camp')).toEqual([]);
    expect(learning.felled('a fox', 1, 1)).toEqual([]);
    expect(learning.learned).toEqual({ into: 0, done: [] });
  });
});
