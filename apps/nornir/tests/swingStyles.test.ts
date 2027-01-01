/**
 * Styles that go with the swing (WP-2.173, D-1038, D-1067; `Combat.styles` as `swing`): the
 * original's formula by worked examples; a style held, changed and let go; that one chosen at any
 * moment goes with one swing, the next, and moves none; what it costs, by weapon and haste, and when;
 * what the weapons and the shapes do a second with it (D-1068); what makes it wait;
 * the hit and its parts, calm and in a shape; and what lets it go. The rule that strikes at once has
 * its tests in `combat.test.ts`, and none of them is touched by this one.
 */
import { describe, expect, it } from 'vitest';
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import { Combat, COMBAT, playerSwing, SHAPE_RULE, ShapeClock } from '../src/game/combat';
import type { CombatEvent, CombatNumbers, StyleId, StyleMode } from '../src/game/combat';
import { attributeFactor, hasted, styleDamage, styleVigor, swingTime } from '../src/game/rules';
import type { WeaponTypeId } from '../src/game/rules';
import { scriptedFight } from './foesArena';

const DT = 1 / 60;
/** Without a spread: every plain blow is the mean, and every style's part too. */
const EVEN: CombatNumbers = { ...COMBAT, weapon: { ...COMBAT.weapon, spread: 0 } };
const { strike, hamstring } = COMBAT.abilities;

type Of<T extends CombatEvent['type']> = Extract<CombatEvent, { type: T }>;

/** The player before one that never strikes and hardly dies, 0.7 m off. */
function duel(
  opts: { numbers?: CombatNumbers; styles?: StyleMode; health?: number; seed?: number } = {},
) {
  const { numbers, styles = 'swing', health = 1e6, seed = 1983 } = opts;
  const combat = new Combat({ seed, attempt: 1, numbers, styles });
  const player = combat.add(combat.playerSpec());
  const body = { side: 'hostile', radius: 0.35, height: 1.8, regen: 0 } as const;
  const foe = combat.add({ id: 'foe', name: 'Foe', health, ...body });
  /** Puts the foe `y` m north of the player, who faces north. */
  const stand = (y: number) => {
    combat.pose('player', new Vec3d(0, 0, 1e6), 0);
    combat.pose('foe', new Vec3d(0, y, 1e6), Math.PI);
  };
  stand(1.4);
  const events: CombatEvent[] = [];
  const all = <T extends CombatEvent['type']>(type: T) =>
    events.filter((e): e is Of<T> => e.type === type && e.id === 'player');
  const take = () => events.push(...combat.drain());
  const steps = (n: number, each?: (k: number) => void) => {
    for (let k = 0; k < n; k++) {
      each?.(k);
      combat.step(DT);
      take();
    }
  };
  const run = (seconds: number, each?: (k: number) => void) =>
    steps(Math.round(seconds / DT), each);
  const use = (s: StyleId | 'secondWind') => {
    const ok = combat.use('player', s);
    take();
    return ok;
  };
  /** The blows begun, as the ability and when. */
  const begun = () => all('windup').map((e) => e.ability);
  return { combat, player, foe, stand, events, all, steps, run, use, begun };
}

describe('what a style adds', () => {
  it('is the original’s formula, worked by hand', () => {
    // (12 + (20 − 5) × 0.4) × 3.5 s × 1.1 = 18 × 3.85.
    expect(styleDamage({ base: 12, level: 5, growth: 0.4 }, 3.5, 1.1, 20)).toBeCloseTo(69.3, 10);
    // A människa's sword: 3.6 × 0.98 = 3.528 s, and 39 a second of it (D-1069, D-1239).
    const sword = swingTime(3.6, 60);
    expect(styleDamage(strike, sword, 1)).toBeCloseTo(137.592, 10);
    // A troll's maul: 5.5 × 1.03 = 5.665 s, by a strength of 100, 1.5 / 1.3.
    expect(styleDamage(strike, swingTime(5.5, 35), attributeFactor(100))).toBeCloseTo(254.925, 10);
    // Haste makes it the lighter, down to the floor of 1.5 s and no further.
    expect(styleDamage(strike, hasted(sword, 1 / 3), 1)).toBeCloseTo(91.728, 10);
    expect(styleDamage(strike, hasted(sword, 0.9), 1)).toBe(58.5);
    expect(styleDamage(hamstring, sword, 1)).toBe(0);
  });

  it('is spread by the draw of the blow, and the hit tells it apart', () => {
    const a = duel();
    const b = duel({ styles: 'atOnce' });
    for (const x of [a, b]) x.combat.select('player', 'foe');
    a.run(60, () => a.player.held ?? a.combat.check('player', 'strike') ?? a.use('strike'));
    b.run(60);
    const [styled, plain] = [a.all('hit'), b.all('hit')];
    expect(styled.length).toBe(plain.length);
    const mean = EVEN.weapon.perSecond * 3.6 * (0.94 + 0.03 * 3.6);
    let some = 0;
    styled.forEach((h, k) => {
      expect(plain[k]).not.toHaveProperty('style');
      if (h.ability === 'auto') return expect(h).not.toHaveProperty('style');
      some++;
      // The same seed has the same draws: the rest of the hit is the plain fight's blow.
      expect(Math.abs(h.amount - h.style! - plain[k].amount)).toBeLessThanOrEqual(1);
      expect(Math.abs(h.style! / 137.592 - plain[k].amount / mean)).toBeLessThan(0.04);
    });
    expect(some).toBeGreaterThan(10);
  });
});

