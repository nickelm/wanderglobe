/**
 * The wolves' rules (WP-2.127; P-048 section 6, D-708): packs of two to four, headless, as
 * fighters of WP-2.126's `Combat`, each moving on its own `CharacterController` (the engine's
 * `KinematicBody`) over the ground its host passes in.
 *
 * - **Rest and wander.** Round the den: one wolf sits, one sniffs within 6 m, the rest roam
 *   within 30 m, pausing between goals; the goals and pauses are drawn from the pack's stream.
 * - **Aggro.** A player-side fighter within 18 m (26 m after sunset, `night`) that the wolf can
 *   see (`Combat.sight`, the host's line of sight, D-838), or one that strikes a resting wolf:
 *   that wolf stands and howls for 1 s, and every resting wolf of its pack within 25 m of it
 *   joins the chase at once (the assist). Where the chase began is kept for the leash.
 * - **Chase.** Straight at the target at 11 m/s (slowed by _Hamstring cut_'s `speedFactor`);
 *   within 6 m each wolf takes its slot, evenly round the target from the side the pack came
 *   from, so the pack spreads rather than stacks, and faces the target there. The bite is the
 *   combat rules' auto-attack (`WOLVES.bite`), which lands once it is begun (D-1066). For as long
 *   as it is on its way the wolf keeps after its target, so that a bite does not land from far away:
 *   it neither flees, nor is routed, nor goes home before.
 * - **Held** (no routing until WP-2.123). A chasing wolf that the ground refuses (a slope over
 *   35°, a rise over 0.25 m, water over 0.4 m deep) and that has not closed in for 1.5 s is held:
 *   it backs off to 5 m from its target and circles there, turning back where the ground refuses
 *   it, tries again every 4 s or when the target moves 2 m, and once its pack has been held for
 *   20 s in all the pack goes home. So steeper ramps, ledges and the pool are refuges. A wolf
 *   whose target the combat rules drop (out of its sight for 5 s, under a ledge's edge) keeps to
 *   it within 26 m: it knows where the player went.
 * - **Flee.** Under 20% health a wolf drops its target and runs for the den; after 20 s it comes
 *   back if its pack still fights, else it goes home.
 * - **Leash and reset.** A wolf 150 m from where its pack's chase began, a target fallen, or a
 *   pack held too long: the pack's fighting wolves go home at 6 m/s, ignoring the player, and
 *   stand there with full health, resting again; they look for the player again after 10 s.
 * - **Death.** The combat rules' death: the wolf stops, and after 3 s (its topple and fade, the
 *   view's) it leaves the fight (`Combat.remove`), which clears it as anyone's target (D-835).
 * - **The jättevarg** (WP-2.161, P-054). A pack may have a leader above its two to four wolves:
 *   the wolf made larger, with numbers of its own (`JATTEVARG`), sitting at the den. While it
 *   rests, whichever wolf sees the player, the leader howls for the pack (1.6 s) and every
 *   resting wolf of the pack runs at once, however far off. After its howl it holds back,
 *   circling 7 m from the target, until a wolf of its pack falls, it is struck itself, no other
 *   wolf fights or 6 s have passed; then it chases and bites as a wolf does, by its own numbers.
 *   It never flees. When it falls the pack is routed: its living wolves run from their target
 *   for 6 s and then go home. Every wolf reads its own numbers (`Wolf.n`); the pack's (aggro,
 *   size, leash, the give-up) stay the wolves'. The leader draws from its own fork of the pack's
 *   stream, so a pack's wolves decide the same with a leader as without.
 *
 * The host steps the rules (`step`) with the frame's time, which they cut into fixed steps of
 * 1/60 s, and hands them the combat events it drains (`observe`); it reads each wolf's pose
 * between its last two steps (`alpha`) and drains the wolves' own events (`drain`). Decisions
 * draw from `rng(seed, "nornir-wolves").fork(String(attempt))`, forked per pack and wolf, and
 * nothing reads `Math.random`, so a fight replays from its seed, attempt and inputs.
 */
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import { CharacterController, CHARACTER_TUNING } from '../character/controller';
import type { CharacterGround, CharacterTuning } from '../character/controller';
import type { BodyObstacles, KinematicBody } from '@nickelm/wanderglobe/body';
import { isGray } from '../combat';
import type { Combat, CombatEvent, Fighter, FighterSpec } from '../combat';
import { along } from '../foes/steer';
import { PLAIN, shareAt } from '../classes';
import { BEASTS } from './beasts';
import type { BeastId, Temper } from './beasts';
import { JATTEVARG, LEADER, WOLVES } from './numbers';
import type { LeaderNumbers, WolfNumbers } from './numbers';

/** What a wolf is doing; `hold` is a leader holding back while its pack fights. */
export type WolfState = 'rest' | 'howl' | 'chase' | 'held' | 'hold' | 'flee' | 'return' | 'dead';
/** What a resting wolf does: sits, sniffs about the den, or roams within its range. */
export type RestActivity = 'sit' | 'sniff' | 'roam';

/** What the wolves tell their host besides the combat events. */
export type WolfEvent =
  | { type: 'spawn'; time: number; id: string; pack: number }
  | { type: 'state'; time: number; id: string; state: WolfState; from: WolfState }
  | { type: 'howl'; time: number; id: string; target: string }
  /** The pack's leader `id` fell and its living wolves run. */
  | { type: 'rout'; time: number; id: string; pack: number }
  | { type: 'gone'; time: number; id: string };

