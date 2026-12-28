/**
 * The character's animator (P-051, sections 3, 5 and 6): what a character does each frame goes
 * in as an `ActorDrive`, its bones in model space and its skin's matrices come out. The rules
 * lead: nothing here moves the body, refuses an input or tells the rules when a blow lands.
 *
 * The order of a frame:
 *
 * 1. the base: locomotion on one phase, or jump, air, fall, land, swim, slide, sit, stunned, dead;
 * 2. the upper body: the ready stance, then an action (attack, cast, block, draw, life, emote),
 *    masked at the spine while the body moves and over the whole body while it stands;
 *    a change of clip in 1 or 2 is inertialized;
 * 3. additive flinches and the breath;
 * 4. hips toward the motion, chest toward the facing, lean, the shifting of one's weight between two
 *    blows, look-at, the feet on the ground.
 *
 * A frame allocates nothing. The state advances every update whatever the level of detail; only
 * the pose is evaluated less often.
 */
import { contactAt, Locomotion, LOCOMOTION_TUNING } from './blendspace';
import type { AnimClip, Striking } from './clip';
import { HaftHold } from './haft';
import { FootIK, IK_TUNING, Lean, LookAt } from './ik';
import type { BodyMotion, GroundHit, GroundProbe } from './ik';
import { Inertializer } from './inertialize';
import {
  clamp,
  flatLength,
  quatAxis,
  quatBetween,
  quatMul,
  quatNormalize,
  smoothstep,
  wrapAngle,
} from './math';
import {
  addAdditive,
  addClip,
  beginBlend,
  blendMasked,
  createMask,
  createModelPose,
  copyProportions,
  createModelTurns,
  createPose,
  createProportions,
  endBlend,
  forwardKinematics,
  modelMatrices,
  placeBone,
  sampleClip,
  skinningPalette,
} from './pose';
import type { BoneMask, ModelPose, ModelTurns, Pose, Proportions } from './pose';
import type { Rig } from './rig';
import { ANIM_SETS, HIT_SIDES, setOf } from './roles';
import type {
  AnimOffHand,
  AnimSet,
  AnimWeaponClass,
  AttackVariant,
  ClipRole,
  ClipSet,
  Emote,
  Frenzy,
  CastPhase,
  HitSide,
  LifeAction,
  Posture,
} from './roles';
import { Spring } from './spring';
import { gatheredAt } from './stroke';

/** What happened to the character since the last frame. */
export type DriveEvent =
  | { type: 'jump' }
  /** `speed`: how fast it came down (m/s, positive). */
  | { type: 'land'; speed: number }
  /** `windup`: seconds until the blow lands. A variant is picked, never the last one, if left out. */
  | { type: 'attack'; windup: number; variant?: AttackVariant }
  | { type: 'castStart' }
  | { type: 'castRelease' }
  /** Ends an attack, a cast, an emote or a life action under way. */
  | { type: 'interrupt' }
  /** `lasts`: seconds until it goes down by itself, for one blow parried or blocked. */
  | { type: 'block'; on: boolean; lasts?: number }
  /** `x`, `z`: toward where the blow came from, in model space; `severity` 0 to 1. */
  | { type: 'hit'; x: number; z: number; severity: number }
  | { type: 'stun'; on: boolean }
  | { type: 'death' }
  | { type: 'revive' }
  | { type: 'draw' }
  | { type: 'sheathe' }
  | { type: 'emote'; emote: Emote }
  /**
   * A frenzy is for the eye alone, and part of a fight: it breaks off a blow's way back as another
   * blow would, and blows, spells and blocks break it off at once. A blow that has not landed is
   * never touched by it: it waits until that is down, and goes on from where it would be by then,
   * or from its thrust (the clip's `release`) where that would be over.
   * It ends by itself.
   */
  | { type: 'frenzy'; phase: Frenzy }
  /** `on` false ends a life action that goes on, by its way out where the clip has one. */
  | { type: 'life'; action: LifeAction; on: boolean };

/** What the character does now. The host fills one and keeps it. */
export interface ActorDrive {
  /** m/s: forward and right of the facing, and up. */
  readonly velocity: { forward: number; right: number; up: number };
  /** rad/s, clockwise as the heading. */
  turnRate: number;
  onGround: boolean;
  swimming: boolean;
  /** How high the water's surface is over the body's feet (m), read while it swims. */
  waterline: number;
  /** On ground too steep to stand on, going down it. */
  sliding: boolean;
  /** Off its feet, in `posture`; `seat` is how high the seat is over the feet's ground (m). */
  sitting: boolean;
  posture: Posture;
  seat: number | null;
  stance: 'relaxed' | 'combat';
  /** In a charge (D-1070): faster than any run, low and head first. */
  charging: boolean;
  weaponClass: AnimWeaponClass;
  /** What it holds as a staff is a spear: two blows in three are thrusts. */
  thrusts: boolean;
  /** Beside a one-handed weapon. */
  offHand: AnimOffHand;
  /** Whether the rules have the weapon out. */
  drawn: boolean;
  /** Where to look, in model space, or null. */
  lookAt: { x: number; y: number; z: number } | null;
  /** The ground round the feet; null for flat ground. */
  probe: GroundProbe | null;
  /** Read and emptied by `update`. */
  readonly events: DriveEvent[];
}

export function createDrive(): ActorDrive {
  return {
    velocity: { forward: 0, right: 0, up: 0 },
    turnRate: 0,
    onGround: true,
    swimming: false,
    waterline: 0,
    sliding: false,
    sitting: false,
    posture: 'sit',
    seat: null,
    stance: 'relaxed',
    charging: false,
    weaponClass: 'unarmed',
    thrusts: false,
    offHand: 'none',
    drawn: false,
    lookAt: null,
    probe: null,
    events: [],
  };
}

export type BaseState =
  | 'locomotion'
  | 'jump'
  | 'air'
  | 'fall'
  | 'land'
  | 'swim'
  | 'slide'
  | 'sitDown'
  | 'sit'
  | 'sitUp'
  | 'stunned'
  | 'dead'
  | 'rise';

export type ActionState =
  | 'none'
  | 'attack'
  | 'castStart'
  | 'castLoop'
  | 'castRelease'
  | 'block'
  | 'draw'
  | 'sheathe'
  | 'life'
  | 'emote'
  | 'frenzy';

/** Where each base state may go. Any change not listed is refused. */
export const BASE_TRANSITIONS: Readonly<Record<BaseState, readonly BaseState[]>> = {
  locomotion: ['jump', 'air', 'swim', 'slide', 'sitDown', 'stunned', 'dead'],
  jump: ['air', 'fall', 'land', 'locomotion', 'swim', 'stunned', 'dead'],
  air: ['jump', 'fall', 'land', 'locomotion', 'swim', 'stunned', 'dead'],
  fall: ['land', 'locomotion', 'swim', 'stunned', 'dead'],
  land: ['locomotion', 'jump', 'air', 'swim', 'slide', 'sitDown', 'stunned', 'dead'],
  swim: ['locomotion', 'jump', 'air', 'stunned', 'dead'],
  slide: ['locomotion', 'jump', 'air', 'swim', 'stunned', 'dead'],
  sitDown: ['sit', 'sitUp', 'locomotion', 'jump', 'air', 'swim', 'stunned', 'dead'],
  sit: ['sitUp', 'locomotion', 'jump', 'air', 'swim', 'stunned', 'dead'],
  sitUp: ['locomotion', 'sitDown', 'jump', 'air', 'swim', 'stunned', 'dead'],
  stunned: ['locomotion', 'air', 'swim', 'dead'],
  dead: ['rise'],
  rise: ['locomotion', 'jump', 'air', 'swim', 'stunned', 'dead'],
};

const FIGHT: readonly ActionState[] = [
  'attack',
  'castStart',
  'castRelease',
  'block',
  'draw',
  'sheathe',
  'frenzy',
];

/** Where each action may go. A fight breaks off life and emotes, never the reverse. */
export const ACTION_TRANSITIONS: Readonly<Record<ActionState, readonly ActionState[]>> = {
  none: [...FIGHT, 'life', 'emote'],
  attack: ['none', ...FIGHT],
  castStart: ['none', 'castLoop', ...FIGHT],
  castLoop: ['none', ...FIGHT],
  castRelease: ['none', ...FIGHT],
  block: ['none', ...FIGHT],
  draw: ['none', ...FIGHT],
  sheathe: ['none', ...FIGHT],
  frenzy: ['none', ...FIGHT],
  life: ['none', ...FIGHT, 'life', 'emote'],
  emote: ['none', ...FIGHT, 'life', 'emote'],
};

/** The base states in which hands and mouth are free to act. */
const ACTS: Readonly<Record<BaseState, boolean>> = {
  locomotion: true,
  jump: true,
  air: true,
  fall: true,
  land: true,
  swim: true,
  slide: true,
  sitDown: false,
  sit: true,
  sitUp: true,
  stunned: false,
  dead: false,
  rise: false,
};

/** The base states in which a body carries itself as its people does. */
const UPRIGHT: Readonly<Record<BaseState, boolean>> = {
  locomotion: true,
  jump: true,
  air: true,
  fall: true,
  land: true,
  swim: false,
  slide: false,
  sitDown: false,
  sit: false,
  sitUp: true,
  stunned: true,
  dead: false,
  rise: false,
};

/** The base states of one who is off its feet, or on the way there or back. */
const SITS: Readonly<Partial<Record<BaseState, boolean>>> = {
  sitDown: true,
  sit: true,
  sitUp: true,
};

