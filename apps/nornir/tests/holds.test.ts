/** Sleep, root and stun, immunity and breaking free (WP-2.222; P-066, part G). */
import { describe, expect, it } from 'vitest';
import { holdsOf, manaOf, quickCastAt, spellsOf, charmsOf } from '../src/game/classes';
import type { Build, Hold, HoldId } from '../src/game/classes';
import { COMBAT } from '../src/game/combat';
import type { CombatEvent, CombatNumbers } from '../src/game/combat';
import { foesArena } from './foesArena';

/** No blow breaks off a cast. */
const CALM: CombatNumbers = {
  ...COMBAT,
  casting: { ...COMBAT.casting, interrupted: { ...COMBAT.casting.interrupted, chance: -1 } },
};
const HEALER: Build = { class: 'priest', level: 30, trains: 'frid' };
const lasts = (of: Build, id: HoldId): number => {
  const does = holdsOf(of).find((s) => s.id === id)?.does;
  return does?.kind === 'hold' ? does.lasts : 0;
};

function duel(of: Build = HEALER, person = false, far = 12) {
  const a = foesArena(undefined, { combat: CALM });
  a.place(0, 0, 0);
  const { combat: c, player } = a;
  c.protect('player', {}, of.level);
  c.learn('player', [...spellsOf(of), ...charmsOf(of), ...holdsOf(of)], 9999, quickCastAt(of));
  player.mana = 9999;
  const plain = c.playerSpec('foe', 'Foe');
  c.add({
    ...plain,
    side: 'hostile',
    level: of.level,
    health: 5000,
    ...(person ? { class: 'tank' as const } : {}),
  });
  c.pose('foe', player.feet.clone().addScaled(player.forward, far), Math.PI);
  a.run(0.5);
  c.select('player', 'foe');
  a.events.length = 0;
  const foe = c.get('foe');
  const told = <T extends CombatEvent['type']>(type: T) =>
    a.events.filter((e): e is Extract<CombatEvent, { type: T }> => e.type === type);
  /** Casts it to its end. */
  const cast = (id: HoldId | 'shardStrike') => {
    a.runUntil(4, () => c.checkSpell('player', id) === null);
    expect(c.cast('player', id), id).toBe(true);
    a.runUntil(5, () => player.casting === null);
  };
  const on = (h: Hold) => foe.holds.on(h, c.time);
  return { ...a, foe, told, cast, on };
}

describe('the spells that hold', () => {
  it('last as long as the original’s many versions, within a twentieth', () => {
    // OpenDAoC's Pacification, Suppression and Spirit Suppression: [level or rank, seconds].
    const near = (of: (l: number) => number, versions: [number, number][]) => {
      for (const [l, s] of versions)
        expect(Math.abs(of(l) / s - 1), `${l}: ${of(l)}`).toBeLessThan(0.05);
    };
    near(
      (level) => lasts({ class: 'priest', level }, 'sleep'),
      [
        [5, 21],
        [10, 28],
        [16, 35],
        [22, 43],
        [29, 52],
        [36, 61],
        [43, 70],
      ],
    );
    near(
      (level) => lasts({ class: 'priest', level }, 'stun'),
      [
        [11, 7],
        [20, 8],
        [32, 9],
        [42, 10],
        [50, 11],
      ],
    );
    near(
      (level) => lasts({ class: 'mage', level }, 'root'),
      [
        [3, 9],
        [6, 13],
        [13, 23],
        [19, 31],
        [26, 41],
        [31, 48],
        [40, 61],
        [49, 73],
      ],
    );
    near(
      (level) => lasts({ class: 'summoner', level, trains: 'binding' }, 'sleep'),
      [
        [10, 28],
        [15, 34],
        [24, 46],
        [31, 55],
        [40, 67],
        [50, 80],
      ],
    );
  });

  it('belong to whom the original gives them', () => {
    const ids = (of: Build) => holdsOf(of).map((s) => s.id);
    expect(ids({ class: 'mage', level: 50, trains: 'bolts' })).toEqual(['root']);
    expect(ids({ class: 'summoner', level: 50, trains: 'binding' })).toEqual([
      'sleep',
      'root',
      'wake',
    ]);
    expect(ids({ class: 'summoner', level: 50, trains: 'strikes' })).toEqual([
      'root',
      'sleepCrowd',
      'sleepRound',
    ]);
    expect(ids({ class: 'priest', level: 50, trains: 'frid' })).toEqual([
      'sleep',
      'root',
      'stun',
      'wake',
      'sleepCrowd',
      'stunCrowd',
    ]);
    expect(ids({ class: 'priest', level: 50, trains: 'healing' })).toEqual([
      'sleep',
      'stun',
      'wake',
    ]);
    expect(ids({ class: 'priest', level: 4 })).toEqual([]);
    expect(ids({ class: 'tank', level: 50 })).toEqual([]);
  });
});

