/**
 * The slice's combat rules (P-048, section 5; D-054, D-706, D-707, D-716): tab-target and
 * stick-and-face, minimal and replaceable by phase 5's P-003 and P-004.
 *
 * Headless (D-083, Rule 6): it imports only the engine's `/core` and `/edits` and knows the
 * fighters by what its host tells it each frame, their feet (planet-centered, m) and heading
 * (`pose`). The host asks for actions (`tab`, `select`, `clear`, `use`), runs the clock
 * (`step`) and drains the events (`drain`), which its view draws.
 *
 * - **Targets.** Tab cycles the hostiles in a 90° cone ahead within 40 m, nearest first; a click
 *   selects any fighter (`select`); Escape clears. A target out of sight for 5 s is dropped
 *   (`sight`, the host's line of sight; always clear by default).
 * - **Facing and reach.** Every attack needs its target in the front 180° and within 3.5 m
 *   between the bodies' surfaces as it begins; otherwise it does not fire and the refusal says why.
 * - **Auto-attack.** A swing of the weapon while a hostile target is selected, faced, in reach
 *   and in sight, every so many seconds as the rules of attributes and swings have it (`../rules`,
 *   WP-2.172): by the weapon's speed, quickness and haste, never under 1.5 s. The swing's timer
 *   runs on while it waits, so the first blow after closing in lands at once.
 * - **The global cooldown** (1.5 s) follows every ability; vigor (100, 10 a second back) pays
 *   for _Strike_ and _Hamstring cut_; _Second wind_ has its own 45 s cooldown.
 * - **Styles with the swing** (WP-2.173, D-1038, D-1067), the other rule for _Strike_ and _Hamstring
 *   cut_, on trial (`styles`). `use` holds the style for the next swing, the same again lets it go,
 *   and another takes its place: it strikes nothing, asks for no target and starts no cooldown. The
 *   auto-attack goes by its own rules and its own timer; as it begins a swing the held style goes
 *   with it, in one blow. It costs vigor for each second of that swing, after haste (D-1068), so a
 *   change of weapon, haste or shape while it is held changes what it will cost; what it costs is
 *   settled as the swing begins, paid as the blow lands, and not where that comes to nothing. A style
 *   chosen while a blow is under way waits for the next. A target lost, cleared or changed and another
 *   weapon in hand leave it held; death, a revival and a change of the rule let it go.
 * - **Wind-ups** (D-1066). Whether a blow may be struck is settled as it begins. It is announced
 *   (`windup`) and lands its wind-up later, wherever its target has gone meanwhile and whichever way
 *   the striker faces by then: the wind-up is the time the drawing needs from the start of a swing to
 *   the hit. It comes to nothing only if its striker falls first or one of the two is stood up anew
 *   (`interrupted`, `revive`), or if its target is dead already (`targetDead`).
 * - **What lies on a fighter** (WP-2.161). Its own rules may multiply the damage it deals and takes
 *   (`Fighter.dealt`, `taken`) and hasten or slow its auto-attack (`haste`, a fraction). What
 *   hastens it shortens the swing and never the wind-up.
 * - **Shapes** (D-1040). While a fighter is `critical`, every hit it lands is a critical one, a
 *   plain blow or an ability alike: a tenth to the whole of the blow comes on top, by a draw of its
 *   own, and the hit's event says so. Nobody has them by chance; who is in a shape has them, in
 *   whichever (`shapeClock.ts`). The bear's gift is `might`, a heavier blow of the weapon, which no
 *   ability has a part in; the wolf's is `swift`, more haste. The stag, the huskarl's, has none of
 *   this but `hale`, more health (D-1205).
 * - **The charge** (WP-2.170, D-1070), the boar's gift: a rush at one target, for any fighter that
 *   has `charges`. `charge` begins it at a hostile target that is ahead, in sight and 7 to 23 m
 *   off, and takes one of them. The rules hold it to that target: it ends as the target falls or
 *   leaves, as the charger takes another, falls or is stood up anew, or after 3 s. Who moves the
 *   body does so at the charge's own speed (`rush`, `../character/rush.ts`) and tells its end
 *   (`endCharge`): at the target, or where the ground lets it no farther. While it lasts nothing
 *   holds the charger (`Fighter.unstoppable`): a slow already on it has no effect until it is over,
 *   and one that lands does not take (`immune`), though the damage beside it does. It gives no
 *   damage of its own and touches no swing.
 * - **Health.** Back at 2% a second once 6 s have passed without damage dealt or taken; at
 *   zero the fighter falls (`death`). A fighter with `rise` stands again at full health after
 *   that many seconds (the training dummy); the player waits for its host's `revive`.
 *
 * - **Avoiding a blow** (WP-2.196; `../rules/defense.ts`). As a blow lands on one that has a guard
 *   (`FighterSpec.guard`), it may be evaded, parried or blocked, in that order and only from before (a light tank evades from every side),
 *   or miss. One in a bärsärk's shape does none of the first three (`unguarded`). A blow that comes to
 *   nothing so has done nothing at all, and the style that went with it is paid for all the same.
 *   One that lands is the lighter for armor and level (`armorFactor`).
 *
 * - **Styles of the lines** (WP-2.197; `../classes/styles.ts`). A fighter with styles (`spec.styles`)
 *   holds one for its next swing (`useStyle`), if its opening is there: a place about the foe, its own
 *   last defense against that foe, or the style before it, landed with the swing before. A defense and
 *   a style landed open what follows them until the next swing begins. A style may wound, slow the
 *   swing, snare or stun. One who is stunned neither moves, strikes nor defends itself.
 *
 * - **Spells** (WP-2.206) are in `casting.ts`: how a cast is begun, interrupted and let go. Mana pays for
 *   them, and comes back slowly in a fight and faster out of one.
 *
 * **Rolls** (D-710) come from `rng(seed, "nornir-combat").fork(String(attempt))`, one draw per
 * blow at its impact and one more for a critical hit, so the same seed, attempt and inputs replay
 * the same fight in tests and CI. The chances of avoiding a blow draw from a fork of their own.
 * Every number is in `numbers.ts`.
 */
import { Vec3d, rng } from '@nickelm/wanderglobe/core';
import type { Rng, WorldSeed } from '@nickelm/wanderglobe/core';
import { localFrame } from '@nickelm/wanderglobe/edits';
import {
  armorFactor,
  attributeShare,
  blockChance,
  criticalFactor,
  DEFENSE,
  evadeChance,
  explainSwing,
  hasted,
  parryChance,
  styleDamage,
  styleVigor,
  RULES,
  attributeFactor,
  weakened,
  quicknessFactor,
  secondShare,
  weaponSeconds,
} from '../rules';
import type { Avoided, Guard, SwingAccount, SwingSpec } from '../rules';
import { CARES, HOLDS, LEVELS, PLAIN, readiness, SICKNESS } from '../classes';
import type { Care, ClassId, LineStyle, LineStyleId, Spell, SpellId } from '../classes';
import { Casting } from './casting';
import type { Cast } from './casting';
import { spread } from './heals';
import { holding, isReadiness } from './strengths';
import { Charmed, Charms } from './charms';
import { Held, Holds } from './holds';
import { Ailments, Ills } from './ills';
import { refusalText } from './events';
import type {
  ChargeEnd,
  CombatAction,
  CombatEvent,
  HeldHow,
  HeldStyle,
  Refusal,
  SprintEnd,
  TargetHow,
} from './events';
import { COMBAT, isStyle } from './numbers';
import type { AbilityId, AttackId, CombatNumbers, StyleId, StyleMode } from './numbers';
import { NO_SHAPE } from './shapeClock';
import { playerSwing } from './weapon';

/**
 * What a style of a line waits for, as an interface offers them: nothing, a place about the foe, one's
 * own defense, or the style before it.
 */
export const STYLE_SLOTS = ['plain', 'place', 'answer', 'follow'] as const;
export type StyleSlot = (typeof STYLE_SLOTS)[number];

export const slotOf = ({ opens }: LineStyle): StyleSlot => {
  if (typeof opens === 'object') return 'follow';
  if (opens === 'any') return 'plain';
  return opens === 'block' || opens === 'parry' || opens === 'evade' ? 'answer' : 'place';
};

/** Which defense opens which style. */
const ANSWERS = { blocked: 'block', parried: 'parry', evaded: 'evade' } as const;

/** Which side a fighter is on: each side is hostile to the other. */
export type Side = 'player' | 'hostile';

export interface FighterSpec {
  id: string;
  name: string;
  /** The class it is of, for its role in a group (WP-2.220). */
  class?: ClassId;
  /** Its level, which armor is weighed by; the plain one (`PLAIN`) when left out. */
  level?: number;
  side: Side;
  health: number;
  /** The capsule (m). */
  radius: number;
  height: number;
  /** Health back each second out of combat, as a share of the most. */
  regen: number;
  /** Whether it has vigor and the player's abilities. */
  vigor?: boolean;
  /** Its auto-attack; the plain player's sword (`playerSwing`) when left out. `Combat.wield` sets it. */
  swing?: SwingSpec;
  /** What it defends itself with; left out, every blow lands on it as it is (a dummy). */
  guard?: Guard;
  /** The styles of its lines it may use (WP-2.197). */
  styles?: readonly LineStyle[];
  /** The rank it has of _Charge_, the run that nothing holds (WP-2.205); none if left out. */
  surge?: number;
  /** Whether it can break free of what holds it (WP-2.222). */
  breaksFree?: boolean;
  /** The spells it has, the most of its mana, and whether it has _Quick Cast_ (WP-2.206). */
  spells?: readonly Spell[];
  mana?: number;
  /** How much it can hold of what strengthens (WP-2.219). */
  concentration?: number;
  quickCast?: boolean;
  /** The ranks it has of guarding, protecting and stepping in for a friend (WP-2.198). */
  cares?: Readonly<Record<Care, number>>;
  /** Takes whoever hits it as its target (the dummy that strikes back). */
  retaliates?: boolean;
  /**
   * Swings only once it is told to (`Combat.attack`, D-1665), and not at whoever is its target and in
   * reach. So it is for a player; whoever has rules of its own has a target only to strike it.
   */
  bidden?: boolean;
  /** Seconds from its fall until it stands again at full health; left out, it waits for `revive`. */
  rise?: number;
}

/** A blow under way: announced, landing at `at`. */
interface Blow {
  from: Fighter;
  to: Fighter;
  ability: AttackId;
  at: number;
  /** The auto-attack it was struck with: it lands as that, whatever is in the hands by then. */
  swing: SwingSpec;
  /**
   * Where a style went with the swing: the vigor it costs and the time the swing takes (s), both as
   * they were when the swing began.
   */
  style?: { vigor: number; every: number; line?: LineStyle };
  /** The shot it is (WP-2.214): it lands as a blow of the bow with the shot's points on top. */
  shot?: Spell;
}

/** A charge under way: at whom, and until when at the latest (s). */
export interface Charging {
  readonly target: string;
  readonly until: number;
}