/** The staff's blow with its upper end, level. */
const THRUST = 2;

export const ANIMATOR_TUNING = {
  /** Half the way from one clip to the next, in s, by the base state entered. */
  enter: {
    locomotion: 0.1,
    jump: 0.045,
    air: 0.1,
    fall: 0.14,
    land: 0.045,
    swim: 0.16,
    slide: 0.11,
    sitDown: 0.12,
    sit: 0.1,
    sitUp: 0.12,
    stunned: 0.08,
    dead: 0.08,
    rise: 0.16,
  } satisfies Record<BaseState, number>,
  /** The same into an action and out of it. */
  actionIn: 0.05,
  actionOut: 0.11,
  /** A wind-up plays its clip at most this much faster; a shorter one starts further in. */
  maxWindupRate: 3,
  /** Where a clip without a marker lands its blow, or changes the weapon's place (share). */
  impactAt: 0.4,
  /**
   * A frenzy's arms may be over the head where a blow takes over: half the way in this share of the
   * wind-up, at most so long (s), so that nothing is left of them when it lands.
   */
  frenzyOut: { share: 0.3, most: 0.1 },
  /**
   * One that waited for a blow begins so long after that has landed (s), if no more of it than this
   * share is over by then.
   */
  frenzyAfter: { landed: 0.12, over: 0.8 },
  /** Blows that land closer than this show as one (s). */
  blowApart: 0.1,
  /** A spell leaves the hand this soon after its release (s). */
  releaseLead: 0.08,
  /** Off the ground this long without a jump counts as falling off something (s). */
  airGrace: 0.12,
  /** Falling faster than this is a fall, not a jump's far side (m/s). */
  fallSpeed: 8,
  /** Landing faster than this while nearly still plays the landing clip (m/s). */
  hardLanding: 5,
  /** The speed past which a landing runs on and sitting ends (m/s). */
  runOn: 1.2,
  /** The pelvis's push down at a landing, per m/s of it (m/s), and the most (m/s). */
  dipPerSpeed: 1.2,
  maxDip: 14,
  dipHalflife: 0.09,
  /** The body stands below this and the legs join the upper body (m/s). */
  standSpeed: 0.35,
  /** How much of the ready stance the arms keep at a run. */
  readyMoving: 0.4,
  /** The flinch without a clip: the chest's turn rate at a full blow (rad/s). */
  knock: 13,
  knockHalflife: 0.07,
  /**
   * A slide this long sits the body down, and it gets up this long after the slope lets it go (s):
   * a few steep centimeters between two strides are run over.
   */
  slideFrom: 0.16,
  slideUntil: 0.12,
  /** The legs lie on the ground this far ahead (m); the body goes so much of the way with it. */
  slideReach: 0.5,
  slideTilt: 0.85,
  /** How far a slide's clip is held out of the ground (m). */
  slideLift: 0.1,
  /** How far under the water's surface the swim clips' ground lies (m), and how soon it is there (s). */
  floatAt: 0.1,
  floatHalflife: 0.14,
  /** The swim clips' rates, and the angle past which one swims astern, on the back (rad). */
  swimRate: { min: 0.8, max: 1.6 },
  astern: 1.8,
  recline: 0.85,
  /**
   * A swimmer who falls turns on the back (rad) and drifts, its limbs slow, a little deeper (m).
   * `limp` is how far the arms hang as when it stands: treading water they would reach for the sky.
   */
  drift: { recline: 1.4, halflife: 0.38, rate: 0.3, sink: 0.26, limp: 0.7 },
  /** How soon a body that swims or slides has turned into its motion (s, half the way). */
  bodyTurnHalflife: 0.12,
  /** The hips' joint over what the body sits on (m). */
  seatFlesh: 0.1,
  /** The breath: the chest's lift at rest and out of breath (rad), breaths a second. */
  breath: { calm: 0.008, hard: 0.024, rate: 0.24, hardRate: 0.55 },
  /**
   * In the guard between two blows, several seconds with a slow weapon (WP-2.172), nobody stands like
   * a post: the weight goes from one foot to the other and back every `every` s, the body tilting by
   * `tilt` (rad) to the side over the feet, which stay, and by `reach` toward the other and back
   * twice meanwhile, with the chest turning by `turn`. In a beast's shape it does so faster and
   * wider, and breathes hard. It comes and goes by half in `halflife` s and is gone as a blow is
   * struck.
   */
  waiting: {
    halflife: { in: 0.22, out: 0.05 },
    person: { every: 2.7, tilt: 0.035, reach: 0.02, turn: 0.08, breath: 0.35 },
    beast: { every: 1.9, tilt: 0.065, reach: 0.035, turn: 0.2, breath: 1.6 },
  },
  /**
   * A charge (WP-2.170): no stride keeps up with 25 m/s, so the feet are not held to the ground,
   * and what says how fast it goes is the body, that lies forward by `lean` (rad) over a long
   * stride of `stride` rounds a second. It comes and goes by half in `halflife` s, and what is left
   * of the roar's clip ends as it begins: the arms come down with the trunk.
   */
  charge: { lean: 0.3, stride: 1.9, halflife: { in: 0.045, out: 0.08 } },
};

/** 0: everything. 1: no IK, breath, or look but level. 2: the last pose held. */
export type DetailLevel = 0 | 1 | 2;

/** What an action that has a name of its own is called. */
type Doing = LifeAction | Emote | Frenzy;

/** What each layer is doing. */
export interface AnimatorState {
  base: BaseState;
  action: ActionState;
  /** The ready stance's weight, 0 to 1. */
  ready: number;
  /** How much the actions take the legs along, 0 to 1. */
  whole: number;
  /** Flinches playing. */
  flinches: number;
  /** The life action, emote or frenzy that plays. */
  doing: Doing | null;
  /** The clips the base (null: the locomotion blend) and the action play, and where (s). */
  baseClip: string | null;
  baseTime: number;
  actionClip: string | null;
  actionTime: number;
}

/** How a people carries itself, over every pose: a stoop, bent knees, arms off the body. */
export interface Carriage {
  /**
   * Turns the pose's bones: the trunk, head and legs by `body`, the arms by `arms` of the way
   * (0 to 1), and by `cry` and `rush` what it does besides while it roars and while it charges. The
   * animator keeps the feet as far off the ground as they were.
   */
  lay(pose: Pose, body: number, arms: number, cry?: number, rush?: number): void;
}

export interface AnimatorOptions {
  proportions?: Proportions;
  carriage?: Carriage;
  /** Whether it is restless in its guard, as a beast is. */
  restless?: boolean;
  /** Shifts which updates a divisor skips, so a crowd does not evaluate on one frame. */
  stagger?: number;
}

interface Flinch {
  clip: AnimClip | null;
  time: number;
  weight: number;
}

/** What an `interrupt` ends. */
const BREAKS: Partial<Record<ActionState, true>> = {
  attack: true,
  castStart: true,
  castLoop: true,
  castRelease: true,
  emote: true,
  life: true,
  frenzy: true,
};
/** What may be done while walking. */
export const WHILE_WALKING: ReadonlySet<Doing> = new Set<Doing>([
  'talk1',
  'talk2',
  'wave',
  'cheer',
  'point',
  'shrug',
  'no',
  'laugh',
]);
/** What goes round until it is stopped. */
const GOES_ON: ReadonlySet<Doing | null> = new Set<Doing | null>(['talk1', 'talk2', 'dance']);
const real = (v: number) => (Number.isFinite(v) ? v : 0);

/** Where a clip lands its blow, lets the spell go or changes the weapon's place (s). */
function markerOf(action: 'attack' | 'castRelease' | 'draw' | 'sheathe', clip: AnimClip): number {
  const { impact, release } = clip.markers;
  const at = action === 'attack' ? (impact ?? release) : (release ?? impact);
  return at ?? clip.duration * ANIMATOR_TUNING.impactAt;
}

/** What a ready stance is looked up by: the set, or what is on the left arm. */
type Stand = AnimSet | 'shield' | 'focus';

const readyClips = (clips: ClipSet): Record<Stand, AnimClip | null> => ({
  unarmed: clips.get('ready.unarmed'),
  oneHanded: clips.get('ready.oneHanded'),
  twoHanded: clips.get('ready.twoHanded'),
  bow: clips.get('ready.bow'),
  staff: clips.get('ready.staff'),
  shield: clips.get('ready.shield'),
  focus: clips.get('ready.focus'),
  dual: clips.get('ready.dual'),
});

/** Each set's blows that are not another one's clip. */
function ownBlows(clips: ClipSet): Record<AnimSet, readonly AttackVariant[]> {
  const of = (w: AnimSet): AttackVariant[] => {
    const seen = new Set<string>();
    return ([1, 2, 3] as const).filter((v) => {
      const name = clips.get(`attack.${w}.${v}`)?.name;
      return name !== undefined && !seen.has(name) && !!seen.add(name);
    });
  };
  const [unarmed, oneHanded, twoHanded, bow, staff, dual] = ANIM_SETS.map(of);
  return { unarmed, oneHanded, twoHanded, bow, staff, dual };
}

/** How high the seat is that a clip sits on (m): under the hips' joint by the flesh there. */
function seatOf(rig: Rig, clip: AnimClip): number {
  const pose = createPose(rig);
  const model = createModelPose(rig);
  sampleClip(clip, rig, 0, pose);
  forwardKinematics(rig, pose, createProportions(rig), model);
  return Math.max(0, model.t[rig.role.pelvis * 3 + 1] - ANIMATOR_TUNING.seatFlesh);
}