describe('a style held for the next swing', () => {
  it('is chosen, changed and let go, and strikes, costs and starts nothing', () => {
    const a = duel();
    // No target, and nobody in reach: none is needed.
    a.stand(30);
    expect(a.use('strike')).toBe(true);
    expect(a.player.held).toBe('strike');
    expect(a.use('hamstring')).toBe(true);
    expect(a.player.held).toBe('hamstring');
    expect(a.use('hamstring')).toBe(true);
    expect(a.player.held).toBe(null);
    a.use('strike');
    a.run(3);
    expect(a.events).toEqual([
      { type: 'held', time: 0, id: 'player', style: 'strike', was: null, how: 'chosen' },
      { type: 'held', time: 0, id: 'player', style: 'hamstring', was: 'strike', how: 'chosen' },
      { type: 'held', time: 0, id: 'player', style: null, was: 'hamstring', how: 'letGo' },
      { type: 'held', time: 0, id: 'player', style: 'strike', was: null, how: 'chosen' },
    ]);
    expect([a.player.vigor, a.player.gcdUntil, a.player.inCombat]).toEqual([100, 0, false]);
    expect(a.combat.cooldown('player', 'strike')).toBe(0);
  });

  it('goes with one swing: one wind-up, the swing’s own, and one hit', () => {
    const a = duel({ numbers: EVEN });
    a.combat.select('player', 'foe');
    a.use('strike');
    a.run(8);
    expect(a.begun()).toEqual(['strike', 'auto', 'auto']);
    expect(a.all('windup').every((e) => e.duration === COMBAT.weapon.windup)).toBe(true);
    // 96.96 and 137.59 in one number.
    const [first, ...rest] = a.all('hit');
    expect([first.ability, first.amount, first.style]).toEqual(['strike', 235, 138]);
    expect(rest.map((h) => [h.ability, h.amount])).toEqual([
      ['auto', 97],
      ['auto', 97],
    ]);
    const held = a.all('held');
    expect(held.map((e) => e.how)).toEqual(['chosen', 'struck']);
    expect(held[1].time).toBe(a.all('windup')[0].time);
    expect(a.all('use')).toEqual([]);
  });

  it('chosen at any 1/60 s of a swing goes with one swing, the next, and moves none', () => {
    const plain = duel({ numbers: EVEN });
    plain.combat.select('player', 'foe');
    plain.run(12);
    const times = plain.all('windup').map((e) => e.time);
    const landed = plain.all('hit').map((e) => e.time);
    expect(times.length).toBe(4);
    const swing = Math.ceil(playerSwing().interval / DT);
    for (let k = 0; k <= swing + 1; k++) {
      const a = duel({ numbers: EVEN });
      a.combat.select('player', 'foe');
      let chosen = 0;
      a.run(12, (i) => {
        if (i !== k) return;
        chosen = a.combat.time;
        a.use('strike');
      });
      const blows = a.all('windup');
      expect(
        blows.map((e) => e.time),
        `${k}`,
      ).toEqual(times);
      expect(
        a.all('hit').map((e) => e.time),
        `${k}`,
      ).toEqual(landed);
      const next = times.findIndex((t) => t > chosen);
      expect(
        blows.map((e) => e.ability === 'strike'),
        `${k}`,
      ).toEqual(times.map((_, i) => i === next));
      expect(a.all('hit').filter((h) => h.style === 138).length, `${k}`).toBe(1);
    }
  });

  it('chosen over and over leaves every swing where it was, with one style at the most', () => {
    const plain = duel({ styles: 'atOnce' });
    plain.combat.select('player', 'foe');
    plain.run(60);
    for (const every of [1, 2, 7, 50]) {
      const a = duel();
      a.combat.select('player', 'foe');
      a.run(60, (k) => {
        if (k % every === 0) a.use(k % 3 === 0 ? 'hamstring' : 'strike');
      });
      expect(a.all('windup').map((e) => e.time)).toEqual(plain.all('windup').map((e) => e.time));
      expect(a.all('hit').length).toBe(plain.all('hit').length);
      const went = a.all('held').filter((e) => e.how === 'struck').length;
      expect(went).toBe(a.begun().filter((s) => s !== 'auto').length);
    }
  });
});

