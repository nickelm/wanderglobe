/**
 * The foes' numbers (WP-2.161, P-054), in one table as `COMBAT` and `WOLVES` are, so they are
 * tuned in one place. SI throughout (Rule 1): meters, seconds, radians; health is points. Every
 * figure is a tuning value, but for health and damage.
 *
 * A row (`FoeNumbers`) is one variant: a kind, or a kind on one of its peoples' bodies. The
 * varg's and the jättevarg's numbers are the wolves' (`../wolves/numbers.ts`).
 *
 * One of a people has a class and a level, and its health and damage a second follow from them and its
 * people's attributes (`foeBuild`, D-1216), as the player's do: no row has a figure of its own. The
 * blow and the time from one to the next follow from the weapons in its hands (`../rules`, WP-2.172).
 * The draug and the bjära are of no class, and theirs are here.
 *
 * No kind has a level (D-1238): the place a group is spawned at gives it one, any it likes, and a row
 * is at the plain one (`PLAIN`, 30) until then. `atLevel` makes a row of another level of it.
 *
 * | At level 30                | Class     | Health                              | A second | Wind-up |
 * | -------------------------- | --------- | ----------------------------------- | -------- | ------- |
 * | rövare, bärsärk, ulvhedin, | lightTank | 595, dvärg 648, alv 542, kobold 569, | 23.5     | 0.5 s   |
 * | galtbärsärk                |           | troll 621                           |          |         |
 * | huskarl                    | tank      | 606, dvärg 658, alv 553, kobold 579, | 24.5     | 0.5 s   |
 * |                            |           | troll 632                           |          |         |
 * | draug                      |           | 780                                 | 22.5     | 1.0 s   |
 * | bjära                      |           | 54                                  | its bite | 0.4 s   |
 *
 * A dvärg winds up for 0.7 s, a frostalv for 0.4 s, a kobold for 0.45 s and a troll for 0.8 s, whatever the
 * kind.
 *
 * _Stands_ is how far from its target a foe stands to fight, between the bodies. It begins a blow at
 * 3.5 m, as the player does (the bjära, with its teeth, at 0.6 m), and closes in as the blow comes. A
 * wind-up is the drawing's time from the start of a swing to the hit: nobody steps out of a blow
 * (D-1066).
 *
 * Every people moves alike (D-1214): what tells one from another is its attributes and how it stands
 * and winds up.
 *
 * How long each lasts against a player of level 30, and what it costs: `foesBalance.test.ts`.
 */
import { COMBAT, SHAPE_RULE, STAG_RULE } from '../combat';
import { build, buildPerSecond, PLAIN, shareAt } from '../classes';
import type { ClassId } from '../classes';
import type { ArmorWeight, OffHandClass, WeaponClass } from '../items';
import { foeKind } from './kinds';
import type { KindId } from './kinds';
import { isMember, MEMBER_GEAR } from './members';

const DEG = Math.PI / 180;

/**
 * The reach of a weapon (m between the bodies) is one for all, the player's: who can strike a foe
 * can be struck by it (D-1066). A people's arms and legs tell in where it stands (`stand`).
 */
const REACH = COMBAT.melee.reach;

/** What a foe of a people carries: classes for the outfit's draw (`looks.ts`). */
export interface FoeGear {
  weapon: WeaponClass | 'none';
  /** An item type's id where the row has one weapon (the troll's club is a maul). */
  type?: string;
  /** With a one-handed weapon only. */
  offHand: OffHandClass | 'none';
  /** The outfit's main weight. */
  weight: ArmorWeight;
  /** 0 as made, 1 worn out, on every piece. */
  wear: number;
}

/** A weapon's blow: the damage a second (points) that the rules' formula takes. */
export interface WeaponBlow {
  perSecond: number;
}

/** A beast's: every `interval` s, 1.5 or more, between the two damages (points). */
export interface TeethBlow {
  interval: number;
  damage: readonly [number, number];
}