/** A fighter: its spec, where the host last put it, and its state in the fight. */
export class Fighter {
  health: number;
  vigor: number;
  /** Feet, planet-centered (m), the unit up through them, and the facing on the ground. */
  readonly feet = new Vec3d(0, 0, 1);
  readonly up = new Vec3d(0, 0, 1);
  readonly forward = new Vec3d(1, 0, 0);
  heading = 0;
  /** How it moves (m/s), over the last `EASE` s or so: whoever follows it keeps its pace. */
  readonly velocity = new Vec3d();
  /** Where the last step of the rules found its feet; null before the first. */
  was: Vec3d | null = null;
  target: string | null = null;
  /** Since when it is told to swing at its target (`FighterSpec.bidden`), null where it is not (s). */
  bid: number | null = null;
  dead = false;
  diedAt = -Infinity;
  /** When the next auto-attack may start, and since when it has been waited for (s). */
  swingAt = 0;
  swungAt = -Infinity;
  /** When the global cooldown ends (s). */
  gcdUntil = 0;
  /** The style that goes with its next swing, where styles do (`Combat.styles`). */
  held: HeldStyle | null = null;
  /** How angry it is, and at whom (points). */
  readonly anger = new Map<string, number>();
  /** Who took its health since it was whole, and how much (points). */
  readonly hurtBy = new Map<string, number>();
  /** Whom it guards, protects and will step in for, and when it may step in again (s). */
  readonly cares: Record<Care, string | null> = { guard: null, protect: null, intercept: null };
  interceptAt = -Infinity;
  /** Until when its _Charge_ lasts, null out of one; and when it may begin the next (s). */
  surging: number | null = null;
  surgeAt = -Infinity;
  /** Since when it sprints (s); null while it does not (D-1580). */
  sprintingSince: number | null = null;
  mana: number;
  /** The spell it is casting, and the one that waits for its end (WP-2.206). */
  casting: Cast | null = null;
  next: SpellId | null = null;
  /** The friend that one is for, where it is a heal. */
  nextFor: string | null = null;
  /** When it may cast again after a blow broke one off, and when it last moved (s). */
  castAt = -Infinity;
  movedAt = -Infinity;
  /** When it may cast each spell that has a wait again (s). */
  readonly spellAt = new Map<SpellId, number>();
  /** Its next spell is a quick one, until when unless a spell follows; and when it may have another so (s). */
  quick = false;
  quickUntil = -Infinity;
  quickAt = -Infinity;
  /** What charms lie on it (WP-2.213). */
  readonly charmed = new Charmed();
  /** Its last defense, and against whom: it opens what answers it until its next swing. */
  defended: { how: 'block' | 'parry' | 'evade'; from: string } | null = null;
  /** The line's style that landed with its last swing, and on whom: it opens what follows it. */
  landed: { style: LineStyleId; on: string } | null = null;
  /** Its blight, its disease and its renewal (WP-2.242). */
  readonly ails = new Ailments();
  /** Its sleep, root and stun, and what it is immune to (WP-2.222). */
  readonly holds = new Held();
  /** When it may break free again (s). */
  freeAt = -Infinity;
  /** Whom it put to sleep last: it does not swing at that one unasked while it sleeps. */
  spares: string | null = null;
  /** The wound it bleeds from. */
  wound: { by: string; points: number; at: number; until: number } | null = null;
  /** A style has made its swing the longer by this share, until `sluggishUntil` (s). */
  sluggish = 0;
  sluggishUntil = -Infinity;
  /** When each ability's own cooldown ends (s). */
  readonly ready = new Map<AbilityId, number>();
  /** Slowed to `slowFactor` of its speed until `slowUntil` (s). */
  slowUntil = -Infinity;
  slowFactor = 1;
  /** The last damage dealt or taken (s). */
  lastFight = -Infinity;
  inCombat = false;
  /** Second wind's ticks: the next one's time, the points each, how many are left. */
  heal: { at: number; amount: number; left: number } | null = null;
  /** Since when the target has been out of sight (s); null while it is in sight. */
  unseenSince: number | null = null;
  /**
   * What a fighter's own rules lay on it for a while: the damage it deals and the damage it takes
   * are multiplied by `dealt` and `taken`, and `haste` is the share its swing is the shorter by, or
   * under 0 the longer. A rage lays `taken` on, the time after it both; `dealt` waits for spells and
   * wounds (D-1020). Nothing (1, 1 and 0) unless its rules say otherwise, and again when it is
   * revived.
   */
  dealt = 1;
  taken = 1;
  haste = 0;
  /** One who was raised is sick until then (s): what it does is worth less (WP-2.218). */
  sickUntil = -Infinity;
  /** Every hit it lands is a critical one (D-1040). */
  critical = false;
  /** What the shape it is in multiplies its weapon's blow by, and no ability's part of a hit. */
  might = 1;
  /**
   * The haste of the shape it is in, added to whatever `haste` its own rules have laid on it, as the
   * original's hastes add: the two never write each other's figure.
   */
  swift = 0;
  /** What the shape it is in multiplies its full health by: the stag's gift (D-1205). */
  hale = 1;
  /** It neither evades, parries nor blocks: whoever is in a bärsärk's shape. */
  unguarded = false;
  /** How many charges it may still make: the boar's shape brings one. */
  charges = 0;
  /** Whom its shield has met of late, and until when each counts (s): it stops so many in a round. */
  readonly shieldsOff = new Map<string, number>();
  /** The charge it is in; null for none. `Combat` alone sets it. */
  charging: Charging | null = null;

  constructor(readonly spec: FighterSpec) {
    this.health = spec.health;
    this.vigor = spec.vigor ? COMBAT.vigor.max : 0;
    this.mana = spec.mana ?? 0;
  }

  get id(): string {
    return this.spec.id;
  }

  get name(): string {
    return this.spec.name;
  }

  /**
   * Whether nothing may hold it: while it charges, at a target or in a run. Whatever comes to slow, root, stun or mesmerize
   * a fighter asks this first, and does not take.
   */
  get unstoppable(): boolean {
    return this.charging !== null || this.surging !== null;
  }

  /** Whether it is told to swing at its target. */
  get attacking(): boolean {
    return this.bid !== null;
  }

  get sprinting(): boolean {
    return this.sprintingSince !== null;
  }

  /** Whether a slow holds it now. */
  slowed(now: number): boolean {
    return now < this.slowUntil && !this.unstoppable;
  }

  /** Why it can do nothing at all now, or null. */
  out(now: number): 'stunned' | 'asleep' | null {
    return this.holds.on('stun', now) ? 'stunned' : this.holds.on('sleep', now) ? 'asleep' : null;
  }

  rooted(now: number): boolean {
    return this.holds.on('root', now);
  }

  /** The share of its speed it moves at: under 1 while slowed, none while held, over 1 in _Charge_, at a sprint or by a chant. */
  speedFactor(now: number): number {
    if (this.out(now) || this.rooted(now)) return 0;
    if (this.surging !== null) return COMBAT.surge.speed;
    const ill = this.ails.speed(now);
    const own = this.sprinting ? COMBAT.sprint.speed : 1;
    if (this.slowed(now)) return own * Math.min(this.slowFactor, ill);
    return own * ill * (now < this.charmed.travel.until ? this.charmed.travel.speed : 1);
  }

  /** The most of its mana (points), with what lends it insight. */
  get fullMana(): number {
    const { mana = 0 } = this.spec;
    return mana && mana + (this.charmed.strengths.gifts.acuity ?? 0);
  }

  /** Its full health (points), with what the shape it is in gives. */
  get full(): number {
    const { constitution } = this.charmed.strengths.gifts;
    const own = this.spec.health * this.hale;
    return constitution ? Math.floor(own * (1 + constitution / LEVELS.health.plain)) : own;
  }
}

export interface CombatOptions {
  seed: WorldSeed;
  /** The attempt the rolls are forked for (D-710). */
  attempt: number;
  /** The numbers to run on; `COMBAT` by default. */
  numbers?: CombatNumbers;
  /** When a style strikes; at once by default. */
  styles?: StyleMode;
  /** False for a fight in which every blow lands: a test of the other rules. */
  chances?: boolean;
}

/** What an auto-attack is waiting for, for the interface. */
export type SwingState =
  | 'swinging'
  | 'none'
  | 'idle'
  | 'targetDead'
  | 'notHostile'
  | 'sight'
  | 'range'
  | 'facing'
  | 'dead';

/** A style as it stands for a fighter's next swing, for an interface (`Combat.styleAccount`). */
export interface StyleAccount {
  /** Whether it is the one that is held. */
  held: boolean;
  /** The vigor it will take as it lands, by what the next swing takes as things are. */
  vigor: number;
  /** Whether there will be that much as the next swing is due. */
  enough: boolean;
  /** Seconds until that. */
  due: number;
  /** `swinging` where it goes with the swing as that is due; else what the swing waits for, and it too. */
  state: SwingState;
  /** The least and the most it adds to the blow, in whole points; a critical hit adds more. */
  adds: [number, number];
}

/** What a style adds and costs for each second of the swing. */
type Rule = Pick<LineStyle, 'base' | 'vigorPerSecond'>;

const d = new Vec3d();
/** Clock comparisons forgive this much (s): a sum of fixed steps drifts by less. */
const EPS = 1e-9;
/** And vigor this much (points), summed over the steps of a swing. */
const SHORT = 1e-6;
/**
 * A fighter's velocity is eased over this long (s): the host moves its bodies in steps of their
 * own, two of them in one frame and none in the next.
 */
const EASE = 0.1;
/** Nobody moves faster (m/s): who seems to has been put elsewhere, and stands there. */
const PLACED = 100;

export class Combat {
  /** The rules' clock (s). */
  time = 0;
  readonly n: CombatNumbers;
  readonly fighters = new Map<string, Fighter>();
  /** Whether `from` can see `to`; the host's line of sight. Always clear by default. */
  sight: (from: Fighter, to: Fighter) => boolean = () => true;
  /** The auto-attack of who has none of its own: a plain player's sword. */
  private readonly plain: SwingSpec;
  private mode: StyleMode;
  private readonly rolls: Rng;
  private readonly luck: Rng | null;
  private readonly casting: Casting;
  private readonly ills: Ills;
  private readonly charms: Charms;
  private readonly holds: Holds;
  private readonly blows: Blow[] = [];
  private events: CombatEvent[] = [];