describe('the vigor of a held style', () => {
  it('is paid as the blow lands, and not before', () => {
    const a = duel();
    a.combat.select('player', 'foe');
    a.use('strike');
    // The swing begins in the first step and lands 0.35 s later.
    a.steps(21);
    expect([a.begun().length, a.all('hit').length, a.player.vigor]).toEqual([1, 0, 100]);
    a.steps(1);
    expect(a.all('hit').length).toBe(1);
    expect(a.player.vigor).toBeCloseTo(65 + 10 * DT, 9);
  });

  it('is not paid for a blow that comes to nothing, its target dead or the striker', () => {
    for (const falls of ['foe', 'player']) {
      const a = duel();
      a.combat.select('player', 'foe');
      a.use('strike');
      a.steps(5);
      a.combat.hurt(falls, 1e7);
      a.run(1);
      const [miss] = a.all('miss');
      expect([miss.ability, miss.reason]).toEqual([
        'strike',
        falls === 'foe' ? 'targetDead' : 'interrupted',
      ]);
      expect([a.all('hit').length, a.player.vigor, a.player.held]).toEqual([0, 100, null]);
    }
  });

  it('is asked for as the next swing is due: with too little by then it is refused', () => {
    const a = duel();
    a.combat.select('player', 'foe');
    a.steps(1);
    // The next is due 3.528 s after the first, which brings 35.28 points: enough from none.
    a.player.vigor = 0;
    expect(a.use('strike')).toBe(true);
    a.use('strike');
    // 40 steps on, less is to come: 28.6.
    a.steps(40);
    a.player.vigor = 0;
    expect(a.use('strike')).toBe(false);
    expect(a.all('refused').at(-1)).toMatchObject({
      action: 'strike',
      reason: 'vigor',
      text: 'Not enough endurance by the next swing',
    });
    // A cheaper one may be held, and a refusal leaves that where it was.
    expect(a.use('hamstring')).toBe(true);
    expect(a.use('strike')).toBe(false);
    expect(a.player.held).toBe('hamstring');
    a.run(4);
    expect(a.begun()).toEqual(['auto', 'hamstring']);
    // Out of reach the swing is due at once, and so is the vigor.
    a.stand(30);
    a.run(4);
    a.player.vigor = 34;
    expect(a.use('strike')).toBe(false);
    expect(a.all('refused').at(-1)!.text).toBe('Not enough endurance (needs 35)');
    a.player.vigor = 35;
    expect(a.use('strike')).toBe(true);
  });

  it('counts the style that is under way: what that will take is not there twice', () => {
    const a = duel();
    a.combat.select('player', 'foe');
    a.player.vigor = 36;
    a.use('strike');
    a.steps(3);
    // 36.5 less 35 as it lands, and 34.8 more until the next: 36.3.
    expect(a.use('strike')).toBe(true);
    a.use('strike');
    a.player.vigor = 34;
    expect(a.use('strike')).toBe(false);
    expect(a.combat.styleAccount('player', 'strike')).toMatchObject({ enough: false, held: false });
    a.player.vigor = 35.3;
    expect(a.use('strike')).toBe(true);
    a.run(4);
    expect(a.begun()).toEqual(['strike', 'strike']);
  });

  it('never goes under nothing with two styled blows under way at once', () => {
    // A wind-up of 4 s on a swing of 1.5: three blows are under way together.
    const a = duel();
    a.combat.wield('player', { ...playerSwing(), interval: 1.5, windup: 4 });
    a.combat.select('player', 'foe');
    let least = Infinity;
    a.run(120, () => {
      if (!a.player.held && a.combat.check('player', 'strike') === null) a.use('strike');
      least = Math.min(least, a.player.vigor);
    });
    const styled = a.all('hit').filter((h) => h.style !== undefined).length;
    expect(least).toBeGreaterThanOrEqual(0);
    // Every one that was begun is paid for, 15 for 1.5 s: 100 at first and 10 a second.
    expect(styled).toBeGreaterThan(70);
    expect(styled * 15).toBeLessThanOrEqual(100 + 1200);
    expect(a.all('held').some((e) => e.how === 'vigor')).toBe(false);
  });

  it('goes by the swing after haste, 35 and 25 for a människa’s sword, in whole points', () => {
    const costs = (hands: WeaponTypeId[], shape?: string, haste = 0) => {
      const a = duel();
      a.combat.wield('player', playerSwing(hands, 'human'));
      a.player.haste = haste;
      if (shape) new ShapeClock(SHAPE_RULE, a.player).take(0, shape);
      return (['strike', 'hamstring'] as const).map(
        (s) => a.combat.styleAccount('player', s).vigor,
      );
    };
    expect(costs(['sword'])).toEqual([strike.vigor, hamstring.vigor]);
    expect(costs(['dagger'])).toEqual([23, 16]);
    expect(costs(['axe'])).toEqual([37, 26]);
    expect(costs(['mace'])).toEqual([38, 27]);
    expect(costs(['greatsword'])).toEqual([46, 32]);
    expect(costs(['maul'])).toEqual([53, 38]);
    expect(costs(['sword', 'dagger'])).toEqual([29, 20]);
    // The bear's swing is the calm one; the wolf's is two thirds of it.
    expect(costs(['maul'], 'bear')).toEqual([53, 38]);
    expect(costs(['sword'], 'wolf')).toEqual([23, 16]);
    expect(costs(['maul'], 'wolf')).toEqual([35, 25]);
    // Slowed it costs more, and under the floor of 1.5 s nothing less.
    expect(costs(['sword'], undefined, -0.5)).toEqual([52, 37]);
    expect(costs(['dagger'], 'wolf', 0.3)).toEqual([15, 10]);
    expect(costs(['dagger'], 'wolf', 0.6)).toEqual([15, 10]);
  });

  it('is never more than comes back in the swing it goes with', () => {
    expect(strike.vigorPerSecond).toBeLessThanOrEqual(COMBAT.vigor.regen);
    for (let every = 1.5; every < 9; every += 0.001)
      expect(styleVigor(strike.vigorPerSecond, every)).toBeLessThanOrEqual(
        COMBAT.vigor.regen * every + 1e-6,
      );
    // A sum that falls short of a whole point by nothing but its rounding is that point.
    expect(styleVigor(10, 2.9 + 0.1 - 1e-12)).toBe(30);
  });

  it('is refused by what the weapon in hand would make it cost', () => {
    const a = duel();
    a.stand(30);
    const choose = (hands: WeaponTypeId[], vigor: number) => {
      a.combat.wield('player', playerSwing(hands, 'human'));
      a.player.vigor = vigor;
      const ok = a.use('strike');
      if (ok) a.use('strike');
      return ok || a.all('refused').at(-1)!.text;
    };
    expect(choose(['maul'], 52)).toBe('Not enough endurance (needs 53)');
    expect(choose(['maul'], 53)).toBe(true);
    expect(choose(['dagger'], 22)).toBe('Not enough endurance (needs 23)');
    expect(choose(['dagger'], 23)).toBe(true);
  });

  it('is another once the weapon or the shape is, and is told before the swing', () => {
    const a = duel();
    a.combat.select('player', 'foe');
    a.steps(1);
    a.use('strike');
    const vigor = () => a.combat.styleAccount('player', 'strike').vigor;
    expect(vigor()).toBe(35);
    a.combat.wield('player', playerSwing(['maul'], 'human'));
    expect([a.player.held, vigor()]).toEqual(['strike', 53]);
    const clock = new ShapeClock(SHAPE_RULE, a.player);
    clock.take(a.combat.time, 'wolf');
    expect(vigor()).toBe(35);
    clock.leave();
    a.combat.wield('player', playerSwing(['dagger'], 'human'));
    expect(vigor()).toBe(23);
    // And it is what is paid.
    const landed = () => a.all('hit').length;
    for (let was = a.player.vigor; landed() < 2; was = a.player.vigor) {
      a.steps(1);
      if (landed() === 2) expect(a.player.vigor).toBeCloseTo(Math.min(100, was) - 23 + 10 * DT, 6);
    }
  });

  it('is that of the swing it was begun with, whatever is in the hands as it lands', () => {
    const a = duel({ numbers: EVEN });
    a.combat.select('player', 'foe');
    a.use('strike');
    a.steps(5);
    a.combat.wield('player', playerSwing(['maul'], 'human', EVEN));
    a.player.haste = 0.5;
    a.steps(16);
    expect([a.all('hit').length, a.player.vigor]).toEqual([0, 100]);
    a.steps(1);
    expect(a.all('hit').map((h) => h.style)).toEqual([138]);
    expect(a.player.vigor).toBeCloseTo(65 + 10 * DT, 9);
  });

  it('is paid once, as told when the swing began, whatever weapon and shape come meanwhile', () => {
    const HANDS: WeaponTypeId[][] = [['dagger'], ['sword'], ['maul'], ['sword', 'dagger']];
    let paidFor = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const r = rng(seed, 'styles-at-random');
      const a = duel({ health: 1e9, seed });
      const { combat, player } = a;
      let clock: ShapeClock | null = null;
      let owed: number | null = null;
      combat.select('player', 'foe');
      for (let k = 0; k < 3600; k++) {
        if (r.nextFloat() < 0.03)
          combat.wield('player', playerSwing(HANDS[Math.floor(r.nextFloat() * 4)], 'human'));
        if (r.nextFloat() < 0.01) {
          clock?.leave();
          clock = clock ? null : new ShapeClock({ lasts: 1e9, every: 1e9 }, player);
          clock?.take(0, r.nextFloat() < 0.5 ? 'bear' : 'wolf');
        }
        if (r.nextFloat() < 0.1) a.use(r.nextFloat() < 0.7 ? 'strike' : 'hamstring');
        const told = player.held && combat.styleAccount('player', player.held);
        const [was, seen] = [player.vigor, a.events.length];
        a.steps(1);
        let paid = 0;
        for (const e of a.events.slice(seen)) {
          if (e.type === 'held' && e.how === 'struck') {
            expect([owed, told && told.enough]).toEqual([null, true]);
            owed = told && told.vigor;
          }
          if (e.type === 'hit' && e.style !== undefined) {
            paid += owed!;
            owed = null;
            paidFor++;
          }
        }
        expect(was - paid).toBeGreaterThanOrEqual(-1e-6);
        expect(player.vigor).toBeCloseTo(Math.min(100, was - paid + 10 * DT), 6);
      }
    }
    expect(paidFor).toBeGreaterThan(100);
  });

  it('may be too much with a heavier weapon taken in hand: then a plain blow goes', () => {
    const a = duel();
    a.combat.select('player', 'foe');
    a.steps(1);
    a.player.vigor = 5;
    expect(a.use('strike')).toBe(true);
    a.combat.wield('player', playerSwing(['maul'], 'human'));
    expect(a.combat.styleAccount('player', 'strike')).toMatchObject({ enough: false, held: true });
    a.run(4);
    expect(a.begun()).toEqual(['auto', 'auto']);
    expect(a.all('refused').map((e) => e.text)).toEqual(['Not enough endurance (needs 53)']);
    expect(a.player.held).toBe(null);
  });

  it('short as the swing begins: a plain blow goes, it is told, and the style is let go', () => {
    const a = duel();
    a.combat.select('player', 'foe');
    a.steps(1);
    a.use('strike');
    a.run(1);
    // Something else has taken it meanwhile.
    a.player.vigor = 0;
    a.run(4);
    expect(a.begun()).toEqual(['auto', 'auto']);
    expect(a.all('refused').map((e) => [e.action, e.reason])).toEqual([['strike', 'vigor']]);
    expect(a.all('held').at(-1)).toMatchObject({ style: null, was: 'strike', how: 'vigor' });
    expect(a.player.held).toBe(null);
  });
});

