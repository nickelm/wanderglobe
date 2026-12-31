/**
 * The slice's combat rules (WP-2.126, P-048 section 5, D-707, D-710, D-716) on the proving
 * ground's dummies: Tab's order and cone, a click and Escape, the facing and reach refusals with
 * their reasons, the auto-attack's timer, the global cooldown and vigor, each ability, health
 * back out of combat, death and rising again, a blow that lands wherever its target goes, the rolls'
 * determinism for a seed and attempt, a fighter's own multipliers on its blows (WP-2.161), and
 * the time to kill a dummy per mix of abilities.
 */
import { describe, expect, it } from 'vitest';
import { Combat, playerSwing } from '../src/game/combat';
import type { AbilityId, CombatEvent } from '../src/game/combat';
import { addProvingDummies, parseLayout, PROVING_LAYOUT, ProvingGround } from '../src/game/proving';

const DT = 1 / 120;
const DEG = Math.PI / 180;
const ground = new ProvingGround();
const SEED = 1983;

/** A fight on the proving ground: the player and the layout's three dummies. */
function arena(attempt = 1) {
  const combat = new Combat({ seed: SEED, attempt });
  combat.add(combat.playerSpec());
  const dummies = addProvingDummies(ground, combat);
  /** Puts the player's feet at local (x, y) on the ground, facing `deg` from north. */
  const place = (x: number, y: number, deg: number) =>
    combat.pose('player', ground.point(x, y, ground.groundAt(x, y) ?? 0), deg * DEG);
  const events: CombatEvent[] = [];
  /** Runs the clock for `seconds`, calling `each` before every step. */
  const run = (seconds: number, each?: () => void) => {
    for (let k = 0; k < Math.round(seconds / DT); k++) {
      each?.();
      combat.step(DT);
      events.push(...combat.drain());
    }
  };
  const take = () => {
    events.push(...combat.drain());
    return events;
  };
  return { combat, dummies, place, run, events, take, player: combat.get('player') };
}

const STRAW = 'dummy-0'; // (-8, -26)
const TIMBER = 'dummy-1'; // (0, -30)
const SPARRING = 'dummy-2'; // (9, -34), strikes back

/** Within reach, north of the straw dummy, facing it. */
const NEAR_STRAW = [-8, -23.5, 180] as const;

const refusals = (events: CombatEvent[]) =>
  events.filter((e): e is Extract<CombatEvent, { type: 'refused' }> => e.type === 'refused');

describe('combat: targets', () => {
  it('Tabs through the hostiles ahead nearest first, wraps, and refuses when none is ahead', () => {
    const a = arena();
    a.place(0, -14, 180);
    const order: (string | null)[] = [];
    for (let k = 0; k < 4; k++) {
      expect(a.combat.tab('player')).toBe(true);
      order.push(a.player.target);
    }
    expect(order).toEqual([STRAW, TIMBER, SPARRING, STRAW]);
    // Facing away from all three: nothing in the cone.
    a.place(0, -14, 0);
    expect(a.combat.tab('player')).toBe(false);
    const r = refusals(a.take()).at(-1)!;
    expect(r).toMatchObject({ action: 'tab', reason: 'noTargetAhead', text: 'No enemy ahead' });
    // The target is kept.
    expect(a.player.target).toBe(STRAW);
  });

  it('keeps to a 90° cone and 40 m, and skips the fallen and the unseen', () => {
    const a = arena();
    const timber = a.combat.get(TIMBER);
    // From 10 m north of the timber dummy: just inside and just outside the cone's 45° edge.
    a.place(0, -20, 180 - 44);
    expect(a.combat.tabOrder(a.player).map((f) => f.id)).toContain(TIMBER);
    a.place(0, -20, 180 - 46);
    expect(a.combat.tabOrder(a.player).map((f) => f.id)).not.toContain(TIMBER);
    // 40 m between the bodies' surfaces: 40.7 m between the centers reaches, 40.8 does not.
    a.place(0, -30 + 40.69, 180);
    expect(a.combat.tabOrder(a.player).map((f) => f.id)).toContain(TIMBER);
    a.place(0, -30 + 40.8, 180);
    expect(a.combat.tabOrder(a.player).map((f) => f.id)).not.toContain(TIMBER);
    // The fallen and the unseen are skipped.
    a.place(0, -14, 180);
    a.combat.hurt(STRAW, 1000);
    a.combat.sight = (_, to) => to !== timber;
    expect(a.combat.tabOrder(a.player).map((f) => f.id)).toEqual([SPARRING]);
  });

  it('selects with a click wherever the target stands, clears with Escape, drops the unseen after 5 s', () => {
    const a = arena();
    a.place(0, -14, 0); // facing away
    expect(a.combat.select('player', SPARRING)).toBe(true);
    expect(a.player.target).toBe(SPARRING);
    a.combat.clear('player');
    expect(a.player.target).toBe(null);
    a.combat.select('player', TIMBER);
    const timber = a.combat.get(TIMBER);
    a.combat.sight = (_, to) => to !== timber;
    a.run(4.9);
    expect(a.player.target).toBe(TIMBER);
    a.run(0.2);
    expect(a.player.target).toBe(null);
    const how = a
      .take()
      .filter((e) => e.type === 'target')
      .map((e) => (e as { how: string }).how);
    expect(how).toEqual(['click', 'clear', 'click', 'lost']);
  });
});

