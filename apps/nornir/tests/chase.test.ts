/**
 * What a chase costs and when it ends (D-1580, D-1581): the sprint and its endurance, foes that reach
 * nobody and go home, foes too weak to begin a fight, and what a host in the world asks of the foes'
 * and the wolves' groups: who lives where by a key, how far it follows, and that one group goes alone.
 */
import { describe, expect, it } from 'vitest';
import { PLAIN } from '../src/game/classes';
import { COMBAT, conTo } from '../src/game/combat';
import { CONS, conOf } from '../src/game/rules';
import type { Con } from '../src/game/rules';
import { foesArena, testLayout } from './foesArena';
import type { FoesArena } from './foesArena';

const field = () => foesArena(testLayout([], 600), { chances: true });

/** Runs the player north at its full run, at what the rules let it. */
const running = (a: FoesArena) => () => {
  a.runToward(0);
  a.pc.pace = a.player.speedFactor(a.combat.time);
};

describe('the sprint (D-1580)', () => {
  it('is 1.3 times as fast, costs 5 a second while one moves, and ends out of breath', () => {
    const a = field();
    a.place(0, -500, 0);
    expect(a.combat.sprint('player')).toBe(true);
    expect(a.player.speedFactor(a.combat.time)).toBe(1.3);
    const from = a.at().y;
    const t = a.runUntil(30, () => !a.player.sprinting, running(a));
    // From 100 down to 5: 19 s.
    expect(t).toBeCloseTo(19, 0);
    expect(a.at().y - from).toBeGreaterThan(210);
    expect(a.events.filter((e) => e.type === 'sprint')).toEqual([
      expect.objectContaining({ on: true }),
      expect.objectContaining({ on: false, how: 'spent' }),
    ]);
    // Too short of it to begin again at once; what one has comes back once one runs as before.
    expect(a.combat.checkSprint('player')).toEqual({ reason: 'vigor', value: 10 });
    a.run(1, running(a));
    expect(a.combat.checkSprint('player')).toBeNull();
  });

  it('ends when asked, costs nothing at rest, and ends after 6 s of it', () => {
    const a = field();
    a.place(0, 0, 0);
    a.combat.sprint('player');
    a.run(2, running(a));
    a.combat.sprint('player');
    expect(a.player.sprinting).toBe(false);
    expect(a.player.vigor).toBeCloseTo(90, 0);
    a.stand();
    a.combat.sprint('player');
    a.run(5);
    expect(a.player.sprinting).toBe(true);
    expect(a.player.vigor).toBe(100);
    a.run(2);
    expect(a.player.sprinting).toBe(false);
  });

  it('is slowed by what slows, and free in a Charge', () => {
    const a = field();
    a.place(0, 0, 0);
    a.combat.teach('player', [], undefined, 1);
    a.combat.sprint('player');
    a.player.slowUntil = a.combat.time + 1;
    a.player.slowFactor = 0.5;
    expect(a.player.speedFactor(a.combat.time)).toBeCloseTo(0.65, 9);
    a.player.slowUntil = 0;
    a.combat.surge('player');
    const { vigor } = a.player;
    a.run(3, running(a));
    expect(a.player.vigor).toBeGreaterThanOrEqual(vigor);
    expect(a.player.speedFactor(a.combat.time)).toBe(COMBAT.surge.speed);
  });
});

describe('a chase that reaches nobody', () => {
  it('ends 25 s after the last blow either way', () => {
    for (const kind of ['foe', 'wolf'] as const) {
      const a = field();
      a.place(0, -500, 0);
      const ends = { leash: 5000 };
      const group =
        kind === 'foe'
          ? a.spawn('rovare', 0, -515, { count: 1, level: PLAIN.level, ...ends })
          : a.wolves.spawn(a.ground.direction(0, -515), 2, ends);
      const all = 'foes' in group ? group.foes : group.wolves;
      expect(a.runUntil(8, () => all.some((f) => f.state === 'chase'))).toBeLessThan(8);
      // Ahead of it for as long as it lasts, never so far that it loses sight.
      const t = a.runUntil(
        60,
        () => all.every((f) => f.state === 'return'),
        () => {
          const near = Math.min(...all.map((f) => a.apart(f)));
          a.runToward(0);
          a.pc.pace = near < 9 ? 1.5 : near < 14 ? 0.8 : 0;
        },
      );
      expect(
        a.events.some((e) => e.type === 'hit'),
        kind,
      ).toBe(false);
      expect(t, kind).toBeGreaterThan(COMBAT.chase.quits - 3);
      expect(t, kind).toBeLessThan(COMBAT.chase.quits + 3);
    }
  });
});

