/**
 * The foes' rules (WP-2.161, P-054): the two-legged foes and the bjära, headless, as fighters of
 * WP-2.126's `Combat`, each moving on its own `CharacterController` over the ground its host
 * passes in, as the wolves do (`../wolves`, whose rules the varg and the jättevarg keep).
 *
 * **The base machine** of every foe on two legs, with its row's numbers (`FoeNumbers`):
 *
 * - **Rest.** Round the group's home: the first stands, unless its host gives the group a range or a
 *   way (D-1714), the others patrol within `group.home` m
 *   at a walk, pausing between goals drawn from the foe's stream.
 * - **Alert.** A player-side fighter within the aggro range (by day, and after sunset, `night`)
 *   that the foe can see (`Combat.sight`, the host's line of sight), or one that strikes a
 *   resting foe: that foe stands and shouts for `shout` s, and every resting foe of its group
 *   within `group.assist` m of it joins the chase at once. Where the chase began is kept for the
 *   leash.
 * - **Chase.** Straight at the target at the row's speed (slowed by _Hamstring cut_); within
 *   `slot.near` m each foe takes its slot, `stand` m from the target, the group's slots side by
 *   side round it from where the group came, and faces the target there. It slows as it comes
 *   there, but keeps up with a target that goes on and is slower than it. The blow is the combat
 *   rules' auto-attack, begun from as far off as the player may begin one, 3.5 m, and it lands
 *   once it is begun (D-1066). For as long as it is on its way the foe goes straight for its
 *   target, up to `stand` m from it, and turns with it, so that a blow does not land from far
 *   away. It neither flees nor goes home before its blow has landed.
 * - **Held** (the wolves' rule, no routing until WP-2.123). A chasing foe that the ground
 *   refuses, or whose target a ledge hides from its place, and that has neither closed in nor been
 *   able to strike for 1.5 s backs off to 5 m and circles there, tries again every 4 s or when the
 *   target moves 2 m, and once its group has been held for 20 s in all the group goes home. A foe whose target the combat rules drop (out of sight for 5 s) keeps to it
 *   within the night's aggro range.
 * - **Flee** (where the row's `flee.below` is over 0). Under that share of its health a foe
 *   drops its target and runs `flee.far` m past its home, away from the target, once a blow it
 *   has begun is over; after `flee.for` s it comes back if its group still fights, else it goes
 *   home. It flees once in a fight.
 * - **Return.** A foe `leash` m from where its group's chase began, a target fallen, or a group
 *   held too long: the group's fighting foes go home at the row's `speed.back`, each to its own
 *   place there, ignoring the player, and stand there with full health, resting again; they
 *   look for the player again after `rest.calm` s.
 * - **Dead.** The combat rules' death: the foe stops, and after `gone` s (its fall and fade, the
 *   view's) it leaves the fight (`Combat.remove`), which clears it as anyone's target.
 *
 * **The kinds.** The rövare is the base machine as it is, on the bodies of all six peoples, told
 * apart by their rows alone: the människa in twos and threes; the dvärg in mail, long to fell and
 * never fleeing; the frostalv fast, light and soon in flight and back; the kobold weak, four or five to
 * a band and all round its target; and the troll alone, never fleeing and slow to turn (2 rad/s).
 * The others run to their places round a target that moves; a lone troll turns where it stands
 * (`slot.keeps`), and begins no blow until it has come round. One who stands or walks round it
 * takes every blow, one who runs round it one way four of five, for they meet again on its other
 * side; one who runs so as to stay at its back is seldom struck. A group is of one people.
 *
 * What another kind adds is an overlay (`FoeOverlay`), registered in `overlays.ts`: hooks before
 * each step, at a sighting, at a blow, at the flight and at every change of state, over the methods
 * of `Foes` marked as the overlays'. The bärsärk, the ulvhedin and the galtbärsärk roar, rage and
 * are spent, and the last charges (`berserk.ts`); the huskarl, badly hurt, turns into a stag
 * (`huskarl.ts`); the draug lies dormant in its ruin, rises, and
 * walks by night (`draug.ts`); the bjära roams, flees, watches and bites when cornered
 * (`bjara.ts`).
 *
 * The host steps the rules (`step`) with the frame's time, which they cut into fixed steps of
 * 1/60 s, and hands them the combat events it drains (`observe`); it reads each foe's pose
 * between its last two steps (`alpha`) and drains the foes' own events (`drain`). Decisions
 * draw from `rng(seed, "nornir-foes").fork(String(attempt))`, forked per group and foe, and
 * nothing reads `Math.random`, so a fight replays from its seed, attempt and inputs.
 */
import { rng, Vec3d } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import type { BodyObstacles, KinematicBody } from '@nickelm/wanderglobe/body';
import { bodyCapsule } from '../character/appearance';
import type { Appearance } from '../character/appearance';
import { capsuleInShape, shapeById } from '../character/shapes';
import type { FigureShape } from '../character/shapes';
import { CharacterController, CHARACTER_TUNING } from '../character/controller';
import type { CharacterGround, CharacterTuning } from '../character/controller';
import { peopleById } from '../character/peoples';
import type { People } from '../character/peoples';
import { arm, isGray } from '../combat';
import type { Combat, CombatEvent, Fighter, FighterSpec } from '../combat';
import { build, guardOf, heaviestAt, PLAIN, trainingWith } from '../classes';
import type { Build, LineId } from '../classes';
import { Company, GROUP } from '../group';
import { attributesOf, trainedRange, WEAPONS, weaponSwing } from '../rules';
import type { Guard, SwingSpec, WeaponTypeId } from '../rules';
import type { FoeEvent, FoeMood, FoeState } from './events';
import { foeKind, kindLabel } from './kinds';
import type { FoeKind, KindId } from './kinds';
import { foeAppearance, foeShape, foeWeapons } from './looks';
import { atLevel, foeRow, FOES, foeVariant } from './numbers';
import type { FoeNumbers, FoeVariant } from './numbers';
import { FOE_OVERLAYS } from './overlays';
import { along, drive, offset, toward, towardDir, turnTo } from './steer';
import type { Offset } from './steer';

/** What a resting foe does: stands at its place, patrols round the group's home, or walks its way. */
export type FoeActivity = 'stand' | 'patrol' | 'way';

/**
 * A kind's own rules over the base machine. Every hook is optional; a kind without an overlay (the
 * rövare) is the base machine as it is. An overlay keeps what it needs per foe in `Foe.own`, moves
 * the foe through the methods of `Foes` marked as the overlays', and changes what the base machine
 * reads: `Foe.pace` and what lies on the fighter (`taken` and `haste`; a shape's clock lays the
 * rest).
 */