/**
 * What a member of a people is (D-1216): its class and level, and from them and its people's
 * attributes its health and damage a second, by the rule the player goes by (`build`).
 */
export interface FoeBuild {
  class: ClassId;
  level: number;
  health: number;
  blow: WeaponBlow;
}

/** One variant's numbers. */
export interface FoeNumbers {
  /** Of one of a people; left out for a being that is none's (the draug, the bjära). */
  class?: ClassId;
  /** The level the numbers are for; the plain one (`PLAIN`) when left out. */
  level?: number;
  health: number;
  /** Health back each second out of combat, as a share of the most. */
  regen: number;
  /**
   * The capsule (m) of a body that is no people's (the bjära). A people's member has its own,
   * from its stature (`bodyCapsule`).
   */
  capsule?: { radius: number; height: number };
  /**
   * What makes its blow and its swing (WP-2.172). One with weapons has their damage a second here,
   * and the rest follows by the rules (`../rules`) from the weapons it was given (`foeWeapons`) and
   * its people's attributes: two of a kind swing as fast as what each of them holds. One with teeth
   * strikes every `interval` s for `damage`.
   */
  blow: WeaponBlow | TeethBlow;
  /**
   * How it strikes, whatever with: at a target in the front `arc` within `reach` m between the
   * bodies as the swing begins, landing `windup` s later (D-1066).
   */
  swing: { windup: number; arc: number; reach: number };
  /** How far from its target it stands to fight (m between the bodies), well within its reach. */
  stand: number;
  /**
   * A group: `min` to `max` of them, `usual` when no count is given, resting within `home` m of
   * their place; a shout reaches `assist` m.
   */
  group: { min: number; max: number; usual: number; home: number; assist: number };
  /** Aggro: a player within this far (m) in sight, by day and after sunset; read every `every` s. */
  aggro: { day: number; night: number; every: number };
  /** The first to see the player stands and shouts this long (s) before it runs. */
  shout: number;
  /** Speeds (m/s): the chase, a walk at rest, the way home, a flight, circling below a refuge. */
  speed: { chase: number; walk: number; back: number; flee: number; circle: number };
  /** How fast the speed eases toward the wanted one (1/s), and the fastest turn (rad/s). */
  accel: number;
  turnRate: number;
  /** The body: the steepest climb (rad), a step, no jump; no water deeper than `wade` m. */
  body: {
    climb: number;
    step: number;
    stepDown: number;
    probe: number;
    footprint: number;
    wade: number;
  };
  /**
   * Closing in: within `near` m a foe leaves the straight line for its slot, `stand` m from its
   * target, the group's slots `spacing` rad apart round the target from the side it came from; it
   * holds within `hold` m of the slot. With `keeps`, one that fights alone has its slot wherever it
   * stands: it turns to a target that goes round it (at `turnRate`), and does not run round it back
   * to the side it came from.
   */
  slot: { near: number; spacing: number; hold: number; keeps?: boolean };
  /**
   * Fleeing: under `below` of its health (0: never) it runs `far` m past its home, away from its
   * target, and comes back after `for` s if its group still fights.
   */
  flee: { below: number; for: number; far: number };
  /** The leash: a foe this far (m) from where its group's chase began takes the group home. */
  leash: number;
  /** Held below a refuge, the wolves' rule (`WOLVES.held`). */
  held: {
    after: number;
    progress: number;
    standoff: number;
    retry: number;
    moved: number;
    giveUp: number;
  };
  /**
   * Resting: pauses between a patrol's goals last `pause` s; a foe back home looks for the
   * player again after `calm` s.
   */
  rest: { pause: readonly [number, number]; arrive: number; calm: number };
  /** From a death until the foe leaves the fight and the scene (s). */
  gone: number;
  /** What it carries; null for a body that carries nothing. */
  gear: FoeGear | null;
  /**
   * One that goes into a shape does so as soon as its fight begins, in place of its shout, and does
   * not wait until it is hurt (`rage`): its shape's gift is for one who is still far off.
   */
  atOnce?: true;
}