describe('a held style waits', () => {
  it('out of reach, behind, out of sight, without a target or with a fallen one', () => {
    const waits: [
      string,
      (a: ReturnType<typeof duel>) => void,
      (a: ReturnType<typeof duel>) => void,
    ][] = [
      ['range', (a) => a.stand(30), (a) => a.stand(1.4)],
      ['facing', (a) => a.stand(-1.4), (a) => a.stand(1.4)],
      ['sight', (a) => (a.combat.sight = () => false), (a) => (a.combat.sight = () => true)],
      ['none', (a) => a.combat.clear('player'), (a) => a.combat.select('player', 'foe')],
      [
        'targetDead',
        (a) => a.combat.hurt('foe', 1e7),
        (a) => (a.combat.revive('foe'), a.combat.select('player', 'foe')),
      ],
    ];
    for (const [state, stop, go] of waits) {
      const a = duel();
      a.combat.select('player', 'foe');
      stop(a);
      a.use('strike');
      a.run(4);
      expect(a.begun(), state).toEqual([]);
      expect(a.combat.styleAccount('player', 'strike'), state).toMatchObject({
        held: true,
        state,
        due: 0,
      });
      go(a);
      a.steps(1);
      expect(a.begun(), state).toEqual(['strike']);
      expect(a.all('refused'), state).toEqual([]);
    }
  });

  it('through another target and another weapon, and goes as that weapon’s', () => {
    const a = duel({ numbers: EVEN });
    a.combat.select('player', 'foe');
    a.steps(1);
    a.use('strike');
    const maul = playerSwing(['maul'], 'human', EVEN);
    a.combat.wield('player', maul);
    a.combat.clear('player');
    a.combat.select('player', 'foe');
    expect(a.player.held).toBe('strike');
    // The plain blow is the maul's, and the style 39 points for each of its 5.39 s.
    const adds = Math.round(39 * maul.interval);
    expect(a.combat.styleAccount('player', 'strike').adds).toEqual([adds, adds]);
    a.run(4);
    const hit = a.all('hit').at(-1)!;
    expect(hit.style).toBe(adds);
    expect(hit.amount).toBe(Math.round(maul.damage[0] + 39 * maul.interval));
  });

  it('and says beforehand what it takes, what it adds and when it goes', () => {
    const a = duel();
    a.combat.select('player', 'foe');
    a.steps(1);
    a.run(1);
    const s = a.combat.styleAccount('player', 'strike');
    expect(s).toMatchObject({ held: false, vigor: 35, enough: true, state: 'swinging' });
    expect(s.due).toBeCloseTo(3.528 - 61 * DT, 9);
    // A fifth either side of 137.6.
    expect(s.adds).toEqual([110, 165]);
    expect(a.combat.styleAccount('player', 'hamstring')).toMatchObject({ vigor: 25, adds: [0, 0] });
  });
});

