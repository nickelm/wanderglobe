/**
 * The rule of a change of shape (D-1029, `src/game/combat/shapeClock.ts`): how long it lasts, when
 * it may be taken again, and what whoever is in it is good at, on fighters that are no foes: the
 * critical hits of every shape (D-1040), the bear's heavier blow and the wolf's faster swing.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { SHAPES } from '../src/game/character/shapes';
import {
  COMBAT,
  Combat,
  NO_SHAPE,
  playerSwing,
  SHAPE_GIFTS,
  SHAPE_RULE,
  ShapeClock,
} from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';

const DT = 1 / 60;
const EVEN = { ...COMBAT, weapon: { ...COMBAT.weapon, spread: 0 } };

describe('the clock of a shape', () => {
  it('has Niklas’s figures: half a minute in every five, whatever the shape', () => {
    expect(SHAPE_RULE).toEqual({ lasts: 30, every: 300 });
  });

  it('has a gift for every shape there is, one each, and each its own', () => {
    expect(SHAPE_GIFTS).toEqual({ bear: { might: 1.5 }, wolf: { swift: 1 / 3 } });
    // The boar's body is there before its charge (WP-2.170), and until then nobody takes it.
    expect(SHAPE_GIFTS.boar).toBeUndefined();
    for (const s of SHAPES.filter((x) => x.id !== 'boar'))
      expect(Object.keys(SHAPE_GIFTS[s.id]), s.id).toHaveLength(1);
  });

  it('lays on critical hits and the gift of the shape that is taken, nothing else, and takes them off', () => {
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
    const own = () => [f.critical, f.might, f.swift, f.haste, f.dealt, f.taken];
    expect(own()).toEqual([false, 1, 0, 0, 1, 1]);
    c.take(0, 'wolf');
    expect(own()).toEqual([true, 1, 1 / 3, 0, 1, 1]);
    // A haste of its own, laid on and changed meanwhile, is not the clock's.
    f.haste = 0.25;
    expect(own()).toEqual([true, 1, 1 / 3, 0.25, 1, 1]);
    f.haste = -1 / 3;
    c.leave();
    expect(own()).toEqual([false, 1, 0, -1 / 3, 1, 1]);
    // One clock for all shapes: the bear has to wait as long as the wolf would.
    expect(c.take(299, 'bear')).toBe(false);
    expect(c.take(300, 'bear')).toBe(true);
    expect(own()).toEqual([true, 1.5, 0, -1 / 3, 1, 1]);
    c.leave();
    // A shape that is good at nothing yet is a shape all the same, and has what every shape has.
    expect(c.take(600, 'stag')).toBe(true);
    expect(own()).toEqual([true, 1, 0, -1 / 3, 1, 1]);
  });

  it('leaves no gift, of whatever shape, on a fighter that is revived', () => {
    const combat = new Combat({ seed: 1, attempt: 1 });
    const f = combat.add(combat.playerSpec());
    // Every field a gift may lie on is in the table of none, and the revival goes by that table.
    for (const [shape, gift] of Object.entries(SHAPE_GIFTS))
      for (const k of Object.keys(gift)) expect(NO_SHAPE, shape).toHaveProperty(k);
    const laid = Object.fromEntries(Object.keys(NO_SHAPE).map((k) => [k, 9]));
    Object.assign(f, laid);
    combat.hurt('player', 5000);
    combat.revive('player');
    expect(f).toMatchObject(NO_SHAPE);
  });

  it('may be taken at once, lasts 30 s, and may be taken again 300 s after it was taken', () => {
    const f = { ...NO_SHAPE };
    const c = new ShapeClock(SHAPE_RULE, f);
    expect([c.ready(0), c.on, c.left(0), c.over(0)]).toEqual([true, false, 0, false]);
    expect(c.take(10, 'bear')).toBe(true);
    expect([c.on, f.critical, f.might, c.left(10), c.over(39.9), c.over(40)]).toEqual([
      true,
      true,
      1.5,
      30,
      false,
      true,
    ]);
    // Not while it is on, nor again before its time, however long ago it was left.
    expect(c.take(20, 'bear')).toBe(false);
    c.leave();
    expect([c.on, f.critical, c.left(40), c.over(40)]).toEqual([false, false, 0, false]);
    expect(c.wait(40)).toBe(270);
    expect([c.take(309, 'bear'), c.on, f.critical]).toEqual([false, false, false]);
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
      swing: { interval: 3, damage: [10, 10], windup: 0.3, arc: Math.PI, reach: 2 },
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
      hits.filter((h) => h.id === 'player' && h.ability === ability).map((h) => h.amount);
    // Without a spread: the blow, and Strike's 35.
    const [W] = playerSwing([], null, EVEN).damage;
    run(8);
    expect(hits.every((h) => !('critical' in h))).toBe(true);
    expect(new Set(amounts('auto'))).toEqual(new Set([Math.round(W)]));
    expect(new Set(amounts('strike'))).toEqual(new Set([35]));
    expect(shape.take(c.time, 'bear')).toBe(true);
    run(8);
    const own = hits.filter((h) => h.id === 'player');
    expect(own.length).toBeGreaterThan(3);
    expect(own.every((h) => h.critical === true)).toBe(true);
    // A tenth to the whole of the blow on top; the bear's strength is in the weapon's alone.
    for (const [ability, blow] of [
      ['auto', 1.5 * W],
      ['strike', 35.14],
    ] as const) {
      const got = amounts(ability);
      expect(Math.min(...got), ability).toBeGreaterThanOrEqual(Math.round(blow * 1.1));
      expect(Math.max(...got), ability).toBeLessThanOrEqual(Math.round(blow * 2));
      expect(new Set(got).size, ability).toBeGreaterThan(1);
    }
    // Those it takes are as they were.
    const taken = hits.filter((h) => h.id === 'foe');
    expect(taken.length).toBeGreaterThan(2);
    expect(taken.every((h) => h.amount === 10 && !('critical' in h))).toBe(true);
    shape.leave();
    run(4);
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.some((h) => 'critical' in h)).toBe(false);
  });

  it('come 1.5 times as often from one in the wolf’s shape, no heavier otherwise, as readably', () => {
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
    expect(every(run(20).begun)).toBeCloseTo(3, 2);
    shape.take(c.time, 'wolf');
    run(3);
    const alone = run(25);
    expect(every(alone.begun)).toBeCloseTo(2, 2);
    // It adds to a haste of its own, as the original's do: 3 × (1 − 1/3 − 0.1).
    foe.haste = 0.1;
    run(3);
    const raging = run(25);
    expect(every(raging.begun)).toBeCloseTo(1.7, 2);
    for (const { begun, hits } of [alone, raging]) {
      expect(begun.every((e) => e.type === 'windup' && e.duration === 0.3)).toBe(true);
      expect(hits.length).toBeGreaterThan(10);
      expect(hits.every((h) => h.amount >= 11 && h.amount <= 20 && h.critical === true)).toBe(true);
    }
    shape.leave();
    run(3);
    expect(every(run(20).begun)).toBeCloseTo(2.7, 2);
    // Whoever stands up again stands up as itself.
    shape.take(c.time + 1000, 'wolf');
    c.revive('foe');
    expect([foe.swift, foe.haste, foe.critical]).toEqual([0, 0, false]);
  });
});