export interface WolvesOptions {
  combat: Combat;
  /** The ground the wolves' bodies stand on (`BodyGround`, with the water's level). */
  ground: CharacterGround;
  /** The planet's radius (m). */
  radius: number;
  seed: WorldSeed;
  /** The attempt the decisions are forked for (D-710). */
  attempt: number;
  numbers?: WolfNumbers;
  /** A leader's own numbers (the jättevarg's) and the rules of leading. */
  leaderNumbers?: WolfNumbers;
  leading?: LeaderNumbers;
  /** What stands on the ground: an `ObstacleField` keeps its records round every wolf. */
  obstacles?: WolfObstacles | null;
}

/** The obstacles the wolves' bodies meet, told which bodies to keep them round. */
export interface WolfObstacles extends BodyObstacles {
  follow?(body: KinematicBody): void;
  unfollow?(body: KinematicBody): void;
}

/** A pack: its den, its wolves, and the fight it is in. */
export class WolfPack {
  readonly wolves: Wolf[] = [];
  /** The fighter the pack hunts, null at rest. */
  target: string | null = null;
  /** Where the chase began (unit direction), for the leash; null at rest. */
  chaseStart: Vec3d | null = null;
  /** The bearing from the target toward the pack when the chase began (rad from north). */
  slotBase = 0;
  /** Seconds some wolf of the pack has been held in this chase. */
  heldTotal = 0;
  /** When one of them last bit or was struck, or could not act, in this chase (the rules' clock, s). */
  lastBlow = 0;
  /** How far it follows, where its host says so (m). */
  leash: number | null = null;
  /** What it is a group of, where not of wolves; whom it attacks unasked; how far it wanders (m). */
  beast: BeastId | null = null;
  temper: Temper = 'hostile';
  range: number | null = null;
  /** The pack's leader (a jättevarg), the last of `wolves`, if it was spawned with one. */
  leader: Wolf | null = null;
  /** How many of its wolves, the leader apart, have fallen in this fight. */
  fallen = 0;

  constructor(
    /** 0, 1, 2, … in the order spawned. */
    readonly id: number,
    /** The den (unit direction). */
    readonly home: Vec3d,
    /** How many wolves it was spawned with, the leader apart. */
    readonly size: number,
    readonly rolls: Rng,
  ) {}

  /** Whether any of its wolves is fighting (howling, chasing, held or holding back). */
  get fighting(): boolean {
    return this.wolves.some((w) => w.fighting);
  }
}

/** One wolf: its body, its fighter and its state. */
export class Wolf {
  readonly controller: CharacterController;
  state: WolfState = 'rest';
  activity: RestActivity;
  /** The rules' clock when the state began (s). */
  since = 0;
  /** The pose of the step before the last, for drawing between the two. */
  readonly prevSpot = new Vec3d(0, 0, 1);
  prevHeight = 0;
  prevHeading = 0;
  /** Seconds since its death; the wolf leaves the fight at `gone`. */
  diedAt = -Infinity;
  removed = false;
  // Rest.
  readonly goal = new Vec3d(0, 0, 1);
  hasGoal = false;
  pauseUntil = 0;
  // Chase and held.
  bestDist = Infinity;
  bestAt = 0;
  blockedAt = -Infinity;
  readonly heldAnchor = new Vec3d();
  circleDir = 1;
  retryAt = 0;
  // Flee.
  fleeSince = 0;
  /** Its leader fell: it runs from the pack's target and then goes home. */
  routed = false;
  /** Until when its bite is on its way (the combat rules' clock, s). */
  biteUntil = -Infinity;
  /** When it next looks for a player (s). */
  lookAt = 0;

  constructor(
    readonly id: string,
    readonly pack: WolfPack,
    readonly index: number,
    readonly fighter: Fighter,
    ground: CharacterGround,
    radius: number,
    tuning: CharacterTuning,
    /** Its own numbers: the wolves', or a leader's. */
    readonly n: WolfNumbers,
    readonly rolls: Rng,
    /** The pack's leader, a jättevarg. */
    readonly leader = false,
  ) {
    this.controller = new CharacterController(radius, ground);
    this.controller.tuning = tuning;
    // No swimming (D-708): no column whose water stands deeper than a wade over its floor.
    const wade = n.body.wade;
    this.controller.gate = (to, floor) => {
      const level = ground.waterLevel?.(to) ?? null;
      return level === null || level - floor <= wade;
    };
    this.activity = leader || index === 0 ? 'sit' : index === 1 ? 'sniff' : 'roam';
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  /** Howling, chasing, held, or a leader holding back. */
  get fighting(): boolean {
    return (
      this.state === 'howl' ||
      this.state === 'chase' ||
      this.state === 'held' ||
      this.state === 'hold'
    );
  }

  /** Horizontal speed (m/s) and distance run (m), for the gait. */
  get speed(): number {
    return this.controller.speed;
  }

  get walked(): number {
    return this.controller.walked;
  }
}

// Scratch, so a step allocates nothing.
const east = new Vec3d();
const north = new Vec3d();
const d = new Vec3d();
const feet = new Vec3d();

/** East and north at a unit direction, into `east` and `north` (as `localFrame`, allocating nothing). */
function frameAt(p: Readonly<Vec3d>): void {
  east.set(p.z, 0, -p.x);
  if (east.lengthSq() < 1e-18) east.set(1, 0, 0);
  east.normalize();
  north.copy(p).cross(east);
}

/** What a pack is spawned with. */
export interface PackOptions {
  /** With a jättevarg above it. */
  leader?: boolean;
  /** The level of all of them, the place's to say (D-1238); the tables' own when left out. */
  level?: number;
  /** What its decisions are drawn by, and how far it follows (m), as the foes' (`SpawnOptions`). */
  key?: string;
  leash?: number;
  /** Other animals than vargar (`beasts.ts`), and whom they attack unasked, in place of their own temper. */
  beast?: BeastId;
  temper?: Temper;
  /** How far from its home it wanders (m). */
  range?: number;
}

export class Wolves {
  /** The wolves' numbers, and the pack's. */
  readonly n: WolfNumbers;
  /** A leader's numbers, and the rules of leading. */
  readonly leaderNumbers: WolfNumbers;
  readonly leading: LeaderNumbers;
  readonly combat: Combat;
  readonly packs: WolfPack[] = [];
  /** After sunset the wolves see the player from farther off (D-708). */
  night = false;
  /** The rules' clock (s). */
  time = 0;
  /**
   * Until when no resting wolf looks for the player (the rules' clock, s): the quiet after a load
   * (WP-2.130, D-712). A strike on a resting wolf still wakes it.
   */
  quietUntil = -Infinity;
  private readonly ground: CharacterGround;
  private readonly obstacles: WolfObstacles | null;
  private readonly radius: number;
  private readonly rolls: Rng;
  private readonly tunings = new Map<WolfNumbers, CharacterTuning>();
  private acc = 0;
  private packCount = 0;
  private events: WolfEvent[] = [];
  /** What was spawned since the last clear, for the reset: a pack that fell whole too. */
  private placed: { id: number; home: Vec3d; size: number; opts: PackOptions }[] = [];