export interface FoeOverlay {
  /**
   * Once, when the foe stands at its place: its own record (`Foe.own`), and its first state
   * where that is not rest (the draug's `dormant`).
   */
  spawned?(foe: Foe, foes: Foes): void;
  /**
   * Each step of a living foe, before the base machine. True when the overlay has done the step
   * itself: it has then moved the body (`Foes.drive`, `Foes.halt`), and the base machine does
   * nothing. False leaves the step to the base machine. A state the base machine does not know
   * (`dormant`, `rise`, `watch`, `cornered`) is the overlay's to step.
   */
  step?(foe: Foe, dt: number, foes: Foes): boolean;
  /**
   * A resting foe has seen the player-side fighter `target` within its aggro range. True when
   * the overlay has answered by a change of state (the bjära runs); else the base machine
   * answers: the foe takes it as its target and shouts. Either way the body stands this step:
   * the hook does not move it.
   */
  sighted?(foe: Foe, target: string, foes: Foes): boolean;
  /**
   * A living player-side fighter `by` struck the foe (`how` is `hit`), slowed it (`slow`), or
   * began a blow at it (`windup`), in whatever state it is; a blow that felled it comes too
   * (its fighter is dead by then). True when the overlay has answered; else the base machine
   * answers: a resting foe turns on it.
   */
  struck?(foe: Foe, by: string, foes: Foes, how: 'hit' | 'slow' | 'windup'): boolean;
  /** Whether the foe may flee now, where its row lets it flee at all; true when left out. */
  flees?(foe: Foe, foes: Foes): boolean;
  /** After every change of state, the base machine's too: what the kind keeps with it. */
  changed?(foe: Foe, from: FoeState, foes: Foes): void;
}

export interface FoesOptions {
  combat: Combat;
  /** The ground the foes' bodies stand on (`BodyGround`, with the water's level). */
  ground: CharacterGround;
  /** The planet's radius (m). */
  radius: number;
  seed: WorldSeed;
  /** The attempt the decisions are forked for (D-710). */
  attempt: number;
  /** The table to run on; `FOES` by default. */
  numbers?: typeof FOES;
  /** The kinds' overlays; `FOE_OVERLAYS` by default. */
  overlays?: Partial<Record<KindId, FoeOverlay>>;
  /** What stands on the ground: an `ObstacleField` keeps its records round every foe. */
  obstacles?: FoeObstacles | null;
}

/** The obstacles the foes' bodies meet, told which bodies to keep them round. */
export interface FoeObstacles extends BodyObstacles {
  follow?(body: KinematicBody): void;
  unfollow?(body: KinematicBody): void;
}

/** What a group is spawned with besides its kind and place. */
export interface SpawnOptions {
  /** How many, within the row's `group.min` and `group.max`; the row's `group.usual` if left out. */
  count?: number;
  /** The most there may be, in place of the row's `group.max`: to try a fight with more (WP-2.223). */
  most?: number;
  /** The people of their bodies, one of the kind's; left out, its usual one or a drawn one. */
  people?: string;
  /** Their level, the place's to say (D-1238); the tables' own if left out. */
  level?: number;
  /** The radius (m) round the home that is the group's ruin (the draug's); none if left out. */
  ruin?: number;
  /**
   * The fighter whose friends they are (WP-2.198): on the player's side, members of its group, who go
   * along and do as that says (`../group`). Foes to everybody on that side if left out.
   */
  friendOf?: string;
  /** The line a friend trains, where its class has several; its sheet's if left out. */
  trains?: LineId;
  /** A friend comes in the best gear of its level, or with all that strengthens it on it (D-1441). */
  geared?: boolean;
  strengthened?: boolean;
  /**
   * What its looks and its decisions are drawn by, in place of its turn among the groups spawned: who
   * lives in the world is the same people whenever one comes by.
   */
  key?: string;
  /** How far from where the chase began it follows (m), in place of its row's `leash`. */
  leash?: number;
  /** Nobody stands: all wander this far (m) round the home, in place of its row's. */
  range?: number;
  /** The last of them walks along these at rest (unit directions), there and back. */
  way?: readonly Readonly<Vec3d>[];
}

/** A group: its home, its foes, and the fight it is in. */
export class FoeGroup {
  readonly foes: Foe[] = [];
  /** The fighter the group hunts, null at rest. */
  target: string | null = null;
  /** Where the chase began (unit direction), for the leash; null at rest. */
  chaseStart: Vec3d | null = null;
  /** The bearing from the target toward the group when the chase began (rad from north). */
  slotBase = 0;
  /** Seconds some foe of the group has been held in this chase. */
  heldTotal = 0;
  /** When one of them last struck or was struck, or could not act, in this chase (the rules' clock, s). */
  lastBlow = 0;
  /** How far it follows, where its host says so (m). */
  leash: number | null = null;
  /** How far they wander at rest, where the host says so (m), and the way one of them walks. */
  range: number | null = null;
  way: readonly Readonly<Vec3d>[] = [];

  constructor(
    /** 0, 1, 2, … in the order spawned. */
    readonly id: number,
    readonly kind: FoeKind,
    /** The people of its bodies; null for a body that is no people's. */
    readonly people: People | null,
    /** The group's place (unit direction): a camp, a ruin, a field. */
    readonly home: Vec3d,
    readonly size: number,
    /** The radius (m) round the home that is its ruin, null for none. */
    readonly ruin: number | null,
    readonly rolls: Rng,
    /** Whose friends they are, null for foes. */
    readonly friendOf: string | null = null,
  ) {}

  /** Whether any of its foes is fighting (`Foe.fighting`). */
  get fighting(): boolean {
    for (const f of this.foes) if (f.fighting) return true;
    return false;
  }
}

/** One foe: its body, its fighter and its state. */
export class Foe {
  readonly controller: CharacterController;
  state: FoeState = 'rest';
  mood: FoeMood = 'calm';
  activity: FoeActivity;
  /** On its way: the point it goes to, and whether it is going there (1) or back (-1). */
  leg = { to: 0, by: 1 };
  /** The rules' clock when the state and the mood began (s). */
  since = 0;
  moodSince = 0;
  /** When it joined its group's fight (s); -Infinity out of one. */
  foughtSince = -Infinity;
  /**
   * The share of its row's speeds it moves at in a fight: 1, or what its kind's overlay sets (a
   * rage's 1.25, the spent's 0.6).
   */
  pace = 1;
  /** The shape it is in (`Foes.setShape`), or null for its own body. */
  shape: FigureShape | null = null;
  /** The capsule the combat rules measure (m): its own body's, or the shape's while it is in one. */
  capsule: { readonly radius: number; readonly height: number };
  /** What a friend is, and what it has in its hands now (WP-2.220); null for a foe. */
  of: Build | null = null;
  arms: readonly WeaponTypeId[] = [];
  /** Its kind's overlay's own record of it; the base machine never reads it. */
  own: unknown = null;
  /** Its own place by the group's home (unit direction), where it was put: it comes back to it. */
  readonly post = new Vec3d(0, 0, 1);
  /** The pose of the step before the last, for drawing between the two. */
  readonly prevSpot = new Vec3d(0, 0, 1);
  prevHeight = 0;
  prevHeading = 0;
  /** The rules' clock at its death (s); the foe leaves the fight `gone` s later. */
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
  readonly fleeGoal = new Vec3d(0, 0, 1);
  /** Whether it has fled in this fight: it flees once. */
  fled = false;
  /** Until when its blow's wind-up lasts (the combat rules' clock, s): it keeps to its target. */
  swingUntil = -Infinity;
  /** When it next looks for a player (s). */
  lookAt = 0;

