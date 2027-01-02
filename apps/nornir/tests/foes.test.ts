/**
 * The foes' base machine, by the människa and the troll who rob (WP-2.161, P-054; the rövare of
 * all six peoples are in `foesPeoples.test.ts`), on synthetic ground:
 * proving grounds of each test's own pieces, beside the wolves' (`wolves.test.ts`). Rest and
 * patrol round the home; aggro by distance, day and night, and line of sight; the shout and the
 * group's assist; the chase's speed, a player who outruns it and Hamstring cut's slow; the blow,
 * its wind-up and that a foe turns with its target and follows it meanwhile; the slots side by side;
 * the refuges where the chase ends; the flight past the home and the return; the leash and reset; death and removal; the troll's
 * body, its blow, its slow turn and that it never flees; the overlays' seam; the save rule's
 * count; a fight replayed from its seed; the scripted fights; the dozen at its spots on the
 * proving ground; and the cost of twelve, the mixed dozen and twelve rövare.
 */
import { describe, expect, it } from 'vitest';
import { bodyCapsule } from '../src/game/character/appearance';
import { peopleById } from '../src/game/character/peoples';
import { FOE_OVERLAYS, foeKind, FOES } from '../src/game/foes';
import type { Foe, FoeOverlay, FoeState } from '../src/game/foes';
import { attributesOf, swingTime, WEAPONS } from '../src/game/rules';
import { PROVING_DOZEN, PROVING_LAYOUT, provingFoeCount } from '../src/game/proving';
import { fightState, saveRefusal } from '../src/game/save';
import { DEG, DT, fightBack, foesArena, scriptedFight, testLayout } from './foesArena';
import type { FoesArena } from './foesArena';

const ROVARE = FOES.variants.rovare;
const TROLL = FOES.variants['rovare.troll'];
/** From one blow of a troll's maul to the next (s). */
const TROLL_SWING = swingTime(WEAPONS.maul.speed, attributesOf('troll').quickness);

const hitsOnPlayer = (a: FoesArena) =>
  a.events.filter(
    (e): e is Extract<FoesArena['events'][number], { type: 'hit' }> =>
      e.type === 'hit' && e.target === 'player',
  );
const shouts = (a: FoesArena) => a.foeEvents.filter((e) => e.type === 'shout');

describe('foes: rest and patrol', () => {
  it('rest round the home: the first stands, the others patrol within 8 m at a walk', () => {
    const a = foesArena();
    a.place(0, -100, 0);
    const group = a.spawn('rovare', 0, 40, { count: 3 });
    const start = group.foes.map((f) => a.at(f));
    const moved = [0, 0, 0];
    let far = 0;
    let fastest = 0;
    a.run(40, () => {
      group.foes.forEach((f, i) => {
        const p = a.at(f);
        far = Math.max(far, Math.hypot(p.x, p.y - 40));
        moved[i] = Math.max(moved[i], Math.hypot(p.x - start[i].x, p.y - start[i].y));
        fastest = Math.max(fastest, f.speed);
      });
    });
    expect(group.foes.map((f) => f.activity)).toEqual(['stand', 'patrol', 'patrol']);
    expect(group.foes.every((f) => f.state === 'rest')).toBe(true);
    expect(moved[0]).toBeLessThan(0.05);
    expect(moved[1]).toBeGreaterThan(2);
    expect(moved[2]).toBeGreaterThan(2);
    expect(far).toBeLessThan(ROVARE.group.home + 0.5);
    expect(fastest).toBeLessThanOrEqual(ROVARE.speed.walk + 0.01);
    expect(shouts(a)).toHaveLength(0);
  });

  it('wander where the host gives one alone a range, and walk a way there and back', () => {
    const a = foesArena();
    a.place(0, -100, 0);
    const lone = a.spawn('rovare', 0, 40, { count: 1, range: 6 }).foes[0];
    const line = [-12, 0, 12].map((x) => a.ground.direction(x + 60, 40));
    const camp = a.spawn('rovare', 60, 46, { count: 3, way: line });
    const walker = camp.foes[2];
    expect([lone, ...camp.foes].map((f) => f.activity)).toEqual([
      'patrol',
      'stand',
      'patrol',
      'way',
    ]);
    let far = 0;
    let moved = 0;
    let before = a.at(lone);
    const xs: number[] = [];
    a.run(90, () => {
      const p = a.at(lone);
      far = Math.max(far, Math.hypot(p.x, p.y - 40));
      moved += Math.hypot(p.x - before.x, p.y - before.y);
      before = p;
      xs.push(a.at(walker).x - 60);
    });
    expect(far).toBeLessThan(6.5);
    expect(moved).toBeGreaterThan(8);
    // To the one end, to the other, and back again.
    const left = xs.findIndex((x) => x < -11);
    const right = xs.findIndex((x, i) => i > left && x > 11);
    expect(left).toBeGreaterThan(0);
    expect(right).toBeGreaterThan(left);
    expect(xs.slice(right).some((x) => x < 5)).toBe(true);
  });

  it('spawn two or three människor by default, one to three on request, and one troll', () => {
    const a = foesArena();
    a.place(0, -100, 0);
    expect(a.spawn('rovare', 0, 40).foes).toHaveLength(2);
    expect(a.spawn('rovare', 30, 40, { count: 9 }).foes).toHaveLength(3);
    expect(a.spawn('rovare', -30, 40, { count: 1 }).foes).toHaveLength(1);
    const troll = a.spawn('rovare', 60, 40, { people: 'troll' });
    expect(troll.foes).toHaveLength(1);
    expect(troll.people?.id).toBe('troll');
    expect(a.foes.all.map((f) => f.id)).toEqual([
      'foe-0-0',
      'foe-0-1',
      'foe-1-0',
      'foe-1-1',
      'foe-1-2',
      'foe-2-0',
      'foe-3-0',
    ]);
    // Each is a fighter named by its kind, on the hostile side, with looks of its own.
    for (const f of a.foes.all) {
      expect(f.fighter.name).toBe('Rövare');
      expect(f.fighter.spec.side).toBe('hostile');
      expect(f.appearance?.people).toBe(f.people?.id);
    }
    expect(new Set(a.foes.all.map((f) => JSON.stringify(f.appearance))).size).toBe(7);
    expect(
      a.foes.drain().map((e) => (e.type === 'spawn' ? `${e.kind} ${e.people} ${e.group}` : e.type)),
    ).toEqual([
      'rovare human 0',
      'rovare human 0',
      'rovare human 1',
      'rovare human 1',
      'rovare human 1',
      'rovare human 2',
      'rovare troll 3',
    ]);
  });

  it('refuse a kind whose rules are not these, and a people that is not the kind’s', () => {
    const a = foesArena();
    const home = a.ground.direction(0, 40);
    expect(() => a.foes.spawn('varg', home)).toThrow(/wolves/);
    expect(() => a.foes.spawn('jattevarg', home)).toThrow(/wolves/);
    expect(() => a.foes.spawn('draug', home, { people: 'alv' })).toThrow(/people/);
    expect(() => a.foes.spawn('rovare', home, { people: 'jotun' })).toThrow(/people/);
    expect(a.foes.all).toHaveLength(0);
    expect(a.combat.fighters.size).toBe(1);
  });
});