describe('combat: facing and reach', () => {
  it('refuses out of reach and with the target behind, and says why', () => {
    const a = arena();
    a.combat.select('player', STRAW);
    // 10 m between the centers: 9.3 m between the surfaces, over the 3.5 m reach.
    a.place(-8, -16, 180);
    expect(a.combat.use('player', 'strike')).toBe(false);
    let r = refusals(a.take()).at(-1)!;
    expect(r).toMatchObject({ action: 'strike', reason: 'range', text: 'Out of reach (9.3 m)' });
    // Reach is 3.5 m between the surfaces: 4.19 m between the centers is in, 4.21 m is out.
    a.place(-8, -26 + 4.19, 180);
    expect(a.combat.check('player', 'strike')).toBe(null);
    a.place(-8, -26 + 4.21, 180);
    expect(a.combat.check('player', 'strike')?.reason).toBe('range');
    // The front 180°: 89° off is in front, 91° is not.
    a.place(...NEAR_STRAW);
    a.place(-8, -23.5, 180 + 89);
    expect(a.combat.check('player', 'strike')).toBe(null);
    a.place(-8, -23.5, 180 + 91);
    expect(a.combat.use('player', 'hamstring')).toBe(false);
    r = refusals(a.take()).at(-1)!;
    expect(r).toMatchObject({
      action: 'hamstring',
      reason: 'facing',
      text: 'The target must be in front of you',
    });
    // No target, and a target that is down.
    a.combat.clear('player');
    expect(a.combat.check('player', 'strike')).toEqual({ reason: 'noTarget' });
    a.combat.select('player', STRAW);
    a.combat.hurt(STRAW, 1000);
    expect(a.combat.check('player', 'strike')).toEqual({ reason: 'targetDead' });
    // Second wind needs no target.
    expect(a.combat.check('player', 'secondWind')).toBe(null);
  });

  it('holds the auto-attack while out of reach or facing away, and says what it waits for', () => {
    const a = arena();
    a.combat.select('player', STRAW);
    a.place(-8, -16, 180);
    expect(a.combat.swingState('player')).toBe('range');
    a.run(3);
    expect(a.take().some((e) => e.type === 'windup')).toBe(false);
    a.place(-8, -23.5, 0);
    expect(a.combat.swingState('player')).toBe('facing');
    a.place(...NEAR_STRAW);
    expect(a.combat.swingState('player')).toBe('swinging');
    // The timer ran on while it waited: the first swing starts at once.
    const t0 = a.combat.time;
    a.run(DT);
    const w = a.take().find((e) => e.type === 'windup')!;
    expect(w.time - t0).toBeLessThanOrEqual(DT + 1e-9);
  });
});

