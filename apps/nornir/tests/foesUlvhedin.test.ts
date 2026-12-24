/**
 * The ulvhedin (WP-2.169, P-056): the bärsärk's overlay with the wolf's shape and gift. That its
 * swing comes 1.5 times as often as the rage alone would have it, and each blow is as heavy and as
 * long in coming as before; that it does what a bärsärk does in a rage; that it is about as hard a
 * fight, of any people; whose blows can still be left, and by whom; and that the bärsärk's own
 * fights are what they were before the gifts were split.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { capsuleInShape, shapeById } from '../src/game/character/shapes';
import { foeKind, FOES, foeVariant } from '../src/game/foes';
import type { FoeNumbers } from '../src/game/foes';
import { PROVING_ULVHEDIN, ProvingGround } from '../src/game/proving';
import { fightBack, foesArena, scriptedFight, testLayout } from './foesArena';
import type { FoesArena } from './foesArena';

const RAGE = FOES.rage;
const PEOPLES = foeKind('ulvhedin').peoples!;
type Kind = 'barsark' | 'ulvhedin';
type Hit = Extract<FoesArena['events'][number], { type: 'hit' }>;
const rowOf = (kind: Kind, people: string): FoeNumbers =>
  FOES.variants[foeVariant(kind, people, 'human')];

/** One of a kind through a whole rage and its rest, neither falling: what it did meanwhile. */
function rage(kind: Kind, people: string) {
  const a = foesArena(testLayout(), { seed: 1983, attempt: 1 });
  a.place(0, 0, 0);
  const [f] = a.spawn(kind, 0, 12, { people, count: 1 }).foes;
  const keepUp = () => {
    a.player.health = a.player.spec.health;
    f.fighter.health = f.fighter.spec.health;
  };
  a.runUntil(20, () => f.mood === 'rage', keepUp);
  const raging = { ...f.fighter };
  const [from, begun] = [a.combat.time, a.events.length];
  a.runUntil(40, () => f.mood === 'spent', keepUp);
  const to = a.combat.time;
  const events = a.events.slice(begun);
  const blows = events.filter((e) => e.type === 'windup' && e.id === f.id);
  const hits = events.filter((e): e is Hit => e.type === 'hit' && e.id === f.id);
  return { a, f, keepUp, raging, seconds: to - from, blows, hits };
}