  constructor(opts: CombatOptions) {
    this.n = opts.numbers ?? COMBAT;
    this.plain = playerSwing([], null, this.n);
    this.mode = opts.styles ?? 'atOnce';
    this.rolls = rng(opts.seed, 'nornir-combat').fork(String(opts.attempt));
    this.luck = opts.chances === false ? null : this.rolls.fork('avoid');
    const time = () => this.time;
    this.casting = new Casting(
      {
        get time() {
          return time();
        },
        n: this.n,
        fighters: this.fighters,
        emit: (e) => this.emit(e),
        stay: (f) => {
          this.interrupt((b) => b.from === f);
          f.bid = null;
        },
        refuse: (f, action, r) => this.refuse(f, action, r),
        reaches: (f, target, range) => this.attackRefusal(f, this.n.melee.arc, range, target),
        strikes: (from, to, amount, spell) => {
          for (const { f, off } of this.inArea(from, to, spell))
            // A blight is as strong at the edge of its area as in the middle.
            this.spellStrikes(from, f, spell.over ? amount : amount * (1 - off), spell);
        },
        shoots: (from, to, shot) =>
          this.land({ from, to, ability: 'spell', at: this.time, swing: this.swingOf(from), shot }),
        tends: (f, target, spell, range) => this.tendRefusal(f, target, spell, range),
        raises: (from, to, { id, raises }) =>
          this.revive(to.id, { ...raises!, by: from.id, spell: id }),
        heals: (from, to, spell, draw) => this.heals(from, to, spell, draw),
        holds: (f, spell, friend) => this.holdRefusal(f, spell, friend),
        enchants: (from, to, spell) => {
          if (spell.does?.kind === 'hold')
            for (const { f, off } of this.inArea(from, to, spell))
              this.holds.lay(from, f, spell, off);
          else if (spell.does?.kind === 'wake') this.wakes(from, to, spell);
          else if (spell.does?.kind === 'cure') this.ills.lay(from, to, spell);
          else if (spell.does?.kind === 'disease')
            for (const { f } of this.inArea(from, to, spell)) this.ills.lay(from, f, spell);
          else this.charms.lay(from, to, spell);
        },
        sings: (f, spell) => this.charms.sings(f, spell),
      },
      this.rolls.fork('cast'),
    );
    /** A spell of `by` that is no blow came upon a fighter. */
    const provoked = (f: Fighter, by: Fighter) => {
      this.fought(by, f);
      this.anger(f, by, this.n.anger.curse);
      if (f.spec.retaliates && f.target === null) this.setTarget(f, by.id, 'retaliate');
      this.casting.struck(f, by);
    };
    this.charms = new Charms({
      get time() {
        return time();
      },
      n: this.n,
      fighters: this.fighters,
      emit: (e) => this.emit(e),
      distance: (a, b) => this.distance(a, b),
      hostile: (a, b) => this.hostile(a, b),
      provoked: (f, by) => {
        this.fought(by, f);
        this.anger(f, by, this.n.anger.curse);
        if (f.spec.retaliates && f.target === null) this.setTarget(f, by.id, 'retaliate');
        // A curse wakes a monster, and not a person: the original's rule.
        if (f.spec.class === undefined) this.holds.end(f, 'sleep', 'broken');
      },
    });
    this.ills = new Ills({
      get time() {
        return time();
      },
      emit: (e) => this.emit(e),
      provoked: (f, by) => {
        provoked(f, by);
        this.holds.end(f, 'sleep', 'broken');
      },
      hurts: (f, points, by, spell) => {
        f.lastFight = this.time;
        const amount = Math.round(points * f.taken);
        const health = Math.max(0, f.health - amount);
        const both = { time: this.time, id: by, target: f.id };
        this.emit({ type: 'bleed', ...both, amount, health, spell });
        this.damage(f, amount, by);
      },
      gives: (from, to, points, spell) => this.gives(from ?? to, to, points, spell, true),
    });
    this.holds = new Holds({
      get time() {
        return time();
      },
      n: this.n,
      emit: (e) => this.emit(e),
      provoked,
      drops: (f) => {
        this.interrupt((b) => b.from === f);
        this.casting.stop(f, 'stunned');
        this.hold(f, null, 'opening');
      },
    });
  }

  /** When a style strikes: at once, or with the next swing. */
  get styles(): StyleMode {
    return this.mode;
  }

  /** Changes the rule. What is held is let go; a blow under way lands by the rule it was begun by. */
  setStyles(mode: StyleMode): void {
    if (mode === this.mode) return;
    this.mode = mode;
    for (const f of this.fighters.values()) this.hold(f, null, 'mode');
  }

  /** Adds a fighter; its id must be new. */
  add(spec: FighterSpec): Fighter {
    if (this.fighters.has(spec.id)) throw new Error(`Combat: fighter ${spec.id} exists`);
    const f = new Fighter(spec);
    this.fighters.set(spec.id, f);
    return f;
  }

  /** The player's spec from the numbers. */
  playerSpec(id = 'player', name = 'You'): FighterSpec {
    const p = this.n.player;
    return {
      id,
      name,
      side: 'player',
      health: p.health,
      radius: p.radius,
      height: p.height,
      regen: p.regen,
      vigor: true,
      guard: {},
    };
  }

  get(id: string): Fighter {
    const f = this.fighters.get(id);
    if (!f) throw new Error(`Combat: no fighter ${id}`);
    return f;
  }

  /**
   * Gives a fighter another auto-attack from its next swing on: the player has taken another weapon
   * in hand (`playerSwing`). A blow under way lands as the weapon it was begun with, and the time
   * until the next is still that weapon's. So every blow is paid for with its own weapon's swing,
   * and changing weapons neither wins a blow nor loses one.
   */
  wield(id: string, swing: SwingSpec): void {
    this.get(id).spec.swing = swing;
  }

  /** Makes a living fighter whole again, as one that has gone home is. */
  mend(id: string): void {
    const f = this.get(id);
    f.health = f.spec.health;
    f.wound = null;
    f.ails.clear();
    f.anger.clear();
    f.hurtBy.clear();
  }

  /** Gives a fighter the styles, the cares and the _Charge_ it may use; one that is held and no longer there is let go. */
  teach(
    id: string,
    styles: readonly LineStyle[],
    cares?: Readonly<Record<Care, number>>,
    surge = 0,
  ): void {
    const f = this.get(id);
    f.spec.styles = styles;
    f.spec.cares = cares;
    f.spec.surge = surge;
    if (surge === 0) this.stopSurge(f);
    for (const care of CARES)
      if (!cares?.[care] || (care === 'guard' && !f.spec.guard?.block)) this.leaveOff(f, care);
    if (f.held?.includes('.') && !this.lineStyle(f, f.held)) this.hold(f, null, 'mode');
  }

  /**
   * Gives a fighter the spells it has, the most of its mana and _Quick Cast_ (WP-2.206). It keeps the
   * share of its mana, as of its health (`endow`), and one who had none begins with all of it.
   */
  learn(
    id: string,
    spells: readonly Spell[],
    mana: number,
    quickCast = false,
    concentration = 0,
  ): void {
    const f = this.get(id);
    const { mana: most = 0 } = f.spec;
    f.mana = most > 0 ? (f.mana / most) * mana : mana;
    Object.assign(f.spec, { spells, mana, quickCast, concentration });
    if (!quickCast) f.quick = false;
    if (f.casting && !this.casting.spell(f, f.casting.spell.id)) this.casting.stop(f, 'target');
    if (f.next && !this.casting.spell(f, f.next)) f.next = null;
    this.charms.unlearn(f);
  }

  /** Why one more strengthening would be more than a fighter can hold, or null. */
  private holdRefusal(f: Fighter, spell: Spell, friend: string | null): Refusal | null {
    const does = spell.does!;
    if (does.kind !== 'strengthen' || !does.holds) return null;
    const to = this.fighters.get(friend ?? f.id);
    const old = to?.charmed.strengths.held.get(spell.id);
    const now =
      holding(f.id, this.fighters.values()) - (old?.by === f.id ? (old.does.holds ?? 0) : 0);
    return now + does.holds > (f.spec.concentration ?? 0) ? { reason: 'concentration' } : null;
  }

  /** How much concentration a fighter uses. */
  holding(id: string): number {
    return holding(id, this.fighters.values());
  }

  // --- Sleep, root and stun (WP-2.222) -------------------------------------------------------

  /**
   * Whom a spell comes to and how far each is from its middle, as a share of the way to its edge: its
   * target, or every foe in its area that the middle has in sight (WP-2.223).
   */
  inArea(from: Fighter, at: Fighter, { area }: Spell): { f: Fighter; off: number }[] {
    if (!area) return [{ f: at, off: 0 }];
    return [...this.fighters.values()].flatMap((f) => {
      if (f.dead || !this.hostile(from, f)) return [];
      const off = f.feet.distanceTo(at.feet) / area;
      return off <= 1 && (f === at || this.sight(at, f)) ? [{ f, off }] : [];
    });
  }

  /** How long a spell's hold would last on a fighter now (s): 0 where it would not take. */
  wouldHold(id: string, { does }: Spell): number {
    return does?.kind === 'hold' ? this.holds.takes(this.get(id), does.hold, does.lasts) : 0;
  }

  /** A friend is awake again. */
  private wakes(from: Fighter, to: Fighter, spell: Spell): void {
    if (!this.holds.end(to, 'sleep', 'woken')) return;
    const both = { time: this.time, id: from.id, target: to.id };
    this.emit({ type: 'enchant', ...both, spell: spell.id, does: spell.does!, on: true });
  }

  /** Why a fighter may not break free now, or null. */
  checkFree(id: string): Refusal | null {
    const f = this.get(id);
    const { time } = this;
    if (f.dead) return { reason: 'dead' };
    if (!f.spec.breaksFree) return { reason: 'notLearned' };
    const wait = f.freeAt - time;
    if (wait > EPS) return { reason: 'cooldown', value: wait };
    const hampered =
      f.slowed(time) ||
      f.wound !== null ||
      time < f.sluggishUntil ||
      f.ails.ill(time) ||
      f.ails.blight !== null ||
      Object.values(f.charmed.curses).some((c) => time < c.until);
    return f.out(time) || f.rooted(time) || hampered ? null : { reason: 'free' };
  }

  /** Breaks free of every hold, slow, curse, wound and illness at once, asleep or stunned too. */
  breakFree(id: string): boolean {
    const f = this.get(id);
    const r = this.checkFree(id);
    if (r) return this.refuse(f, 'breakFree', r);
    f.freeAt = this.time + this.n.free.waits;
    for (const hold of HOLDS) this.holds.end(f, hold, 'freed');
    this.endSlow(f);
    f.wound = null;
    f.ails.cure(this.time);
    f.sluggish = 0;
    f.sluggishUntil = -Infinity;
    f.charmed.uncurse();
    this.emit({ type: 'free', time: this.time, id });
    return true;
  }

  // --- Spells (WP-2.206) ---------------------------------------------------------------------

  /** Why a spell would be refused now, or null if it would begin, or wait for the end of a cast. */
  checkSpell(id: string, spell: SpellId, friend: string | null = null): Refusal | null {
    return this.casting.check(this.get(id), spell, friend);
  }

  /**
   * Casts a spell at the target, or a heal for `friend`, or for its caster without one; false, with a
   * `refused` event, if it may not.
   */
  cast(id: string, spell: SpellId, friend: string | null = null): boolean {
    return this.casting.cast(this.get(id), spell, friend);
  }

  checkQuick(id: string): Refusal | null {
    return this.casting.checkQuick(this.get(id));
  }

  /** _Quick Cast_: nothing interrupts the next spell. Again, and it is let be. */
  quicken(id: string): boolean {
    return this.casting.quicken(this.get(id));
  }

  /** A spell ends at its target. No armor lightens it, and no weapon's shape makes it heavier. */
  private spellStrikes(from: Fighter, to: Fighter, points: number, spell: Spell): void {
    this.fought(from, to);
    if (to.spec.retaliates && to.target === null) this.setTarget(to, from.id, 'retaliate');
    const { acuity } = from.charmed.strengths.gifts;
    const { by, over } = spell;
    if (acuity && by) points *= attributeFactor(by + acuity) / attributeFactor(by);
    const dealt = points * from.dealt * this.worth(from);
    const amount = Math.round(dealt * to.taken);
    // What comes back is of the health it took and no more.
    const took = Math.min(amount, to.health);
    this.casting.struck(to, from);
    this.damage(to, amount, from.id, 'spell', false, undefined, undefined, spell.id);
    if (over) this.ills.blight(from, to, dealt, spell);
    const { slows, drains } = spell;
    if (slows && !to.dead)
      this.slow(from, to, true, { factor: slows.factor, duration: slows.lasts });
    if (!drains) return;
    const back = Math.min(drains * took * from.ails.healed(this.time), from.full - from.health);
    if (back <= 0) return;
    from.health += back;
    const both = { id: from.id, target: from.id };
    this.emit({ type: 'heal', time: this.time, ...both, amount: back, health: from.health });
  }

  /**
   * Why `f` may not heal or raise `target`: it has to be its friend, or itself, near and in sight, and
   * alive for the one and fallen for the other.
   */
  private tendRefusal(f: Fighter, target: string, spell: Spell, range: number): Refusal | null {
    const to = this.fighters.get(target);
    if (to === f && spell.heals?.own) return { reason: 'noFriend' };
    if (to === f) return spell.raises ? { reason: 'noneFallen' } : null;
    if (!to || this.hostile(f, to)) return { reason: 'noFriend' };
    if (to.dead !== (spell.raises !== undefined))
      return { reason: to.dead ? 'targetDead' : 'noneFallen' };
    if (this.distance(f, to) > range) return { reason: 'friendFar' };
    return this.sight(f, to) ? null : { reason: 'sight' };
  }

