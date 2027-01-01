/**
 * The first levels on Freksolm's own sheet, fought out in the game's rules (WP-3.38, P-097): how long the
 * climb takes and how often it kills. The simulated hero makes no mistake in a fight; how it spends the
 * time between two is an assumption, stated here twice: one who hunts without a pause, which is the least it
 * can take, and one who looks about, goes round things and stops now and then.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Makers } from '../src/game/finds';
import { pageOf } from '../src/game/hero';
import { deriveStyle, partCatalog, phonemeNameSource } from '../src/game/items';
import type { Part } from '../src/game/items';
import type { WeaponTypeId } from '../src/game/rules';
import { climb } from './climbSim';
import type { Ways } from './climbSim';

const HURRIED: Ways = { round: 1.3, breath: 12, rested: 0.95, dares: 130 };
const AT_EASE: Ways = { round: 1.6, breath: 30, rested: 0.95, dares: 130 };
const viking = (weapon: WeaponTypeId) => ({
  class: 'tank' as const,
  people: 'human',
  weapons: [weapon],
  shield: true,
  armor: 'leather' as const,
});

const { parts } = JSON.parse(
  readFileSync(join(import.meta.dirname, '../assets/characters/manifest.json'), 'utf8'),
) as { parts: Part[] };
const makers: Makers = {
  catalog: partCatalog(parts),
  style: deriveStyle('1983', 'norse'),
  names: phonemeNameSource('1983', 'norse'),
};

describe('a whole evening round Freksolm (WP-3.39)', () => {
  it.each([11, 12])(
    'leaves the hero with three new things on, and a page that says what happened (%i)',
    (seed) => {
      const r = climb({ ...viking('sword'), makers }, seed, AT_EASE);
      const { evening: e, pack } = r;
      for (const { what, said } of pageOf(e, '').rows) console.log(`${what}: ${said}`);
      console.log(
        r.wears,
        pack?.goods,
        pack?.items.map((i) => i.name),
      );
      expect(r.wears.length).toBeGreaterThanOrEqual(3);
      expect(pack!.had).toHaveLength(3);
      expect(e.kills).toEqual(Object.fromEntries(Object.entries(r.kinds).filter(([, n]) => n > 0)));
      expect(e.falls).toHaveLength(r.falls);
      expect(e.spent.fighting).toBeCloseTo(r.fighting, 3);
      expect(e.spent.walking).toBeCloseTo(r.walking, 3);
      expect(e.spent.still).toBeCloseTo(r.resting + r.waiting + 30 * r.falls, 3);
      expect(e.coins).toBe(pack!.coins);
      expect(e.gear).toHaveLength(
        r.wears.length + pack!.items.filter((i) => i.seed[0] === '1').length,
      );
    },
    110_000,
  );
});

describe('the climb of a viking from level 1 to 5', () => {
  it.each(['mace', 'sword', 'axe'] as const)(
    'with a %s',
    (weapon) => {
      const r = climb(viking(weapon), 11, AT_EASE);
      const minutes = r.at.map((t) => Math.round(t / 60));
      console.log(weapon, minutes, `${r.kills} kills, ${r.falls} falls`, r.kinds);
      expect(minutes).toHaveLength(4);
      expect(minutes[0]).toBeLessThanOrEqual(10);
      // One who knows every way and misses no blow; a first hero takes half as long again (D-1674).
      expect(minutes[3]).toBeGreaterThanOrEqual(35);
      expect(minutes[3]).toBeLessThanOrEqual(60);
      expect(r.falls).toBeLessThanOrEqual(3);
    },
    60_000,
  );

  it('takes 25 minutes at the least', () => {
    const r = climb(viking('mace'), 11, HURRIED);
    expect(r.at[3] / 60).toBeGreaterThan(25);
    expect(r.falls).toBeLessThanOrEqual(3);
  }, 60_000);
});
