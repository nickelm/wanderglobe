/**
 * The bjära's shyness (WP-2.161, P-054; `bjara.ts`) on synthetic ground, beside the base
 * machine's tests (`foes.test.ts`): its small body; its roaming; the flight from a player it
 * sees, with no target and no blow; the jinks from its own stream; the watch and the way home;
 * who catches it and who does not; the one blow that ends it; cornered by a blow, by _Hamstring
 * cut_ and at a dead end, and its bite; its leaving the fight; and the save rule's count.
 */
import { describe, expect, it } from 'vitest';
import { COMBAT, playerSwing } from '../src/game/combat';
import { FOES } from '../src/game/foes';
import type { Foe } from '../src/game/foes';
import { fightState, saveRefusal } from '../src/game/save';
import { DEG, foesArena, testLayout } from './foesArena';
import type { FoesArena, FoesArenaOptions } from './foesArena';

const ROW = FOES.variants.bjara;
const BJARA = FOES.bjara;
const STEP = FOES.step;

type Events = FoesArena['events'];
type Hit = Extract<Events[number], { type: 'hit' }>;
type Windup = Extract<Events[number], { type: 'windup' }>;

const states = (a: FoesArena) =>
  a.foeEvents.flatMap((e) => (e.type === 'state' ? [`${e.from}>${e.state}`] : []));
const stateAt = (a: FoesArena, state: string, nth = 0) =>
  a.foeEvents.filter((e) => e.type === 'state' && e.state === state)[nth]?.time ?? NaN;
const windups = (a: FoesArena, f: Foe) =>
  a.events.filter((e): e is Windup => e.type === 'windup' && e.id === f.id);
const bites = (a: FoesArena, f: Foe) =>
  a.events.filter((e): e is Hit => e.type === 'hit' && e.id === f.id);
const hitsOn = (a: FoesArena, f: Foe) =>
  a.events.filter((e): e is Hit => e.type === 'hit' && e.target === f.id);

/** Steers the player at the bjära, at a run or a walk. */
const after = (a: FoesArena, f: Foe, run: boolean) => () => {
  const p = a.at();
  const q = a.at(f);
  a.pc.heading = Math.atan2(q.x - p.x, q.y - p.y);
  a.pc.input.forward = 1;
  a.pc.input.run = run;
};

/**
 * One bjära put at (0, 20) and the player 30 m south of it, walking at it until it runs; the
 * player stands from then on.
 */
function startle(opts: FoesArenaOptions = {}, layout = testLayout()) {
  const a = foesArena(layout, opts);
  a.place(0, -10, 0);
  const [f] = a.spawn('bjara', 0, 20).foes;
  let fledAt: number | null = null;
  a.runUntil(
    30,
    () => fledAt !== null,
    () => {
      after(a, f, false)();
      if (fledAt === null && f.state === 'flee') fledAt = a.apart(f);
    },
  );
  a.stand();
  return { a, f, fledAt: fledAt as number | null };
}

describe('bjära: its body and its roaming', () => {
  it('is a small body of no people: 0.2 by 0.4 m, 54 health, alone', () => {
    const a = foesArena();
    a.place(0, -100, 0);
    const group = a.spawn('bjara', 0, 0, { count: 3 });
    expect(group.foes).toHaveLength(1);
    const [f] = group.foes;
    expect(f.people).toBeNull();
    expect(f.appearance).toBeNull();
    expect(f.capsule).toEqual({ radius: 0.2, height: 0.4 });
    expect(f.fighter.spec).toMatchObject({
      name: 'Bjära',
      side: 'hostile',
      health: 54,
      radius: 0.2,
      height: 0.4,
    });
    expect(a.foeEvents.filter((e) => e.type === 'spawn')).toEqual([]);
    a.run(STEP);
    expect(a.foeEvents[0]).toMatchObject({ type: 'spawn', kind: 'bjara', people: null });
  });

  it('roams within 12 m of its home at a walk', () => {
    const a = foesArena();
    a.place(0, -100, 0);
    const [f] = a.spawn('bjara', 0, 0).foes;
    let far = 0;
    let top = 0;
    a.run(90, () => {
      far = Math.max(far, a.foes.flat(f, f.group.home));
      top = Math.max(top, f.speed);
    });
    expect(f.state).toBe('rest');
    expect(f.walked).toBeGreaterThan(15);
    expect(far).toBeGreaterThan(3);
    expect(far).toBeLessThanOrEqual(ROW.group.home + 0.1);
    expect(top).toBeGreaterThan(ROW.speed.walk - 0.2);
    expect(top).toBeLessThanOrEqual(ROW.speed.walk + 0.01);
    expect(states(a)).toEqual([]);
  });
});