describe('a hold', () => {
  it('keeps who is asleep from doing anything until a blow, one that misses too', () => {
    const d = duel();
    d.cast('sleep');
    expect(d.foe.out(d.combat.time)).toBe('asleep');
    expect(d.foe.speedFactor(d.combat.time)).toBe(0);
    expect(d.told('sleep')).toHaveLength(1);
    d.combat.select('foe', 'player');
    d.combat.pose('foe', d.player.feet.clone().addScaled(d.player.forward, 1.5), Math.PI);
    d.run(6);
    // Whoever put it to sleep does not swing at it unasked; to choose it again is to ask.
    expect(d.on('sleep')).toBe(true);
    d.combat.select('player', 'foe');
    d.run(4);
    // It has not struck, and the player has: the first blow woke it.
    const woke = d.told('sleepEnd')[0];
    const first = d.events.find(
      (e) => (e.type === 'hit' || e.type === 'miss') && e.id === 'player',
    );
    expect(woke).toMatchObject({ id: 'foe', how: 'broken' });
    expect(first!.time).toBeCloseTo(woke.time, 5);
    expect(d.events.some((e) => e.type === 'windup' && e.id === 'foe' && e.time < woke.time)).toBe(
      false,
    );
  });

  it('roots: one strikes and casts, and does not move, until it is hurt', () => {
    const d = duel();
    d.cast('root');
    expect(d.foe.out(d.combat.time)).toBeNull();
    expect(d.foe.rooted(d.combat.time)).toBe(true);
    expect(d.foe.speedFactor(d.combat.time)).toBe(0);
    d.combat.hurt('foe', 1, 'player');
    expect(d.on('root')).toBe(false);
    expect(d.told('rootEnd')).toHaveLength(0);
    d.run(0.1);
    expect(d.told('rootEnd')[0]).toMatchObject({ how: 'broken' });
  });

  it('stuns for its time, whatever comes', () => {
    const d = duel();
    d.cast('stun');
    d.combat.hurt('foe', 100, 'player');
    expect(d.foe.out(d.combat.time)).toBe('stunned');
    d.run(lasts(HEALER, 'stun') + 0.1);
    expect(d.foe.out(d.combat.time)).toBeNull();
    expect(d.told('stunEnd')[0]).toMatchObject({ how: 'time' });
  });

  it('leaves a person immune to its kind for a minute, however it ended', () => {
    const d = duel(HEALER, true);
    d.cast('sleep');
    d.combat.hurt('foe', 1, 'player');
    d.combat.clear('player');
    d.combat.select('player', 'foe');
    d.cast('sleep');
    expect(d.told('immune')[0]).toMatchObject({ hold: 'sleep' });
    expect(d.on('sleep')).toBe(false);
    // Of another kind, it takes.
    d.cast('stun');
    expect(d.on('stun')).toBe(true);
    d.run(61);
    d.cast('sleep');
    expect(d.on('sleep')).toBe(true);
  });

  it('wears off a monster by halves, each kind by itself, and does not take a fourth time (D-1389)', () => {
    for (const id of ['stun', 'root', 'sleep'] as const) {
      const d = duel();
      const full = lasts(HEALER, id);
      for (const share of [1, 1 / 2, 1 / 4]) {
        d.events.length = 0;
        d.cast(id);
        expect(d.told(id)[0].duration, id).toBeCloseTo(full * share, 5);
        d.foe.holds.until[id] = d.combat.time;
        d.run(0.1);
        expect(d.on(id)).toBe(false);
      }
      d.cast(id);
      expect(d.on(id)).toBe(false);
      expect(d.told('immune').at(-1)).toMatchObject({ hold: id });
      // Another kind has a count of its own.
      const other = id === 'root' ? 'stun' : 'root';
      d.events.length = 0;
      d.cast(other);
      expect(d.told(other)[0].duration).toBeCloseTo(lasts(HEALER, other), 5);
      d.run(61);
      d.events.length = 0;
      d.cast(id);
      expect(d.told(id)[0].duration, id).toBeCloseTo(full, 5);
    }
  });

  it('does not put a monster to sleep that is hurt', () => {
    const d = duel();
    d.foe.health = 0.5 * d.foe.full;
    d.cast('sleep');
    expect(d.told('immune').at(-1)).toMatchObject({ hold: 'sleep' });
  });

  it('takes from nobody who charges', () => {
    const d = duel();
    d.foe.surging = d.combat.time + 60;
    d.cast('root');
    expect(d.on('root')).toBe(false);
    expect(d.told('immune')).toHaveLength(1);
  });

  it('breaks off a cast, and a stun wakes who sleeps', () => {
    const d = duel();
    d.combat.learn('foe', spellsOf({ class: 'mage', level: 30 }), 500);
    d.foe.mana = 500;
    d.combat.select('foe', 'player');
    expect(d.combat.cast('player', 'sleep')).toBe(true);
    d.runUntil(4, () => d.player.casting!.until - d.combat.time < 1);
    expect(d.combat.cast('foe', 'shardStrike')).toBe(true);
    d.runUntil(4, () => d.player.casting === null);
    expect(d.foe.casting).toBeNull();
    expect(d.combat.checkSpell('foe', 'shardStrike')?.reason).toBe('asleep');
    d.cast('stun');
    expect(d.on('sleep')).toBe(false);
    expect(d.told('sleepEnd')[0]).toMatchObject({ how: 'broken' });
  });
});