  constructor(opts: WolvesOptions) {
    this.n = opts.numbers ?? WOLVES;
    this.leaderNumbers = opts.leaderNumbers ?? JATTEVARG;
    this.leading = opts.leading ?? LEADER;
    this.combat = opts.combat;
    this.ground = opts.ground;
    this.obstacles = opts.obstacles ?? null;
    this.radius = opts.radius;
    this.rolls = rng(opts.seed, 'nornir-wolves').fork(String(opts.attempt));
  }

  /** The body's tuning for a table of numbers, made once for each. */
  private tuningOf(n: WolfNumbers): CharacterTuning {
    let t = this.tunings.get(n);
    if (t) return t;
    const b = n.body;
    t = {
      ...CHARACTER_TUNING,
      walk: n.speed.sniff,
      run: n.speed.chase,
      backpedal: 1,
      accel: n.accel,
      turnRate: n.turnRate,
      maxSlope: Math.tan(b.climb),
      slopeProbe: b.probe,
      maxStand: Infinity,
      footprint: b.footprint,
      stepHeight: b.step,
      stepDown: b.stepDown,
      jumpHeight: 0,
      bodyHeight: n.height,
      radius: n.radius,
      // The player's own rules of WP-2.122: a wolf never swims (the gate).
      swimDepth: Infinity,
      deflect: false,
    };
    this.tunings.set(n, t);
    return t;
  }

  /** Every wolf of every pack, the fading dead included. */
  get all(): Wolf[] {
    return this.packs.flatMap((p) => p.wolves);
  }

  /** How far the time since the last step reaches toward the next (0..1), for drawing. */
  get alpha(): number {
    return Math.min(1, this.acc / this.n.step);
  }

  /** The wolves' events since the last drain, oldest first. */
  drain(): WolfEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /**
   * A pack of `count` wolves (two to four) resting round the den at `home` (a unit direction),
   * as fighters of the combat rules, ids `wolf-<pack>-<n>`; with `leader`, a jättevarg above
   * them, sitting at the den, the last of the pack's wolves, id `wolf-<pack>-lead`.
   */
  spawn(home: Readonly<Vec3d>, count: number, opts: PackOptions = {}): WolfPack {
    const animal = opts.beast ? BEASTS[opts.beast] : null;
    const own = animal?.numbers ?? this.n;
    const size = Math.max(own.pack.min, Math.min(own.pack.max, Math.round(count)));
    const id = this.packCount++;
    const { level = PLAIN.level } = opts;
    const share = shareAt(level);
    const rolls = this.rolls.fork(opts.key ?? String(id));
    const pack = new WolfPack(id, home.clone().normalize(), size, rolls);
    pack.leash = opts.leash ?? null;
    pack.beast = opts.beast ?? null;
    pack.temper = opts.temper ?? animal?.temper ?? 'hostile';
    pack.range = opts.range ?? null;
    for (let i = 0; i < size + (opts.leader ? 1 : 0); i++) {
      // The leader comes after the wolves and draws from its own fork, so theirs are as before.
      const lead = i === size;
      const n = lead ? this.leaderNumbers : own;
      const wid = lead ? `wolf-${id}-lead` : `wolf-${id}-${i}`;
      const spec: FighterSpec = {
        id: wid,
        name: lead ? 'Jättevarg' : (animal?.name ?? 'Varg'),
        level,
        side: 'hostile',
        health: Math.round(n.health * share.health),
        radius: n.radius,
        height: n.height,
        regen: n.regen,
        guard: { armor: { weight: 'leather', level } },
        swing: {
          ...n.bite,
          damage: [n.bite.damage[0] * share.blow, n.bite.damage[1] * share.blow],
        },
      };
      const fighter = this.combat.add(spec);
      const r = pack.rolls.fork(lead ? 'leader' : String(i));
      const w = new Wolf(
        wid,
        pack,
        i,
        fighter,
        this.ground,
        this.radius,
        this.tuningOf(n),
        n,
        r,
        lead,
      );
      // Animals at pasture all graze, the first too.
      if (animal) w.activity = i % 2 === 0 ? 'sniff' : 'roam';
      // Round the den: a ring, jittered; the leader at the den itself.
      const a = lead ? 0 : (2 * Math.PI * i) / size + r.range(-0.4, 0.4);
      const dist = lead ? 0 : 2.5 + r.range(0, 1.5);
      const dir = this.offset(pack.home, Math.sin(a) * dist, Math.cos(a) * dist, new Vec3d());
      w.controller.obstacles = this.obstacles;
      this.obstacles?.follow?.(w.controller.body);
      w.controller.place(dir, r.range(-Math.PI, Math.PI));
      w.controller.body.settle();
      w.since = this.time;
      w.pauseUntil = this.time + r.range(n.rest.pause[0], n.rest.pause[1]);
      w.lookAt = this.time + (i * this.n.aggro.every) / size;
      this.keep(w);
      this.pose(w);
      pack.wolves.push(w);
      if (lead) pack.leader = w;
      this.emit({ type: 'spawn', time: this.time, id: wid, pack: id });
    }
    this.packs.push(pack);
    this.placed.push({ id, home: pack.home.clone(), size, opts });
    return pack;
  }

