/**
 * The bärsärk's rage (WP-2.161, P-054; `berserk.ts`) on synthetic ground, beside the base
 * machine's tests (`foes.test.ts`): when it is roused and that its roar is told ahead; that
 * a bärsärk that roars stands and begins no blow; what the rage lays on its speed, its
 * blows and the blows it takes; that raging it does not flee and spent it may; the spent time
 * after it; the shape it goes into as it roars, for 30 s and not again before 300, and what that is
 * to its body; that every hit in it is a critical one, and nobody else's is; that it is calm again
 * when the fight is over; and the scripted fights against one and two.
 */
import { describe, expect, it } from 'vitest';
import { rng } from '@nickelm/wanderglobe/core';
import { COMBAT, playerSwing } from '../src/game/combat';
import { capsuleInShape, shapeById } from '../src/game/character/shapes';
import { foeKind, foeShape, FOES } from '../src/game/foes';
import type { Foe, FoeMood } from '../src/game/foes';
import { fightBack, foesArena, scriptedFight, testLayout } from './foesArena';
import type { FoesArena, FoesArenaOptions } from './foesArena';

const ROW = FOES.variants.barsark;
const RAGE = FOES.rage;
/** A step of the rules (s): what a time read off the events may be late by. */
const STEP = FOES.step;

/** The player's weapon without its spread: every auto-attack is 32.3. */
const EVEN = { ...COMBAT, weapon: { ...COMBAT.weapon, spread: 0 } };

/** One bärsärk in the chase, the player 14 m south of it. */
function fight(opts: FoesArenaOptions = {}) {
  const a = foesArena(testLayout(), opts);
  a.place(0, 0, 0);
  const [f] = a.spawn('barsark', 0, 14, { people: 'human', count: 1 }).foes;
  a.runUntil(3, () => f.state === 'chase');
  /** Neither falls: the player's health and the bärsärk's are kept up, the latter at `floor`. */
  const keepUp = (floor: number) => () => {
    a.player.health = a.player.spec.health;
    if (f.fighter.health < floor) f.fighter.health = floor;
  };
  return { a, f, keepUp };
}

type Events = FoesArena['events'];
type Hit = Extract<Events[number], { type: 'hit' }>;
type Windup = Extract<Events[number], { type: 'windup' }>;
type MoodEvent = Extract<FoesArena['foeEvents'][number], { type: 'mood' }>;

const moods = (a: FoesArena) => a.foeEvents.filter((e): e is MoodEvent => e.type === 'mood');
/** When the foe's mood became `mood` for the `nth` time (the rules' clock, s). */
const moodAt = (a: FoesArena, mood: FoeMood, nth = 0) =>
  moods(a).filter((e) => e.mood === mood)[nth]?.time ?? NaN;
const windups = (a: FoesArena, f: Foe) =>
  a.events.filter((e): e is Windup => e.type === 'windup' && e.id === f.id);
const hitsBy = (a: FoesArena, id: string) =>
  a.events.filter((e): e is Hit => e.type === 'hit' && e.id === id);
/** Those of `list` strictly inside a span of the clock, a little off its ends. */
const within = <T extends { time: number }>(list: T[], from: number, to: number) =>
  list.filter((e) => e.time > from + 0.05 && e.time < to - 0.05);

/** From the end of the roar until the shape, taken within it, is worn out (s). */
const RAGES = RAGE.shape.lasts - (RAGE.rouse - RAGE.turn);