describe('foes: aggro, the shout and the assist', () => {
  /** Walks the player north toward one rövare standing at (0, 40) from (0, 10); the shout's range. */
  const approach = (night: boolean) => {
    const a = foesArena();
    a.foes.night = night;
    a.place(0, 10, 0);
    const [f] = a.spawn('rovare', 0, 40, { count: 1 }).foes;
    let seenAt: number | null = null;
    a.runUntil(
      30,
      () => seenAt !== null,
      () => {
        a.pc.input.forward = 1;
        a.pc.input.run = false;
        if (seenAt === null && shouts(a).length > 0)
          seenAt = f.fighter.feet.distanceTo(a.player.feet);
      },
    );
    return { a, f, seenAt: seenAt as number | null };
  };

  it('see the player at 16 m by day, shout for 0.8 s, then run', () => {
    const { a, f, seenAt } = approach(false);
    expect(seenAt).not.toBeNull();
    expect(seenAt!).toBeLessThanOrEqual(16);
    expect(seenAt!).toBeGreaterThan(15.4);
    expect(shouts(a)).toMatchObject([{ id: f.id, target: 'player' }]);
    expect(f.state).toBe('alert');
    expect(f.fighter.target).toBe('player');
    a.stand();
    a.run(0.7);
    expect(f.state).toBe('alert');
    a.run(0.15);
    expect(f.state).toBe('chase');
  });

  it('see it at 20 m after sunset', () => {
    const { seenAt } = approach(true);
    expect(seenAt!).toBeLessThanOrEqual(20);
    expect(seenAt!).toBeGreaterThan(19.4);
  });

  it('do not see through a wall', () => {
    // A 3 m wall between the player and the camp; the player stands 12 m off.
    const a = foesArena(
      testLayout([{ kind: 'box', x: 0, y: 34, heading: 0, length: 1, width: 14, height: 3 }]),
    );
    a.place(0, 28, 0);
    a.spawn('rovare', 0, 40, { count: 1 });
    const [troll] = a.spawn('rovare', 2, 42, { people: 'troll' }).foes;
    expect(a.feetOver()).toBeCloseTo(0, 3);
    expect(a.feetOver(troll)).toBeCloseTo(0, 3);
    a.run(10);
    expect(shouts(a)).toHaveLength(0);
    expect(a.foes.all.every((f) => f.state === 'rest')).toBe(true);
    // Round the wall's end they see each other.
    a.place(9, 34, 0);
    a.run(0.5);
    expect(shouts(a)).toHaveLength(2);
  });

  it('bring the group within 20 m of the shout at once, and no one farther off', () => {
    const a = foesArena();
    a.place(0, 20, 0);
    const group = a.spawn('rovare', 0, 34, { count: 3 });
    // The third lies up 45 m beyond the others, out of the shout's reach and of sight range.
    const far = group.foes[2];
    far.activity = 'stand';
    a.put(far, 0, 79);
    a.runUntil(5, () => shouts(a).length > 0);
    a.run(0.05);
    expect(shouts(a)).toHaveLength(1);
    const shouter = group.foes.find((f) => f.state === 'alert')!;
    const other = group.foes.find((f) => f !== shouter && f !== far)!;
    // The assist: the other chases from the shout's moment.
    expect(other.state).toBe('chase');
    expect(other.fighter.target).toBe('player');
    expect(far.state).toBe('rest');
    expect(far.fighter.target).toBeNull();
    expect(a.foes.hunting('player')).toBe(2);
  });

  it('turn on a player that strikes a resting rövare', () => {
    const a = foesArena();
    a.place(0, -60, 0);
    const group = a.spawn('rovare', 0, 40, { count: 2 });
    a.run(0.5);
    a.strike(group.foes[0], 10);
    expect(group.foes[0].state).toBe('alert');
    expect(group.foes[1].state).toBe('chase');
    expect(group.target).toBe('player');
  });

  it('shout before they strike: no blow begins while the shout lasts', () => {
    const a = foesArena();
    const [f] = a.spawn('rovare', 0, 40, { count: 1 }).foes;
    // The player stands a meter before it, in its reach and its arc, in the quiet after a load.
    a.foes.quiet(60);
    a.put(f, 0, 40, 180);
    a.place(0, 38.4, 0);
    a.run(1);
    expect(f.state).toBe('rest');
    a.strike(f, 5);
    const shout = a.combat.time;
    a.run(2);
    const first = a.events.find((e) => e.type === 'windup' && e.id === f.id)!;
    expect(first.time - shout).toBeGreaterThanOrEqual(ROVARE.shout - 1e-6);
    expect(first.time - shout).toBeLessThan(ROVARE.shout + 0.1);
  });

  it('keep quiet after a load, yet wake at a blow', () => {
    const a = foesArena();
    a.place(0, 30, 0);
    const group = a.spawn('rovare', 0, 40, { count: 2 });
    a.foes.quiet(5);
    a.run(4.5);
    expect(group.foes.every((f) => f.state === 'rest')).toBe(true);
    expect(a.foes.quietLeft).toBeCloseTo(0.5, 1);
    a.run(1);
    expect(group.fighting).toBe(true);
    a.foes.reset();
    a.foes.quiet(60);
    a.run(1);
    const [f] = a.foes.all;
    expect(f.state).toBe('rest');
    a.strike(f, 5);
    expect(f.state).toBe('alert');
  });
});

