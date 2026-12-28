/**
 * What training does (WP-2.215; D-1282): the range of a blow and a spell, and how a style grows with
 * its line.
 */
import { describe, expect, it } from 'vitest';
import {
  CLASS_IDS,
  grownStyle,
  LINE_STYLES,
  ranksAt,
  shareAt,
  spellsOf,
  stylesOf,
  trainingWith,
} from '../src/game/classes';
import type { LineStyle } from '../src/game/classes';
import { classSwing } from '../src/game/combat';
import { trainedRange } from '../src/game/rules';

const ALL = Object.values(LINE_STYLES).flat();
const mean = ([lo, hi]: readonly [number, number]) => (lo + hi) / 2;
const width = ([lo, hi]: readonly [number, number]) => (hi - lo) / (hi + lo);
/** How strong what a style leaves on a foe is. */
const size = ({ does }: LineStyle): number =>
  does?.kind === 'bleed'
    ? does.points
    : does?.kind === 'slowSwing'
      ? does.share
      : does && 'lasts' in does
        ? does.lasts
        : 0;

describe('the range of a blow by training', () => {
  it('is the maker’s: 25 to 100, 50 to 100, 75 to 100, and 100 to 150 when fully trained', () => {
    const of = (share: number) => trainedRange(share).map((x) => Math.round(x * 125));
    expect([0, 1 / 3, 2 / 3, 1].map(of)).toEqual([
      [25, 100],
      [50, 100],
      [75, 100],
      [100, 150],
    ]);
    expect(of(5 / 6)).toEqual([88, 125]);
    // Nobody is trained past the level so far, and it would give no more.
    expect(of(1.2)).toEqual(of(1));
  });

  it('never strikes the weaker for training', () => {
    for (let share = 0.01; share <= 1; share += 0.01) {
      const [before, now] = [trainedRange(share - 0.01), trainedRange(share)];
      expect(now[0]).toBeGreaterThan(before[0]);
      expect(now[1]).toBeGreaterThanOrEqual(before[1]);
    }
  });
});

describe('a class’s training with its weapons', () => {
  it('is full for those that live by them, at every level', () => {
    for (const level of [1, 5, 17, 30, 50]) {
      expect(trainingWith({ class: 'tank', level }, ['sword'])).toBe(1);
      expect(trainingWith({ class: 'lightTank', level }, ['axe', 'axe'])).toBe(1);
      expect(trainingWith({ class: 'archer', level }, ['bow'])).toBe(1);
      expect(trainingWith({ class: 'assassin', level }, ['dagger', 'dagger'])).toBe(1);
    }
  });

  it('is what points are left for the lönnmördare’s one weapon, and none for the helare', () => {
    expect(ranksAt({ class: 'assassin', level: 50 }).sword).toBe(13);
    expect(trainingWith({ class: 'assassin', level: 50 }, ['sword'])).toBeCloseTo(13 / 50);
    expect(trainingWith({ class: 'priest', level: 50 }, ['mace'])).toBe(0);
  });

  it('makes its blow the steadier and the harder', () => {
    const blow = (id: 'tank' | 'priest') => classSwing(['sword'], { class: id, level: 30 }).damage;
    expect(width(blow('tank'))).toBeCloseTo(0.2);
    expect(width(blow('priest'))).toBeCloseTo(0.6);
  });
});

describe('a style', () => {
  it('grows with its line, in what it adds and in what it leaves', () => {
    for (const s of ALL) {
      let before = grownStyle(s, s.rank);
      for (let rank = s.rank + 1; rank <= 50; rank++) {
        const now = grownStyle(s, rank);
        if (s.base > 0) expect(now.base, `${s.id} at ${rank}`).toBeGreaterThan(before.base);
        expect(size(now), `${s.id} at ${rank}`).toBeGreaterThanOrEqual(size(before));
        before = now;
      }
      expect(before.does?.kind).toBe(s.does?.kind);
    }
  });

  it('leaves what it is written with as it is learned', () => {
    for (const s of ALL)
      if (s.does && s.id !== 'shield.3') expect(grownStyle(s, s.rank).does, s.id).toEqual(s.does);
  });

  it('is with its bearer as its line is trained', () => {
    const at = (level: number) =>
      stylesOf({ class: 'tank', level }, { weapons: ['sword'], shield: true });
    const find = (level: number, id: string) => at(level).find((s) => s.id === id)!;
    const written = ALL.find((s) => s.id === 'sword.2')!;
    expect(find(30, 'sword.2').base).toBeCloseTo(written.base);
    expect(find(50, 'sword.2').base).toBeCloseTo(written.base * shareAt(50).blow);
    expect(find(50, 'sword.2').does).toMatchObject({ kind: 'bleed', points: 32 });
    // The shield is trained to 42 at 50.
    expect(find(50, 'shield.8').does).toEqual({ kind: 'stun', lasts: 9 });
  });
});

describe('a base spell', () => {
  it('is steadied by the line of its school, and a line’s own spell always is', () => {
    const of = (trains: 'strikes' | 'bolts' | 'binding') =>
      Object.fromEntries(
        spellsOf({ class: 'mage', level: 30, trains }).map((s) => [s.id, s.damage] as const),
      );
    for (const trains of ['strikes', 'bolts', 'binding'] as const) {
      const spells = of(trains);
      expect(width(spells.shardStrike)).toBeCloseTo(0.2);
      expect(width(spells.shardBolt)).toBeCloseTo(trains === 'bolts' ? 0.2 : 0.6);
    }
    expect(mean(of('bolts').shardBolt)).toBeCloseTo(2 * mean(of('strikes').shardBolt));
    expect(width(of('strikes').heavyStrike)).toBeCloseTo(0.2);
    const [strike] = spellsOf({ class: 'summoner', level: 30 });
    expect(width(strike.damage)).toBeCloseTo(0.6);
  });

  it('is known of every class', () => {
    for (const id of CLASS_IDS) expect(() => spellsOf({ class: id, level: 1 })).not.toThrow();
  });
});