describe('hamstring cut with the swing', () => {
  it('lands the plain blow with its damage, and slows', () => {
    const a = duel({ numbers: EVEN });
    a.combat.select('player', 'foe');
    a.use('hamstring');
    a.run(1);
    expect(a.all('hit').map((h) => [h.ability, h.amount, h.style])).toEqual([['hamstring', 97, 0]]);
    expect(a.all('slow')).toEqual([
      expect.objectContaining({ target: 'foe', factor: 0.5, duration: 8 }),
    ]);
    expect(a.foe.speedFactor(a.combat.time)).toBe(0.5);
    expect(a.player.vigor).toBeCloseTo(75 + 10 * (1 - 21 * DT), 6);
  });

  it('slows nobody it has felled', () => {
    const a = duel({ health: 10 });
    a.combat.select('player', 'foe');
    a.use('hamstring');
    a.run(1);
    expect(a.foe.dead).toBe(true);
    expect([a.all('slow'), a.foe.slowUntil]).toEqual([[], -Infinity]);
  });
});

describe('a style in a shape', () => {
  /** The mean hit and its style's part over many swings, each with a style, and the swing (s). */
  const rage = (shape: string | null, weapon: 'dagger' | 'sword' | 'maul') => {
    const a = duel({ numbers: EVEN });
    a.combat.wield('player', playerSwing([weapon], 'human', EVEN));
    if (shape) new ShapeClock(SHAPE_RULE, a.player).take(0, shape);
    a.combat.select('player', 'foe');
    a.run(300, () => {
      a.player.vigor = 100;
      if (!a.player.held) a.use('strike');
    });
    const hits = a.all('hit').slice(1);
    const [first, second] = a.all('windup');
    return { hits, every: second.time - first.time };
  };

  it('is critical with the blow as a whole, and no might makes it heavier', () => {
    const { hits } = rage('bear', 'sword');
    const blow = playerSwing(['sword'], 'human', EVEN).damage[0];
    const share = 137.592 / (1.5 * blow + 137.592);
    for (const h of hits) {
      expect(h.critical).toBe(true);
      // One draw for both parts: the style's share of the hit is the same whatever it is.
      expect(Math.abs(h.style! - share * h.amount)).toBeLessThanOrEqual(1);
      expect(h.amount).toBeGreaterThanOrEqual(Math.round(1.1 * (1.5 * blow + 137.592)));
      expect(h.amount).toBeLessThanOrEqual(Math.round(2 * (1.5 * blow + 137.592)));
    }
  });

  it('comes oftener from the wolf and adds less, the same a second as the bear’s (D-1040)', () => {
    for (const weapon of ['dagger', 'sword', 'maul'] as const) {
      const [bear, wolf] = ['bear', 'wolf'].map((s) => {
        const { hits, every } = rage(s, weapon);
        // The style's part before the draw of the critical hit: its share of the rest of the hit.
        const [lo] = playerSwing([weapon], 'human', EVEN).damage;
        const blow = s === 'bear' ? 1.5 * lo : lo;
        const parts = hits.map((h) => (blow * h.style!) / (h.amount - h.style!));
        return { every, perSecond: parts.reduce((x, y) => x + y, 0) / parts.length / every };
      });
      expect(bear.every / wolf.every, weapon).toBeCloseTo(1.5, 1);
      expect(wolf.perSecond / bear.perSecond, weapon).toBeGreaterThan(0.97);
      expect(wolf.perSecond / bear.perSecond, weapon).toBeLessThan(1.03);
    }
  });

  it('goes by what is dealt and taken, as the blow does', () => {
    const a = duel({ numbers: EVEN });
    a.player.dealt = 0.5;
    a.foe.taken = 3;
    a.combat.select('player', 'foe');
    a.use('strike');
    a.run(1);
    expect(a.all('hit').map((h) => [h.amount, h.style])).toEqual([[352, 206]]);
  });
});