describe('foes: the chase and the blow', () => {
  it('chase at 7.5 m/s, and a player running at 9 m/s gets away', () => {
    const a = foesArena(testLayout([], 300));
    a.place(0, 0, 180);
    const group = a.spawn('rovare', 0, 14, { count: 2 });
    a.runUntil(3, () => group.fighting);
    let top = 0;
    let nearest = Infinity;
    a.run(8, () => {
      a.runToward(180);
      for (const f of group.foes) top = Math.max(top, f.speed);
    });
    for (const f of group.foes) nearest = Math.min(nearest, a.apart(f));
    expect(top).toBeGreaterThan(7.4);
    expect(top).toBeLessThanOrEqual(7.51);
    // About 13 m apart at the shout; the player gains 1.5 m each second it runs.
    expect(nearest).toBeGreaterThan(20);
    expect(hitsOnPlayer(a)).toHaveLength(0);
  });

  it('strike as their weapons have it after a 0.5 s wind-up, 1.4 m from their target', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const [one] = a.spawn('rovare', 0, 12, { count: 1 }).foes;
    // What is drawn for it: a sword, an axe or a mace, or a dagger (`rules.test.ts`).
    const { interval, damage, made } = one.fighter.spec.swing!;
    expect(interval).toBeCloseTo(0.98 * WEAPONS[made!.weapons[0]].speed, 9);
    a.run(20);
    const blows = hitsOnPlayer(a);
    expect(blows.length).toBeGreaterThan(4);
    for (const b of blows) {
      expect(b.amount).toBeGreaterThanOrEqual(Math.round(damage[0]));
      expect(b.amount).toBeLessThanOrEqual(Math.round(damage[1]));
    }
    const times = blows.map((b) => b.time);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBeCloseTo(interval, 1);
    const w = a.events.find((e) => e.type === 'windup' && e.id === blows[0].id);
    expect(w && w.type === 'windup' ? w.duration : 0).toBe(0.5);
    // It stands well inside its reach, facing the player.
    const [f] = a.foes.all;
    const gap = a.combat.distance(f.fighter, a.player);
    expect(ROVARE.stand).toBe(1.4);
    expect(Math.abs(gap - ROVARE.stand)).toBeLessThan(ROVARE.slot.hold + 0.1);
    expect(a.combat.offFacing(f.fighter, a.player)).toBeLessThan(10 * DEG);
  });

  it('begin a blow from as far as the player may, and close in as it comes', () => {
    for (const people of ['human', 'dvarg', 'alv', 'vatte', 'troll']) {
      const a = foesArena();
      a.place(0, 0, 0);
      const [f] = a.spawn('rovare', 0, 12, { count: 1, people }).foes;
      const gap = () => a.combat.distance(f.fighter, a.player);
      a.runUntil(10, () => a.events.some((e) => e.type === 'windup' && e.id === f.id));
      expect(f.n.swing.reach, people).toBe(a.combat.n.melee.reach);
      expect(gap(), people).toBeGreaterThan(f.n.swing.reach - 0.35);
      a.runUntil(2, () => hitsOnPlayer(a).length > 0);
      // Where it stands to fight, or as good as there.
      expect(gap(), people).toBeLessThan(f.n.stand + 0.6);
      a.run(1);
      expect(Math.abs(gap() - f.n.stand), people).toBeLessThan(f.n.slot.hold + 0.05);
    }
  });

  it('stand for the wind-up, turning with their target, and follow one that goes off', () => {
    /** What the second blow did, the player moving as `way` has it from the announcement on. */
    const blow = (people: string, way: 'stand' | 'round' | 'off') => {
      const a = foesArena();
      a.place(0, 0, 0);
      const [f] = a.spawn('rovare', 0, 12, { count: 1, people }).foes;
      const windups = () => a.events.filter((e) => e.type === 'windup' && e.id === f.id);
      a.runUntil(15, () => windups().length > 1);
      expect(windups()).toHaveLength(2);
      expect(a.foes.striking(f)).toBe(true);
      const stood = a.at(f);
      const heading = f.controller.heading;
      a.run(f.n.swing.windup - 2 * DT, () => {
        const [p, q] = [a.at(), a.at(f)];
        const from = (Math.atan2(p.x - q.x, p.y - q.y) * 180) / Math.PI;
        if (way === 'off') a.runToward(from);
        if (way === 'round') {
          a.pc.heading = (from + 90) * DEG;
          a.pc.input.forward = 1;
          a.pc.input.run = false;
        }
      });
      expect(a.foes.striking(f)).toBe(true);
      const off = a.combat.offFacing(f.fighter, a.player);
      const moved = Math.hypot(a.at(f).x - stood.x, a.at(f).y - stood.y);
      a.run(4 * DT);
      expect(a.foes.striking(f)).toBe(false);
      // Whatever the player did, the blow landed, and it was the one.
      expect(hitsOnPlayer(a)).toHaveLength(2);
      expect(a.events.filter((e) => e.type === 'miss' && e.id === f.id)).toEqual([]);
      const turned = Math.abs(Math.sin((f.controller.heading - heading) / 2)) * 2;
      return { off, moved, turned, gap: a.combat.distance(f.fighter, a.player) };
    };
    for (const people of ['human', 'troll']) {
      const { stand } = FOES.variants[people === 'human' ? 'rovare' : 'rovare.troll'];
      // At its place the foe stands, and turns with one who walks round it.
      const stood = blow(people, 'stand');
      expect(stood.moved, people).toBeLessThan(0.4);
      const round = blow(people, 'round');
      expect(round.moved, people).toBeLessThan(0.6);
      expect(round.turned, people).toBeGreaterThan(5 * DEG);
      expect(round.off, people).toBeLessThan(12 * DEG);
      // From one who goes off it does not stay behind: it goes after them, as in the chase, and faces them as it strikes.
      const off = blow(people, 'off');
      expect(off.gap, people).toBeGreaterThan(stand + 0.8);
      expect(off.moved, people).toBeGreaterThan(1.2);
      expect(off.off, people).toBeLessThan(5 * DEG);
    }
  });

  it('stand side by side before the player rather than stacking', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const group = a.spawn('rovare', 0, 14, { count: 3 });
    a.run(8);
    expect(group.foes.every((f) => f.state === 'chase')).toBe(true);
    const bearings = group.foes
      .map((f) => {
        const p = a.at(f);
        return Math.atan2(p.x, p.y) / DEG;
      })
      .sort((x, y) => x - y);
    // The group came from the north: one ahead, one 75° to either side of it.
    expect(bearings[1]).toBeGreaterThan(-25);
    expect(bearings[1]).toBeLessThan(25);
    expect(bearings[1] - bearings[0]).toBeGreaterThan(55);
    expect(bearings[1] - bearings[0]).toBeLessThan(95);
    expect(bearings[2] - bearings[1]).toBeGreaterThan(55);
    expect(bearings[2] - bearings[1]).toBeLessThan(95);
    for (const f of group.foes) {
      expect(a.combat.distance(f.fighter, a.player)).toBeLessThanOrEqual(ROVARE.swing.reach);
      for (const o of group.foes) if (o !== f) expect(a.apart(f, o)).toBeGreaterThan(1);
    }
    expect(new Set(hitsOnPlayer(a).map((b) => b.id)).size).toBe(3);
  });

  it('are slowed to half speed by Hamstring cut, for 8 s', () => {
    const a = foesArena(testLayout([], 300));
    a.place(0, 0, 180);
    const [f] = a.spawn('rovare', 0, 12, { count: 1 }).foes;
    a.runUntil(8, () => a.combat.distance(a.player, f.fighter) < 3 && f.state === 'chase');
    a.pc.heading = 0;
    a.run(DT);
    a.combat.select('player', f.id);
    expect(a.combat.use('player', 'hamstring')).toBe(true);
    // A blow after it would end the slow (D-1386).
    a.combat.clear('player');
    a.run(0.3);
    expect(a.events.some((e) => e.type === 'slow' && e.target === f.id)).toBe(true);
    let top = 0;
    a.run(6, () => {
      a.runToward(180);
      top = Math.max(top, f.speed);
    });
    expect(top).toBeGreaterThan(3.6);
    expect(top).toBeLessThanOrEqual(ROVARE.speed.chase / 2 + 0.01);
    a.run(2.5, () => a.runToward(180));
    top = 0;
    a.run(2, () => {
      a.runToward(180);
      top = Math.max(top, f.speed);
    });
    expect(top).toBeGreaterThan(7.4);
  });
});

describe('foes: refuges', () => {
  it('stop at a 3 m ledge they cannot climb, circle below, and give up after 20 s', () => {
    // A 3 m ledge facing north, its ramp up the south side; the camp north of it.
    const a = foesArena(
      testLayout([
        {
          kind: 'ledge',
          x: 0,
          y: 20,
          heading: 0,
          size: 6,
          height: 3,
          rampWidth: 3,
          rampAngle: 0.5236,
        },
      ]),
    );
    // Back from its edge, which is at 23 m: there they neither see nor reach the player.
    a.place(0, 20, 0);
    expect(a.feetOver()).toBeCloseTo(3, 3);
    const group = a.spawn('rovare', 0, 32, { count: 2 });
    let highest = 0;
    let held = 0;
    let standoff = 0;
    let n = 0;
    const gone = a.runUntil(
      60,
      () => held > 0 && group.foes.every((f) => f.state === 'return' || f.state === 'rest'),
      () => {
        for (const f of group.foes) {
          highest = Math.max(highest, a.feetOver(f));
          if (f.state !== 'held') continue;
          held += DT;
          if (a.combat.time - f.since > 3) {
            standoff += a.apart(f);
            n++;
          }
        }
      },
    );
    expect(shouts(a)).toHaveLength(1);
    expect(held).toBeGreaterThan(10);
    expect(highest).toBeLessThan(0.4);
    expect(hitsOnPlayer(a)).toHaveLength(0);
    // They circle about 5 m from the player below the ledge, then the group gives up.
    expect(standoff / n).toBeGreaterThan(3.5);
    expect(standoff / n).toBeLessThan(7);
    expect(gone).toBeLessThan(45);
    expect(a.foes.hunting('player')).toBe(0);
  });

  it('fight one who stands at a ledge’s edge as that one fights them, and nobody back from it', () => {
    const ledge = {
      kind: 'ledge',
      x: 0,
      y: 20,
      heading: 0,
      size: 6,
      height: 3,
      rampWidth: 3,
      rampAngle: 0.5236,
    } as const;
    /** The blows of 10 s below a player `back` m from the edge, theirs and the player's. */
    const below = (back: number) => {
      const a = foesArena(testLayout([ledge]));
      a.place(0, 23 - back, 0);
      const [f] = a.spawn('rovare', 0, 32, { count: 1 }).foes;
      a.runUntil(10, () => f.state === 'chase' && a.combat.distance(f.fighter, a.player) < 3.4);
      a.combat.select('player', f.id);
      a.run(10, () => {
        a.player.health = a.player.spec.health;
        f.fighter.health = f.fighter.spec.health;
      });
      expect(a.feetOver(f)).toBeLessThan(0.4);
      const of = (id: string) => a.events.filter((e) => e.type === 'hit' && e.id === id).length;
      return [of(f.id), of('player')];
    };
    const [theirs, mine] = below(0.5);
    expect(theirs).toBeGreaterThan(1);
    expect(mine).toBeGreaterThan(1);
    // Two steps back the edge hides each from the other.
    expect(below(2.5)).toEqual([0, 0]);
  });

  it('neither flee nor go home from below a refuge before a blow has landed', () => {
    for (const leaves of ['flee', 'return'] as const) {
      const a = foesArena();
      a.place(0, 0, 0);
      const [f] = a.spawn('rovare', 0, 12, { count: 1 }).foes;
      a.runUntil(10, () => a.events.some((e) => e.type === 'windup' && e.id === f.id));
      // As one is that was struck at as it circled, by a player who came down to it.
      a.foes.setState(f, 'held');
      f.retryAt = Infinity;
      f.heldAnchor.copy(a.player.feet);
      if (leaves === 'flee') a.combat.hurt(f.id, 0.8 * f.fighter.spec.health, 'player');
      else a.foes.goHome(f.group);
      a.run(0.3);
      expect(f.state).toBe('held');
      a.run(0.3);
      expect(hitsOnPlayer(a)).toHaveLength(1);
      expect(f.state).toBe(leaves);
    }
  });

  it('climb what the player climbs: up a 40° ramp, and not up one of 46°', () => {
    /** The player on a ramp's top, 4 m up; the camp north of its foot. What the rövare reached. */
    const ramp = (deg: number) => {
      const a = foesArena(
        testLayout([
          {
            kind: 'ramp',
            x: 0,
            y: 20,
            heading: Math.PI,
            width: 6,
            rise: 4,
            angle: deg * DEG,
            top: 4,
          },
        ]),
      );
      const run = 4 / Math.tan(deg * DEG);
      a.place(0, 20 - run - 2, 0);
      expect(a.feetOver()).toBeCloseTo(4, 3);
      const group = a.spawn('rovare', 0, 31, { count: 2 });
      let highest = 0;
      let held = false;
      a.run(15, () => {
        for (const f of group.foes) {
          highest = Math.max(highest, a.feetOver(f));
          if (f.state === 'held') held = true;
        }
      });
      return { highest, held, blows: hitsOnPlayer(a).length, shouted: shouts(a).length };
    };
    const up = ramp(40);
    expect(up.shouted).toBe(1);
    expect(up.highest).toBeGreaterThan(3.9);
    expect(up.blows).toBeGreaterThan(0);
    const steep = ramp(46);
    expect(steep.shouted).toBe(1);
    expect(steep.highest).toBeLessThan(0.5);
    expect(steep.held).toBe(true);
    expect(steep.blows).toBe(0);
  });

  it("stop at the pool's wade line and do not swim", () => {
    // A pool 2 m deep, its beach shelving toward the camp in the north.
    const a = foesArena(
      testLayout([
        { kind: 'pool', x: 0, y: 10, heading: Math.PI, length: 20, width: 10, depth: 2, beach: 8 },
      ]),
    );
    a.place(0, 9, 0);
    a.pc.step(DT);
    expect(a.pc.swimming).toBe(true);
    const group = a.spawn('rovare', 0, 22.5, { count: 2 });
    const troll = a.spawn('rovare', 4, 23, { people: 'troll' }).foes[0];
    let deepest = 0;
    let trollDeepest = 0;
    let heldSeen = false;
    a.run(15, () => {
      for (const f of group.foes) {
        deepest = Math.max(deepest, f.controller.last.depth);
        if (f.state === 'held') heldSeen = true;
      }
      trollDeepest = Math.max(trollDeepest, troll.controller.last.depth);
    });
    expect(heldSeen).toBe(true);
    expect(deepest).toBeLessThanOrEqual(ROVARE.body.wade + 1e-6);
    expect(deepest).toBeGreaterThan(0.3);
    // A troll wades deeper than a människa, and no deeper than its own line.
    expect(trollDeepest).toBeLessThanOrEqual(TROLL.body.wade + 1e-6);
    expect(trollDeepest).toBeGreaterThan(deepest);
  });
});

