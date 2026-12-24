/**
 * The rule of a change of shape (D-1029, `src/game/combat/shapeClock.ts`): how long it lasts, when
 * it may be taken again, and what whoever is in it is good at, on fighters that are no foes: the
 * bear's critical hits and the wolf's faster swing.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { SHAPES } from '../src/game/character/shapes';
import { COMBAT, Combat, NO_GIFT, SHAPE_GIFTS, SHAPE_RULE, ShapeClock } from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';

const DT = 1 / 60;
const EVEN = { ...COMBAT, weapon: { ...COMBAT.weapon, spread: 0 } };

describe('the clock of a shape', () => {
  it('has Niklas’s figures: half a minute in every five, whatever the shape', () => {
    expect(SHAPE_RULE).toEqual({ lasts: 30, every: 300 });
  });

  it('has a gift for every shape there is, one each, and each its own', () => {
    expect(SHAPE_GIFTS).toEqual({ bear: { critical: 1.5 }, wolf: { swift: 1.5 } });
    for (const s of SHAPES) expect(Object.keys(SHAPE_GIFTS[s.id]), s.id).toHaveLength(1);
  });

  it('lays the gift of the shape that is taken, and nothing else, and takes it off again', () => {
    const f = new Combat({ seed: 1, attempt: 1 }).add({
      id: 'it',
      name: 'It',
      side: 'player',
      health: 10,
      radius: 0.35,
      height: 1.8,
      regen: 0,
    });
    const c = new ShapeClock(SHAPE_RULE, f);
    const own = () => [f.critical, f.swift, f.haste, f.dealt, f.taken];
    expect(own()).toEqual([1, 1, 1, 1, 1]);
    c.take(0, 'wolf');
    expect(own()).toEqual([1, 1.5, 1, 1, 1]);
    // A rage's haste, laid on and changed meanwhile, is not the clock's.
    f.haste = 1.5;
    expect(own()).toEqual([1, 1.5, 1.5, 1, 1]);
    f.haste = 0.75;
    c.leave();
    expect(own()).toEqual([1, 1, 0.75, 1, 1]);
    // One clock for all shapes: the bear has to wait as long as the wolf would.
    expect(c.take(299, 'bear')).toBe(false);
    expect(c.take(300, 'bear')).toBe(true);
    expect(own()).toEqual([1.5, 1, 0.75, 1, 1]);
    c.leave();
    // A shape that is good at nothing yet is a shape all the same.
    expect(c.take(600, 'stag')).toBe(true);
    expect(own()).toEqual([1, 1, 0.75, 1, 1]);
  });

  it('leaves no gift, of whatever shape, on a fighter that is revived', () => {
    const combat = new Combat({ seed: 1, attempt: 1 });
    const f = combat.add(combat.playerSpec());
    // Every field a gift may lie on is in the table of none, and the revival goes by that table.
    for (const [shape, gift] of Object.entries(SHAPE_GIFTS))
      for (const k of Object.keys(gift)) expect(NO_GIFT, shape).toHaveProperty(k);
    const laid = Object.fromEntries(Object.keys(NO_GIFT).map((k) => [k, 9]));
    Object.assign(f, laid);
    combat.hurt('player', 5000);
    combat.revive('player');
    expect(f).toMatchObject(NO_GIFT);
  });

  it('may be taken at once, lasts 30 s, and may be taken again 300 s after it was taken', () => {
    const f = { critical: 1, swift: 1 };
    const c = new ShapeClock(SHAPE_RULE, f);
    expect([c.ready(0), c.on, c.left(0), c.over(0)]).toEqual([true, false, 0, false]);
    expect(c.take(10, 'bear')).toBe(true);
    expect([c.on, f.critical, c.left(10), c.over(39.9), c.over(40)]).toEqual([
      true,
      1.5,
      30,
      false,
      true,
    ]);
    // Not while it is on, nor again before its time, however long ago it was left.
    expect(c.take(20, 'bear')).toBe(false);
    c.leave();
    expect([c.on, f.critical, c.left(40), c.over(40)]).toEqual([false, 1, 0, false]);
    expect(c.wait(40)).toBe(270);
    expect([c.take(309, 'bear'), c.on, f.critical]).toEqual([false, false, 1]);
    // A roar that leads up to it may begin before.
    expect([c.ready(309), c.ready(309 + 1)]).toEqual([false, true]);
    expect(c.take(310, 'bear')).toBe(true);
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

  it('are every hit of one in the bear’s shape, plain blows and abilities alike, and nobody else’s', () => {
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
    expect(shape.take(c.time, 'bear')).toBe(true);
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

  it('are none of one in the wolf’s: it swings 1.5 times as often, for what it did, as readably', () => {
    const c = pair();
    const foe = c.get('foe');
    const shape = new ShapeClock(SHAPE_RULE, foe);
    const run = (seconds: number) => {
      const out: CombatEvent[] = [];
      for (let i = 0; i < seconds / DT; i++) {
        c.get('player').health = c.get('player').spec.health;
        c.step(DT);
        out.push(...c.drain());
      }
      return {
        begun: out.filter((e) => e.type === 'windup' && e.id === 'foe'),
        hits: out.filter((e): e is Hit => e.type === 'hit' && e.id === 'foe'),
      };
    };
    const every = (es: readonly { time: number }[]) =>
      (es[es.length - 1].time - es[0].time) / (es.length - 1);
    c.select('foe', 'player');
    expect(every(run(10).begun)).toBeCloseTo(1, 2);
    shape.take(c.time, 'wolf');
    run(1);
    const alone = run(10);
    expect(every(alone.begun)).toBeCloseTo(1 / 1.5, 2);
    // Over a rage's own haste, not in its place.
    foe.haste = 1.5;
    run(1);
    const raging = run(10);
    expect(every(raging.begun)).toBeCloseTo(1 / 2.25, 2);
    for (const { begun, hits } of [alone, raging]) {
      expect(begun.every((e) => e.type === 'windup' && e.duration === 0.3)).toBe(true);
      expect(hits.length).toBeGreaterThan(10);
      expect(hits.every((h) => h.amount === 10 && !('critical' in h))).toBe(true);
    }
    shape.leave();
    run(1);
    expect(every(run(10).begun)).toBeCloseTo(1 / 1.5, 2);
    // Whoever stands up again stands up as itself.
    shape.take(c.time + 1000, 'wolf');
    c.revive('foe');
    expect([foe.swift, foe.haste]).toEqual([1, 1]);
  });
});