  /** Takes every wolf out of the fight and the scene. */
  clear(): void {
    for (const p of this.packs) for (const w of p.wolves) this.removeWolf(w);
    this.packs.length = 0;
    this.placed = [];
  }

  /** The pack's home is here from now on: one that roams goes after it. */
  moveHome(pack: WolfPack, home: Readonly<Vec3d>): void {
    pack.home.copy(home);
    const placed = this.placed.find((p) => p.id === pack.id);
    placed?.home.copy(home);
  }

  /** Takes one pack out of the fight and the scene, and out of the reset. */
  dismissPack(pack: WolfPack): void {
    const at = this.packs.indexOf(pack);
    if (at >= 0) this.packs.splice(at, 1);
    for (const w of pack.wolves) this.removeWolf(w);
    this.placed = this.placed.filter((p) => p.id !== pack.id);
  }

  /** Whether a jättevarg's pack was spawned since the last clear, fallen by now or not. */
  get led(): boolean {
    return this.placed.some((p) => p.opts.leader);
  }

  /**
   * Every pack spawned since the last clear again at its den, resting at full strength, those
   * that fell to the last wolf too (the page's reset).
   */
  reset(): void {
    const { placed } = this;
    this.clear();
    for (const den of placed) this.spawn(den.home, den.size, den.opts);
  }

  /** No resting wolf looks for the player for `seconds` from now (the quiet after a load). */
  quiet(seconds: number): void {
    this.quietUntil = this.time + Math.max(0, seconds);
  }

  /** Seconds of quiet left (0 when the wolves look again). */
  get quietLeft(): number {
    return Math.max(0, this.quietUntil - this.time);
  }

  /**
   * Reads the combat events the host drained: a wolf whose bite is announced keeps after its target
   * until it lands, a resting wolf struck by a player turns on it, and a leader struck while it
   * holds back holds back no longer.
   */
  observe(events: readonly CombatEvent[]): void {
    for (const e of events) {
      const curses = e.type === 'enchant' && e.target !== e.id;
      if (e.type !== 'hit' && e.type !== 'slow' && e.type !== 'windup' && !curses) continue;
      if (e.type === 'windup') {
        const own = this.find(e.id);
        if (own) own.biteUntil = e.time + e.duration;
      }
      const w = this.find(e.target);
      if (!w || (w.state !== 'rest' && w.state !== 'hold')) continue;
      const by = this.combat.fighters.get(e.id);
      if (!by || by.spec.side !== 'player' || by.dead) continue;
      if (w.state === 'rest') this.engage(w, by.id);
      else this.startChase(w);
    }
  }

  /** Runs the rules for `dt` seconds, in fixed steps. */
  step(dt: number): void {
    const h = this.n.step;
    this.acc += Math.max(0, Math.min(dt, h * 8));
    while (this.acc >= h - 1e-9) {
      this.acc -= h;
      this.tick(h);
    }
    if (this.acc < 0) this.acc = 0;
  }

  /** The wolf with `id`, if it is still in the fight. */
  find(id: string): Wolf | undefined {
    for (const p of this.packs) for (const w of p.wolves) if (w.id === id && !w.removed) return w;
    return undefined;
  }

  // --- One step -----------------------------------------------------------------------------

  private tick(dt: number): void {
    this.time += dt;
    const now = this.time;
    for (const pack of this.packs) {
      let held = false;
      for (const w of pack.wolves) {
        this.keep(w);
        if (w.removed) continue;
        if (w.state !== 'dead' && w.fighter.dead) {
          this.setState(w, 'dead');
          w.diedAt = now;
          if (w.leader) this.rout(pack, w);
          else pack.fallen++;
        }
        const out = w.state !== 'dead' && w.fighter.out(this.combat.time) !== null;
        if (out || w.fighter.rooted(this.combat.time)) w.bestAt = now;
        if (out) {
          this.drive(w, 0, 0, 0, dt);
        } else
          switch (w.state) {
            case 'rest':
              this.rest(w, dt);
              break;
            case 'howl':
              this.howl(w);
              break;
            case 'chase':
              this.chase(w, dt);
              break;
            case 'held':
              held = true;
              this.held(w, dt);
              break;
            case 'hold':
              this.hold(w, dt);
              break;
            case 'flee':
              this.flee(w, dt);
              break;
            case 'return':
              this.goBack(w, dt);
              break;
            case 'dead':
              this.drive(w, 0, 0, 0, dt);
              if (now - w.diedAt >= w.n.gone) this.removeWolf(w);
              break;
          }
        this.turnOn(w);
        if (w.fighting) this.noteBlow(w);
        if (!w.removed) this.pose(w);
      }
      if (held) pack.heldTotal += dt;
      // The leash, a fallen target and a pack held too long take the pack home.
      if (pack.target !== null) {
        // One who fell leaves the fight to whoever else has angered them.
        if (!this.living(pack.target)) pack.target = this.nextOf(pack) ?? pack.target;
        let home =
          !this.living(pack.target) ||
          pack.heldTotal >= this.n.held.giveUp ||
          now - pack.lastBlow >= this.combat.n.chase.quits;
        if (!home && pack.chaseStart)
          for (const w of pack.wolves)
            if (w.fighting && this.flat(w, pack.chaseStart) > (pack.leash ?? this.n.leash))
              home = true;
        if (home) this.goHome(pack);
        else if (!pack.fighting && !pack.wolves.some((w) => w.state === 'flee')) {
          pack.target = null;
          pack.chaseStart = null;
        }
      }
    }
    // Packs whose wolves have all left.
    for (let i = this.packs.length - 1; i >= 0; i--)
      if (this.packs[i].wolves.every((w) => w.removed)) this.packs.splice(i, 1);
  }