describe('bjära: the flight', () => {
  it('flees a player within 10 m in sight, with no target and no blow', () => {
    const { a, f, fledAt } = startle();
    expect(fledAt).not.toBeNull();
    // It looks every 0.2 s, and the player walks 0.5 m in that.
    expect(fledAt!).toBeLessThanOrEqual(BJARA.shy);
    expect(fledAt!).toBeGreaterThan(BJARA.shy - 0.9);
    expect(f.fighter.target).toBeNull();
    expect(f.group.target).toBeNull();
    expect(a.foes.hunting('player')).toBe(0);
    let top = 0;
    let least = Infinity;
    a.runUntil(
      10,
      () => f.state !== 'flee',
      () => {
        top = Math.max(top, f.speed);
        least = Math.min(least, a.apart(f));
        expect(f.fighter.target).toBeNull();
      },
    );
    expect(top).toBeGreaterThan(ROW.speed.flee - 0.1);
    expect(top).toBeLessThanOrEqual(ROW.speed.flee + 0.01);
    // Away from the player from the first step.
    expect(least).toBeGreaterThan(fledAt! - 0.3);
    // It stops to watch 22 m off, long before its 6 s are up.
    expect(f.state).toBe('watch');
    expect(a.apart(f)).toBeGreaterThanOrEqual(BJARA.watch.at);
    expect(a.apart(f)).toBeLessThan(BJARA.watch.at + 1.5);
    expect(stateAt(a, 'watch') - stateAt(a, 'flee')).toBeLessThan(3);
    expect(windups(a, f)).toEqual([]);
    expect(a.foeEvents.filter((e) => e.type === 'shout' || e.type === 'telegraph')).toEqual([]);
    expect(a.events.filter((e) => e.type === 'target' && e.id === f.id)).toEqual([]);
  });

  it('does not flee a player it cannot see', () => {
    // A wall 3 m high between them, the player 6 m from the bjära.
    const wall = { kind: 'box', x: 0, y: 17, length: 1, width: 40, height: 3, heading: 0 };
    const a = foesArena(testLayout([wall as never]));
    a.foes.quiet(1);
    const [f] = a.spawn('bjara', 0, 40).foes;
    a.put(f, 0, 20);
    a.place(0, 14, 0);
    a.run(2);
    expect(a.apart(f)).toBeLessThan(BJARA.shy);
    expect(f.state).toBe('rest');
  });

  it('jinks every 0.8 s, up to 40° off the way straight from the player, from its own stream', () => {
    const path = (attempt: number) => {
      const { a, f } = startle({ attempt, run: 7.4 });
      // The player runs after it at its own pace, so the flight lasts its 6 s.
      const turns: number[] = [];
      const pts: string[] = [];
      let k = 0;
      a.runUntil(
        10,
        () => f.state !== 'flee',
        () => {
          after(a, f, true)();
          const p = a.at();
          const q = a.at(f);
          // Its heading against the way straight from the player.
          const away = Math.atan2(q.x - p.x, q.y - p.y);
          let off = f.controller.heading - away;
          off -= 2 * Math.PI * Math.round(off / (2 * Math.PI));
          if (a.combat.time - stateAt(a, 'flee') > 0.5) turns.push(off);
          if (k++ % 24 === 0) pts.push(`${q.x.toFixed(2)},${q.y.toFixed(2)}`);
        },
      );
      return { turns, pts, f, a };
    };
    const one = path(1);
    expect(one.f.state).toBe('watch');
    expect(Math.max(...one.turns.map(Math.abs))).toBeLessThanOrEqual(BJARA.swerve + 2 * DEG);
    // Not straight: its ways off the straight one span a good angle.
    expect(Math.max(...one.turns) - Math.min(...one.turns)).toBeGreaterThan(20 * DEG);
    // After 6 s of flight it stops to look back, the player still close behind.
    expect(stateAt(one.a, 'watch') - stateAt(one.a, 'flee')).toBeCloseTo(BJARA.watch.after, 5);
    expect(one.a.apart(one.f)).toBeLessThan(BJARA.watch.at);
    // The same attempt runs the same way; another attempt another way.
    expect(path(1).pts).toEqual(one.pts);
    expect(path(2).pts).not.toEqual(one.pts);
  });

  it('watches for 5 s, goes home at 3 m/s, and is as shy there as before', () => {
    const { a, f } = startle();
    a.runUntil(10, () => f.state === 'watch');
    // The player leaves; it looks back at where the player was, then goes home.
    const p = a.at();
    const q = a.at(f);
    a.run(1);
    const back = Math.atan2(p.x - q.x, p.y - q.y);
    let off = f.controller.heading - back;
    off -= 2 * Math.PI * Math.round(off / (2 * Math.PI));
    expect(Math.abs(off)).toBeLessThan(5 * DEG);
    a.place(0, -100, 0);
    a.runUntil(10, () => f.state === 'return');
    expect(stateAt(a, 'return') - stateAt(a, 'watch')).toBeCloseTo(BJARA.watch.for, 5);
    let top = 0;
    a.runUntil(
      20,
      () => f.state === 'rest',
      () => (top = Math.max(top, f.speed)),
    );
    expect(f.state).toBe('rest');
    expect(top).toBeGreaterThan(ROW.speed.back - 0.2);
    expect(top).toBeLessThanOrEqual(ROW.speed.back + 0.01);
    expect(a.foes.flat(f, f.group.home)).toBeLessThan(ROW.rest.arrive * 4 + 0.1);
    expect(states(a)).toEqual(['rest>flee', 'flee>watch', 'watch>return', 'return>rest']);
    // No calm after it comes home: a player 6 m off and it runs at its next look.
    const home = a.at(f);
    a.place(home.x, home.y - 6, 0);
    a.run(ROW.aggro.every + 2 * STEP);
    expect(f.state).toBe('flee');
  });

  it('runs again from a player who comes within 10 m as it watches, and one it meets on its way home', () => {
    const { a, f } = startle();
    a.runUntil(10, () => f.state === 'watch');
    const q = a.at(f);
    a.place(q.x, q.y - 8, 0);
    a.run(ROW.aggro.every + 2 * STEP);
    expect(f.state).toBe('flee');
    a.runUntil(10, () => f.state === 'watch');
    // The player stands where it wants to go: it turns round again short of 10 m.
    a.place(0, 20, 0);
    a.runUntil(10, () => f.state === 'return');
    let least = Infinity;
    a.runUntil(
      20,
      () => f.state === 'flee',
      () => (least = Math.min(least, a.apart(f))),
    );
    expect(f.state).toBe('flee');
    expect(least).toBeGreaterThan(BJARA.shy - 0.7);
    expect(states(a).slice(-2)).toEqual(['watch>return', 'return>flee']);
  });

  it('turns aside where the ground stops it, and is not cornered with the player far off', () => {
    // The patch ends 30 m north; the bjära runs north from a player 7 m south of it.
    const a = foesArena(testLayout([], 30));
    a.foes.quiet(1);
    const [f] = a.spawn('bjara', 0, 10).foes;
    a.put(f, 0, 27);
    a.place(0, 20, 0);
    let stuck = 0;
    let far = 0;
    a.run(7.5, () => {
      if (f.state === 'flee' && f.speed < 0.5 && a.combat.time > 1.5) stuck += 1 / 120;
      far = Math.max(far, Math.abs(a.at(f).x));
    });
    expect(states(a)).toEqual(['rest>flee', 'flee>watch']);
    // It ran on along the edge rather than standing against it.
    expect(far).toBeGreaterThan(10);
    expect(stuck).toBeLessThan(1.5);
    expect(a.at(f).y).toBeLessThanOrEqual(30);
  });
});