  constructor(
    /** The fighter's id, `foe-<group>-<n>`. */
    readonly id: string,
    readonly group: FoeGroup,
    readonly index: number,
    /** Its row of the table, and the row's numbers. */
    readonly variant: FoeVariant,
    readonly n: FoeNumbers,
    /** Its looks, for the page's figure; null for a body that is no people's. */
    readonly appearance: Appearance | null,
    /** The shape its kind goes into, in the coat that is its own (P-056); null for most. */
    readonly hamn: FigureShape | null,
    /** The capsule of its own body (m). */
    readonly person: { radius: number; height: number },
    readonly fighter: Fighter,
    /** The body's own fastest speed (m/s): what its input is a share of. */
    readonly top: number,
    /** Its own stream; `rolls.fork('outfit')` is its outfit's (`foeOutfit`). */
    readonly rolls: Rng,
    ground: CharacterGround,
    radius: number,
    tuning: CharacterTuning,
  ) {
    this.capsule = person;
    this.controller = new CharacterController(radius, ground);
    this.controller.tuning = tuning;
    // No swimming: no column whose water stands deeper than a wade over its floor.
    const wade = n.body.wade;
    this.controller.gate = (to, floor) => {
      const level = ground.waterLevel?.(to) ?? null;
      return level === null || level - floor <= wade;
    };
    this.activity = index === 0 ? 'stand' : 'patrol';
  }

  get kind(): FoeKind {
    return this.group.kind;
  }

  get people(): People | null {
    return this.group.people;
  }

  /** Seconds from its fall until it is gone. */
  get gone(): number {
    return this.group.friendOf === null ? this.n.gone : GROUP.lies;
  }

  get alive(): boolean {
    return this.state !== 'dead';
  }

  /** In its group's fight: shouting, chasing or held, or in a kind's own fighting state. */
  get fighting(): boolean {
    const s = this.state;
    return s === 'alert' || s === 'chase' || s === 'held' || s === 'rise' || s === 'cornered';
  }

  /** Horizontal speed (m/s) and distance walked (m), for the gait. */
  get speed(): number {
    return this.controller.speed;
  }

  get walked(): number {
    return this.controller.walked;
  }
}

// Scratch, so a step allocates no vectors.
const d = new Vec3d();
const feet = new Vec3d();

/**
 * A foe's auto-attack: its row's teeth, or the rules' swing and blow of the weapons in its hands, at
 * its row's damage a second and with its people's attributes (WP-2.172).
 */
export function foeSwing(
  n: FoeNumbers,
  people: People | null,
  weapons: readonly WeaponTypeId[],
): SwingSpec {
  const { blow, swing } = n;
  if ('interval' in blow) return { ...blow, ...swing };
  if (weapons.length === 0) throw new Error('foes: a weapon’s blow without a weapon');
  const { perSecond } = blow;
  const { class: of, level } = n;
  const attributes =
    of && level
      ? build({ class: of, level, people: people?.id }).attributes
      : attributesOf(people?.id);
  const range = of && level ? trainedRange(trainingWith({ class: of, level }, weapons)) : undefined;
  return weaponSwing({ weapons, attributes, perSecond }, { ...swing, range });
}

/**
 * How a foe defends itself (WP-2.196): one of a class as its class does, in what its row wears; a
 * being of none can be missed, and is as hard to hurt as its level makes it.
 */
export function foeGuard(
  n: FoeNumbers,
  people: People | null,
  weapons: readonly WeaponTypeId[],
): Guard {
  const { class: of, gear, level = PLAIN.level } = n;
  if (!of) return { armor: { weight: 'leather', level } };
  const shield = gear?.offHand === 'shield';
  return guardOf(
    { class: of, level, people: people?.id },
    { weapons, shield, armor: gear?.weight },
  );
}

const twoHanded = (weapons: readonly WeaponTypeId[]): boolean =>
  weapons.some((w) => w === 'bow' || 'bothHands' in WEAPONS[w]);

/** The body's tuning from a row and a capsule: the player's own rules, without jump or swim. */
function bodyTuning(n: FoeNumbers, radius: number, height: number, top: number): CharacterTuning {
  return {
    ...CHARACTER_TUNING,
    walk: n.speed.walk,
    run: top,
    backpedal: 1,
    accel: n.accel,
    turnRate: n.turnRate,
    maxSlope: Math.tan(n.body.climb) + 1e-5,
    slopeProbe: n.body.probe,
    maxStand: Infinity,
    footprint: n.body.footprint,
    stepHeight: n.body.step,
    stepDown: n.body.stepDown,
    jumpHeight: 0,
    bodyHeight: height,
    radius,
    // It never swims (the gate), and a move the ground refuses stops: the held rule reads it.
    swimDepth: Infinity,
    deflect: false,
  };
}

export class Foes {
  readonly numbers: typeof FOES;
  readonly combat: Combat;
  readonly seed: WorldSeed;
  readonly groups: FoeGroup[] = [];
  /** After sunset the foes see the player from farther off, and the draug walks. */
  night = false;
  /** The rules' clock (s). */
  time = 0;
  /**
   * Until when no resting foe looks for the player (the rules' clock, s): the quiet after a load
   * (WP-2.130, D-712). A strike on a resting foe still wakes it.
   */
  quietUntil = -Infinity;
  /** The planet's radius (m). */
  readonly radius: number;
  private readonly ground: CharacterGround;
  private readonly obstacles: FoeObstacles | null;
  private readonly overlays: Partial<Record<KindId, FoeOverlay>>;
  private readonly rolls: Rng;
  private readonly companies = new Map<string, Company>();
  private acc = 0;
  private groupCount = 0;
  private events: FoeEvent[] = [];
  /** What was spawned since the last clear, for the reset: the fallen groups too. */
  private placed: { id: number; kind: KindId; home: Vec3d; opts: SpawnOptions }[] = [];

  constructor(opts: FoesOptions) {
    this.numbers = opts.numbers ?? FOES;
    this.combat = opts.combat;
    this.seed = opts.seed;
    this.ground = opts.ground;
    this.obstacles = opts.obstacles ?? null;
    this.overlays = opts.overlays ?? FOE_OVERLAYS;
    this.radius = opts.radius;
    this.rolls = rng(opts.seed, 'nornir-foes').fork(String(opts.attempt));
  }

  /** Every foe of every group, the fading dead included. */
  get all(): Foe[] {
    return this.groups.flatMap((g) => g.foes);
  }

  /** How far the time since the last step reaches toward the next (0..1), for drawing. */
  get alpha(): number {
    return Math.min(1, this.acc / this.numbers.step);
  }

