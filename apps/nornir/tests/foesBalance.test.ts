/**
 * The fights before and after WP-2.172: whoever swings has slower and heavier blows since, and a
 * fight should last as long as it did and be about as hard. `BEFORE` is what the same script did on
 * the code before it, over the same seeds; the table is printed, and D-1065 has it whole. The
 * packs of vargar are the ones that grew harder, by how much is held here too. And that every people's blows can be left by one who takes 0.25 s to see them, calm and in a rage.
 */
import { describe, expect, it } from 'vitest';
import { foeKind } from '../src/game/foes';
import { fightBack, foesArena, scriptedFight, scriptedPack, testLayout } from './foesArena';

const SEEDS = [1983, 7, 4242, 11, 99, 5, 42, 777];
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** Of one who stands and strikes: the share won, the time (s) and the health left of 200. */
type Row = readonly [won: number, time: number, left: number];
const BEFORE: Record<string, Row> = {
  'rovare human': [1, 4.93, 183.9],
  'rovare dvarg': [1, 7.1, 156.1],
  'rovare alv': [1, 6.18, 194.4],
  'rovare vatte': [1, 2.37, 200],
  'rovare troll': [1, 12.42, 95.7],
  'barsark human': [1, 9.4, 133.4],
  'barsark dvarg': [1, 14.09, 58.6],
  'barsark alv': [1, 6.97, 168.8],
  'barsark vatte': [1, 4.78, 189.4],
  'barsark troll': [0.55, 14.31, 9.9],
  'ulvhedin human': [1, 9.52, 114.7],
  'ulvhedin dvarg': [1, 14.6, 71],
  'ulvhedin alv': [1, 6.97, 162.5],
  'ulvhedin vatte': [1, 4.78, 192.9],
  'ulvhedin troll': [0.49, 14.91, 11.2],
  draug: [1, 12.49, 114.6],
};
/**
 * The fights whose length is not within a tenth of what it was, and how far off they may be: they
 * are of so few blows that one more or less is over a tenth. No damage of the foes' changes that,
 * and the healths stay until phase 5 (D-1065).
 */
const APART: Record<string, number> = {
  'rovare human': 0.15,
  'barsark human': 0.25,
  'ulvhedin human': 0.13,
};

describe('the fights since the swings are slower', () => {
  it('last about as long as they did, and cost about as much', () => {
    const table: Record<string, object> = {};
    for (const [id, [won, time, left]] of Object.entries(BEFORE)) {
      const [kind, people] = id.split(' ') as [
        'rovare' | 'barsark' | 'ulvhedin' | 'draug',
        string?,
      ];
      const rs = SEEDS.flatMap((seed) =>
        Array.from({ length: 5 }, (_, k) =>
          scriptedFight(kind, { count: 1, ...(people ? { people } : {}) }, seed, k + 1, {
            pursue: true,
            night: kind === 'draug',
          }),
        ),
      );
      const now = {
        won: rs.filter((r) => r.won).length / rs.length,
        time: mean(rs.map((r) => r.time)),
        left: mean(rs.map((r) => r.health)),
      };
      table[id] = {
        'won before': won,
        'won now': +now.won.toFixed(2),
        's before': time,
        's now': +now.time.toFixed(1),
        'left before': left,
        'left now': Math.round(now.left),
      };
      expect(Math.abs(now.time / time - 1), id).toBeLessThan(APART[id] ?? 0.1);
      // A troll that rages beats one who stands in about half of the fights, as it did.
      expect(Math.abs(now.won - won), id).toBeLessThanOrEqual(won < 1 ? 0.2 : 0);
      // Within 30 of the player's 200.
      expect(Math.abs(now.left - left), id).toBeLessThan(30);
    }
    console.table(table);
  }, 120_000);
});

/**
 * Packs, of one who stands, strikes and runs after those who flee: the share won, the time (s), and
 * the least health on the way. Before; now, where a pack is harder than it was; and how far off now
 * may be. A varg's 70 health is a hair over a Strike and a blow together since the blow is heavier,
 * so that more of them live through both, flee, and come back (D-1065 asks for 65).
 */