describe('combat: timers and vigor', () => {
  it('swings every 3.53 s, each blow landing 0.35 s after its wind-up, for 97 within a sixth', () => {
    // The timer is ready from the start: the first wind-up comes with the first step.
    const a = arena();
    a.place(...NEAR_STRAW);
    a.combat.get(STRAW).health = 1e6; // it stands through the test
    a.combat.select('player', STRAW);
    a.run(10.7);
    const ev = a.take();
    const winds = ev.filter((e) => e.type === 'windup' && e.ability === 'auto');
    const hits = ev.filter(
      (e): e is Extract<CombatEvent, { type: 'hit' }> => e.type === 'hit' && e.ability === 'auto',
    );
    expect(winds.map((e) => +e.time.toFixed(3))).toEqual([0.008, 3.533, 7.058, 10.592]);
    expect(hits.map((e) => +e.time.toFixed(3))).toEqual([0.358, 3.883, 7.408]);
    for (const h of hits) {
      expect(h.amount).toBeGreaterThanOrEqual(81);
      expect(h.amount).toBeLessThanOrEqual(113);
    }
  });

  it('swings another weapon from the next blow on, and none is won or lost by the change', () => {
    const maul = playerSwing(['maul'], 'human');
    const dagger = playerSwing(['dagger'], 'human');
    // Back and forth between the two at every moment there is, against the one or the other alone.
    const fight = (swap: number) => {
      const a = arena();
      a.combat.get(STRAW).spec.rise = 0.01;
      a.place(...NEAR_STRAW);
      a.combat.select('player', STRAW);
      let [k, held] = [0, maul];
      a.combat.wield('player', held);
      a.run(120, () => {
        if (swap > 0 && ++k % swap === 0) {
          a.combat.wield('player', (held = held === maul ? dagger : maul));
        }
      });
      return a.events.filter((e) => e.type === 'hit' && e.id === 'player');
    };
    const mean = (s: typeof maul) => (s.damage[0] + s.damage[1]) / 2;
    const worth = (hits: CombatEvent[]) =>
      hits.reduce((n, e) => n + (e.type === 'hit' ? e.amount : 0), 0) / 120;
    for (const swap of [1, 7, 42, 200, 431]) {
      const w = worth(fight(swap));
      const [least, most] = [dagger, maul].map((s) => mean(s) / s.interval).sort((x, y) => x - y);
      expect(w, `every ${swap} steps`).toBeGreaterThan(0.9 * least);
      expect(w, `every ${swap} steps`).toBeLessThan(1.08 * most);
    }
    // In the middle of a blow: it lands as it was struck, and its own time is waited out.
    const a = arena();
    a.place(...NEAR_STRAW);
    a.combat.get(STRAW).health = 1e6;
    a.combat.wield('player', maul);
    a.combat.select('player', STRAW);
    a.run(0.1);
    a.combat.wield('player', dagger);
    expect(a.combat.swingShare('player')).toBeCloseTo((0.1 - DT) / maul.interval, 2);
    a.run(maul.interval + dagger.interval + 0.5);
    const hits = a.events.filter((e) => e.type === 'hit');
    expect(hits).toHaveLength(3);
    const [first, second, third] = hits;
    expect(first.type === 'hit' && first.amount).toBeGreaterThanOrEqual(Math.round(maul.damage[0]));
    expect(second.type === 'hit' && second.amount).toBeLessThanOrEqual(
      Math.round(dagger.damage[1]),
    );
    expect(second.time - first.time).toBeCloseTo(maul.interval, 1);
    expect(third.time - second.time).toBeCloseTo(dagger.interval, 1);
  });

  it('tells how far it is to the next swing', () => {
    const a = arena();
    // Nothing struck yet: the first may come at once.
    expect(a.combat.swingShare('player')).toBe(1);
    a.place(...NEAR_STRAW);
    a.combat.select('player', STRAW);
    const seen: number[] = [];
    a.run(3.4, () => seen.push(a.combat.swingShare('player')));
    // From empty, at an even pace, to full.
    expect(seen[1]).toBeLessThan(0.01);
    seen.slice(2).forEach((x, i) => expect(x).toBeGreaterThan(seen[i + 1]));
    expect(seen.at(-1)).toBeCloseTo(3.4 / 3.528, 1);
    // Out of reach the time runs on, and it waits there full.
    a.place(0, 0, 180);
    a.run(1);
    expect(a.combat.swingShare('player')).toBe(1);
  });

  it('starts the 1.5 s global cooldown with every ability', () => {
    const a = arena();
    a.place(...NEAR_STRAW);
    a.combat.select('player', STRAW);
    expect(a.combat.use('player', 'strike')).toBe(true);
    for (const ab of ['strike', 'hamstring', 'secondWind'] as AbilityId[]) {
      expect(a.combat.use('player', ab)).toBe(false);
      expect(refusals(a.take()).at(-1)).toMatchObject({
        reason: 'globalCooldown',
        text: 'Not ready yet (1.5 s)',
      });
    }
    a.run(1.49);
    expect(a.combat.check('player', 'hamstring')?.reason).toBe('globalCooldown');
    a.run(0.02);
    expect(a.combat.use('player', 'hamstring')).toBe(true);
  });

  it('spends vigor, refuses without enough, and earns 10 a second back up to 100', () => {
    const a = arena();
    a.place(...NEAR_STRAW);
    a.combat.get(STRAW).health = 1e6; // it stands through the test
    a.combat.select('player', STRAW);
    expect(a.player.vigor).toBe(100);
    a.combat.use('player', 'strike');
    expect(a.player.vigor).toBe(65);
    a.run(1.5);
    expect(a.player.vigor).toBeCloseTo(80, 6);
    a.combat.use('player', 'strike');
    a.player.vigor = 30;
    a.run(1.5);
    a.player.vigor = 30;
    expect(a.combat.use('player', 'strike')).toBe(false);
    expect(refusals(a.take()).at(-1)).toMatchObject({
      reason: 'vigor',
      text: 'Not enough endurance (needs 35)',
    });
    expect(a.combat.check('player', 'hamstring')).toBe(null);
    a.run(0.5);
    expect(a.combat.check('player', 'strike')).toBe(null);
    a.run(20);
    expect(a.player.vigor).toBe(100);
  });
});