  /** The foes' events since the last drain, oldest first. */
  drain(): FoeEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  /**
   * A group of `kind` resting round `home` (a unit direction), as fighters of the combat rules,
   * ids `foe-<group>-<n>`. Throws for a kind whose rules are not these: the varg and the
   * jättevarg are the wolves', and a body that is no people's needs its kind's overlay.
   */
  spawn(kind: KindId, home: Readonly<Vec3d>, opts: SpawnOptions = {}): FoeGroup {
    const k = foeKind(kind);
    const overlay = this.overlays[kind];
    if (k.body === 'wolf') throw new Error(`foes: the ${k.name.singular} is the wolves' to spawn`);
    if (k.body !== 'humanoid' && !overlay)
      throw new Error(`foes: the ${k.name.singular} has no rules yet`);
    const usual = k.peoples?.[0];
    const id = this.groupCount;
    const rolls = this.rolls.fork(opts.key ?? String(id));
    const peopleId = opts.people ?? (k.mixed ? rolls.fork('people').pick(k.peoples!) : usual);
    if (k.peoples && (peopleId === undefined || !k.peoples.includes(peopleId)))
      throw new Error(`foes: no ${k.name.singular} of the people ${String(peopleId)}`);
    const people = k.peoples ? peopleById(peopleId!) : null;
    if (k.peoples && !people) throw new Error(`foes: no people ${String(peopleId)}`);
    const variant = foeVariant(kind, people?.id, usual);
    const row = foeRow(kind, people?.id, usual, this.numbers.variants);
    const n: FoeNumbers = opts.level === undefined ? row : atLevel(row, opts.level, people?.id);
    const size = Math.max(
      n.group.min,
      Math.min(Math.max(n.group.max, opts.most ?? 0), Math.round(opts.count ?? n.group.usual)),
    );
    this.groupCount++;
    const group = new FoeGroup(
      id,
      k,
      people,
      home.clone().normalize(),
      size,
      opts.ruin ?? null,
      rolls,
      opts.friendOf ?? null,
    );
    group.leash = opts.leash ?? null;
    group.range = opts.range ?? null;
    group.way = opts.way ?? [];
    const friendly = opts.friendOf !== undefined;
    const top =
      Math.max(n.speed.chase, n.speed.walk, n.speed.back, n.speed.flee, n.speed.circle) *
      this.numbers.burst;
    for (let i = 0; i < size; i++) {
      const fid = `foe-${id}-${i}`;
      const r = group.rolls.fork(String(i));
      const appearance = people ? foeAppearance(k, people, r.fork('looks')) : null;
      const capsule = appearance && people ? bodyCapsule(appearance, people) : n.capsule;
      if (!capsule) throw new Error(`foes: no capsule for ${variant}`);
      const weapons = people ? foeWeapons(k, people, r.fork('outfit')) : [];
      const spec: FighterSpec = {
        id: fid,
        name: kindLabel(k),
        level: n.level ?? PLAIN.level,
        side: friendly ? 'player' : 'hostile',
        health: n.health,
        radius: capsule.radius,
        height: capsule.height,
        regen: n.regen,
        swing: foeSwing(n, people, weapons),
        guard: foeGuard(n, people, weapons),
        ...(friendly ? { vigor: true } : {}),
      };
      const fighter = this.combat.add(spec);
      // Nobody of a people is put through a gap a man has to walk round (`playerBody`).
      const bodyRadius = people
        ? Math.max(CHARACTER_TUNING.radius, capsule.radius)
        : capsule.radius;
      const f = new Foe(
        fid,
        group,
        i,
        variant,
        n,
        appearance,
        foeShape(k, r.fork('shape')),
        capsule,
        fighter,
        top,
        r,
        this.ground,
        this.radius,
        bodyTuning(n, bodyRadius, capsule.height, top),
      );
      // Round the home: a ring, jittered; one alone stands on it.
      const a = (2 * Math.PI * i) / size + r.range(-0.4, 0.4);
      const out = capsule.radius * 3 + r.range(0.5, 2);
      const dist = size === 1 ? 0 : out;
      const dir = offset(
        group.home,
        Math.sin(a) * dist,
        Math.cos(a) * dist,
        this.radius,
        new Vec3d(),
      );
      if (friendly && n.class) {
        f.of = { class: n.class, level: spec.level!, people: people?.id, trains: opts.trains };
        this.outfit(f, weapons, opts);
      }
      f.controller.obstacles = this.obstacles;
      this.obstacles?.follow?.(f.controller.body);
      f.controller.place(dir, r.range(-Math.PI, Math.PI));
      f.controller.body.settle();
      f.post.copy(f.controller.spot);
      f.since = f.moodSince = this.time;
      f.pauseUntil = this.time + r.range(n.rest.pause[0], n.rest.pause[1]);
      f.lookAt = this.time + (i * n.aggro.every) / size;
      if (group.range !== null) f.activity = 'patrol';
      if (group.way.length > 1 && i === size - 1) f.activity = 'way';
      this.keep(f);
      this.pose(f);
      group.foes.push(f);
      this.emit({
        type: 'spawn',
        time: this.time,
        id: fid,
        group: id,
        kind,
        people: people?.id ?? null,
      });
      if (friendly) this.companyOf(opts.friendOf!).add(f);
      overlay?.spawned?.(f, this);
    }
    this.groups.push(group);
    this.placed.push({
      id,
      kind,
      home: group.home.clone(),
      opts: {
        count: size,
        people: people?.id,
        ruin: opts.ruin,
        level: opts.level,
        key: opts.key,
        leash: opts.leash,
        ...(friendly
          ? {
              friendOf: opts.friendOf,
              trains: opts.trains,
              geared: opts.geared,
              strengthened: opts.strengthened,
            }
          : {}),
      },
    });
    return group;
  }

  /**
   * Puts weapons into a friend's hands (WP-2.220): it is armed by its class as the player is, and as
   * well armored as that may be (D-1244).
   */
  rearm(f: Foe, weapons: readonly WeaponTypeId[]): void {
    if (!f.of) return;
    f.arms = weapons;
    const shield = f.n.gear?.offHand === 'shield' && !twoHanded(weapons);
    arm(this.combat, f.id, f.of, { weapons, shield, armor: heaviestAt(f.of) });
  }

  /** Dresses a friend for the fight, with those weapons in hand or the ones it has. */
  outfit(
    f: Foe,
    weapons: readonly WeaponTypeId[] = f.arms ?? [],
    { geared, strengthened }: Pick<SpawnOptions, 'geared' | 'strengthened'> = {},
  ): void {
    if (!f.of) return;
    f.of = { ...f.of, geared };
    this.rearm(f, weapons);
    this.combat.strengthen(f.id, strengthened === true);
  }

  /** Takes every foe out of the fight and the scene. */
  clear(): void {
    for (const g of this.groups) for (const f of g.foes) this.remove(f);
    this.groups.length = 0;
    this.placed = [];
  }

  /**
   * Takes the groups of `kind` out of the fight and the scene, and the fallen ones out of the
   * reset: of `people`'s bodies where one is named; otherwise of the kind's usual people, or all of
   * a kind that is of any (the page puts a kind's group anew and leaves the others as they are).
   */
  dismiss(kind: KindId, people?: string): void {
    const { mixed, peoples } = foeKind(kind);
    const all = mixed && people === undefined;
    const of = people ?? peoples?.[0];
    this.dismissThose((k, who, _of, friend) => !friend && k === kind && (all || who === of));
  }

  /** The same for the groups of `kind` whose home is the place `home`, whatever their people. */
  dismissAt(kind: KindId, home: Readonly<Vec3d>): void {
    const at = home.clone().normalize();
    this.dismissThose(
      (k, _who, of, friend) => !friend && k === kind && of.distanceTo(at) * this.radius < 1,
    );
  }

  /** The group a fighter leads (WP-2.220): its friends, and none at first. */
  companyOf(leader: string): Company {
    let c = this.companies.get(leader);
    if (!c) this.companies.set(leader, (c = new Company(leader, this)));
    return c;
  }

