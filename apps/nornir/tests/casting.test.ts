/** Casting (WP-2.206; P-066, part E): the ladders, a cast's time, what breaks it, mana and Quick Cast. */
import { describe, expect, it } from 'vitest';
import {
  CASTING,
  SPELLS,
  CLASS_IDS,
  CLASSES,
  dexterityFactor,
  LINE_STYLES,
  manaOf,
  quickCastAt,
  spellsOf,
  trainable,
} from '../src/game/classes';
import type { Build, LineId, SpellId, StrikeId } from '../src/game/classes';
import { COMBAT, Combat, refusalText } from '../src/game/combat';
import type { CombatEvent, CombatNumbers } from '../src/game/combat';
import { DT, foesArena } from './foesArena';

const MAGE: Build = { class: 'mage', level: 30, trains: 'binding' };
const SUMMONER: Build = { class: 'summoner', level: 30, trains: 'strikes' };
/**
 * The versions the maker's class pages give of each: from which level or rank, damage, mana. The
 * Shaman's are in `shaman.test.ts`.
 */
const RUNGS: Record<
  Exclude<StrikeId, 'stoneStrike' | 'stoneBolt' | 'blight' | 'blightCloud'>,
  [number, number, number][]
> = {
  shardStrike: [
    [1, 5, 2],
    [2, 9, 2],
    [3, 13, 3],
    [5, 21, 4],
    [8, 33, 5],
    [12, 45, 8],
    [15, 57, 9],
    [20, 73, 12],
    [26, 96, 16],
    [33, 120, 21],
    [43, 155, 27],
    [50, 179, 33],
  ],
  shardBolt: [
    [4, 24, 3],
    [7, 41, 5],
    [10, 53, 6],
    [13, 70, 8],
    [17, 92, 10],
    [22, 115, 13],
    [28, 149, 17],
    [36, 188, 23],
    [46, 239, 30],
  ],
  heavyStrike: [
    [1, 5, 2],
    [3, 16, 3],
    [6, 31, 4],
    [10, 46, 6],
    [13, 62, 8],
    [17, 81, 10],
    [23, 108, 14],
    [30, 137, 19],
    [37, 173, 23],
    [47, 219, 30],
  ],
  greatBolt: [
    [1, 7, 2],
    [3, 23, 3],
    [6, 45, 4],
    [10, 67, 6],
    [13, 89, 8],
    [17, 118, 10],
    [23, 156, 14],
    [30, 198, 19],
    [37, 250, 23],
    [47, 317, 30],
  ],
  slowingStrike: [
    [1, 5, 2],
    [5, 21, 4],
    [9, 37, 6],
    [13, 49, 8],
    [17, 64, 10],
    [23, 85, 14],
    [33, 120, 21],
    [41, 148, 26],
    [50, 179, 33],
  ],
  // OpenDAoC's Runes of Destruction, of Darkness and of Suppression, and Spirit Suppression.
  shardBurst: [
    [2, 8, 2],
    [5, 20, 4],
    [7, 28, 5],
    [12, 44, 8],
    [18, 67, 11],
    [24, 87, 15],
    [32, 115, 20],
    [44, 158, 28],
  ],
  heavyBurst: [
    [9, 28, 8],
    [14, 40, 11],
    [19, 56, 15],
    [25, 72, 20],
    [32, 90, 26],
    [40, 112, 34],
    [50, 140, 43],
  ],
  slowingBurst: [
    [7, 22, 6],
    [14, 40, 11],
    [20, 56, 16],
    [27, 78, 22],
    [36, 102, 30],
    [46, 130, 39],
  ],
  ringBurst: [
    [8, 59, 5],
    [14, 96, 9],
    [20, 133, 12],
    [26, 176, 16],
    [34, 228, 21],
    [41, 273, 26],
    [49, 331, 32],
  ],
  drain: [
    [1, 4, 2],
    [3, 13, 3],
    [6, 26, 4],
    [10, 39, 6],
    [13, 51, 8],
    [17, 68, 10],
    [23, 90, 14],
    [30, 114, 19],
    [37, 144, 23],
    [47, 183, 30],
  ],
};
/** The rules with a blow that always interrupts, or never does. */
const sure = (chance: number): CombatNumbers => ({
  ...COMBAT,
  casting: { ...COMBAT.casting, interrupted: { ...COMBAT.casting.interrupted, chance } },
});

