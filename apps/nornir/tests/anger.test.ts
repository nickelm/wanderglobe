/**
 * Whom a foe attacks, and what one does for a friend (WP-2.198; P-066, part D): anger by damage and
 * taunts, a foe that turns, guard, protect and stepping in, and the friend at the player's side.
 */
import { describe, expect, it } from 'vitest';
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CARES, caresAt, guardOf, LINE_STYLES } from '../src/game/classes';
import type { Care } from '../src/game/classes';
import { Combat, COMBAT } from '../src/game/combat';
import type { CombatEvent, Fighter } from '../src/game/combat';
import { foesArena } from './foesArena';

const DT = 1 / 60;
const RANKS: Readonly<Record<Care, number>> = { guard: 3, protect: 3, intercept: 1 };

/** The player and a friend side by side, facing north, and a foe before them. */
function trio(opts: { chances?: boolean; seed?: number; shield?: boolean } = {}) {
  const { chances = false, seed = 1983, shield = true } = opts;
  const combat = new Combat({ seed, attempt: 1, chances, styles: 'lines' });
  const add = (id: string, side: 'player' | 'hostile'): Fighter =>
    combat.add({ ...combat.playerSpec(id, id), side, health: 5000 });
  const me = add('player', 'player');
  const friend = add('friend', 'player');
  const foe = add('foe', 'hostile');
  combat.protect(
    'player',
    guardOf({ class: 'tank', level: 30 }, { weapons: ['sword'], shield, armor: 'mail' }),
    30,
  );
  combat.teach('player', [], RANKS);
  // East and north (m) of a point on a planet's equator.
  const put = (id: string, e: number, n: number, heading = 0) =>
    combat.pose(id, new Vec3d(e, n, 1e6), heading);
  put('player', 0, 0);
  put('friend', 1.5, 0);
  put('foe', 0.75, 1.6, Math.PI);
  const events: CombatEvent[] = [];
  const run = (seconds: number) => {
    for (let k = 0; k < Math.round(seconds / DT); k++) {
      combat.step(DT);
      events.push(...combat.drain());
    }
  };
  return { combat, me, friend, foe, put, run, events };
}

describe('anger', () => {
  it('is a point for a point of damage, and goes to whoever did most', () => {
    const { combat, foe } = trio();
    expect(combat.angriest('foe')).toBeNull();
    combat.hurt('foe', 40, 'friend');
    combat.hurt('foe', 30, 'player');
    expect(foe.anger.get('friend')).toBe(40);
    expect(combat.angriest('foe')).toBe('friend');
    combat.hurt('foe', 20, 'player');
    expect(combat.angriest('foe')).toBe('player');
  });

  it('stays with the foe’s target where two draw even', () => {
    const { combat } = trio();
    combat.hurt('foe', 40, 'friend');
    combat.hurt('foe', 40, 'player');
    combat.engage('foe', 'friend');
    expect(combat.angriest('foe')).toBe('friend');
    combat.engage('foe', 'player');
    expect(combat.angriest('foe')).toBe('player');
  });

  it('is not drawn by a friend, and is gone with the fallen and with a foe that mended', () => {
    const { combat, friend, foe } = trio();
    combat.hurt('friend', 40, 'player');
    expect(friend.anger.size).toBe(0);
    combat.hurt('foe', 40, 'player');
    combat.hurt('foe', 30, 'friend');
    combat.hurt('player', 1e6, 'foe');
    expect(combat.angriest('foe')).toBe('friend');
    combat.mend('foe');
    expect(foe.anger.size).toBe(0);
  });

  it('is 75 more for a taunt that lands, and none for a blow that calms', () => {
    for (const [kind, more] of [
      ['taunt', 75],
      ['calm', 0],
    ] as const) {
      const { combat, foe, run, events } = trio();
      const style = Object.values(LINE_STYLES)
        .flat()
        .find((s) => s.does?.kind === kind && s.opens === 'any');
      if (kind === 'calm' && !style) continue;
      combat.teach('player', [style!]);
      combat.select('player', 'foe');
      expect(combat.useStyle('player', style!.id)).toBe(true);
      const hits = () =>
        events.filter((e) => e.type === 'hit' && e.target === 'foe' && e.id === 'player');
      for (let k = 0; k < 20 && hits().length === 0; k++) run(0.5);
      const dealt = hits().reduce((sum, e) => sum + (e.type === 'hit' ? e.amount : 0), 0);
      expect(dealt).toBeGreaterThan(0);
      expect(foe.anger.get('player')).toBeCloseTo(dealt + more, 6);
    }
  });
});

