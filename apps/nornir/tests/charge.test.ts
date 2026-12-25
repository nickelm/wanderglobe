/**
 * The charge (WP-2.170, D-1070), the boar's gift, on fighters that are no foes: when one may begin
 * (`Combat.charge`), every way it ends, that nothing holds whoever is in it, and that it is neither
 * a blow nor a swing; then how a body goes (`src/game/character/rush.ts`): straight at a target that
 * may move, dead still where it arrives, round a trunk, and not through a wall, over an edge or into
 * the deep. The galtbärsärk's own are in `foesGaltbarsark.test.ts`.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CharacterController } from '../src/game/character/controller';
import { rush, wayOpen } from '../src/game/character/rush';
import type { RushSpec } from '../src/game/character/rush';
import { COMBAT, Combat, refusalText, SHAPE_RULE, ShapeClock } from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';
import { ProvingGround, provingObstacles } from '../src/game/proving';
import type { ProvingPiece } from '../src/game/proving';
import { DEG, testLayout } from './foesArena';

const DT = 1 / 60;
const CHARGE = COMBAT.charge;
const EVEN = { ...COMBAT, weapon: { ...COMBAT.weapon, spread: 0 } };

/** The player at the origin, facing north, one target `off` m north of it and one beside that. */
function field(off = 15) {
  const combat = new Combat({ seed: 1, attempt: 1, numbers: EVEN });
  const me = combat.add(combat.playerSpec());
  const foe = (id: string) =>
    combat.add({ ...combat.playerSpec(id, id), side: 'hostile', health: 5000 });
  const [it, other] = [foe('it'), foe('other')];
  const put = (id: string, x: number, y: number, heading = 0) => combat.pose(id, at(x, y), heading);
  put('player', 0, 0);
  put('it', 0, off + 0.7, Math.PI);
  put('other', 3, off + 0.7, Math.PI);
  combat.engage('player', 'it');
  const events: CombatEvent[] = [];
  const run = (seconds: number, each?: () => void) => {
    for (let k = 0; k < Math.round(seconds / DT); k++) {
      each?.();
      combat.step(DT);
      events.push(...combat.drain());
    }
  };
  const ends = () => {
    events.push(...combat.drain());
    return events.flatMap((e) => (e.type === 'chargeEnd' ? [e.how] : []));
  };
  return { combat, me, it, other, put, run, events, ends };
}

/** Local (x east, y north) at the equator of a sphere as large as the proving ground's. */
const R = new ProvingGround(testLayout()).radius;
const at = (x: number, y: number) => new Vec3d(x, y, R);