  /** Takes the friends of a fighter out of the fight and the scene. */
  dismissFriends(of: string): void {
    this.dismissThose((_kind, _who, _home, friend) => friend === of);
  }

  /** Takes one friend out of its group, the fight and the scene. */
  dismissFriend(f: Foe): void {
    if (f.group.friendOf !== null) this.dismissGroup(f.group);
  }

  /** Takes one group out of the fight and the scene, and out of the reset. */
  dismissGroup(group: FoeGroup): void {
    const at = this.groups.indexOf(group);
    if (at >= 0) this.groups.splice(at, 1);
    for (const f of group.foes) this.remove(f);
    this.placed = this.placed.filter((p) => p.id !== group.id);
  }

  private dismissThose(
    those: (
      kind: KindId,
      people: string | undefined,
      home: Readonly<Vec3d>,
      friendOf: string | null,
    ) => boolean,
  ): void {
    for (let i = this.groups.length - 1; i >= 0; i--) {
      const g = this.groups[i];
      if (!those(g.kind.id, g.people?.id, g.home, g.friendOf)) continue;
      for (const f of g.foes) this.remove(f);
      this.groups.splice(i, 1);
    }
    this.placed = this.placed.filter(
      (p) => !those(p.kind, p.opts.people, p.home, p.opts.friendOf ?? null),
    );
  }

  /**
   * Every group spawned since the last clear again at its home, resting at full strength, those
   * that fell to the last foe too (the page's reset).
   */
  reset(): void {
    const placed = this.placed;
    this.clear();
    for (const p of placed) this.spawn(p.kind, p.home, p.opts);
  }

  /** No resting foe looks for the player for `seconds` from now (the quiet after a load). */
  quiet(seconds: number): void {
    this.quietUntil = this.time + Math.max(0, seconds);
  }

  /** Seconds of quiet left (0 when the foes look again). */
  get quietLeft(): number {
    return Math.max(0, this.quietUntil - this.time);
  }

  /** How many foes hunt `player`: in their group's fight, it the group's target or theirs (the save rule). */
  hunting(player: string): number {
    let n = 0;
    for (const g of this.groups)
      for (const f of g.foes)
        if (!f.removed && f.fighting && (g.target === player || f.fighter.target === player)) n++;
    return n;
  }

  /**
   * Reads the combat events the host drained: a foe whose blow is announced keeps to its target
   * until it lands, and a resting foe struck by a player turns on it.
   */
  observe(events: readonly CombatEvent[]): void {
    for (const e of events) {
      const curses =
        e.type === 'enchant' &&
        e.target !== e.id &&
        e.does.kind !== 'strengthen' &&
        e.does.kind !== 'wake';
      if (e.type !== 'hit' && e.type !== 'slow' && e.type !== 'windup' && !curses) continue;
      if (e.type === 'windup') {
        const own = this.find(e.id);
        if (own) own.swingUntil = e.time + e.duration;
      }
      const f = this.find(e.target);
      if (!f || !f.alive) continue;
      const by = this.combat.fighters.get(e.id);
      if (!by || by.spec.side !== 'player' || by.dead) continue;
      if (
        this.overlays[f.kind.id]?.struck?.(f, by.id, this, e.type === 'enchant' ? 'slow' : e.type)
      )
        continue;
      if (f.state === 'rest') this.engage(f, by.id);
    }
  }

  /** Runs the rules for `dt` seconds, in fixed steps. */
  step(dt: number): void {
    const h = this.numbers.step;
    this.acc += Math.max(0, Math.min(dt, h * 8));
    while (this.acc >= h - 1e-9) {
      this.acc -= h;
      this.tick(h);
    }
    if (this.acc < 0) this.acc = 0;
  }

  /** The foe with `id`, if it is still in the fight. */
  find(id: string): Foe | undefined {
    for (const g of this.groups) for (const f of g.foes) if (f.id === id && !f.removed) return f;
    return undefined;
  }

  // --- One step -----------------------------------------------------------------------------

  private tick(dt: number): void {
    this.time += dt;
    const now = this.time;
    for (const group of this.groups) {
      const overlay = this.overlays[group.kind.id];
      let held = false;
      for (const f of group.foes) {
        this.keep(f);
        if (f.removed) continue;
        if (f.state !== 'dead' && f.fighter.dead) {
          f.diedAt = now;
          this.setState(f, 'dead');
        }
        if (f.state === 'dead' && !f.fighter.dead) this.setState(f, 'rest');
        if (f.state === 'dead') {
          this.halt(f, dt);
          if (now - f.diedAt >= f.gone) this.remove(f);
        } else if (f.fighter.out(this.combat.time)) {
          // It stands and does nothing, and that is no chase without progress.
          f.bestAt = now;
          this.halt(f, dt);
          if (group.friendOf !== null) this.companyOf(group.friendOf).struggle(f);
        } else {
          if (f.fighter.rooted(this.combat.time)) f.bestAt = now;
          if (group.friendOf !== null) this.companyOf(group.friendOf).step(f, dt);
          else if (!overlay?.step?.(f, dt, this)) this.base(f, dt);
        }
        if (group.friendOf === null) this.turnOn(f);
        if (f.state === 'held') held = true;
        if (f.fighting) this.noteBlow(f);
        if (!f.removed) this.pose(f);
      }
      if (held) group.heldTotal += dt;
      // The leash, a fallen target and a group held too long take the group home.
      if (group.target !== null) {
        // One who fell leaves the fight to whoever else has angered them.
        if (!this.living(group.target)) group.target = this.nextOf(group) ?? group.target;
        let home = !this.living(group.target) || now - group.lastBlow >= this.combat.n.chase.quits;
        for (const f of group.foes) {
          if (home) break;
          if (!f.fighting) continue;
          if (group.heldTotal >= f.n.held.giveUp) home = true;
          else if (group.chaseStart && this.flat(f, group.chaseStart) > (group.leash ?? f.n.leash))
            home = true;
        }
        if (home) this.goHome(group);
        else if (!group.fighting && !group.foes.some((f) => f.state === 'flee')) {
          group.target = null;
          group.chaseStart = null;
        }
      }
    }
    // Groups whose foes have all left.
    for (let i = this.groups.length - 1; i >= 0; i--)
      if (this.groups[i].foes.every((f) => f.removed)) this.groups.splice(i, 1);
  }

  /** A group that reaches nobody and is reached by nobody gives up after a while (D-1580). */
  private noteBlow(f: Foe): void {
    const { combat, time } = this;
    // Whatever keeps it from acting is not its own want of success.
    const kept = f.fighter.out(combat.time) !== null || f.fighter.rooted(combat.time);
    const last = kept ? time : time - (combat.time - f.fighter.lastFight);
    f.group.lastBlow = Math.max(f.group.lastBlow, last);
  }

  // --- Whom they attack (WP-2.198) ----------------------------------------------------------

  private living(id: string | null): Fighter | null {
    const t = id === null ? undefined : this.combat.fighters.get(id);
    return t && !t.dead ? t : null;
  }

  /** Whom the foe is after: whoever has angered it most, or else its group's target; alive. */
  private preyOf(f: Foe): Fighter | null {
    return this.living(this.combat.angriest(f.id)) ?? this.living(f.group.target);
  }