/** What another animator goes on with (`takeOver`): all that eases. */
const SPRINGS = [
  'vForward',
  'vRight',
  'vTurn',
  'hips',
  'ready',
  'whole',
  'grounded',
  'dip',
  'lie',
  'aimed',
  'slopeX',
  'slopeZ',
  'afloat',
  'reclined',
  'knockForward',
  'knockLeft',
  'exertion',
  'waits',
  'carried',
  'armsCarried',
  'cry',
  'rush',
  'seated',
] as const;

function legBones(rig: Rig): number[] {
  const on = new Set<number>();
  for (let b of [rig.role.ballL, rig.role.ballR])
    for (; b >= 0 && !on.has(b); b = rig.parent[b]) on.add(b);
  return [...on].sort((a, b) => a - b);
}

export class CharacterAnimator {
  readonly rig: Rig;
  readonly proportions: Proportions;
  carriage: Carriage | null;
  /** Whether it is restless in its guard, as a beast is. */
  restless: boolean;
  /** The bones in model space (m). */
  readonly model: ModelPose;
  /** Each bone's model matrix, column-major, 16 a bone, with the body's proportions. */
  readonly matrices: Float32Array;
  /** The skin's matrices: `matrices` times the inverse bind matrices. */
  readonly palette: Float32Array;
  locomotion: Locomotion;
  readonly feet: FootIK;
  readonly look: LookAt;
  readonly lean = new Lean();
  readonly state: AnimatorState = {
    base: 'locomotion',
    action: 'none',
    ready: 0,
    whole: 1,
    flinches: 0,
    doing: null,
    baseClip: null,
    baseTime: 0,
    actionClip: null,
    actionTime: 0,
  };
  /** Whether an attack's blow, or a cast's or arrow's release, fell in the last update. */
  impact = false;
  released = false;
  /** Which hand the last blow is struck with. Of both, `impact` tells the right's, `second` the left's. */
  strikes: Striking = 'right';
  /** Whether the left hand's weapon landed in the last update, after the right one's. */
  second = false;
  /**
   * Whether the hand got to what a life action is about: the lid, the herb, the latch; or a roar
   * to its fullest.
   */
  touched = false;
  /** Whether a foot came down in the last update, for sound and dust. */
  footfallL = false;
  footfallR = false;
  /** Whether the weapon hangs in the hand rather than on the back. */
  weaponInHand = false;
  /** Where a bow's arrow is: nowhere, in the drawing hand, or on the string with the hand. */
  arrow: 'none' | 'hand' | 'string' = 'none';
  detail: DetailLevel = 0;
  private divisor = 1;
  private updates: number;
  private pending = 0;
  private evaluated = false;

  private readonly pose: Pose;
  private readonly layer: Pose;
  private readonly reference: Pose;
  private readonly turns: ModelTurns;
  private readonly upper: BoneMask;
  private readonly arms: BoneMask;
  private readonly inertia: Inertializer;
  private readonly motion: BodyMotion = { forward: 0, right: 0, turnRate: 0 };
  private readonly hit: GroundHit = { height: 0, nx: 0, ny: 1, nz: 0 };

  private readonly vForward = new Spring();
  private readonly vRight = new Spring();
  private readonly vTurn = new Spring();
  private readonly hips = new Spring();
  private readonly ready = new Spring();
  private readonly whole = new Spring(1);
  private readonly grounded = new Spring(1);
  private readonly dip = new Spring();
  private readonly lie = new Spring();
  /** The whole body's turn into its motion, in water and on a slide (rad, clockwise). */
  private readonly aimed = new Spring();
  /** Where the slope under a slide points the body's up, across and ahead. */
  private readonly slopeX = new Spring();
  private readonly slopeZ = new Spring();
  /** How far the water holds the body up (m), and how far it lies back (rad). */
  private readonly afloat = new Spring();
  private readonly reclined = new Spring();
  private readonly knockForward = new Spring();
  private readonly knockLeft = new Spring();
  private readonly exertion = new Spring();
  /** How far it is in its guard with no blow under way, 0 to 1, and where in its shifting (rounds). */
  private readonly waits = new Spring();
  private waitPhase = 0;
  private readonly carried = new Spring(1);
  private readonly armsCarried = new Spring(1);
  /** How far it is in the cry of a roar, 0 to 1. */
  private readonly cry = new Spring(0);
  /** How far it is in a charge, 0 to 1. */
  private readonly rush = new Spring(0);
  /** The bones from the root to the feet, parents first. */
  private readonly legs: readonly number[];

  private baseClip: AnimClip | null = null;
  private baseRole: ClipRole | null = null;
  private baseTime = 0;
  private swimTime = 0;
  private swimShare = 0;
  private airTime = 0;
  /** How long it has slid, and how long ago it last did (s). */
  private slideTime = 0;
  private slideSince = 1;
  private astern = false;
  /** Fallen in the water: it drifts on it. */
  private drifts = false;
  private fastest = 0;
  private stunned = false;
  private lastYaw = 0;
  private lastReversed = false;

  private actionClip: AnimClip | null = null;
  private actionRole: ClipRole | null = null;
  private actionTime = 0;
  /** Seconds since the action began, and how its clip follows them. */
  private actionAge = 0;
  private windup = 0;
  private startAt = 0;
  private marker = 0;
  private lead = 1;
  /** Up to where a wind-up longer than the clip's draws the weapon back (s of the clip); else 0. */
  private gathers = 0;
  private marked = false;
  private actionName: Doing | null = null;
  /** Whether a life action keeps going round in the middle of its clip. */
  private holding = false;
  private blocking = false;
  /** Seconds until the block goes down by itself; Infinity until it is told to. */
  private blockLeft = Infinity;
  /** The blows of each class that have a clip of their own, the last one struck, and the dice. */
  private blows: Record<AnimSet, readonly AttackVariant[]>;
  private lastBlow = 0;
  /** How many blows of a spear there were. */
  private thrusts = 0;
  /** A blow that waits for the one on its way to land: until its own impact (s, −1: none). */
  private nextIn = -1;
  private nextVariant: AttackVariant | 0 = 0;
  /** A frenzy that waits for a blow to land, and how long ago the last one was told (s). */
  private frenzied: Frenzy | null = null;
  private frenziedFor = 0;
  private dice: number;
  private readyClip: AnimClip | null = null;
  private readyTime = 0;
  private breathPhase = 0;
  /** The weapon's class as the drive last had it, and what the other hand has. */
  private held: AnimWeaponClass = 'unarmed';
  private other: AnimOffHand = 'none';
  private posture: Posture = 'sit';
  /** How far a seat is under the one the clip sits on (m). */
  private readonly seated = new Spring();
  private seatHeight = 0;
  private readonly haft: HaftHold;
  /** The ready stances by class, looked up once: a frame builds no names. */
  private readyClips: Record<Stand, AnimClip | null>;
  private swimSpeed = 1.2;
  /** The clips' version all of that was looked up in, and what the body sits by. */
  private known: number;
  private seat: AnimClip | null = null;
  private readonly flinches: Flinch[] = [
    { clip: null, time: 0, weight: 0 },
    { clip: null, time: 0, weight: 0 },
    { clip: null, time: 0, weight: 0 },
  ];

  constructor(
    readonly clips: ClipSet,
    options: AnimatorOptions = {},
  ) {
    const rig = (this.rig = clips.rig);
    this.proportions = createProportions(rig);
    if (options.proportions) copyProportions(options.proportions, this.proportions);
    this.carriage = options.carriage ?? null;
    this.restless = options.restless ?? false;
    this.updates = options.stagger ?? 0;
    this.legs = legBones(rig);
    this.model = createModelPose(rig);
    this.matrices = new Float32Array(rig.count * 16);
    this.palette = new Float32Array(rig.count * 16);
    this.locomotion = new Locomotion(
      clips.locomotion,
      this.proportions.scale * this.proportions.pelvis,
    );
    // Those who stand side by side do not shift their weight at once.
    this.locomotion.idleTime = this.updates * 7.3;
    this.feet = new FootIK(rig, this.proportions);
    this.readyClips = readyClips(clips);
    this.blows = ownBlows(clips);
    this.known = clips.version;
    this.measure();
    this.dice = 1 + (options.stagger ?? 0) * 7919;
    this.haft = new HaftHold(rig, this.proportions, clips.body);
    this.look = new LookAt(rig);
    this.pose = createPose(rig);
    this.layer = createPose(rig);
    this.reference = createPose(rig);
    this.turns = createModelTurns(rig);
    this.inertia = new Inertializer(rig);
    this.upper = createMask(rig, {
      root: 0,
      pelvis: 0,
      spine1: 0.4,
      spine2: 0.75,
      spine3: 1,
      thighL: 0,
      thighR: 0,
    });
    this.arms = createMask(rig, { root: 0, clavicleL: 1, clavicleR: 1 });
  }

  /** What is read off the clips themselves. */
  private measure(): void {
    const { clips, rig } = this;
    const seat = clips.get('sit.loop');
    if (seat !== this.seat) this.seatHeight = seat ? seatOf(rig, seat) : 0;
    this.seat = seat;
    const swim = clips.get('swim.forward')?.speed;
    const own = swim ? flatLength(swim.x, swim.z) : 0;
    this.swimSpeed = own > 0.2 ? own : 1.2;
  }