describe('bjära: caught', () => {
  it('is caught by a player running at 9 m/s, and one blow ends it', () => {
    const times: number[] = [];
    for (let attempt = 1; attempt <= 8; attempt++) {
      const a = foesArena(testLayout([], 300), { attempt });
      a.place(0, 0, 0);
      const [f] = a.spawn('bjara', 0, 20).foes;
      a.combat.select('player', f.id);
      const t = a.runUntil(30, () => f.fighter.dead, after(a, f, true));
      times.push(t);
      expect(t).toBeLessThan(12);
      // One blow, the auto-attack's, of more than its 54 health; and it never bit.
      const blows = hitsOn(a, f);
      expect(blows).toHaveLength(1);
      expect(blows[0]).toMatchObject({ id: 'player', ability: 'auto', health: 0 });
      expect(blows[0].amount).toBeGreaterThan(ROW.health);
      expect(windups(a, f)).toEqual([]);
      expect(states(a)).not.toContain('flee>cornered');
    }
    const mean = times.reduce((s, x) => s + x, 0) / times.length;
    console.info(
      `a bjära 20 m off, a player running at 9 m/s, 8 attempts: caught after ` +
        `${Math.min(...times).toFixed(1)} to ${Math.max(...times).toFixed(1)} s, mean ${mean.toFixed(1)} s`,
    );
    // The weakest auto-attack is over its health, so no blow leaves it standing.
    const [least] = playerSwing().damage;
    expect(least).toBeCloseTo(80.8, 1);
    expect(Math.round(least)).toBeGreaterThan(ROW.health);
  });

  it('is not caught by a player who walks', () => {
    const a = foesArena(testLayout([], 300));
    a.place(0, 0, 0);
    const [f] = a.spawn('bjara', 0, 20).foes;
    a.combat.select('player', f.id);
    let least = Infinity;
    a.run(40, () => {
      after(a, f, false)();
      if (f.state !== 'rest') least = Math.min(least, a.apart(f));
    });
    expect(f.alive).toBe(true);
    expect(hitsOn(a, f)).toEqual([]);
    expect(a.events.filter((e) => e.type === 'windup' && e.id === 'player')).toEqual([]);
    expect(least).toBeGreaterThan(BJARA.shy - 1);
  });

  it('leaves the fight 1.5 s after it falls, clearing the selection', () => {
    const { a, f } = startle();
    a.combat.select('player', f.id);
    a.combat.hurt(f.id, 60, 'player');
    a.run(2 * STEP);
    expect(f.state).toBe('dead');
    const fell = a.combat.time;
    a.runUntil(4, () => f.removed);
    expect(a.combat.time - fell).toBeGreaterThan(ROW.gone - 0.05);
    expect(a.combat.time - fell).toBeLessThan(ROW.gone + 0.05);
    expect(ROW.gone).toBe(1.5);
    expect(a.player.target).toBeNull();
    expect(a.combat.fighters.has(f.id)).toBe(false);
    expect(a.foeEvents.at(-1)).toMatchObject({ type: 'gone', id: f.id });
    expect(states(a).at(-1)).toBe('flee>dead');
  });
});