describe('foes: what stands on the ground', () => {
  it('keep a body off a trunk, and tell the records which bodies to follow', () => {
    const followed = new Set<unknown>();
    const trunk = { x: 0, y: 7, r: 0.5 };
    const a = foesArena(
      testLayout([{ kind: 'trunk', x: trunk.x, y: trunk.y, radius: trunk.r, height: 6 }]),
      { obstacles: true, followed },
    );
    a.place(0, 0, 0);
    const group = a.spawn('rovare', 0, 14, { count: 2 });
    const [troll] = a.spawn('rovare', 3, 15, { people: 'troll' }).foes;
    expect([...followed]).toEqual(a.foes.all.map((f) => f.controller.body));
    const nearest = new Map(a.foes.all.map((f) => [f, Infinity]));
    a.runUntil(
      15,
      () => new Set(hitsOnPlayer(a).map((b) => b.id)).size === 3,
      () => {
        for (const f of a.foes.all) {
          const p = a.at(f);
          nearest.set(f, Math.min(nearest.get(f)!, Math.hypot(p.x - trunk.x, p.y - trunk.y)));
        }
      },
    );
    // Round it and at the player, never nearer than the two radii.
    expect(new Set(hitsOnPlayer(a).map((b) => b.id)).size).toBe(3);
    for (const f of group.foes)
      expect(nearest.get(f)!).toBeGreaterThan(trunk.r + f.controller.tuning.radius - 0.02);
    expect(nearest.get(troll)!).toBeGreaterThan(trunk.r + troll.capsule.radius - 0.02);
    a.foes.clear();
    expect(followed.size).toBe(0);
  });
});