/** What every two-legged foe shares unless its row says otherwise: a människa's body. */
const TWO_LEGGED: Omit<FoeNumbers, 'health' | 'blow'> = {
  regen: 0.02,
  swing: { windup: 0.5, arc: 120 * DEG, reach: REACH },
  stand: 1.4,
  group: { min: 1, max: 3, usual: 2, home: 8, assist: 20 },
  aggro: { day: 16, night: 20, every: 0.2 },
  shout: 0.8,
  // The chase is 1.5 m/s short of the player's 9 m/s run (D-090): who runs gets away.
  speed: { chase: 7.5, walk: 2.5, back: 2.5, flee: 7.5, circle: 3 },
  accel: 10,
  turnRate: 8,
  // The player's own body (`CHARACTER_TUNING`): a 40° climb, a 0.35 m step; it does not jump.
  body: { climb: 40 * DEG, step: 0.35, stepDown: 0.3, probe: 0.6, footprint: 0.5, wade: 0.9 },
  slot: { near: 6, spacing: 75 * DEG, hold: 0.35 },
  flee: { below: 0.25, for: 12, far: 25 },
  leash: 100,
  held: { after: 1.5, progress: 0.5, standoff: 5, retry: 4, moved: 2, giveUp: 20 },
  rest: { pause: [2, 6], arrive: 0.6, calm: 10 },
  gone: 3,
  gear: { weapon: 'oneHanded', offHand: 'none', weight: 'leather', wear: 0.4 },
};

/** The slots of a row whose lone fighter turns where it stands. */
const STAYS: FoeNumbers['slot'] = { ...TWO_LEGGED.slot, keeps: true };

/** The rows there are: a kind's id, or the kind's and a people's that is not its usual one. */
export type FoeVariant =
  | 'rovare'
  | 'rovare.dvarg'
  | 'rovare.alv'
  | 'rovare.vatte'
  | 'rovare.firbolg'
  | 'rovare.troll'
  | 'barsark'
  | 'barsark.dvarg'
  | 'barsark.alv'
  | 'barsark.vatte'
  | 'barsark.troll'
  | 'ulvhedin'
  | 'ulvhedin.dvarg'
  | 'ulvhedin.alv'
  | 'ulvhedin.vatte'
  | 'ulvhedin.troll'
  | 'galtbarsark'
  | 'galtbarsark.dvarg'
  | 'galtbarsark.alv'
  | 'galtbarsark.vatte'
  | 'galtbarsark.troll'
  | 'huskarl'
  | 'huskarl.dvarg'
  | 'huskarl.alv'
  | 'huskarl.vatte'
  | 'huskarl.troll'
  | 'draug'
  | 'bjara';

/** The numbers a class, a level and a people give; nothing else about a people counts (D-1216). */
export function foeBuild(of: ClassId, level: number, people: string): FoeBuild {
  const b = { class: of, level, people };
  return {
    class: of,
    level,
    health: build(b).health,
    blow: { perSecond: buildPerSecond(b, ['sword']) },
  };
}

/** A row's numbers for a group of `level`: by its class and people, or its share of the table's. */
export function atLevel(row: FoeNumbers, level: number, people?: string): FoeNumbers {
  if (row.class && people) return { ...row, ...foeBuild(row.class, level, people) };
  const share = shareAt(level);
  const { blow } = row;
  return {
    ...row,
    level,
    health: Math.round(row.health * share.health),
    blow:
      'interval' in blow
        ? { ...blow, damage: [blow.damage[0] * share.blow, blow.damage[1] * share.blow] }
        : { perSecond: blow.perSecond * share.blow },
  };
}

