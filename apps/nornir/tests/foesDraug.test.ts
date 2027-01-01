/**
 * The draug's day and night (WP-2.161, P-054; `draug.ts`) on synthetic ground, beside the base
 * machine's tests (`foes.test.ts`): dormant in its ruin; what wakes it by day and at night; the
 * rise, told ahead; its group rising with it; its slow walk and heavy blow; the day's 25 m and
 * the night's leash; the night's end outside the ruin and inside it; that it never flees; that
 * it lies down again at home; its fading out of the fight; and the save rule's count.
 */
import { describe, expect, it } from 'vitest';
import { charmsOf } from '../src/game/classes';
import { FOES } from '../src/game/foes';
import type { Foe } from '../src/game/foes';
import { fightState, saveRefusal } from '../src/game/save';
import { foesArena, scriptedFight, testLayout } from './foesArena';
import type { FoesArena } from './foesArena';

const ROW = FOES.variants.draug;
const DRAUG = FOES.draug;
const STEP = FOES.step;

type Events = FoesArena['events'];
type Hit = Extract<Events[number], { type: 'hit' }>;
type Windup = Extract<Events[number], { type: 'windup' }>;

const states = (a: FoesArena, f: Foe) =>
  a.foeEvents.flatMap((e) => (e.type === 'state' && e.id === f.id ? [`${e.from}>${e.state}`] : []));
const told = (a: FoesArena) => a.foeEvents.filter((e) => e.type === 'telegraph');
const windups = (a: FoesArena, f: Foe) =>
  a.events.filter((e): e is Windup => e.type === 'windup' && e.id === f.id);
const hitsBy = (a: FoesArena, f: Foe) =>
  a.events.filter((e): e is Hit => e.type === 'hit' && e.id === f.id);
const keepUp = (a: FoesArena) => () => (a.player.health = a.player.spec.health);

/**
 * One draug in a ruin of 12 m at (0, 40), the player walking north at it from (0, `from`); the
 * distance at which it began to rise, or null if it did not within 30 s.
 */
function approach(night: boolean, from = 10) {
  const a = foesArena();
  a.foes.night = night;
  a.place(0, from, 0);
  const [f] = a.spawn('draug', 0, 40, { count: 1, ruin: 12 }).foes;
  let wokeAt: number | null = null;
  a.runUntil(
    30,
    () => wokeAt !== null,
    () => {
      a.pc.input.forward = 1;
      a.pc.input.run = false;
      if (wokeAt === null && f.state === 'rise') wokeAt = a.apart(f);
    },
  );
  a.stand();
  return { a, f, wokeAt: wokeAt as number | null };
}

describe('draug: dormant', () => {
  it('lies still in its ruin by day and ignores a player 12 m off, in plain sight', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const group = a.spawn('draug', 0, 12, { count: 3, ruin: 12 });
    expect(group.foes).toHaveLength(3);
    const at = group.foes.map((f) => a.at(f));
    a.run(8);
    for (const [i, f] of group.foes.entries()) {
      expect(f.state).toBe('dormant');
      // No patrol: it lies where it was put.
      const p = a.at(f);
      expect(Math.hypot(p.x - at[i].x, p.y - at[i].y)).toBeLessThan(0.01);
      expect(f.walked).toBeLessThan(0.01);
      expect(a.apart(f)).toBeGreaterThan(DRAUG.wake);
      expect(a.combat.sight(f.fighter, a.player)).toBe(true);
    }
    expect(a.foes.hunting('player')).toBe(0);
    expect(told(a)).toEqual([]);
    expect(states(a, group.foes[0])).toEqual(['rest>dormant']);
  });

  it('has the row’s body and name: a draug of 780 health, on a människa’s frame', () => {
    const a = foesArena();
    a.place(0, -100, 0);
    const [f] = a.spawn('draug', 0, 0, { ruin: 12 }).foes;
    expect(f.fighter.spec).toMatchObject({ name: 'Draug', side: 'hostile', health: 780 });
    expect(f.fighter.spec.regen).toBe(0.05);
    expect(f.people?.id).toBe('human');
    expect(f.group.ruin).toBe(12);
  });
});