describe('care for a friend', () => {
  it('has the ranks its class learned by its level', () => {
    expect(caresAt({ class: 'tank', level: 4 })).toEqual({ guard: 0, protect: 0, intercept: 0 });
    expect(caresAt({ class: 'tank', level: 12 })).toEqual({ guard: 2, protect: 1, intercept: 1 });
    expect(caresAt({ class: 'tank', level: 50 })).toEqual({ guard: 3, protect: 3, intercept: 1 });
    expect(caresAt({ class: 'lightTank', level: 50 })).toEqual({
      guard: 0,
      protect: 1,
      intercept: 0,
    });
  });

  it('is refused without a friend, a rank, a shield or its reach, and is left off by the same key', () => {
    const { combat, put, me } = trio();
    const why = (care: Care, friend: string | null = 'friend') =>
      combat.checkCare('player', care, friend)?.reason ?? null;
    expect(why('guard')).toBeNull();
    expect(why('guard', null)).toBe('noFriend');
    expect(why('guard', 'foe')).toBe('noFriend');
    expect(why('guard', 'player')).toBe('noFriend');
    put('friend', 10, 0);
    expect(why('guard')).toBe('friendFar');
    expect(why('protect')).toBeNull();
    combat.teach('player', []);
    expect(why('protect')).toBe('notLearned');
    combat.teach('player', [], RANKS);
    combat.care('player', 'protect', 'friend');
    expect(me.cares.protect).toBe('friend');
    combat.care('player', 'protect', 'friend');
    expect(me.cares.protect).toBeNull();
    const bare = trio({ shield: false });
    expect(bare.combat.checkCare('player', 'guard', 'friend')?.reason).toBe('noShield');
  });

  it('ends as the friend falls', () => {
    const { combat, me } = trio();
    for (const care of CARES) combat.care('player', care, 'friend');
    combat.hurt('friend', 1e6, 'foe');
    expect(me.cares).toEqual({ guard: null, protect: null, intercept: null });
  });

  it('protects by a share of the anger the friend draws, by rank and within its reach', () => {
    [0.05, 0.1, 0.15].forEach((share, i) => {
      const { combat, foe, put } = trio();
      combat.teach('player', [], { ...RANKS, protect: i + 1 });
      combat.care('player', 'protect', 'friend');
      combat.hurt('foe', 100, 'friend');
      expect(foe.anger.get('player')).toBeCloseTo(100 * share, 9);
      expect(foe.anger.get('friend')).toBeCloseTo(100 * (1 - share), 9);
      put('friend', 40, 0);
      combat.hurt('foe', 100, 'friend');
      expect(foe.anger.get('player')).toBeCloseTo(100 * share, 9);
    });
  });

  it('steps in for one blow, then has to wait', () => {
    const { combat, me, friend, events, run } = trio();
    expect(combat.care('player', 'intercept', 'friend')).toBe(true);
    combat.engage('foe', 'friend');
    for (let k = 0; k < 40 && friend.health === friend.full; k++) run(0.25);
    const hits = events.filter((e) => e.type === 'hit' && e.id === 'foe');
    expect(hits.length).toBe(2);
    expect(hits.map((e) => (e.type === 'hit' ? e.target : ''))).toEqual(['player', 'friend']);
    expect(events.filter((e) => e.type === 'intercept').length).toBe(1);
    expect(me.cares.intercept).toBeNull();
    expect(combat.checkCare('player', 'intercept', 'friend')?.reason).toBe('cooldown');
    run(COMBAT.care.intercept.wait);
    expect(combat.checkCare('player', 'intercept', 'friend')).toBeNull();
  });

  it('guards with the shield: blows at the friend are blocked, from before the guard alone', () => {
    const blocks = (guard: boolean, heading: number) => {
      const { combat, put, run, events, friend } = trio({ chances: true });
      put('player', 0, 0, heading);
      if (guard) combat.care('player', 'guard', 'friend');
      combat.engage('foe', 'friend');
      for (let k = 0; k < 150; k++) {
        friend.health = friend.full;
        run(2);
      }
      const at = events.filter(
        (e) => (e.type === 'hit' || e.type === 'miss') && e.id === 'foe' && e.target === 'friend',
      );
      const stopped = at.filter((e) => e.type === 'miss' && e.by === 'player').length;
      expect(at.length).toBeGreaterThan(60);
      return stopped / at.length;
    };
    expect(blocks(false, 0)).toBe(0);
    expect(blocks(true, Math.PI)).toBe(0);
    const share = blocks(true, 0);
    expect(share).toBeGreaterThan(0.12);
    expect(share).toBeLessThan(0.6);
  });
});