  /** When the pack last had to do with anybody, as the foes' (`../foes/foes.ts`, D-1580). */
  private noteBlow(w: Wolf): void {
    const { combat, time } = this;
    const kept = w.fighter.out(combat.time) !== null || w.fighter.rooted(combat.time);
    const last = kept ? time : time - (combat.time - w.fighter.lastFight);
    w.pack.lastBlow = Math.max(w.pack.lastBlow, last);
  }

  // Whom they attack (WP-2.198), as the foes do (`../foes/foes.ts`).

  private living(id: string | null): Fighter | null {
    const t = id === null ? undefined : this.combat.fighters.get(id);
    return t && !t.dead ? t : null;
  }

  /** Whom the wolf is after: whoever has angered it most, or else its pack's target; alive. */
  private preyOf(w: Wolf): Fighter | null {
    return this.living(this.combat.angriest(w.id)) ?? this.living(w.pack.target);
  }

  private nextOf(pack: WolfPack): string | null {
    for (const w of pack.wolves) {
      const next = w.removed || !w.fighting ? null : this.combat.angriest(w.id);
      if (next !== null) return next;
    }
    return null;
  }

  /** A chasing wolf turns on whoever has angered it more than its target, between its bites. */
  private turnOn(w: Wolf): void {
    if (w.removed || (w.state !== 'chase' && w.state !== 'held')) return;
    if (w.fighter.target === null || this.biting(w)) return;
    const next = this.combat.angriest(w.id);
    if (next === null || next === w.fighter.target) return;
    this.combat.engage(w.id, next);
    this.startChase(w);
  }

  private rest(w: Wolf, dt: number): void {
    const n = w.n;
    const now = this.time;
    // Look for a player now and then, unless the quiet after a load holds.
    if (this.hunts(w.pack) && now >= w.lookAt && now >= this.quietUntil) {
      w.lookAt = now + this.n.aggro.every;
      const seen = this.spot(w);
      if (seen) {
        this.engage(w, seen);
        return;
      }
    }
    if (w.activity === 'sit' || now < w.pauseUntil) {
      this.drive(w, 0, 0, 0, dt);
      return;
    }
    if (!w.hasGoal) {
      const range = w.pack.range ?? (w.activity === 'sniff' ? n.rest.sniffRadius : n.pack.home);
      const a = w.rolls.range(0, 2 * Math.PI);
      const r = range * Math.sqrt(w.rolls.nextFloat());
      this.offset(w.pack.home, Math.sin(a) * r, Math.cos(a) * r, w.goal);
      w.hasGoal = true;
    }
    const { e, nn, dist } = this.towardDir(w, w.goal);
    const blocked = w.controller.last.blocked !== null && w.speed < 0.05 && now - w.since > 0.5;
    if (dist < n.rest.arrive || blocked) {
      w.hasGoal = false;
      w.pauseUntil = now + w.rolls.range(n.rest.pause[0], n.rest.pause[1]);
      this.drive(w, 0, 0, 0, dt);
      return;
    }
    const speed = w.activity === 'sniff' ? n.speed.sniff : n.speed.roam;
    this.drive(w, e / dist, nn / dist, Math.min(speed, dist * 2), dt);
  }

  /** Whether its wolves attack whom they see now. */
  hunts(pack: WolfPack): boolean {
    return pack.temper === 'hostile' || (pack.temper === 'night' && this.night);
  }

  private howl(w: Wolf): void {
    const t = this.targetOf(w);
    if (t) this.face(w, t);
    this.drive(w, 0, 0, 0, this.n.step);
    if (this.time - w.since < w.n.howl) return;
    // A leader has howled for its pack: it holds back while the pack fights.
    if (w.leader && this.holdsBack(w, 0)) {
      w.pauseUntil = 0;
      this.setState(w, 'hold');
    } else this.startChase(w);
  }