describe('draug: waking and the rise', () => {
  it('wakes by day for a player within 8 m, and takes 1.5 s to rise, told ahead', () => {
    const { a, f, wokeAt } = approach(false, 20);
    expect(wokeAt).not.toBeNull();
    // It looks every 0.2 s, and the player walks 0.5 m in that.
    expect(wokeAt!).toBeLessThanOrEqual(DRAUG.wake);
    expect(wokeAt!).toBeGreaterThan(DRAUG.wake - 0.7);
    const rose = a.foeEvents.find((e) => e.type === 'state' && e.state === 'rise')!.time;
    expect(told(a)).toEqual([
      { type: 'telegraph', time: rose, id: f.id, what: 'rise', duration: DRAUG.rise },
    ]);
    expect(DRAUG.rise).toBe(1.5);
    // Rising, it has its target, counts as a hunter, stands where it lay, and begins no blow.
    expect(f.fighter.target).toBe('player');
    expect(f.group.target).toBe('player');
    expect(a.foes.hunting('player')).toBe(1);
    const at = a.at(f);
    // The player steps right up to it meanwhile.
    a.place(at.x, at.y - 1.5, 0);
    a.runUntil(3, () => f.state !== 'rise');
    expect(f.state).toBe('chase');
    const chased = a.foeEvents.find((e) => e.type === 'state' && e.state === 'chase')!.time;
    expect(chased - rose).toBeCloseTo(DRAUG.rise, 5);
    const p = a.at(f);
    expect(Math.hypot(p.x - at.x, p.y - at.y)).toBeLessThan(0.01);
    expect(windups(a, f).filter((w) => w.time < chased - 1e-6)).toEqual([]);
    // No shout: the dead do not call.
    expect(a.foeEvents.filter((e) => e.type === 'shout')).toEqual([]);
    expect(states(a, f)).toEqual(['rest>dormant', 'dormant>rise', 'rise>chase']);
    // Its first blow begins as it stands, the player in its reach.
    a.runUntil(2, () => windups(a, f).length > 0);
    expect(windups(a, f)[0].time - chased).toBeLessThan(0.1);
  });

  it('wakes at night for a player within 24 m', () => {
    const { wokeAt } = approach(true, -10);
    expect(wokeAt).not.toBeNull();
    expect(wokeAt!).toBeLessThanOrEqual(ROW.aggro.night);
    expect(wokeAt!).toBeGreaterThan(ROW.aggro.night - 0.7);
    expect(ROW.aggro.night).toBe(24);
  });

  it('does not wake for a player it cannot see', () => {
    // A wall 3 m high between them, the player 5 m from the draug.
    const wall = { kind: 'box', x: 0, y: 17.5, length: 1, width: 20, height: 3, heading: 0 };
    const a = foesArena(testLayout([wall as never]));
    a.place(0, 15, 0);
    const [f] = a.spawn('draug', 0, 20, { count: 1, ruin: 12 }).foes;
    a.run(3);
    expect(a.apart(f)).toBeLessThan(DRAUG.wake);
    expect(f.state).toBe('dormant');
    // Round the wall, in sight: it wakes.
    a.place(4, 22, 0);
    a.run(0.5);
    expect(f.state).toBe('rise');
  });

  it('wakes when it is struck, from as far as the blow comes', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const [f] = a.spawn('draug', 0, 15, { count: 1, ruin: 12 }).foes;
    a.run(1);
    expect(f.state).toBe('dormant');
    a.strike(f, 10);
    expect(f.state).toBe('rise');
    a.run(STEP);
    expect(told(a)).toHaveLength(1);
    // Struck again as it rises: it rises once.
    a.strike(f, 10);
    a.run(DRAUG.rise + 0.1);
    expect(f.state).toBe('chase');
    expect(told(a)).toHaveLength(1);
  });

  it('rises with the dormant draugar of its group, each told ahead', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const group = a.spawn('draug', 0, 9, { count: 3, ruin: 12 });
    a.runUntil(2, () => group.foes.some((f) => f.state === 'rise'));
    expect(group.foes.map((f) => f.state)).toEqual(['rise', 'rise', 'rise']);
    expect(
      told(a)
        .map((e) => e.id)
        .sort(),
    ).toEqual(group.foes.map((f) => f.id).sort());
    expect(a.foes.hunting('player')).toBe(3);
    a.run(DRAUG.rise + 0.1);
    expect(group.foes.map((f) => f.state)).toEqual(['chase', 'chase', 'chase']);
  });

  it('keeps quiet after a load, yet wakes at a blow', () => {
    const a = foesArena();
    a.foes.quiet(30);
    a.place(0, 0, 0);
    const [f] = a.spawn('draug', 0, 5, { count: 1, ruin: 12 }).foes;
    a.run(3);
    expect(f.state).toBe('dormant');
    a.strike(f, 5);
    expect(f.state).toBe('rise');
  });
});