describe('bärsärk: the roar', () => {
  it('begins at 60% of its health, and is told 1.6 s ahead', () => {
    const { a, f } = fight();
    // A point over 60% of its health; then a point under.
    a.combat.hurt(f.id, 0.4 * ROW.health - 1, 'player');
    a.run(1);
    expect(f.mood).toBe('calm');
    a.combat.hurt(f.id, 2, 'player');
    // A blow of its own under way lands first.
    const waited = a.runUntil(1, () => f.mood === 'rouse');
    expect(waited).toBeLessThanOrEqual(ROW.swing.windup + 2 * STEP);
    const told = a.foeEvents.filter((e) => e.type === 'telegraph');
    expect(told).toEqual([
      {
        type: 'telegraph',
        time: moodAt(a, 'rouse'),
        id: f.id,
        what: 'rouse',
        duration: RAGE.rouse,
      },
    ]);
    expect(RAGE.rouse).toBe(1.6);
    // Well inside the fight's first 10 s: it was the health that set it off.
    expect(a.foes.time - f.foughtSince).toBeLessThan(RAGE.after - 2);
    a.runUntil(3, () => f.mood === 'rage');
    expect(moodAt(a, 'rage') - moodAt(a, 'rouse')).toBeCloseTo(RAGE.rouse, 5);
  });

  it('begins 10 s into a fight whatever its health', () => {
    const { a, f, keepUp } = fight();
    const began = a.foeEvents.find((e) => e.type === 'state' && e.state === 'alert')!.time;
    a.runUntil(15, () => f.mood === 'rouse', keepUp(ROW.health));
    expect(f.fighter.health).toBe(ROW.health);
    const after = moodAt(a, 'rouse') - began;
    expect(after).toBeGreaterThanOrEqual(RAGE.after - 1e-6);
    expect(after).toBeLessThanOrEqual(RAGE.after + ROW.swing.windup + 2 * STEP);
  });

  it('stands and begins no blow while it roars, and finishes a blow before it', () => {
    const { a, f, keepUp } = fight();
    a.runUntil(15, () => f.mood === 'rouse', keepUp(ROW.health));
    const at = a.at(f);
    const from = moodAt(a, 'rouse');
    let moved = 0;
    let top = 0;
    a.runUntil(
      3,
      () => f.mood !== 'rouse',
      () => {
        keepUp(ROW.health)();
        const p = a.at(f);
        moved = Math.max(moved, Math.hypot(p.x - at.x, p.y - at.y));
        top = Math.max(top, f.speed);
      },
    );
    const to = moodAt(a, 'rage');
    expect(to - from).toBeCloseTo(RAGE.rouse, 5);
    expect(moved).toBeLessThan(0.05);
    expect(top).toBeLessThan(0.3);
    // It still has its target, and the save rule still counts it.
    expect(f.state).toBe('chase');
    expect(f.fighter.target).toBe('player');
    expect(a.foes.hunting('player')).toBe(1);
    // No wind-up of its own between the roar's start and its end; the last before it had landed.
    const mine = windups(a, f);
    expect(mine.length).toBeGreaterThan(2);
    expect(mine.filter((w) => w.time > from - 1e-6 && w.time < to - 1e-6)).toEqual([]);
    for (const w of mine.filter((w) => w.time < from))
      expect(w.time + w.duration).toBeLessThanOrEqual(from + 1e-6);
    // The first blow of the rage begins as the roar ends, or when the swing before it is over.
    const { interval } = f.fighter.spec.swing!;
    const due = Math.max(to, mine.filter((w) => w.time < from).at(-1)!.time + interval);
    a.run(due - to + 0.2, keepUp(ROW.health));
    const first = windups(a, f).find((w) => w.time >= to - 1e-6)!;
    expect(Math.abs(first.time - due)).toBeLessThan(0.1);
  });

  it('does not come to a bärsärk at rest, nor to one that shouts', () => {
    const a = foesArena();
    a.place(0, -100, 0);
    const [f] = a.spawn('barsark', 0, 14, { people: 'human', count: 1 }).foes;
    a.run(15);
    expect(f.state).toBe('rest');
    expect(moods(a)).toEqual([]);
    // Hurt below 60% as it shouts: the roar waits for the chase.
    a.place(0, 0, 0);
    a.runUntil(2, () => f.state === 'alert');
    a.combat.hurt(f.id, 0.45 * ROW.health, 'player');
    a.runUntil(1, () => f.state !== 'alert');
    expect(moods(a)).toEqual([]);
    a.runUntil(1, () => f.mood === 'rouse');
    expect(f.mood).toBe('rouse');
    expect(f.state).toBe('chase');
  });
});

