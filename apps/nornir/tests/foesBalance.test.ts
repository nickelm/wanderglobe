/**
 * The fights before WP-2.172 and now (D-1065, D-1066): whoever swings has slower and heavier blows
 * since, nobody steps out of one, and a fight should last as long as it did and be about as hard.
 * `BEFORE` is what the same script did on the code before the package, over the same seeds; the
 * table is printed, and D-1065 has it whole. And what it is worth to back away the whole time.
 */
import { describe, expect, it } from 'vitest';
import { scriptedFight, scriptedPack } from './foesArena';

const SEEDS = [1983, 7, 4242, 11, 99, 5, 42, 777];
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
type Kind = 'rovare' | 'barsark' | 'ulvhedin' | 'draug';

/** The scripted player against `count` of a row (a kind and a people): forty fights. */
function fights(id: string, opts: { away?: boolean } = {}, count = 1) {
  const [kind, people] = id.split(' ') as [Kind, string?];
  const rs = SEEDS.flatMap((seed) =>
    Array.from({ length: 5 }, (_, k) =>
      scriptedFight(kind, { count, ...(people ? { people } : {}) }, seed, k + 1, {
        pursue: true,
        night: kind === 'draug',
        ...opts,
      }),
    ),
  );
  return {
    won: mean(rs.map((r) => (r.won ? 1 : 0))),
    killed: mean(rs.map((r) => r.killed)),
    time: mean(rs.map((r) => r.time)),
    left: mean(rs.map((r) => r.health)),
    blows: mean(rs.map((r) => r.blows)),
  };
}

/** The share won, the time (s) and the health left of 200. */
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
 * are of so few blows that one more or less is over a tenth, whatever a foe's damage.
 */
const APART: Record<string, number> = { 'rovare human': 0.15, 'barsark vatte': 0.2 };

describe('the fights since the swings are slower', () => {
  it('last about as long as they did, and cost about as much', () => {
    const table: Record<string, object> = {};
    for (const [id, [won, time, left]] of Object.entries(BEFORE)) {
      const now = fights(id);
      table[id] = {
        'won before': won,
        'won now': +now.won.toFixed(2),
        's before': time,
        's now': +now.time.toFixed(1),
        'left before': left,
        'left now': Math.round(now.left),
      };
      expect(Math.abs(now.time / time - 1), id).toBeLessThan(APART[id] ?? 0.1);
      // A troll that rages beats the player in about half of the fights, as it did.
      expect(Math.abs(now.won - won), id).toBeLessThanOrEqual(won < 1 ? 0.2 : 0);
      // Within 30 of the player's 200.
      expect(Math.abs(now.left - left), id).toBeLessThan(30);
    }
    console.table(table);
  }, 120_000);

  it('are not won unhurt by backing away from a foe that is faster', () => {
    const table: Record<string, object> = {};
    const row = (id: string, count = 1) => {
      const [stands, away] = [fights(id, {}, count), fights(id, { away: true }, count)];
      const show = (r: typeof stands) =>
        `${(100 * r.won).toFixed(0)}% ${r.time.toFixed(1)} s ${r.left.toFixed(0)} left ` +
        `${r.blows.toFixed(1)} blows ${r.killed.toFixed(1)} killed`;
      table[`${count} ${id}`] = { stands: show(stands), 'backs away': show(away) };
      return { stands, away };
    };
    // It comes on and strikes as often as it does one who stands.
    for (const id of ['rovare human', 'rovare dvarg', 'barsark human']) {
      const { stands, away } = row(id);
      expect(away.blows, id).toBeGreaterThan(stands.blows - 0.5);
      expect(away.left, id).toBeLessThan(stands.left + 10);
    }
    // A troll too, and it is not felled at all: it goes home at its leash.
    const troll = row('rovare troll');
    expect(troll.away.blows).toBeGreaterThan(1.5);
    expect(troll.away.killed).toBeLessThan(0.1);
    // A draug is slower than a player who walks backward: neither strikes the other.
    const draug = row('draug');
    expect([draug.away.blows, draug.away.killed]).toEqual([0, 0]);
    // Of two bärsärkar the player falls to about as many.
    const two = row('barsark human', 2);
    expect(Math.abs(two.away.won - two.stands.won)).toBeLessThan(0.25);
    console.table(table);
  }, 120_000);
});

/**
 * Packs: the share won, the time (s), and the least health on the way. Before; now, with 65 health
 * to a varg in place of 70, so that a Strike and a blow together fell most of them as they did.
 */
const PACKS: Record<string, { before: Row; now: Row }> = {
  'two vargar': { before: [1, 5.6, 168], now: [1, 5.2, 177] },
  'three vargar': { before: [1, 10.7, 120], now: [1, 8.1, 135] },
  'four vargar': { before: [1, 15.1, 67], now: [1, 12.3, 80] },
  'three under a jättevarg': { before: [0.6, 22.2, 16], now: [0.75, 20.1, 41] },
};

describe('the packs since the swings are slower', () => {
  it('are as hard as D-1065 says: about as they were, the larger ones a little easier', () => {
    const table: Record<string, object> = {};
    for (const [id, { before, now }] of Object.entries(PACKS)) {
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
      expect(Math.abs(won - now[0]), id).toBeLessThanOrEqual(now[0] === 1 ? 0.05 : 0.15);
      expect(Math.abs(time / now[1] - 1), id).toBeLessThan(0.1);
      expect(Math.abs(least - now[2]), id).toBeLessThan(15);
    }
    console.table(table);
  }, 60_000);
});
