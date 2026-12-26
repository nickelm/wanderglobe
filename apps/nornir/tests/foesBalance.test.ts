/**
 * How hard each foe is for the scripted player (WP-2.195). Health and damage follow from class, level
 * and people (D-1216) and are tuned to nothing, so the table is what comes of the rule, not what it
 * aims at: a change to it is to be meant. And what it is worth to back away the whole time, and how
 * hard the wolves' packs are, whose numbers are their own (D-1065).
 */
import { describe, expect, it } from 'vitest';
import { guardOf, PLAIN } from '../src/game/classes';
import { scriptedFight, scriptedPack } from './foesArena';

const SEEDS = [1983, 7, 4242, 11, 99, 5, 42, 777];
/** The page's fight: blows are avoided and missed, the player a bärsärk in leather with a sword (WP-2.196). */
const REAL = {
  chances: true,
  guard: guardOf(PLAIN, { weapons: ['sword'], shield: false, armor: 'leather' }),
};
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
        ...REAL,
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
  'rovare human': [1, 14.4, 420],
  'rovare dvarg': [1, 18.1, 329],
  'rovare alv': [1, 11, 475],
  'rovare vatte': [1, 14.3, 483],
  'rovare troll': [1, 12.6, 337],
  'barsark human': [0.975, 11.7, 315],
  'barsark dvarg': [0.975, 12.5, 280],
  'barsark alv': [1, 10.3, 332],
  'barsark vatte': [1, 11.4, 318],
  'barsark troll': [0.875, 12, 255],
  'ulvhedin human': [1, 12, 284],
  'ulvhedin dvarg': [0.95, 13, 263],
  'ulvhedin alv': [0.975, 10.6, 342],
  'ulvhedin vatte': [1, 11.9, 290],
  'ulvhedin troll': [0.975, 11.8, 295],
  'galtbarsark human': [1, 8.9, 352],
  'galtbarsark dvarg': [1, 10.5, 317],
  'galtbarsark alv': [1, 8.3, 377],
  'galtbarsark vatte': [1, 8.6, 368],
  'galtbarsark troll': [0.95, 9.6, 322],
  'huskarl human': [0.85, 24, 196],
  'huskarl dvarg': [0.875, 25.7, 195],
  'huskarl alv': [0.925, 22.5, 217],
  'huskarl vatte': [0.875, 23.2, 218],
  'huskarl troll': [0.95, 19.6, 269],
  draug: [1, 14.9, 364],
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
 * swings of D-1065, in the points of then times three. Now: with the original's (WP-2.203), and
 * with blows that miss (WP-2.196).
 */
const PACKS: Record<string, { before: Row; now: Row }> = {
  'two vargar': { before: [1, 5.2, 531], now: [1, 6.1, 543] },
  'three vargar': { before: [1, 8.1, 405], now: [1, 10.1, 421] },
  'four vargar': { before: [1, 12.3, 240], now: [0.95, 15, 275] },
  'three under a jättevarg': { before: [0.75, 20.1, 123], now: [0.93, 23.9, 177] },
};

describe('the packs since the swings are slower', () => {
  it('are as hard as D-1065 says: about as they were, the larger ones a little easier', () => {
    const table: Record<string, object> = {};
    for (const [id, { before, now }] of Object.entries(PACKS)) {
      const n = id.startsWith('two') ? 2 : id.startsWith('three') ? 3 : 4;
      const leader = id.includes('jätte');
      const rs = SEEDS.flatMap((seed) =>
        Array.from({ length: 5 }, (_, k) =>
          scriptedPack(n, seed, k + 1, { leader, pursue: true, ...REAL }),
        ),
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
