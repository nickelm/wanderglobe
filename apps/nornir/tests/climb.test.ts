/** What a hero learns and when it rises (WP-3.38, P-097). */
import { describe, expect, it } from 'vitest';
import { CLIMB, killWorth, learn, needAt, wayOn } from '../src/game/hero/climb';

describe('what a fight teaches', () => {
  it('goes by the color of the foe, and by the share one had in it', () => {
    expect(killWorth(3, 3)).toBe(CLIMB.worth.yellow);
    expect(killWorth(3, 3, 0.5)).toBe(50);
    expect(killWorth(3, 4)).toBeGreaterThan(killWorth(3, 3));
    expect(killWorth(3, 2)).toBeLessThan(killWorth(3, 3));
    expect(killWorth(5, 1)).toBe(0);
  });
});

describe('a level', () => {
  it('comes with its last fight and keeps what is over', () => {
    const [first, second] = [needAt(1), needAt(2)];
    expect(learn(1, 0, first - 1)).toEqual({ level: 1, into: first - 1 });
    expect(learn(1, first - 10, 100)).toEqual({ level: 2, into: 90 });
    expect(learn(1, 0, first + second + 50)).toEqual({ level: 3, into: 50 });
  });

  it('never takes less than the one before, and never goes down', () => {
    for (let l = 2; l < CLIMB.last; l++) expect(needAt(l)).toBeGreaterThanOrEqual(needAt(l - 1));
    expect(learn(3, 100, -500)).toEqual({ level: 3, into: 100 });
  });

  it('ends with the chapter', () => {
    expect(learn(4, 0, 1e6)).toEqual({ level: CLIMB.last, into: 0 });
    expect(learn(50, 0, 100)).toEqual({ level: 50, into: 0 });
    expect(wayOn(CLIMB.last, 0)).toBe(1);
    expect(wayOn(1, needAt(1) / 2)).toBe(0.5);
  });
});