describe('con (D-1581)', () => {
  it('is the original’s table', () => {
    const row = (own: number) =>
      CONS.map((c) => {
        const of = Array.from({ length: 80 }, (_, i) => i).filter((l) => conOf(own, l) === c);
        return of.length === 0 ? '' : `${of[0]}-${of.at(-1)}`;
      });
    expect(row(5)).toEqual(['0-2', '3-3', '4-4', '5-5', '6-6', '7-7', '8-79']);
    expect(row(20)).toEqual(['0-13', '14-15', '16-18', '19-20', '21-22', '23-25', '26-79']);
    expect(row(50)).toEqual(['0-35', '36-40', '41-45', '46-50', '51-55', '56-60', '61-79']);
  });

  it('has one’s own level yellow at every level, and never falls with the foe’s', () => {
    for (let own = 1; own <= 50; own++) {
      expect(conOf(own, own)).toBe('yellow');
      const order = Array.from({ length: 90 }, (_, l) => CONS.indexOf(conOf(own, l)));
      expect(order).toEqual([...order].sort((p, q) => p - q));
    }
  });

  it('keeps gray foes from beginning a fight, and not from answering one', () => {
    const asks = (level: number): [Con, boolean] => {
      const a = field();
      a.place(0, 0, 0);
      const [f] = a.spawn('rovare', 0, 10, { count: 1, level }).foes;
      const t = a.runUntil(6, () => f.fighting);
      if (t === Infinity) {
        a.strike(f, 5);
        expect(a.runUntil(3, () => f.fighting)).toBeLessThan(3);
      }
      return [conTo(a.player, f.fighter), t < Infinity];
    };
    expect(asks(PLAIN.level)).toEqual(['yellow', true]);
    expect(asks(15)).toEqual(['gray', false]);
  });
});

describe('what a host in the world asks', () => {
  it('the same people by the same key, whoever else has come', () => {
    const looks = (before: number, key?: string) => {
      const a = field();
      a.place(0, -400, 0);
      for (let i = 0; i < before; i++) a.spawn('rovare', 60 * i, 200);
      return a.spawn('rovare', 0, 40, { count: 3, key }).foes.map((f) => f.appearance);
    };
    expect(looks(2, 'camp/7')).toEqual(looks(0, 'camp/7'));
    expect(looks(0, 'camp/8')).not.toEqual(looks(0, 'camp/7'));
    expect(looks(2)).not.toEqual(looks(0));
  });

  it('one group gone, the others as they were, and gone after a reset', () => {
    const a = field();
    a.place(0, -400, 0);
    const [one, two] = [0, 60].map((x) => a.spawn('rovare', x, 200, { count: 2 }));
    const [p, q] = [0, 60].map((x) => a.wolves.spawn(a.ground.direction(x, 260), 2));
    a.foes.dismissGroup(one);
    a.wolves.dismissPack(p);
    for (const f of [...one.foes, ...p.wolves]) expect(a.combat.fighters.has(f.id)).toBe(false);
    expect(a.foes.all).toEqual(two.foes);
    expect(a.wolves.all).toEqual(q.wolves);
    a.foes.reset();
    a.wolves.reset();
    expect([a.foes.all.length, a.wolves.all.length]).toEqual([2, 2]);
    a.run(0.5);
  });

  it('who had what share in a fall', () => {
    const a = field();
    a.place(0, -400, 0);
    const [f] = a.spawn('rovare', 0, 200, { count: 1 }).foes;
    a.combat.add({ ...a.combat.playerSpec(), id: 'friend' });
    const { full } = f.fighter;
    a.combat.hurt(f.id, full / 4, 'friend');
    a.combat.hurt(f.id, 2 * full, 'player');
    const [end] = a.combat.drain().filter((e) => e.type === 'death');
    expect(end).toMatchObject({ by: 'player', shares: { friend: 0.25, player: 0.75 } });
  });
});