describe('the charge: the rule', () => {
  it('is one for as long as a shape lasts, and goes with the shape', () => {
    const { me, combat } = field();
    const shape = new ShapeClock(SHAPE_RULE, me);
    expect(combat.chargeRefusal('player')).toEqual({ reason: 'noCharge' });
    shape.take(0, 'boar');
    expect(me).toMatchObject({ charges: 1, critical: true, might: 1, swift: 0 });
    expect(combat.charge('player')).toBe(true);
    expect(me.charges).toBe(0);
    combat.endCharge('player', 'arrived');
    expect(combat.charge('player')).toBe(false);
    // Neither the shape's end nor an early return gives another before five minutes are over.
    shape.leave();
    expect(shape.take(299, 'boar')).toBe(false);
    expect(me.charges).toBe(0);
    expect(shape.take(300, 'boar')).toBe(true);
    expect(me.charges).toBe(1);
    // One not made goes with the shape.
    shape.leave();
    expect(me.charges).toBe(0);
    for (const s of ['bear', 'wolf'] as const) {
      const f = field().me;
      new ShapeClock(SHAPE_RULE, f).take(0, s);
      expect(f.charges, s).toBe(0);
    }
  });

  it('begins at a hostile target ahead, in sight, 7 to 23 m off, and at no other', () => {
    expect(CHARGE).toMatchObject({ speed: 25, range: [7, 23] });
    const why = (off: number, more?: (f: ReturnType<typeof field>) => void) => {
      const f = field(off);
      f.me.charges = 1;
      more?.(f);
      const r = f.combat.chargeRefusal('player');
      // It is refused as a whole: nothing is told, and none is used up.
      expect(f.combat.charge('player')).toBe(r === null);
      expect(f.me.charges).toBe(r ? 1 : 0);
      expect(f.combat.drain().some((e) => e.type === 'charge')).toBe(r === null);
      return r?.reason ?? null;
    };
    expect(why(6.9)).toBe('near');
    expect(why(7.1)).toBeNull();
    expect(why(22.9)).toBeNull();
    expect(why(23.1)).toBe('range');
    expect(why(15, (f) => f.put('player', 0, 0, 40 * DEG))).toBeNull();
    expect(why(15, (f) => f.put('player', 0, 0, 50 * DEG))).toBe('facing');
    expect(why(15, (f) => f.combat.clear('player'))).toBe('noTarget');
    expect(why(15, (f) => (f.combat.sight = () => false))).not.toBeNull();
    expect(why(15, (f) => f.combat.hurt('player', 5000))).toBe('dead');
    for (const reason of ['near', 'noCharge'] as const)
      expect(refusalText({ reason, value: 5 }, 'select')).toMatch(/charge/i);
  });

  it('is told as it begins and ends, once each, and there is one at a time', () => {
    const { combat, me, events, ends } = field();
    me.charges = 2;
    combat.charge('player');
    expect(combat.charge('player')).toBe(false);
    expect(me.charges).toBe(1);
    combat.endCharge('player', 'arrived');
    combat.endCharge('player', 'blocked');
    expect(ends()).toEqual(['arrived']);
    expect(events.find((e) => e.type === 'charge')).toMatchObject({
      id: 'player',
      target: 'it',
      speed: 25,
      distance: expect.closeTo(15, 1),
    });
  });

  it('ends as its target falls, leaves or is changed, as the charger falls, and by its time', () => {
    const ending = (what: (f: ReturnType<typeof field>) => void) => {
      const f = field();
      f.me.charges = 1;
      f.combat.charge('player');
      f.run(0.1);
      expect(f.me.charging).not.toBeNull();
      what(f);
      expect(f.me.charging).toBeNull();
      expect(f.me.unstoppable).toBe(false);
      return f.ends();
    };
    expect(ending((f) => f.combat.hurt('it', 1e5))).toEqual(['target']);
    expect(ending((f) => f.combat.remove('it'))).toEqual(['target']);
    expect(ending((f) => f.combat.engage('player', 'other'))).toEqual(['target']);
    expect(ending((f) => f.combat.clear('player'))).toEqual(['target']);
    expect(ending((f) => f.combat.hurt('player', 1e5))).toEqual(['broken']);
    expect(ending((f) => f.combat.revive('player'))).toEqual(['broken']);
    expect(ending((f) => f.combat.remove('player'))).toEqual(['broken']);
    expect(ending((f) => f.combat.endCharge('player', 'blocked'))).toEqual(['blocked']);
    const f = field();
    f.me.charges = 1;
    f.combat.charge('player');
    f.run(CHARGE.most - 0.05);
    expect(f.ends()).toEqual([]);
    f.run(0.1);
    expect(f.ends()).toEqual(['time']);
    // The same target taken again is no change, and another's fall is nothing to it.
    const g = field();
    g.me.charges = 1;
    g.combat.charge('player');
    g.combat.engage('player', 'it');
    g.combat.hurt('other', 1e5);
    expect(g.me.charging).not.toBeNull();
  });

  /**
   * One that charges the player, or stands before it, and gets its Hamstring cut: at once, where the
   * cut is a slow and no more, or with the swing, where it goes with a blow.
   */
  const cut = (charges: boolean, styles: 'atOnce' | 'swing' = 'swing') => {
    const f = field(2);
    f.combat.setStyles(styles);
    const { combat, it: foe, me, events, run } = f;
    if (charges) {
      foe.charges = 1;
      f.put('it', 0, 15, Math.PI);
      combat.engage('it', 'player');
      expect(combat.charge('it')).toBe(true);
      f.put('it', 0, 2.7, Math.PI);
    }
    if (styles === 'atOnce') me.swingAt = 1e9;
    foe.swingAt = 1e9;
    expect(combat.use('player', 'hamstring')).toBe(true);
    run(1);
    const hit = events.find((e) => e.type === 'hit' && e.id === 'player');
    return { ...f, hit: hit?.type === 'hit' ? hit.amount : 0 };
  };

  it('cannot be slowed: the cut hurts as ever, and its slow does not take', () => {
    const [free, held] = [cut(true), cut(false)];
    expect(free.hit).toBeGreaterThan(0);
    expect(free.hit).toBe(held.hit);
    const told = (f: typeof free) => f.events.map((e) => e.type);
    expect(told(held)).toContain('slow');
    expect(told(held)).not.toContain('immune');
    expect(held.it.speedFactor(held.combat.time)).toBeLessThan(1);
    expect(told(free)).toContain('immune');
    expect(told(free)).not.toContain('slow');
    // The one that is a slow and no more does nothing to it, and says so.
    const bare = cut(true, 'atOnce');
    expect(bare.hit).toBe(0);
    expect(bare.it.speedFactor(bare.combat.time)).toBe(1);
    const said = bare.events.find((e) => e.type === 'immune');
    expect(said).toMatchObject({ id: 'player', target: 'it', ability: 'hamstring' });
    expect(said).not.toHaveProperty('hit');
    expect(free.events.find((e) => e.type === 'immune')).toMatchObject({
      id: 'player',
      target: 'it',
      ability: 'hamstring',
      hit: true,
    });
    // It is over with the charge: nothing was kept for later, and the next cut holds.
    free.combat.endCharge('it', 'arrived');
    expect(free.it.speedFactor(free.combat.time)).toBe(1);
    free.run(30);
    expect(free.combat.use('player', 'hamstring')).toBe(true);
    free.run(4);
    expect(free.it.speedFactor(free.combat.time)).toBeLessThan(1);
  });

  it('is not held back by a slow it has already, which runs on and holds it after', () => {
    const { combat, it: foe, put, run, ends } = cut(false);
    const slowed = foe.speedFactor(combat.time);
    const until = foe.slowUntil;
    put('it', 0, 15, Math.PI);
    combat.engage('it', 'player');
    foe.charges = 1;
    combat.charge('it');
    expect(foe.speedFactor(combat.time)).toBe(1);
    run(0.5);
    combat.endCharge('it', 'arrived');
    expect(ends()).toEqual(['arrived']);
    expect(foe.slowUntil).toBe(until);
    expect(foe.speedFactor(combat.time)).toBe(slowed);
    run(until - combat.time + 0.05);
    expect(foe.speedFactor(combat.time)).toBe(1);
  });

  it('is neither a blow nor a swing: nothing is hurt by it, and none comes sooner or later', () => {
    const f = field();
    f.me.charges = 1;
    f.me.swingAt = 2;
    f.combat.charge('player');
    f.run(0.6);
    f.put('player', 0, 13.5);
    f.combat.endCharge('player', 'arrived');
    expect(f.me.swingAt).toBe(2);
    expect(f.it.health).toBe(5000);
    f.run(1.3);
    expect(f.events.some((e) => e.type === 'windup')).toBe(false);
    f.run(0.2);
    expect(f.events.find((e) => e.type === 'windup')?.time).toBeCloseTo(2, 1);
  });
});