describe('ulvhedin: the rage', () => {
  it.each(PEOPLES)('strikes 2.25 times as often, as heavily and as readably: %s', (people) => {
    const n = rowOf('ulvhedin', people);
    const { raging, blows, hits, f, a, keepUp } = rage('ulvhedin', people);
    expect(raging).toMatchObject({ haste: 1.5, swift: 1.5, critical: 1, taken: 1.5, dealt: 1 });
    const every = (blows[blows.length - 1].time - blows[0].time) / (blows.length - 1);
    expect(every).toBeCloseTo(n.swing.interval / 2.25, 2);
    // The telegraph is the calm one's, and is over before the next begins.
    for (const b of blows) expect(b.type === 'windup' && b.duration).toBe(n.swing.windup);
    expect(every).toBeGreaterThan(1.5 * n.swing.windup);
    for (const h of hits) {
      expect(h.critical).toBeUndefined();
      expect(h.amount).toBeGreaterThanOrEqual(n.swing.damage[0]);
      expect(h.amount).toBeLessThanOrEqual(n.swing.damage[1]);
    }
    // Spent, it is slower than calm, and nothing of the wolf is left on it.
    expect(f.fighter).toMatchObject({ haste: 0.75, swift: 1, critical: 1, taken: 1.5 });
    a.run(RAGE.spent.for + 0.1, keepUp);
    expect(f.fighter).toMatchObject({ haste: 1, swift: 1, critical: 1, taken: 1 });
  });

  it.each(PEOPLES)('does about what the bear does, in half as many blows again: %s', (people) => {
    const does = (kind: Kind) => {
      const { hits, seconds } = rage(kind, people);
      return { rate: hits.reduce((s, h) => s + h.amount, 0) / seconds, blows: hits.length };
    };
    const [bear, wolf] = [does('barsark'), does('ulvhedin')];
    expect(wolf.blows / bear.blows).toBeGreaterThan(1.35);
    expect(wolf.blows / bear.blows).toBeLessThan(1.65);
    expect(wolf.rate / bear.rate).toBeGreaterThan(0.9);
    expect(wolf.rate / bear.rate).toBeLessThan(1.1);
  });

  it('is roused, turned and spent as a bärsärk, in a wolf’s body', () => {
    const told = (kind: Kind) => {
      const { a, f, keepUp } = rage(kind, 'human');
      a.run(8, keepUp);
      expect(f.mood).toBe('calm');
      return a.foeEvents
        .filter((e) => e.type === 'mood' || e.type === 'telegraph' || e.type === 'shape')
        .map((e) => [
          e.time.toFixed(3),
          e.type === 'mood' ? e.mood : e.type === 'telegraph' ? e.duration : (e.shape?.id ?? null),
        ]);
    };
    const wolf = told('ulvhedin');
    expect(wolf).toEqual(told('barsark').map(([t, x]) => [t, x === 'bear' ? 'wolf' : x]));
    expect(wolf.map(([, x]) => x)).toEqual([
      'rouse',
      RAGE.rouse,
      'wolf',
      'rage',
      'spent',
      null,
      'calm',
    ]);
  });

  it('has the wolf’s capsule in its shape, as tall as itself', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const [f] = a.spawn('ulvhedin', 0, 12, { people: 'human', count: 1 }).foes;
    expect(f.hamn?.id).toBe('wolf');
    a.runUntil(
      20,
      () => f.shape !== null,
      () => (a.player.health = 200),
    );
    expect(f.shape).toEqual(f.hamn);
    expect(f.capsule).toEqual(capsuleInShape(shapeById('wolf')!, f.person.height));
    expect(f.capsule.height).toBeCloseTo(f.person.height, 6);
  });

  it('is taken off by the fall and by the way home', () => {
    for (const end of ['fall', 'home'] as const) {
      const { a, f } = (() => {
        const b = foesArena();
        b.place(0, 0, 0);
        const [g] = b.spawn('ulvhedin', 0, 12, { people: 'alv', count: 1 }).foes;
        b.runUntil(
          20,
          () => g.mood === 'rage',
          () => {
            b.player.health = 200;
            g.fighter.health = g.fighter.spec.health;
          },
        );
        return { a: b, f: g };
      })();
      expect(f.fighter.swift).toBe(1.5);
      a.combat.hurt(end === 'fall' ? f.id : 'player', 5000);
      a.run(0.1);
      expect([f.mood, f.shape, f.fighter.swift, f.fighter.haste], end).toEqual([
        'calm',
        null,
        1,
        1,
      ]);
    }
  });
});