/** A caster with a foe `far` m ahead of it, which strikes back only where it stands near. */
function duel(of: Build = MAGE, far = 15, combat?: CombatNumbers) {
  const a = foesArena(undefined, { combat });
  a.place(0, 0, 0);
  const { combat: c, player } = a;
  c.protect('player', {}, of.level);
  c.learn('player', spellsOf(of), manaOf(of), quickCastAt(of));
  c.add({ ...c.playerSpec('foe', 'Foe'), side: 'hostile', level: of.level, health: 5000 });
  const put = (m: number) =>
    c.pose('foe', player.feet.clone().addScaled(player.forward, m), Math.PI);
  put(far);
  a.run(0.5);
  c.select('player', 'foe');
  a.events.length = 0;
  const of1 = <T extends CombatEvent['type']>(type: T) =>
    a.events.filter((e): e is Extract<CombatEvent, { type: T }> => e.type === type);
  return { ...a, foe: c.get('foe'), put, told: of1 };
}

describe('the spells of the casters', () => {
  it('are the Runemaster’s, the Spiritmaster’s and the Shaman’s, and Quick Cast is the first two’s from 5', () => {
    for (const id of CLASS_IDS) {
      const casts = id === 'mage' || id === 'summoner';
      expect(spellsOf({ class: id, level: 50 }).length > 0).toBe(casts || id === 'shaman');
      expect(manaOf({ class: id, level: 50 }) > 0).toBe(casts || CLASSES[id].role === 'healer');
      expect(quickCastAt({ class: id, level: 4 })).toBe(false);
      expect(quickCastAt({ class: id, level: 5 })).toBe(casts);
    }
  });

  it('are the base ones by level, and of the lines those of the one that is trained', () => {
    const ids = (of: Build) => spellsOf(of).map((s) => s.id);
    const at = (level: number, trains?: LineId) => ids({ class: 'mage', level, trains });
    expect(at(4, 'strikes')).toEqual(['shardStrike']);
    expect(at(5, 'strikes')).toEqual(['shardStrike', 'shardBolt', 'heavyStrike']);
    // The bursts over an area come last (WP-2.223).
    expect(at(50, 'strikes').at(-1)).toBe('heavyBurst');
    expect(at(50, 'bolts')).toEqual(['shardStrike', 'shardBolt', 'greatBolt', 'shardBurst']);
    expect(at(50, 'binding')).toEqual([
      'shardStrike',
      'shardBolt',
      'slowingStrike',
      'slowingBurst',
    ]);
    // The sheet's own line without a choice, or for a line the class has not.
    expect(at(50)).toEqual(at(50, 'bolts'));
    expect(at(50, 'companion')).toEqual(at(50, 'bolts'));
    expect(ids({ class: 'summoner', level: 50, trains: 'strikes' })).toEqual([
      'shardStrike',
      'drain',
    ]);
    expect(ids({ class: 'summoner', level: 50, trains: 'companion' })).toEqual(['shardStrike']);
  });

  it('are one base strike for both, whatever they train, and the line’s are heavier', () => {
    for (let level = 1; level <= 50; level++) {
      const one = (id: 'mage' | 'summoner', trains: LineId) =>
        spellsOf({ class: id, level, trains })[0];
      expect(one('mage', 'bolts')).toEqual(one('summoner', 'strikes'));
      expect(one('mage', 'bolts')).toEqual(one('mage', 'strikes'));
    }
    const [strike, bolt, heavy] = spellsOf({ class: 'mage', level: 50, trains: 'strikes' });
    const great = spellsOf({ class: 'mage', level: 50, trains: 'bolts' })[2];
    expect(heavy.damage[0]).toBeGreaterThan(strike.damage[0]);
    expect(great.damage[0]).toBeGreaterThan(bolt.damage[0]);
    expect([strike.range, bolt.range, great.range]).toEqual([30, 37.5, 37.5]);
  });

  it('grow with the level, and never cost less', () => {
    const lines = CLASS_IDS.flatMap((id) => trainable(id).map((trains) => ({ class: id, trains })));
    for (const of of lines)
      for (let level = 2; level <= 50; level++) {
        const now = spellsOf({ ...of, level });
        for (const was of spellsOf({ ...of, level: level - 1 })) {
          const is = now.find((s) => s.id === was.id)!;
          expect(is.damage[0]).toBeGreaterThanOrEqual(was.damage[0]);
          expect(is.mana).toBeGreaterThanOrEqual(was.mana);
          expect(is.cast).toBeLessThanOrEqual(was.cast);
        }
      }
    const drains = (level: number) =>
      spellsOf({ ...SUMMONER, level }).find((s) => s.id === 'drain')?.drains;
    expect(drains(4)).toBeUndefined();
    expect(drains(50)).toBeCloseTo(0.9);
    expect(drains(30)! > drains(5)! && drains(5)! > 0.7).toBe(true);
  });

  it.each(Object.entries(RUNGS) as [StrikeId, [number, number, number][]][])(
    'lie where the original’s many versions do: %s',
    (id, rungs) => {
      const { costs = CASTING.costs } = SPELLS[id];
      const [flat, each] = SPELLS[id].damage;
      for (const [from, damage, mana] of rungs) {
        // The first few do little more than nothing, and we are kinder there.
        if (from >= 5) expect(Math.abs((flat + each * from) / damage - 1)).toBeLessThan(0.05);
        expect(Math.abs(Math.round(costs * from) - mana)).toBeLessThanOrEqual(1);
      }
    },
  );

  it('are the faster for dexterity, up to 390 of it', () => {
    expect(dexterityFactor(60)).toBe(1);
    expect(dexterityFactor(120)).toBeCloseTo(0.9);
    expect(dexterityFactor(390)).toBeCloseTo(0.45);
    expect(dexterityFactor(500)).toBeCloseTo(0.45);
  });

  it('give about 280 mana at the last level, of which 2.5% are 7 points', () => {
    expect(manaOf({ class: 'mage', level: 50 })).toBeGreaterThan(270);
    expect(manaOf({ class: 'mage', level: 50 })).toBeLessThan(320);
  });
});

