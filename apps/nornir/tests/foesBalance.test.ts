/**
 * How hard each foe is for the scripted player (WP-2.195). Health and damage follow from class, level
 * and people (D-1216) and are tuned to nothing, so the table is what comes of the rule, not what it
 * aims at: a change to it is to be meant. And what it is worth to back away the whole time, and how
 * hard the wolves' packs are, whose numbers are their own (D-1065).
 */
import { describe, expect, it } from 'vitest';
import { scriptedFight, scriptedPack } from './foesArena';

const SEEDS = [1983, 7, 4242, 11, 99, 5, 42, 777];
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
type Kind = 'rovare' | 'barsark' | 'ulvhedin' | 'galtbarsark' | 'huskarl' | 'draug';

/** The scripted player against `count` of a row (a kind and a people), all of level 30: forty fights. */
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

/** The share won, the time (s) and the health left of 600. */
type Row = readonly [won: number, time: number, left: number];
const NOW: Record<string, Row> = {
  'rovare human': [1, 10.3, 414],
  'rovare dvarg': [1, 9.0, 394],
  'rovare alv': [1, 9.0, 508],
  'rovare vatte': [1, 9.6, 480],
  'rovare troll': [1, 8.5, 271],
  'barsark human': [1, 7.8, 273],
  'barsark dvarg': [1, 7.5, 261],
  'barsark alv': [1, 7.0, 330],
  'barsark vatte': [1, 7.6, 287],
  'barsark troll': [1, 6.9, 205],
  'ulvhedin human': [1, 6.8, 381],
  'ulvhedin dvarg': [1, 7.4, 349],
  'ulvhedin alv': [1, 6.6, 400],
  'ulvhedin vatte': [1, 6.7, 389],
  'ulvhedin troll': [1, 6.9, 343],
  'galtbarsark human': [1, 5.4, 428],
  'galtbarsark dvarg': [1, 5.7, 428],
  'galtbarsark alv': [1, 5.3, 440],
  'galtbarsark vatte': [1, 5.3, 434],
  'galtbarsark troll': [1, 5.6, 404],
  'huskarl human': [1, 10.0, 308],
  'huskarl dvarg': [1, 12.4, 274],
  'huskarl alv': [1, 9.4, 323],
  'huskarl vatte': [1, 9.8, 296],
  'huskarl troll': [1, 11.8, 284],
  draug: [1, 12.3, 331],
};

describe('the fights with foes by class, level and people', () => {
  it('last as long and cost as much as the table says', () => {
    const table: Record<string, object> = {};
    for (const [id, [won, time, left]] of Object.entries(NOW)) {
      const now = fights(id);
      table[id] = { won: now.won, s: +now.time.toFixed(1), left: Math.round(now.left) };
      expect(Math.abs(now.won - won), id).toBeLessThanOrEqual(0.03);
      expect(Math.abs(now.time / time - 1), id).toBeLessThan(0.05);
      expect(Math.abs(now.left - left), id).toBeLessThan(15);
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
    // It comes on, and hurts who backs away about half as much as one who stands. One that stops
    // to roar loses ground by it, and at some levels the last blow of the fight (WP-2.195).
    for (const id of ['rovare human', 'rovare dvarg', 'rovare troll', 'barsark human']) {
      const { stands, away } = row(id);
      expect(away.blows, id).toBeGreaterThan(stands.blows - 0.8);
      expect(600 - away.left, id).toBeGreaterThan(0.45 * (600 - stands.left));
    }
    // A draug is slower than a player who walks backward: neither strikes the other.
    const draug = row('draug');
    expect([draug.away.blows, draug.away.killed]).toEqual([0, 0]);
    // Two bärsärkar beat one who stands. Each stops to roar, so that who backs away meets them one
    // at a time, and wins about two fights in three, never without a wound (WP-2.195).
    const two = row('barsark human', 2);
    expect(two.stands.won).toBeLessThan(0.25);
    expect(two.away.won).toBeLessThan(0.85);
    expect(two.away.left).toBeLessThan(300);
    console.table(table);
  }, 120_000);
});

/**
 * Packs: the share won, the time (s), and the least health on the way, of 600. Before: with the slower
 * swings of D-1065, in the points of then times three. Now: with the original's (WP-2.203).
 */
const PACKS: Record<string, { before: Row; now: Row }> = {
  'two vargar': { before: [1, 5.2, 531], now: [1, 5.3, 529] },
  'three vargar': { before: [1, 8.1, 405], now: [1, 8.0, 401] },
  'four vargar': { before: [1, 12.3, 240], now: [1, 12.4, 238] },
  'three under a jättevarg': { before: [0.75, 20.1, 123], now: [0.8, 20.2, 117] },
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
      expect(Math.abs(least - now[2]), id).toBeLessThan(45);
    }
    console.table(table);
  }, 60_000);
});