describe('a friend at the player’s side', () => {
  const company = () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const f = a.spawn('huskarl', 2, 0, { count: 1, friendOf: 'player' }).foes[0];
    return { a, f };
  };

  it('is on the player’s side, goes along and stops a few steps off', () => {
    const { a, f } = company();
    expect(f.fighter.spec.side).toBe('player');
    a.runToward(0);
    a.run(4);
    expect(a.apart(f)).toBeLessThan(8);
    a.stand();
    a.run(3);
    expect(a.apart(f)).toBeLessThan(5);
    expect(f.state).toBe('rest');
    expect(a.foes.hunting('player')).toBe(0);
  });

  it('leaves a resting foe alone until the player fights, then helps, and the foe turns on it', () => {
    const { a, f } = company();
    const foe = a.spawn('rovare', 0, 30, { count: 1 }).foes[0];
    a.combat.select('player', foe.id);
    a.run(3);
    expect(f.fighter.target).toBeNull();
    a.place(0, 27, 0);
    a.strike(foe, 1);
    a.run(1);
    expect(foe.fighter.target).toBe('player');
    a.combat.clear('player');
    const turned = a.runUntil(20, () => foe.fighter.target === f.id);
    expect(turned).toBeLessThan(20);
    expect(foe.fighter.anger.get(f.id)!).toBeGreaterThan(1);
    expect(a.foes.hunting('player')).toBeGreaterThanOrEqual(1);
  });

  it('keeps the foes in the fight when the one they were after falls', () => {
    const { a, f } = company();
    const foe = a.spawn('rovare', 0, 4, { count: 1 }).foes[0];
    a.strike(foe, 30);
    a.run(1);
    a.combat.hurt(foe.id, 5, f.id);
    a.combat.hurt('player', 1e6, foe.id);
    a.run(1);
    expect(foe.fighting).toBe(true);
    expect(foe.fighter.target).toBe(f.id);
  });

  it('is sent away alone, and is there again after a reset', () => {
    const { a } = company();
    a.spawn('huskarl', 0, 40, { count: 1 });
    a.foes.dismiss('huskarl');
    expect(a.foes.groups.map((g) => g.friendOf)).toEqual(['player']);
    a.foes.reset();
    expect(a.foes.groups.map((g) => g.friendOf)).toEqual(['player']);
    a.spawn('rovare', 0, 40, { count: 1 });
    a.foes.dismissFriends('player');
    expect(a.foes.groups.map((g) => g.kind.id)).toEqual(['rovare']);
  });
});

describe('the vargar', () => {
  it('turn on whoever angers them more', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const f = a.spawn('huskarl', 2, 0, { count: 1, friendOf: 'player' }).foes[0];
    const pack = a.wolves.spawn(a.ground.direction(0, 10), 2);
    a.runUntil(20, () => pack.wolves.some((w) => w.state === 'chase'));
    const w = pack.wolves.find((o) => o.state === 'chase')!;
    a.combat.hurt(w.id, 5, f.id);
    a.run(2);
    expect(w.fighter.target).toBe(f.id);
  });
});