describe('combat: abilities', () => {
  it('Strike deals 105 within a sixth after its wind-up', () => {
    const a = arena();
    a.place(...NEAR_STRAW);
    a.combat.select('player', STRAW);
    a.combat.use('player', 'strike');
    a.run(0.31);
    const ev = a.take();
    expect(ev.find((e) => e.type === 'windup' && e.ability === 'strike')).toMatchObject({
      duration: 0.3,
    });
    const hit = ev.find(
      (e): e is Extract<CombatEvent, { type: 'hit' }> => e.type === 'hit' && e.ability === 'strike',
    )!;
    expect(hit.time).toBeCloseTo(0.3, 2);
    expect(hit.amount).toBeGreaterThanOrEqual(Math.round((1.6 * 66 * 5) / 6));
    expect(hit.amount).toBeLessThanOrEqual(Math.round((1.6 * 66 * 7) / 6));
  });

  it('Hamstring cut deals nothing and slows the target by half for 8 s', () => {
    const a = arena();
    a.place(...NEAR_STRAW);
    a.combat.select('player', STRAW);
    a.combat.clear('player'); // no auto-attack in the way
    a.combat.select('player', STRAW);
    const straw = a.combat.get(STRAW);
    expect(a.combat.use('player', 'hamstring')).toBe(true);
    a.combat.clear('player');
    a.run(0.3);
    expect(straw.speedFactor(a.combat.time)).toBe(0.5);
    expect(a.take().find((e) => e.type === 'slow')).toMatchObject({
      target: STRAW,
      factor: 0.5,
      duration: 8,
    });
    expect(straw.health).toBe(210);
    a.run(7.9);
    expect(straw.speedFactor(a.combat.time)).toBe(0.5);
    a.run(0.1);
    expect(straw.speedFactor(a.combat.time)).toBe(1);
    expect(a.take().some((e) => e.type === 'slowEnd')).toBe(true);
  });

  it('Second wind gives back 30% of the health over 6 s and waits 45 s', () => {
    const a = arena();
    a.combat.hurt('player', 300);
    expect(a.combat.use('player', 'secondWind')).toBe(true);
    a.run(6.01);
    const heals = a.take().filter((e) => e.type === 'heal');
    expect(heals.length).toBe(6);
    expect(heals.reduce((s, e) => s + (e as { amount: number }).amount, 0)).toBeCloseTo(180, 6);
    // The heal, and a few hundredths of the regeneration that starts 6 s after the damage.
    expect(a.player.health).toBeCloseTo(480, -0.5);
    expect(a.combat.use('player', 'secondWind')).toBe(false);
    expect(refusals(a.take()).at(-1)).toMatchObject({
      reason: 'cooldown',
      text: 'Second wind is not ready (39 s)',
    });
    a.run(38.97);
    expect(a.combat.check('player', 'secondWind')?.reason).toBe('cooldown');
    a.run(0.04);
    expect(a.combat.check('player', 'secondWind')).toBe(null);
  });
});