describe('a cast', () => {
  it('strikes and is paid for as it ends, and not before', () => {
    const { combat, player, foe, run, told } = duel();
    const { mana } = player;
    const [spell] = spellsOf(MAGE);
    expect(combat.cast('player', 'shardStrike')).toBe(true);
    run(spell.cast - 0.1);
    expect(foe.health).toBe(5000);
    expect(player.mana).toBe(mana);
    run(0.2);
    expect(told('castEnd').map((e) => e.how)).toEqual(['done']);
    const [hit] = told('hit');
    expect(hit.spell).toBe('shardStrike');
    expect(hit.amount).toBeGreaterThanOrEqual(Math.floor(spell.damage[0]));
    expect(hit.amount).toBeLessThanOrEqual(Math.ceil(spell.damage[1]));
    expect(foe.health).toBe(5000 - hit.amount);
    expect(mana - player.mana).toBeCloseTo(spell.mana, 0);
  });

  it('goes at whom it was begun at, whatever is selected by then', () => {
    const { combat, player, foe, run } = duel();
    combat.cast('player', 'shardStrike');
    combat.clear('player');
    run(3);
    expect(foe.health).toBeLessThan(5000);
    expect(player.target).toBeNull();
  });

  it('begins only with a target before one, near enough, with the mana and at rest', () => {
    const { combat, player, put } = duel();
    const why = () => combat.checkSpell('player', 'shardStrike')?.reason;
    expect(why()).toBeUndefined();
    put(31.5);
    expect(why()).toBe('range');
    put(-5);
    expect(why()).toBe('facing');
    put(10);
    combat.clear('player');
    expect(why()).toBe('noTarget');
    combat.select('player', 'foe');
    player.mana = 1;
    expect(why()).toBe('mana');
    player.mana = 100;
    player.movedAt = combat.time;
    expect(why()).toBe('moving');
    expect(combat.checkSpell('player', 'drain')?.reason).toBe('notLearned');
  });

  it('is lost by a step, and costs nothing then', () => {
    const a = duel();
    const { mana } = a.player;
    a.combat.cast('player', 'shardStrike');
    a.run(1);
    a.runToward(0);
    a.run(0.3);
    expect(a.told('castEnd').map((e) => e.how)).toEqual(['moved']);
    expect(a.player.mana).toBe(mana);
    expect(a.foe.health).toBe(5000);
  });

  it('comes to nothing at one who has fallen or got behind', () => {
    const a = duel();
    a.combat.cast('player', 'shardStrike');
    a.run(1);
    a.put(-3);
    a.run(3);
    a.put(8);
    a.combat.cast('player', 'shardStrike');
    a.run(1);
    a.combat.hurt('foe', 1e6);
    a.run(1);
    expect(a.told('castEnd').map((e) => e.how)).toEqual(['facing', 'target']);
    expect(a.told('hit')).toEqual([]);
  });

  it('has the next spell wait for its end, and lets that go if asked again', () => {
    const a = duel();
    a.combat.cast('player', 'shardStrike');
    a.combat.cast('player', 'slowingStrike');
    expect(a.player.next).toBe('slowingStrike');
    a.run(6);
    expect(a.told('hit').map((e) => e.spell)).toEqual(['shardStrike', 'slowingStrike']);
    a.combat.cast('player', 'shardStrike');
    a.combat.cast('player', 'shardStrike');
    a.combat.cast('player', 'shardStrike');
    expect(a.player.next).toBeNull();
  });

  it('of a bolt goes farther and comes again after 20 s, each bolt by itself', () => {
    const a = duel({ class: 'mage', level: 30, trains: 'bolts' }, 35);
    const why = (id: StrikeId) => a.combat.checkSpell('player', id);
    expect(why('shardStrike')?.reason).toBe('range');
    a.combat.cast('player', 'shardBolt');
    // Not twice in a row, but the other may wait for its end.
    expect(why('shardBolt')?.reason).toBe('cooldown');
    a.combat.cast('player', 'greatBolt');
    a.run(4.1);
    expect(a.told('hit').map((e) => e.spell)).toEqual(['shardBolt', 'greatBolt']);
    expect(why('shardBolt')!.value).toBeGreaterThan(17);
    a.run(18);
    expect(why('shardBolt')).toBeNull();
    expect(why('greatBolt')?.reason).toBe('cooldown');
  });

  it('keeps the staff still, which strikes at a foe in reach before and after', () => {
    const a = duel(MAGE, 1.5, sure(0));
    const mine = () => a.told('windup').filter((e) => e.id === 'player').length;
    a.foe.swingAt = Infinity;
    a.run(6);
    const before = mine();
    expect(before).toBeGreaterThan(0);
    // A swing on its way as the cast begins comes to nothing.
    a.player.swingAt = a.combat.time;
    a.run(DT);
    expect(mine()).toBe(before + 1);
    a.combat.cast('player', 'shardStrike');
    a.run(DT);
    expect(a.told('miss').at(-1)?.reason).toBe('interrupted');
    a.run(spellsOf(MAGE)[0].cast - 0.1);
    expect(mine()).toBe(before + 1);
    a.run(6);
    expect(mine()).toBeGreaterThan(before + 1);
    expect(a.combat.swingState('player')).toBe('swinging');
  });
});