  /** A heal ends at whom it is for. One that heals nobody gives back half its mana, or its wait. */
  private heals(from: Fighter, to: Fighter, spell: Spell, draw: number): void {
    const { to: whom, points, share = 0, own, over } = spell.heals!;
    const full = points ? points[0] + draw * (points[1] - points[0]) : share * from.full;
    // Of its own it gives twice what it loses, and keeps a point.
    const amount = own
      ? Math.min(full * this.worth(from), 2 * (from.health - 1))
      : full * this.worth(from);
    const group =
      whom === 'one' ? [to] : [...this.fighters.values()].filter((f) => this.near(from, f, spell));
    const each =
      whom === 'spread' ? spread(group, amount) : new Map(group.map((f) => [f, amount] as const));
    let healed = false;
    if (over)
      for (const [f, most] of each)
        if (this.ills.renew(from, f, most, spell)) {
          healed = true;
          const { time } = this;
          const both = { id: from.id, target: f.id, amount: 0, health: f.health };
          this.emit({ type: 'heal', time, ...both, spell: spell.id });
        }
    if (!over) for (const [f, most] of each) healed = this.gives(from, f, most, spell.id) || healed;
    if (healed && own) from.health = Math.max(1, from.health - Math.floor(amount / 2));
    if (healed) return;
    if (spell.cast === 0) from.spellAt.delete(spell.id);
    else if (whom === 'one') from.mana += Math.floor(spell.mana / 2);
  }

  /** What the blows, the spells and the heals of a fighter are worth (0 to 1). */
  worth(f: Fighter): number {
    return f.sickUntil > this.time ? 1 - SICKNESS.less : 1;
  }

  /** Whether `f` is of the healer's group: itself, or a friend its spell reaches. */
  private near(from: Fighter, f: Fighter, { range }: Spell): boolean {
    return f === from || (!f.dead && !this.hostile(from, f) && this.distance(from, f) <= range);
  }

  /** Gives `to` so many points, whole ones, and angers whoever is angry at it. */
  private gives(
    from: Fighter,
    to: Fighter,
    points: number,
    spell: SpellId,
    renewed = false,
  ): boolean {
    const most = Math.floor(points * to.ails.healed(this.time));
    const amount = Math.min(most, to.full - to.health);
    if (amount <= 0) return false;
    to.health += amount;
    const { time } = this;
    const both = { time, id: from.id, target: to.id };
    // One of a renewal's shows its number alone, without the light of a spell.
    this.emit({ type: 'heal', ...both, amount, health: to.health, ...(renewed ? {} : { spell }) });
    for (const g of this.fighters.values()) {
      if (g.dead || !this.hostile(g, from) || !(g.anger.get(to.id)! > 0)) continue;
      this.anger(g, from, this.n.anger.heal * amount);
      from.lastFight = time;
    }
    return true;
  }

  /** Gives a fighter another guard and level: other armor, another weapon, another class. */
  protect(id: string, guard: Guard, level: number): void {
    Object.assign(this.get(id).spec, { guard, level });
  }

  /**
   * Gives a fighter another most of health, as its class, level or people changes: it keeps the share
   * it has, so that nobody is healed or hurt by it, and the dead stay dead.
   */
  endow(id: string, health: number): void {
    const f = this.get(id);
    const share = f.health / f.spec.health;
    f.spec.health = health;
    f.health = share * health;
  }

  /** How long a cast of a spell takes this fighter now (s), but for a quick one. */
  castTime(id: string, spell: Spell): number {
    return spell.cast * this.casting.pace(this.get(id));
  }

  /**
   * Gives a fighter all that friends of its level could hold on it (D-1441), and its health and mana
   * whole. It ends with its fall, as theirs would. `on` false takes it off again.
   */
  strengthen(id: string, on = true): void {
    const f = this.get(id);
    const { strengths } = f.charmed;
    strengths.drop((h) => h.by === id && isReadiness(h));
    if (on)
      for (const spell of readiness(f.spec.level ?? PLAIN.level))
        strengths.lay({ ...spell, range: 0 }, id, this.time);
    f.health = on ? f.full : Math.min(f.health, f.full);
    f.mana = f.fullMana;
  }

  /** A fighter's swing as it is now, taken apart for the interface. */
  explain(id: string): SwingAccount {
    const f = this.get(id);
    const { critical } = f;
    const might = f.might * this.left(f, this.swingOf(f));
    return explainSwing(this.quickened(f), { haste: this.hasteOf(f), might, critical });
  }

  /**
   * What a style would do with a fighter's next swing, held or not: what it costs and adds, and
   * whether it goes as the swing is due or waits. Of styles that strike at once it says nothing.
   */
  styleAccount(id: string, style: HeldStyle): StyleAccount {
    const f = this.get(id);
    const at = Math.max(this.time, f.swingAt);
    const swing = this.swingOf(f);
    const every = this.every(f);
    const rule = this.ruleOf(f, style);
    const vigor = styleVigor(rule.vigorPerSecond, every);
    const [lo, hi] = swing.damage;
    const mean = this.styleAdds(rule, swing, every, 1);
    const adds = (blow: number) => Math.round((mean * blow) / ((lo + hi) / 2));
    return {
      held: f.held === style,
      vigor,
      enough: this.vigorAt(f, at) >= vigor - SHORT,
      due: at - this.time,
      state: this.swingState(id),
      adds: [adds(lo), adds(hi)],
    };
  }

  /** How far a fighter is on the way to its next swing: 0 as the last one begins, 1 once it may. */
  swingShare(id: string): number {
    const f = this.get(id);
    const left = f.swingAt - this.time;
    if (left <= EPS || f.swungAt === -Infinity) return 1;
    return Math.min(1, Math.max(0, 1 - left / (f.swingAt - f.swungAt)));
  }

  /** Puts a fighter's feet at `feet` (planet-centered, m), facing `heading` (rad from north). */
  pose(id: string, feet: Readonly<Vec3d>, heading: number): void {
    const f = this.get(id);
    f.feet.copy(feet);
    f.up.copy(feet).normalize();
    f.heading = heading;
    const { east, north } = localFrame(f.up);
    f.forward.set(0, 0, 0).addScaled(north, Math.cos(heading)).addScaled(east, Math.sin(heading));
  }

  /** The events since the last drain, oldest first. */
  drain(): CombatEvent[] {
    const out = this.events;
    this.events = [];
    return out;
  }

  // --- Geometry ------------------------------------------------------------------------------

  /** Distance between two fighters' capsules' surfaces (m), 0 where they touch. */
  distance(a: Fighter, b: Fighter): number {
    d.copy(b.feet).sub(a.feet);
    const rise = d.dot(a.up);
    const flat = Math.sqrt(Math.max(0, d.lengthSq() - rise * rise));
    // The capsules' axes: a from its radius to its height less its radius, b offset by `rise`.
    const a0 = a.spec.radius;
    const a1 = a.spec.height - a.spec.radius;
    const b0 = rise + b.spec.radius;
    const b1 = rise + b.spec.height - b.spec.radius;
    const gap = Math.max(0, b0 - a1, a0 - b1);
    return Math.max(0, Math.hypot(flat, gap) - a.spec.radius - b.spec.radius);
  }

  /** The angle between `a`'s facing and the way to `b` on the ground (rad, 0..π). */
  offFacing(a: Fighter, b: Fighter): number {
    d.copy(b.feet).sub(a.feet);
    d.addScaled(a.up, -d.dot(a.up));
    const len = d.length();
    if (len < 1e-6) return 0;
    return Math.acos(Math.max(-1, Math.min(1, d.dot(a.forward) / len)));
  }

  hostile(a: Fighter, b: Fighter): boolean {
    return a.spec.side !== b.spec.side;
  }

  // --- The player's actions ------------------------------------------------------------------

  /** Tab: the next hostile in the cone ahead, nearest first, after the current target. */
  tab(id: string): boolean {
    const f = this.get(id);
    if (f.dead) return this.refuse(f, 'tab', { reason: 'dead' });
    const list = this.tabOrder(f);
    if (list.length === 0) return this.refuse(f, 'tab', { reason: 'noTargetAhead' });
    const at = f.target === null ? -1 : list.findIndex((g) => g.id === f.target);
    this.setTarget(f, list[(at + 1) % list.length].id, 'tab');
    return true;
  }

  /** The fighters Tab cycles through from `f`, nearest first (ties by id). */
  tabOrder(f: Fighter): Fighter[] {
    const t = this.n.targeting;
    const list: { g: Fighter; dist: number }[] = [];
    for (const g of this.fighters.values()) {
      if (g === f || g.dead || !this.hostile(f, g)) continue;
      const dist = this.distance(f, g);
      if (dist > t.range || this.offFacing(f, g) > t.cone / 2 + EPS) continue;
      if (!this.sight(f, g)) continue;
      list.push({ g, dist });
    }
    list.sort((p, q) => p.dist - q.dist || (p.g.id < q.g.id ? -1 : p.g.id > q.g.id ? 1 : 0));
    return list.map((e) => e.g);
  }

  /** A click on `target`: selects it, wherever it stands. */
  select(id: string, target: string): boolean {
    const f = this.get(id);
    if (target === id || !this.fighters.has(target)) return false;
    if (f.dead) return this.refuse(f, 'select', { reason: 'dead' });
    // To choose the sleeper again is to ask for the blow.
    f.spares = null;
    this.setTarget(f, target, 'click');
    return true;
  }

  // --- Anger, and care for a friend (WP-2.198) ------------------------------------------------

  /**
   * Whom a fighter is angriest at, of the living it is hostile to; its own target where two draw
   * even. Null where nobody has angered it.
   */
  angriest(id: string): string | null {
    const f = this.get(id);
    let best: string | null = null;
    let most = 0;
    for (const [who, points] of f.anger) {
      const g = this.fighters.get(who);
      if (!g || g.dead || points < most || (points === most && who !== f.target)) continue;
      best = who;
      most = points;
    }
    return best;
  }

  /** `by` angers `f` by so many points; one who protects `by` near it takes a share of them. */
  private anger(f: Fighter, by: Fighter, points: number): void {
    if (points <= 0 || !this.hostile(f, by)) return;
    const { reach, shares } = this.n.care.protect;
    const add = (who: string, n: number) => f.anger.set(who, (f.anger.get(who) ?? 0) + n);
    const p = this.carer('protect', by, reach);
    const share = p ? shares[Math.min(shares.length, p.spec.cares?.protect ?? 1) - 1] : 0;
    if (p) add(p.id, points * share);
    add(by.id, points * (1 - share));
  }

  /** Who cares so for `friend`, awake and within `reach` m of it. */
  private carer(care: Care, friend: Fighter, reach: number): Fighter | null {
    for (const g of this.fighters.values())
      if (g.cares[care] === friend.id && !g.dead && !g.out(this.time))
        if (this.distance(g, friend) <= reach) return g;
    return null;
  }