describe('combat: health and death', () => {
  it('regenerates 2% a second once 6 s have passed without damage', () => {
    const a = arena();
    a.combat.hurt('player', 300);
    a.run(1);
    expect(a.player.inCombat).toBe(true);
    a.run(4.99);
    expect(a.player.health).toBe(300);
    a.run(10.01);
    expect(a.player.inCombat).toBe(false);
    expect(a.player.health).toBeCloseTo(420, -0.5);
    a.run(60);
    expect(a.player.health).toBe(600);
    const flags = a.take().filter((e) => e.type === 'combat');
    expect(flags.map((e) => (e as { on: boolean }).on)).toEqual([true, false]);
  });

  it('a hard landing costs a share of the health, is no fight, and can be the end', () => {
    const a = arena();
    a.place(0, 40, 0);
    expect(a.combat.fall('player', 0)).toBe(0);
    expect(a.combat.fall('player', 0.25)).toBe(Math.round(0.25 * a.player.spec.health));
    const [fell] = a.take();
    expect(fell).toMatchObject({ type: 'fall', id: 'player', health: a.player.health });
    a.run(0.1);
    expect(a.player.inCombat).toBe(false);
    expect(a.combat.fall('player', 1)).toBe(a.player.spec.health);
    expect(a.player.dead).toBe(true);
    expect(a.take().map((e) => e.type)).toEqual(['fall', 'fall', 'death']);
    // Nothing more to lose.
    expect(a.combat.fall('player', 1)).toBe(0);
  });

  it('pauses regeneration while the player keeps hitting', () => {
    const a = arena();
    a.place(...NEAR_STRAW);
    a.combat.hurt('player', 150);
    a.combat.select('player', TIMBER); // out of reach: no blows
    a.run(8);
    expect(a.player.health).toBeGreaterThan(450);
    a.combat.hurt('player', 150);
    a.combat.select('player', STRAW); // in reach: a blow every 3.5 s
    a.run(8);
    expect(a.player.health).toBeLessThan(a.player.spec.health);
    expect(a.player.inCombat).toBe(true);
  });

  it('falls at zero health, refuses everything while down, and stands again when revived', () => {
    const a = arena();
    a.place(...NEAR_STRAW);
    a.combat.select('player', STRAW);
    a.combat.hurt('player', 750);
    expect(a.player.dead).toBe(true);
    expect(a.player.health).toBe(0);
    expect(a.player.target).toBe(null);
    expect(a.combat.use('player', 'secondWind')).toBe(false);
    expect(a.combat.tab('player')).toBe(false);
    expect(refusals(a.take()).map((r) => r.text)).toEqual(['You have fallen', 'You have fallen']);
    a.run(30);
    expect(a.player.health).toBe(0);
    a.combat.revive('player');
    expect(a.player).toMatchObject({ dead: false, health: 600, vigor: 100 });
  });

  it('takes no blow begun before it stood up anew, wherever it stands then, and strikes none', () => {
    const a = arena();
    a.place(9, -31.5, 180);
    a.combat.select('player', SPARRING);
    // Struck, the dummy bites back; the player's next blow is on its way too.
    a.run(0.5);
    expect(a.combat.use('player', 'strike')).toBe(true);
    a.run(0.05);
    const coming = a.take().filter((e) => e.type === 'windup' && e.time > 0.3);
    expect(new Set(coming.map((e) => e.id))).toEqual(new Set([SPARRING, 'player']));
    const health = a.combat.get(SPARRING).health;
    a.events.length = 0;
    // The page's reset (R) and a load: up at the start, without a target.
    a.combat.revive('player');
    a.combat.clear('player');
    a.place(0, 30, 0);
    const broken = a.take().filter((e) => e.type === 'miss');
    expect(broken.map((e) => (e.type === 'miss' ? [e.id, e.reason] : []))).toEqual([
      ['player', 'interrupted'],
      [SPARRING, 'interrupted'],
    ]);
    a.events.length = 0;
    a.run(3);
    expect(a.take().filter((e) => e.type === 'hit' || e.type === 'windup')).toEqual([]);
    expect(a.player).toMatchObject({ health: 600, inCombat: false });
    expect(a.combat.get(SPARRING).health).toBe(health);
  });

  it('the sparring dummy bites back until the player falls', () => {
    const a = arena();
    a.place(9, -31.5, 180);
    a.combat.select('player', SPARRING);
    a.run(0.5);
    // Struck, it takes the player as its target; the player then stops attacking.
    expect(a.combat.get(SPARRING).target).toBe('player');
    a.combat.clear('player');
    a.run(60);
    const ev = a.take();
    const bites = ev.filter(
      (e): e is Extract<CombatEvent, { type: 'hit' }> => e.type === 'hit' && e.id === SPARRING,
    );
    for (const b of bites) expect(b.amount >= 27 && b.amount <= 39).toBe(true);
    const winds = ev.filter((e) => e.type === 'windup' && e.id === SPARRING);
    expect(winds[1].time - winds[0].time).toBeCloseTo(1.8, 6);
    expect(winds.at(-1)!.time - winds[0].time).toBeCloseTo(1.8 * (winds.length - 1), 6);
    expect(winds[0]).toMatchObject({ duration: 0.5 });
    const death = ev.find((e) => e.type === 'death' && e.id === 'player');
    expect(death).toMatchObject({ by: SPARRING });
    expect(a.player.dead).toBe(true);
    // It lets the fallen player go.
    expect(a.combat.get(SPARRING).target).toBe(null);
  });

  it('a dummy falls at zero and stands again 5 s later at full health', () => {
    const a = arena();
    a.combat.hurt(STRAW, 210);
    const straw = a.combat.get(STRAW);
    expect(straw.dead).toBe(true);
    a.run(4.99);
    expect(straw.dead).toBe(true);
    a.run(0.02);
    expect(straw).toMatchObject({ dead: false, health: 210 });
    expect(a.take().map((e) => e.type)).toEqual(['death', 'revive']);
  });
});