describe('a blow at a caster', () => {
  /** Has the foe strike so that the blow lands after `share` of the cast. */
  function struckAfter(share: number, quick = false, chance = 1) {
    const a = duel(MAGE, 1.5, sure(chance));
    const { combat, foe, player } = a;
    foe.swingAt = Infinity;
    if (quick) combat.quicken('player');
    expect(combat.cast('player', 'shardStrike')).toBe(true);
    const { from, until } = player.casting!;
    foe.swingAt = from + share * (until - from) - 0.35;
    combat.engage('foe', 'player');
    return a;
  }

  it('breaks it off, and none begins for 3 s', () => {
    const a = struckAfter(0.4);
    a.run(1.3);
    a.foe.swingAt = Infinity;
    expect(a.told('castEnd').map((e) => e.how)).toEqual(['struck']);
    const r = a.combat.checkSpell('player', 'shardStrike')!;
    expect(r.reason).toBe('interrupted');
    expect(refusalText(r, 'shardStrike')).toMatch(/^Interrupted \(2\.\d s\)$/);
    a.run(3);
    expect(a.combat.checkSpell('player', 'shardStrike')).toBeNull();
  });

  it('leaves one that is more than half done, and the 3 s come after it', () => {
    const a = struckAfter(0.7);
    a.run(2.7);
    a.foe.swingAt = Infinity;
    expect(a.told('castEnd').map((e) => e.how)).toEqual(['done']);
    expect(a.combat.checkSpell('player', 'shardStrike')?.value).toBeGreaterThan(2.5);
  });

  it('interrupts by the two levels alone', () => {
    const lost = (level: number) => {
      let n = 0;
      for (let attempt = 1; attempt <= 200; attempt++) {
        const c = new Combat({ seed: 1983, attempt, chances: false });
        c.add({ ...c.playerSpec(), level: 30, spells: spellsOf(MAGE), mana: 100 });
        c.add({ ...c.playerSpec('foe', 'Foe'), side: 'hostile', level, health: 5000 });
        const at = c.get('player').feet.clone().scale(1e5);
        c.pose('player', at, 0);
        c.pose('foe', at.clone().addScaled(c.get('player').forward, 1.5), Math.PI);
        c.step(1);
        c.select('player', 'foe');
        c.step(DT);
        c.step(0.5);
        if (!c.cast('player', 'shardStrike')) throw new Error(JSON.stringify(c.drain()));
        c.engage('foe', 'player');
        for (let i = 0; i < 60; i++) c.step(DT);
        if (c.drain().some((e) => e.type === 'castEnd' && e.how === 'struck')) n++;
      }
      return n / 200;
    };
    expect(lost(30)).toBeGreaterThan(0.55);
    expect(lost(30)).toBeLessThan(0.75);
    expect(lost(37)).toBe(1);
    expect(lost(17)).toBe(0);
  });

  it('does nothing to a quick one, which begins within the 3 s too', () => {
    const a = struckAfter(0.4);
    a.run(1.3);
    a.foe.swingAt = a.combat.time;
    expect(a.combat.checkSpell('player', 'shardStrike')?.reason).toBe('interrupted');
    expect(a.combat.quicken('player')).toBe(true);
    expect(a.combat.cast('player', 'shardStrike')).toBe(true);
    expect(a.player.casting!.until - a.combat.time).toBeCloseTo(COMBAT.casting.quick.lasts);
    a.run(2.1);
    expect(a.told('castEnd').map((e) => e.how)).toEqual(['struck', 'done']);
  });

  it('that stuns breaks off even a quick one', () => {
    const a = struckAfter(0.4, true);
    a.combat.setStyles('lines');
    const [plain] = LINE_STYLES.shield;
    a.combat.teach('foe', [{ ...plain, opens: 'any', does: { kind: 'stun', lasts: 5 } }]);
    expect(a.combat.useStyle('foe', plain.id)).toBe(true);
    a.run(1.2);
    expect(a.told('castEnd').map((e) => [e.quick, e.how])).toEqual([[true, 'stunned']]);
    expect(a.combat.checkSpell('player', 'shardStrike')?.reason).toBe('stunned');
  });
});