describe('the charge: the body', () => {
  const SPEC: RushSpec = { speed: CHARGE.speed, stop: 1.4, stride: CHARGE.stride };

  /** A body at (0, 0) on ground of the test's pieces, and one point it goes for. */
  function body(pieces: ProvingPiece[] = [], from = { x: 0, y: 0 }) {
    const ground = new ProvingGround(testLayout(pieces));
    const c = new CharacterController(ground.radius, ground);
    c.obstacles = provingObstacles(ground);
    c.place(ground.direction(from.x, from.y), 0);
    c.body.settle();
    const to = new Vec3d();
    const point = (x: number, y: number) => {
      const dir = ground.direction(x, y);
      const h = ground.groundAt(x, y) ?? 0;
      return to.copy(dir).scale(ground.radius + ground.elevation + h);
    };
    const local = () => ground.local(c.spot);
    /** Rushes until it is not on its way, or `most` s; `each` is called after every step. */
    const go = (most = 5, each?: (t: number) => void) => {
      let s = rush(c, to, SPEC, DT);
      let t = DT;
      each?.(t);
      for (; s === 'going' && t < most; t += DT, each?.(t)) s = rush(c, to, SPEC, DT);
      return { state: s, t };
    };
    return { ground, c, to, point, local, go };
  }

  it('goes 25 m/s from the first step, and stands dead still where it stops', () => {
    const b = body();
    b.point(0, 20);
    let last = 0;
    const { state, t } = b.go(5, () => {
      const { y } = b.local();
      expect(y - last).toBeLessThanOrEqual(25 * DT + 1e-3);
      if (b.c.velocity.forward > 0) expect(y - last).toBeGreaterThan(25 * DT - 1e-2);
      last = y;
    });
    expect(state).toBe('there');
    expect(t).toBeCloseTo((20 - 1.4) / 25, 1);
    expect(b.local().y).toBeCloseTo(20 - 1.4, 1);
    expect(b.c.velocity).toMatchObject({ forward: 0, right: 0 });
    // No slide: it is where it was.
    for (let k = 0; k < 60; k++) b.c.step(DT);
    expect(b.local().y).toBeCloseTo(20 - 1.4, 1);
    expect(b.local().y).toBeLessThan(20 - 1.35);
  });

  it('follows a point that moves: one that crosses its way, and one that runs from it', () => {
    for (const [vx, vy] of [
      [9, 0],
      [0, 9],
      [-6, 6],
    ]) {
      const b = body();
      b.point(0, 20);
      const { state, t } = b.go(5, (s) => b.point(vx * s, 20 + vy * s));
      const p = b.local();
      expect(state, `${vx},${vy}`).toBe('there');
      expect(t).toBeLessThan(1.3);
      const off = Math.hypot(vx * t - p.x, 20 + vy * t - p.y);
      expect(off).toBeGreaterThan(1.4 - 0.05);
      expect(off).toBeLessThan(1.4 + 0.3);
    }
  });

  const wall: ProvingPiece = {
    kind: 'box',
    x: 0,
    y: 10,
    heading: 0,
    length: 0.3,
    width: 12,
    height: 3,
  };
  const trunk: ProvingPiece = { kind: 'trunk', x: 0.2, y: 10, radius: 0.5, height: 6 };
  const ledge: ProvingPiece = {
    kind: 'ledge',
    x: 0,
    y: 0,
    heading: 0,
    size: 6,
    height: 3,
    rampWidth: 3,
    rampAngle: 30 * DEG,
  };
  const pool: ProvingPiece = {
    kind: 'pool',
    x: 0,
    y: 12,
    heading: 0,
    length: 10,
    width: 14,
    depth: 2,
    beach: 5,
  };

  it('stops at a wall thinner than its step, at an edge and at the water', () => {
    const thin = body([wall]);
    thin.point(0, 20);
    expect(wayOpen(thin.c, thin.to, SPEC)).toBe(false);
    expect(thin.go().state).toBe('stopped');
    expect(thin.local().y).toBeGreaterThan(9);
    expect(thin.local().y).toBeLessThan(9.85);
    // From the top of a ledge at one below it: it does not leap.
    const top = body([ledge]);
    expect(top.c.height - top.ground.elevation).toBeCloseTo(3, 3);
    top.point(0, 15);
    expect(wayOpen(top.c, top.to, SPEC)).toBe(false);
    expect(top.go().state).toBe('stopped');
    expect(top.c.height - top.ground.elevation).toBeCloseTo(3, 3);
    expect(top.c.body.onGround).toBe(true);
    const wet = body([pool]);
    wet.c.gate = (to, floor) => (wet.ground.waterLevel(to) ?? -Infinity) - floor <= 0.9;
    wet.point(0, 25);
    expect(wayOpen(wet.c, wet.to, SPEC)).toBe(false);
    expect(wet.go().state).toBe('stopped');
    expect(wet.c.last.depth).toBeLessThanOrEqual(0.9);
    // Its own gate is back on it, and it stands.
    expect(wet.c.velocity.forward).toBe(0);
  });

  it('goes round a trunk, never through it, and up a slope that can be climbed', () => {
    const b = body([trunk]);
    b.point(0, 20);
    expect(wayOpen(b.c, b.to, SPEC)).toBe(true);
    let nearest = Infinity;
    const { state } = b.go(5, () => {
      const p = b.local();
      nearest = Math.min(nearest, Math.hypot(p.x - 0.2, p.y - 10));
    });
    expect(state).toBe('there');
    expect(nearest).toBeGreaterThan(0.5 + b.c.tuning.radius - 0.02);
    const slope = (deg: number): ProvingPiece => ({
      kind: 'ramp',
      x: 0,
      y: 5,
      heading: 0,
      width: 6,
      rise: 4,
      angle: deg * DEG,
      top: 10,
    });
    const up = body([slope(35)]);
    up.point(0, 16);
    expect(wayOpen(up.c, up.to, SPEC)).toBe(true);
    expect(up.go().state).toBe('there');
    expect(up.c.height - up.ground.elevation).toBeCloseTo(4, 1);
    const steep = body([slope(60)]);
    steep.point(0, 16);
    expect(wayOpen(steep.c, steep.to, SPEC)).toBe(false);
  });

  it('finds no way to one on a ledge at arm’s length, and leaves the body alone in looking', () => {
    const b = body([{ ...ledge, y: 12, heading: Math.PI }]);
    // The ledge's edge is at 9 m; its target stands half a meter back from it.
    b.point(0, 9.5);
    const was = { ...b.local(), walked: b.c.walked, heading: b.c.heading };
    expect(wayOpen(b.c, b.to, SPEC)).toBe(false);
    b.point(0, 8);
    expect(wayOpen(b.c, b.to, SPEC)).toBe(true);
    expect({ ...b.local(), walked: b.c.walked, heading: b.c.heading }).toEqual(was);
  });
});
