/**
 * The first levels on Freksolm's own sheet, fought out in the game's rules (WP-3.38, P-097): how long the
 * climb takes and how often it kills. The simulated hero makes no mistake in a fight; how it spends the
 * time between two is an assumption, stated here twice: one who hunts without a pause, which is the least it
 * can take, and one who looks about, goes round things and stops now and then.
 */
import { describe, expect, it } from 'vitest';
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

describe('the climb of a viking from level 1 to 5', () => {
  it.each(['mace', 'sword', 'axe'] as const)(
    'with a %s',
    (weapon) => {
      const r = climb(viking(weapon), 11, AT_EASE);
      const minutes = r.at.map((t) => Math.round(t / 60));
      console.log(weapon, minutes, `${r.kills} kills, ${r.falls} falls`, r.kinds);
      expect(minutes).toHaveLength(4);
      expect(minutes[0]).toBeLessThanOrEqual(10);
      expect(minutes[3]).toBeGreaterThanOrEqual(90);
      expect(minutes[3]).toBeLessThanOrEqual(150);
      expect(r.falls).toBeLessThanOrEqual(3);
    },
    60_000,
  );

  it('takes an hour at the least', () => {
    const r = climb(viking('mace'), 11, HURRIED);
    expect(r.at[3] / 60).toBeGreaterThan(50);
    expect(r.falls).toBeLessThanOrEqual(3);
  }, 60_000);
});