describe('Quick Cast', () => {
  it('is for one spell, and comes again after 15 s from that', () => {
    const a = duel();
    const { combat, player } = a;
    combat.quicken('player');
    a.run(4.9);
    expect(player.quick).toBe(true);
    expect(combat.checkQuick('player')).toBeNull();
    combat.cast('player', 'shardStrike');
    expect(player.quick).toBe(false);
    expect(combat.checkQuick('player')).toEqual({ reason: 'cooldown', value: 15 });
    a.run(14.9);
    expect(combat.quicken('player')).toBe(false);
    a.run(0.2);
    expect(combat.quicken('player')).toBe(true);
    // Asked for again, it is let be, and nothing is spent.
    combat.quicken('player');
    expect(player.quick).toBe(false);
    expect(combat.checkQuick('player')).toBeNull();
  });
});

describe('Quick Cast without a spell', () => {
  it('goes off after 5 s, and costs nothing', () => {
    const a = duel();
    a.combat.quicken('player');
    a.run(4.9);
    expect(a.player.quick).toBe(true);
    a.run(0.2);
    expect(a.player.quick).toBe(false);
    expect(a.combat.checkQuick('player')).toBeNull();
    // On again, it has its 5 s anew.
    a.combat.quicken('player');
    a.run(3);
    expect(a.player.quick).toBe(true);
  });
});

