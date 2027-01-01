/** Where a hero of each level finds a fight round Freksolm, and how it is told (WP-3.41). */
import { describe, expect, it } from 'vitest';
import { groundMarks, whereTo } from '../src/app/world/huntingMarks';
import { CLIMB } from '../src/game/hero/climb';
import { FREKSOLM, groundsNear, HUNT, SheetHaunts } from '../src/game/director';
import { conOf } from '../src/game/rules';

const R = 500_000;
const haunts = new SheetHaunts(FREKSOLM, R);
const middle = haunts.at([0, 0]);
const LEVELS = Array.from({ length: CLIMB.last }, (_, k) => k + 1);
const near = (level: number, found: readonly string[] = [], spot = middle) =>
  groundsNear(haunts.grounds, spot, level, (id) => found.includes(id), R);

describe('the grounds round Freksolm', () => {
  it('have for every level a match within 400 m of the village, or a mark that leads to one', () => {
    for (const level of LEVELS) {
      const marks = groundMarks(near(level), middle, level).filter((m) => m.target);
      expect(marks.length, `level ${level}`).toBeGreaterThan(0);
      for (const m of marks) expect(m.away).toBeLessThan(HUNT.reach);
      console.log(level, marks.map((m) => m.label).join(' | '));
    }
    expect(near(1).find((g) => g.next)!.away).toBeLessThan(400);
  });

  it('are at least two of one’s own color at every level, so that one rests while the other is hunted', () => {
    for (const level of LEVELS) {
      const own = haunts.grounds.filter(
        (g) => conOf(level, g.low) === 'yellow' || conOf(level, g.high) === 'yellow',
      );
      expect(own.length, `level ${level}`).toBeGreaterThanOrEqual(2);
    }
  });

  it('lie in sight of the next: from one of a level it is no more than 1,100 m to one of the next', () => {
    for (const level of LEVELS.slice(1)) {
      const [from, to] = [level - 1, level].map((l) =>
        haunts.grounds.filter((g) => g.low <= l && g.high >= l),
      );
      const way = Math.min(...from.flatMap((a) => to.map((b) => a.at.distanceTo(b.at) * R)));
      expect(way, `to level ${level}`).toBeLessThan(1_100);
    }
  });

  it('do not overlap', () => {
    for (const a of haunts.grounds)
      for (const b of haunts.grounds)
        if (a !== b)
          expect(a.at.distanceTo(b.at) * R, `${a.id} ${b.id}`).toBeGreaterThan(a.over + b.over);
  });
});

describe('what a hero knows of them', () => {
  it('is what its village speaks of, and what it has found', () => {
    expect(near(1).every((g) => g.low <= 1 + HUNT.above)).toBe(true);
    expect(near(1).some((g) => g.id === 'lager')).toBe(false);
    expect(near(1, ['lager']).find((g) => g.id === 'lager')).toMatchObject({
      found: true,
      next: false,
      low: 5,
      high: 6,
    });
    expect(near(1, [], haunts.at([9_000, 0]))).toEqual([]);
  });

  it('has a mark without a way on the ground one stands on', () => {
    const on = haunts.at(FREKSOLM.places[0].at);
    const [mark] = groundMarks(near(1, [], on), on, 1);
    expect(mark).toMatchObject({ kind: 'ground', target: false, tag: 'Foxes 1' });
  });

  it('is told in words', () => {
    expect(whereTo(near(1), middle, 1)).toMatch(
      /^A match for level 1: Foxes by the road \(level 1\), 350 m northwest/,
    );
    expect(whereTo([], middle, 1)).toBeNull();
  });
});