  private chase(w: Wolf, dt: number): void {
    const n = w.n;
    const now = this.time;
    const t = this.targetOf(w);
    if (!t) return this.lostTarget(w);
    if (this.leaves(w)) return;
    const { e, nn, dist } = this.toward(w, t.feet);
    const reach = this.combat.distance(w.fighter, t) <= n.bite.reach;
    if (reach || dist < w.bestDist - n.held.progress) {
      w.bestDist = dist;
      w.bestAt = now;
    }
    if (reach) w.pack.heldTotal = 0;
    if (w.controller.last.blocked !== null) w.blockedAt = now;
    if (!reach && now - w.bestAt > n.held.after && now - w.blockedAt < 0.5) {
      this.setState(w, 'held');
      w.heldAnchor.copy(t.feet);
      w.circleDir = w.index % 2 === 0 ? 1 : -1;
      w.retryAt = now + n.held.retry;
      return;
    }
    const slowed = w.fighter.speedFactor(this.combat.time);
    if (dist > n.spread.near) {
      this.drive(w, e / dist, nn / dist, n.speed.chase * slowed, dt);
      return;
    }
    // Within reach of the slots: each wolf to its own, evenly round the target.
    const engaged = w.pack.wolves.filter((o) => o.fighting && (o.fighter.target ?? t.id) === t.id);
    const k = Math.max(0, engaged.indexOf(w));
    const a = w.pack.slotBase + (2 * Math.PI * k) / Math.max(1, engaged.length);
    const ring = t.spec.radius + w.fighter.spec.radius + n.spread.gap;
    const se = e + Math.sin(a) * ring;
    const sn = nn + Math.cos(a) * ring;
    const sd = Math.hypot(se, sn);
    if (sd < n.spread.hold) {
      this.face(w, t);
      this.drive(w, 0, 0, 0, dt);
      return;
    }
    let de = se / sd;
    let dn = sn / sd;
    // How fast the target goes on ahead of it (m/s): one that does is run straight after.
    const ahead = Math.max(0, along(w.controller, t.velocity, de, dn));
    // Round the target rather than through it: aim off the near side when the slot is behind.
    const round = dist < ring * 2 && (sd > ring || ahead < 1);
    if (round && dist > 0.1 && (se * e + sn * nn) / (sd * dist) > 0.2) {
      const side = e * sn - nn * se > 0 ? 1 : -1;
      de = (de - (side * nn) / dist) / 1.5;
      dn = (dn + (side * e) / dist) / 1.5;
      const l = Math.hypot(de, dn) || 1;
      de /= l;
      dn /= l;
    }
    // It slows as it comes to its slot, and by as much less as the target goes on.
    const speed = Math.min(n.speed.chase * slowed, Math.max(1.5, sd * 4) * slowed + ahead);
    // Close by, the head turns to the target as the feet settle.
    if (sd < 0.8 || reach) this.face(w, t);
    this.drive(w, de, dn, speed, dt, sd < 0.8 || reach);
  }

  private held(w: Wolf, dt: number): void {
    const n = w.n;
    const now = this.time;
    const t = this.targetOf(w);
    if (!t) return this.lostTarget(w);
    if (this.leaves(w)) return;
    d.copy(t.feet).sub(w.heldAnchor);
    if (now >= w.retryAt || d.length() > n.held.moved) {
      this.startChase(w);
      return;
    }
    this.circle(w, t, n.held.standoff, dt);
  }

  /**
   * A leader holding back (WP-2.161): toward its pack's target at a walk, then round it at the
   * standoff, until a wolf of the pack has fallen, no other wolf fights or the time is up.
   */
  private hold(w: Wolf, dt: number): void {
    const h = this.leading.hold;
    const t = this.targetOf(w);
    if (!t) return this.lostTarget(w);
    if (this.leaves(w)) return;
    if (!this.holdsBack(w, this.time - w.since)) return this.startChase(w);
    const { e, nn, dist } = this.toward(w, t.feet);
    if (dist > h.standoff + h.near) {
      const pace = h.pace * w.fighter.speedFactor(this.combat.time);
      this.drive(w, e / dist, nn / dist, pace, dt);
      return;
    }
    this.circle(w, t, h.standoff, dt);
  }

  /** Whether a leader that has held back for `held` s still does. */
  private holdsBack(w: Wolf, held: number): boolean {
    const pack = w.pack;
    if (pack.fallen > 0 || held >= this.leading.hold.for) return false;
    return pack.wolves.some((o) => o !== w && o.fighting);
  }

  /**
   * Whether the wolf leaves the fight now, and it does: hurt, or since its leader has fallen (`rout`)
   * or its pack has gone home (`goHome`). A bite on its way lands first.
   */
  private leaves(w: Wolf): boolean {
    if (this.biting(w)) return false;
    if (w.routed || this.flees(w)) this.startFlee(w);
    else if (w.pack.target === null) this.startReturn(w);
    else return false;
    return true;
  }

  /** Whether the wolf's health sends it running; a leader never flees. */
  private flees(w: Wolf): boolean {
    return !w.leader && w.fighter.health <= w.n.flee.below * w.fighter.spec.health;
  }

  /** Backs off or closes to `standoff` m from `t` and circles it there, turning back where the ground refuses. */
  private circle(w: Wolf, t: Fighter, standoff: number, dt: number): void {
    const n = w.n;
    const now = this.time;
    const { e, nn, dist } = this.toward(w, t.feet);
    if (dist < 1e-3) return this.drive(w, 0, 0, 0, dt);
    const moving = w.controller.input.forward > 0;
    if (moving && w.controller.last.blocked !== null && w.speed < 0.5 && now >= w.pauseUntil) {
      // The ground refuses the circle here: turn back, after a moment's wait.
      w.circleDir = -w.circleDir;
      w.pauseUntil = now + 0.6;
    }
    if (now < w.pauseUntil) {
      this.face(w, t);
      this.drive(w, 0, 0, 0, dt, true);
      return;
    }
    // Back off to the standoff and circle round the target there.
    const ue = e / dist;
    const un = nn / dist;
    const radial = Math.max(-1, Math.min(1, (dist - standoff) * 0.8));
    const te = un * w.circleDir;
    const tn = -ue * w.circleDir;
    const ve = ue * radial + te * 0.7;
    const vn = un * radial + tn * 0.7;
    const l = Math.hypot(ve, vn) || 1;
    const slowed = w.fighter.speedFactor(this.combat.time);
    this.drive(w, ve / l, vn / l, n.speed.circle * Math.min(1, l) * slowed, dt);
  }