describe('what a spell leaves', () => {
  it('slows by 35% for 30 s, until damage of any kind ends it (D-1386)', () => {
    const { combat, foe, run } = duel();
    combat.cast('player', 'slowingStrike');
    run(3);
    expect(foe.speedFactor(combat.time)).toBe(0.65);
    combat.hurt('foe', 1, 'player');
    expect(foe.speedFactor(combat.time)).toBe(1);
    // Its own damage ends the slow before it, and lays another.
    combat.cast('player', 'slowingStrike');
    run(3);
    expect(foe.speedFactor(combat.time)).toBe(0.65);
  });

  it('brings four fifths of the damage back as health at 30, and no more than was there to take', () => {
    const a = duel(SUMMONER);
    a.player.health = 100;
    const cast = (id: SpellId) => (a.combat.cast('player', id), a.run(3));
    cast('drain');
    const [hit] = a.told('hit');
    const [heal] = a.told('heal');
    const { drains } = a.combat.get('player').spec.spells![1];
    expect(drains).toBeCloseTo(0.82, 2);
    expect(heal.amount).toBeCloseTo(drains! * hit.amount);
    a.foe.health = 10;
    cast('drain');
    expect(a.told('heal')[1].amount).toBeCloseTo(10 * drains!);
  });
});

describe('mana', () => {
  it('comes back at half a percent a second in a fight and at two out of one', () => {
    const { combat, player, run } = duel();
    const most = player.spec.mana!;
    player.mana = 0;
    run(10);
    expect(player.mana / most).toBeCloseTo(0.2, 2);
    combat.hurt('player', 1);
    player.mana = 0;
    run(5);
    expect(player.mana / most).toBeCloseTo(0.025, 2);
  });

  it('keeps its share as the level changes, and is whole again on rising', () => {
    const { combat, player } = duel();
    player.mana = player.spec.mana! / 2;
    const of: Build = { class: 'mage', level: 50 };
    combat.learn('player', spellsOf(of), manaOf(of), true);
    expect(player.mana).toBeCloseTo(manaOf(of) / 2);
    combat.hurt('player', 1e6);
    combat.revive('player');
    expect(player.mana).toBe(manaOf(of));
  });
});
