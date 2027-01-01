/** Who swings only when told to: F6 and the styles (WP-2.307, D-1665), and what a hit tells of its parts. */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { describe, expect, it } from 'vitest';
import { Combat, playerSwing } from '../src/game/combat';
import type { CombatEvent, FighterSpec } from '../src/game/combat';
import { secondShare } from '../src/game/rules';

const R = 500_000;
const DT = 1 / 20;

function field(more: Partial<FighterSpec> = {}) {
  const combat = new Combat({ seed: 3, attempt: 1, chances: false });
  const me = combat.add({ ...combat.playerSpec(), bidden: true, ...more });
  const events: CombatEvent[] = [];
  const foe = (id: string, ahead: number) => {
    combat.add({
      id,
      name: id,
      side: 'hostile',
      health: 5_000,
      radius: 0.4,
      height: 1.8,
      regen: 0,
    });
    combat.pose(id, new Vec3d(0, ahead, R), Math.PI);
  };
  combat.pose('player', new Vec3d(0, 0, R), 0);
  foe('near', 1.8);
  foe('far', 12);
  const run = (seconds: number) => {
    const from = events.length;
    for (let t = 0; t < seconds; t += DT) {
      combat.step(DT);
      events.push(...combat.drain());
    }
    return events.slice(from);
  };
  const blows = (all: readonly CombatEvent[]) =>
    all.filter((e) => e.type === 'hit' && e.id === 'player').length;
  return { combat, me, run, blows };
}

describe('the attack', () => {
  it('waits for the word: a target in reach is not enough', () => {
    const f = field();
    f.combat.select('player', 'near');
    expect(f.blows(f.run(6))).toBe(0);
    expect(f.combat.swingState('player')).toBe('idle');
    f.combat.attack('player');
    expect(f.combat.swingState('player')).toBe('swinging');
    expect(f.blows(f.run(6))).toBeGreaterThan(0);
    f.combat.attack('player');
    f.run(1);
    expect(f.blows(f.run(6))).toBe(0);
  });

  it('is begun by a style, even one that may not be had yet', () => {
    const f = field();
    f.combat.select('player', 'near');
    f.combat.use('player', 'strike');
    expect(f.me.attacking).toBe(true);
    const g = field();
    g.combat.select('player', 'far');
    expect(g.combat.use('player', 'strike')).toBe(false);
    expect(g.me.attacking).toBe(true);
    const nobody = field();
    nobody.combat.use('player', 'strike');
    expect(nobody.me.attacking).toBe(false);
  });

  it('goes on with the next target, and ends with the fight', () => {
    const f = field();
    f.combat.select('player', 'near');
    f.combat.attack('player');
    f.run(4);
    f.combat.select('player', 'far');
    expect(f.me.attacking).toBe(true);
    f.run(f.combat.n.combatWindow + 1);
    expect([f.me.inCombat, f.me.attacking]).toEqual([false, false]);
  });

  it('stays where it was asked for after the last blow', () => {
    const f = field();
    f.combat.select('player', 'near');
    f.combat.attack('player');
    f.run(4);
    f.combat.attack('player');
    f.combat.select('player', 'far');
    f.run(1);
    f.combat.attack('player');
    f.run(f.combat.n.combatWindow + 1);
    expect([f.me.inCombat, f.me.attacking]).toEqual([false, true]);
  });

  it('ends as its fighter falls, and is refused to the fallen', () => {
    const f = field({ health: 5 });
    f.combat.attack('player');
    f.combat.select('near', 'player');
    f.run(6);
    expect([f.me.dead, f.me.attacking]).toEqual([true, false]);
    expect(f.combat.attack('player', false)).toBe(true);
    expect(f.combat.attack('player', true)).toBe(false);
  });

  it('is nothing to who swings by itself', () => {
    const f = field({ bidden: false });
    f.combat.select('player', 'near');
    expect(f.blows(f.run(6))).toBeGreaterThan(0);
    f.combat.attack('player');
    expect(f.me.attacking).toBe(false);
  });
});

describe('a hit', () => {
  it('tells what the left hand did of it', () => {
    const two = playerSwing(['axe', 'axe'], null);
    expect(secondShare(two)).toBeCloseTo(0.5, 6);
    expect(secondShare(playerSwing(['axe'], null))).toBe(0);
    const f = field({ swing: two });
    f.combat.select('player', 'near');
    f.combat.attack('player');
    const hits = f.run(8).filter((e) => e.type === 'hit');
    expect(hits.length).toBeGreaterThan(1);
    for (const h of hits)
      if (h.type === 'hit') expect(Math.abs(h.second! - h.amount / 2)).toBeLessThanOrEqual(1);
  });
});