  /** Looks everything up again after more clips came. What plays goes on to its end. */
  private refresh(): void {
    const { clips, proportions } = this;
    this.known = clips.version;
    this.readyClips = readyClips(clips);
    this.blows = ownBlows(clips);
    this.measure();
    const old = this.locomotion.clips;
    if (old !== clips.locomotion) {
      this.locomotion = new Locomotion(clips.locomotion, proportions.scale * proportions.pelvis);
      // Out of the rest pose nothing moves: whoever had no clip at all was not on the screen.
      if (old.idle === clips.rest) this.inertia.reset();
      else this.inertia.request(ANIMATOR_TUNING.enter.locomotion);
    }
    // One that sits without a clip for it stood until now.
    if (this.state.base === 'sit' && this.baseRole) {
      const clip = clips.get(this.baseRole);
      if (clip !== this.baseClip) this.inertia.request(ANIMATOR_TUNING.enter.sit);
      this.baseClip = clip;
    }
  }

  /** Sets the level of detail; the pose is evaluated every `divisor` updates. */
  setDetail(level: DetailLevel, divisor = 1): void {
    if (level !== 0 && this.detail === 0) this.feet.reset();
    // Coming back from a hold, the pose on record is old: take the new one as it is.
    if (this.detail === 2 && level !== 2) {
      this.inertia.reset();
      this.evaluated = false;
    }
    this.detail = level;
    this.divisor = Math.max(1, Math.round(divisor));
  }

  /** Gives the body other proportions where it stands, as a character creator's sliders do. */
  setProportions(p: Proportions): void {
    copyProportions(p, this.proportions);
    this.locomotion.legScale = p.scale * p.pelvis;
    this.feet.reset();
  }

  /**
   * Goes on where another animator is, for a character that takes a body of another frame or with
   * clips of its own in the middle of what it does (`CharacterFigure.setShape`): its step, its
   * stance and the action under way, a blow above all, whose impact falls when it would have
   * fallen. The pose is the new clips' at once, for it is another body's; a flinch does not come
   * along, nor where the feet stood.
   */
  takeOver(from: CharacterAnimator): void {
    const { state, clips } = this;
    Object.assign(state, from.state);
    for (const k of SPRINGS) this[k].copy(from[k]);
    this.locomotion.phase = from.locomotion.phase;
    this.locomotion.idleTime = from.locomotion.idleTime;
    Object.assign(this.motion, from.motion);
    this.weaponInHand = from.weaponInHand;
    this.held = from.held;
    this.other = from.other;
    this.posture = from.posture;
    this.blocking = from.blocking;
    this.blockLeft = from.blockLeft;
    this.stunned = from.stunned;
    this.drifts = from.drifts;
    this.astern = from.astern;
    this.baseRole = from.baseRole;
    this.baseClip = from.baseRole && clips.get(from.baseRole);
    this.baseTime = from.baseTime;
    this.swimTime = from.swimTime;
    this.swimShare = from.swimShare;
    this.airTime = from.airTime;
    this.fastest = from.fastest;
    this.slideTime = from.slideTime;
    this.slideSince = from.slideSince;
    this.readyTime = from.readyTime;
    this.breathPhase = from.breathPhase;
    this.waitPhase = from.waitPhase;
    this.updates = from.updates;
    this.setDetail(from.detail, from.divisor);
    this.dice = from.dice;
    this.lastBlow = from.lastBlow;
    state.flinches = 0;

    const clip = from.actionRole && clips.get(from.actionRole);
    if (!clip || !from.actionClip) {
      if (state.action !== 'none') this.stopAction();
      return;
    }
    const { action } = state;
    this.actionClip = clip;
    this.actionRole = from.actionRole;
    this.actionName = from.actionName;
    this.actionAge = from.actionAge;
    this.windup = from.windup;
    this.holding = from.holding;
    this.marked = from.marked;
    this.nextIn = from.nextIn;
    this.nextVariant = from.nextVariant;
    this.frenzied = from.frenzied;
    this.frenziedFor = from.frenziedFor;
    this.marker = from.marker;
    this.startAt = from.startAt;
    this.lead = from.lead;
    if (action === 'attack') this.strikes = clip.markers.strikes ?? 'right';
    if (
      from.marker > 0 &&
      (action === 'attack' || action === 'castRelease' || action === 'draw' || action === 'sheathe')
    ) {
      // As far on the way to the other clip's marker, and at it at the same moment.
      const k = markerOf(action, clip) / from.marker;
      this.marker *= k;
      this.startAt *= k;
      this.lead *= k;
      if (action === 'attack') this.gather(clip);
    }
    this.actionTime = this.clipTime();
  }

  /** After a teleport: nothing of the last pose is carried over, and no seat came along. */
  snap(): void {
    if (SITS[this.state.base]) this.go('locomotion', null);
    this.seated.reset();
    this.inertia.reset();
    this.feet.reset();
    this.lean.reset();
    this.dip.reset();
    this.aimed.reset();
    this.slopeX.reset();
    this.slopeZ.reset();
    this.afloat.reset();
    this.evaluated = false;
  }

  /**
   * One frame: reads the drive and empties its events, moves the state on by `dt` s and, unless
   * the level of detail holds it, evaluates the pose. Returns whether the matrices changed.
   */
  update(drive: ActorDrive, dt: number): boolean {
    const h = Number.isFinite(dt) && dt > 0 ? dt : 0;
    if (this.clips.version !== this.known) this.refresh();
    this.impact = this.second = this.released = this.touched = false;
    this.advance(drive, h);
    for (let i = 0; i < drive.events.length; i++) this.take(drive.events[i], drive);
    drive.events.length = 0;
    this.settle(drive, h);
    this.follow(drive, h);
    this.show();

    this.pending += h;
    const due = this.updates++ % this.divisor === 0;
    if (this.detail === 2 ? this.evaluated : this.evaluated && !due) return false;
    // Springs take a long gap in one exact step; a very long one is a pause, not a motion.
    this.evaluate(drive, Math.min(this.pending, 0.25));
    this.pending = 0;
    this.evaluated = true;
    return true;
  }

  // --- State -------------------------------------------------------------------------------

  private go(to: BaseState, role: ClipRole | null, halflife?: number): boolean {
    const from = this.state.base;
    if (from === to || !BASE_TRANSITIONS[from].includes(to)) return false;
    this.state.base = to;
    this.baseRole = role;
    this.baseClip = role === null ? null : this.clips.get(role);
    this.baseTime = 0;
    this.inertia.request(halflife ?? ANIMATOR_TUNING.enter[to]);
    if (!ACTS[to]) this.stopAction();
    if (to === 'dead' || to === 'stunned') this.blocking = false;
    // A block asked for while the arms were not free goes up now.
    if (this.blocking && ACTS[to] && !ACTS[from]) this.raise();
    return true;
  }

  private act(to: ActionState, role: ClipRole, name: Doing | null = null): boolean {
    const from = this.state.action;
    const clip = this.clips.get(role);
    if (!ACTS[this.state.base] || !clip) return false;
    if (!ACTION_TRANSITIONS[from].includes(to)) return false;
    this.state.action = to;
    this.actionClip = clip;
    this.actionRole = role;
    this.actionName = name;
    this.holding = to === 'life' && clip.markers.hold !== undefined;
    this.actionAge = this.actionTime = this.startAt = 0;
    this.windup = this.marker = 0;
    this.nextIn = -1;
    this.lead = 1;
    this.gathers = 0;
    this.marked = false;
    const T = ANIMATOR_TUNING;
    this.inertia.request(from === 'frenzy' && to !== 'attack' ? T.frenzyOut.most : T.actionIn);
    return true;
  }

  private stopAction(): void {
    if (this.state.action === 'none') return;
    this.state.action = 'none';
    this.actionClip = null;
    this.actionRole = null;
    this.actionName = null;
    this.nextIn = -1;
    this.inertia.request(ANIMATOR_TUNING.actionOut);
  }

  /** Takes down a block whose time is over. */
  private lower(dt: number): void {
    if (!this.blocking || (this.blockLeft -= dt) > 0) return;
    this.blocking = false;
    this.blockLeft = Infinity;
    if (this.state.action === 'block') this.stopAction();
  }

  /** An action ran out: back to the block that is still held, or to nothing. */
  private finishAction(): void {
    if (this.state.action === 'castStart' && this.act('castLoop', this.cast('loop'))) return;
    this.stopAction();
    if (this.blocking) this.raise();
  }

  private raise(): boolean {
    const own = this.guard();
    const role = own === null ? null : (`block.${own}` as const);
    return this.act('block', role && this.clips.get(role) ? role : `block.${this.hand()}`);
  }

  /** The clip of the blow under way, null where there is none. */
  get blow(): AnimClip | null {
    return this.state.action === 'attack' ? this.actionClip : null;
  }

  /** Until that blow lands (s), and since it did, negative: its wind-up may be shorter than its clip's. */
  get landsIn(): number {
    return this.windup - this.actionAge;
  }

  /** Whether another blow waits for that one to land: the last one announced is not it, then. */
  get blowWaits(): boolean {
    return this.nextIn >= 0;
  }

  /** Whether the off hand has its weapon: the two are not drawn at the same moment. */
  get otherInHand(): boolean {
    const { action } = this.state;
    const second = this.actionClip?.markers.second;
    if (second === undefined || (action !== 'draw' && action !== 'sheathe'))
      return this.weaponInHand;
    return this.actionTime >= second === (action === 'draw');
  }

  /** The off hand's own set, or null: all of them go with a one-handed weapon. */
  private guard(): Exclude<AnimOffHand, 'none'> | null {
    if (!this.weaponInHand || this.other === 'none') return null;
    if (this.other === 'dual') return this.held === 'oneHanded' ? 'dual' : null;
    return this.held === 'oneHanded' || this.held === 'unarmed' ? this.other : null;
  }