  /** Why a fighter may not begin to care so for `friend`, or null; it may always leave off. */
  checkCare(id: string, care: Care, friend: string | null): Refusal | null {
    const f = this.get(id);
    if (f.dead) return { reason: 'dead' };
    const out = f.out(this.time);
    if (out) return { reason: out };
    if (!f.spec.cares?.[care]) return { reason: 'notLearned' };
    const g = friend === null ? undefined : this.fighters.get(friend);
    if (!g || g === f || g.dead || this.hostile(f, g)) return { reason: 'noFriend' };
    if (f.cares[care] === friend) return null;
    if (care === 'guard' && !f.spec.guard?.block) return { reason: 'noShield' };
    const wait = f.interceptAt - this.time;
    if (care === 'intercept' && wait > EPS) return { reason: 'cooldown', value: wait };
    if (this.distance(f, g) > this.n.care[care].reach) return { reason: 'friendFar' };
    return null;
  }

  /**
   * Guards, protects or steps in for `friend` from now, one friend at a time for each; or leaves off
   * where it does so already. False, with a `refused` event, if it may not.
   */
  care(id: string, care: Care, friend: string | null): boolean {
    const f = this.get(id);
    const r = this.checkCare(id, care, friend);
    if (r) return this.refuse(f, care, r);
    this.leaveOff(f, care, f.cares[care] === friend ? null : friend);
    return true;
  }

  /** Off with a care, or on to another friend. */
  private leaveOff(f: Fighter, care: Care, to: string | null = null): void {
    const was = f.cares[care];
    if (was === to) return;
    f.cares[care] = to;
    const told = { type: 'care', time: this.time, id: f.id, care } as const;
    if (was !== null) this.emit({ ...told, friend: was, on: false });
    if (to !== null) this.emit({ ...told, friend: to, on: true });
  }

  /** One who fell or left: nobody is angry at it, it at nobody, and no care is left on either side. */
  private forget(f: Fighter): void {
    f.anger.clear();
    for (const g of this.fighters.values()) {
      g.anger.delete(f.id);
      for (const care of CARES) if (g === f || g.cares[care] === f.id) this.leaveOff(g, care);
    }
  }

  /** Whose shield stops a blow meant for its friend: it has to have the striker before it. */
  private guardOver({ from, to, swing }: Blow): Fighter | null {
    const { reach, rank } = this.n.care.guard;
    const g = this.luck && this.carer('guard', to, reach);
    const guard = g?.spec.guard;
    if (!g || g.unguarded || !guard?.block) return null;
    if (this.offFacing(g, from) > DEFENSE.arc / 2 + EPS) return null;
    if (!this.meets(g, from, guard.block.attackers)) return null;
    const chance = blockChance(guard, swing.made) + rank * (g.spec.cares?.guard ?? 0);
    return this.luck!.nextFloat() < Math.min(DEFENSE.block.most, chance) ? g : null;
  }

  /** Escape: no target. */
  clear(id: string): void {
    const f = this.get(id);
    if (f.target !== null) this.setTarget(f, null, 'clear');
  }

  /**
   * Tells a fighter to swing at its target whenever it can, or to leave off; the other of the two where
   * `on` is left out. It goes on with the next target, until a cast, its fall or the end of the fight
   * (the original's rules, but for the last, D-1665). False, with a `refused` event, if it may not.
   */
  attack(id: string, on = !this.get(id).attacking): boolean {
    const f = this.get(id);
    if (!f.spec.bidden || f.attacking === on) return true;
    if (on) {
      const out = f.dead ? 'dead' : f.out(this.time);
      if (out) return this.refuse(f, 'attack', { reason: out });
      if (this.shoots(f)) return this.refuse(f, 'attack', { reason: 'bow' });
      f.bid = this.time;
      // To ask for it is to strike a sleeper too.
      f.spares = null;
    } else {
      f.bid = null;
      this.hold(f, null, 'letGo');
    }
    this.emit({ type: 'attack', time: this.time, id, on, target: f.target });
    return true;
  }

  /** A style is asked for: that takes up the attack, whether or not it may be had now. */
  takeUp(id: string): void {
    const f = this.get(id);
    if (!f.spec.bidden || f.attacking || f.dead || f.target === null) return;
    const t = this.get(f.target);
    if (!t.dead && this.hostile(f, t) && !f.out(this.time) && !this.shoots(f))
      this.attack(f.id, true);
  }

  /**
   * A fighter's own rules (a wolf's, WP-2.127) take `target` as its target, or let it go (null):
   * the target event says `aggro` or `clear`.
   */
  engage(id: string, target: string | null): void {
    const f = this.get(id);
    if (f.target === target) return;
    if (target !== null && !this.fighters.has(target))
      throw new Error(`Combat: no fighter ${target}`);
    this.setTarget(f, target, target === null ? 'clear' : 'aggro');
  }

  /**
   * Takes a fighter out of the fight (a wolf faded after its death, a pack cleared): its blows
   * in flight are dropped, and whoever had it as a target loses it (`gone`).
   */
  remove(id: string): void {
    const f = this.fighters.get(id);
    if (!f) return;
    this.stopCharge(f, 'broken');
    for (let i = this.blows.length - 1; i >= 0; i--)
      if (this.blows[i].from === f || this.blows[i].to === f) this.blows.splice(i, 1);
    this.forget(f);
    this.fighters.delete(id);
    for (const g of this.fighters.values()) if (g.target === id) this.setTarget(g, null, 'gone');
  }

  /** Why `ability` would be refused now, or null if it would fire, or be held or let go. */
  check(id: string, ability: AbilityId): Refusal | null {
    const f = this.get(id);
    const a = this.n.abilities[ability];
    if (f.dead) return { reason: 'dead' };
    const out = f.out(this.time);
    if (out) return { reason: out };
    if (this.withSwing(ability)) {
      if (f.held === ability) return null;
      return this.vigorRefusal(f, ability);
    }
    const own = (f.ready.get(ability) ?? 0) - this.time;
    const gcd = f.gcdUntil - this.time;
    if (own > EPS && own >= gcd) return { reason: 'cooldown', value: own };
    if (gcd > EPS) return { reason: 'globalCooldown', value: gcd };
    if (this.vigorAt(f, this.time) < a.vigor) return { reason: 'vigor', value: a.vigor };
    if (ability === 'secondWind') return null;
    return this.attackRefusal(f, this.n.melee.arc, this.n.melee.reach);
  }

  /**
   * Uses an ability; false, with a `refused` event, if it may not. A style that goes with the swing
   * is held for it, or let go if it was held (a `held` event).
   */
  use(id: string, ability: AbilityId): boolean {
    const f = this.get(id);
    if (isStyle(ability)) this.takeUp(id);
    const r = this.check(id, ability);
    if (r) return this.refuse(f, ability, r);
    if (this.withSwing(ability)) {
      if (f.held === ability) this.hold(f, null, 'letGo');
      else this.hold(f, ability, 'chosen');
      return true;
    }
    const a = this.n.abilities[ability];
    f.vigor -= a.vigor;
    f.gcdUntil = this.time + this.n.globalCooldown;
    if (a.cooldown > 0) f.ready.set(ability, this.time + a.cooldown);
    this.emit({ type: 'use', time: this.time, id, ability, vigor: f.vigor });
    if (ability === 'secondWind') {
      const s = this.n.abilities.secondWind;
      const ticks = Math.max(1, Math.round(s.duration / s.tick));
      f.heal = { at: this.time + s.tick, amount: (s.heal * f.full) / ticks, left: ticks };
      return true;
    }
    const to = this.get(f.target!);
    this.fought(f, to);
    const ab = this.n.abilities;
    this.windup(f, to, ability, ability === 'strike' ? ab.strike.windup : ab.hamstring.windup);
    return true;
  }

  // --- The styles of the lines ---------------------------------------------------------------

  /** Whether a style's opening is there for a fighter's next swing at its target. */
  opens(id: string, style: LineStyle): boolean {
    const f = this.get(id);
    const to = f.target === null ? null : this.fighters.get(f.target);
    if (!to || to.dead) return false;
    const { opens } = style;
    if (opens === 'any') return true;
    if (typeof opens === 'object') return f.landed?.style === opens.after && f.landed.on === to.id;
    if (opens === 'block' || opens === 'parry' || opens === 'evade')
      return f.defended?.how === opens && f.defended.from === to.id;
    const { front, behind } = this.n.styles;
    const off = this.offFacing(to, f);
    return opens === 'front'
      ? off <= front
      : opens === 'behind'
        ? off >= behind
        : off > front && off < behind;
  }

  /**
   * The style an interface offers in a slot now: of those that are open one that stuns, if its target
   * can be stunned, else the one learned last. Null for none.
   */
  offered(id: string, slot: StyleSlot): LineStyle | null {
    const f = this.get(id);
    const to = f.target === null ? null : this.fighters.get(f.target);
    let best: LineStyle | null = null;
    const worth = (s: LineStyle) =>
      s.rank +
      (s.does?.kind === 'stun' && to && this.holds.takes(to, 'stun', s.does.lasts) > 0
        ? 100 * s.does.lasts
        : 0);
    for (const s of f.spec.styles ?? []) {
      // One that turns a foe's anger away adds no damage, and does nothing else since the original’s patch 1.125d.
      if (slotOf(s) !== slot || s.does?.kind === 'calm') continue;
      if ((!best || worth(s) > worth(best)) && this.opens(id, s)) best = s;
    }
    return best;
  }

  /** Why a line's style may not be held now, or null if it may, or may be let go. */
  checkStyle(id: string, style: LineStyleId): Refusal | null {
    const f = this.get(id);
    if (f.dead) return { reason: 'dead' };
    const out = f.out(this.time);
    if (out) return { reason: out };
    if (f.held === style) return null;
    if (f.target === null) return { reason: 'noTarget' };
    const s = this.lineStyle(f, style);
    if (this.mode !== 'lines' || !s || !this.opens(id, s)) return { reason: 'opening' };
    return this.vigorRefusal(f, style);
  }

  /** Holds a line's style for the next swing, or lets it go; false, with a `refused` event, if it may not. */
  useStyle(id: string, style: LineStyleId): boolean {
    const f = this.get(id);
    this.takeUp(id);
    const r = this.checkStyle(id, style);
    if (r) return this.refuse(f, style, r);
    if (f.held === style) this.hold(f, null, 'letGo');
    else this.hold(f, style, 'chosen');
    return true;
  }

  /** Seconds from one _Charge_ of a fighter to its next, by its rank. */
  surgeWait(id: string): number {
    const { waits } = this.n.surge;
    return waits[Math.min(waits.length, Math.max(1, this.get(id).spec.surge ?? 1)) - 1];
  }

  /** Why a fighter may not begin its _Charge_ now, or null. */
  checkSurge(id: string): Refusal | null {
    const f = this.get(id);
    if (f.dead) return { reason: 'dead' };
    const out = f.out(this.time);
    if (out) return { reason: out };
    if (!f.spec.surge) return { reason: 'notLearned' };
    if (f.speedFactor(this.time) === 0) return { reason: 'held' };
    const wait = f.surgeAt - this.time;
    return wait > EPS ? { reason: 'cooldown', value: wait } : null;
  }

  /**
   * Begins a fighter's _Charge_ (WP-2.205): it runs faster for a while, and nothing slows or stuns it.
   * Whoever is stunned, asleep or rooted cannot begin it, and a slow ends as it begins, so that
   * nothing is left waiting for its end (Niklas, D-1274). It needs no target, and fighting does not end it.
   */
  surge(id: string): boolean {
    const f = this.get(id);
    const r = this.checkSurge(id);
    if (r) return this.refuse(f, 'surge', r);
    const { lasts } = this.n.surge;
    this.endSlow(f);
    f.surging = this.time + lasts;
    f.surgeAt = this.time + this.surgeWait(id);
    this.emit({ type: 'surge', time: this.time, id, on: true, duration: lasts });
    return true;
  }