/** The bärsärkar, a row a people. */
const BARSARKAR = {
  /**
   * A raging människa with a weapon in each hand; its roar, rage and spent are `rage` below.
   */
  barsark: {
    ...TWO_LEGGED,
    ...foeBuild(PLAIN.class, PLAIN.level, 'human'),
    swing: { windup: 0.5, arc: 120 * DEG, reach: REACH },
    stand: 1.4,
    group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.3 },
  },
  /**
   * The bärsärkar of the other peoples (D-1029), in leather with a weapon in each hand. How each
   * reaches, turns and winds up is its people's.
   */
  'barsark.dvarg': {
    ...TWO_LEGGED,
    ...foeBuild(PLAIN.class, PLAIN.level, 'dvarg'),
    swing: { windup: 0.7, arc: 120 * DEG, reach: REACH },
    stand: 1.3,
    group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
    turnRate: 5,
    body: { climb: 40 * DEG, step: 0.3, stepDown: 0.3, probe: 0.6, footprint: 0.5, wade: 0.7 },
    flee: { below: 0, for: 0, far: 0 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.3 },
  },
  'barsark.alv': {
    ...TWO_LEGGED,
    ...foeBuild(PLAIN.class, PLAIN.level, 'alv'),
    swing: { windup: 0.4, arc: 120 * DEG, reach: REACH },
    stand: 1.8,
    group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
    aggro: { day: 20, night: 26, every: 0.2 },
    turnRate: 11,
    body: { climb: 40 * DEG, step: 0.4, stepDown: 0.35, probe: 0.6, footprint: 0.5, wade: 1.05 },
    flee: { below: 0.4, for: 4, far: 12 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.3 },
  },
  'barsark.vatte': {
    ...TWO_LEGGED,
    ...foeBuild(PLAIN.class, PLAIN.level, 'vatte'),
    swing: { windup: 0.45, arc: 120 * DEG, reach: REACH },
    stand: 1,
    group: { min: 1, max: 4, usual: 2, home: 8, assist: 20 },
    turnRate: 10,
    body: { climb: 40 * DEG, step: 0.25, stepDown: 0.3, probe: 0.4, footprint: 0.3, wade: 0.55 },
    flee: { below: 0.4, for: 8, far: 20 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.6 },
  },
  'barsark.troll': {
    ...TWO_LEGGED,
    ...foeBuild(PLAIN.class, PLAIN.level, 'troll'),
    swing: { windup: 0.8, arc: 120 * DEG, reach: REACH },
    stand: 2.2,
    group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
    turnRate: 2,
    slot: STAYS,
    body: { climb: 40 * DEG, step: 0.55, stepDown: 0.5, probe: 0.9, footprint: 0.8, wade: 1.5 },
    flee: { below: 0, for: 0, far: 0 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.5 },
  },
} satisfies Partial<Record<FoeVariant, FoeNumbers>>;

type BarsarkRow = FoeNumbers & FoeBuild;

/**
 * The ulvhednar (WP-2.169): each is its people's bärsärk in every number. What sets them apart is
 * their weapons and their shapes' gifts (`SHAPE_GIFTS`).
 */
const ulvhedin = (barsark: BarsarkRow): FoeNumbers => ({ ...barsark });

/** The galtbärsärkar (WP-2.170): each is its people's bärsärk, and is roused at once. */
const galtbarsark = (barsark: BarsarkRow): FoeNumbers => ({ ...barsark, atOnce: true });

/**
 * The huskarlar (WP-2.171, D-1206): each moves, reaches and winds up as its people's bärsärk does,
 * at the same level and of the tank's class. It never flees, and it is in mail; a troll, whom none
 * fits, in hides. The row has the shield; about half have a two-handed weapon in its place (`arms`
 * in `looks.ts`). Until there are blocks (P-066, part B) a shield does nothing.
 */
const huskarl = (
  barsark: BarsarkRow,
  people: string,
  weight: ArmorWeight = 'mail',
): FoeNumbers => ({
  ...barsark,
  ...foeBuild('tank', barsark.level, people),
  flee: { below: 0, for: 0, far: 0 },
  gear: { weapon: 'oneHanded', offHand: 'shield', weight, wear: 0.2 },
});