  /** Whom those of the group that fight are angriest at, for when its target has fallen. */
  private nextOf(group: FoeGroup): string | null {
    for (const f of group.foes) {
      const next = f.removed || !f.fighting ? null : this.combat.angriest(f.id);
      if (next !== null) return next;
    }
    return null;
  }

  /** A chasing foe turns on whoever has angered it more than its target, between its blows. */
  private turnOn(f: Foe): void {
    if (f.state !== 'chase' && f.state !== 'held') return;
    if (f.fighter.target === null || f.fighter.charging || this.striking(f)) return;
    const next = this.combat.angriest(f.id);
    if (next === null || next === f.fighter.target) return;
    this.combat.engage(f.id, next);
    this.startChase(f);
  }

  /** The base machine's step of a living foe. */
  private base(f: Foe, dt: number): void {
    switch (f.state) {
      case 'rest':
        this.rest(f, dt);
        break;
      case 'alert':
        this.alert(f, dt);
        break;
      case 'chase':
        this.chase(f, dt);
        break;
      case 'held':
        this.held(f, dt);
        break;
      case 'flee':
        this.flee(f, dt);
        break;
      case 'return':
        this.goBack(f, dt);
        break;
      default:
        // A kind's own state that its overlay left to the base machine: it stands.
        this.halt(f, dt);
    }
  }

  private rest(f: Foe, dt: number): void {
    const n = f.n;
    const now = this.time;
    const seen = this.sees(f);
    if (seen) {
      if (!this.overlays[f.kind.id]?.sighted?.(f, seen, this)) this.engage(f, seen);
      // Whatever the answer, the body stands this step.
      this.halt(f, dt);
      return;
    }
    if (f.activity === 'stand' || now < f.pauseUntil) {
      this.halt(f, dt);
      return;
    }
    const { way } = f.group;
    if (!f.hasGoal) {
      if (f.activity === 'way') f.goal.copy(way[f.leg.to]);
      else {
        const a = f.rolls.range(0, 2 * Math.PI);
        const r = (f.group.range ?? n.group.home) * Math.sqrt(f.rolls.nextFloat());
        offset(f.group.home, Math.sin(a) * r, Math.cos(a) * r, this.radius, f.goal);
      }
      f.hasGoal = true;
    }
    const { e, nn, dist } = this.towardDir(f, f.goal);
    const blocked = f.controller.last.blocked !== null && f.speed < 0.05 && now - f.since > 0.5;
    if (dist < n.rest.arrive || blocked) {
      f.hasGoal = false;
      if (f.activity === 'way') {
        // At either end, and where something stands in its way, it rests a while and turns.
        const { leg } = f;
        const turns = blocked || !way[leg.to + leg.by];
        if (turns) leg.by = -leg.by;
        leg.to = Math.max(0, Math.min(way.length - 1, leg.to + leg.by));
        if (!turns) return this.rest(f, dt);
      }
      f.pauseUntil = now + f.rolls.range(n.rest.pause[0], n.rest.pause[1]);
      this.halt(f, dt);
      return;
    }
    this.drive(f, e / dist, nn / dist, Math.min(n.speed.walk, dist * 2), dt);
  }

  private alert(f: Foe, dt: number): void {
    const t = this.targetOf(f);
    if (t) this.face(f, t);
    this.halt(f, dt);
    if (this.time - f.since >= f.n.shout) this.startChase(f);
  }

  private chase(f: Foe, dt: number): void {
    const n = f.n;
    const now = this.time;
    const t = this.targetOf(f);
    if (!t) return this.lostTarget(f);
    if (this.leaves(f)) return;
    const striking = this.striking(f);
    const { e, nn, dist } = this.toward(f, t.feet);
    // Whether it can strike from here: a ledge's edge may hide the target within its reach.
    const reach =
      this.combat.distance(f.fighter, t) <= n.swing.reach && this.combat.sight(f.fighter, t);
    // The held rule does not count the time its blow is on its way as a chase.
    if (reach || striking || dist < f.bestDist - n.held.progress) {
      f.bestDist = dist;
      f.bestAt = now;
    }
    if (reach) f.group.heldTotal = 0;
    if (f.controller.last.blocked !== null) f.blockedAt = now;
    if (!reach && now - f.bestAt > n.held.after && now - f.blockedAt < 0.5) {
      this.setState(f, 'held');
      f.heldAnchor.copy(t.feet);
      f.circleDir = f.index % 2 === 0 ? 1 : -1;
      f.retryAt = now + n.held.retry;
      return;
    }
    const pace = f.pace * f.fighter.speedFactor(this.combat.time);
    if (dist > n.slot.near) {
      this.drive(f, e / dist, nn / dist, n.speed.chase * pace, dt);
      return;
    }
    // Close by, each foe to its own slot: side by side round the target from where they came.
    const { angle, engaged } = this.slot(f);
    // Alone, one whose row says so has its place where it stands: it turns after a target that
    // goes round it, and does not run round with it. So has everyone with a blow on its way: it
    // goes straight for its target, however hurt it is, and stands once it is there.
    const stays = (striking || (n.slot.keeps === true && engaged === 1)) && dist > 0.1;
    const a = stays ? Math.atan2(-e, -nn) : angle;
    const ring = t.spec.radius + f.fighter.spec.radius + n.stand;
    const se = e + Math.sin(a) * ring;
    const sn = nn + Math.cos(a) * ring;
    const sd = Math.hypot(se, sn);
    if (sd < n.slot.hold || (striking && dist < ring)) {
      // At its place and yet it cannot strike, below a ledge's edge: that is as held as at a wall.
      if (!reach) f.blockedAt = now;
      this.face(f, t);
      this.halt(f, dt);
      return;
    }
    let de = se / sd;
    let dn = sn / sd;
    // How fast the target goes on ahead of it (m/s): one that does is run straight after.
    const ahead = Math.max(0, along(f.controller, t.velocity, de, dn));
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
    // It slows as it comes to its slot, and by as much less as the target goes on: one that backs
    // away from a foe that is faster is caught up with.
    const speed = Math.min(n.speed.chase * pace, Math.max(1.5, sd * 4) * pace + ahead);
    // Close by, the body turns to the target as the feet settle.
    const near = sd < 0.8 || reach;
    if (near) this.face(f, t);
    this.drive(f, de, dn, speed, dt, near);
  }

  private held(f: Foe, dt: number): void {
    const n = f.n;
    const now = this.time;
    const t = this.targetOf(f);
    if (!t) return this.lostTarget(f);
    if (this.leaves(f)) return;
    d.copy(t.feet).sub(f.heldAnchor);
    if (now >= f.retryAt || d.length() > n.held.moved) {
      this.startChase(f);
      return;
    }
    const { e, nn, dist } = this.toward(f, t.feet);
    if (dist < 1e-3) return this.halt(f, dt);
    const moving = f.controller.input.forward > 0;
    if (moving && f.controller.last.blocked !== null && f.speed < 0.5 && now >= f.pauseUntil) {
      // The ground refuses the circle here: turn back, after a moment's wait.
      f.circleDir = -f.circleDir;
      f.pauseUntil = now + 0.6;
    }
    if (now < f.pauseUntil) {
      this.face(f, t);
      this.halt(f, dt);
      return;
    }
    // Back off to the standoff and circle round the target there.
    const ue = e / dist;
    const un = nn / dist;
    const radial = Math.max(-1, Math.min(1, (dist - n.held.standoff) * 0.8));
    const te = un * f.circleDir;
    const tn = -ue * f.circleDir;
    const ve = ue * radial + te * 0.7;
    const vn = un * radial + tn * 0.7;
    const l = Math.hypot(ve, vn) || 1;
    const pace = f.pace * f.fighter.speedFactor(this.combat.time);
    this.drive(f, ve / l, vn / l, n.speed.circle * Math.min(1, l) * pace, dt);
  }

