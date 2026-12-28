/** The bågskytt's shots and its burst of running (WP-2.214; P-066, part E). */
import { describe, expect, it } from 'vitest';
import {
  build,
  charmsOf,
  CLASS_IDS,
  CLASSES,
  guardOf,
  manaOf,
  SHOT_IDS,
  SHOTS,
  shotsOf,
  stylesOf,
} from '../src/game/classes';
import type { Build, ShotId } from '../src/game/classes';
import { classSwing, COMBAT } from '../src/game/combat';
import type { CombatEvent, CombatNumbers } from '../src/game/combat';
import { armorFactor, attributeFactor } from '../src/game/rules';
import type { WeaponTypeId } from '../src/game/rules';
import { CombatDrive } from '../src/game/animation/combatDrive';
import type { ActorDrive } from '../src/game/animation/stateMachine';
import { signsOn } from '../src/app/proving/icons';
import { spellLook } from '../src/app/proving/styleText';
import { DT, foesArena } from './foesArena';

const ARCHER: Build = { class: 'archer', level: 30 };
/** The versions of the maker's Hunter page: from which rank, and the points of each. */
const RUNGS: Record<ShotId, [number, number][]> = {
  shot: [
    [1, 7],
    [7, 23],
    [13, 47],
    [19, 63],
    [25, 79],
    [31, 111],
    [37, 127],
    [43, 143],
    [49, 159],
  ],
  closeShot: [
    [4, 10],
    [10, 30],
    [16, 63],
    [22, 85],
    [28, 106],
    [34, 148],
    [40, 170],
    [46, 191],
  ],
  powerShot: [
    [3, 12],
    [9, 38],
    [15, 79],
    [21, 106],
    [27, 132],
    [33, 185],
    [39, 212],
    [45, 239],
  ],
  longShot: [
    [2, 5],
    [44, 95],
  ],
};
/** No blow breaks off a cast. */
const CALM: CombatNumbers = {
  ...COMBAT,
  casting: { ...COMBAT.casting, interrupted: { ...COMBAT.casting.interrupted, chance: -1 } },
};

function duel(opts: { of?: Build; held?: WeaponTypeId; far?: number; chances?: boolean } = {}) {
  const { of = ARCHER, held = 'bow', far = 25, chances = false } = opts;
  const a = foesArena(undefined, { combat: CALM, chances, styles: 'lines' });
  a.place(0, 0, 0);
  const { combat: c, player } = a;
  c.wield('player', classSwing([held], of));
  c.protect('player', guardOf(of, { weapons: [held], shield: false }), of.level);
  c.learn('player', [...shotsOf(of, [held]), ...charmsOf(of)], manaOf(of));
  const plain = c.playerSpec('foe', 'Foe');
  c.add({ ...plain, side: 'hostile', level: of.level, health: 90000 });
  const put = (m: number) =>
    c.pose('foe', player.feet.clone().addScaled(player.forward, m), Math.PI);
  put(far);
  a.run(0.5);
  c.select('player', 'foe');
  a.events.length = 0;
  const told = <T extends CombatEvent['type']>(type: T) =>
    a.events.filter((e): e is Extract<CombatEvent, { type: T }> => e.type === type);
  /** Shoots once, and waits for the arrow. */
  const shoot = (id: ShotId = 'shot') => {
    a.events.length = 0;
    expect(c.cast('player', id)).toBe(true);
    a.runUntil(8, () => told('castEnd').length > 0);
    return a.events.find((e) => (e.type === 'hit' || e.type === 'miss') && e.id === 'player');
  };
  return { ...a, foe: c.get('foe'), put, told, shoot };
}
const shot = (id: ShotId, of = ARCHER) => shotsOf(of, ['bow']).find((s) => s.id === id)!;

describe('the shots', () => {
  it('are the bågskytt’s, with a bow in its hands', () => {
    for (const id of CLASS_IDS)
      expect(shotsOf({ class: id, level: 50 }, ['bow'])).toHaveLength(id === 'archer' ? 4 : 0);
    expect(shotsOf(ARCHER, ['sword'])).toEqual([]);
    expect(shotsOf({ ...ARCHER, level: 1 }, ['bow']).map((s) => s.id)).toEqual(['shot']);
    // From the levels of its sheet: a plain one, then a long one.
    expect(CLASSES.archer.abilities.find((x) => x.id === 'shot')?.at).toEqual([1, 2]);
    expect(shotsOf({ ...ARCHER, level: 2 }, ['bow']).map((s) => s.id)).toContain('longShot');
  });

  it('do what the original’s versions do, within a tenth of the best', () => {
    for (const id of SHOT_IDS)
      for (const [rank, points] of RUNGS[id]) {
        // The bow line's rank is the level, and the attribute's share is taken out again.
        const of: Build = { class: 'archer', level: rank };
        const own = shot(id, of).shot!.points / attributeFactor(build(of).attributes.dexterity);
        const best = RUNGS[id].at(-1)![1];
        expect(Math.abs(own - points), `${id} ${rank}`).toBeLessThan(0.1 * best);
      }
  });

  it('have its times, reaches and vigor, and dexterity draws all but the power shot faster', () => {
    const at = (id: ShotId) => [shot(id).cast, shot(id).range, shot(id).vigor];
    const quick = shot('shot').cast / SHOTS.shot.cast;
    expect(quick).toBeLessThan(1);
    expect(quick).toBeGreaterThan(0.9);
    expect(at('shot')).toEqual([5 * quick, 42, 0]);
    expect(at('longShot')).toEqual([5 * quick, 50, 8]);
    expect(at('closeShot')).toEqual([4 * quick, 20, 8]);
    expect(at('powerShot')).toEqual([6, 42, 8]);
    expect(manaOf(ARCHER)).toBe(0);
  });
});