describe('the ways out', () => {
  it('breaks free of all at once, asleep too, and then waits', () => {
    const d = duel(HEALER, true);
    const c = d.combat;
    expect(c.checkFree('foe')?.reason).toBe('notLearned');
    d.foe.spec.breaksFree = true;
    expect(c.checkFree('foe')?.reason).toBe('free');
    d.cast('root');
    d.cast('sleep');
    expect(c.breakFree('foe')).toBe(true);
    expect(d.foe.speedFactor(c.time)).toBe(1);
    expect(c.checkFree('foe')).toMatchObject({ reason: 'cooldown', value: COMBAT.free.waits });
    d.cast('sleep');
    expect(d.on('sleep')).toBe(false);
  });

  it('wakes a friend', () => {
    const d = duel();
    const c = d.combat;
    c.add({ ...c.playerSpec('friend', 'Friend'), class: 'tank' });
    c.pose('friend', d.player.feet.clone().addScaled(d.player.forward, -3), 0);
    c.get('friend').holds.until.sleep = c.time + 60;
    c.get('friend').holds.bySpell.sleep = true;
    expect(c.cast('player', 'wake', 'friend')).toBe(true);
    d.run(4);
    expect(d.told('sleepEnd')[0]).toMatchObject({ id: 'friend', how: 'woken' });
    expect(c.wouldHold('friend', holdsOf(HEALER)[0])).toBe(0);
  });

  it('costs what the original’s do', () => {
    const of: Build = { class: 'priest', level: 43 };
    const [sleep, , wake] = holdsOf(of);
    expect(sleep.mana).toBe(27);
    expect(wake.mana).toBe(Math.round(0.06 * manaOf(of)));
  });
});
