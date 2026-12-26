/**
 * The huskarl (WP-2.171, D-1206): the tank whose shape is the stag's. Badly hurt, and only then, it
 * turns into a stag in the midst of the fight, once, for 30 s, with a fifth more health and nothing
 * else (D-1205); it neither rages nor flees; and how hard a fight it is beside the bärsärk of its
 * people, under both rules of when the player's styles strike.
 */
import { describe, expect, it } from 'vitest';
import { shapeGift, STAG_RULE } from '../src/game/combat';
import type { StyleMode } from '../src/game/combat';
import { foeKind, FOES } from '../src/game/foes';
import { foesArena, scriptedFight, testLayout } from './foesArena';

const H = FOES.huskarl;
const PEOPLES = foeKind('huskarl').peoples!;
const SEEDS = [1983, 7, 4242, 11, 99, 5, 42, 777];
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

/** The player who stands before one huskarl; `keepUp` holds both at a share of their health. */
function meet(people = 'human') {
  const a = foesArena(testLayout());
  a.place(0, 0, 0);
  const [f] = a.spawn('huskarl', 0, 8, { people, count: 1 }).foes;
  const full = f.fighter.spec.health;
  const keepUp = (share: number) => () => {
    a.player.health = a.player.spec.health;
    f.fighter.health = share * full;
  };
  const windups = () => a.events.filter((e) => e.type === 'windup' && e.id === f.id);
  const moods = () => a.foeEvents.filter((e) => e.type === 'mood').map((e) => e.mood);
  return { a, f, full, keepUp, windups, moods };
}

describe('huskarl: the stag', () => {
  it.each(PEOPLES)('comes when it is badly hurt, not before, and gives health alone: %s', (id) => {
    const { a, f, full, keepUp, moods } = meet(id);
    expect(f.hamn?.id).toBe('stag');
    a.run(20, keepUp(H.below + 0.01));
    expect([f.shape, moods()]).toEqual([null, []]);
    f.fighter.health = H.below * full;
    a.runUntil(0.1, () => f.mood === 'rouse');
    // Nothing hurts it from here, so that what the shape gives is seen.
    a.runUntil(1, () => f.shape !== null, keepUp(H.below));
    expect(a.foes.time - f.moodSince).toBeLessThan(0.05);
    expect(f.shape).toEqual(f.hamn);
    // By its level: 30% at 60, and 20% for a vätte of 30.
    const { hale } = shapeGift('stag', f.n.level);
    expect(hale).toBe(id === 'vatte' ? 1.2 : 1.3);
    expect(f.fighter.health).toBeCloseTo((H.below + hale! - 1) * full, 6);
    expect(f.fighter.full).toBeCloseTo(hale! * full, 6);
    const { critical, might, swift, charges, taken, haste } = f.fighter;
    expect([critical, might, swift, charges, taken, haste, f.pace]).toEqual([
      false,
      1,
      0,
      0,
      1,
      0,
      1,
    ]);
    // It never rages, and is not spent.
    expect(moods()).toEqual(['rouse', 'calm']);
  });

  it('lasts 30 s and does not come again in the fight', () => {
    const { a, f, keepUp, moods } = meet();
    a.runUntil(20, () => f.shape !== null, keepUp(0.3));
    const from = a.foes.time;
    a.runUntil(60, () => f.shape === null, keepUp(0.3));
    expect(a.foes.time - from).toBeCloseTo(STAG_RULE.lasts, 1);
    expect([f.fighter.hale, f.mood]).toEqual([1, 'calm']);
    a.run(60, keepUp(0.1));
    expect([f.shape, f.state, moods()]).toEqual([null, 'chase', ['rouse', 'calm']]);
  });

  it.each(PEOPLES)('delays no blow of its own: %s', (id) => {
    const { a, f, keepUp, windups } = meet(id);
    a.runUntil(10, () => windups().length > 1, keepUp(1));
    a.runUntil(20, () => f.shape !== null, keepUp(0.3));
    a.run(20, keepUp(0.3));
    const times = windups().map((e) => e.time);
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    expect(gaps.length).toBeGreaterThan(3);
    for (const gap of gaps) expect(gap).toBeCloseTo(f.fighter.spec.swing!.interval, 1);
  });

  it('is left as it goes home, and gives it no more than its own health', () => {
    const { a, f, full, keepUp } = meet();
    a.runUntil(20, () => f.shape !== null, keepUp(0.3));
    f.fighter.health = f.fighter.full;
    a.foes.startReturn(f);
    expect([f.shape, f.mood, f.fighter.health]).toEqual([null, 'calm', full]);
  });

  it('leaves it a person as it falls', () => {
    const { a, f, keepUp } = meet();
    a.runUntil(20, () => f.shape !== null, keepUp(0.3));
    a.combat.hurt(f.id, 5000);
    a.run(0.1);
    expect([f.state, f.shape]).toEqual(['dead', null]);
  });
});

describe('huskarl: how hard it is', () => {
  const fights = (kind: 'barsark' | 'huskarl', people: string, styles: StyleMode) =>
    SEEDS.flatMap((s) =>
      [1, 2, 3].map((k) => scriptedFight(kind, { people, count: 1 }, s, k, { styles })),
    );

  it.each(PEOPLES.flatMap((p) => (['atOnce', 'swing'] as const).map((m) => [p, m] as const)))(
    'is a fight one who stands and strikes can win, and no worse than a troll that rages: %s, %s',
    (people, styles) => {
      const own = fights('huskarl', people, styles);
      expect(own.every((r) => r.fled === 0)).toBe(true);
      // Its damage is by the classes' table and tuned to nothing (D-1215).
      const other = fights('barsark', people, styles);
      const left = (rs: typeof own) => mean(rs.map((r) => r.health));
      const won = (rs: typeof own) => mean(rs.map((r) => +r.won));
      expect(left(own) - left(other)).toBeGreaterThan(-60);
      expect(won(own)).toBeGreaterThanOrEqual(won(other));
    },
    30_000,
  );
});
