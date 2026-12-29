/** The bärsärk's _Charge_ (WP-2.205): a run of 15 s that nothing holds or slows. */
import { describe, expect, it } from 'vitest';
import { surgeAt } from '../src/game/classes';
import { COMBAT } from '../src/game/combat';
import { foesArena } from './foesArena';

/** A player who has _Charge_. */
function charger(rank = 1) {
  const a = foesArena();
  a.place(0, 0, 0);
  a.combat.teach('player', [], undefined, rank);
  return a;
}

describe('the bärsärk’s Charge', () => {
  it('is learned at 30, and better at 35, 40, 45 and 50; by no other class', () => {
    const at = (level: number) => surgeAt({ class: 'lightTank', level });
    expect([29, 30, 35, 40, 45, 50].map(at)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(surgeAt({ class: 'tank', level: 50 })).toBe(0);
  });

  it('runs 74% faster for 15 s, then as before', () => {
    const { combat, player, run } = charger();
    expect(combat.surge('player')).toBe(true);
    expect(player.speedFactor(combat.time)).toBe(1.74);
    run(14.9);
    expect(player.unstoppable).toBe(true);
    run(0.2);
    expect(player.unstoppable).toBe(false);
    expect(player.speedFactor(combat.time)).toBe(1);
  });

  it('comes again after the original’s wait, by rank', () => {
    [900, 600, 300, 180, 90].forEach((wait, i) => {
      const { combat, run } = charger(i + 1);
      combat.surge('player');
      expect(combat.surgeWait('player')).toBe(wait);
      expect(combat.checkSurge('player')).toEqual({ reason: 'cooldown', value: wait });
      if (wait > 100) return;
      run(89);
      expect(combat.surge('player')).toBe(false);
      const told = combat.drain().find((e) => e.type === 'refused');
      expect(told?.type === 'refused' && told.text).toBe('Charge is not ready (1 s)');
      run(1.1);
      expect(combat.surge('player')).toBe(true);
    });
  });

  it('is not slowed by a cut that comes, and ends the one it had', () => {
    const a = charger();
    const { combat, player } = a;
    combat.add({ ...combat.playerSpec('cutter', 'Cutter'), side: 'hostile' });
    combat.pose('cutter', player.feet.clone().addScaled(player.forward, 1.6), Math.PI);
    combat.engage('cutter', 'player');
    player.slowUntil = combat.time + 30;
    player.slowFactor = 0.5;
    expect(player.speedFactor(combat.time)).toBe(0.5);
    combat.surge('player');
    expect(player.speedFactor(combat.time)).toBe(1.74);
    expect(combat.use('cutter', 'hamstring')).toBe(true);
    a.run(1);
    expect(a.events.some((e) => e.type === 'immune')).toBe(true);
    expect(a.events.some((e) => e.type === 'slow')).toBe(false);
    a.run(COMBAT.surge.lasts);
    expect(player.speedFactor(combat.time)).toBe(1);
  });

  it('is refused while stunned, when not learned and to the dead, and ends with a fall', () => {
    const { combat, player } = charger();
    player.holds.until.stun = combat.time + 3;
    expect(combat.checkSurge('player')?.reason).toBe('stunned');
    player.holds.until.stun = -Infinity;
    // A root, as part G will lay it: held where it stands.
    player.slowUntil = combat.time + 9;
    player.slowFactor = 0;
    expect(combat.checkSurge('player')?.reason).toBe('held');
    player.slowUntil = -Infinity;
    combat.surge('player');
    combat.hurt('player', 1e6);
    expect(player.surging).toBeNull();
    expect(combat.checkSurge('player')?.reason).toBe('dead');
    combat.revive('player');
    expect(combat.checkSurge('player')).toBeNull();
    combat.teach('player', []);
    expect(combat.checkSurge('player')?.reason).toBe('notLearned');
  });

  it('moves the body as much faster', () => {
    const { combat, player, pc, runToward, run, at } = charger();
    runToward(0);
    combat.surge('player');
    const each = () => void (pc.pace = player.speedFactor(combat.time));
    run(1, each);
    const from = at().y;
    run(1, each);
    expect(at().y - from).toBeCloseTo(1.74 * pc.tuning.run, 0);
  });
});