/**
 * Niklas, 2026-12-25: a slow weapon and a fast one do the same damage at different speeds. Damage a
 * second over ten minutes against one who does not fall, with a Strike on every swing it can.
 */
describe('the damage a second with a Strike on every swing', () => {
  const HANDS = {
    dagger: ['dagger'],
    sword: ['sword'],
    axe: ['axe'],
    mace: ['mace'],
    greatsword: ['greatsword'],
    maul: ['maul'],
    both: ['sword', 'dagger'],
  } satisfies Record<string, WeaponTypeId[]>;
  type Hands = keyof typeof HANDS;
  const ALL = Object.keys(HANDS) as Hands[];
  const SECONDS = 600;

  /** The damage a second and the swings that went without a style, over `seeds` fights. */
  const fight = (hands: Hands, shape: string | null, seeds: number) => {
    let sum = 0;
    let plain = 0;
    for (let seed = 1; seed <= seeds; seed++) {
      const a = duel({ health: 1e9, seed });
      a.combat.wield('player', playerSwing(HANDS[hands], 'human'));
      const forEver = { lasts: 1e9, every: 1e9 };
      if (shape) new ShapeClock(forEver, a.player).take(0, shape);
      a.combat.select('player', 'foe');
      a.run(SECONDS, () => {
        if (!a.player.held && a.combat.check('player', 'strike') === null) a.use('strike');
      });
      sum += a.all('hit').reduce((s, h) => s + h.amount, 0) / SECONDS;
      plain += a.begun().filter((b) => b === 'auto').length;
    }
    return { perSecond: sum / seeds, plain };
  };
  /** The mean damage a second by the formulas: no draw in it but the critical one's mean of 1.55. */
  const reckoned = (hands: Hands, shape: string | null) => {
    const { interval, damage } = playerSwing(HANDS[hands], 'human');
    const every = hasted(interval, shape === 'wolf' ? 1 / 3 : 0);
    const blow = ((damage[0] + damage[1]) / 2) * (shape === 'bear' ? 1.5 : 1);
    return ((blow + COMBAT.abilities.strike.base * every) / every) * (shape ? 1.55 : 1);
  };

  it.each([null, 'bear', 'wolf'])('is about one for every weapon in one hand (%s)', (shape) => {
    const sword = reckoned('sword', shape);
    for (const hands of ALL) {
      const { perSecond, plain } = fight(hands, shape, 3);
      // No swing goes without a style for want of vigor, and the fight is what the formulas say.
      expect(plain, hands).toBe(0);
      expect(Math.abs(perSecond / reckoned(hands, shape) - 1), hands).toBeLessThan(0.03);
    }
    for (const hands of ['dagger', 'axe', 'mace', 'both'] as const)
      expect(Math.abs(reckoned(hands, shape) / sword - 1), hands).toBeLessThan(0.025);
    // What the original's own formula gives a slow weapon and one for both hands.
    const more = (hands: Hands) => reckoned(hands, shape) / sword - 1;
    expect(more('greatsword')).toBeGreaterThan(0.05);
    expect(more('greatsword')).toBeLessThan(0.08);
    expect(more('maul')).toBeGreaterThan(0.06);
    expect(more('maul')).toBeLessThan(0.1);
  });

  it('the plain blow alone has that gain in it, and the style none', () => {
    const gain = (speed: number, hands: number) => (hands * (0.94 + 0.03 * speed)) / 1.048;
    const blow = (hands: Hands) => {
      const { interval, damage } = playerSwing(HANDS[hands], 'human');
      return (damage[0] + damage[1]) / 2 / interval;
    };
    expect(blow('dagger') / blow('sword')).toBeCloseTo(gain(2.4, 1), 9);
    expect(blow('mace') / blow('sword')).toBeCloseTo(gain(3.9, 1), 9);
    expect(blow('greatsword') / blow('sword')).toBeCloseTo(gain(4.7, 1.1), 9);
    expect(blow('maul') / blow('sword')).toBeCloseTo(gain(5.5, 1.1), 9);
    // In the whole, by the tenth more of both hands and by the speed.
    expect([gain(2.4, 1), gain(5.5, 1), gain(5.5, 1.1)].map((x) => +x.toFixed(3))).toEqual([
      0.966, 1.054, 1.16,
    ]);
  });

  it('is the same for the wolf as for the bear, where the floor is not reached (D-1040)', () => {
    for (const hands of ALL) {
      expect(reckoned(hands, 'wolf') / reckoned(hands, 'bear'), hands).toBeCloseTo(1, 9);
      const [bear, wolf] = ['bear', 'wolf'].map((s) => fight(hands, s, 3).perSecond);
      expect(Math.abs(wolf / bear - 1), hands).toBeLessThan(0.04);
    }
    // One whose calm swing is under 2.25 s would be held up by the floor; no weapon of ours is.
    for (const hands of ALL)
      expect(playerSwing(HANDS[hands], 'human').interval, hands).toBeGreaterThan(2.25);
  });
});