describe('ulvhedin and bärsärk: as hard as each other', () => {
  const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
  /** Forty fights with each seed; what is `won` is of forty as well. */
  const fights = (kind: Kind, people: string, opts: { dodge?: number }, seeds = [1983]) => {
    const rs = seeds.flatMap((seed) =>
      Array.from({ length: 40 }, (_, k) =>
        scriptedFight(kind, { people }, seed, k + 1, { pursue: true, ...opts }),
      ),
    );
    return {
      won: rs.filter((r) => r.won).length / seeds.length,
      time: +mean(rs.map((r) => r.time)).toFixed(1),
      left: Math.round(mean(rs.map((r) => r.health))),
      blows: +mean(rs.map((r) => r.blows)).toFixed(1),
      misses: +mean(rs.map((r) => r.misses)).toFixed(1),
    };
  };

  it('costs one who stands and strikes about the same, and one who steps back at once nothing', () => {
    const table: Record<string, ReturnType<typeof fights>> = {};
    for (const people of PEOPLES) {
      const [bear, wolf] = (['barsark', 'ulvhedin'] as const).map((kind) => {
        // A troll is beaten about as often as not, so one seed's forty tell little of how often.
        const seeds = people === 'troll' ? [1983, 7, 4242, 11, 99] : [1983];
        const stands = (table[`${kind} ${people}, stands`] = fights(kind, people, {}, seeds));
        const steps = (table[`${kind} ${people}, steps back`] = fights(kind, people, {
          dodge: 0.4,
        }));
        return { stands, steps };
      });
      // Of the player's 200; the troll beats one who stands in about half of the fights.
      expect(Math.abs(wolf.stands.left - bear.stands.left), people).toBeLessThan(25);
      expect(Math.abs(wolf.stands.won - bear.stands.won), people).toBeLessThanOrEqual(4);
      expect(Math.abs(wolf.stands.time - bear.stands.time), people).toBeLessThan(1.5);
      expect(wolf.steps.won, people).toBe(40);
      expect(wolf.steps.left, people).toBeGreaterThan(190);
    }
    console.table(table);
  }, 120_000);

  it('lands on one who takes 0.25 s to step back as a bärsärk of its people does', () => {
    // How long before it lands a blow shows is the people's: a dvärg's and a troll's can be left.
    const landed = (kind: Kind, people: string) => {
      const a = foesArena(testLayout(), { seed: 1983, attempt: 1 });
      a.place(0, 0, 0);
      const [f] = a.spawn(kind, 0, 12, { people, count: 1 }).foes;
      const script = fightBack(a, { dodge: 0.4, react: 0.25, pursue: true });
      const each = () => {
        a.player.health = a.player.spec.health;
        f.fighter.health = f.fighter.spec.health;
        script();
      };
      a.runUntil(20, () => f.mood === 'rage', each);
      const begun = a.events.length;
      a.runUntil(40, () => f.mood === 'spent', each);
      const of = (type: 'windup' | 'hit') =>
        a.events.slice(begun).filter((e) => e.type === type && e.id === f.id).length;
      expect(of('windup')).toBeGreaterThan(9);
      return of('hit') / of('windup');
    };
    for (const people of PEOPLES)
      for (const kind of ['barsark', 'ulvhedin'] as const) {
        const share = landed(kind, people);
        if (people === 'dvarg' || people === 'troll') expect(share, `${kind} ${people}`).toBe(0);
        else expect(share, `${kind} ${people}`).toBeGreaterThan(0.9);
      }
  }, 60_000);
});

describe('the bärsärk, beside it', () => {
  it('fights event for event as before the gifts were split', () => {
    // Taken from the code before WP-2.169 and compared with it whole; here it is rounded.
    const of = (people: string, count: number, dodge?: number) => {
      const a = foesArena(testLayout(), { seed: 1983, attempt: 3 });
      a.place(0, 0, 0);
      a.spawn('barsark', 0, 12, { people, count });
      a.runUntil(
        90,
        () => a.player.dead || a.foes.all.every((f) => !f.alive),
        fightBack(a, { pursue: true, ...(dodge ? { dodge } : {}) }),
      );
      const tell = [...a.events, ...a.foeEvents].map((e) => ({
        ...e,
        time: e.time.toFixed(3),
        ...('health' in e ? { health: e.health.toFixed(2) } : {}),
      }));
      return createHash('sha256').update(JSON.stringify(tell)).digest('hex').slice(0, 12);
    };
    expect({
      human: of('human', 2),
      dvarg: of('dvarg', 1),
      alv: of('alv', 2, 0.4),
      vatte: of('vatte', 2),
      troll: of('troll', 1, 0.75),
    }).toEqual(DIGESTS);
  });
});

/** The fights above on the code before WP-2.169. */
const DIGESTS = {
  human: '6da211555666',
  dvarg: 'ab1a3ed2f4b2',
  alv: '0c25d5eaeabb',
  vatte: '467ef37887b8',
  troll: '2dcd5607a2b7',
};

describe('the ulvhednar’s spots', () => {
  it('are level, dry ground as far as each roams', () => {
    const g = new ProvingGround();
    for (const s of PROVING_ULVHEDIN) {
      const r = rowOf('ulvhedin', s.people!).group.home;
      for (let dx = -r; dx <= r; dx += 2)
        for (let dy = -r; dy <= r; dy += 2) {
          if (Math.hypot(dx, dy) > r) continue;
          expect(Math.abs(g.groundAt(s.x + dx, s.y + dy) ?? NaN), s.label).toBeLessThan(0.3);
          expect(g.waterLevel(g.direction(s.x + dx, s.y + dy)), s.label).toBeNull();
        }
    }
  });
});