describe('bärsärk: the rage', () => {
  it('strikes as often as calm, 1.5 times as hard and every hit a critical one', () => {
    const { a, f, keepUp } = fight();
    const { interval, damage } = f.fighter.spec.swing!;
    a.runUntil(15, () => f.mood === 'rage', keepUp(ROW.health));
    const from = moodAt(a, 'rage');
    a.runUntil(32, () => f.mood === 'spent', keepUp(ROW.health));
    const to = moodAt(a, 'spent');
    expect(to - from).toBeCloseTo(RAGES, 5);
    const raging = within(windups(a, f), from, to);
    expect(raging.length).toBeGreaterThanOrEqual(7);
    // The rage has no haste of its own (D-1040): the bear's swing is its weapons'.
    expect(interval).toBeGreaterThan(3.5);
    for (let i = 1; i < raging.length; i++)
      expect(raging[i].time - raging[i - 1].time).toBeCloseTo(interval, 1);
    const calm = windups(a, f).filter((w) => w.time < moodAt(a, 'rouse'));
    for (let i = 1; i < calm.length; i++)
      expect(calm[i].time - calm[i - 1].time).toBeCloseTo(interval, 1);
    // The blows that landed in the rage: 1.5 times its own and a tenth to the whole of that on top,
    // in whole points, each a critical one.
    const landed = within(hitsBy(a, f.id), from, to);
    const blows = landed.map((h) => h.amount);
    expect(landed.every((h) => h.critical === true)).toBe(true);
    expect(blows.length).toBeGreaterThanOrEqual(7);
    expect(Math.min(...blows)).toBeGreaterThanOrEqual(Math.round(damage[0] * 1.5 * 1.1));
    expect(Math.max(...blows)).toBeLessThanOrEqual(Math.round(damage[1] * 1.5 * 2));
    expect(Math.max(...blows)).toBeGreaterThan(damage[1] * 1.5);
    const before = hitsBy(a, f.id)
      .filter((h) => h.time < moodAt(a, 'rouse'))
      .map((h) => h.amount);
    expect(before.length).toBeGreaterThan(1);
    expect(Math.min(...before)).toBeGreaterThanOrEqual(Math.round(damage[0]));
    expect(Math.max(...before)).toBeLessThanOrEqual(Math.round(damage[1]));
    // Before it, and after it, no hit is; nor is any of the player's.
    a.run(5.5, keepUp(ROW.health));
    const others = a.events.filter(
      (e): e is Hit => e.type === 'hit' && (e.id !== f.id || e.time < from || e.time > to),
    );
    expect(others.some((h) => h.id === f.id && h.time > to)).toBe(true);
    expect(others.filter((h) => h.critical !== undefined)).toEqual([]);
    expect(f.fighter).toMatchObject({
      critical: false,
      might: 1,
      taken: RAGE.spent.taken,
      haste: RAGE.spent.haste,
    });
  });

  it('takes one and a half times every blow: 32.3 lands as 48, raging and spent', () => {
    const { a, f, keepUp } = fight({ combat: EVEN });
    a.combat.select('player', f.id);
    const [W] = playerSwing([], null, EVEN).damage;
    // Kept at 120, so that no blow of 48 takes it under the quarter at which it would flee.
    a.runUntil(60, () => f.mood === 'calm' && moods(a).length > 0, keepUp(120));
    const roused = moodAt(a, 'rouse');
    const rage = moodAt(a, 'rage');
    const spent = moodAt(a, 'spent');
    const calm = moodAt(a, 'calm');
    const mine = () => hitsBy(a, 'player').filter((h) => h.target === f.id && h.ability === 'auto');
    const amounts = (from: number, to: number) => within(mine(), from, to).map((h) => h.amount);
    // Calm, the blow as it is; roaring, half of it.
    expect(amounts(0, roused).length).toBeGreaterThan(1);
    expect(new Set(amounts(0, roused))).toEqual(new Set([Math.round(W)]));
    for (const x of amounts(roused, rage)) expect(x).toBe(Math.round(W * RAGE.guard));
    expect(amounts(rage, spent).length).toBeGreaterThanOrEqual(4);
    expect(new Set(amounts(rage, spent))).toEqual(new Set([Math.round(W * RAGE.taken)]));
    expect([Math.round(W), Math.round(W * RAGE.taken)]).toEqual([32, 48]);
    expect(amounts(spent, calm).length).toBeGreaterThanOrEqual(2);
    expect(new Set(amounts(spent, calm))).toEqual(new Set([Math.round(W * RAGE.spent.taken)]));
    a.run(6, keepUp(120));
    expect(amounts(calm, Infinity).length).toBeGreaterThanOrEqual(1);
    expect(new Set(amounts(calm, Infinity))).toEqual(new Set([Math.round(W)]));
  });

  it('shrugs off half of a blow while it roars', () => {
    expect(RAGE.guard).toBe(0.5);
    const { a, f, keepUp } = fight({ combat: EVEN });
    a.combat.select('player', f.id);
    a.runUntil(15, () => f.mood === 'rouse', keepUp(100));
    expect(f.fighter.taken).toBe(0.5);
    // A Strike lands on the roaring bärsärk within its 1.6 s.
    expect(a.combat.use('player', 'strike')).toBe(true);
    a.runUntil(3, () => f.mood === 'rage', keepUp(100));
    expect(f.fighter.taken).toBe(RAGE.taken);
    const struck = hitsBy(a, 'player').filter((h) => h.target === f.id && h.ability === 'strike');
    expect(struck).toHaveLength(1);
    expect(struck[0].time).toBeLessThan(moodAt(a, 'rage'));
    // Half of 35.1.
    expect(struck[0].amount).toBe(18);
  });

  it('shows its rage to a player who keeps striking: longer than before, and in every fight', () => {
    /** Twenty scripted fights against one: how long the player saw it rage before it fell (s). */
    const seen = (health: number, guard: number) => {
      const numbers = {
        ...FOES,
        rage: { ...RAGE, guard },
        variants: { ...FOES.variants, barsark: { ...ROW, health } },
      };
      return Array.from({ length: 20 }, (_, k) => {
        const a = foesArena(testLayout(), { attempt: k + 1, numbers });
        a.place(0, 0, 0);
        const [f] = a.spawn('barsark', 0, 12, { people: 'human', count: 1 }).foes;
        a.runUntil(60, () => a.player.dead || !f.alive, fightBack(a));
        expect(a.player.dead).toBe(false);
        const rage = moodAt(a, 'rage');
        const raged = Number.isNaN(rage) ? 0 : f.diedAt - rage;
        const blows = hitsBy(a, f.id).filter((h) => h.time > rage).length;
        return { raged, blows, time: f.diedAt - f.foughtSince };
      });
    };
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const row = (xs: ReturnType<typeof seen>) => ({
      raged: +mean(xs.map((x) => x.raged)).toFixed(1),
      least: +Math.min(...xs.map((x) => x.raged)).toFixed(1),
      most: +Math.max(...xs.map((x) => x.raged)).toFixed(1),
      blows: +mean(xs.map((x) => x.blows)).toFixed(1),
    });
    const before = row(seen(150, 1));
    const guarded = row(seen(150, RAGE.guard));
    const now = row(seen(ROW.health, RAGE.guard));
    console.table({
      '150 health, no guard': before,
      '150 health, half': guarded,
      'as it is': now,
    });
    expect(guarded.raged).toBeGreaterThan(before.raged);
    // The guard and the health were set for a player's blow of 22 every 2.4 s, when it raged for
    // 4.2 s here. One of 32 every 3.5 s falls just after the roar, and most fights end with it:
    // what the health still gives is that the shortest rage is longer. With 235 in place of 215 it
    // rages about as long as it did (D-1065).
    expect(now.raged).toBeGreaterThanOrEqual(guarded.raged);
    expect(now.least).toBeGreaterThan(2 * guarded.least);
    expect(now.most).toBeGreaterThan(2 * guarded.most);
    expect(now.least).toBeGreaterThan(2.5);
    expect(now.blows).toBeGreaterThan(0.75);
  });

  it('runs at 9.4 m/s: a player running at 9 m/s no longer leaves it behind, and is struck', () => {
    const { a, f, keepUp } = fight();
    a.runUntil(15, () => f.mood === 'rage', keepUp(ROW.health));
    const from = moodAt(a, 'rage');
    // The player turns and runs south from a standing start.
    let top = 0;
    let far = 0;
    a.run(6, () => {
      keepUp(ROW.health)();
      a.runToward(180);
      top = Math.max(top, f.speed);
      far = Math.max(far, a.apart(f));
    });
    expect(top).toBeGreaterThan(ROW.speed.chase * RAGE.speed - 0.05);
    expect(top).toBeLessThanOrEqual(ROW.speed.chase * RAGE.speed + 0.01);
    expect(ROW.speed.chase * RAGE.speed).toBeCloseTo(9.4, 1);
    expect(top).toBeGreaterThan(a.pc.tuning.run);
    // It has closed in again after the player's start, where a calm one falls 1.5 m behind every
    // second.
    expect(far).toBeLessThan(3.5);
    // The blow on its way as the player starts lands, and so does the next, on the run (D-1066).
    expect(within(hitsBy(a, f.id), from, Infinity)).toHaveLength(2);
    // The player stops: it is on them within the second, and strikes as its next blow is due.
    const stopped = a.combat.time;
    const { interval } = f.fighter.spec.swing!;
    const last = hitsBy(a, f.id).at(-1)!.time;
    a.run(1, a.stand);
    expect(a.combat.distance(f.fighter, a.player)).toBeLessThan(ROW.stand + 0.45);
    a.runUntil(4, () => hitsBy(a, f.id).some((h) => h.time > stopped), a.stand);
    const blow = hitsBy(a, f.id).find((h) => h.time > stopped)!;
    expect(blow.time - last).toBeLessThan(interval + 0.1);
    expect(blow.amount).toBeGreaterThanOrEqual(
      Math.round(f.fighter.spec.swing!.damage[0] * 1.5 * 1.1),
    );
  });

  it('does not flee while it rages, and spent it may, slowly', () => {
    const { a, f, keepUp } = fight();
    a.runUntil(15, () => f.mood === 'rage', keepUp(ROW.health));
    // Down to a tenth of its health, far under the 25% at which its row flees.
    f.fighter.health = ROW.health / 10;
    a.runUntil(32, () => f.mood !== 'rage', keepUp(ROW.health / 10));
    expect(f.mood).toBe('spent');
    // Not before the rage was over; and then at once.
    a.runUntil(1, () => f.state === 'flee', keepUp(ROW.health / 10));
    expect(f.state).toBe('flee');
    const fled = a.foeEvents.filter((e) => e.type === 'state' && e.state === 'flee');
    expect(fled.map((e) => e.time)).toEqual([moodAt(a, 'spent')]);
    expect(moodAt(a, 'spent') - moodAt(a, 'rage')).toBeCloseTo(RAGES, 5);
    expect(f.fighter.target).toBeNull();
    let top = 0;
    a.run(3, () => {
      keepUp(ROW.health / 10)();
      top = Math.max(top, f.speed);
    });
    expect(top).toBeGreaterThan(ROW.speed.flee * RAGE.spent.speed - 0.1);
    expect(top).toBeLessThanOrEqual(ROW.speed.flee * RAGE.spent.speed + 0.01);
  });

  it('does not flee while it roars either', () => {
    const { a, f } = fight();
    // One blow takes it from full health to a tenth: the roar, not the flight.
    a.combat.hurt(f.id, 0.9 * ROW.health, 'player');
    a.runUntil(1, () => f.mood === 'rouse' || f.state === 'flee');
    expect(f.mood).toBe('rouse');
    a.run(RAGE.rouse + 0.5);
    expect(f.mood).toBe('rage');
    expect(f.state).toBe('chase');
  });
});