describe('draug: strong and slow', () => {
  it('walks at 3.2 m/s at night, far from its ruin', () => {
    const { a, f } = approach(true, -10);
    a.runUntil(3, () => f.state === 'chase');
    // The player walks off south at 2.5 m/s, and the draug closes in at its own pace.
    let top = 0;
    a.run(20, () => {
      a.pc.heading = Math.PI;
      a.pc.input.forward = 1;
      a.pc.input.run = false;
      top = Math.max(top, f.speed);
    });
    expect(top).toBeGreaterThan(ROW.speed.chase - 0.05);
    expect(top).toBeLessThanOrEqual(ROW.speed.chase + 0.01);
    expect(ROW.speed.chase).toBe(3.2);
    expect(f.state).toBe('chase');
    expect(a.foes.flat(f, f.group.home)).toBeGreaterThan(DRAUG.dayLeash + 10);
  });

  it('strikes every 4.6 s for 104 to 146 with its greatsword, after a 1 s wind-up, 2 m from its target', () => {
    const { a, f } = approach(false, 20);
    a.run(28, keepUp(a));
    const { made, interval } = f.fighter.spec.swing!;
    expect(made!.weapons).toEqual(['greatsword']);
    expect(interval).toBeCloseTo(4.7 * 0.98, 9);
    const mine = windups(a, f);
    expect(mine.length).toBeGreaterThanOrEqual(5);
    for (const w of mine) expect(w.duration).toBe(1);
    for (let i = 1; i < mine.length; i++)
      expect(mine[i].time - mine[i - 1].time).toBeCloseTo(interval, 1);
    const blows = hitsBy(a, f).map((h) => h.amount);
    expect(blows.length).toBeGreaterThanOrEqual(5);
    expect(Math.min(...blows)).toBeGreaterThanOrEqual(104);
    expect(Math.max(...blows)).toBeLessThanOrEqual(146);
    expect(ROW.stand).toBe(2);
    expect(Math.abs(a.combat.distance(f.fighter, a.player) - ROW.stand)).toBeLessThan(0.45);
  });

  it('never flees, at a tenth of its health', () => {
    const { a, f } = approach(false, 20);
    a.runUntil(3, () => f.state === 'chase');
    a.combat.hurt(f.id, 702, 'player');
    expect(f.fighter.health).toBe(78);
    a.run(6, () => {
      keepUp(a)();
      // Kept from the regeneration's reach and from falling: at a tenth throughout.
      f.fighter.health = 78;
    });
    expect(f.state).toBe('chase');
    expect(states(a, f)).not.toContain('chase>flee');
    expect(hitsBy(a, f).length).toBeGreaterThan(0);
  });

  /** Ten scripted fights: what they came to, printed. */
  const fights = (label: string, count: number, opts: Parameters<typeof scriptedFight>[4]) => {
    const rs = Array.from({ length: 10 }, (_, k) =>
      scriptedFight('draug', { count, ruin: 12 }, 1983, k + 1, opts),
    );
    const mean = (pick: (r: (typeof rs)[number]) => number) =>
      rs.reduce((s, r) => s + pick(r), 0) / rs.length;
    const out = {
      rs,
      won: rs.filter((r) => r.won).length,
      blows: mean((r) => r.blows),
      lowest: mean((r) => r.lowest),
    };
    console.info(
      `${label}, 10 attempts: ${out.won} won, lowest health ${out.lowest.toFixed(0)}, ` +
        `${mean((r) => r.time).toFixed(1)} s, ${out.blows.toFixed(1)} blows taken`,
    );
    return out;
  };

  it('costs the player who fells one two blows or three', () => {
    const one = fights('one draug', 1, { off: 7 });
    expect(one.rs.every((r) => r.won && r.killed === 1 && r.fled === 0)).toBe(true);
    // Of 104 to 146 each.
    expect(one.blows).toBeGreaterThanOrEqual(2);
    expect(one.lowest).toBeLessThan(0.65 * 600);
  });

  it('fells the player with another at night', () => {
    expect(fights('two draugar at night', 2, { night: true }).won).toBeLessThan(5);
  });
});