describe('an arrow', () => {
  it('is a blow of the bow with the shot’s points on top, and armor lightens it', () => {
    const a = duel();
    const hit = a.shoot() as Extract<CombatEvent, { type: 'hit' }>;
    const [lo, hi] = classSwing(['bow'], ARCHER).damage;
    const [least, most] = shot('shot').damage!;
    expect(hit).toMatchObject({ type: 'hit', ability: 'spell', spell: 'shot' });
    expect(hit.amount).toBeGreaterThanOrEqual(Math.floor(lo + least));
    expect(hit.amount).toBeLessThanOrEqual(Math.ceil(hi + most));
    const mean = (weight?: 'mail') => {
      const b = duel();
      if (weight) b.foe.spec.guard = { armor: { weight, level: 30 } };
      let sum = 0;
      for (let i = 0; i < 12; i++) sum += (b.shoot() as typeof hit).amount;
      return sum / 12;
    };
    // The same draws, so the shares are the armor's to a rounding.
    expect(mean('mail') / mean()).toBeCloseTo(armorFactor({ weight: 'mail', level: 30 }, 30), 2);
  });

  it('is lost to a step, and interrupted by a blow as a spell is', () => {
    const a = duel();
    a.combat.cast('player', 'shot');
    a.run(1);
    a.pc.input.forward = 1;
    a.run(0.5);
    expect(a.told('castEnd')[0]).toMatchObject({ how: 'moved' });
    expect(a.told('hit')).toEqual([]);
    expect(a.player.vigor).toBe(100);
  });

  it('takes its vigor as it flies, and is refused without', () => {
    const a = duel();
    a.shoot('powerShot');
    expect(a.player.vigor).toBeCloseTo(COMBAT.vigor.max - 8, 6);
    a.player.vigor = 5;
    expect(a.combat.checkSpell('player', 'powerShot')).toMatchObject({ reason: 'vigor' });
    expect(a.combat.checkSpell('player', 'shot')).toBeNull();
  });

  it('is stopped by a shield before it and by nothing else one does', () => {
    const a = duel({ chances: true });
    a.foe.spec.guard = {
      dexterity: 200,
      quickness: 200,
      evade: 7,
      evadesAround: true,
      parry: 50,
      block: { rank: 50, attackers: 3 },
    };
    const came = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const e = a.shoot()!;
      came.add(e.type === 'miss' ? e.reason : 'hit');
      a.run(0.5);
    }
    expect(came).toContain('blocked');
    expect(came).not.toContain('evaded');
    expect(came).not.toContain('parried');
    // From behind, no shield.
    a.combat.pose('foe', a.foe.feet, 0);
    for (let i = 0; i < 40; i++) {
      const e = a.shoot()!;
      if (e.type === 'miss') expect(e.reason).toBe('missed');
      a.run(0.5);
    }
  });

  it('is turned by a ward, but for the power shot, which breaks it', () => {
    const a = duel();
    a.foe.charmed.ward = a.combat.time + 100;
    expect(a.shoot('shot')).toMatchObject({ type: 'miss', reason: 'turned' });
    a.foe.charmed.ward = a.combat.time + 100;
    expect(a.shoot('powerShot')).toMatchObject({ type: 'hit', spell: 'powerShot' });
    expect(a.foe.charmed.ward).toBe(-Infinity);
  });
});