  private cast(phase: CastPhase): ClipRole {
    const held = this.hand();
    const guard = this.guard();
    if (guard === 'dual') return `cast.dual.${phase}`;
    if (guard === 'shield' || held === 'twoHanded') return `cast.blade.${phase}`;
    return held === 'staff' || held === 'bow' ? `cast.${held}.${phase}` : `cast.${phase}`;
  }

  /**
   * Another blow than the last one, of those the set has. Two weapons change about: after the right
   * hand's comes the left's, after that the right's again or both.
   */
  private nextBlow(of: AnimSet): AttackVariant {
    const own = this.blows[of];
    if (own.length < 2) return own[0] ?? 1;
    this.dice = (Math.imul(this.dice, 48271) >>> 0) % 2147483647 || 1;
    if (of === 'dual')
      return this.lastBlow === 1 ? 2 : this.lastBlow === 2 && this.dice % 2 === 0 ? 3 : 1;
    const last = own.indexOf(this.lastBlow as AttackVariant);
    if (last < 0) return own[this.dice % own.length];
    return own[(last + 1 + (this.dice % (own.length - 1))) % own.length];
  }

  /** A fight breaks off getting up and sitting down: the rules do not wait for either. */
  private rouse(): void {
    if (this.state.base === 'rise' || this.state.base === 'sitDown') this.go('locomotion', null);
  }

  /** The clocks of the base and the action. */
  private advance(drive: ActorDrive, dt: number): void {
    this.frenziedFor += dt;
    this.resume(drive);
    this.baseTime += dt;
    this.readyTime += dt;
    this.actionAge += dt;
    this.lower(dt);
    for (const f of this.flinches) {
      if (!f.clip) continue;
      f.time += dt;
      if (f.time >= f.clip.duration) f.clip = null;
    }
    if (this.nextIn >= 0) {
      // The next blow begins the frame after the one before it landed.
      this.nextIn = Math.max(0, this.nextIn - dt);
      if (this.marked) this.strike(drive, this.nextVariant, this.nextIn);
    }
    const clip = this.actionClip;
    if (!clip) return;
    this.actionTime = this.clipTime();
    const { action } = this.state;
    if (action === 'life' || action === 'frenzy') this.goRound(clip, dt);
    if (!this.marked && this.actionAge >= this.windup - 1e-6) this.mark(action, drive);
    const { second } = clip.markers;
    if (action === 'attack' && second !== undefined && this.marked)
      this.second = this.actionTime >= second && this.actionTime - dt < second;
    // A block and a held spell go on until told to stop, on a one-shot's last frame if need be.
    const goesOn =
      action === 'block' || action === 'castLoop' || (clip.loop && GOES_ON.has(this.actionName));
    if (!goesOn && this.actionTime >= clip.duration) this.finishAction();
  }

  /** A life action tells when the hand is there, and goes round between its way in and out; a roar at its fullest. */
  private goRound(clip: AnimClip, dt: number): void {
    const { impact, release, hold } = clip.markers;
    const at = impact ?? release ?? clip.duration * ANIMATOR_TUNING.impactAt;
    if (this.actionTime >= at && this.actionTime - dt < at) this.touched = true;
    if (!this.holding || !hold || this.actionTime < hold[1]) return;
    this.marker -= hold[1] - hold[0];
    this.actionTime -= hold[1] - hold[0];
    // The hand stays at the thing: where it came there on the way in, each round tells again.
    if (at < hold[0]) this.touched = true;
    this.inertia.request(0.12);
  }

  private mark(action: ActionState, drive: ActorDrive): void {
    if (action === 'attack') {
      this.marked = this.impact = true;
      if (drive.weaponClass === 'bow') this.released = true;
    } else if (action === 'castRelease') this.marked = this.released = true;
    else if (action === 'draw' || action === 'sheathe') {
      this.marked = true;
      this.weaponInHand = action === 'draw';
    }
  }

  /** Whether a blow is under way that has not landed, with either hand, or another waits for it. */
  private get swings(): boolean {
    if (this.state.action !== 'attack' || !this.actionClip) return false;
    const { second = 0 } = this.actionClip.markers;
    const since = this.actionAge - this.windup;
    const { landed } = ANIMATOR_TUNING.frenzyAfter;
    return (
      !this.marked || this.nextIn >= 0 || since < landed || this.actionTime < second + 0.5 * landed
    );
  }

  /** A frenzy, from `age` s into it: at once, or when the blow under way has landed. */
  private startFrenzy(phase: Frenzy, age: number, drive: ActorDrive): void {
    const role = `frenzy.${phase}` as const;
    this.frenzied = this.swings ? phase : null;
    if (this.frenzied) return;
    this.rouse();
    this.haste(drive);
    if (!this.act('frenzy', role, phase) || age === 0) return;
    // This frame's step is still to come.
    this.actionAge = this.actionTime = age;
    this.inertia.request(ANIMATOR_TUNING.actionOut);
  }

  /** The frenzy that waits for a blow to land; a guard asked for meanwhile goes up instead. */
  private resume(drive: ActorDrive): void {
    const phase = this.frenzied;
    if (!phase) return;
    const clip = this.clips.get(`frenzy.${phase}`);
    const { action } = this.state;
    if (
      !clip ||
      this.blocking ||
      this.frenziedFor > ANIMATOR_TUNING.frenzyAfter.over * clip.duration ||
      (action !== 'attack' && action !== 'none')
    )
      this.frenzied = null;
    else if (!this.swings)
      this.startFrenzy(phase, Math.min(this.frenziedFor, clip.markers.release ?? Infinity), drive);
  }

  /** Swings at once: the blow of a variant, or of 0 for another than the last. */
  private strike(drive: ActorDrive, variant: AttackVariant | 0, windup: number): void {
    const set = setOf(drive.weaponClass, drive.offHand);
    const v =
      variant !== 0
        ? variant
        : drive.thrusts && ++this.thrusts % 3 !== 0
          ? THRUST
          : this.nextBlow(set);
    const role = `attack.${set}.${v}` as const;
    const clip = this.clips.get(role);
    this.rouse();
    // What a blow breaks off goes on after it, if there is anything left of it by then.
    const broken = this.state.action === 'frenzy' ? (this.actionName as Frenzy) : null;
    if (!this.act('attack', role) || !clip) return;
    if (broken) {
      this.frenzied = broken;
      const { share, most } = ANIMATOR_TUNING.frenzyOut;
      this.inertia.request(Math.min(share * windup, most));
    }
    this.lastBlow = v;
    this.strikes = clip.markers.strikes ?? 'right';
    this.aimAt(clip, markerOf('attack', clip), windup);
    this.gather(clip);
    if (this.windup === 0) this.mark('attack', drive);
  }

  /** Meets the clip's marker `windup` s from now. */
  private aimAt(clip: AnimClip, marker: number, windup: number): void {
    const T = ANIMATOR_TUNING;
    this.marker = clamp(marker, 0, clip.duration);
    this.windup = Math.max(0, windup);
    this.startAt = Math.max(0, this.marker - this.windup * T.maxWindupRate);
    this.lead = this.windup > 0 ? (this.marker - this.startAt) / this.windup : 1;
    this.actionTime = this.windup > 0 ? this.startAt : this.marker;
  }

  /** A wind-up longer than the clip's own is spent on the drawing back (`clipTime`). */
  private gather(clip: AnimClip): void {
    this.gathers =
      this.windup > this.marker + 1e-6 && this.marker > 0
        ? Math.min(this.marker, gatheredAt(clip, this.rig, markerOf('attack', clip)))
        : 0;
  }

  /**
   * Where the action's clip is by now (s): at its marker as the wind-up ends, and on from there as
   * recorded. A short wind-up plays it at the one rate that meets the marker. In a long one the
   * weapon goes back as fast as it was recorded at first, comes to rest in the gathered pose, and
   * strikes from there at the clip's own speed: no stroke is slower for a longer warning.
   */
  private clipTime(): number {
    const { actionAge: age, windup, marker, gathers } = this;
    if (age >= windup) return marker + (age - windup);
    if (gathers <= 0) return this.startAt + age * this.lead;
    const back = windup - (marker - gathers);
    if (age >= back) return marker - (windup - age);
    return gathers * (1 - (1 - age / back) ** (back / gathers));
  }

  /** What cuts a drawing or sheathing short finds in the hands what they will have after it. */
  private haste(drive: ActorDrive): void {
    if (this.state.action === 'draw' || this.state.action === 'sheathe')
      this.weaponInHand = drive.drawn;
  }

  private hand(): AnimWeaponClass {
    return this.weaponInHand ? this.held : 'unarmed';
  }

