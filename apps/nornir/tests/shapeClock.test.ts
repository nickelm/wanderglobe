/**
 * The rule of a change of shape (D-1029, `src/game/combat/shapeClock.ts`): how long it lasts, when
 * it may be taken again, and the critical hits of whoever is in it, on fighters that are no foes.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { COMBAT, Combat, SHAPE_RULE, ShapeClock } from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';

const DT = 1 / 60;
const EVEN = { ...COMBAT, weapon: { ...COMBAT.weapon, spread: 0 } };

describe('the clock of a shape', () => {
  it('has Niklas’s figures: half a minute in every five, always critical', () => {
    expect(SHAPE_RULE).toEqual({ lasts: 30, every: 300, critical: 1.5 });
  });

  it('may be taken at once, lasts 30 s, and may be taken again 300 s after it was taken', () => {
    const f = { critical: 1 };
    const c = new ShapeClock(SHAPE_RULE, f);
    expect([c.ready(0), c.on, c.left(0), c.over(0)]).toEqual([true, false, 0, false]);
    expect(c.take(10)).toBe(true);
    expect([c.on, f.critical, c.left(10), c.over(39.9), c.over(40)]).toEqual([
      true,
      1.5,
      30,
      false,
      true,
    ]);
    // Not while it is on, nor again before its time, however long ago it was left.
    expect(c.take(20)).toBe(false);
    c.leave();
    expect([c.on, f.critical, c.left(40), c.over(40)]).toEqual([false, 1, 0, false]);
    expect(c.wait(40)).toBe(270);
    expect([c.take(309), c.on, f.critical]).toEqual([false, false, 1]);
    // A roar that leads up to it may begin before.
    expect([c.ready(309), c.ready(309 + 1)]).toEqual([false, true]);
    expect(c.take(310)).toBe(true);
    // Left early, it is no sooner back.
    c.leave();
    expect(c.wait(320)).toBe(290);
  });
});

describe('critical hits', () => {
  /** The player before one that strikes back, on flat ground. */
  const pair = () => {
    const c = new Combat({ seed: 1983, attempt: 1, numbers: EVEN });
    c.add(c.playerSpec());
    c.add({
      id: 'foe',
      name: 'Foe',
      side: 'hostile',
      health: 1e4,
      radius: 0.35,
      height: 1.8,
      regen: 0,
      swing: { interval: 1, damage: [10, 10], windup: 0.3, arc: Math.PI, reach: 2 },
    });
    c.pose('player', new Vec3d(0, 0, 1e6), 0);
    c.pose('foe', new Vec3d(0, 1.4, 1e6), Math.PI);
    return c;
  };
  type Hit = Extract<CombatEvent, { type: 'hit' }>;

  it('are every hit of one in a shape, plain blows and abilities alike, and nobody else’s', () => {
    const c = pair();
    const player = c.get('player');
    const shape = new ShapeClock(SHAPE_RULE, player);
    const hits: Hit[] = [];
    const run = (seconds: number) => {
      hits.length = 0;
      for (let i = 0; i < seconds / DT; i++) {
        if (c.check('player', 'strike') === null) c.use('player', 'strike');
        player.health = player.spec.health;
        c.step(DT);
        hits.push(...c.drain().filter((e): e is Hit => e.type === 'hit'));
      }
    };
    c.select('player', 'foe');
    c.select('foe', 'player');
    const amounts = (ability: string) =>
      new Set(hits.filter((h) => h.id === 'player' && h.ability === ability).map((h) => h.amount));
    const W = COMBAT.weapon.damage;
    const strike = COMBAT.abilities.strike.damage;
    run(8);
    expect(hits.every((h) => !('critical' in h))).toBe(true);
    expect([...amounts('auto')]).toEqual([W]);
    expect([...amounts('strike')]).toEqual([Math.round(W * strike)]);
    expect(shape.take(c.time)).toBe(true);
    run(8);
    const own = hits.filter((h) => h.id === 'player');
    expect(own.length).toBeGreaterThan(3);
    expect(own.every((h) => h.critical === true)).toBe(true);
    expect([...amounts('auto')]).toEqual([Math.round(W * 1.5)]);
    expect([...amounts('strike')]).toEqual([Math.round(W * strike * 1.5)]);
    // Those it takes are as they were.
    const taken = hits.filter((h) => h.id === 'foe');
    expect(taken.length).toBeGreaterThan(3);
    expect(taken.every((h) => h.amount === 10 && !('critical' in h))).toBe(true);
    shape.leave();
    run(3);
    expect(hits.some((h) => 'critical' in h)).toBe(false);
  });
});