export const FOES = {
  /** The rules' fixed step (s), the wolves'. */
  step: 1 / 60,
  /**
   * A body's fastest speed against the fastest in its row: room for a kind's own pace (a rage's
   * 1.25) over the table's speeds.
   */
  burst: 1.5,
  variants: {
    /** A människa who robs, in twos and threes, with a one-handed weapon. */
    rovare: { ...TWO_LEGGED, ...foeBuild(PLAIN.class, PLAIN.level, 'human') },
    /**
     * A dvärg who robs: in mail behind a shield, with an axe, one or two of them. It takes longer
     * to fell, stands where it stands and never flees; it is slow to come and slower to turn than a
     * människa, and its heavy blow is slow to fall.
     */
    'rovare.dvarg': {
      ...TWO_LEGGED,
      ...foeBuild(PLAIN.class, PLAIN.level, 'dvarg'),
      swing: { windup: 0.7, arc: 120 * DEG, reach: REACH },
      stand: 1.3,
      group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
      turnRate: 5,
      body: { climb: 40 * DEG, step: 0.3, stepDown: 0.3, probe: 0.6, footprint: 0.5, wade: 0.7 },
      flee: { below: 0, for: 0, far: 0 },
      gear: { weapon: 'oneHanded', type: 'axe', offHand: 'shield', weight: 'mail', wear: 0.3 },
    },
    /**
     * A frostalv who robs: in leather with a sword, in pairs. It
     * sees farther than the others and stands farther off than a människa, strikes sooner than the
     * others with the same sword, and gives ground at 40% of its health, to come back soon.
     */
    'rovare.alv': {
      ...TWO_LEGGED,
      ...foeBuild(PLAIN.class, PLAIN.level, 'alv'),
      swing: { windup: 0.4, arc: 120 * DEG, reach: REACH },
      stand: 1.8,
      aggro: { day: 20, night: 26, every: 0.2 },
      turnRate: 11,
      body: { climb: 40 * DEG, step: 0.4, stepDown: 0.35, probe: 0.6, footprint: 0.5, wade: 1.05 },
      flee: { below: 0.4, for: 4, far: 12 },
      gear: { weapon: 'oneHanded', type: 'sword', offHand: 'none', weight: 'leather', wear: 0.2 },
    },
    /**
     * A kobold who robs, in worn-out leather with a knife. A band may be of five, who stand all round
     * whom they rob.
     */
    'rovare.vatte': {
      ...TWO_LEGGED,
      ...foeBuild(PLAIN.class, PLAIN.level, 'vatte'),
      swing: { windup: 0.45, arc: 120 * DEG, reach: REACH },
      stand: 1,
      group: { min: 1, max: 5, usual: 2, home: 8, assist: 20 },
      turnRate: 10,
      body: { climb: 40 * DEG, step: 0.25, stepDown: 0.3, probe: 0.4, footprint: 0.3, wade: 0.55 },
      flee: { below: 0.4, for: 8, far: 20 },
      gear: { weapon: 'oneHanded', type: 'dagger', offHand: 'none', weight: 'leather', wear: 0.8 },
    },
    /**
     * A firbolg who robs: one or two of them, 2.4 m tall, in leather with a two-handed sword. Its blow
     * is slow to fall and reaches from farther off; badly hurt, it runs as a människa does.
     */
    'rovare.firbolg': {
      ...TWO_LEGGED,
      ...foeBuild(PLAIN.class, PLAIN.level, 'firbolg'),
      swing: { windup: 0.7, arc: 120 * DEG, reach: REACH },
      stand: 1.9,
      group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
      turnRate: 5,
      body: { climb: 40 * DEG, step: 0.45, stepDown: 0.4, probe: 0.7, footprint: 0.6, wade: 1.2 },
      gear: {
        weapon: 'twoHanded',
        type: 'greatsword',
        offHand: 'none',
        weight: 'leather',
        wear: 0.4,
      },
    },
    /**
     * A troll who robs: alone, a two-handed club, 0.7 by 2.9 m. It never flees. It is slow to turn, slower than a player who runs
     * goes round it (2 rad/s at 4.5 m, 3 at 3 m), and alone it turns where it stands, so that its
     * blows wait until it has come round.
     */
    'rovare.troll': {
      ...TWO_LEGGED,
      ...foeBuild(PLAIN.class, PLAIN.level, 'troll'),
      swing: { windup: 0.8, arc: 120 * DEG, reach: REACH },
      stand: 2.2,
      group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
      turnRate: 2,
      slot: STAYS,
      body: { climb: 40 * DEG, step: 0.55, stepDown: 0.5, probe: 0.9, footprint: 0.8, wade: 1.5 },
      flee: { below: 0, for: 0, far: 0 },
      gear: { weapon: 'twoHanded', type: 'maul', offHand: 'none', weight: 'leather', wear: 0.6 },
    },
    ...BARSARKAR,
    ulvhedin: ulvhedin(BARSARKAR.barsark),
    'ulvhedin.dvarg': ulvhedin(BARSARKAR['barsark.dvarg']),
    'ulvhedin.alv': ulvhedin(BARSARKAR['barsark.alv']),
    'ulvhedin.vatte': ulvhedin(BARSARKAR['barsark.vatte']),
    'ulvhedin.troll': ulvhedin(BARSARKAR['barsark.troll']),
    galtbarsark: galtbarsark(BARSARKAR.barsark),
    'galtbarsark.dvarg': galtbarsark(BARSARKAR['barsark.dvarg']),
    'galtbarsark.alv': galtbarsark(BARSARKAR['barsark.alv']),
    'galtbarsark.vatte': galtbarsark(BARSARKAR['barsark.vatte']),
    'galtbarsark.troll': galtbarsark(BARSARKAR['barsark.troll']),
    huskarl: huskarl(BARSARKAR.barsark, 'human'),
    'huskarl.dvarg': huskarl(BARSARKAR['barsark.dvarg'], 'dvarg'),
    'huskarl.alv': huskarl(BARSARKAR['barsark.alv'], 'alv'),
    'huskarl.vatte': huskarl(BARSARKAR['barsark.vatte'], 'vatte'),
    'huskarl.troll': huskarl(BARSARKAR['barsark.troll'], 'troll', 'leather'),
    /** The dead who will not lie still: strong and slow; its day and night are `draug` below. */
    draug: {
      ...TWO_LEGGED,
      health: 780,
      regen: 0.05,
      blow: { perSecond: 22.5 },
      swing: { windup: 1, arc: 150 * DEG, reach: REACH },
      stand: 2,
      group: { min: 1, max: 3, usual: 1, home: 6, assist: 20 },
      aggro: { day: 8, night: 24, every: 0.2 },
      speed: { chase: 3.2, walk: 1.6, back: 1.6, flee: 3.2, circle: 1.6 },
      turnRate: 4,
      flee: { below: 0, for: 0, far: 0 },
      leash: 120,
      gone: 2,
      gear: { weapon: 'twoHanded', offHand: 'none', weight: 'cloth', wear: 1 },
    },
    /** A hare of yarn that flees more than it fights; its own rules are `bjara` below. */
    bjara: {
      ...TWO_LEGGED,
      health: 54,
      capsule: { radius: 0.2, height: 0.4 },
      blow: { interval: 1.5, damage: [9, 15] },
      swing: { windup: 0.4, arc: 120 * DEG, reach: 0.6 },
      stand: 0.2,
      group: { min: 1, max: 1, usual: 1, home: 12, assist: 0 },
      aggro: { day: 10, night: 10, every: 0.2 },
      speed: { chase: 7.5, walk: 1.5, back: 3, flee: 7.5, circle: 3 },
      accel: 14,
      turnRate: 10,
      body: { climb: 40 * DEG, step: 0.25, stepDown: 0.3, probe: 0.4, footprint: 0.2, wade: 0.15 },
      gone: 1.5,
      gear: null,
    },
  } satisfies Record<FoeVariant, FoeNumbers>,
  /**
   * The bärsärk's rage and the ulvhedin's: at `below` of its health or less, or `after` s into a
   * fight, it roars for `rouse` s (the telegraph), taking `guard` of every blow meanwhile (it does
   * not feel the half of them). `turn` s into the roar it goes into its shape, a bear's or a
   * wolf's, for as long as the rule of all shapes has it (`shape`: 30 s, at most once in 300) and
   * with that shape's gift (`SHAPE_GIFTS`), and rages in it (moving faster, hurt more easily, never
   * fleeing, with every hit a critical one). The galtbärsärk roars as its fight begins (`atOnce`).
   * Then it is a person again, and spent for `spent.for` s.
   */
  rage: {
    below: 0.6,
    after: 10,
    rouse: 1.6,
    turn: 0.7,
    guard: 0.5,
    shape: SHAPE_RULE,
    speed: 1.25,
    spent: { for: 6, speed: 0.6, haste: -1 / 3, taken: 1.5 },
  },
  /**
   * The huskarl's stag (`huskarl.ts`): at or under `below` of its own health in a fight it bellows,
   * and `turn` s later it is in its shape, for as long and as seldom as `shape` has it.
   */
  huskarl: { below: 0.35, turn: 0.7, shape: STAG_RULE },
  /**
   * The draug's day and night: dormant in its ruin, by day it wakes only for a player within
   * `wake` m (the row's `aggro.day`), takes `rise` s to stand (the telegraph) and keeps within
   * `dayLeash` m of the ruin; at night it sees as far as the row's `aggro.night` and follows to
   * the row's `leash`. It fades over `dissolve` s when it falls (the view's).
   */
  draug: { wake: 8, rise: 1.5, dayLeash: 25, dissolve: 1.8 },
  /**
   * The bjära's shyness: it roams within the row's `group.home` m, flees a player within `shy` m
   * in sight (the row's `aggro`) with a jink every `jink` s, up to `swerve` rad off the way
   * straight from the player, and turns `aside` rad where the ground stops it; it stops to watch
   * once `watch.at` m away or after `watch.after` s, and goes home after `watch.for` s of
   * watching; cornered (struck, or stopped with a player within `cornered.within` m between the
   * bodies) it bites for `cornered.for` s before it flees again.
   */
  bjara: {
    shy: 10,
    jink: 0.8,
    swerve: 40 * DEG,
    aside: 110 * DEG,
    watch: { at: 22, after: 6, for: 5 },
    cornered: { within: 2, for: 4 },
  },
};