describe('foes: flee, leash and death', () => {
  /** A group of two in the chase, the player south of its camp. */
  const fight = () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const group = a.spawn('rovare', 0, 14, { count: 2 });
    const [f, other] = group.foes;
    a.runUntil(5, () => f.state === 'chase' && other.state === 'chase');
    return { a, group, f, other };
  };

  it('flee under 25% past the camp, away from the player, and come back after 12 s', () => {
    const { a, f, other } = fight();
    a.combat.hurt(f.id, 0.74 * ROVARE.health, 'player');
    a.run(0.02);
    expect(f.state).toBe('chase');
    a.combat.hurt(f.id, 0.02 * ROVARE.health, 'player');
    a.run(0.02);
    expect(f.state).toBe('flee');
    expect(f.fighter.target).toBeNull();
    const fledAt = a.combat.time;
    let top = 0;
    a.run(8, () => (top = Math.max(top, f.speed)));
    // 25 m beyond the camp at (0, 14), on the far side from the player at (0, 0).
    const p = a.at(f);
    expect(Math.abs(p.x)).toBeLessThan(2);
    expect(p.y).toBeGreaterThan(14 + ROVARE.flee.far - 2);
    expect(p.y).toBeLessThan(14 + ROVARE.flee.far + 2);
    expect(top).toBeGreaterThan(7.4);
    expect(top).toBeLessThanOrEqual(ROVARE.speed.flee + 0.01);
    expect(other.fighting).toBe(true);
    expect(a.foes.hunting('player')).toBe(1);
    a.runUntil(10, () => f.state !== 'flee');
    expect(a.combat.time - fledAt).toBeCloseTo(ROVARE.flee.for, 1);
    expect(f.state).toBe('chase');
    expect(f.fighter.target).toBe('player');
    // It flees once in a fight: hurt again, it stays.
    a.combat.hurt(f.id, 5, 'player');
    a.run(1);
    expect(f.state).toBe('chase');
  });

  it('go home after fleeing when the group no longer fights, and rest at full health', () => {
    const { a, f, other } = fight();
    a.combat.hurt(f.id, 0.8 * ROVARE.health, 'player');
    a.combat.hurt(other.id, ROVARE.health, 'player');
    a.run(0.02);
    expect(f.state).toBe('flee');
    expect(other.state).toBe('dead');
    a.runUntil(15, () => f.state !== 'flee');
    expect(f.state).toBe('return');
    a.runUntil(20, () => f.state === 'rest');
    expect(f.state).toBe('rest');
    expect(f.fighter.health).toBe(ROVARE.health);
    // At its own place by the camp, which it reached from the far side.
    expect(a.foes.flat(f, f.post)).toBeLessThan(ROVARE.rest.arrive * 4 + 0.1);
    expect(a.foes.flat(f, f.group.home)).toBeLessThan(6);
  });

  it('leash at 100 m from the chase start, walk home ignoring the player, and rest at full health', () => {
    const a = foesArena(testLayout([], 300), { run: 7.4 });
    a.place(0, 0, 180);
    const group = a.spawn('rovare', 0, 14, { count: 2 });
    a.runUntil(3, () => group.fighting);
    const start = a.at(group.foes.find((f) => f.state === 'alert')!);
    a.combat.hurt(group.foes[0].id, 20, 'player');
    let leashAt: { x: number; y: number } | null = null;
    a.runUntil(
      30,
      () => leashAt !== null,
      () => {
        a.runToward(180);
        const r = group.foes.find((f) => f.state === 'return');
        if (r) leashAt = a.at(r);
      },
    );
    expect(leashAt).not.toBeNull();
    const dist = Math.hypot(leashAt!.x - start.x, leashAt!.y - start.y);
    expect(dist).toBeGreaterThan(99);
    expect(dist).toBeLessThan(102);
    expect(group.foes.every((f) => f.state === 'return')).toBe(true);
    expect(group.foes.every((f) => f.fighter.target === null)).toBe(true);
    expect(group.target).toBeNull();
    // The player turns and follows them home: they walk, and ignore it on the way.
    const before = shouts(a).length;
    let top = 0;
    a.run(1.5, () => a.stand());
    a.runUntil(
      80,
      () => group.foes.every((f) => f.state === 'rest'),
      () => {
        for (const f of group.foes) top = Math.max(top, f.speed);
      },
    );
    expect(group.foes.every((f) => f.state === 'rest')).toBe(true);
    expect(top).toBeLessThanOrEqual(ROVARE.speed.back + 0.01);
    expect(group.foes[0].fighter.health).toBe(ROVARE.health);
    expect(shouts(a).length).toBe(before);
  });

  it('look for the player again 10 s after coming home', () => {
    const { a, group, f, other } = fight();
    // The player falls; the group goes home, 14 m off and in sight.
    a.combat.hurt('player', 1e4);
    a.run(0.1);
    // One that has not left its place yet is home at once.
    expect(group.foes.every((x) => x.state === 'return' || x.state === 'rest')).toBe(true);
    expect(group.target).toBeNull();
    a.combat.revive('player');
    a.runUntil(20, () => f.state === 'rest' && other.state === 'rest');
    const home = a.combat.time;
    expect(shouts(a)).toHaveLength(1);
    a.runUntil(15, () => shouts(a).length > 1);
    expect(a.combat.time - home).toBeGreaterThan(ROVARE.rest.calm - 4);
    expect(a.combat.time - home).toBeLessThan(ROVARE.rest.calm + 0.5);
  });

  it('die, and leave the fight 3 s later, clearing the selection', () => {
    const { a, f } = fight();
    a.combat.select('player', f.id);
    a.combat.hurt(f.id, ROVARE.health, 'player');
    a.run(0.02);
    expect(f.state).toBe('dead');
    expect(f.alive).toBe(false);
    a.run(2.85);
    expect(a.combat.fighters.has(f.id)).toBe(true);
    expect(a.player.target).toBe(f.id);
    a.run(0.2);
    expect(a.combat.fighters.has(f.id)).toBe(false);
    expect(a.foes.find(f.id)).toBeUndefined();
    expect(a.player.target).toBeNull();
    expect(a.events.some((e) => e.type === 'target' && e.id === 'player' && e.how === 'gone')).toBe(
      true,
    );
    expect(a.foeEvents.some((e) => e.type === 'gone' && e.id === f.id)).toBe(true);
  });

  it('clear and reset: every group again at its home, resting at full strength', () => {
    const { a, f } = fight();
    a.spawn('rovare', 40, 60, { people: 'troll' });
    a.combat.hurt(f.id, ROVARE.health, 'player');
    a.run(1);
    a.foes.reset();
    const all = a.foes.all;
    expect(all.map((x) => [x.kind.id, x.people?.id, x.state, x.fighter.health])).toEqual([
      ['rovare', 'human', 'rest', ROVARE.health],
      ['rovare', 'human', 'rest', ROVARE.health],
      ['rovare', 'troll', 'rest', TROLL.health],
    ]);
    expect(a.apart(all[2]) - Math.hypot(40, 60)).toBeLessThan(1);
    // A group fallen to the last foe and gone from the scene comes back too.
    a.combat.hurt(all[2].id, 1e4, 'player');
    a.run(TROLL.gone + 0.2);
    expect(a.foes.groups).toHaveLength(1);
    a.foes.reset();
    expect(a.foes.all.map((x) => x.people?.id)).toEqual(['human', 'human', 'troll']);
    expect(a.foes.groups.map((g) => g.id)).toEqual([4, 5]);
    a.foes.clear();
    expect(a.foes.all).toHaveLength(0);
    expect([...a.combat.fighters.keys()]).toEqual(['player']);
  });

  it('dismiss a kind of a people: its groups leave, the others stay as they are', () => {
    const { a, f } = fight();
    const troll = a.spawn('rovare', 40, 60, { people: 'troll' }).foes[0];
    const draug = a.spawn('draug', -40, 60, { count: 2 }).foes[0];
    a.run(1);
    const state = f.state;
    a.foes.dismiss('rovare', 'troll');
    expect(troll.removed).toBe(true);
    expect(a.combat.fighters.has(troll.id)).toBe(false);
    expect(a.foes.drain().some((e) => e.type === 'gone' && e.id === troll.id)).toBe(true);
    expect(a.foes.all.map((x) => x.variant)).toEqual(['rovare', 'rovare', 'draug', 'draug']);
    // The människor fight on where they were; the usual people is meant where none is named.
    expect(f.state).toBe(state);
    a.foes.dismiss('rovare');
    expect(a.foes.all.map((x) => x.variant)).toEqual(['draug', 'draug']);
    expect(draug.removed).toBe(false);
    // What was dismissed does not come back with the reset; a fallen group of another kind does.
    a.combat.hurt(a.foes.all[0].id, 1e4, 'player');
    a.combat.hurt(a.foes.all[1].id, 1e4, 'player');
    a.run(FOES.variants.draug.gone + 0.2);
    expect(a.foes.groups).toHaveLength(0);
    a.foes.reset();
    expect(a.foes.all.map((x) => x.variant)).toEqual(['draug', 'draug']);
  });
});