describe('bjära: cornered', () => {
  it('struck and still alive, turns on the player and bites: 9 to 15 every 1.5 s after 0.4 s', () => {
    const { a, f } = startle();
    // A blow of 5 from outside the rules' rolls: it has 13 of its 18 left.
    a.strike(f, 15);
    expect(f.state).toBe('cornered');
    expect(f.fighter.target).toBe('player');
    expect(f.group.target).toBe('player');
    expect(a.foes.hunting('player')).toBe(1);
    const from = a.foes.time;
    // It comes at the player, 9 m off, and bites until its 4 s are up.
    a.runUntil(6, () => f.state !== 'cornered');
    expect(f.state).toBe('flee');
    const to = stateAt(a, 'flee', 1);
    // The bite under way when its time was up landed first.
    expect(to - from).toBeGreaterThanOrEqual(BJARA.cornered.for - STEP);
    expect(to - from).toBeLessThanOrEqual(BJARA.cornered.for + ROW.swing.windup + 2 * STEP);
    const mine = windups(a, f);
    expect(mine.length).toBeGreaterThanOrEqual(2);
    for (const w of mine) expect(w.duration).toBe(0.4);
    for (let i = 1; i < mine.length; i++)
      expect(mine[i].time - mine[i - 1].time).toBeCloseTo(1.5, 2);
    const got = bites(a, f).map((h) => h.amount);
    expect(got).toHaveLength(mine.length);
    expect(Math.min(...got)).toBeGreaterThanOrEqual(9);
    expect(Math.max(...got)).toBeLessThanOrEqual(15);
    // Then it flees again: no target, no fight.
    expect(f.fighter.target).toBeNull();
    expect(f.group.target).toBeNull();
    expect(a.foes.hunting('player')).toBe(0);
    a.run(1);
    expect(windups(a, f)).toHaveLength(mine.length);
    expect(states(a)).toEqual(['rest>flee', 'flee>cornered', 'cornered>flee']);
  });

  it('bites from within its reach of 0.6 m', () => {
    const { a, f } = startle();
    a.strike(f, 15);
    a.runUntil(4, () => windups(a, f).length > 0);
    expect(windups(a, f)).toHaveLength(1);
    expect(a.combat.distance(f.fighter, a.player)).toBeLessThanOrEqual(ROW.swing.reach);
    // It goes on into its place meanwhile, half a meter at most, and stands there as it bites.
    const at = a.at(f);
    a.run(ROW.swing.windup - 2 * STEP);
    const p = a.at(f);
    expect(Math.hypot(p.x - at.x, p.y - at.y)).toBeLessThan(0.6);
    expect(f.speed).toBeLessThan(0.3);
  });

  it('is cornered by Hamstring cut, and flees at half speed after its bites', () => {
    const a = foesArena();
    // In the quiet after a load it has not run from the player beside it.
    a.foes.quiet(30);
    const [f] = a.spawn('bjara', 0, 20).foes;
    a.put(f, 0, 20);
    a.place(0, 18, 0);
    a.run(0.2);
    expect(f.state).toBe('rest');
    // The cut alone: the auto-attack, which would end it, is held back.
    a.combat.select('player', f.id);
    a.player.swingAt = a.combat.time + 60;
    expect(a.combat.use('player', 'hamstring')).toBe(true);
    // The blow begun at it sets it running; the cut lands all the same, and it turns.
    a.run(2 * STEP);
    expect(f.state).toBe('flee');
    a.runUntil(1, () => f.state === 'cornered');
    expect(f.state).toBe('cornered');
    expect(f.fighter.health).toBe(ROW.health);
    expect(a.events.some((e) => e.type === 'slow' && e.target === f.id)).toBe(true);
    a.runUntil(6, () => f.state === 'flee');
    expect(bites(a, f).length).toBeGreaterThanOrEqual(2);
    let top = 0;
    a.run(2, () => (top = Math.max(top, f.speed)));
    const slowed = ROW.speed.flee * COMBAT.abilities.hamstring.slow;
    expect(top).toBeGreaterThan(slowed - 0.1);
    expect(top).toBeLessThanOrEqual(slowed + 0.01);
  });

  it('is cornered where its flight is stopped with the player within 2 m, and bites', () => {
    // The corner of a 30 m patch; the player comes at it from inside.
    const a = foesArena(testLayout([], 30));
    a.foes.quiet(1);
    const [f] = a.spawn('bjara', 10, 10).foes;
    a.put(f, 29.6, 29.6, 45);
    a.place(28.4, 28.4, 45);
    a.runUntil(3, () => f.state === 'cornered');
    expect(f.state).toBe('cornered');
    expect(states(a)).toEqual(['rest>flee', 'flee>cornered']);
    expect(a.combat.distance(f.fighter, a.player)).toBeLessThanOrEqual(BJARA.cornered.within);
    expect(a.foes.hunting('player')).toBe(1);
    // The player stands: it bites its 4 s, tries to run, and is cornered again.
    a.run(12);
    expect(bites(a, f).length).toBeGreaterThanOrEqual(4);
    expect(states(a).filter((s) => s === 'flee>cornered').length).toBeGreaterThanOrEqual(2);
    expect(states(a)).toContain('cornered>flee');
    expect(f.alive).toBe(true);
  });

  it('is not cornered at a dead end with the player 5 m off', () => {
    const a = foesArena(testLayout([], 30));
    a.foes.quiet(1);
    const [f] = a.spawn('bjara', 10, 10).foes;
    a.put(f, 29.6, 29.6, 45);
    a.place(26, 26, 45);
    a.run(BJARA.watch.after + 1.5);
    // It stood against the corner for its 6 s, looked back, and ran again: never cornered.
    expect(states(a)).toEqual(['rest>flee', 'flee>watch', 'watch>flee']);
    expect(windups(a, f)).toEqual([]);
    expect(a.foes.hunting('player')).toBe(0);
  });

  it('runs when a blow is begun at it, before the blow lands', () => {
    const a = foesArena();
    a.foes.quiet(30);
    const [f] = a.spawn('bjara', 0, 20).foes;
    a.put(f, 0, 20);
    a.place(0, 17.5, 0);
    a.combat.select('player', f.id);
    // The auto-attack begins at once: it is in reach, ahead.
    a.runUntil(1, () => a.events.some((e) => e.type === 'windup' && e.id === 'player'));
    a.run(2 * STEP);
    expect(f.state).toBe('flee');
    expect(f.fighter.health).toBe(ROW.health);
  });
});