describe('bärsärk: spent, and calm again', () => {
  it('is spent for 6 s after 30 s in its shape: slow, striking seldom, still easily hurt', () => {
    const { a, f, keepUp } = fight();
    a.runUntil(50, () => f.mood === 'spent', keepUp(ROW.health));
    expect(moodAt(a, 'spent') - moodAt(a, 'rage')).toBeCloseTo(RAGES, 5);
    expect(f.pace).toBe(RAGE.spent.speed);
    expect(f.fighter).toMatchObject({ critical: false, taken: 1.5, haste: -1 / 3 });
    // The player backs off 20 m: it follows at 0.6 of its speed.
    a.place(0, -20, 0);
    let top = 0;
    a.run(2, () => {
      keepUp(ROW.health)();
      top = Math.max(top, f.speed);
    });
    expect(top).toBeGreaterThan(ROW.speed.chase * RAGE.spent.speed - 0.1);
    expect(top).toBeLessThanOrEqual(ROW.speed.chase * RAGE.spent.speed + 0.01);
    a.runUntil(8, () => f.mood === 'calm', keepUp(ROW.health));
    expect(moodAt(a, 'calm') - moodAt(a, 'spent')).toBeCloseTo(RAGE.spent.for, 5);
    expect(f.pace).toBe(1);
    expect(f.fighter).toMatchObject({ critical: false, might: 1, taken: 1, haste: 0 });
    expect(moods(a).map((e) => `${e.from}>${e.mood}`)).toEqual([
      'calm>rouse',
      'rouse>rage',
      'rage>spent',
      'spent>calm',
    ]);
  });

  it('strikes at 0.75 of its rate with its own force while it is spent', () => {
    const { a, f, keepUp } = fight();
    a.runUntil(55, () => f.mood === 'calm' && moods(a).length > 0, keepUp(ROW.health));
    const from = moodAt(a, 'spent');
    const to = moodAt(a, 'calm');
    // Every swing begun while it is spent is slow: the one after it comes so much later.
    a.run(6, keepUp(ROW.health));
    const all = windups(a, f);
    const slow = within(all, from, to);
    expect(slow.length).toBeGreaterThanOrEqual(1);
    for (const w of slow) {
      const next = all[all.indexOf(w) + 1];
      expect(next.time - w.time).toBeCloseTo(f.fighter.spec.swing!.interval / 0.75, 1);
    }
    const blows = within(hitsBy(a, f.id), from + ROW.swing.windup, to).map((h) => h.amount);
    expect(blows.length).toBeGreaterThanOrEqual(1);
    const { damage } = f.fighter.spec.swing!;
    expect(Math.min(...blows)).toBeGreaterThanOrEqual(Math.round(damage[0]));
    expect(Math.max(...blows)).toBeLessThanOrEqual(Math.round(damage[1]));
  });

  it('takes its shape for 30 s, and again no sooner than 300 s after it took it', () => {
    // Niklas's figures (D-1029); all else in the rage is ours.
    expect(RAGE.shape).toEqual({ lasts: 30, every: 300 });
    const { a, f, keepUp } = fight();
    // Kept at half: under 60% throughout, over the 25% at which it would flee.
    a.combat.hurt(f.id, 0.5 * ROW.health, 'player');
    a.runUntil(
      330,
      () => moods(a).filter((e) => e.mood === 'rage').length === 2,
      keepUp(ROW.health / 2),
    );
    const turns = a.foeEvents.filter((e) => e.type === 'shape');
    expect(turns.map((e) => (e.shape ? 'bear' : null))).toEqual(['bear', null, 'bear']);
    const [first, out, second] = turns.map((e) => e.time);
    expect(out - first).toBeCloseTo(RAGE.shape.lasts, 5);
    expect(second - first).toBeGreaterThanOrEqual(RAGE.shape.every - 1e-6);
    expect(second - first).toBeLessThanOrEqual(RAGE.shape.every + ROW.swing.windup + 3 * STEP);
    // It roars as long before the second as before the first.
    expect(second - moodAt(a, 'rouse', 1)).toBeCloseTo(RAGE.turn, 5);
    // Calm in between, for all that its health asked for a rage: a person with a person's blows.
    expect(moodAt(a, 'calm') - out).toBeCloseTo(RAGE.spent.for, 5);
    const between = within(hitsBy(a, f.id), moodAt(a, 'calm'), moodAt(a, 'rouse', 1));
    expect(between.length).toBeGreaterThan(50);
    expect(between.filter((h) => h.critical)).toEqual([]);
    expect(a.foeEvents.filter((e) => e.type === 'telegraph')).toHaveLength(2);
  });

  it('is calm at once when it goes home, and when it falls', () => {
    const { a, f, keepUp } = fight();
    a.runUntil(15, () => f.mood === 'rage', keepUp(ROW.health));
    expect(f.fighter).toMatchObject({
      dealt: 1,
      critical: true,
      might: 1.5,
      taken: 1.5,
      haste: 0,
    });
    expect(f.pace).toBe(1.25);
    // The player falls: the bärsärk goes home.
    a.combat.hurt('player', 500);
    a.run(0.1);
    expect(f.state).toBe('return');
    expect(f.mood).toBe('calm');
    expect(f.pace).toBe(1);
    expect(f.fighter).toMatchObject({ critical: false, might: 1, taken: 1, haste: 0 });
    // A second fight, and it falls in its rage: it has had to wait for it.
    a.combat.revive('player');
    a.place(0, 0, 0);
    const back = a.foeEvents.find((e) => e.type === 'shape')!.time + RAGE.shape.every;
    a.runUntil(330, () => f.mood === 'rage', keepUp(ROW.health));
    expect(f.mood).toBe('rage');
    expect(a.combat.time).toBeGreaterThan(back);
    a.combat.hurt(f.id, 50, 'player');
    // Fifty points land as they are from outside the fight's blows; the rest fells it.
    a.combat.hurt(f.id, 500, 'player');
    a.run(0.05);
    expect(f.state).toBe('dead');
    expect(f.mood).toBe('calm');
    expect(f.fighter).toMatchObject({ critical: false, might: 1, taken: 1, haste: 0 });
    // The reset brings a fresh one, calm, and the combat rules' revive clears a fighter's own.
    a.foes.reset();
    const [g] = a.foes.all;
    expect(g).not.toBe(f);
    expect([g.state, g.mood, g.pace]).toEqual(['rest', 'calm', 1]);
    g.fighter.dealt = g.fighter.taken = g.fighter.haste = g.fighter.might = 2;
    g.fighter.critical = true;
    a.combat.revive(g.id);
    expect(g.fighter).toMatchObject({ dealt: 1, critical: false, might: 1, taken: 1, haste: 0 });
  });

  it('makes one a short fight that ends as it rages, and two a costly one', () => {
    const fights = (count: number) => {
      const out = [];
      for (let attempt = 1; attempt <= 20; attempt++)
        out.push(scriptedFight('barsark', { people: 'human', count }, 1983, attempt));
      return out;
    };
    const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
    const row = (rs: ReturnType<typeof fights>) => ({
      won: rs.filter((r) => r.won).length,
      of: rs.length,
      time: +mean(rs.map((r) => r.time)).toFixed(1),
      lowest: +mean(rs.map((r) => r.lowest)).toFixed(0),
      blows: +mean(rs.map((r) => r.blows)).toFixed(1),
      misses: +mean(rs.map((r) => r.misses)).toFixed(1),
      fled: +mean(rs.map((r) => r.fled)).toFixed(1),
    });
    const one = fights(1);
    const two = fights(2);
    console.table({ 'one bärsärk': row(one), 'two bärsärkar': row(two) });
    // One falls to a player who keeps striking through its roar, before its rage has cost much.
    expect(one.every((r) => r.won && r.killed === 1 && r.fled === 0)).toBe(true);
    expect(mean(one.map((r) => r.time))).toBeLessThan(10);
    // Two: the second rages on the player while the first is fought. With 235 health in place of
    // 215 each, and a reach as long as the player's, they win two fights in five (D-1065).
    expect(two.filter((r) => r.won).length).toBeGreaterThanOrEqual(8);
    expect(mean(two.map((r) => r.blows))).toBeGreaterThan(2 * mean(one.map((r) => r.blows)));
    expect(mean(two.map((r) => r.lowest))).toBeLessThan(mean(one.map((r) => r.lowest)) - 30);
  });

  it('is a fight that can be won against one of any people, though a troll’s wins as often as not', () => {
    const lost = (people: string) => {
      const rs = Array.from({ length: 20 }, (_, k) =>
        scriptedFight('barsark', { people, count: 1 }, 1983, k + 1, { pursue: true }),
      );
      return rs.filter((r) => !r.won).length / rs.length;
    };
    // One who strikes on beats every one but the troll, whom it beats about every other time.
    for (const p of ['human', 'dvarg', 'alv', 'vatte']) expect(lost(p), p).toBe(0);
    expect(lost('troll')).toBeGreaterThan(0.1);
    expect(lost('troll')).toBeLessThan(0.7);
  });

  describe('the shape', () => {
    const BEAR = shapeById('bear')!;
    type ShapeEvent = Extract<FoesArena['foeEvents'][number], { type: 'shape' }>;
    const shapes = (a: FoesArena) => a.foeEvents.filter((e): e is ShapeEvent => e.type === 'shape');

    it('is gone into in the roar, and out of as it is spent', () => {
      const { a, f, keepUp } = fight();
      expect(f.shape).toBeNull();
      expect(f.hamn?.id).toBe('bear');
      const own = { ...f.capsule };
      expect(own).toEqual({ radius: f.person.radius, height: f.person.height });
      a.runUntil(15, () => f.mood === 'rouse', keepUp(ROW.health));
      a.run(RAGE.turn - 0.1, keepUp(ROW.health));
      expect(f.shape).toBeNull();
      a.run(0.2, keepUp(ROW.health));
      expect(f.shape).toEqual(f.hamn);
      // What the page rings and picks by, and what the blows are measured by, is the bear's.
      // as tall as itself.
      const its = capsuleInShape(BEAR, own.height);
      expect(its.height).toBe(own.height);
      expect(f.capsule).toEqual(its);
      expect(f.fighter.spec).toMatchObject(its);
      a.runUntil(35, () => f.mood === 'spent', keepUp(ROW.health));
      expect(f.shape).toBeNull();
      expect(f.capsule).toEqual(own);
      expect(f.fighter.spec).toMatchObject(own);
      expect(shapes(a).map((e) => [e.id, e.shape, e.from])).toEqual([
        [f.id, f.hamn, null],
        [f.id, null, f.hamn],
      ]);
      const [into, out] = shapes(a);
      expect(into.time - moodAt(a, 'rouse')).toBeCloseTo(RAGE.turn, 5);
      expect(out.time).toBeCloseTo(moodAt(a, 'spent'), 9);
    });

    it('brings it nearer by what its body is broader, and changes no number of its blows', () => {
      const { a, f, keepUp } = fight();
      a.runUntil(15, () => f.mood === 'rouse', keepUp(ROW.health));
      const before = { ...f.fighter.spec };
      const gap = a.combat.distance(f.fighter, a.player);
      expect(gap).toBeGreaterThan(0.5);
      // It stands as it roars: only the body is another.
      a.run(RAGE.turn + 0.05, keepUp(ROW.health));
      const its = capsuleInShape(BEAR, f.person.height);
      const grown = its.radius - f.person.radius;
      expect(grown).toBeGreaterThan(0.01);
      expect(grown).toBeLessThan(0.15);
      expect(gap - a.combat.distance(f.fighter, a.player)).toBeCloseTo(grown, 1);
      expect(f.fighter.spec).toEqual({ ...before, ...its });
    });

    it('does not come over one that falls before it turns, and leaves one that falls in it', () => {
      const early = fight();
      early.a.runUntil(15, () => early.f.mood === 'rouse', early.keepUp(ROW.health));
      early.a.run(RAGE.turn / 2);
      early.a.combat.hurt(early.f.id, 999, 'player');
      early.a.run(2);
      expect(early.f.state).toBe('dead');
      expect(shapes(early.a)).toEqual([]);

      const late = fight();
      late.a.runUntil(15, () => late.f.mood === 'rage', late.keepUp(ROW.health));
      late.a.combat.hurt(late.f.id, 999, 'player');
      late.a.run(0.05);
      expect(late.f.shape).toBeNull();
      expect(shapes(late.a).map((e) => e.shape?.id ?? null)).toEqual(['bear', null]);
    });

    it('has a coat drawn from its own seed, which the hide on its back is of', () => {
      const kind = foeKind('barsark')!;
      const seen = new Map<string, number>();
      for (let i = 0; i < 400; i++) {
        const { id, fur } = foeShape(kind, rng(1983, `coat-${i}`))!;
        expect(id).toBe('bear');
        expect(BEAR.furs.map((x) => x.id)).toContain(fur);
        seen.set(fur!, (seen.get(fur!) ?? 0) + 1);
      }
      expect(foeShape(kind, rng(1983, 'coat-7'))).toEqual(foeShape(kind, rng(1983, 'coat-7')));
      // Every coat there is; brown oftenest and pale seldom.
      expect([...seen.keys()].sort()).toEqual(BEAR.furs.map((x) => x.id).sort());
      expect(seen.get('brown')!).toBeGreaterThan(seen.get('gray')!);
      expect(seen.get('gray')!).toBeGreaterThan(seen.get('pale')!);
      expect(foeShape(foeKind('rovare')!, rng(1983, 'coat-7'))).toBeNull();
    });
  });

  it('rages each for itself in a group of two', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const [f, other] = a.spawn('barsark', 0, 14, { people: 'human', count: 2 }).foes;
    a.runUntil(4, () => f.state === 'chase' && other.state === 'chase');
    a.combat.hurt(f.id, 0.45 * ROW.health, 'player');
    a.runUntil(1, () => f.mood === 'rouse');
    a.run(RAGE.rouse + 0.1, () => (a.player.health = a.player.spec.health));
    expect([f.mood, other.mood]).toEqual(['rage', 'calm']);
    expect(other.fighter).toMatchObject({ critical: false, might: 1, taken: 1, haste: 0 });
    expect(a.foes.hunting('player')).toBe(2);
  });
});