describe('combat: wind-ups and rolls', () => {
  /** Runs the player straight away, north, from (x, y) at 9 m/s, and says where it is. */
  const runs = (a: ReturnType<typeof arena>, x: number, y: number) => {
    const from = a.combat.time;
    return () => a.place(x, y + 9 * (a.combat.time - from), 0);
  };

  it('lands a blow once begun, wherever its target has gone meanwhile (D-1066)', () => {
    // The player's Strike, begun in reach; the player turns its back and runs from it.
    const a = arena();
    a.place(...NEAR_STRAW);
    a.combat.select('player', STRAW);
    a.combat.use('player', 'strike');
    a.run(0.4, runs(a, -8, -23.5));
    const ev = a.take();
    expect(ev.filter((e) => e.type === 'hit')).toMatchObject([
      { id: 'player', target: STRAW, ability: 'strike' },
    ]);
    expect(ev.some((e) => e.type === 'miss')).toBe(false);
    // The auto-attack does not start out of reach.
    expect(ev.filter((e) => e.type === 'windup')).toHaveLength(1);
    expect(a.combat.get(STRAW).health).toBeLessThan(210);
  });

  it('lands the sparring dummy’s blow on a player who runs from it, and begins none out of reach', () => {
    const a = arena();
    a.place(9, -31.5, 180);
    a.combat.select('player', SPARRING);
    const of = (type: 'windup' | 'hit') =>
      a.events.filter((e) => e.type === type && e.id === SPARRING);
    for (let k = 0; k < 1200 && !of('windup').length; k++) a.run(DT);
    expect(of('windup')).toHaveLength(1);
    // It cannot follow: 1.5 m or so between them, and 4.5 m run in its half second.
    let far = 0;
    const run = runs(a, 9, -31.5);
    a.run(3, () => {
      if (!of('hit').length) far = a.combat.distance(a.combat.get(SPARRING), a.player);
      run();
    });
    expect(of('hit')).toHaveLength(1);
    expect(far).toBeGreaterThan(5);
    expect(far).toBeLessThan(a.combat.n.melee.reach + 4.5);
    // Far off by the time the next is due, the player is not struck.
    expect(of('windup')).toHaveLength(1);
    expect(a.events.some((e) => e.type === 'miss')).toBe(false);
  });

  it('replays the same fight for the same seed and attempt, and rolls anew for another', () => {
    const fight = (attempt: number) => {
      const a = arena(attempt);
      a.place(9, -31.5, 180);
      a.combat.select('player', SPARRING);
      a.run(40, () => {
        if (a.combat.check('player', 'strike') === null) a.combat.use('player', 'strike');
        if (a.player.health < 360 && a.combat.check('player', 'secondWind') === null)
          a.combat.use('player', 'secondWind');
      });
      return a.take();
    };
    const one = fight(1);
    expect(fight(1)).toEqual(one);
    const amounts = (ev: CombatEvent[]) =>
      ev.filter((e) => e.type === 'hit').map((e) => (e as { amount: number }).amount);
    expect(amounts(fight(2))).not.toEqual(amounts(one));
    expect(one.filter((e) => e.type === 'death').length).toBeGreaterThan(3);
  });
});