describe('a held style is let go', () => {
  it('by death, by a revival, and by a change of the rule', () => {
    const a = duel();
    a.use('strike');
    a.combat.hurt('player', 1e4);
    a.steps(1);
    expect(a.player.held).toBe(null);
    expect(a.use('strike')).toBe(false);
    expect(a.all('refused').at(-1)!.reason).toBe('dead');
    a.combat.revive('player');
    a.use('strike');
    a.combat.revive('player');
    expect(a.player.held).toBe(null);
    a.use('hamstring');
    a.combat.setStyles('swing');
    expect(a.player.held).toBe('hamstring');
    a.combat.setStyles('atOnce');
    a.steps(1);
    expect([a.player.held, a.combat.styles]).toEqual([null, 'atOnce']);
    expect(
      a
        .all('held')
        .filter((e) => e.style === null)
        .map((e) => e.how),
    ).toEqual(['death', 'revive', 'mode']);
  });

  it('and the blow under way lands by the rule it was begun by', () => {
    const a = duel({ numbers: EVEN });
    a.combat.select('player', 'foe');
    a.use('strike');
    a.steps(2);
    a.combat.setStyles('atOnce');
    // At once, beside the swing: what the styled blow will take is not to be had again.
    a.player.vigor = 60;
    expect(a.use('strike')).toBe(false);
    a.player.vigor = 100;
    expect(a.use('strike')).toBe(true);
    a.combat.setStyles('swing');
    a.run(1);
    expect(a.all('hit').map((h) => [h.amount, h.style])).toEqual([
      [105, undefined],
      [235, 138],
    ]);
  });
});