  private flee(w: Wolf, dt: number): void {
    const n = w.n;
    const now = this.time;
    if (w.routed) {
      // Its leader fell: away from the pack's target, then home.
      if (now - w.fleeSince >= this.leading.rout) return this.startReturn(w);
      const from = w.pack.target === null ? null : this.combat.fighters.get(w.pack.target);
      if (from && !from.dead) {
        const { e, nn, dist } = this.toward(w, from.feet);
        const speed = n.speed.flee * w.fighter.speedFactor(this.combat.time);
        if (dist > 1e-3) return this.drive(w, -e / dist, -nn / dist, speed, dt);
      }
    } else if (now - w.fleeSince >= n.flee.for) {
      const pack = w.pack;
      const t = this.preyOf(w);
      if (pack.fighting && t) {
        this.combat.engage(w.id, t.id);
        this.startChase(w);
      } else this.startReturn(w);
      return;
    }
    const { e, nn, dist } = this.towardDir(w, w.pack.home);
    if (dist < 3) return this.drive(w, 0, 0, 0, dt);
    this.drive(w, e / dist, nn / dist, n.speed.flee * w.fighter.speedFactor(this.combat.time), dt);
  }

  private goBack(w: Wolf, dt: number): void {
    const n = w.n;
    const { e, nn, dist } = this.towardDir(w, w.pack.home);
    const blocked = w.controller.last.blocked !== null && w.speed < 0.05 && this.time - w.since > 1;
    if (dist < n.rest.arrive * 4 || blocked) {
      // Home: full health, resting again.
      this.combat.mend(w.id);
      w.hasGoal = false;
      w.pauseUntil = this.time + w.rolls.range(n.rest.pause[0], n.rest.pause[1]);
      // Calm a while before it looks for the player again, so a give-up is one.
      w.lookAt = this.time + n.rest.calm;
      this.setState(w, 'rest');
      this.drive(w, 0, 0, 0, dt);
      return;
    }
    this.drive(w, e / dist, nn / dist, Math.min(n.speed.back, dist * 2), dt);
  }

  // --- Transitions --------------------------------------------------------------------------

  /**
   * `w` takes `target`: it howls, and its pack's resting wolves within the assist join. In a
   * pack whose leader rests, the leader howls in its place and every resting wolf joins.
   */
  private engage(w: Wolf, target: string): void {
    const pack = w.pack;
    const n = w.n;
    const t = this.combat.get(target);
    if (pack.target === null || !pack.fighting) {
      pack.target = target;
      pack.chaseStart = w.controller.spot.clone();
      pack.heldTotal = 0;
      pack.fallen = 0;
      pack.lastBlow = this.time;
      // The slots start from the side the pack comes from.
      const { e, nn } = this.toward(w, t.feet);
      pack.slotBase = Math.atan2(-e, -nn);
    }
    const lead = pack.leader !== null && pack.leader.state === 'rest' ? pack.leader : null;
    const howler = lead ?? w;
    this.combat.engage(howler.id, target);
    if (howler.n.howl > 0) {
      this.setState(howler, 'howl');
      this.emit({ type: 'howl', time: this.time, id: howler.id, target });
    } else this.startChase(howler);
    const shy = pack.beast !== null && BEASTS[pack.beast].shy;
    for (const o of pack.wolves) {
      if (o === howler || o.state !== 'rest') continue;
      if (!lead && this.flat(o, w.controller.spot) > n.pack.assist) continue;
      if (shy) {
        // It runs from who struck the other, and comes back.
        o.routed = true;
        this.startFlee(o);
        continue;
      }
      this.combat.engage(o.id, target);
      this.startChase(o);
    }
  }

  /** Whether the wolf's bite is on its way: from its wind-up's announcement until it lands. */
  private biting(w: Wolf): boolean {
    return this.combat.time < w.biteUntil - 1e-9;
  }

  /** Whether it is about to bite a living target: it chases it until that has landed. */
  private staysToBite(w: Wolf): boolean {
    return w.fighting && this.biting(w) && this.targetOf(w) !== null;
  }

  /** The pack's leader `w` fell: its fighting and fleeing wolves run from their target. */
  private rout(pack: WolfPack, w: Wolf): void {
    for (const o of pack.wolves) {
      if (o === w || !(o.fighting || o.state === 'flee')) continue;
      o.routed = true;
      if (!this.staysToBite(o)) this.startFlee(o);
    }
    this.emit({ type: 'rout', time: this.time, id: w.id, pack: pack.id });
  }

  private startChase(w: Wolf): void {
    w.bestDist = Infinity;
    w.bestAt = this.time;
    w.blockedAt = -Infinity;
    w.pauseUntil = 0;
    const prey = w.pack.target === null ? null : (this.preyOf(w)?.id ?? w.pack.target);
    if (prey !== null && w.fighter.target !== prey) this.combat.engage(w.id, prey);
    this.setState(w, 'chase');
  }

  private startFlee(w: Wolf): void {
    this.combat.engage(w.id, null);
    w.fleeSince = this.time;
    this.setState(w, 'flee');
  }

  private startReturn(w: Wolf): void {
    w.routed = false;
    this.combat.engage(w.id, null);
    this.setState(w, 'return');
  }

  /**
   * The combat rules dropped the wolf's target (out of sight for 5 s, under a ledge's edge): within
   * the night's aggro range it keeps to it (it knows where the player went), else it goes home.
   */
  private lostTarget(w: Wolf): void {
    const t = this.preyOf(w);
    if (t && t.feet.distanceTo(w.fighter.feet) <= this.n.aggro.night) {
      this.combat.engage(w.id, t.id);
      return;
    }
    this.startReturn(w);
  }