  private take(e: DriveEvent, drive: ActorDrive): void {
    const T = ANIMATOR_TUNING;
    const { clips } = this;
    this.held = drive.weaponClass;
    this.other = drive.offHand;
    switch (e.type) {
      case 'jump':
        this.go('jump', 'jump.start');
        this.airTime = 0;
        this.fastest = 0;
        break;
      case 'land':
        this.land(real(e.speed));
        break;
      case 'attack': {
        const windup = real(e.windup);
        if (this.state.action === 'attack' && !this.marked) {
          // One is on its way: it lands first, or shows both where they land together.
          const after = windup - (this.windup - this.actionAge);
          if (after > T.blowApart) {
            this.nextIn = windup;
            this.nextVariant = e.variant ?? 0;
            break;
          }
          if (e.variant === undefined) break;
        }
        this.strike(drive, e.variant ?? 0, windup);
        break;
      }
      case 'castStart':
        this.rouse();
        this.haste(drive);
        if (!this.act('castStart', this.cast('start'))) this.act('castStart', this.cast('loop'));
        break;
      case 'castRelease': {
        this.haste(drive);
        const role = this.cast('release');
        const clip = clips.get(role);
        this.rouse();
        if (!this.act('castRelease', role) || !clip) {
          if (this.state.action === 'castStart' || this.state.action === 'castLoop')
            this.stopAction();
          break;
        }
        const at = markerOf('castRelease', clip);
        this.aimAt(clip, at, Math.min(at, T.releaseLead));
        break;
      }
      case 'interrupt':
        this.frenzied = null;
        if (BREAKS[this.state.action]) {
          this.stopAction();
          if (this.blocking) this.finishAction();
        }
        break;
      case 'block':
        // One held by its own does not come down for a blow it meets.
        if (e.on && this.blocking && this.blockLeft === Infinity) break;
        this.blocking = e.on && this.state.base !== 'dead';
        this.blockLeft = (e.on && e.lasts) || Infinity;
        if (e.on) {
          this.rouse();
          this.haste(drive);
          if (this.state.action !== 'attack' && this.state.action !== 'block') this.raise();
        } else if (this.state.action === 'block') this.stopAction();
        break;
      case 'hit':
        this.flinch(real(e.x), real(e.z), clamp(real(e.severity), 0, 1));
        break;
      case 'stun':
        this.stunned = e.on && this.state.base !== 'dead';
        break;
      case 'death':
        this.stunned = false;
        if (this.state.base !== 'dead') this.drifts = drive.swimming;
        this.go('dead', this.drifts ? null : 'death', this.drifts ? 0.25 : undefined);
        break;
      case 'revive':
        if (this.state.base === 'dead') this.go('rise', 'revive');
        break;
      case 'draw':
      case 'sheathe': {
        const role = `${e.type}.${setOf(drive.weaponClass, drive.offHand)}` as const;
        const clip = clips.get(role);
        if (this.act(e.type, role) && clip) {
          const at = markerOf(e.type, clip);
          this.aimAt(clip, at, at);
        }
        break;
      }
      case 'emote':
        this.act('emote', `emote.${e.emote}`, e.emote);
        break;
      case 'life':
        if (e.on) this.act('life', `life.${e.action}`, e.action);
        else if (this.state.action === 'life' && this.actionName === e.action) this.leave();
        break;
      case 'frenzy':
        this.frenziedFor = 0;
        this.startFrenzy(e.phase, 0, drive);
        break;
    }
  }

  /** Ends a life action: by the clip's way out, or at once where it has none. */
  private leave(): void {
    const out = this.holding ? this.actionClip?.markers.hold?.[1] : undefined;
    this.holding = false;
    if (out === undefined) {
      this.finishAction();
      return;
    }
    if (this.actionTime >= out) return;
    this.marker += out - this.actionTime;
    this.actionTime = out;
    this.inertia.request(0.15);
  }

  private land(speed: number): void {
    const T = ANIMATOR_TUNING;
    const { base } = this.state;
    if (base !== 'jump' && base !== 'air' && base !== 'fall') return;
    this.dip.velocity = Math.min(T.maxDip, Math.max(0, speed) * T.dipPerSpeed);
    const slow = flatLength(this.motion.forward, this.motion.right) < T.runOn;
    if (speed > T.hardLanding && slow && this.clips.get('jump.land')) this.go('land', 'jump.land');
    else this.go('locomotion', null, 0.07);
    this.airTime = 0;
    this.fastest = 0;
  }

  /** The base state follows what the body does. */
  private settle(drive: ActorDrive, dt: number): void {
    const T = ANIMATOR_TUNING;
    const { motion, state } = this;
    motion.forward = real(drive.velocity.forward);
    motion.right = real(drive.velocity.right);
    motion.turnRate = clamp(real(drive.turnRate), -20, 20);
    const up = real(drive.velocity.up);
    const speed = flatLength(motion.forward, motion.right);
    this.held = drive.weaponClass;
    this.other = drive.offHand;
    this.slideTime = drive.sliding ? this.slideTime + dt : 0;
    this.slideSince = drive.sliding ? 0 : this.slideSince + dt;
    // The fallen keeps in its hand what it fell with, whatever the fight's end says.
    if (state.base === 'dead') return;
    if (state.action !== 'draw' && state.action !== 'sheathe') this.weaponInHand = drive.drawn;
    if (this.stunned) {
      this.go('stunned', 'stun');
      return;
    }
    if (state.base === 'stunned') this.go('locomotion', null);
    if (drive.swimming) {
      this.go('swim', null);
      this.airTime = this.fastest = 0;
      return;
    }
    const ended = this.baseClip === null || this.baseTime >= this.baseClip.duration;
    if (!drive.onGround) {
      this.airTime += dt;
      this.fastest = Math.max(this.fastest, -up);
      if (state.base === 'jump') {
        if (ended || (up < 0 && this.baseTime > 0.2)) this.go('air', 'jump.loop');
      } else if (state.base === 'air') {
        if (up < -T.fallSpeed) this.go('fall', 'fall');
      } else if (state.base !== 'fall' && this.airTime > T.airGrace) this.go('air', 'jump.loop');
      return;
    }
    // A jump's first frames may still report the ground it leaves.
    if (
      state.base === 'air' ||
      state.base === 'fall' ||
      (state.base === 'jump' && this.baseTime > 0.1)
    )
      this.land(this.fastest);
    this.airTime = this.fastest = 0;
    if (this.slideTime > T.slideFrom && this.clips.get('slide')) {
      this.go('slide', 'slide');
      return;
    }
    // Another posture is taken from standing.
    const other = state.base !== 'locomotion' && drive.posture !== this.posture;
    const wantsSit = drive.sitting && speed < T.standSpeed && !other;
    // Nobody sits down in the middle of a blow.
    const fights = FIGHT.includes(state.action) || state.action === 'castLoop';
    switch (state.base) {
      case 'swim':
        this.go('locomotion', null);
        break;
      case 'slide':
        if (this.slideSince > T.slideUntil) this.go('locomotion', null, 0.13);
        break;
      case 'locomotion':
        if (drive.sitting && speed < T.standSpeed && !fights) {
          this.posture = drive.posture;
          this.go('sitDown', `${this.posture}.down`);
        }
        break;
      case 'land':
      case 'rise':
        if (ended || speed > T.runOn) this.go('locomotion', null, 0.14);
        break;
      case 'sitDown':
      case 'sit':
        if (!wantsSit) {
          const up = `${this.posture}.up` as const;
          if (speed > T.standSpeed || !this.clips.get(up)) this.go('locomotion', null, 0.14);
          else this.go('sitUp', up);
        } else if (state.base === 'sitDown' && ended) this.go('sit', `${this.posture}.loop`);
        break;
      case 'sitUp':
        if (wantsSit && !fights) this.go('sitDown', `${this.posture}.down`);
        else if (ended || speed > T.standSpeed) this.go('locomotion', null, 0.14);
        break;
    }
  }

  /** The weights and the stride follow the motion. */
  private follow(drive: ActorDrive, dt: number): void {
    const T = ANIMATOR_TUNING;
    const { motion, state, locomotion } = this;
    const forward = this.vForward.to(motion.forward, 0.04, dt);
    const right = this.vRight.to(motion.right, 0.04, dt);
    const turn = this.vTurn.to(motion.turnRate, 0.05, dt);
    const speed = flatLength(motion.forward, motion.right);
    if (speed > T.standSpeed)
      if (
        (state.action === 'life' || state.action === 'emote') &&
        !(this.actionName && WHILE_WALKING.has(this.actionName))
      )
        this.stopAction();
    const walks = state.base === 'locomotion';
    const C = T.charge;
    const rush = this.rush.to(
      drive.charging ? 1 : 0,
      drive.charging ? C.halflife.in : C.halflife.out,
      dt,
    );
    if (drive.charging && state.action === 'frenzy') this.stopAction();
    locomotion.solve(forward, right, turn);
    if (rush > 0.5 && walks) locomotion.strideRate = C.stride;
    locomotion.advance(dt);
    this.footfallL = walks && locomotion.leftFootfall;
    this.footfallR = walks && locomotion.rightFootfall;
    // The hips or the clips' direction jump at the blend's hard edges: smooth them over.
    if (
      walks &&
      (locomotion.reversed !== this.lastReversed ||
        Math.abs(locomotion.yaw - this.lastYaw) > 1 ||
        locomotion.changed > 0.2)
    )
      this.inertia.request(0.08);
    this.lastReversed = locomotion.reversed;
    this.lastYaw = locomotion.yaw;

    const stands =
      (walks || state.base === 'land') &&
      speed < T.standSpeed &&
      Math.abs(motion.turnRate) < LOCOMOTION_TUNING.turnFrom;
    this.whole.to(stands ? 1 : 0, 0.07, dt);
    const clip = this.readyClips[this.guard() ?? this.hand()];
    if (clip !== this.readyClip) {
      if (this.ready.value > 0.05) this.inertia.request(0.1);
      this.readyClip = clip;
    }
    const alert = drive.stance === 'combat' && ACTS[state.base] && state.base !== 'sit';
    this.ready.to(alert && clip !== this.clips.locomotion.idle ? 1 : 0, 0.12, dt);
    this.exertion.to(clamp(speed / 6, 0, 1), 2.5, dt);
    if (state.base === 'swim') {
      const way = flatLength(forward, right);
      const pace = way / (this.swimSpeed * this.locomotion.legScale);
      const off = Math.abs(Math.atan2(right, forward));
      const astern = way > 0.3 && off > T.astern - (this.astern ? 0.3 : 0);
      if (astern !== this.astern) this.inertia.request(0.2);
      this.astern = astern;
      this.swimShare = astern ? 0 : smoothstep(0, 0.8, pace);
      this.swimTime += dt * clamp(pace, T.swimRate.min, T.swimRate.max);
    } else this.astern = false;
  }