  private flee(f: Foe, dt: number): void {
    const n = f.n;
    const now = this.time;
    if (now - f.fleeSince >= n.flee.for) {
      const group = f.group;
      const t = this.preyOf(f);
      if (group.fighting && t) {
        this.combat.engage(f.id, t.id);
        this.startChase(f);
      } else this.startReturn(f);
      return;
    }
    const { e, nn, dist } = this.towardDir(f, f.fleeGoal);
    if (dist < 1.5) return this.halt(f, dt);
    const pace = f.pace * f.fighter.speedFactor(this.combat.time);
    this.drive(f, e / dist, nn / dist, n.speed.flee * pace, dt);
  }

  private goBack(f: Foe, dt: number): void {
    const n = f.n;
    // Each to its own place by the home, so a group does not come to stand on one spot.
    const { e, nn, dist } = this.towardDir(f, f.post);
    const blocked = f.controller.last.blocked !== null && f.speed < 0.05 && this.time - f.since > 1;
    if (dist < n.rest.arrive * 4 || blocked) {
      // Home: full health, resting again.
      this.combat.mend(f.id);
      f.hasGoal = false;
      f.pauseUntil = this.time + f.rolls.range(n.rest.pause[0], n.rest.pause[1]);
      // Calm a while before it looks for the player again, so a give-up is one.
      f.lookAt = this.time + n.rest.calm;
      this.halt(f, dt);
      this.setState(f, 'rest');
      return;
    }
    this.drive(f, e / dist, nn / dist, Math.min(n.speed.back, dist * 2), dt);
  }

  /**
   * Whether the foe leaves the fight now, and it does: it flees, or goes home after its group, which
   * has gone while its blow was on its way (`goHome`). Until that has landed it does neither.
   */
  private leaves(f: Foe): boolean {
    if (this.striking(f)) return false;
    if (f.group.target === null) this.startReturn(f);
    else if (this.wouldFlee(f)) this.startFlee(f);
    else return false;
    return true;
  }

  /** Whether the base machine sends the foe fleeing now: its row, its health and its overlay. */
  private wouldFlee(f: Foe): boolean {
    const below = f.n.flee.below;
    if (below <= 0 || f.fled || f.fighter.health > below * f.fighter.spec.health) return false;
    return this.overlays[f.kind.id]?.flees?.(f, this) ?? true;
  }

  /**
   * The combat rules dropped the foe's target (out of sight for 5 s): within the night's aggro
   * range it keeps to it (it knows where the player went), else it goes home.
   */
  private lostTarget(f: Foe): void {
    const t = this.preyOf(f);
    if (t && t.feet.distanceTo(f.fighter.feet) <= f.n.aggro.night) {
      this.combat.engage(f.id, t.id);
      return;
    }
    this.startReturn(f);
  }

  private remove(f: Foe): void {
    if (f.removed) return;
    f.removed = true;
    if (f.group.friendOf !== null) this.companyOf(f.group.friendOf).drop(f);
    this.obstacles?.unfollow?.(f.controller.body);
    this.combat.remove(f.id);
    this.emit({ type: 'gone', time: this.time, id: f.id });
  }

  private keep(f: Foe): void {
    f.prevSpot.copy(f.controller.spot);
    f.prevHeight = f.controller.height;
    f.prevHeading = f.controller.heading;
  }

  /** Puts the foe's fighter where its body stands. */
  private pose(f: Foe): void {
    feet.copy(f.controller.spot).scale(this.radius + f.controller.height);
    this.combat.pose(f.id, feet, f.controller.heading);
  }

  // --- The overlays' ------------------------------------------------------------------------
  // What a kind's overlay moves a foe with; the base machine uses the same.

  /** Sets the foe's state, tells the host and the kind's overlay (`changed`). */
  setState(f: Foe, state: FoeState): void {
    if (f.state === state) return;
    const from = f.state;
    f.state = state;
    f.since = this.time;
    if (state === 'rest') {
      // The fight is over for it.
      f.foughtSince = -Infinity;
      f.fled = false;
    }
    this.emit({ type: 'state', time: this.time, id: f.id, state, from });
    this.overlays[f.kind.id]?.changed?.(f, from, this);
  }

  /** Sets the foe's mood and tells the host. */
  setMood(f: Foe, mood: FoeMood): void {
    if (f.mood === mood) return;
    const from = f.mood;
    f.mood = mood;
    f.moodSince = this.time;
    this.emit({ type: 'mood', time: this.time, id: f.id, mood, from });
  }

  /**
   * Puts the foe into a shape, or back into its own body with null, and tells the host. The
   * combat rules measure the body it has now: a beast as tall as the person was, and mostly a
   * little broader, so that it reaches and is reached a little farther off (D-1029). What it walks
   * with stays the person's: a body that grew would stand in a wall.
   */
  setShape(f: Foe, shape: FigureShape | null): void {
    const from = f.shape;
    if (from === shape) return;
    f.shape = shape;
    const beast = shape && shapeById(shape.id);
    f.capsule = beast ? capsuleInShape(beast, f.person.height) : f.person;
    Object.assign(f.fighter.spec, f.capsule);
    this.emit({ type: 'shape', time: this.time, id: f.id, shape, from });
  }

  /** Tells the host of something coming `duration` s ahead: the roar before a rage, the rise. */
  telegraph(f: Foe, what: 'rouse' | 'rise', duration: number): void {
    this.emit({ type: 'telegraph', time: this.time, id: f.id, what, duration });
  }

  /**
   * The foe's look for a player, every `aggro.every` s: the nearest living player-side fighter
   * it sees within `range` m (the row's aggro range by day or night if left out), or null; null
   * too between looks and in the quiet after a load.
   */
  sees(f: Foe, range = this.night ? f.n.aggro.night : f.n.aggro.day): string | null {
    const now = this.time;
    if (now < f.lookAt || now < this.quietUntil) return null;
    f.lookAt = now + f.n.aggro.every;
    return this.spot(f, range);
  }

  /**
   * The nearest living player-side fighter the foe sees within `range` m, or null. It leaves alone
   * whoever it is gray to (D-1581).
   */
  spot(f: Foe, range: number): string | null {
    if (!this.hunts(f)) return null;
    let best: string | null = null;
    let bestDist = Infinity;
    for (const o of this.combat.fighters.values()) {
      if (o.spec.side !== 'player' || o.dead) continue;
      const dist = o.feet.distanceTo(f.fighter.feet);
      if (dist > range || dist >= bestDist || isGray(o, f.fighter)) continue;
      if (!this.combat.sight(f.fighter, o)) continue;
      best = o.id;
      bestDist = dist;
    }
    return best;
  }