const PACKS: Record<string, { before: Row; now?: Row }> = {
  'two vargar': { before: [1, 5.6, 168] },
  'three vargar': { before: [1, 10.7, 120] },
  'four vargar': { before: [1, 15.1, 67], now: [0.78, 17.5, 45] },
  'three under a jättevarg': { before: [0.6, 22.2, 16], now: [0.33, 21.7, 17] },
};

describe('the packs since the swings are slower', () => {
  it('are as hard as D-1065 says: two and three as they were, the larger ones harder', () => {
    const table: Record<string, object> = {};
    for (const [id, { before, now = before }] of Object.entries(PACKS)) {
      const n = id.startsWith('two') ? 2 : id.startsWith('three') ? 3 : 4;
      const leader = id.includes('jätte');
      const rs = SEEDS.flatMap((seed) =>
        Array.from({ length: 5 }, (_, k) => scriptedPack(n, seed, k + 1, { leader, pursue: true })),
      );
      const won = rs.filter((r) => r.won).length / rs.length;
      const time = mean(rs.map((r) => r.time));
      const least = mean(rs.map((r) => r.lowest));
      table[id] = {
        'won before': before[0],
        'won now': +won.toFixed(2),
        's before': before[1],
        's now': +time.toFixed(1),
        'least before': before[2],
        'least now': Math.round(least),
      };
      expect(Math.abs(won - now[0]), id).toBeLessThanOrEqual(now[0] === 1 ? 0 : 0.15);
      expect(Math.abs(time / before[1] - 1), id).toBeLessThan(0.21);
      expect(Math.abs(least - now[2]), id).toBeLessThan(15);
    }
    console.table(table);
  }, 60_000);
});

/** Everybody whose blows can be left, by kind and people. */
const EVERYBODY = (['rovare', 'barsark', 'ulvhedin'] as const).flatMap((kind) =>
  foeKind(kind).peoples!.map((people) => [kind, people] as const),
);

describe('one who takes 0.25 s to step back', () => {
  it.each(EVERYBODY)('is not hit by a %s, %s, calm or raging', (kind, people) => {
    for (const seed of SEEDS.slice(0, 3)) {
      const a = foesArena(testLayout(), { seed, attempt: 1 });
      a.place(0, 0, 0);
      const [f] = a.spawn(kind, 0, 12, { people, count: 1 }).foes;
      const script = fightBack(a, { dodge: 0.3, react: 0.25, pursue: true });
      const moods = new Set<string>();
      // Neither falls, and it does not flee; it rages for the length of the fight.
      a.run(45, () => {
        a.player.health = a.player.spec.health;
        f.fighter.health = 1e6;
        if (a.events.at(-1)?.type === 'windup') moods.add(f.mood);
        script();
      });
      const of = (type: 'windup' | 'hit') =>
        a.events.filter((e) => e.type === type && e.id === f.id).length;
      expect(of('windup'), `${seed}`).toBeGreaterThan(5);
      expect(of('hit'), `${seed}`).toBe(0);
      if (kind !== 'rovare') expect(moods.has('rage')).toBe(true);
    }
  });

  // One that is wounded roars with the player close by, and its first blow in the rage comes from
  // nearer than any other: an alv's bärsärk with 0.05 s less of a wind-up lands every other of them.
  it.each(EVERYBODY)(
    'nor in a whole fight, with a roar brought on by wounds: %s, %s',
    (kind, people) => {
      let raged = 0;
      for (const seed of SEEDS)
        for (const attempt of [1, 2, 3]) {
          const a = foesArena(testLayout(), { seed, attempt });
          a.place(0, 0, 0);
          const [f] = a.spawn(kind, 0, 12, { people, count: 1 }).foes;
          a.runUntil(60, () => !f.alive, fightBack(a, { dodge: 0.3, react: 0.25, pursue: true }));
          expect(f.alive).toBe(false);
          expect(
            a.events.filter((e) => e.type === 'hit' && e.id === f.id),
            `${seed}`,
          ).toEqual([]);
          if (a.foeEvents.some((e) => e.type === 'mood' && e.mood === 'rage')) raged++;
        }
      if (kind !== 'rovare') expect(raged).toBeGreaterThan(5);
    },
  );
});