  /** Why a fighter may not begin to sprint now, or null. */
  checkSprint(id: string): Refusal | null {
    const f = this.get(id);
    if (f.dead) return { reason: 'dead' };
    const out = f.out(this.time);
    if (out) return { reason: out };
    if (!f.spec.vigor) return { reason: 'notLearned' };
    const { least } = this.n.sprint;
    return f.vigor < least ? { reason: 'vigor', value: least } : null;
  }

  /**
   * Begins a fighter's sprint, or ends it where it sprints (D-1580): faster for as long as its
   * endurance lasts, which goes only while it moves. Nothing else of it changes: a slow slows it still, and
   * it may fight.
   */
  sprint(id: string): boolean {
    const f = this.get(id);
    if (f.sprinting) {
      this.stopSprint(f, 'asked');
      return true;
    }
    const r = this.checkSprint(id);
    if (r) return this.refuse(f, 'sprint', r);
    f.sprintingSince = this.time;
    this.emit({ type: 'sprint', time: this.time, id, on: true });
    return true;
  }

  private stopSprint(f: Fighter, how: SprintEnd): void {
    if (!f.sprinting) return;
    f.sprintingSince = null;
    this.emit({ type: 'sprint', time: this.time, id: f.id, on: false, how });
  }

  /** How fast its vigor comes back (points a second), or goes: a sprint costs, but in _Charge_. */
  private vigorRate(f: Fighter): number {
    const runs = this.time - f.movedAt < this.n.casting.still;
    return f.sprinting && f.surging === null && runs ? -this.n.sprint.costs : this.n.vigor.regen;
  }

  private breathe(f: Fighter, dt: number): void {
    const { ends, rests } = this.n.sprint;
    f.vigor = Math.max(0, Math.min(this.n.vigor.max, f.vigor + this.vigorRate(f) * dt));
    if (f.sprintingSince === null) return;
    if (f.vigor <= ends) this.stopSprint(f, 'spent');
    else if (this.time - Math.max(f.sprintingSince, f.movedAt) >= rests)
      this.stopSprint(f, 'rested');
  }

  private stopSurge(f: Fighter): void {
    if (f.surging === null) return;
    f.surging = null;
    this.emit({ type: 'surge', time: this.time, id: f.id, on: false, duration: 0 });
  }

  /**
   * Why a fighter may not begin a charge at its target now, or null if it may. Whether a body can
   * get there is its mover's to say (`wayOpen`).
   */
  chargeRefusal(id: string): Refusal | null {
    const f = this.get(id);
    const { arc, range } = this.n.charge;
    if (f.dead) return { reason: 'dead' };
    const out = f.out(this.time);
    if (out) return { reason: out };
    if (f.charges <= 0 || f.charging) return { reason: 'noCharge' };
    if (f.rooted(this.time)) return { reason: 'held' };
    const r = this.attackRefusal(f, arc, range[1]);
    if (r) return r;
    const dist = this.distance(f, this.get(f.target!));
    return dist < range[0] ? { reason: 'near', value: dist } : null;
  }

  /** Begins a charge at a fighter's target; false, and nothing changes, if it may not. */
  charge(id: string): boolean {
    if (this.chargeRefusal(id)) return false;
    const f = this.get(id);
    const to = this.get(f.target!);
    const { speed, most } = this.n.charge;
    f.charges--;
    f.charging = { target: to.id, until: this.time + most };
    const distance = this.distance(f, to);
    this.emit({ type: 'charge', time: this.time, id, target: to.id, distance, speed });
    return true;
  }

  /** Ends a fighter's charge, if it is in one: it has arrived, can get no farther, or breaks it off. */
  endCharge(id: string, how: 'arrived' | 'blocked' | 'broken'): void {
    this.stopCharge(this.get(id), how);
  }

  /** What `id`'s auto-attack waits for now. */
  swingState(id: string): SwingState {
    const f = this.get(id);
    if (f.dead) return 'dead';
    if (!this.told(f)) return 'idle';
    if (f.target === null || this.shoots(f) || this.sparing(f)) return 'none';
    const s = this.swingOf(f);
    const r = this.attackRefusal(f, s.arc, s.reach ?? this.n.melee.reach);
    if (!r) return 'swinging';
    return r.reason as SwingState;
  }

  /**
   * Seconds until `ability` may be used again (the larger of its own cooldown and the global one);
   * none for a style that goes with the swing.
   */
  cooldown(id: string, ability: AbilityId): number {
    if (this.withSwing(ability)) return 0;
    const f = this.get(id);
    return Math.max(0, f.gcdUntil - this.time, (f.ready.get(ability) ?? 0) - this.time);
  }

  // --- The host's hooks ----------------------------------------------------------------------

  /** Damage from outside the fight, by nobody or by `by`. */
  hurt(id: string, amount: number, by: string | null = null): void {
    const f = this.get(id);
    if (f.dead || amount <= 0) return;
    f.lastFight = this.time;
    this.damage(f, amount, by);
  }

  /**
   * A landing that costs `share` of the full health (`fallHarm`, D-701), in whole points; what it
   * cost. A fall is no fight: it neither begins one nor keeps one going.
   */
  fall(id: string, share: number): number {
    const f = this.get(id);
    const amount = Math.round(share * f.full);
    if (f.dead || amount <= 0) return 0;
    const health = Math.max(0, f.health - amount);
    this.emit({ type: 'fall', time: this.time, id, amount, health });
    this.damage(f, amount, null);
    return amount;
  }

  /**
   * Stands a fighter up again at full health and vigor, its cooldowns cleared. Blows on their way
   * from it or to it come to nothing: they were of the fight before, and its host may have put it
   * elsewhere. One that a spell raised has a share of its health, and of its mana and vigor.
   */
  revive(id: string, raised?: { by: string; spell: SpellId; health: number; mana: number }): void {
    const f = this.get(id);
    this.interrupt((b) => b.from === f || b.to === f);
    this.stopCharge(f, 'broken');
    this.stopSurge(f);
    this.stopSprint(f, 'death');
    f.hurtBy.clear();
    f.surgeAt = f.interceptAt = -Infinity;
    this.hold(f, null, 'revive');
    f.dead = false;
    const { health = 1, mana = 1 } = raised ?? {};
    f.health = Math.max(1, Math.round(health * f.spec.health));
    f.vigor = f.spec.vigor ? mana * this.n.vigor.max : 0;
    this.casting.stop(f, 'death');
    f.mana = mana * (f.spec.mana ?? 0);
    f.quick = false;
    f.castAt = f.quickAt = -Infinity;
    f.spellAt.clear();
    f.gcdUntil = this.time;
    f.ready.clear();
    f.swingAt = this.time;
    f.swungAt = -Infinity;
    f.slowUntil = -Infinity;
    f.slowFactor = 1;
    this.clean(f);
    f.holds.clear(true);
    f.freeAt = -Infinity;
    f.spares = null;
    f.heal = null;
    f.lastFight = -Infinity;
    f.unseenSince = null;
    f.shieldsOff.clear();
    f.dealt = f.taken = 1;
    f.haste = 0;
    Object.assign(f, NO_SHAPE);
    const sick = raised && (f.spec.level ?? PLAIN.level) >= SICKNESS.from;
    f.sickUntil = sick
      ? this.time + SICKNESS.lasts * (health === 1 ? SICKNESS.full : 1)
      : -Infinity;
    const from = raised && { by: raised.by, spell: raised.spell };
    this.emit({ type: 'revive', time: this.time, id, ...from });
  }

  // --- The clock -----------------------------------------------------------------------------

  /** Runs the rules for `dt` seconds. */
  step(dt: number): void {
    this.time += dt;
    const now = this.time;
    if (dt > 0) for (const f of this.fighters.values()) this.pace(f, dt);
    // Blows whose wind-up is over land, in the order they were announced.
    for (let i = 0; i < this.blows.length;) {
      const b = this.blows[i];
      if (b.at > now + EPS) {
        i++;
        continue;
      }
      this.blows.splice(i, 1);
      this.land(b);
    }
    for (const f of this.fighters.values()) {
      if (f.dead) {
        if (f.spec.rise !== undefined && now - f.diedAt >= f.spec.rise) this.revive(f.id);
        continue;
      }
      // Second wind's ticks.
      while (f.heal && f.heal.at <= now + EPS) {
        const h = f.heal;
        const amount = Math.min(h.amount, f.full - f.health);
        f.health += amount;
        this.emit({ type: 'heal', time: now, id: f.id, target: f.id, amount, health: f.health });
        h.left--;
        h.at += this.n.abilities.secondWind.tick;
        if (h.left <= 0) f.heal = null;
      }
      if (f.slowUntil > -Infinity && now >= f.slowUntil) {
        f.slowUntil = -Infinity;
        f.slowFactor = 1;
        this.emit({ type: 'slowEnd', time: now, id: f.id });
      }
      this.bleed(f, now);
      if (!f.dead) this.ills.step(f, (id) => this.fighters.get(id));
      if (f.dead) continue;
      this.holds.step(f);
      if (f.charging && now > f.charging.until + EPS) this.stopCharge(f, 'time');
      if (f.surging !== null && now >= f.surging - EPS) this.stopSurge(f);
      // In combat or out of it, and what each regenerates.
      const fighting = now - f.lastFight < this.n.combatWindow;
      if (fighting !== f.inCombat) {
        f.inCombat = fighting;
        // One told to since the last blow is on its way to the next fight.
        if (!fighting && f.bid !== null && f.bid <= f.lastFight) f.bid = null;
        this.emit({ type: 'combat', time: now, id: f.id, on: fighting });
      }
      if (f.spec.vigor) this.breathe(f, dt);
      if (f.spec.mana) {
        const { fighting: slowly, resting } = this.n.casting.mana;
        const back = (fighting ? slowly : resting) * f.spec.mana * dt;
        f.mana = Math.min(f.fullMana, f.mana + back);
      }
      if (!fighting && f.health < f.full && !f.ails.ill(now))
        f.health = Math.min(f.full, f.health + f.spec.regen * f.full * dt);
      // Whole again, it owes nobody its fall.
      if (f.hurtBy.size > 0 && f.health >= f.full) f.hurtBy.clear();
      this.charms.step(f);
      this.track(f, now);
    }
    for (const f of this.fighters.values()) if (!f.dead) this.casting.step(f);
    // Auto-attacks, after the targets are settled.
    for (const f of this.fighters.values()) {
      if (f.dead || f.target === null || f.casting || f.out(now) || this.shoots(f)) continue;
      if (!this.told(f) || this.sparing(f)) continue;
      if (now + EPS < f.swingAt) continue;
      const s = this.swingOf(f);
      if (this.attackRefusal(f, s.arc, s.reach ?? this.n.melee.reach)) continue;
      const to = this.get(f.target);
      // On time, the cadence holds whatever the step; after a wait, it starts from now.
      f.swungAt = now - f.swingAt <= dt + EPS ? f.swingAt : now;
      const every = this.every(f);
      f.swingAt = f.swungAt + every;
      this.fought(f, to);
      const style = this.takeHeld(f, every);
      // What the last swing and the last defense opened is over as this one begins.
      f.landed = f.defended = null;
      if (style) {
        const { id, vigor, line } = style;
        this.windup(f, to, id, s.windup, { vigor, every, ...(line ? { line } : {}) });
      } else this.windup(f, to, 'auto', s.windup);
    }
  }

  // --- Inside --------------------------------------------------------------------------------

  /** A fighter has stopped dead where it is now posed (_Face_): it stands, and may begin a cast at once. */
  halt(id: string): void {
    const f = this.get(id);
    f.was = f.feet.clone();
    f.velocity.set(0, 0, 0);
    f.movedAt = -Infinity;
  }