describe('foes: the troll that robs', () => {
  it('has a troll’s body: 0.7 by 2.9 m at its mean stature, and a rövare’s name', () => {
    const a = foesArena();
    a.place(0, -100, 0);
    const troll = peopleById('troll')!;
    for (let k = 0; k < 6; k++) {
      const [f] = a.spawn('rovare', k * 12 - 30, 40, { people: 'troll' }).foes;
      const h = f.appearance!.height;
      expect(h).toBeGreaterThanOrEqual(troll.height.min);
      expect(h).toBeLessThanOrEqual(troll.height.max);
      expect(f.capsule).toEqual(bodyCapsule(f.appearance!, troll));
      expect(f.capsule.radius / f.capsule.height).toBeCloseTo(0.7 / 2.9, 6);
      expect(f.fighter.spec).toMatchObject({ name: 'Rövare', radius: f.capsule.radius, height: h });
      expect(f.controller.tuning.bodyHeight).toBe(h);
      expect(f.controller.tuning.radius).toBe(f.capsule.radius);
    }
    expect(bodyCapsule({ ...a.foes.all[0].appearance!, height: 2.9 }, troll)).toEqual({
      radius: 0.7,
      height: 2.9,
    });
  });

  it('chases at 7.5 m/s and strikes every 5.7 s as hard as its maul after a 0.8 s wind-up, 2.2 m from its target', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const [f] = a.spawn('rovare', 0, 15, { people: 'troll' }).foes;
    let top = 0;
    a.run(32, () => {
      top = Math.max(top, f.speed);
      // The player is kept on its feet to count the blows.
      if (a.player.health < 100) a.player.health = a.player.spec.health;
    });
    expect(top).toBeGreaterThan(7.4);
    expect(top).toBeLessThanOrEqual(7.51);
    const blows = hitsOnPlayer(a);
    expect(blows.length).toBeGreaterThan(3);
    const [least, most] = f.fighter.spec.swing!.damage;
    expect([Math.round(least), Math.round(most)]).toEqual([157, 235]);
    for (const b of blows) {
      expect(b.amount).toBeGreaterThanOrEqual(Math.round(least));
      expect(b.amount).toBeLessThanOrEqual(Math.round(most));
    }
    for (let i = 1; i < blows.length; i++)
      expect(blows[i].time - blows[i - 1].time).toBeCloseTo(5.5 * 1.03, 1);
    const w = a.events.find((e) => e.type === 'windup' && e.id === f.id);
    expect(w && w.type === 'windup' ? w.duration : 0).toBe(0.8);
    const gap = a.combat.distance(f.fighter, a.player);
    expect(TROLL.stand).toBe(2.2);
    expect(Math.abs(gap - TROLL.stand)).toBeLessThan(TROLL.slot.hold + 0.1);
    expect(gap).toBeGreaterThan(1.8);
  });

  it('never flees', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    const [f] = a.spawn('rovare', 0, 12, { people: 'troll' }).foes;
    a.runUntil(8, () => f.state === 'chase');
    a.combat.hurt(f.id, TROLL.health * 0.9, 'player');
    a.run(6);
    expect(f.state).toBe('chase');
    expect(f.fighter.target).toBe('player');
    expect(a.foeEvents.some((e) => e.type === 'state' && e.state === 'flee')).toBe(false);
  });

  it('is slow to turn: 2 rad/s, where a människa turns at 8', () => {
    /** Seconds until a rövare in reach faces a player who has stepped behind it. */
    const turn = (people: string) => {
      const a = foesArena();
      a.place(0, 0, 0);
      const [f] = a.spawn('rovare', 0, 12, { count: 1, people }).foes;
      // In reach, its first blow landed.
      a.runUntil(10, () => hitsOnPlayer(a).length > 0);
      a.run(DT);
      // Behind its back, as far off as it stood in front, and a hand to one side: straight behind,
      // which side a människa goes round by is a toss, and it may turn the other way meanwhile.
      const p = a.at(f);
      const q = a.at();
      a.place(2 * p.x - q.x + 0.1, 2 * p.y - q.y, 180);
      a.run(DT);
      expect(a.combat.offFacing(f.fighter, a.player)).toBeGreaterThan(170 * DEG);
      const windups = a.events.filter((e) => e.type === 'windup' && e.id === f.id).length;
      const t = a.runUntil(5, () => a.combat.offFacing(f.fighter, a.player) < 5 * DEG);
      // No blow begins while the player is out of the arc ahead of it.
      const arc = f.n.swing.arc / 2;
      const blind = (Math.PI - arc) / f.n.turnRate;
      const during = a.events.filter(
        (e) => e.type === 'windup' && e.id === f.id && e.time < a.combat.time - t + blind - 0.05,
      ).length;
      expect(during).toBe(windups);
      return t;
    };
    const troll = turn('troll');
    const human = turn('human');
    expect(troll).toBeGreaterThan(Math.PI / TROLL.turnRate - 0.15);
    expect(troll).toBeLessThan(Math.PI / TROLL.turnRate + 0.15);
    expect(human).toBeLessThan(Math.PI / ROVARE.turnRate + 0.15);
    expect(troll).toBeGreaterThan(2 * human);
  });

  it('strikes one who stands or walks round it on time, one who runs round it four times in five, and seldom one who keeps at its back', () => {
    /** How the player moves, 3 m from the troll's middle: `round` one way, `behind` to its back. */
    type Way = 'stand' | 'walk round' | 'run round' | 'step behind' | 'keep behind';
    const fights = 6;
    /** Six fights of ten swings: the share landed of the blows it has time for, and their harm (points a second). */
    const landed = (way: Way, numbers = FOES, every = TROLL_SWING) => {
      let blows = 0;
      let harm = 0;
      for (let k = 1; k <= fights; k++) {
        const a = foesArena(testLayout(), { attempt: k, numbers });
        a.place(0, 0, 0);
        const [f] = a.spawn('rovare', 0, 12, { count: 1, people: 'troll' }).foes;
        let side = k % 2 === 0 ? 1 : -1;
        const move = () => {
          a.player.health = a.player.spec.health;
          a.stand();
          const p = a.at();
          const q = a.at(f);
          const [e, n] = [q.x - p.x, q.y - p.y];
          a.pc.heading = Math.atan2(e, n);
          const far = Math.hypot(e, n);
          if (way === 'stand' || far > 4.5) return;
          if (way === 'step behind' || way === 'keep behind') {
            // For a second after a blow has landed, or all the time.
            const since = a.combat.time - f.swingUntil;
            if (way === 'step behind' && !(since > 0 && since < 1)) return;
            // Away from the side it turns to.
            let off = Math.atan2(-e, -n) - f.controller.heading;
            off -= 2 * Math.PI * Math.round(off / (2 * Math.PI));
            if (Math.abs(off) > 170 * DEG) return;
            side = off < 0 ? -1 : 1;
          }
          const pull = Math.max(-1, Math.min(1, (far - 3) * 1.5));
          const l = Math.hypot(1, pull);
          a.pc.input.run = way !== 'walk round';
          a.pc.input.sidestep = -side / l;
          a.pc.input.forward = pull / l;
        };
        a.runUntil(8, () => f.state === 'chase' && a.apart(f) < 4.2, move);
        const from = a.combat.time;
        a.run(10 * every, move);
        for (const b of hitsOnPlayer(a))
          if (b.time > from) {
            blows++;
            harm += b.amount;
          }
      }
      return {
        share: blows / (fights * 10),
        harm: +(harm / (fights * 10 * every)).toFixed(1),
      };
    };
    // As it was: 3 rad/s, back round the player to the side it came from, and a blow every 3 s.
    const was = {
      ...FOES,
      variants: {
        ...FOES.variants,
        'rovare.troll': {
          ...TROLL,
          turnRate: 3,
          slot: { ...TROLL.slot, keeps: false },
          blow: { interval: 3, damage: [30, 38] as const },
        },
      },
    } as unknown as typeof FOES;
    const ways: Way[] = ['stand', 'walk round', 'run round', 'step behind', 'keep behind'];
    const table = Object.fromEntries(
      ways.map((w) => [w, { before: landed(w, was, 3), now: landed(w) }]),
    );
    console.table(
      Object.fromEntries(
        ways.map((w) => {
          const { before, now } = table[w];
          return [
            w,
            { before: before.share, harmBefore: before.harm, now: now.share, harmNow: now.harm },
          ];
        }),
      ),
    );
    // To walk round it, or to stop once behind it, gains
    // nothing: it has come round before its next blow is due.
    expect(table.stand.before.share).toBeCloseTo(1, 1);
    expect(table.stand.now.share).toBeCloseTo(1, 1);
    expect(table['walk round'].now.share).toBeGreaterThan(0.95);
    expect(table['step behind'].now.share).toBeGreaterThan(0.95);
    // To run circles round it saves one a blow in five: it meets them on its other side. Only who
    // runs so as to stay at its back is seldom in the arc ahead of it as a swing is due (D-1066).
    for (const w of ways)
      expect(table[w].before.share, w).toBeGreaterThan(w === 'run round' ? 0.7 : 0.95);
    expect(table['run round'].now.share).toBeGreaterThan(0.7);
    expect(table['run round'].now.share).toBeLessThan(0.95);
    expect(table['keep behind'].now.share).toBeLessThan(0.25);
  });
});