/** The row of a kind on a people's body: the kind's own for its usual people or for none. */
/** A member of a group has the body of its people's rövare. */
export function foeVariant(of: KindId, people?: string | null, usual?: string): FoeVariant {
  const like = isMember(of) ? 'rovare' : foeKind(of).like;
  const kind = like ?? of;
  const own = like ? foeKind(like).peoples?.[0] : usual;
  const id = !people || people === own ? kind : `${kind}.${people}`;
  if (!Object.hasOwn(FOES.variants, id)) throw new Error(`foes: no numbers for ${id}`);
  return id as FoeVariant;
}

/**
 * The numbers of a kind on a people's body, of `variants`: the table's row, or for a member of a group
 * (WP-2.220) its body with its class and what that carries. Nothing thicker than leather fits a troll.
 */
export function foeRow(
  of: KindId,
  people?: string | null,
  usual?: string,
  variants: Readonly<Record<FoeVariant, FoeNumbers>> = FOES.variants,
): FoeNumbers {
  const row = variants[foeVariant(of, people, usual)];
  if (!isMember(of)) return row;
  const gear = MEMBER_GEAR[of];
  return {
    ...row,
    ...foeBuild(of, PLAIN.level, people ?? 'human'),
    gear: people === 'troll' && gear.weight === 'mail' ? { ...gear, weight: 'leather' } : gear,
  };
}
