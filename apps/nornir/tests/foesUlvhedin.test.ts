/**
 * The ulvhedin (WP-2.169, P-056): the bärsärk's overlay with the wolf's shape and gift. That its
 * swing comes 1.5 times as often in the shape, and each blow, a critical one, is as heavy besides
 * and as long in coming as before; that it does what a bärsärk does in a rage; that it is about as
 * hard a fight, of any people; and that the bärsärk's own fights stay what they are.
 */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { capsuleInShape, shapeById } from '../src/game/character/shapes';
import { foeKind, FOES, foeSwing, foeVariant } from '../src/game/foes';
import type { FoeNumbers } from '../src/game/foes';
import { PROVING_ULVHEDIN, ProvingGround } from '../src/game/proving';
import type { WeaponTypeId } from '../src/game/rules';
import { fightBack, foesArena, scriptedFight, testLayout } from './foesArena';
import type { FoesArena } from './foesArena';

const RAGE = FOES.rage;
const PEOPLES = foeKind('ulvhedin').peoples!;
type Kind = 'barsark' | 'ulvhedin';
type Hit = Extract<FoesArena['events'][number], { type: 'hit' }>;
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const rowOf = (kind: Kind, people: string): FoeNumbers =>
  FOES.variants[foeVariant(kind, people, 'human')];

/**
 * One of a kind through a whole rage and its rest, neither falling: what it did meanwhile. With
 * `weapons` it has those in place of its own, at a bärsärk's damage a second.
 */
function rage(kind: Kind, people: string, weapons?: readonly WeaponTypeId[], attempt = 1) {
  const a = foesArena(testLayout(), { seed: 1983, attempt });
  a.place(0, 0, 0);
  const [f] = a.spawn(kind, 0, 12, { people, count: 1 }).foes;
  if (weapons) a.combat.wield(f.id, foeSwing(rowOf('barsark', people), f.people, weapons));
  const keepUp = () => {
    a.player.health = a.player.spec.health;
    f.fighter.health = f.fighter.spec.health;
  };
  a.runUntil(20, () => f.mood === 'rage', keepUp);
  const raging = { ...f.fighter };
  const begun = a.events.length;
  a.runUntil(40, () => f.mood === 'spent', keepUp);
  const events = a.events.slice(begun);
  const blows = events.filter((e) => e.type === 'windup' && e.id === f.id);
  const hits = events.filter((e): e is Hit => e.type === 'hit' && e.id === f.id);
  return { a, f, keepUp, raging, blows, hits };
}

describe('ulvhedin: the rage', () => {
  it.each(PEOPLES)('strikes 1.5 times as often, critical hits, as readably: %s', (people) => {
    const n = rowOf('ulvhedin', people);
    const { raging, blows, hits, f, a, keepUp } = rage('ulvhedin', people);
    expect(raging).toMatchObject({
      haste: 0,
      swift: 1 / 3,
      critical: true,
      might: 1,
      taken: 1,
      unguarded: true,
      dealt: 1,
    });
    const { interval, damage } = f.fighter.spec.swing!;
    const every = (blows[blows.length - 1].time - blows[0].time) / (blows.length - 1);
    expect(every).toBeCloseTo(interval / 1.5, 1);
    // The wind-up is the calm one's, and is over before the next begins.
    for (const b of blows) expect(b.type === 'windup' && b.duration).toBe(n.swing.windup);
    expect(every).toBeGreaterThan(1.5 * n.swing.windup);
    for (const h of hits) {
      expect(h.critical).toBe(true);
      expect(h.amount).toBeGreaterThanOrEqual(Math.round(1.1 * damage[0]));
      expect(h.amount).toBeLessThanOrEqual(Math.round(2 * damage[1]));
    }
    // Spent, it is slower than calm, and nothing of the wolf is left on it.
    expect(f.fighter).toMatchObject({
      haste: -1 / 3,
      swift: 0,
      critical: false,
      unguarded: false,
      taken: 1.5,
    });
    a.run(RAGE.spent.for + 0.1, keepUp);
    expect(f.fighter).toMatchObject({ haste: 0, swift: 0, critical: false, taken: 1 });
  });

  it.each(PEOPLES)('does about what the bear does, in half as many blows again: %s', (people) => {
    // With the same two swords, over ten rages: how often it strikes, and what it does by that.
    const does = (kind: Kind) => {
      const all = Array.from({ length: 10 }, (_, k) =>
        rage(kind, people, ['sword', 'sword'], k + 1),
      );
      const every = mean(
        all.map(({ blows: b }) => (b[b.length - 1].time - b[0].time) / (b.length - 1)),
      );
      const blow = mean(all.flatMap(({ hits }) => hits.map((h) => h.amount)));
      return { rate: blow / every, blows: 1 / every };
    };
    const [bear, wolf] = [does('barsark'), does('ulvhedin')];
    expect(wolf.blows / bear.blows).toBeGreaterThan(1.35);
    expect(wolf.blows / bear.blows).toBeLessThan(1.65);
    expect(wolf.rate / bear.rate).toBeGreaterThan(0.9);
    expect(wolf.rate / bear.rate).toBeLessThan(1.1);
  });

  it('is roused, turned and spent as a bärsärk, in a wolf’s body', () => {
    const told = (kind: Kind) => {
      const { a, f, keepUp } = rage(kind, 'human', ['sword', 'sword']);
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
      expect(f.fighter.swift).toBe(1 / 3);
      a.combat.hurt(end === 'fall' ? f.id : 'player', 5000);
      a.run(0.1);
      expect([f.mood, f.shape, f.fighter.swift, f.fighter.haste], end).toEqual([
        'calm',
        null,
        0,
        0,
      ]);
    }
  });
});