describe('foes: the overlays’ seam', () => {
  /** A kind of the test's own over the rövare: it sleeps until struck, is fast, and never flees. */
  const seen: string[] = [];
  const overlay: FoeOverlay = {
    spawned(f, foes) {
      f.own = { woken: false };
      foes.setState(f, 'dormant');
    },
    step(f, dt, foes) {
      if (f.state !== 'dormant') return false;
      foes.halt(f, dt);
      return true;
    },
    struck(f, by, foes) {
      if (f.state !== 'dormant') return false;
      (f.own as { woken: boolean }).woken = true;
      f.pace = 1.2;
      f.fighter.haste = 0.5;
      foes.telegraph(f, 'rise', 1);
      foes.setMood(f, 'rage');
      foes.engage(f, by);
      return true;
    },
    flees: () => false,
    changed(f, from: FoeState) {
      seen.push(`${from}>${f.state}`);
    },
  };

  it('lets a kind add states, answer a blow, set its pace and forbid the flight', () => {
    seen.length = 0;
    const a = foesArena(testLayout(), { overlays: { rovare: overlay } });
    a.place(0, 0, 0);
    const [f] = a.spawn('rovare', 0, 10, { count: 1 }).foes;
    // In sight and in range, yet the base machine never runs for a dormant foe.
    a.run(3);
    expect(f.state).toBe('dormant');
    expect(a.at(f).y).toBeCloseTo(10, 1);
    expect(a.foes.hunting('player')).toBe(0);
    a.strike(f, 5);
    expect(f.own).toEqual({ woken: true });
    expect(f.state).toBe('alert');
    expect(f.mood).toBe('rage');
    expect(a.foes.drain().map((e) => e.type)).toEqual(['telegraph', 'mood', 'state', 'shout']);
    let top = 0;
    a.place(0, -60, 0);
    a.run(4, () => (top = Math.max(top, f.speed)));
    // The pace is over the row's chase, within the body's burst.
    expect(top).toBeGreaterThan(ROVARE.speed.chase * 1.2 - 0.1);
    expect(top).toBeLessThanOrEqual(ROVARE.speed.chase * 1.2 + 0.01);
    a.combat.hurt(f.id, 100, 'player');
    a.run(1);
    expect(f.state).toBe('chase');
    expect(seen).toEqual(['rest>dormant', 'dormant>alert', 'alert>chase']);
  });

  it('lets a kind answer a sighting itself, and begin a fight without the shout', () => {
    let sighted = 0;
    const shy: FoeOverlay = {
      spawned: (f) => void (f.activity = 'patrol'),
      sighted(f, target, foes) {
        sighted++;
        // The first sighting it lets pass; at the second it attacks without a word.
        if (sighted < 2) return true;
        foes.engage(f, target, false);
        return true;
      },
    };
    const a = foesArena(testLayout(), { overlays: { rovare: shy } });
    a.place(0, 0, 0);
    const [f] = a.spawn('rovare', 0, 10, { count: 1 }).foes;
    a.run(0.1);
    expect(sighted).toBe(1);
    expect(f.state).toBe('rest');
    expect(f.fighter.target).toBeNull();
    a.run(0.2);
    expect(sighted).toBe(2);
    expect(f.state).toBe('chase');
    expect(f.fighter.target).toBe('player');
    expect(shouts(a)).toHaveLength(0);
    expect(a.foes.hunting('player')).toBe(1);
  });

  it('runs a kind without an overlay on the base machine, and wants one for a body of its own', () => {
    // Without the shipped overlays, the bärsärk and the draug stand on the present rig as plain
    // fighters with their rows' numbers, and the bjära, whose body is no people's, has no rules.
    const a = foesArena(testLayout(), { overlays: {} });
    a.place(0, -100, 0);
    const home = a.ground.direction(0, 40);
    const [b] = a.foes.spawn('barsark', home, { people: 'human' }).foes;
    expect(b.fighter.spec).toMatchObject({ name: 'Bärsärk', health: FOES.variants.barsark.health });
    const [d] = a.foes.spawn('draug', a.ground.direction(20, 40), { ruin: 12 }).foes;
    expect(d.fighter.spec).toMatchObject({ name: 'Draug', health: FOES.variants.draug.health });
    expect(d.group.ruin).toBe(12);
    expect(d.state).toBe('rest');
    expect(() => a.foes.spawn('bjara', home)).toThrow(/no rules yet/);
    // With them, each kind has its own: the draug lies dormant, and the bjära is there.
    const shipped = foesArena();
    shipped.place(0, -100, 0);
    expect(shipped.spawn('draug', 20, 40).foes[0].state).toBe('dormant');
    expect(shipped.spawn('bjara', 0, 40).foes[0].fighter.spec.name).toBe('Bjära');
    expect(Object.keys(FOE_OVERLAYS).sort()).toEqual([
      'barsark',
      'bjara',
      'draug',
      'galtbarsark',
      'huskarl',
      'ulvhedin',
    ]);
  });
});

describe('foes: beside the wolves, and the save rule', () => {
  it('fight in one combat with a pack, each by its own rules', () => {
    const a = foesArena();
    a.place(0, 0, 0);
    a.spawn('rovare', 0, 13, { count: 2 });
    a.wolves.spawn(a.ground.direction(0, -15), 2);
    a.run(6);
    expect(a.foes.all.every((f) => f.fighting)).toBe(true);
    expect(a.wolves.all.every((w) => w.fighting)).toBe(true);
    const by = new Set(hitsOnPlayer(a).map((b) => b.id.split('-')[0]));
    expect([...by].sort()).toEqual(['foe', 'wolf']);
    // The wolves' rules know nothing of the foes' fighters, nor the foes' of the wolves'.
    expect(a.wolves.find('foe-0-0')).toBeUndefined();
    expect(a.foes.find('wolf-0-0')).toBeUndefined();
  });

  it('count the foes hunting the player, which refuses a save', () => {
    const a = foesArena();
    a.place(0, -40, 0);
    const group = a.spawn('rovare', 0, 14, { count: 2 });
    const state = () => fightState(a.combat, 'player', a.wolves, [a.foes]);
    expect(a.foes.hunting('player')).toBe(0);
    expect(saveRefusal(state())).toBeNull();
    a.place(0, 0, 0);
    a.runUntil(3, () => group.fighting);
    // Shouting and chasing, before any blow: hunted, though not yet in combat by the rules.
    expect(a.foes.hunting('player')).toBe(2);
    expect(state()).toMatchObject({ inCombat: false, hunted: 2 });
    expect(saveRefusal(state())).toBe('You cannot save while foes hunt you');
    expect(a.foes.hunting('someone else')).toBe(0);
    // The dead do not hunt, and a group gone home does not.
    a.combat.hurt(group.foes[0].id, 1e4, 'player');
    a.run(0.1);
    expect(a.foes.hunting('player')).toBe(1);
    a.combat.hurt('player', 1e4);
    a.run(0.1);
    expect(a.foes.hunting('player')).toBe(0);
  });
});

describe('foes: determinism and the fights', () => {
  const trace = (attempt: number, seed = 1983) => {
    const a = foesArena(testLayout(), { seed, attempt });
    a.place(0, 0, 0);
    a.spawn('rovare', 0, 12, { count: 3 });
    a.spawn('rovare', 8, 14, { people: 'troll' });
    a.run(30, fightBack(a));
    return JSON.stringify({
      events: a.events,
      foes: a.foeEvents,
      at: a.foes.all.map((f) => [a.at(f), f.state, f.fighter.health, f.appearance]),
    });
  };

  it('replay a fight from its seed and attempt', () => {
    const one = trace(1);
    expect(trace(1)).toBe(one);
    expect(trace(2)).not.toBe(one);
    expect(trace(1, 7)).not.toBe(one);
  });

  it('replay a fight of every kind from its seed and attempt', () => {
    const mixed = (attempt: number) => {
      const a = foesArena(testLayout(), { attempt });
      a.foes.night = true;
      a.place(0, 0, 0);
      a.spawn('barsark', 0, 12, { people: 'human', count: 2 });
      a.spawn('draug', 10, 10, { count: 2, ruin: 12 });
      a.spawn('bjara', -8, 6);
      a.run(40, fightBack(a, { pursue: true }));
      return JSON.stringify({
        events: a.events,
        foes: a.foeEvents,
        at: a.foes.all.map((f) => [a.at(f), f.state, f.mood, f.fighter.health]),
      });
    };
    const one = mixed(1);
    expect(mixed(1)).toBe(one);
    expect(mixed(2)).not.toBe(one);
    // Each kind's own rules had their say in it.
    expect(one).toContain('"what":"rouse"');
    expect(one).toContain('"what":"rise"');
    expect(one).toContain('"state":"flee","from":"rest"');
  });

  it('draw each group and foe from its own stream', () => {
    // A group spawned before another does not change the other's looks or moves.
    const looks = (first: boolean) => {
      const a = foesArena();
      a.place(0, -100, 0);
      if (!first) a.spawn('rovare', 50, 40, { people: 'troll' });
      const g = a.spawn('rovare', 0, 40, { count: 2 });
      return g.foes.map((f) => f.appearance);
    };
    expect(looks(true)).not.toEqual(looks(false));
    const again = () => {
      const a = foesArena();
      a.place(0, -100, 0);
      const g = a.spawn('rovare', 0, 40, { count: 3 });
      a.run(20);
      return g.foes.map((f) => [f.appearance, a.at(f)]);
    };
    const three = again();
    expect(again()).toEqual(three);
    // The first two of three are the two of a group of two: a foe's stream is its own.
    const a = foesArena();
    a.place(0, -100, 0);
    const two = a.spawn('rovare', 0, 40, { count: 2 }).foes.map((f) => f.appearance);
    expect(two).toEqual(three.slice(0, 2).map((x) => x[0]));
  });

  it('make one rövare or troll of level 20 an easy fight for one of 30, and three a costly one', () => {
    const rows: Record<string, unknown> = {};
    const fights = (
      label: string,
      spawn: Parameters<typeof scriptedFight>[1],
      opts: Parameters<typeof scriptedFight>[4] = {},
    ) => {
      const all = Array.from({ length: 20 }, (_, k) =>
        scriptedFight('rovare', { level: 20, ...spawn }, 1983, k + 1, { pursue: true, ...opts }),
      );
      const mean = (pick: (r: (typeof all)[number]) => number) =>
        Math.round((all.reduce((s, r) => s + pick(r), 0) / all.length) * 10) / 10;
      const row = {
        won: all.filter((r) => r.won).length,
        of: all.length,
        time: mean((r) => r.time),
        health: mean((r) => r.health),
        lowest: Math.min(...all.map((r) => r.lowest)),
        blows: mean((r) => r.blows),
        killed: mean((r) => r.killed),
        fled: mean((r) => r.fled),
      };
      rows[label] = row;
      return row;
    };
    const one = fights('one rövare', { count: 1 });
    const two = fights('two rövare', { count: 2 });
    const three = fights('three rövare', { count: 3 });
    const troll = fights('a troll', { people: 'troll' });
    console.table(rows);
    expect(one.won).toBe(one.of);
    expect(one.killed).toBe(1);
    expect(one.health).toBeGreaterThan(450);
    // Each one more costs the player more of its health; three take over half of it.
    expect(two.won).toBeGreaterThanOrEqual(two.of - 2);
    expect(two.health).toBeLessThan(one.health - 60);
    expect(three.health).toBeLessThan(two.health - 60);
    expect(three.lowest).toBeLessThan(300);
    // A troll of the same level is a rövare with more strength and health, and no more (D-1216).
    expect(troll.won).toBe(troll.of);
    expect(troll.health).toBeLessThan(one.health - 30);
    expect(troll.health).toBeGreaterThan(two.health);
  });
});

