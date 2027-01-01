/**
 * A foes' arena for the tests (WP-2.161), beside the wolves' (`wolvesArena.ts`): a proving
 * ground of the test's own pieces, the combat rules with the proving ground's line of sight, the
 * player on Nornir's character controller, and the wolves and the foes, stepped in the page's
 * order at the input layer's fixed step; and a scripted player that fights with the abilities.
 * Not a test file itself.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CharacterController, CHARACTER_TUNING } from '../src/game/character/controller';
import { Combat, isGray } from '../src/game/combat';
import type { LineStyle } from '../src/game/classes';
import type { Guard } from '../src/game/rules';
import type { CombatEvent, CombatNumbers, Fighter, StyleId, StyleMode } from '../src/game/combat';
import { Foes } from '../src/game/foes';
import type { FOES } from '../src/game/foes';
import type { Foe, FoeEvent, FoeKindId, FoeOverlay, KindId, SpawnOptions } from '../src/game/foes';
import { provingObstacles, provingSight, ProvingGround } from '../src/game/proving';
import type { ProvingLayout } from '../src/game/proving';
import { Wolves } from '../src/game/wolves';
import type { WolfEvent } from '../src/game/wolves';
import { DEG, DT, testLayout } from './wolvesArena';

export { DEG, DT, testLayout };

export interface FoesArenaOptions {
  seed?: number;
  attempt?: number;
  /** The player's top speed (m/s). */
  run?: number;
  /** Whether the layout's trunks, boulders and dummies stand in the way. */
  obstacles?: boolean;
  /** The bodies the obstacles are told to follow, for a test that asks. */
  followed?: Set<unknown>;
  /** The kinds' overlays, for a test of its own; the shipped ones if left out. */
  overlays?: Partial<Record<FoeKindId, FoeOverlay>>;
  /** The combat rules' numbers, for a test of its own (a weapon without a spread); `COMBAT` if left out. */
  combat?: CombatNumbers;
  /** The foes' table, for a test of its own; `FOES` if left out. */
  numbers?: typeof FOES;
  /** When the player's styles strike; at once if left out. */
  styles?: StyleMode;
  /** Whether blows may be evaded, parried, blocked and missed (WP-2.196); every one lands if left out. */
  chances?: boolean;
  /** What the player defends itself with. */
  guard?: Guard;
}

/** Anything that stands on a controller: a foe, a wolf. */
interface Stander {
  controller: CharacterController;
}

