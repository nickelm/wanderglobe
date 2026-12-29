/** Spells over an area (WP-2.223; P-066, part H). */
import { describe, expect, it } from 'vitest';
import { charmsOf, holdsOf, spellsOf } from '../src/game/classes';
import type { Build, SpellId } from '../src/game/classes';
import { COMBAT } from '../src/game/combat';
import type { CombatEvent, CombatNumbers } from '../src/game/combat';
import { foesArena } from './foesArena';

const CALM: CombatNumbers = {
  ...COMBAT,
  casting: { ...COMBAT.casting, interrupted: { ...COMBAT.casting.interrupted, chance: -1 } },
};
const BURSTER: Build = { class: 'mage', level: 30, trains: 'bolts' };
const RINGER: Build = { class: 'summoner', level: 30, trains: 'binding' };
const HEALER: Build = { class: 'priest', level: 30, trains: 'frid' };
const SLEEPER: Build = { class: 'summoner', level: 30, trains: 'strikes' };

/** Foes that do nothing, `at` so far ahead of the player and to its right (m). */
function crowd(of: Build, at: [ahead: number, right: number][], person = false) {
  const a = foesArena(undefined, { combat: CALM });
  a.place(0, 0, 0);
  const { combat: c, player } = a;
  c.protect('player', {}, of.level);
  c.learn('player', [...spellsOf(of), ...charmsOf(of), ...holdsOf(of)], 9999);
  player.mana = 9999;
  const right = player.forward.clone().cross(player.up).normalize();
  const foes = at.map(([ahead, off], i) => {
    const f = c.add({
      ...c.playerSpec(`foe${i}`, 'Foe'),
      side: 'hostile',
      level: of.level,
      health: 5000,
      ...(person ? { class: 'tank' as const } : {}),
    });
    const feet = player.feet.clone().addScaled(player.forward, ahead).addScaled(right, off);
    c.pose(f.id, feet, Math.PI);
    return f;
  });
  a.run(0.5);
  c.select('player', 'foe0');
  a.events.length = 0;
  const told = <T extends CombatEvent['type']>(type: T) =>
    a.events.filter((e): e is Extract<CombatEvent, { type: T }> => e.type === type);
  const cast = (id: SpellId) => {
    a.runUntil(25, () => c.checkSpell('player', id) === null);
    expect(c.cast('player', id), id).toBe(true);
    a.runUntil(5, () => player.casting === null);
  };
  const lost = () => foes.map((f) => f.full - f.health);
  return { ...a, foes, told, cast, lost };
}

describe('a burst', () => {
  it('strikes all within its area of the target, the less the farther off, and nobody beyond', () => {
    const d = crowd(BURSTER, [
      [15, 0],
      [15, 3.5],
      [15, 6.5],
      [15, 8],
    ]);
    const { area } = spellsOf(BURSTER).find((s) => s.id === 'shardBurst')!;
    d.cast('shardBurst');
    const [middle, half, edge, out] = d.lost();
    expect(middle).toBeGreaterThan(0);
    expect(half / middle).toBeCloseTo(1 - 3.5 / area!, 1);
    expect(edge / middle).toBeCloseTo(1 - 6.5 / area!, 1);
    expect(out).toBe(0);
    expect(d.told('hit')).toHaveLength(3);
  });

  it('round its caster needs no target', () => {
    const d = crowd(RINGER, [
      [3, 0],
      [-3, 0],
      [0, 9],
    ]);
    d.combat.clear('player');
    d.cast('ringBurst');
    const [before, behind, far] = d.lost();
    expect(before).toBeGreaterThan(0);
    expect(behind).toBeCloseTo(before, -1);
    expect(far).toBe(0);
    expect(d.player.health).toBe(d.player.full);
  });

  it('strikes no friend, and costs its mana once', () => {
    const d = crowd(BURSTER, [
      [15, 0],
      [15, 2],
    ]);
    const c = d.combat;
    c.add({ ...c.playerSpec('friend', 'Friend') });
    c.pose('friend', d.foes[0].feet.clone().addScaled(d.player.forward, -1), 0);
    const { mana } = d.player;
    d.cast('shardBurst');
    expect(c.get('friend').health).toBe(c.get('friend').full);
    expect(mana - d.player.mana).toBe(spellsOf(BURSTER).find((s) => s.id === 'shardBurst')!.mana);
  });

  it('slows all it strikes, or wakes whoever sleeps', () => {
    const d = crowd({ ...BURSTER, trains: 'binding' }, [
      [15, 0],
      [15, 3],
    ]);
    d.foes[1].holds.until.sleep = d.combat.time + 60;
    d.cast('slowingBurst');
    expect(d.foes.map((f) => f.speedFactor(d.combat.time))).toEqual([0.65, 0.65]);
    expect(d.told('sleepEnd')).toHaveLength(1);
  });
});