describe("combat: a fighter's own multipliers", () => {
  /** The player facing a hostile with a fixed blow of 11 every 2 s, a meter apart. */
  const duel = () => {
    const combat = new Combat({ seed: SEED, attempt: 1 });
    combat.add(combat.playerSpec());
    const foe = combat.add({
      id: 'foe',
      name: 'Foe',
      side: 'hostile',
      health: 400,
      radius: 0.35,
      height: 1.8,
      regen: 0,
      swing: { interval: 2, damage: [11, 11], windup: 0.5, arc: 360 * DEG },
    });
    combat.pose('player', ground.point(60, 60, ground.groundAt(60, 60) ?? 0), 0);
    combat.pose('foe', ground.point(60, 61.7, ground.groundAt(60, 61.7) ?? 0), Math.PI);
    combat.engage('foe', 'player');
    const events: CombatEvent[] = [];
    const run = (seconds: number) => {
      for (let k = 0; k < Math.round(seconds / DT); k++) {
        combat.step(DT);
        events.push(...combat.drain());
      }
    };
    const hits = (id: string) =>
      events.filter(
        (e): e is Extract<CombatEvent, { type: 'hit' }> => e.type === 'hit' && e.id === id,
      );
    const windups = (id: string) => events.filter((e) => e.type === 'windup' && e.id === id);
    return { combat, foe, player: combat.get('player'), events, run, hits, windups };
  };

  it('are nothing by default and change nothing', () => {
    const d = duel();
    expect([d.foe.dealt, d.foe.taken, d.foe.haste]).toEqual([1, 1, 0]);
    expect([d.player.dealt, d.player.taken, d.player.haste]).toEqual([1, 1, 0]);
    d.run(5);
    // A blow of 11 at 0.5 s, 2.5 s and 4.5 s.
    expect(d.hits('foe').map((e) => e.amount)).toEqual([11, 11, 11]);
    expect(d.windups('foe').map((e) => Math.round(e.time * 10) / 10)).toEqual([0, 2, 4]);
  });

  it('scale the damage dealt and taken, rounded once to whole points', () => {
    const d = duel();
    d.foe.dealt = 1.5; // 16.5 rounds up
    d.run(1);
    expect(d.hits('foe').map((e) => e.amount)).toEqual([17]);
    d.foe.dealt = 1;
    d.player.taken = 2;
    d.run(2);
    expect(d.hits('foe').map((e) => e.amount)).toEqual([17, 22]);
    // The player's own blow, a sixth either side of its mean, lands on a foe that takes half again as much.
    d.player.taken = 1;
    d.foe.taken = 1.5;
    d.combat.select('player', 'foe');
    d.run(1);
    const [blow] = d.hits('player');
    const [lo, hi] = playerSwing().damage;
    expect(blow.amount).toBeGreaterThanOrEqual(Math.round(lo * 1.5));
    expect(blow.amount).toBeLessThanOrEqual(Math.round(hi * 1.5));
    // A fall is no blow: it is not scaled.
    const before = d.foe.health;
    d.combat.hurt('foe', 10);
    expect(d.foe.health).toBe(before - 10);
  });

  it('shorten the swing by the haste, lengthen it by one under 0, and stop at 1.5 s', () => {
    const d = duel();
    const begun = () => d.windups('foe').map((e) => Math.round(e.time * 10) / 10);
    d.foe.haste = 0.2;
    d.run(3.3);
    expect(begun()).toEqual([0, 1.6, 3.2]);
    // The swing begun at 3.2 s is followed 1.6 s later; from then 4 s apart.
    d.foe.haste = -1;
    d.run(6);
    expect(begun()).toEqual([0, 1.6, 3.2, 4.8, 8.8]);
    // Half the time would be 1 s, and with the shape's haste still less: no swing is so short.
    d.foe.haste = 0.5;
    d.foe.swift = 1 / 3;
    d.run(6.8);
    expect(begun().slice(5)).toEqual([12.8, 14.3, 15.8]);
  });

  it('are nothing again after a revive', () => {
    const d = duel();
    d.player.dealt = 1.35;
    d.player.taken = 1.5;
    d.player.haste = 1.5;
    d.combat.hurt('player', 1000);
    expect(d.player.dead).toBe(true);
    d.combat.revive('player');
    expect([d.player.dealt, d.player.taken, d.player.haste]).toEqual([1, 1, 0]);
  });
});