  private flinch(x: number, z: number, severity: number): void {
    const T = ANIMATOR_TUNING;
    if (this.state.base === 'dead' || severity <= 0) return;
    const n = flatLength(x, z);
    const side: HitSide =
      n < 1e-6 || Math.abs(z) >= Math.abs(x) ? HIT_SIDES[z < 0 ? 1 : 0] : HIT_SIDES[x > 0 ? 2 : 3];
    const clip = this.clips.get(`hit.${side}`);
    // The body goes away from the blow; with a clip, only a little more than the clip shows.
    const push = T.knock * severity * (clip ? 0.35 : 1);
    this.knockForward.velocity -= n < 1e-6 ? push : (z / n) * push;
    this.knockLeft.velocity -= n < 1e-6 ? 0 : (x / n) * push;
    if (!clip) return;
    for (const f of this.flinches) {
      if (f.clip) continue;
      f.clip = clip;
      f.time = 0;
      f.weight = 0.4 + 0.6 * severity;
      return;
    }
  }

  private show(): void {
    const { state } = this;
    state.ready = this.ready.value;
    state.whole = this.whole.value;
    state.flinches = 0;
    for (const f of this.flinches) if (f.clip) state.flinches++;
    state.doing = this.actionName;
    this.arrow = this.arrowNow();
    state.baseClip = this.baseClip?.name ?? null;
    state.baseTime = this.baseTime;
    state.actionClip = this.actionClip?.name ?? null;
    state.actionTime = this.actionClip ? this.actionTime : 0;
  }

  /** On the string in the ready stance and until it flies; then in the hand from the quiver. */
  private arrowNow(): 'none' | 'hand' | 'string' {
    if (this.hand() !== 'bow') return 'none';
    const { action } = this.state;
    if (action === 'none') return this.ready.value > 0.6 ? 'string' : 'none';
    if (action !== 'attack' || !this.actionClip) return 'none';
    const { release = 0, pick = Infinity, nock = Infinity } = this.actionClip.markers;
    const t = this.actionTime;
    if (t < release || t >= nock) return 'string';
    return t >= pick ? 'hand' : 'none';
  }

  // --- Pose --------------------------------------------------------------------------------

  private evaluate(drive: ActorDrive, dt: number): void {
    const { rig, pose, layer, model, state, proportions, inertia } = this;
    // 1. The base.
    beginBlend(pose, rig);
    const drifts = this.drifts && state.base === 'dead';
    if (drifts) {
      const still = this.clips.get('swim.idle') ?? this.clips.rest;
      const { rate, limp } = ANIMATOR_TUNING.drift;
      addClip(pose, rig, still, this.baseTime * rate, 1 - limp);
      addClip(pose, rig, this.clips.locomotion.idle, this.baseTime, limp);
    } else if (state.base === 'swim') {
      const still = this.clips.get('swim.idle') ?? this.clips.rest;
      const ahead = this.clips.get('swim.forward') ?? still;
      if (this.swimShare < 1) addClip(pose, rig, still, this.baseTime, 1 - this.swimShare);
      if (this.swimShare > 0) addClip(pose, rig, ahead, this.swimTime, this.swimShare);
    } else if (this.baseClip) addClip(pose, rig, this.baseClip, this.baseTime, 1);
    else this.locomotion.sample(pose, rig);
    endBlend(pose, rig, 1);

    // 2. The upper body, and the legs with it while the body stands.
    const whole = clamp(this.whole.value, 0, 1);
    const ready = clamp(this.ready.value, 0, 1);
    if (ready > 1e-3 && this.readyClip) {
      sampleClip(this.readyClip, rig, this.readyTime, layer);
      const speed = flatLength(this.vForward.value, this.vRight.value);
      const moving = smoothstep(1, 4, speed);
      const w = ready * (1 + (ANIMATOR_TUNING.readyMoving - 1) * moving);
      blendMasked(pose, layer, this.upper, w, whole);
      // Two hands on one haft stay on it at any speed: the arms go together or not at all.
      if (this.readyClip.haft) blendMasked(pose, layer, this.arms, ready);
    }
    if (this.actionClip) {
      sampleClip(this.actionClip, rig, this.actionTime, layer);
      blendMasked(pose, layer, this.upper, 1, whole);
    }
    inertia.apply(pose, dt);

    // 3. Flinches: what the clip adds to its own first frame, faded over its last third.
    for (const f of this.flinches) {
      if (!f.clip) continue;
      sampleClip(f.clip, rig, f.time, layer);
      sampleClip(f.clip, rig, 0, this.reference);
      const fade = 1 - smoothstep(0.65, 1, f.time / f.clip.duration);
      addAdditive(pose, layer, this.reference, f.weight * fade, this.upper);
    }

    // 4. The turns laid on in model space, then the feet.
    const low = this.carry(dt);
    this.turnBody(drive, dt);
    forwardKinematics(rig, pose, proportions, model, this.turns);
    if (low !== null) {
      // Bent knees shorten the legs: the body goes down by what the lower foot came up.
      const rise = low - this.lowest();
      for (let i = 0; i < rig.count; i++) if (i !== rig.role.root) model.t[i * 3 + 1] += rise;
    }
    const held = state.base === 'swim' || drifts;
    const deep = ANIMATOR_TUNING.floatAt + (drifts ? ANIMATOR_TUNING.drift.sink : 0);
    const up = this.afloat.to(
      held
        ? Math.max(0, drive.waterline - deep * proportions.scale)
        : state.base === 'slide'
          ? ANIMATOR_TUNING.slideLift * proportions.scale
          : 0,
      held ? ANIMATOR_TUNING.floatHalflife : 0.06,
      dt,
    );
    if (Math.abs(up) > 1e-4)
      for (let i = 0; i < rig.count; i++) if (i !== rig.role.root) model.t[i * 3 + 1] += up;
    const onSeat = this.posture === 'sit' && SITS[state.base] === true;
    const stands =
      state.base === 'locomotion' ||
      state.base === 'land' ||
      state.base === 'stunned' ||
      (onSeat && drive.seat !== null);
    const planted = stands && drive.onGround;
    const weight = this.grounded.to(planted ? 1 : 0, planted ? 0.04 : 0.03, dt);
    const dip = Math.max(0, this.dip.to(0, ANIMATOR_TUNING.dipHalflife, dt));
    const own = this.seatHeight * proportions.scale * proportions.pelvis;
    const under = onSeat && state.base !== 'sitUp' && drive.seat !== null ? own - drive.seat : 0;
    const lower = this.seated.to(under, 0.12, dt);
    this.feet.warp = state.base === 'locomotion' ? this.locomotion.warp : 1;
    if (this.detail === 0 && weight > 2e-3)
      this.feet.solve(
        pose,
        model,
        this.motion,
        drive.probe,
        this.stand('L', whole, ready),
        this.stand('R', whole, ready),
        weight > 0.998 ? 1 : clamp(weight, 0, 1),
        Math.min(dip, 0.35) * proportions.scale + lower,
        dt,
      );
    else if (this.feet.drop !== 0 || this.feet.feet.L.planted || this.feet.feet.R.planted)
      this.feet.reset();
    // A larger body's hands lie further apart than on the rig the clip was made for.
    const holds = this.weaponInHand && (this.actionClip ?? this.readyClip)?.haft === true;
    if (this.detail < 2) this.haft.solve(pose, model, holds, dt);
    modelMatrices(model, proportions, this.matrices);
    skinningPalette(rig, this.matrices, this.palette);
  }

  /**
   * Lays the carriage on the pose. A body that swims, sits or lies has none, and hands that hold
   * a haft or act keep to their clip. Returns how high the lower foot was before, or null where
   * nothing was laid on.
   */
  private carry(dt: number): number | null {
    const { carriage, rig, pose, proportions, model, state } = this;
    if (!carriage) return null;
    const stands = UPRIGHT[state.base];
    const busy =
      this.actionClip !== null || (this.readyClip?.haft === true && this.ready.value > 0.05);
    const body = clamp(this.carried.to(stands ? 1 : 0, 0.12, dt), 0, 1);
    const arms = clamp(this.armsCarried.to(stands && !busy ? 1 : 0, 0.06, dt), 0, 1);
    if (body < 1e-3 && arms < 1e-3) return null;
    for (const b of this.legs) placeBone(rig, pose, proportions, model, b);
    const low = this.lowest();
    const cry = clamp(this.cry.to(this.cries() ? 1 : 0, 0.08, dt), 0, 1);
    carriage.lay(pose, body, arms, body * cry, body * clamp(this.rush.value, 0, 1));
    return low;
  }

  /** From the end of the breath before a roar until its last fifth, the way back. */
  private cries(): boolean {
    const { actionClip: clip, actionTime } = this;
    if (this.state.action !== 'frenzy' || !clip) return false;
    const { impact = 0 } = clip.markers;
    return actionTime > 0.7 * impact && actionTime < 0.8 * clip.duration;
  }