describe('draug: day, night and the ruin', () => {
  it('follows by day whoever strikes it from beyond its bounds, and is itself again at home', () => {
    const a = foesArena(testLayout([], 300));
    a.place(0, 0, 0);
    a.combat.learn('player', charmsOf({ class: 'mage', level: 30 }), 1000);
    const curse = () => {
      a.combat.select('player', f.id);
      expect(a.combat.cast('player', 'weakness')).toBe(true);
    };
    // The ruin is 28 m off: within a spell's reach, and beyond the day's 25 m.
    const [f] = a.spawn('draug', 0, 28, { count: 1, ruin: 12 }).foes;
    a.run(0.2);
    curse();
    const far = () => a.foes.flat(f, f.group.home);
    a.runUntil(30, () => f.state === 'return' || a.apart(f) < 2, keepUp(a));
    expect(f.state).toBe('chase');
    // It goes on past them for as long as the player runs, to the night's leash.
    let most = 0;
    a.runUntil(
      200,
      () => f.state === 'return',
      () => {
        keepUp(a)();
        a.pc.heading = Math.PI;
        a.pc.input.run = true;
        a.pc.input.forward = a.apart(f) < 5 ? 1 : 0;
        most = Math.max(most, far());
      },
    );
    a.stand();
    expect(most).toBeGreaterThan(80);
    a.runUntil(200, () => f.state === 'dormant');
    expect(f.state).toBe('dormant');
    // Struck from near, it keeps to its ruin again.
    a.place(0, 10, 0);
    a.run(0.2);
    curse();
    most = 0;
    a.runUntil(
      60,
      () => f.state === 'return',
      () => {
        keepUp(a)();
        a.pc.heading = Math.PI;
        a.pc.input.forward = a.apart(f) < 5 ? 1 : 0;
        most = Math.max(most, far());
      },
    );
    expect(f.state).toBe('return');
    expect(most).toBeLessThan(DRAUG.dayLeash + 0.5);
  });

  it('turns back by day 25 m from its ruin, walks home and lies down again at full health', () => {
    const { a, f } = approach(false, 20);
    a.runUntil(3, () => f.state === 'chase');
    a.combat.hurt(f.id, 60, 'player');
    // The player backs off south, staying 5 m ahead of it.
    let far = 0;
    a.runUntil(
      40,
      () => f.state === 'return',
      () => {
        a.pc.heading = Math.PI;
        a.pc.input.forward = a.apart(f) < 5 ? 1 : 0;
        a.pc.input.run = true;
        far = Math.max(far, a.foes.flat(f, f.group.home));
      },
    );
    a.stand();
    expect(f.state).toBe('return');
    // It stops within half a meter of the line.
    expect(far).toBeGreaterThan(DRAUG.dayLeash - 0.1);
    expect(far).toBeLessThan(DRAUG.dayLeash + 0.5);
    expect(f.fighter.target).toBeNull();
    expect(a.foes.hunting('player')).toBe(0);
    // It walks home at 1.6 m/s, once it has turned, ignoring the player beside it.
    a.run(1);
    let top = 0;
    a.runUntil(
      30,
      () => f.state === 'dormant',
      () => (top = Math.max(top, f.speed)),
    );
    expect(top).toBeLessThanOrEqual(ROW.speed.back + 0.01);
    expect(f.state).toBe('dormant');
    expect(f.fighter.health).toBe(ROW.health);
    expect(a.foes.flat(f, f.post)).toBeLessThan(ROW.rest.arrive * 4 + 0.1);
    expect(states(a, f).slice(-3)).toEqual(['chase>return', 'return>rest', 'rest>dormant']);
    expect(told(a)).toHaveLength(1);
  });

  it('follows at night to its leash, 120 m from where the chase began', () => {
    const a = foesArena(testLayout([], 300));
    a.foes.night = true;
    a.place(0, 0, 180);
    const [f] = a.spawn('draug', 0, 15, { count: 1, ruin: 12 }).foes;
    a.runUntil(5, () => f.state === 'chase');
    const start = a.at(f);
    // The player walks south, 6 m ahead of it, and something keeps it in the fight meanwhile (D-1580).
    let far = 0;
    a.runUntil(
      80,
      () => f.state === 'return',
      () => {
        f.fighter.lastFight = a.combat.time;
        a.pc.heading = Math.PI;
        a.pc.input.forward = a.apart(f) < 6 ? 1 : 0;
        a.pc.input.run = true;
        const p = a.at(f);
        far = Math.max(far, Math.hypot(p.x - start.x, p.y - start.y));
      },
    );
    expect(f.state).toBe('return');
    expect(far).toBeGreaterThan(ROW.leash - 1);
    expect(far).toBeLessThan(ROW.leash + 1);
    expect(ROW.leash).toBe(120);
  });

  it('goes home when the night ends while it is outside its ruin', () => {
    const { a, f } = approach(true, -10);
    a.runUntil(3, () => f.state === 'chase');
    // It walks toward the player 40 m off; the night ends once it has left its 12 m.
    a.runUntil(20, () => a.foes.flat(f, f.group.home) > 14);
    expect(f.state).toBe('chase');
    expect(a.foes.flat(f, f.group.home)).toBeLessThan(DRAUG.dayLeash);
    a.foes.night = false;
    a.run(2 * STEP);
    expect(f.state).toBe('return');
    expect(f.fighter.target).toBeNull();
    a.runUntil(30, () => f.state === 'dormant');
    expect(f.state).toBe('dormant');
    // By day now: the player, still 30 m off and in sight, does not wake it.
    a.run(ROW.rest.calm + 3);
    expect(f.state).toBe('dormant');
  });

  it('fights on when the night ends while it is inside its ruin', () => {
    const a = foesArena();
    a.foes.night = true;
    a.place(0, 34, 0);
    const [f] = a.spawn('draug', 0, 40, { count: 1, ruin: 12 }).foes;
    a.runUntil(5, () => f.state === 'chase');
    a.run(3, keepUp(a));
    expect(a.foes.flat(f, f.group.home)).toBeLessThan(12);
    a.foes.night = false;
    a.run(5, keepUp(a));
    expect(f.state).toBe('chase');
    expect(f.fighter.target).toBe('player');
    expect(states(a, f)).not.toContain('chase>return');
  });

  it('by day, woken, keeps to the day’s 25 m though the player runs', () => {
    const { a, f } = approach(false, 20);
    a.runUntil(3, () => f.state === 'chase');
    a.runToward(180);
    let far = 0;
    a.run(30, () => (far = Math.max(far, a.foes.flat(f, f.group.home))));
    expect(far).toBeLessThan(DRAUG.dayLeash + 0.5);
    expect(['return', 'dormant']).toContain(f.state);
  });
});