export function foesArena(layout: ProvingLayout = testLayout(), opts: FoesArenaOptions = {}) {
  const seed = opts.seed ?? 1983;
  const attempt = opts.attempt ?? 1;
  const ground = new ProvingGround(layout);
  const combat = new Combat({
    seed,
    attempt,
    numbers: opts.combat,
    styles: opts.styles,
    chances: opts.chances ?? false,
  });
  combat.add(combat.playerSpec());
  if (opts.guard) combat.protect('player', opts.guard, 30);
  const field = opts.obstacles ? provingObstacles(ground) : null;
  if (field && opts.followed) {
    const { followed } = opts;
    const follow = field.follow.bind(field);
    const unfollow = field.unfollow.bind(field);
    field.follow = (b) => (followed.add(b), follow(b));
    field.unfollow = (b) => (followed.delete(b), unfollow(b));
  }
  combat.sight = provingSight(ground, field);
  const shared = { combat, ground, radius: ground.radius, seed, attempt, obstacles: field };
  const wolves = new Wolves(shared);
  const foes = new Foes({
    ...shared,
    ...(opts.overlays ? { overlays: opts.overlays } : {}),
    ...(opts.numbers ? { numbers: opts.numbers } : {}),
  });
  const pc = new CharacterController(ground.radius, ground);
  pc.obstacles = field;
  if (opts.run) pc.tuning = { ...CHARACTER_TUNING, run: opts.run };
  const player = combat.get('player');
  const events: CombatEvent[] = [];
  const wolfEvents: WolfEvent[] = [];
  const foeEvents: FoeEvent[] = [];
  const feet = new Vec3d();
  const posePlayer = () => {
    feet.copy(pc.spot).scale(ground.radius + pc.height);
    combat.pose('player', feet, pc.heading);
  };
  /** Puts the player at local (x, y) facing `deg`. */
  const place = (x: number, y: number, deg = 0) => {
    pc.place(ground.direction(x, y), deg * DEG);
    pc.body.settle();
    posePlayer();
  };
  /** A group of `kind` at local (x, y). */
  const spawn = (kind: KindId, x: number, y: number, o: SpawnOptions = {}) =>
    foes.spawn(kind, ground.direction(x, y), o);
  /** Puts a foe at local (x, y) facing `deg`, as a test's own setup. */
  const put = (f: Foe, x: number, y: number, deg = 0) => {
    f.controller.place(ground.direction(x, y), deg * DEG);
    f.controller.body.settle();
    feet.copy(f.controller.spot).scale(ground.radius + f.controller.height);
    combat.pose(f.id, feet, f.controller.heading);
  };
  /** The local (x, y) of a foe, a wolf or the player. */
  const at = (s?: Stander) => ground.local(s ? s.controller.spot : pc.spot);
  /** The distance on the ground (m) between two of them, the player if left out. */
  const apart = (a?: Stander, b?: Stander) => {
    const p = at(a);
    const q = at(b);
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  /** Height of the feet over the patch's ground (m). */
  const feetOver = (s?: Stander) => (s ? s.controller.height : pc.height) - ground.elevation;
  /** One step of the page: the player moves, then the rules, then the wolves, then the foes. */
  const stepOnce = (each?: () => void) => {
    each?.();
    if (!player.dead) pc.step(DT);
    posePlayer();
    combat.step(DT);
    const ev = combat.drain();
    events.push(...ev);
    wolves.observe(ev);
    wolves.step(DT);
    for (const e of wolves.drain()) wolfEvents.push(e);
    foes.observe(ev);
    foes.step(DT);
    for (const e of foes.drain()) foeEvents.push(e);
  };
  const run = (seconds: number, each?: () => void) => {
    for (let k = 0; k < Math.round(seconds / DT); k++) stepOnce(each);
  };
  /** Runs until `until` holds or `seconds` pass; returns the time taken or Infinity. */
  const runUntil = (seconds: number, until: () => boolean, each?: () => void) => {
    const t0 = combat.time;
    for (let k = 0; k < Math.round(seconds / DT); k++) {
      if (until()) return combat.time - t0;
      stepOnce(each);
    }
    return until() ? combat.time - t0 : Infinity;
  };
  /** Steers the player at its full run toward compass `deg`. */
  const runToward = (deg: number) => {
    pc.heading = deg * DEG;
    pc.input.forward = 1;
    pc.input.run = true;
  };
  const stand = () => {
    pc.input.forward = 0;
    pc.input.sidestep = 0;
  };
  /** A blow on a foe from outside the fight, as the player's: it wakes a resting one. */
  const strike = (f: Foe, amount: number) => {
    combat.hurt(f.id, amount, 'player');
    foes.observe([
      {
        type: 'hit',
        time: combat.time,
        id: 'player',
        target: f.id,
        ability: 'auto',
        amount,
        health: f.fighter.health,
      },
    ]);
  };
  return {
    seed,
    ground,
    combat,
    wolves,
    foes,
    pc,
    player,
    events,
    wolfEvents,
    foeEvents,
    place,
    spawn,
    put,
    at,
    apart,
    feetOver,
    run,
    runUntil,
    runToward,
    stand,
    stepOnce,
    strike,
  };
}

export type FoesArena = ReturnType<typeof foesArena>;

/** A hostile the scripted player may take: a foe or a wolf still in the fight. */
interface Hostile extends Stander {
  id: string;
  fighter: Fighter;
  state: string;
  alive: boolean;
  removed: boolean;
}

/**
 * A simple scripted player (the wolves' `fightBack`, over foes and wolves alike): it stands its
 * ground, takes the nearest living hostile as its target and faces it, uses _Second wind_ under
 * 45% health, _Hamstring cut_ on a fleeing one in reach, and _Strike_ whenever vigor allows; the
 * auto-attack runs throughout. Where styles go with the swing it holds them as it would strike with
 * them, and lets none go. With `pursue` it runs after a target that flees; with `away` it backs
 * away from its target all the time, and strikes whenever it may.
 */
export function fightBack(
  a: FoesArena,
  opts: { pursue?: boolean; away?: boolean } = {},
): () => void {
  return () => {
    const c = a.combat;
    const me = a.player;
    a.stand();
    if (me.dead) return;
    const hostiles: Hostile[] = [...a.foes.all, ...a.wolves.all];
    // Those still fighting; a fleeing one is let go unless it is in reach or pursued.
    const alive = hostiles.filter(
      (h) =>
        !h.removed &&
        h.alive &&
        (h.state !== 'flee' || opts.pursue || c.distance(me, h.fighter) <= c.n.melee.reach),
    );
    let target = me.target === null ? null : (alive.find((h) => h.id === me.target) ?? null);
    if (!target) {
      let best = Infinity;
      for (const h of alive) {
        const dist = c.distance(me, h.fighter);
        if (dist < best) {
          best = dist;
          target = h;
        }
      }
      if (target) c.select('player', target.id);
      else return;
    }
    // Face the target, as a player's mouse does.
    const p = a.at();
    const q = a.at(target);
    a.pc.heading = Math.atan2(q.x - p.x, q.y - p.y);
    if (opts.away && target.state !== 'flee') {
      a.pc.input.forward = -1;
      a.pc.input.run = true;
    }
    if (c.distance(me, target.fighter) > c.n.melee.reach) {
      if (opts.pursue && target.state === 'flee') {
        a.pc.input.forward = 1;
        a.pc.input.run = true;
      }
      return;
    }
    if (me.health < 0.45 * me.spec.health && c.check('player', 'secondWind') === null)
      c.use('player', 'secondWind');
    else if (c.styles === 'lines') {
      // As a player who watches the bar: what a defense or a style opened first, then by place.
      if (me.held === null)
        for (const slot of ['answer', 'follow', 'place', 'plain'] as const) {
          const s = c.offered('player', slot);
          if (s && c.checkStyle('player', s.id) === null) {
            c.useStyle('player', s.id);
            break;
          }
        }
    } else {
      const style = (s: StyleId) =>
        me.held === s || (c.check('player', s) === null && c.use('player', s));
      if (!(target.state === 'flee' && style('hamstring'))) style('strike');
    }
  };
}

/** What a scripted fight came to. */
export interface FightResult {
  won: boolean;
  /** Seconds from the first foe's alert to the end. */
  time: number;
  health: number;
  /** The least health the player had in the fight. */
  lowest: number;
  blows: number;
  misses: number;
  killed: number;
  fled: number;
}

/**
 * A fight to the end: the scripted player against a group of `kind` resting 12 m off (`off`),
 * in sight, by day or after sunset (`night`). It is over when the player falls or no foe fights
 * or flees any more (dead, or gone home).
 */
export function scriptedFight(
  kind: FoeKindId,
  spawn: SpawnOptions,
  seed: number,
  attempt: number,
  opts: {
    pursue?: boolean;
    away?: boolean;
    limit?: number;
    night?: boolean;
    off?: number;
    /** The foes' table, for a test of its own. */
    numbers?: typeof FOES;
    /** When the player's styles strike; at once if left out. */
    styles?: StyleMode;
    chances?: boolean;
    guard?: Guard;
    /** What the player may hold with `styles: 'lines'`. */
    lines?: readonly LineStyle[];
  } = {},
): FightResult {
  const { numbers, styles, chances, guard } = opts;
  const a = foesArena(testLayout(), { seed, attempt, numbers, styles, chances, guard });
  if (opts.lines) a.combat.teach('player', opts.lines);
  a.foes.night = opts.night ?? false;
  a.place(0, 0, 0);
  const { foes } = a.spawn(kind, 0, opts.off ?? 12, spawn);
  // Gray foes begin nothing (D-1581): the player does.
  if (isGray(a.player, foes[0].fighter)) a.foes.engage(foes[0], 'player');
  const script = fightBack(a, opts);
  let lowest = a.player.health;
  const each = () => {
    script();
    lowest = Math.min(lowest, a.player.health);
  };
  const t0 = a.runUntil(5, () => a.foes.all.some((f) => f.fighting), each);
  const t =
    t0 +
    a.runUntil(
      opts.limit ?? 180,
      () =>
        a.player.dead ||
        a.foes.all.every(
          (f) =>
            f.removed ||
            !f.alive ||
            f.state === 'rest' ||
            f.state === 'dormant' ||
            f.state === 'return',
        ),
      each,
    );
  return {
    won: !a.player.dead,
    time: t,
    health: a.player.health,
    lowest,
    blows: a.events.filter((e) => e.type === 'hit' && e.target === 'player').length,
    misses: a.events.filter((e) => e.type === 'miss' && e.target === 'player').length,
    killed: a.events.filter((e) => e.type === 'death' && e.id.startsWith('foe-')).length,
    fled: a.foeEvents.filter((e) => e.type === 'state' && e.state === 'flee').length,
  };
}

/**
 * A fight to the end against a pack of `n` vargar 12 m off, a jättevarg above them if `leader`, by
 * the same scripted player as the foes' (`scriptedFight`): with `pursue` it runs after a varg that
 * flees, as most who play do, and is bitten by the others meanwhile. The wolves' own script
 * (`wolvesArena.ts`) stands and heals until the last of them comes back.
 */
export function scriptedPack(
  n: number,
  seed: number,
  attempt: number,
  opts: {
    leader?: boolean;
    pursue?: boolean;
    away?: boolean;
    styles?: StyleMode;
    chances?: boolean;
    guard?: Guard;
  } = {},
): { won: boolean; time: number; health: number; lowest: number; bites: number } {
  const a = foesArena(testLayout(), {
    seed,
    attempt,
    styles: opts.styles,
    chances: opts.chances,
    guard: opts.guard,
  });
  a.place(0, 0, 0);
  a.wolves.spawn(a.ground.direction(0, 12), n, { leader: opts.leader ?? false });
  const script = fightBack(a, opts);
  let lowest = a.player.health;
  const each = () => {
    script();
    lowest = Math.min(lowest, a.player.health);
  };
  const t0 = a.runUntil(5, () => a.wolves.all.some((w) => w.fighting), each);
  const over = () =>
    a.player.dead ||
    a.wolves.all.every((w) => w.removed || !w.alive || w.state === 'rest' || w.state === 'return');
  const t = t0 + a.runUntil(120, over, each);
  const bites = a.events.filter((e) => e.type === 'hit' && e.target === 'player').length;
  return { won: !a.player.dead, time: t, health: a.player.health, lowest, bites };
}