describe('a bågskytt up close', () => {
  it('does not shoot while it is struck from near, however far it had drawn', () => {
    const { waits } = COMBAT.casting.interrupted;
    const struck = (after: number, ward = false, by: 'sword' | 'bow' = 'sword') => {
      // The chance of an interruption is out of play (`CALM`): this is the rule's alone.
      const a = duel({ far: 1.4 });
      const { combat: c, foe } = a;
      foe.spec.swing = { ...classSwing(['sword'], ARCHER), interval: 60 };
      if (by === 'bow') c.learn('foe', shotsOf(ARCHER, ['bow']), 0);
      if (ward) a.player.charmed.ward = c.time + 100;
      expect(c.cast('player', 'powerShot')).toBe(true);
      a.run(after);
      c.select('foe', 'player');
      if (by === 'bow') c.cast('foe', 'closeShot');
      a.runUntil(8, () => a.events.some((e) => e.id === 'foe' && /hit|miss/.test(e.type)));
      return a;
    };
    for (const after of [0.5, 4.5]) {
      const a = struck(after);
      expect(a.told('castEnd')[0]).toMatchObject({ id: 'player', how: 'struck' });
      expect(a.combat.checkSpell('player', 'shot')).toMatchObject({ reason: 'interrupted' });
      a.run(waits + DT);
      expect(a.combat.checkSpell('player', 'shot')).toBeNull();
    }
    // A blow its ward turned did not hit it, and an arrow did not come from near.
    expect(struck(0.5, true).player.casting).not.toBeNull();
    expect(struck(0.5, false, 'bow').player.casting).not.toBeNull();
  });

  it('has the spear for that, with the spear’s styles', () => {
    const worn = { weapons: ['spear'], shield: false } as const;
    expect(stylesOf(ARCHER, worn).every((s) => s.id.startsWith('spear.'))).toBe(true);
    expect(stylesOf(ARCHER, worn).length).toBeGreaterThan(5);
    const [spear, sword] = [classSwing(['spear'], ARCHER), classSwing(['sword'], ARCHER)];
    expect(spear.interval).toBeGreaterThan(sword.interval);
    expect(spear.damage[1]).toBeGreaterThan(sword.damage[1]);
  });

  it('swings no bow, and a sword as soon as that is in its hand', () => {
    const a = duel({ far: 1.4 });
    a.run(8);
    expect(a.told('windup')).toEqual([]);
    expect(a.combat.swingState('player')).toBe('none');
    a.combat.cast('player', 'shot');
    a.combat.wield('player', classSwing(['sword'], ARCHER));
    a.combat.learn('player', [...shotsOf(ARCHER, ['sword']), ...charmsOf(ARCHER)], 0);
    expect(a.player.casting).toBeNull();
    a.run(1);
    expect(a.told('windup')).toHaveLength(1);
    expect(a.combat.checkSpell('player', 'shot')).toMatchObject({ reason: 'notLearned' });
  });
});

describe('the burst of running', () => {
  const burst = (level: number) => {
    const s = charmsOf({ class: 'archer', level }).find((x) => x.id === 'burst');
    return s?.does?.kind === 'burst' ? { ...s.does, waits: s.waits } : null;
  };

  it('lies where the original’s five versions do', () => {
    expect(burst(8)).toBeNull();
    for (const [level, speed, lasts] of [
      [9, 1.4, 20],
      [16, 1.5, 25],
      [25, 1.65, 35],
      [34, 1.8, 45],
      [45, 1.95, 50],
    ]) {
      expect(Math.abs(burst(level)!.speed - speed)).toBeLessThan(0.02);
      expect(Math.abs(burst(level)!.lasts - lasts)).toBeLessThan(3);
      expect(burst(level)!.waits).toBe(600);
    }
  });

  it('needs no target, ends with its time or with a fight, and comes again after ten minutes', () => {
    const a = duel();
    a.combat.clear('player');
    expect(a.combat.cast('player', 'burst')).toBe(true);
    const { speed, lasts } = burst(30)!;
    expect(a.player.speedFactor(a.combat.time)).toBe(speed);
    expect(signsOn(a.player, a.combat.time)).toEqual([
      { id: 'speed', text: `+${Math.round(100 * (speed - 1))}%` },
    ]);
    expect(a.combat.checkSpell('player', 'burst')).toMatchObject({ reason: 'cooldown' });
    a.run(lasts + DT);
    expect(a.player.speedFactor(a.combat.time)).toBe(1);

    const b = duel();
    b.combat.cast('player', 'burst');
    b.combat.hurt('player', 5, 'foe');
    b.run(0.1);
    expect(b.player.speedFactor(b.combat.time)).toBe(1);
    b.player.spellAt.clear();
    expect(b.combat.checkSpell('player', 'burst')).toMatchObject({ reason: 'fighting' });
  });
});

describe('a shot on the page', () => {
  it('is drawn as a bow’s blow that lands as the cast ends', () => {
    const a = duel();
    a.combat.cast('player', 'shot');
    const drive = { events: [], weaponClass: 'bow', drawn: false } as unknown as ActorDrive;
    const figure = new CombatDrive({ id: 'player' });
    for (const e of a.combat.drain()) figure.take(e, drive);
    expect(drive.events).toEqual([{ type: 'attack', windup: shot('shot').cast }]);
    expect(drive.drawn).toBe(true);
  });

  it('says on its button what it does with the bow', () => {
    const a = duel();
    const [lo, hi] = classSwing(['bow'], ARCHER).damage;
    const [least, most] = shot('powerShot').damage!;
    const look = spellLook(a.combat, 'player', shot('powerShot'), '3');
    const all = `${Math.round(lo + least)}–${Math.round(hi + most)}`;
    expect(look).toMatchObject({ cost: '8', short: false, out: false });
    expect(look.title).toBe(`Power shot (3): ${all} · 6.0 s · 42 m · 8 vigor`);
  });
});