describe('draug: falling, and the save rule', () => {
  it('leaves the fight 2 s after it falls, clearing the selection', () => {
    const { a, f } = approach(false, 20);
    a.runUntil(3, () => f.state === 'chase');
    a.combat.select('player', f.id);
    a.combat.hurt(f.id, 780, 'player');
    a.run(2 * STEP);
    expect(f.state).toBe('dead');
    const fell = a.combat.time;
    expect(a.player.target).toBe(f.id);
    a.runUntil(5, () => f.removed);
    expect(a.combat.time - fell).toBeGreaterThan(ROW.gone - 0.05);
    expect(a.combat.time - fell).toBeLessThan(ROW.gone + 0.05);
    expect(ROW.gone).toBe(2);
    // The view fades it within that: nothing is left of it.
    expect(DRAUG.dissolve).toBeLessThanOrEqual(ROW.gone);
    expect(a.player.target).toBeNull();
    expect(a.combat.fighters.has(f.id)).toBe(false);
    expect(a.foeEvents.at(-1)).toMatchObject({ type: 'gone', id: f.id });
    expect(a.foes.all).toEqual([]);
  });

  it('counts for the save rule from the rise on, and no longer once it is home', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const [f] = a.spawn('draug', 0, 12, { count: 1, ruin: 12 }).foes;
    const refusal = () => saveRefusal(fightState(a.combat, 'player', a.wolves, [a.foes]));
    a.run(1);
    expect(refusal()).toBeNull();
    a.strike(f, 1);
    expect(f.state).toBe('rise');
    // A blow from outside the fight puts nobody in combat: the rising draug alone refuses it.
    expect(fightState(a.combat, 'player', a.wolves, [a.foes])).toMatchObject({ hunted: 1 });
    expect(refusal()).toBe('You cannot save while foes hunt you');
    a.combat.hurt('player', 1e4);
    a.run(0.1);
    expect(a.foes.hunting('player')).toBe(0);
  });

  it('resets to its ruin: dormant again at full health', () => {
    const { a, f } = approach(false, 20);
    a.runUntil(3, () => f.state === 'chase');
    a.combat.hurt(f.id, 100, 'player');
    a.foes.reset();
    const [g] = a.foes.all;
    expect(g).not.toBe(f);
    expect(g.state).toBe('dormant');
    expect(g.fighter.health).toBe(ROW.health);
    expect(g.group.ruin).toBe(12);
    expect(a.foes.flat(g, g.group.home)).toBeLessThan(0.01);
  });
});