  /** Reads a fighter's velocity from where the host has put it since the last step. */
  private pace(f: Fighter, dt: number): void {
    if (!f.was) f.was = f.feet.clone();
    d.copy(f.feet)
      .sub(f.was)
      .scale(1 / dt);
    f.was.copy(f.feet);
    if (d.length() > this.n.casting.speed) f.movedAt = this.time;
    if (d.length() > PLACED) f.velocity.set(0, 0, 0);
    else f.velocity.addScaled(d.sub(f.velocity), Math.min(1, dt / EASE));
  }

  /** Why `f` may not attack its target now, for an attack needing it within `arc` and `reach`. */
  private attackRefusal(f: Fighter, arc: number, reach: number, target = f.target): Refusal | null {
    if (f.dead) return { reason: 'dead' };
    if (target === null) return { reason: 'noTarget' };
    const t = this.get(target);
    if (!this.hostile(f, t)) return { reason: 'notHostile' };
    if (t.dead) return { reason: 'targetDead' };
    if (!this.sight(f, t)) return { reason: 'sight' };
    const dist = this.distance(f, t);
    if (dist > reach) return { reason: 'range', value: dist };
    if (this.offFacing(f, t) > arc / 2 + EPS) return { reason: 'facing' };
    return null;
  }

  /** Whether it swings by itself, or has been told to. */
  private told(f: Fighter): boolean {
    return !f.spec.bidden || f.attacking;
  }

  /** Whether its target sleeps by its own spell, and no style is asked for that would wake it. */
  private sparing(f: Fighter): boolean {
    if (f.target === null || f.spares !== f.target || f.held !== null) return false;
    return this.get(f.target).holds.on('sleep', this.time);
  }

  /** Whether it has a bow in its hands and shots for it: it swings at nobody then. */
  private shoots(f: Fighter): boolean {
    return f.spec.spells?.some((s) => s.shot) === true;
  }

  private swingOf(f: Fighter): SwingSpec {
    return f.spec.swing ?? this.plain;
  }

  /** Its rules', its shape's and a style's on it, added. */
  hasteOf(f: Fighter): number {
    const { haste = 0 } = f.charmed.strengths.gifts;
    return f.haste + f.swift + haste - (this.time < f.sluggishUntil ? f.sluggish : 0);
  }

  /** The time a fighter's next swing takes (s): after its haste, and never under the floor. */
  private every(f: Fighter): number {
    return hasted(this.quickened(f).interval, this.hasteOf(f));
  }

  /** Its swing with the quickness that strengthens it. Teeth have none: it does nothing for them. */
  private quickened(f: Fighter): SwingSpec {
    const swing = this.swingOf(f);
    const { quickness: more } = f.charmed.strengths.gifts;
    if (!more || !swing.made) return swing;
    const { attributes } = swing.made;
    const quickness = attributes.quickness + more;
    const by = quicknessFactor(quickness) / quicknessFactor(attributes.quickness);
    const made = { ...swing.made, attributes: { ...attributes, quickness } };
    return { ...swing, interval: swing.interval * by, made };
  }

  private windup(
    f: Fighter,
    to: Fighter,
    ability: AttackId,
    duration: number,
    style?: Blow['style'],
  ): void {
    const of = style?.line ? { line: style.line.id } : {};
    this.emit({
      type: 'windup',
      time: this.time,
      id: f.id,
      target: to.id,
      ability,
      duration,
      ...of,
    });
    const swing = this.swingOf(f);
    this.blows.push({ from: f, to, ability, at: this.time + duration, swing, style });
  }

  // --- Styles with the swing -----------------------------------------------------------------

  /** Whether an ability is a style, and styles go with the swing. */
  private withSwing(ability: AbilityId): ability is StyleId {
    return this.mode === 'swing' && isStyle(ability);
  }

  /** What a style adds (points) to a blow of `swing` that takes `every` s; `spread` is its draw. */
  private styleAdds(rule: Rule, swing: SwingSpec, every: number, spread: number): number {
    return styleDamage(rule, every, attributeShare(swing) * spread);
  }

  private lineStyle(f: Fighter, id: HeldStyle): LineStyle | undefined {
    return f.spec.styles?.find((s) => s.id === id);
  }

  /** What a style adds and costs, one of the two or one of a line. */
  private ruleOf(f: Fighter, style: HeldStyle): Rule {
    if (style === 'strike' || style === 'hamstring') return this.n.abilities[style];
    return this.lineStyle(f, style) ?? { base: 0, vigorPerSecond: 0 };
  }

  /** Short of the vigor for a style by the next swing, or null. */
  private vigorRefusal(f: Fighter, style: HeldStyle): Refusal | null {
    const vigor = styleVigor(this.ruleOf(f, style).vigorPerSecond, this.every(f));
    const due = Math.max(this.time, f.swingAt);
    if (this.vigorAt(f, due) >= vigor - SHORT) return null;
    const later = due > this.time + EPS;
    return { reason: 'vigor', value: vigor, ...(later ? { bySwing: true } : {}) };
  }

  /**
   * The vigor there will be at `at` (s), now or later: what comes back by then, less the styles on
   * their way. One that lands later than `at` is owed already.
   */
  private vigorAt(f: Fighter, at: number): number {
    if (!f.spec.vigor) return f.vigor;
    const { max } = this.n.vigor;
    const rate = this.vigorRate(f);
    let { vigor } = f;
    let from = this.time;
    let owed = 0;
    const until = (t: number) => {
      vigor = Math.max(0, Math.min(max, vigor + rate * Math.max(0, t - from)));
      from = Math.max(from, t);
    };
    const paid = this.blows.filter((b) => b.from === f && b.style).sort((p, q) => p.at - q.at);
    for (const { at: lands, style } of paid) {
      if (lands > at) owed += style!.vigor;
      else {
        until(lands);
        vigor -= style!.vigor;
      }
    }
    until(at);
    return vigor - owed;
  }

  /** Holds a style for the next swing, or none, and tells of it where that is a change. */
  private hold(f: Fighter, style: HeldStyle | null, how: HeldHow): void {
    const was = f.held;
    if (was === style) return;
    f.held = style;
    this.emit({ type: 'held', time: this.time, id: f.id, style, was, how });
  }

  /**
   * The held style, for the swing that begins now and takes `every` s; none, and the refusal is told,
   * short of vigor, or where the opening of a line's is gone.
   */
  private takeHeld(
    f: Fighter,
    every: number,
  ): { id: StyleId; vigor: number; line?: LineStyle } | null {
    const id = f.held;
    if (id === null) return null;
    const line = this.lineStyle(f, id);
    if (id !== 'strike' && id !== 'hamstring' && !(line && this.opens(f.id, line))) {
      this.refuse(f, id, { reason: 'opening' });
      this.hold(f, null, 'opening');
      return null;
    }
    const vigor = styleVigor(this.ruleOf(f, id).vigorPerSecond, every);
    const enough = this.vigorAt(f, this.time) >= vigor - SHORT;
    if (!enough) this.refuse(f, id, { reason: 'vigor', value: vigor });
    this.hold(f, null, enough ? 'struck' : 'vigor');
    if (!enough) return null;
    if (!line) return { id: id as StyleId, vigor };
    // It looks like the cut where it snares, and like Strike where it does not.
    return { id: line.does?.kind === 'snare' ? 'hamstring' : 'strike', vigor, line };
  }

  private stopCharge(f: Fighter, how: ChargeEnd): void {
    const { charging } = f;
    if (!charging) return;
    f.charging = null;
    this.emit({ type: 'chargeEnd', time: this.time, id: f.id, target: charging.target, how });
  }

  /** Breaks off the blows on their way that are `those`. */
  private interrupt(those: (b: Blow) => boolean): void {
    for (let i = this.blows.length - 1; i >= 0; i--) {
      const b = this.blows[i];
      if (!those(b)) continue;
      this.blows.splice(i, 1);
      this.emit({
        type: 'miss',
        time: this.time,
        id: b.from.id,
        target: b.to.id,
        ability: b.ability,
        reason: 'interrupted',
      });
    }
  }

  /** A blow at the end of its wind-up: it lands, unless one of the two is dead by then. */
  private land(b: Blow): void {
    const { from, ability, swing, style, shot } = b;
    let { to } = b;
    if (from.dead || to.dead) {
      this.emit({
        type: 'miss',
        time: this.time,
        id: from.id,
        target: to.id,
        ability,
        reason: from.dead ? 'interrupted' : 'targetDead',
      });
      return;
    }
    this.fought(from, to);
    if (to.spec.retaliates && to.target === null) this.setTarget(to, from.id, 'retaliate');
    const avoided = this.avoided(b);
    // It has not defended itself, and is awake now, whatever comes of the blow.
    this.holds.end(to, 'sleep', 'broken');
    if (avoided) {
      if (style) from.vigor = Math.max(0, from.vigor - style.vigor);
      if (avoided !== 'missed') to.defended = { how: ANSWERS[avoided], from: from.id };
      const both = { time: this.time, id: from.id, target: to.id };
      this.emit({ type: 'miss', ...both, ability, reason: avoided });
      this.casting.struck(to, from);
      return;
    }
    const guard = this.guardOver(b);
    if (guard) {
      if (style) from.vigor = Math.max(0, from.vigor - style.vigor);
      guard.defended = { how: 'block', from: from.id };
      this.fought(from, guard);
      const both = { time: this.time, id: from.id, target: to.id };
      this.emit({ type: 'miss', ...both, ability, reason: 'blocked', by: guard.id });
      return;
    }
    const stepsIn = !shot && this.carer('intercept', to, this.n.care.intercept.reach);
    if (stepsIn) {
      // The blow is on it from here, as if it had been meant for it, and it does not defend itself.
      stepsIn.interceptAt = this.time + this.n.care.intercept.wait;
      this.leaveOff(stepsIn, 'intercept');
      this.emit({
        type: 'intercept',
        time: this.time,
        id: stepsIn.id,
        friend: to.id,
        from: from.id,
      });
      to = stepsIn;
      this.fought(from, to);
    }
    const turned = this.charms.turns(to) && !shot?.shot?.breaksWard;
    this.casting.struck(to, from, !shot && !turned);
    // A power shot breaks the ward it meets and goes on.
    if (turned) {
      if (style) from.vigor = Math.max(0, from.vigor - style.vigor);
      const both = { time: this.time, id: from.id, target: to.id };
      this.emit({ type: 'miss', ...both, ability, reason: 'turned' });
      return;
    }
    if (ability === 'hamstring' && !style) {
      this.slow(from, to);
      return;
    }
    const [lo, hi] = swing.damage;
    // One draw for whatever lands: a blow of the weapon, or Strike with the weapon's own spread.
    let amount = lo + this.rolls.nextFloat() * (hi - lo);
    // The style's part of it, by the same draw: no might is in it, for that is the weapon's.
    let part = 0;
    if (shot) amount = amount * from.might + (shot.shot!.points * amount) / ((lo + hi) / 2);
    else if (style && ability !== 'auto' && ability !== 'spell') {
      from.vigor = Math.max(0, from.vigor - style.vigor);
      const rule = style.line ?? this.n.abilities[ability];
      part = this.styleAdds(rule, swing, style.every, amount / ((lo + hi) / 2));
      amount = amount * from.might + part;
    } else if (ability === 'strike')
      amount *= weaponSeconds(swing, this.n.abilities.strike.seconds) / ((lo + hi) / 2);
    else amount *= from.might;
    // A critical hit is one as a whole.
    const factor = from.critical ? criticalFactor(this.rolls.nextFloat()) : 1;
    const over = to.charmed.over(this.time);
    const armor = armorFactor(to.spec.guard?.armor, from.spec.level ?? PLAIN.level, over);
    const all = factor * from.dealt * this.worth(from) * to.taken * armor * this.left(from, swing);
    const scaled = (points: number) => Math.round(points * all);
    const line = style?.line;
    const second = shot ? 0 : secondShare(swing);
    this.damage(
      to,
      scaled(amount),
      from.id,
      ability,
      from.critical,
      style && scaled(part),
      line?.id,
      shot?.id,
      {
        ...(second > 0 ? { second: scaled((amount - part) * second) } : {}),
        ...(from.critical ? { more: scaled(amount) - Math.round((amount * all) / factor) } : {}),
      },
    );
    if (!shot) this.edges(from, to, swing);
    if (line) {
      from.landed = { style: line.id, on: to.id };
      if (line.does?.kind === 'taunt' && !to.dead) this.anger(to, from, this.n.anger.taunt);
      if (!to.dead) this.affect(from, to, line, ability);
    } else if (style && ability === 'hamstring' && !to.dead) this.slow(from, to, true);
  }