  /** The pack's fighting and fleeing wolves go home; the fight is over for it. */
  private goHome(pack: WolfPack): void {
    for (const w of pack.wolves)
      if (!this.staysToBite(w) && (w.fighting || w.state === 'flee')) this.startReturn(w);
    pack.target = null;
    pack.chaseStart = null;
    pack.heldTotal = 0;
    pack.fallen = 0;
  }

  private setState(w: Wolf, state: WolfState): void {
    if (w.state === state) return;
    const from = w.state;
    w.state = state;
    w.since = this.time;
    this.emit({ type: 'state', time: this.time, id: w.id, state, from });
  }

  private removeWolf(w: Wolf): void {
    if (w.removed) return;
    w.removed = true;
    this.obstacles?.unfollow?.(w.controller.body);
    this.combat.remove(w.id);
    this.emit({ type: 'gone', time: this.time, id: w.id });
  }

  // --- Seeing and moving --------------------------------------------------------------------

  /** The nearest player-side fighter the wolf sees within its aggro range and is not gray to, or null. */
  private spot(w: Wolf): string | null {
    const range = this.night ? this.n.aggro.night : this.n.aggro.day;
    let best: string | null = null;
    let bestDist = Infinity;
    for (const f of this.combat.fighters.values()) {
      if (f.spec.side !== 'player' || f.dead) continue;
      const dist = f.feet.distanceTo(w.fighter.feet);
      if (dist > range || dist >= bestDist || isGray(f, w.fighter)) continue;
      if (!this.combat.sight(w.fighter, f)) continue;
      best = f.id;
      bestDist = dist;
    }
    return best;
  }

  /** The wolf's target in the fight, alive, or null. */
  private targetOf(w: Wolf): Fighter | null {
    const id = w.fighter.target;
    if (id === null) return null;
    const t = this.combat.fighters.get(id);
    return t && !t.dead ? t : null;
  }

  /** Turns the wolf to face `t` (as fast as it turns). */
  private face(w: Wolf, t: Fighter): void {
    const { e, nn, dist } = this.toward(w, t.feet);
    if (dist > 1e-3) this.turnTo(w, Math.atan2(e, nn), this.n.step);
  }

  private turnTo(w: Wolf, heading: number, dt: number): void {
    const c = w.controller;
    let dh = heading - c.heading;
    dh -= 2 * Math.PI * Math.round(dh / (2 * Math.PI));
    const most = w.n.turnRate * dt;
    c.heading += Math.max(-most, Math.min(most, dh));
  }

  /**
   * One step of the body: heading toward (`de`, `dn`), east and north, at `speed` m/s; `keep`
   * leaves the heading as it is (the wolf faces its target and steps sideways into its slot).
   */
  private drive(w: Wolf, de: number, dn: number, speed: number, dt: number, keep = false): void {
    const c = w.controller;
    const inp = c.input;
    inp.run = true;
    inp.jump = false;
    inp.turn = 0;
    if (speed > 0 && (de !== 0 || dn !== 0)) {
      const want = Math.atan2(de, dn);
      if (keep) {
        // Move toward (de, dn) without turning: split it along and across the heading.
        const s = Math.sin(c.heading);
        const k = Math.cos(c.heading);
        const k2 = speed / w.n.speed.chase;
        inp.forward = (de * s + dn * k) * k2;
        inp.sidestep = (de * k - dn * s) * k2;
      } else {
        this.turnTo(w, want, dt);
        let off = want - c.heading;
        off -= 2 * Math.PI * Math.round(off / (2 * Math.PI));
        // Slow while the head is still turning toward the way; turn on the spot past 70°.
        const ahead = Math.cos(off);
        inp.forward = ahead > 0.34 ? (speed / w.n.speed.chase) * ahead : 0;
        inp.sidestep = 0;
      }
    } else {
      inp.forward = 0;
      inp.sidestep = 0;
    }
    c.step(dt);
  }

  /** Horizontal offset from the wolf to a planet-centered point: east, north (m) and distance. */
  private toward(w: Wolf, p: Readonly<Vec3d>): { e: number; nn: number; dist: number } {
    const spot = w.controller.spot;
    frameAt(spot);
    feet.copy(spot).scale(this.radius + w.controller.height);
    d.copy(p).sub(feet);
    const e = d.dot(east);
    const nn = d.dot(north);
    return { e, nn, dist: Math.hypot(e, nn) };
  }

  /** The same toward a unit direction on the ground. */
  private towardDir(w: Wolf, dir: Readonly<Vec3d>): { e: number; nn: number; dist: number } {
    const spot = w.controller.spot;
    frameAt(spot);
    d.copy(dir).sub(spot).scale(this.radius);
    const e = d.dot(east);
    const nn = d.dot(north);
    return { e, nn, dist: Math.hypot(e, nn) };
  }

  /** The distance over the ground (m) from the wolf to a unit direction. */
  private flat(w: Wolf, dir: Readonly<Vec3d>): number {
    return this.towardDir(w, dir).dist;
  }

  /** The unit direction `e` m east and `nn` m north of `from`, into `out`. */
  private offset(from: Readonly<Vec3d>, e: number, nn: number, out: Vec3d): Vec3d {
    frameAt(from);
    return out
      .copy(from)
      .addScaled(east, e / this.radius)
      .addScaled(north, nn / this.radius)
      .normalize();
  }

  private keep(w: Wolf): void {
    w.prevSpot.copy(w.controller.spot);
    w.prevHeight = w.controller.height;
    w.prevHeading = w.controller.heading;
  }

  /** Puts the wolf's fighter where its body stands. */
  private pose(w: Wolf): void {
    feet.copy(w.controller.spot).scale(this.radius + w.controller.height);
    this.combat.pose(w.id, feet, w.controller.heading);
  }

  private emit(e: WolfEvent): void {
    this.events.push(e);
  }
}
