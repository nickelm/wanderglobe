/**
 * A wolves' arena for the tests (WP-2.127): a proving ground of the test's own pieces, the
 * combat rules with the proving ground's line of sight, the player on Nornir's character
 * controller, and the wolves, stepped in the page's order at the input layer's fixed step; and a
 * scripted player that fights with the abilities. Not a test file itself.
 */
import { Vec3d } from '@nickelm/wanderglobe/core';
import { CharacterController, CHARACTER_TUNING } from '../src/game/character/controller';
import { Combat } from '../src/game/combat';
import type { CombatEvent } from '../src/game/combat';
import { parseLayout, provingObstacles, provingSight, ProvingGround } from '../src/game/proving';
import type { ProvingLayout, ProvingPiece } from '../src/game/proving';
import { Wolves } from '../src/game/wolves';
import type { Wolf, WolfEvent } from '../src/game/wolves';

export const DT = 1 / 120;
export const DEG = Math.PI / 180;

/** A flat patch `half` m to either side with the given pieces. */
export function testLayout(pieces: ProvingPiece[] = [], half = 120): ProvingLayout {
  return parseLayout({
    name: 'wolves test',
    origin: { lat: 0.5, lon: 0.25, elevation: 100 },
    half,
    spawn: { x: 0, y: 0, heading: 0 },
    pieces,
  });
}

export interface ArenaOptions {
  seed?: number;
  attempt?: number;
  /** The player's top speed (m/s), for a run the wolves cannot catch. */
  run?: number;
  /** Whether the layout's trunks, boulders and dummies stand in the way. */
  obstacles?: boolean;
  /** The bodies the obstacles are told to follow, for a test that asks. */
  followed?: Set<unknown>;
}

export function arena(layout: ProvingLayout, opts: ArenaOptions = {}) {
  const seed = opts.seed ?? 1983;
  const attempt = opts.attempt ?? 1;
  const ground = new ProvingGround(layout);
  const combat = new Combat({ seed, attempt, chances: false });
  combat.add(combat.playerSpec());
  const field = opts.obstacles ? provingObstacles(ground) : null;
  if (field && opts.followed) {
    const { followed } = opts;
    const follow = field.follow.bind(field);
    const unfollow = field.unfollow.bind(field);
    field.follow = (b) => (followed.add(b), follow(b));
    field.unfollow = (b) => (followed.delete(b), unfollow(b));
  }
  combat.sight = provingSight(ground, field);
  const wolves = new Wolves({
    combat,
    ground,
    radius: ground.radius,
    seed,
    attempt,
    obstacles: field,
  });
  const pc = new CharacterController(ground.radius, ground);
  pc.obstacles = field;
  if (opts.run) pc.tuning = { ...CHARACTER_TUNING, run: opts.run };
  const player = combat.get('player');
  const events: CombatEvent[] = [];
  const wolfEvents: (WolfEvent & { at?: number })[] = [];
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
  /** A pack of `n` at local (x, y), with a jättevarg above it if `opts.leader`. */
  const spawn = (x: number, y: number, n: number, opts?: { leader?: boolean }) =>
    wolves.spawn(ground.direction(x, y), n, opts);
  /** The local (x, y) of a wolf or the player. */
  const at = (w?: Wolf) => ground.local(w ? w.controller.spot : pc.spot);
  /** Height of the feet over the patch's ground (m). */
  const feetOver = (w?: Wolf) => (w ? w.controller.height : pc.height) - ground.elevation;
  /** One step of the page: the player moves, then the rules, then the wolves. */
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
  return {
    ground,
    combat,
    wolves,
    pc,
    player,
    events,
    wolfEvents,
    place,
    spawn,
    at,
    feetOver,
    run,
    runUntil,
    runToward,
    stand,
    stepOnce,
  };
}

export type Arena = ReturnType<typeof arena>;

/**
 * A simple scripted player (WP-2.127's fights): it stands its ground, takes the nearest living
 * wolf as its target and faces it, uses _Second wind_ under 45% health, _Hamstring cut_ on a
 * fleeing wolf in reach, and _Strike_ whenever vigor allows; the auto-attack runs throughout.
 */
export function fightBack(a: Arena): () => void {
  return () => {
    const c = a.combat;
    const me = a.player;
    a.stand();
    if (me.dead) return;
    // The wolves still fighting; a fleeing one is let go unless it is in reach.
    const alive = a.wolves.all.filter(
      (w) =>
        !w.removed &&
        w.alive &&
        (w.state !== 'flee' || c.distance(me, w.fighter) <= c.n.melee.reach),
    );
    let target = me.target === null ? null : (alive.find((w) => w.id === me.target) ?? null);
    if (!target) {
      target = null;
      let best = Infinity;
      for (const w of alive) {
        const dist = c.distance(me, w.fighter);
        if (dist < best) {
          best = dist;
          target = w;
        }
      }
      if (target) c.select('player', target.id);
      else return;
    }
    // Face the target, as a player's mouse does.
    const p = a.ground.local(a.pc.spot);
    const q = a.ground.local(target.controller.spot);
    a.pc.heading = Math.atan2(q.x - p.x, q.y - p.y);
    if (c.distance(me, target.fighter) > c.n.melee.reach) return;
    if (me.health < 0.45 * me.spec.health && c.check('player', 'secondWind') === null)
      c.use('player', 'secondWind');
    else if (target.state === 'flee' && c.check('player', 'hamstring') === null)
      c.use('player', 'hamstring');
    else if (c.check('player', 'strike') === null) c.use('player', 'strike');
  };
}

/** A fight to the end: the scripted player against a pack of `n` resting 16 m off, in sight. */
export function scriptedFight(n: number, seed: number, attempt: number, limit = 120) {
  const a = arena(testLayout(), { seed, attempt });
  a.place(0, 0, 0);
  a.spawn(0, 16, n);
  // The pack sees the player first; then it is over when the player falls or no wolf fights or
  // flees any more (dead, or gone home).
  const script = fightBack(a);
  let lowest = a.player.health;
  const each = () => {
    script();
    lowest = Math.min(lowest, a.player.health);
  };
  const t0 = a.runUntil(5, () => a.wolves.all.some((w) => w.fighting), each);
  const t =
    t0 +
    a.runUntil(
      limit,
      () =>
        a.player.dead ||
        a.wolves.all.every(
          (w) => w.removed || !w.alive || w.state === 'rest' || w.state === 'return',
        ),
      each,
    );
  const killed = a.events.filter((e) => e.type === 'death' && e.id.startsWith('wolf-')).length;
  return {
    won: !a.player.dead,
    time: t,
    health: a.player.health,
    /** The least health the player had in the fight. */
    lowest,
    bites: a.events.filter((e) => e.type === 'hit' && e.target === 'player').length,
    misses: a.events.filter((e) => e.type === 'miss' && e.target === 'player').length,
    killed,
    fled: a.wolfEvents.filter((e) => e.type === 'state' && e.state === 'flee').length,
  };
}