  /**
   * What strengthening adds to a blow of the weapon, and what it costs whoever strikes one with
   * thorns: by the second of the striker's swing, a quarter more or less, and never more than the
   * most its blow does. Neither is made larger by a critical hit or a style, nor less by armor.
   */
  private edges(from: Fighter, to: Fighter, swing: SwingSpec): void {
    const least = (perSecond: number, by: Fighter) =>
      Math.round(
        Math.min(
          swing.damage[1],
          perSecond * swing.interval * (0.75 + 0.5 * this.rolls.nextFloat()),
        ) * this.worth(by),
      );
    const { edge } = from.charmed.strengths.gifts;
    if (edge && !to.dead)
      this.damage(to, least(edge, from), from.id, 'spell', false, undefined, undefined, 'keenEdge');
    const { thorns } = to.charmed.strengths.gifts;
    if (thorns && !from.dead)
      this.damage(from, least(thorns, to), to.id, 'spell', false, undefined, undefined, 'thorns');
  }

  /** Whether a blow that lands now comes to nothing, and how: evaded, parried, blocked or missed. */
  private avoided({ from, to, swing, shot }: Blow): Avoided | null {
    const { luck } = this;
    if (!luck || !to.spec.guard) return null;
    const guard = this.guardNow(to);
    const falls = (chance: number) => chance > 0 && luck.nextFloat() < chance;
    const { made } = swing;
    if (to.out(this.time)) return falls(DEFENSE.miss) ? 'missed' : null;
    const before = this.offFacing(to, from) <= DEFENSE.arc / 2 + EPS;
    // An arrow is neither evaded nor parried: a shield alone stops it.
    if (!shot && !to.unguarded && (before || guard.evadesAround))
      if (falls(evadeChance(guard, made))) return 'evaded';
    if (!to.unguarded && before) {
      if (!shot && falls(parryChance(guard, made, this.attackers(to)))) return 'parried';
      if (guard.block && this.meets(to, from, guard.block.attackers))
        if (falls(blockChance(guard, made))) return 'blocked';
    }
    return falls(DEFENSE.miss) ? 'missed' : null;
  }

  /** What a fighter defends itself with, as curses and what strengthens it leave it now. */
  guardNow({ spec: { guard: own = {} }, charmed }: Fighter): Guard {
    const { dexterity: clumsy = 0, quickness: slow = 0 } = charmed.less(this.time) ?? {};
    return clumsy || slow
      ? {
          ...own,
          dexterity: Math.max(0, (own.dexterity ?? 50) - clumsy),
          quickness: Math.max(0, (own.quickness ?? 50) - slow),
        }
      : own;
  }

  /** The share of its blow that curses leave a fighter. */
  private left(f: Fighter, swing: SwingSpec): number {
    const less = f.charmed.less(this.time);
    const ill = f.ails.weaker(this.time);
    if (!less && !ill) return 1;
    const strength = ill * (swing.made?.attributes.strength ?? RULES.blow.attribute.plain);
    return weakened(swing, { ...less, strength: (less?.strength ?? 0) + strength });
  }

  /** How many are at a fighter now: those that have it as their target and can reach it. */
  private attackers(to: Fighter): number {
    let n = 0;
    for (const f of this.fighters.values()) {
      if (f.dead || f.target !== to.id || !this.hostile(f, to)) continue;
      if (this.distance(f, to) <= (this.swingOf(f).reach ?? this.n.melee.reach)) n++;
    }
    return n;
  }

  /** Whether a shield that stops `most` attackers in a round can meet this one's blow; a round is the striker's swing. */
  private meets(to: Fighter, from: Fighter, most: number): boolean {
    const met = to.shieldsOff;
    for (const [id, until] of met) if (until < this.time - EPS) met.delete(id);
    if (!met.has(from.id) && met.size >= most) return false;
    met.set(from.id, this.time + this.every(from));
    return true;
  }

  /** What a line's style does to whom it hit, beyond its damage. */
  private affect(from: Fighter, to: Fighter, { does }: LineStyle, ability: AttackId): void {
    const now = this.time;
    const both = { time: now, id: from.id, target: to.id };
    switch (does?.kind) {
      case 'snare':
        this.slow(from, to, true, { factor: does.factor, duration: does.lasts });
        break;
      case 'stun': {
        if (!this.holds.stun(from, to, does.lasts, this.n.styles.stunAgain))
          this.emit({ type: 'immune', ...both, ability, hit: true, hold: 'stun' });
        break;
      }
      case 'bleed': {
        // The worse of two wounds bleeds.
        if (to.wound && to.wound.points > does.points) break;
        const at = to.wound?.at ?? now + this.n.styles.bleedEvery;
        to.wound = { by: from.id, points: does.points, at, until: now + does.lasts };
        this.emit({ type: 'wound', ...both, points: does.points, duration: does.lasts });
        break;
      }
      case 'slowSwing':
        if (now < to.sluggishUntil && to.sluggish > does.share) break;
        to.sluggish = does.share;
        to.sluggishUntil = now + does.lasts;
        this.emit({ type: 'slowSwing', ...both, share: does.share, duration: does.lasts });
        break;
    }
  }

  /** A wound's ticks that are due. */
  private bleed(f: Fighter, now: number): void {
    while (f.wound && f.wound.at <= now + EPS) {
      const { by, points, at, until } = f.wound;
      const next = at + this.n.styles.bleedEvery;
      if (next > until + EPS) f.wound = null;
      else f.wound.at = next;
      f.lastFight = now;
      const health = Math.max(0, f.health - points);
      this.emit({ type: 'bleed', time: now, id: by, target: f.id, amount: points, health });
      this.damage(f, points, by);
      if (f.dead) return;
    }
  }

  /** Off with whatever styles and charms laid on it, and with the openings it had. */
  private clean(f: Fighter): void {
    this.charms.silence(f);
    f.charmed.clear();
    f.wound = f.landed = f.defended = null;
    f.ails.clear();
    f.sluggish = 0;
    f.sluggishUntil = -Infinity;
    f.holds.clear(false);
  }

  /**
   * The target goes at a share of its speed for a while, by _Hamstring cut_ or another style, unless
   * nothing may hold it now. `hit`: a hit was told.
   */
  private slow(
    from: Fighter,
    to: Fighter,
    hit = false,
    by?: { factor: number; duration: number },
  ): void {
    const { slow, duration } = this.n.abilities.hamstring;
    const how = by ?? { factor: slow, duration };
    if (to.unstoppable) {
      const both = { time: this.time, id: from.id, target: to.id };
      this.emit({ type: 'immune', ...both, ability: 'hamstring', ...(hit ? { hit } : {}) });
      return;
    }
    to.slowUntil = this.time + how.duration;
    to.slowFactor = how.factor;
    const both = { time: this.time, id: from.id, target: to.id };
    this.emit({ type: 'slow', ...both, ...how, ...(hit ? { hit } : {}) });
  }

  private endSlow(f: Fighter): void {
    if (f.slowUntil <= this.time) return;
    f.slowUntil = -Infinity;
    f.slowFactor = 1;
    this.emit({ type: 'slowEnd', time: this.time, id: f.id });
  }

  private damage(
    to: Fighter,
    amount: number,
    by: string | null,
    ability?: AttackId,
    critical = false,
    style?: number,
    line?: LineStyleId,
    spell?: SpellId,
    parts: { second?: number; more?: number } = {},
  ): void {
    const lost = Math.min(amount, to.health);
    to.health = Math.max(0, to.health - amount);
    if (by !== null && lost > 0) to.hurtBy.set(by, (to.hurtBy.get(by) ?? 0) + lost);
    const angers = by === null ? undefined : this.fighters.get(by);
    if (angers) this.anger(to, angers, amount);
    if (by !== null) {
      this.holds.hurt(to);
      // Damage of any kind ends a slow (D-1386).
      this.endSlow(to);
    }
    if (by !== null && ability)
      this.emit({
        type: 'hit',
        time: this.time,
        id: by,
        target: to.id,
        ability,
        amount,
        health: to.health,
        ...(critical ? { critical: true } : {}),
        ...(style !== undefined ? { style } : {}),
        ...(line ? { line } : {}),
        ...(spell ? { spell } : {}),
        ...parts,
      });
    if (to.health <= 0) this.die(to, by);
  }

  private die(f: Fighter, by: string | null): void {
    f.dead = true;
    f.bid = null;
    f.diedAt = this.time;
    f.heal = null;
    f.slowUntil = -Infinity;
    f.slowFactor = 1;
    this.clean(f);
    this.stopSurge(f);
    this.stopSprint(f, 'death');
    this.forget(f);
    this.interrupt((b) => b.from === f);
    this.casting.stop(f, 'death');
    f.quick = false;
    const lost = [...f.hurtBy.values()].reduce((sum, points) => sum + points, 0);
    const shares = Object.fromEntries([...f.hurtBy].map(([id, points]) => [id, points / lost]));
    f.hurtBy.clear();
    this.emit({ type: 'death', time: this.time, id: f.id, by, shares });
    this.stopCharge(f, 'broken');
    for (const g of this.fighters.values())
      if (g.charging?.target === f.id) this.stopCharge(g, 'target');
    this.hold(f, null, 'death');
    if (f.target !== null) this.setTarget(f, null, 'death');
    // Fighters that took it as their target because it struck them let it go.
    for (const g of this.fighters.values())
      if (g.target === f.id && g.spec.retaliates) this.setTarget(g, null, 'death');
  }

  /** Both are in the fight now. */
  private fought(a: Fighter, b: Fighter): void {
    a.lastFight = b.lastFight = this.time;
  }

  /** Drops a target out of sight for `lostAfter` seconds. */
  private track(f: Fighter, now: number): void {
    if (f.target === null) return;
    const t = this.get(f.target);
    if (this.sight(f, t)) {
      f.unseenSince = null;
      return;
    }
    if (f.unseenSince === null) f.unseenSince = now;
    else if (now - f.unseenSince >= this.n.targeting.lostAfter) this.setTarget(f, null, 'lost');
  }

  private setTarget(f: Fighter, target: string | null, how: TargetHow): void {
    f.target = target;
    f.unseenSince = null;
    if (f.charging && f.charging.target !== target) this.stopCharge(f, 'target');
    this.emit({ type: 'target', time: this.time, id: f.id, target, how });
  }

  private refuse(f: Fighter, action: CombatAction, r: Refusal): false {
    this.emit({
      type: 'refused',
      time: this.time,
      id: f.id,
      action,
      reason: r.reason,
      text: refusalText(r, action),
    });
    return false;
  }

  private emit(e: CombatEvent): void {
    this.events.push(e);
  }
}