describe('bjära: the save rule and the reset', () => {
  it('does not hold up a save while it flees or watches, and does while it bites', () => {
    const { a, f } = startle();
    const refusal = () => saveRefusal(fightState(a.combat, 'player', a.wolves, [a.foes]));
    expect(f.state).toBe('flee');
    expect(refusal()).toBeNull();
    a.runUntil(10, () => f.state === 'watch');
    expect(refusal()).toBeNull();
    a.strike(f, 15);
    expect(f.state).toBe('cornered');
    // A blow from outside the fight puts nobody in combat: the cornered bjära alone refuses it.
    expect(fightState(a.combat, 'player', a.wolves, [a.foes])).toMatchObject({ hunted: 1 });
    expect(refusal()).toBe('You cannot save while foes hunt you');
  });

  it('goes home when the player it bites falls', () => {
    const { a, f } = startle();
    a.strike(f, 15);
    a.run(1);
    a.combat.hurt('player', 1e4);
    a.run(0.1);
    expect(f.state).toBe('return');
    expect(f.group.target).toBeNull();
    expect(a.foes.hunting('player')).toBe(0);
  });

  it('resets to its home at full health, roaming', () => {
    const { a, f } = startle();
    a.strike(f, 15);
    a.foes.reset();
    const [g] = a.foes.all;
    expect(g).not.toBe(f);
    expect(g.state).toBe('rest');
    expect(g.activity).toBe('patrol');
    expect(g.fighter.health).toBe(ROW.health);
    expect(a.foes.flat(g, g.group.home)).toBeLessThan(0.01);
  });
});