describe('ulvhedin and bärsärk: as hard as each other', () => {
  /** Forty fights with each seed; what is `won` is of forty as well. */
  const fights = (kind: Kind, people: string, seeds = [1983]) => {
    const rs = seeds.flatMap((seed) =>
      Array.from({ length: 40 }, (_, k) =>
        scriptedFight(kind, { people, count: 1 }, seed, k + 1, { pursue: true }),
      ),
    );
    return {
      won: rs.filter((r) => r.won).length / seeds.length,
      time: +mean(rs.map((r) => r.time)).toFixed(1),
      left: Math.round(mean(rs.map((r) => r.health))),
      blows: +mean(rs.map((r) => r.blows)).toFixed(1),
    };
  };

  it('costs one who stands and strikes about the same, with no figure of its own to make it so', () => {
    const table: Record<string, ReturnType<typeof fights>> = {};
    for (const people of PEOPLES) {
      const [bear, wolf] = (['barsark', 'ulvhedin'] as const).map((kind) => {
        return (table[`${kind} ${people}`] = fights(kind, people));
      });
      // Of the player's 600. Health and damage are their level's and equal (D-1216): what is left
      // between them is their weapons and the bear's few heavy hits against the wolf's many.
      expect(Math.abs(wolf.left - bear.left), people).toBeLessThan(150);
      expect(Math.abs(wolf.won - bear.won), people).toBeLessThanOrEqual(4);
      // Under two thirds of a swing of the player's: 1.5 s of 2.4 s then, 2 s of 3.5 s now.
      expect(Math.abs(wolf.time - bear.time), people).toBeLessThan(2);
    }
    console.table(table);
  }, 120_000);
});

describe('the bärsärk, beside it', () => {
  it('fights event for event as it did when WP-2.172 gave it its swing and D-1066 its blows', () => {
    const of = (people: string, count: number) => {
      const a = foesArena(testLayout(), { seed: 1983, attempt: 3 });
      a.place(0, 0, 0);
      a.spawn('barsark', 0, 12, { people, count });
      a.runUntil(
        90,
        () => a.player.dead || a.foes.all.every((f) => !f.alive),
        fightBack(a, { pursue: true }),
      );
      // By the formulas first, whatever the digest says: every blow is its weapons', heavier by
      // half and a critical one in the shape, none begins sooner than its swing after another, and
      // each lands its wind-up later, unless who struck it or whom it was for is dead by then.
      for (const f of a.foes.all) {
        const { interval, damage } = f.fighter.spec.swing!;
        expect(interval).toBeGreaterThan(3);
        for (const e of a.events) {
          if (e.type !== 'hit' || e.id !== f.id) continue;
          const [least, most] = e.critical ? [1.5 * 1.1, 1.5 * 2] : [1, 1];
          expect(e.amount).toBeGreaterThanOrEqual(Math.round(damage[0] * least));
          expect(e.amount).toBeLessThanOrEqual(Math.round(damage[1] * most));
        }
        const begun = a.events.filter((e) => e.type === 'windup' && e.id === f.id);
        begun.slice(1).forEach((e, i) => {
          expect(e.time - begun[i].time).toBeGreaterThan(interval - 0.05);
        });
        const { windup } = f.fighter.spec.swing!;
        for (const w of begun) {
          const lands = a.events.find((e) => e.type === 'hit' && e.id === f.id && e.time > w.time);
          if (lands) expect(lands.time - w.time).toBeCloseTo(windup, 1);
          else expect(a.player.dead || f.fighter.dead).toBe(true);
        }
      }
      // Who had what share of a fall (D-1581) and the parts of a hit (D-1668) came after these digests
      // and change no fight.
      const tell = [...a.events, ...a.foeEvents].map((e) => ({
        ...e,
        ...('shares' in e ? { shares: undefined } : {}),
        second: undefined,
        more: undefined,
        time: e.time.toFixed(3),
        ...('health' in e ? { health: e.health.toFixed(2) } : {}),
      }));
      return createHash('sha256').update(JSON.stringify(tell)).digest('hex').slice(0, 12);
    };
    expect({
      human: of('human', 2),
      dvarg: of('dvarg', 1),
      alv: of('alv', 2),
      vatte: of('vatte', 2),
      troll: of('troll', 1),
    }).toEqual(DIGESTS);
  });
});

/**
 * The fights above; new with WP-2.196, by which a rage takes a blow as it is, with WP-2.172, which changed every swing in them, and with D-1066, by which a
 * blow lands and is begun from as far as the player's. The other peoples' again with D-1214, by which they
 * all move as a människa does. All five with WP-2.195, which has their health and damage from class,
 * level and people, all again with WP-2.203: the original's health, and with WP-2.215: a blow's range
 * is the original's by training.
 */
const DIGESTS = {
  human: 'f9b1de48e9f5',
  dvarg: '54a0c75b5f75',
  alv: '380d55aa4088',
  vatte: 'b643142e99af',
  troll: '9bc3b5b5a08c',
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