  /** How far the lower of the two feet is off flat ground (m); below 0 where it is under it. */
  private lowest(): number {
    const { t } = this.model;
    const { ankle, ball } = this.proportions;
    const { footL, footR, ballL, ballR } = this.rig.role;
    return Math.min(
      t[footL * 3 + 1] - ankle.L,
      t[footR * 3 + 1] - ankle.R,
      t[ballL * 3 + 1] - ball.L,
      t[ballR * 3 + 1] - ball.R,
    );
  }

  /** How much a foot stands, from the clips that hold the legs. */
  private stand(side: 'L' | 'R', whole: number, ready: number): number {
    // Nothing it steps on in a charge holds the foot.
    if (this.rush.value > 0.2 && this.state.base === 'locomotion') return 0;
    let c = this.baseClip
      ? contactAt(this.baseClip, side, this.baseTime)
      : this.locomotion.contact(side);
    if (this.readyClip && ready > 0)
      c += (contactAt(this.readyClip, side, this.readyTime) - c) * whole * ready;
    if (this.actionClip) c += (contactAt(this.actionClip, side, this.actionTime) - c) * whole;
    return c;
  }

  /** Hips toward the motion and chest back, the lean, the knock and the breath, the look. */
  private turnBody(drive: ActorDrive, dt: number): void {
    const T = ANIMATOR_TUNING;
    const { turns, rig, state, model } = this;
    const { root, pelvis, spine1, spine2, spine3 } = rig.role;
    const q = turns.q;
    const walks = state.base === 'locomotion';

    // The lean turns the whole body about its feet; a fallen body lies along the ground.
    const upright = walks || state.base === 'jump' || state.base === 'air';
    const leans = upright ? 1 : state.base === 'swim' ? 0.7 : 0;
    // Between two blows: the weight from foot to foot, the chest going round behind it.
    const W = T.waiting;
    const way = this.restless ? W.beast : W.person;
    const guards = walks && state.action === 'none' ? this.ready.value * this.whole.value : 0;
    const waits =
      this.detail === 0
        ? clamp(this.waits.to(guards, guards > 0 ? W.halflife.in : W.halflife.out, dt), 0, 1)
        : 0;
    if (waits > 1e-3) this.waitPhase = (this.waitPhase + dt / way.every) % 1;
    const round = 2 * Math.PI * this.waitPhase;
    const tilts = waits * way.tilt * Math.sin(round);
    const rush = clamp(this.rush.value, 0, 1);
    const reaches = waits * way.reach * Math.sin(2 * round) + (walks ? rush * T.charge.lean : 0);
    const turned = waits * way.turn * Math.sin(round - 0.9);
    turns.on[root] = this.lean.update(this.motion, leans, dt, scratch, tilts, reaches) ? 1 : 0;
    for (let k = 0; k < 4; k++) q[root * 4 + k] = scratch[k];
    this.turnRoot(drive, dt);
    const lies =
      (state.base === 'dead' && !this.drifts) ||
      (SITS[state.base] === true && this.posture !== 'sit' && state.base !== 'sitUp');
    const lie = this.lie.to(lies && drive.onGround ? 1 : 0, 0.15, dt);
    if (lie > 1e-3 && drive.probe && this.detail === 0) {
      const { hit } = this;
      if (drive.probe(0, 0, hit)) {
        quatBetween(tilt, 0, 0, 1, 0, hit.nx, hit.ny, hit.nz);
        const angle = 2 * Math.acos(clamp(Math.abs(tilt[3]), 0, 1));
        const k = lie * Math.min(1, IK_TUNING.maxTilt / Math.max(angle, 1e-3));
        for (let i = 0; i < 3; i++) tilt[i] *= k;
        tilt[3] = 1 - k + tilt[3] * k;
        quatNormalize(tilt, 0);
        if (turns.on[root] === 1) quatMul(q, root * 4, tilt, 0, q, root * 4);
        else for (let i = 0; i < 4; i++) q[root * 4 + i] = tilt[i];
        turns.on[root] = 1;
      }
    }

    // Clockwise is a turn about −y; the three spine bones turn the chest back.
    const yaw = this.hips.to(walks ? this.locomotion.yaw : 0, 0.07, dt);
    const swung = Math.abs(yaw) > 1e-4 ? 1 : 0;
    turns.on[pelvis] = turns.on[spine1] = turns.on[spine2] = swung;
    if (swung) {
      quatAxis(q, pelvis * 4, 0, 1, 0, -yaw);
      quatAxis(q, spine1 * 4, 0, 1, 0, yaw / 3);
      quatAxis(q, spine2 * 4, 0, 1, 0, yaw / 3);
    }
    let pitch = this.knockForward.to(0, T.knockHalflife, dt);
    const roll = this.knockLeft.to(0, T.knockHalflife, dt);
    if (this.detail === 0 && state.base !== 'dead') {
      const { calm, hard, rate, hardRate } = T.breath;
      const e = Math.max(clamp(this.exertion.value, 0, 1), waits * way.breath);
      const lift = calm + (hard - calm) * e;
      this.breathPhase += dt * (rate + (hardRate - rate) * e);
      pitch -= lift * Math.sin(2 * Math.PI * this.breathPhase);
    }
    const bent = Math.sqrt(pitch * pitch + roll * roll);
    turns.on[spine3] = swung || bent > 1e-4 || Math.abs(turned) > 1e-4 ? 1 : 0;
    if (turns.on[spine3] === 1) {
      quatAxis(q, spine3 * 4, 0, 1, 0, yaw / 3 + turned);
      if (bent > 1e-4) {
        // Forward is a turn about +x, left one about −z. A whole knock stays under half a radian.
        quatAxis(tilt, 0, pitch / bent, 0, -roll / bent, Math.min(bent, 0.5));
        quatMul(q, spine3 * 4, tilt, 0, q, spine3 * 4);
      }
    }
    if (this.detail < 2) {
      const awake = (ACTS[state.base] || state.base === 'rise') && !this.asleep();
      // In a roar the head is thrown back.
      const own = this.actionName === 'dance' || state.action === 'frenzy';
      const w = (!awake || own ? 0 : state.action === 'attack' ? 0.5 : 1) * (1 - rush);
      // A body turned into its motion looks where it goes.
      const ahead = 1 - clamp(Math.abs(this.aimed.value) / 0.6, 0, 1);
      const to = this.detail === 0 && w * ahead > 0.02 ? drive.lookAt : null;
      const { look } = this;
      const up = upright ? -IK_TUNING.headUp * w * clamp(look.bowed(model), -0.7, 0.2) : 0;
      look.update(to, w * ahead, dt, turns, up);
    } else turns.on[rig.role.neck] = turns.on[rig.role.head] = 0;
  }

  private asleep(): boolean {
    return this.posture === 'lying' && SITS[this.state.base] === true;
  }

  /** The sine of the body's tilt on the ground that falls toward `way` (rad, clockwise). */
  private fallAhead(drive: ActorDrive, way: number): number {
    const T = ANIMATOR_TUNING;
    const { hit } = this;
    if (!drive.probe?.(0, 0, hit)) return 0;
    const here = hit.height;
    const far = T.slideReach * this.proportions.scale;
    if (!drive.probe(-Math.sin(way) * far, Math.cos(way) * far, hit)) return 0;
    return Math.sin(T.slideTilt * Math.atan2(here - hit.height, far));
  }

  /** In water and on a slide the whole body turns into its motion and lies along the slope. */
  private turnRoot(drive: ActorDrive, dt: number): void {
    const T = ANIMATOR_TUNING;
    const { turns, state, motion, aimed } = this;
    const { root } = this.rig.role;
    const q = turns.q;
    const slides = state.base === 'slide';
    const turned = slides || (state.base === 'swim' && !this.astern);
    const goes = flatLength(motion.forward, motion.right) > 0.4;
    // The short way round, from wherever it is.
    aimed.value = wrapAngle(aimed.value);
    const want = turned && goes ? Math.atan2(motion.right, motion.forward) : 0;
    if (!(turned && !goes && slides))
      aimed.to(aimed.value + wrapAngle(want - aimed.value), T.bodyTurnHalflife, dt);
    const drifts = this.drifts && state.base === 'dead';
    const back = drifts
      ? this.reclined.to(T.drift.recline, T.drift.halflife, dt)
      : this.reclined.to(this.astern ? T.recline : 0, 0.2, dt);
    // Down the way it slides: from under the hips to under the feet.
    const fall = slides && goes ? this.fallAhead(drive, want) : 0;
    const nx = this.slopeX.to(-Math.sin(want) * fall, 0.07, dt);
    const nz = this.slopeZ.to(Math.cos(want) * fall, 0.07, dt);
    const yaws = Math.abs(aimed.value) > 1e-4;
    const lies = nx * nx + nz * nz > 1e-6;
    if (!yaws && !lies && back < 1e-3) return;
    if (turns.on[root] === 0) {
      q[root * 4] = q[root * 4 + 1] = q[root * 4 + 2] = 0;
      q[root * 4 + 3] = 1;
      turns.on[root] = 1;
    }
    if (yaws) {
      quatAxis(tilt, 0, 0, 1, 0, -aimed.value);
      quatMul(q, root * 4, q, root * 4, tilt, 0);
    }
    if (back >= 1e-3) {
      quatAxis(tilt, 0, 1, 0, 0, -back);
      quatMul(q, root * 4, q, root * 4, tilt, 0);
    }
    if (lies) {
      quatBetween(tilt, 0, 0, 1, 0, nx, Math.sqrt(Math.max(0.05, 1 - nx * nx - nz * nz)), nz);
      quatNormalize(tilt, 0);
      quatMul(q, root * 4, tilt, 0, q, root * 4);
    }
  }
}

const scratch = new Float32Array(4);
const tilt = new Float32Array(4);