  /** Whether it attacks unasked now. */
  hunts(f: Foe): boolean {
    return this.night || !f.kind.nightly;
  }

  /** Whether the foe's blow is on its way: from its wind-up's announcement until it lands. */
  striking(f: Foe): boolean {
    return this.combat.time < f.swingUntil - 1e-9;
  }

  /** The foe's target in the fight, alive, or null. */
  targetOf(f: Foe): Fighter | null {
    const id = f.fighter.target;
    if (id === null) return null;
    const t = this.combat.fighters.get(id);
    return t && !t.dead ? t : null;
  }

  /**
   * Opens the group's fight at `f`, where the group is in none: `target` is the group's, the
   * chase's start for the leash is where `f` stands, and the slots start from its side. True
   * when the fight was opened here; false where the group fights already (its target stays).
   * It changes no foe's state: a kind's overlay opens the fight for a state of its own (the
   * draug's `rise`, the bjära's `cornered`), `engage` for the base machine's.
   */
  open(f: Foe, target: string): boolean {
    const group = f.group;
    if (group.target !== null && group.fighting) return false;
    const t = this.combat.get(target);
    group.target = target;
    group.chaseStart = f.controller.spot.clone();
    group.heldTotal = 0;
    group.lastBlow = this.time;
    // The slots start from the side the group comes from.
    const { e, nn } = this.toward(f, t.feet);
    group.slotBase = Math.atan2(-e, -nn);
    return true;
  }

  /**
   * The group's fight is over without a way home (a bjära runs): no target, no chase start. The
   * foes' states are the caller's.
   */
  close(group: FoeGroup): void {
    group.target = null;
    group.chaseStart = null;
    group.heldTotal = 0;
  }

  /**
   * `f` takes `target`. Where its group is not in a fight yet, the fight begins here: `f` shouts
   * (`alert`), and the group's resting foes within the assist join the chase at once. Where the
   * group fights already, `f` joins the chase. With `shout` false the fight begins without the
   * shout (a draug has risen already): `f` chases at once.
   */
  engage(f: Foe, target: string, shout = true): void {
    const group = f.group;
    const first = this.open(f, target);
    this.combat.engage(f.id, group.target ?? target);
    if (!first) return this.startChase(f);
    f.foughtSince = this.time;
    if (shout) {
      // It shouts before it strikes: no blow of its own begins while the shout lasts.
      f.fighter.swingAt = Math.max(f.fighter.swingAt, this.combat.time + f.n.shout);
      this.setState(f, 'alert');
      this.emit({ type: 'shout', time: this.time, id: f.id, target });
    } else this.startChase(f);
    for (const o of group.foes) {
      if (o === f || o.state !== 'rest') continue;
      if (this.flat(o, f.controller.spot) > f.n.group.assist) continue;
      this.startChase(o);
    }
  }

  /** `f` chases its group's target from now. */
  startChase(f: Foe): void {
    f.bestDist = Infinity;
    f.bestAt = this.time;
    f.blockedAt = -Infinity;
    f.pauseUntil = 0;
    if (f.foughtSince === -Infinity) f.foughtSince = this.time;
    const prey = f.group.target === null ? null : (this.preyOf(f)?.id ?? f.group.target);
    if (prey !== null && f.fighter.target !== prey) this.combat.engage(f.id, prey);
    this.setState(f, 'chase');
  }

  /**
   * `f` drops its target and runs: `flee.far` m past its home, away from the target, or away
   * from it where the target stands on the home.
   */
  startFlee(f: Foe): void {
    const t = this.targetOf(f);
    const home = this.towardDir(f, f.group.home);
    let ue = 0;
    let un = 0;
    if (t) {
      const from = this.toward(f, t.feet);
      ue = home.e - from.e;
      un = home.nn - from.nn;
      if (Math.hypot(ue, un) < 1) {
        ue = -from.e;
        un = -from.nn;
      }
    }
    const l = Math.hypot(ue, un);
    if (l < 1e-3) {
      // No telling where from: the way it is not facing.
      ue = -Math.sin(f.controller.heading);
      un = -Math.cos(f.controller.heading);
    } else {
      ue /= l;
      un /= l;
    }
    offset(f.group.home, ue * f.n.flee.far, un * f.n.flee.far, this.radius, f.fleeGoal);
    this.combat.engage(f.id, null);
    f.fleeSince = this.time;
    f.fled = true;
    this.setState(f, 'flee');
  }

  /** `f` drops its target and goes home. */
  startReturn(f: Foe): void {
    this.combat.engage(f.id, null);
    this.setState(f, 'return');
  }

  /**
   * The group's fighting and fleeing foes go home; the fight is over for it. One whose blow is on
   * its way to a living target keeps to it until that has landed, and goes then (`leaves`).
   */
  goHome(group: FoeGroup): void {
    for (const f of group.foes) {
      if (f.fighting && this.striking(f) && this.targetOf(f)) continue;
      if (f.fighting || f.state === 'flee') this.startReturn(f);
    }
    this.close(group);
  }

  /**
   * Its slot round the group's target: from which side it is to come at it (rad, clockwise from
   * north), and how many of the group are in the fight.
   */
  slot(f: Foe): { angle: number; engaged: number } {
    let k = 0;
    let engaged = 0;
    for (const o of f.group.foes) {
      // Those at another target have their places there.
      if (!o.fighting || (o.fighter.target ?? f.fighter.target) !== f.fighter.target) continue;
      if (o === f) k = engaged;
      engaged++;
    }
    const spacing = Math.min(f.n.slot.spacing, (2 * Math.PI) / Math.max(1, engaged));
    return { angle: f.group.slotBase + (k - (engaged - 1) / 2) * spacing, engaged };
  }

  /** Turns the foe to face `t`, as fast as it turns. */
  face(f: Foe, t: Fighter): void {
    const { e, nn, dist } = this.toward(f, t.feet);
    if (dist > 1e-3) turnTo(f.controller, Math.atan2(e, nn), f.n.turnRate, this.numbers.step);
  }

  /**
   * One step of the foe's body: heading toward (`de`, `dn`), east and north, at `speed` m/s;
   * `keep` leaves the heading as it is (it faces its target and steps sideways into its slot).
   */
  drive(f: Foe, de: number, dn: number, speed: number, dt: number, keep = false): void {
    drive(f.controller, de, dn, speed, f.top, f.n.turnRate, dt, keep);
  }

  /** One step of the foe's body standing where it is. */
  halt(f: Foe, dt: number): void {
    drive(f.controller, 0, 0, 0, f.top, f.n.turnRate, dt);
  }

  /** The offset from the foe to a planet-centered point: east, north (m) and distance. */
  toward(f: Foe, p: Readonly<Vec3d>): Offset {
    return toward(f.controller, p, this.radius);
  }

  /** The same toward a unit direction on the ground. */
  towardDir(f: Foe, dir: Readonly<Vec3d>): Offset {
    return towardDir(f.controller, dir, this.radius);
  }

  /** The distance over the ground (m) from the foe to a unit direction. */
  flat(f: Foe, dir: Readonly<Vec3d>): number {
    return towardDir(f.controller, dir, this.radius).dist;
  }

  /** Hands the host an event. */
  emit(e: FoeEvent): void {
    this.events.push(e);
  }
}