/** The time to kill a 210-health dummy from the first action (s), per mix, over attempts. */
function timeToKill(mix: string, attempt: number): number {
  const a = arena(attempt);
  a.place(...NEAR_STRAW);
  if (mix.includes('empty')) a.player.vigor = 0;
  a.combat.select('player', STRAW);
  let opened = !mix.includes('hamstring');
  let killed = -1;
  a.run(30, () => {
    if (killed >= 0) return;
    if (!opened && a.combat.use('player', 'hamstring')) opened = true;
    if (mix.includes('strike') && a.combat.check('player', 'strike') === null)
      a.combat.use('player', 'strike');
    const d = a.take().find((e) => e.type === 'death' && e.id === STRAW);
    if (d) killed = d.time;
  });
  return killed;
}

const MIXES = [
  'auto',
  'auto + strike',
  'auto + hamstring, then strike',
  'auto + strike, empty vigor',
];

describe('combat: time to kill', () => {
  it("kills a 210-health dummy in about D-707's times", () => {
    const table: Record<string, { mean: number; min: number; max: number }> = {};
    for (const mix of MIXES) {
      const t = Array.from({ length: 40 }, (_, k) => timeToKill(mix, k + 1));
      expect(Math.min(...t)).toBeGreaterThan(0);
      table[mix] = {
        mean: +(t.reduce((s, x) => s + x, 0) / t.length).toFixed(2),
        min: +Math.min(...t).toFixed(2),
        max: +Math.max(...t).toFixed(2),
      };
    }
    if (process.env.TTK) console.log(JSON.stringify(table, null, 1));
    // Auto alone: three blows, the last 2 × 3.53 s + 0.35 s after the first wind-up (two when both
    // roll high).
    expect(table.auto.max).toBeCloseTo(7.41, 1);
    // With Strike from full vigor: two Strikes and a blow, inside two seconds.
    expect(table['auto + strike'].max).toBeLessThan(4.5);
    // From empty vigor the pace is three times D-707's 19 a second: 210 / 57 = 3.7 s, give or take a blow.
    expect(table['auto + strike, empty vigor'].mean).toBeGreaterThan(3);
    expect(table['auto + strike, empty vigor'].mean).toBeLessThan(6);
    // Three times D-707's 22 every 2.4 s, whatever the speed of the weapon.
    const { damage, interval } = playerSwing();
    expect((damage[0] + damage[1]) / 2 / interval).toBeCloseTo(66 / 2.4, 1);
  });
});

describe('combat: the proving ground', () => {
  it('stands its three dummies on the ground, one of them striking back', () => {
    const a = arena();
    expect(a.dummies.map((d) => [d.spec.name, d.spec.retaliates ?? false])).toEqual([
      ['Straw dummy', false],
      ['Timber dummy', false],
      ['Sparring dummy', true],
    ]);
    for (const d of a.dummies) {
      const { x, y } = ground.local(d.feet.clone().normalize());
      expect(d.feet.length() - ground.radius - ground.elevation).toBeCloseTo(
        ground.groundAt(x, y)!,
        6,
      );
      expect(d.spec.health).toBe(210);
    }
    expect(() =>
      parseLayout({
        ...PROVING_LAYOUT,
        pieces: [{ kind: 'dummy', x: 0, y: 0, heading: 0, strikesBack: 1 }],
      }),
    ).toThrow(/strikesBack/);
  });
});