describe('beside a held style', () => {
  it('Second wind goes off at once and starts the global cooldown, which no style asks about', () => {
    const a = duel();
    a.combat.select('player', 'foe');
    a.steps(1);
    a.combat.hurt('player', 100);
    a.use('strike');
    expect(a.use('secondWind')).toBe(true);
    expect(a.player.held).toBe('strike');
    expect(a.combat.cooldown('player', 'secondWind')).toBe(45);
    expect(a.player.gcdUntil).toBeCloseTo(a.combat.time + 1.5, 9);
    expect(a.combat.cooldown('player', 'strike')).toBe(0);
    expect(a.use('hamstring')).toBe(true);
    a.run(7);
    expect(a.begun()).toEqual(['auto', 'hamstring']);
    expect(a.all('heal').length).toBe(6);
  });

  it('the same seed and the same keys make the same fight', () => {
    const fight = (seed: number) => {
      const a = duel({ seed });
      a.combat.select('player', 'foe');
      a.run(40, (k) => {
        if (k % 90 === 7) a.use(k % 4 === 0 ? 'hamstring' : 'strike');
        if (k === 600) a.use('secondWind');
      });
      return JSON.stringify(a.events);
    };
    expect(fight(4)).toBe(fight(4));
    expect(fight(4)).not.toBe(fight(5));
    const foes = () =>
      scriptedFight('rovare', { count: 2, people: 'human' }, 7, 1, {
        pursue: true,
        styles: 'swing',
      });
    expect(foes()).toEqual(foes());
  });
});