describe('a hold for a crowd', () => {
  const asleep = (d: ReturnType<typeof crowd>) =>
    d.foes.map((f) => Math.max(0, f.holds.until.sleep - d.combat.time));

  it('holds monsters all for as long, and persons for half at its edge', () => {
    const at: [number, number][] = [
      [15, 0],
      [15, 6.9],
      [15, 9],
    ];
    const full = holdsOf(HEALER).find((s) => s.id === 'sleepCrowd')!.does as { lasts: number };
    const monsters = crowd(HEALER, at);
    monsters.cast('sleepCrowd');
    expect(asleep(monsters)[1]).toBeCloseTo(full.lasts, 0);
    expect(asleep(monsters)[1]).toBeCloseTo(asleep(monsters)[0], 5);
    expect(asleep(monsters)[2]).toBe(0);
    const persons = crowd(HEALER, at, true);
    persons.cast('sleepCrowd');
    expect(asleep(persons)[0]).toBeCloseTo(full.lasts, 0);
    expect(asleep(persons)[1] / asleep(persons)[0]).toBeCloseTo(0.5, 1);
  });

  it('is round its caster, or stuns, and counts with the spell for one', () => {
    const ring = crowd(SLEEPER, [
      [3, 0],
      [-3, 0],
      [9, 0],
    ]);
    ring.cast('sleepRound');
    expect(asleep(ring).map((s) => s > 0)).toEqual([true, true, false]);
    const d = crowd(HEALER, [
      [15, 0],
      [15, 2],
    ]);
    d.cast('stunCrowd');
    expect(d.foes.every((f) => f.out(d.combat.time) === 'stunned')).toBe(true);
    d.run(15);
    d.events.length = 0;
    d.cast('stun');
    const one = holdsOf(HEALER).find((s) => s.id === 'stun')!.does as { lasts: number };
    expect(d.told('stun')[0].duration).toBeCloseTo(one.lasts / 2, 5);
  });

  it('lies within a tenth of the original’s versions', () => {
    const near = (of: (level: number) => Build, id: SpellId, all: [number, number][]) => {
      for (const [level, s] of all) {
        const spell = holdsOf(of(level)).find((x) => x.id === id);
        const { lasts } = (spell?.does ?? { lasts: 0 }) as { lasts: number };
        expect(Math.abs(lasts / s - 1), `${id} ${level}: ${lasts}`).toBeLessThan(0.1);
      }
    };
    const frid = (level: number): Build => ({ class: 'priest', level, trains: 'frid' });
    const strikes = (level: number): Build => ({ class: 'summoner', level, trains: 'strikes' });
    near(frid, 'sleepCrowd', [
      [6, 16],
      [13, 25],
      [20, 34],
      [27, 43],
      [34, 52],
      [44, 65],
    ]);
    near(frid, 'stunCrowd', [
      [11, 7],
      [32, 9],
      [42, 10],
      [50, 11],
    ]);
    near(strikes, 'sleepCrowd', [
      [21, 18],
      [31, 23],
      [40, 28],
      [50, 33],
    ]);
    near(strikes, 'sleepRound', [
      [7, 11],
      [9, 12],
      [14, 15],
      [18, 17],
      [24, 20],
      [32, 24],
      [42, 29],
    ]);
  });
});