describe('foes: the dozen on the proving ground', () => {
  it('stand at their spots on open, dry, level ground, each kind as it rests', () => {
    const a = foesArena(PROVING_LAYOUT, { obstacles: true });
    const s0 = PROVING_LAYOUT.spawn;
    a.place(s0.x, s0.y, 0);
    for (const s of PROVING_DOZEN) {
      const home = a.ground.direction(s.x, s.y);
      if (foeKind(s.kind).body === 'wolf') {
        // The jättevarg's pack is the wolves' to spawn: its vargar, and the leader above them.
        a.wolves.spawn(home, s.pack ?? 0, { leader: true });
        continue;
      }
      const group = a.spawn(s.kind, s.x, s.y, { count: s.count, people: s.people, ruin: s.ruin });
      expect(group.foes).toHaveLength(s.count);
      // The ground the group roams: level with the patch, no water, within its home's radius.
      const r = group.foes[0].n.group.home;
      for (let dx = -r; dx <= r; dx += 2)
        for (let dy = -r; dy <= r; dy += 2) {
          if (Math.hypot(dx, dy) > r) continue;
          expect(Math.abs(a.ground.groundAt(s.x + dx, s.y + dy) ?? NaN)).toBeLessThan(0.3);
          expect(a.ground.waterLevel(a.ground.direction(s.x + dx, s.y + dy))).toBeNull();
        }
    }
    expect(a.foes.all.length + a.wolves.all.length).toBe(provingFoeCount());
    expect(provingFoeCount()).toBe(12);
    // Nobody sees the player at the patch's spawn, by day or after sunset.
    a.run(4);
    a.foes.night = a.wolves.night = true;
    a.run(4);
    expect(a.foes.hunting('player') + a.wolves.all.filter((w) => w.fighting).length).toBe(0);
    const resting = Object.fromEntries(
      a.foes.groups.map((g) => [g.foes[0].variant, g.foes[0].state]),
    );
    expect(resting).toEqual({
      barsark: 'rest',
      draug: 'dormant',
      rovare: 'rest',
      'rovare.troll': 'rest',
      bjara: 'rest',
    });
    // Each stands on the ground, by its home, clear of what stands there.
    for (const f of a.foes.all) {
      expect(Math.abs(a.feetOver(f))).toBeLessThan(0.3);
      expect(a.foes.flat(f, f.group.home)).toBeLessThanOrEqual(f.n.group.home + 0.1);
    }
  });
});

describe('foes: cost', () => {
  it("run the mixed dozen's rules and movement within the wolves' budget", () => {
    const a = foesArena();
    // After sunset, so the draugar walk; every group within its sight of the player.
    a.foes.night = a.wolves.night = true;
    a.place(0, 0, 0);
    const round = [
      [0, 14],
      [12, -7],
      [-12, -7],
      [13, 9],
      [-13, 9],
      [0, -9],
    ];
    PROVING_DOZEN.forEach((s, i) => {
      const [x, y] = round[i];
      // The jättevarg's pack is the wolves' to spawn: three vargar under their leader.
      if (foeKind(s.kind).body === 'wolf')
        a.wolves.spawn(a.ground.direction(x, y), s.pack ?? 0, { leader: true });
      else a.spawn(s.kind, x, y, { count: s.count, people: s.people, ruin: s.ruin });
    });
    expect(a.foes.all.length + a.wolves.all.length).toBe(12);
    // Heavy blows that land in the same step are together over its 200.
    const keepUp = () => {
      a.player.health = 1e6;
    };
    // Warm up into the fight: the howl, the shouts and the draugar's rise; the player stands
    // and does not fight back.
    a.run(3, keepUp);
    const bjara = a.foes.all.find((f: Foe) => f.kind.id === 'bjara')!;
    // The bjära has run; a blow that leaves it standing corners it, so its bite is in the count.
    expect(bjara.state).not.toBe('rest');
    a.strike(bjara, 5);
    const engaged = () =>
      a.wolves.all.filter((w) => w.fighting).length +
      a.foes.all.filter((f: Foe) => f.fighting).length;
    expect(engaged()).toBe(12);
    const frames = 600;
    const t0 = performance.now();
    for (let k = 0; k < frames; k++) {
      // A 60 Hz frame: the rules' step, the wolves' and the foes', as the page runs them.
      a.combat.step(1 / 60);
      const ev = a.combat.drain();
      a.wolves.observe(ev);
      a.wolves.step(1 / 60);
      a.wolves.drain();
      a.foes.observe(ev);
      a.foes.step(1 / 60);
      for (const e of a.foes.drain()) a.foeEvents.push(e);
      keepUp();
    }
    const ms = (performance.now() - t0) / frames;
    // The ten seconds held every kind's own rules: a rage, the draugar afoot, the bjära's bite
    // and its flight after it; and the eleven that fight to the end were at it throughout.
    const moods = a.foeEvents.flatMap((e) => (e.type === 'mood' ? [e.mood] : []));
    expect(moods).toContain('rage');
    const states = a.foeEvents.flatMap((e) => (e.type === 'state' ? [e.state] : []));
    expect(states).toEqual(expect.arrayContaining(['rise', 'cornered', 'flee']));
    expect(engaged()).toBeGreaterThanOrEqual(11);
    console.info(
      `the mixed dozen (a jättevarg over three vargar, two bärsärkar, two draugar, two rövare, a troll, a bjära): ` +
        `${ms.toFixed(3)} ms a frame (Node, this machine's CPU)`,
    );
    expect(ms).toBeLessThan(4);
  });

  it("run twelve rövare's rules and movement within the wolves' budget", () => {
    const a = foesArena();
    a.place(0, 0, 0);
    // Nine människor in threes and three trolls, all in the chase.
    for (const [x, y] of [
      [0, 12],
      [10, -6],
      [-10, -6],
    ])
      a.spawn('rovare', x, y, { count: 3 });
    for (const [x, y] of [
      [12, 8],
      [-12, 8],
      [0, -14],
    ])
      a.spawn('rovare', x, y, { people: 'troll' });
    // Heavy blows that land in the same step are together over its 200.
    const keepUp = () => {
      a.player.health = 1e6;
    };
    // Warm up into the chase; the player stands and does not fight back.
    a.run(2, keepUp);
    expect(a.foes.all.filter((f: Foe) => f.fighting)).toHaveLength(12);
    const frames = 600;
    const t0 = performance.now();
    for (let k = 0; k < frames; k++) {
      // A 60 Hz frame: the rules' step, the wolves' (none here) and the foes', as the page runs them.
      a.combat.step(1 / 60);
      const ev = a.combat.drain();
      a.wolves.observe(ev);
      a.wolves.step(1 / 60);
      a.wolves.drain();
      a.foes.observe(ev);
      a.foes.step(1 / 60);
      a.foes.drain();
      keepUp();
    }
    const ms = (performance.now() - t0) / frames;
    expect(a.foes.all.filter((f: Foe) => f.fighting)).toHaveLength(12);
    console.info(`twelve rövare: ${ms.toFixed(3)} ms a frame (Node, this machine's CPU)`);
    expect(ms).toBeLessThan(4);
  });
});
