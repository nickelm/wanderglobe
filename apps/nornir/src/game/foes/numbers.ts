/**
 * The foes' numbers (WP-2.161, P-054), in one table as `COMBAT` and `WOLVES` are, so they are
 * tuned in one place. SI throughout (Rule 1): meters, seconds, radians; health is points. Every
 * figure is a tuning value, proposed by this package and Niklas's to confirm in play.
 *
 * A row (`FoeNumbers`) is one variant: a kind, or a kind on one of its peoples' bodies. The
 * varg's and the jättevarg's numbers are the wolves' (`../wolves/numbers.ts`).
 *
 * One with weapons has its damage a second and its wind-up here; the blow and the time from one to
 * the next follow from the weapons in its hands and its people's attributes (`../rules`, WP-2.172).
 * They stand here for the weapons that most of the row carry:
 *
 * | Variant           | Health | A second | With            | Blow     | Every  | Wind-up | Stands | Chase   |
 * | ----------------- | ------ | -------- | --------------- | -------- | ------ | ------- | ------ | ------- |
 * | rövare, människa  | 110    | 6.8      | a sword         | 21 to 30 | 3.53 s | 0.5 s   | 1.4 m  | 7.5 m/s |
 * | rövare, dvärg     | 180    | 7.5      | an axe          | 25 to 35 | 3.80 s | 0.7 s   | 1.3 m  | 6.0 m/s |
 * | rövare, alv       | 95     | 7.1      | a sword         | 21 to 29 | 3.42 s | 0.4 s   | 1.8 m  | 8.6 m/s |
 * | rövare, vätte     | 40     | 3.3      | a dagger        | 6 to 9   | 2.30 s | 0.45 s  | 1.0 m  | 7.1 m/s |
 * | rövare, troll     | 280    | 8.3      | a maul          | 53 to 75 | 5.67 s | 0.8 s   | 2.2 m  | 6.0 m/s |
 * | bärsärk, människa | 235    | 6.4      | two axes        | 21 to 30 | 3.72 s | 0.5 s   | 1.4 m  | 7.5 m/s |
 * | bärsärk, dvärg    | 350    | 6.6      | two axes        | 22 to 31 | 3.80 s | 0.7 s   | 1.3 m  | 6.0 m/s |
 * | bärsärk, alv      | 185    | 5.1      | two axes        | 16 to 22 | 3.61 s | 0.4 s   | 1.8 m  | 8.6 m/s |
 * | bärsärk, vätte    | 80     | 2.4      | two axes        | 8 to 11  | 3.65 s | 0.45 s  | 1.0 m  | 7.1 m/s |
 * | bärsärk, troll    | 380    | 8.2      | two axes        | 32 to 44 | 3.91 s | 0.8 s   | 2.2 m  | 6.0 m/s |
 * | ulvhedin          | as the bärsärk of its people, with 1.05 times its health (245, 370, 195, 85 and 400) and   |
 * |                   | damage a second (6.7, 6.9, 5.4, 2.5 and 8.6); most with a sword and a dagger, a människa's |
 * |                   | 17 to 24 every 2.94 s                                                                      |
 * | galtbärsärk       | as the bärsärk of its people, with 1.35 times its health (315, 475, 250, 110 and 515),    |
 * |                   | 1.05 times its damage a second (6.7, 6.9, 5.4, 2.5 and 8.6) and two maces; it rages from   |
 * |                   | the first and charges at 25 m/s (`COMBAT.charge`)                                          |
 * | huskarl           | as the bärsärk of its people, with its health and 0.8 times its damage a second (5.1, 5.3, |
 * |                   | 4.1, 1.9 and, a troll, 420 health and 8.2); with a shield, or with a weapon for both hands |
 * | draug             | 260    | 7.5      | a greatsword    | 35 to 49 | 4.61 s | 1.0 s   | 2.0 m  | 3.2 m/s |
 * | bjära             | 18     | its bite |                 | 3 to 5   | 1.5 s  | 0.4 s   | 0.2 m  | 7.5 m/s |
 *
 * _Stands_ is how far from its target a foe stands to fight, between the bodies. It begins a blow at
 * 3.5 m, as the player does (the bjära, with its teeth, at 0.6 m), and closes in as the blow comes. A
 * wind-up is the drawing's time from the start of a swing to the hit: nobody steps out of a blow
 * (D-1066).
 *
 * Against the player's 200 health, 9 m/s run and about 19 damage a second (`COMBAT`): a människa
 * rövare falls in about 6 s, a dvärg in 7, an alv in 6, a vätte in 2 and a troll in 13; a player
 * who runs gets away from all of them but one that rages, and from no blow that has begun.
 */
import { COMBAT, SHAPE_RULE, STAG_RULE } from '../combat';
import type { ArmorWeight, OffHandClass, WeaponClass } from '../items';
import type { FoeKindId } from './kinds';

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

/** One variant's numbers. */
export interface FoeNumbers {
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
const TWO_LEGGED: FoeNumbers = {
  health: 110,
  regen: 0.02,
  blow: { perSecond: 6.8 },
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

/** The bärsärkar, a row a people. */
const BARSARKAR = {
  /**
   * A raging människa with a weapon in each hand; its roar, rage and spent are `rage` below. Its
   * health, 2.1 times its rövare's, leaves it some rage to show. Its damage a second is a little
   * under its rövare's, for its rage has more than made up for it by the first blow that lands
   * (D-1065).
   */
  barsark: {
    ...TWO_LEGGED,
    health: 235,
    blow: { perSecond: 6.4 },
    swing: { windup: 0.5, arc: 120 * DEG, reach: REACH },
    stand: 1.4,
    group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.3 },
  },
  /**
   * The bärsärkar of the other peoples (D-1029): each has 1.95 times the health of its people's
   * rövare, in leather with a weapon in each hand. How it moves, reaches, turns and winds up is
   * its people's. The troll alone has less health than that: see its row.
   */
  'barsark.dvarg': {
    ...TWO_LEGGED,
    health: 350,
    blow: { perSecond: 6.6 },
    swing: { windup: 0.7, arc: 120 * DEG, reach: REACH },
    stand: 1.3,
    group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
    speed: { chase: 6, walk: 2, back: 2, flee: 6, circle: 2.4 },
    accel: 7,
    turnRate: 5,
    body: { climb: 40 * DEG, step: 0.3, stepDown: 0.3, probe: 0.6, footprint: 0.5, wade: 0.7 },
    flee: { below: 0, for: 0, far: 0 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.3 },
  },
  'barsark.alv': {
    ...TWO_LEGGED,
    health: 185,
    blow: { perSecond: 5.1 },
    swing: { windup: 0.4, arc: 120 * DEG, reach: REACH },
    stand: 1.8,
    group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
    aggro: { day: 20, night: 26, every: 0.2 },
    speed: { chase: 8.6, walk: 2.8, back: 2.8, flee: 8.6, circle: 3.5 },
    accel: 14,
    turnRate: 11,
    body: { climb: 40 * DEG, step: 0.4, stepDown: 0.35, probe: 0.6, footprint: 0.5, wade: 1.05 },
    flee: { below: 0.4, for: 4, far: 12 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.3 },
  },
  'barsark.vatte': {
    ...TWO_LEGGED,
    health: 80,
    blow: { perSecond: 2.4 },
    swing: { windup: 0.45, arc: 120 * DEG, reach: REACH },
    stand: 1,
    group: { min: 1, max: 4, usual: 2, home: 8, assist: 20 },
    speed: { chase: 7.1, walk: 2.4, back: 2.4, flee: 7.1, circle: 2.8 },
    accel: 12,
    turnRate: 10,
    body: { climb: 40 * DEG, step: 0.25, stepDown: 0.3, probe: 0.4, footprint: 0.3, wade: 0.55 },
    flee: { below: 0.4, for: 8, far: 20 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.6 },
  },
  /**
   * By the others' rule it would have 545 health, and whoever stands before it would lose every
   * time: its critical hits are 52 to 133, one every 3.9 s. With 380 one who stands wins about half
   * of the fights and is all but dead after them.
   */
  'barsark.troll': {
    ...TWO_LEGGED,
    health: 380,
    blow: { perSecond: 8.2 },
    swing: { windup: 0.8, arc: 120 * DEG, reach: REACH },
    stand: 2.2,
    group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
    speed: { chase: 6, walk: 2, back: 2, flee: 6, circle: 2.4 },
    accel: 6,
    turnRate: 2,
    slot: STAYS,
    body: { climb: 40 * DEG, step: 0.55, stepDown: 0.5, probe: 0.9, footprint: 0.8, wade: 1.5 },
    flee: { below: 0, for: 0, far: 0 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.5 },
  },
} satisfies Partial<Record<FoeVariant, FoeNumbers>>;

/**
 * An ulvhedin against a bärsärk of its people: a twentieth more health, so that all five are about
 * as hard as their bärsärkar (D-1036), and since WP-2.172 a twentieth more damage a second, for the
 * sword and dagger that most have are the lighter pair, and the bear's few heavy hits fell a player
 * more often than as much in many (D-1065).
 */
const ULVHEDIN = { health: 1.05, blow: 1.05 };

/**
 * The ulvhednar (WP-2.169), by one rule from the bärsärkar: each is its people's bärsärk, wind-up,
 * pace, reach and all, with `ULVHEDIN.health` times the health, to the nearest 5, and
 * `ULVHEDIN.blow` times the damage a second, to the nearest tenth. What else sets them apart is
 * their weapons and their shapes' gifts (`SHAPE_GIFTS`).
 */
const ulvhedin = (barsark: FoeNumbers & { blow: WeaponBlow }): FoeNumbers => ({
  ...barsark,
  health: 5 * Math.round((barsark.health * ULVHEDIN.health) / 5),
  blow: { perSecond: Math.round(10 * barsark.blow.perSecond * ULVHEDIN.blow) / 10 },
});

/**
 * A galtbärsärk's health and damage a second against those of a bärsärk of its people, so that for
 * one who stands and strikes with styles at once it is about as hard; with the swing the människa's
 * and the alv's cost about 30 of 200 health more (D-1071). It rages from the first blow to the
 * last, and each hurts it half as much again; the bärsärk is calm until it is hurt and then strikes
 * half again as hard. The charge weighs nothing in such a fight.
 */
const GALTBARSARK = { health: 1.35, blow: 1.05 };

/**
 * The galtbärsärkar (WP-2.170), by one rule from the bärsärkar: each is its people's bärsärk,
 * wind-up, pace, reach and all, with `GALTBARSARK.health` times the health, to the nearest 5, and
 * `GALTBARSARK.blow` times the damage a second, to a tenth, and is roused at once.
 */
const galtbarsark = (barsark: FoeNumbers & { blow: WeaponBlow }): FoeNumbers => ({
  ...barsark,
  health: 5 * Math.round((barsark.health * GALTBARSARK.health) / 5),
  blow: { perSecond: Math.round(10 * barsark.blow.perSecond * GALTBARSARK.blow) / 10 },
  atOnce: true,
});

/**
 * A huskarl's health and damage a second against those of a bärsärk of its people, so that for one
 * who stands and strikes it is about as hard. It lasts longer and strikes lighter: it is never
 * easier to hurt, as one that rages is, and the stag comes on top. A troll's are more, for a troll
 * that rages has less than the others' rule would give it (`barsark.troll`).
 */
const HUSKARL = { health: 1, blow: 0.8 };
const HUSKARL_TROLL = { health: 1.1, blow: 1 };

/**
 * The huskarlar (WP-2.171, D-1206), by one rule from the bärsärkar: each moves, reaches and winds
 * up as its people's bärsärk does, with its share of that one's health, to the nearest 5, and of
 * its damage a second, to a tenth. It never flees, and it is in mail; a troll, whom none fits, in
 * hides. The row has the shield; about half have a two-handed weapon in its place (`arms` in
 * `looks.ts`). Until there are blocks (P-066, part B) a shield does nothing.
 */
const huskarl = (
  barsark: FoeNumbers & { blow: WeaponBlow },
  weight: ArmorWeight = 'mail',
  { health, blow } = HUSKARL,
): FoeNumbers => ({
  ...barsark,
  health: 5 * Math.round((barsark.health * health) / 5),
  blow: { perSecond: Math.round(10 * barsark.blow.perSecond * blow) / 10 },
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
    rovare: TWO_LEGGED,
    /**
     * A dvärg who robs: in mail behind a shield, with an axe, one or two of them. It takes long to
     * fell, stands where it stands and never flees; it is slow to come and slower to turn than a
     * människa, and its heavy blow is slow to fall.
     */
    'rovare.dvarg': {
      ...TWO_LEGGED,
      health: 180,
      blow: { perSecond: 7.5 },
      swing: { windup: 0.7, arc: 120 * DEG, reach: REACH },
      stand: 1.3,
      group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
      speed: { chase: 6, walk: 2, back: 2, flee: 6, circle: 2.4 },
      accel: 7,
      turnRate: 5,
      body: { climb: 40 * DEG, step: 0.3, stepDown: 0.3, probe: 0.6, footprint: 0.5, wade: 0.7 },
      flee: { below: 0, for: 0, far: 0 },
      gear: { weapon: 'oneHanded', type: 'axe', offHand: 'shield', weight: 'mail', wear: 0.3 },
    },
    /**
     * An alv who robs: in leather with a sword, in pairs. It is nearly as fast as the player's run,
     * sees farther than the others and stands farther off than a människa, strikes sooner than the
     * others with the same sword, and gives ground at 40% of its health, to come back soon.
     */
    'rovare.alv': {
      ...TWO_LEGGED,
      health: 95,
      blow: { perSecond: 7.1 },
      swing: { windup: 0.4, arc: 120 * DEG, reach: REACH },
      stand: 1.8,
      aggro: { day: 20, night: 26, every: 0.2 },
      speed: { chase: 8.6, walk: 2.8, back: 2.8, flee: 8.6, circle: 3.5 },
      accel: 14,
      turnRate: 11,
      body: { climb: 40 * DEG, step: 0.4, stepDown: 0.35, probe: 0.6, footprint: 0.5, wade: 1.05 },
      flee: { below: 0.4, for: 4, far: 12 },
      gear: { weapon: 'oneHanded', type: 'sword', offHand: 'none', weight: 'leather', wear: 0.2 },
    },
    /**
     * A vätte who robs: weak alone, in worn-out leather with a knife, so there are four or five to
     * a band, and they stand all round whom they rob. Its speeds are the människa's by the vätte's
     * gait (0.95).
     */
    'rovare.vatte': {
      ...TWO_LEGGED,
      health: 40,
      blow: { perSecond: 3.3 },
      swing: { windup: 0.45, arc: 120 * DEG, reach: REACH },
      stand: 1,
      group: { min: 1, max: 5, usual: 4, home: 8, assist: 20 },
      speed: { chase: 7.1, walk: 2.4, back: 2.4, flee: 7.1, circle: 2.8 },
      accel: 12,
      turnRate: 10,
      body: { climb: 40 * DEG, step: 0.25, stepDown: 0.3, probe: 0.4, footprint: 0.3, wade: 0.55 },
      flee: { below: 0.4, for: 8, far: 20 },
      gear: { weapon: 'oneHanded', type: 'dagger', offHand: 'none', weight: 'leather', wear: 0.8 },
    },
    /**
     * A troll who robs: alone, a two-handed club, 0.7 by 2.9 m. Its speeds are the människa's by
     * the troll's gait (0.8); it never flees. It is slow to turn, slower than a player who runs
     * goes round it (2 rad/s at 4.5 m, 3 at 3 m), and alone it turns where it stands, so that its
     * blows wait until it has come round.
     */
    'rovare.troll': {
      ...TWO_LEGGED,
      health: 280,
      blow: { perSecond: 8.3 },
      swing: { windup: 0.8, arc: 120 * DEG, reach: REACH },
      stand: 2.2,
      group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
      speed: { chase: 6, walk: 2, back: 2, flee: 6, circle: 2.4 },
      accel: 6,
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
    huskarl: huskarl(BARSARKAR.barsark),
    'huskarl.dvarg': huskarl(BARSARKAR['barsark.dvarg']),
    'huskarl.alv': huskarl(BARSARKAR['barsark.alv']),
    'huskarl.vatte': huskarl(BARSARKAR['barsark.vatte']),
    'huskarl.troll': huskarl(BARSARKAR['barsark.troll'], 'leather', HUSKARL_TROLL),
    /** The dead who will not lie still: strong and slow; its day and night are `draug` below. */
    draug: {
      ...TWO_LEGGED,
      health: 260,
      regen: 0.05,
      blow: { perSecond: 7.5 },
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
      health: 18,
      capsule: { radius: 0.2, height: 0.4 },
      blow: { interval: 1.5, damage: [3, 5] },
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
    taken: 1.5,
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
export function foeVariant(kind: FoeKindId, people?: string | null, usual?: string): FoeVariant {
  const id = !people || people === usual ? kind : `${kind}.${people}`;
  if (!Object.hasOwn(FOES.variants, id)) throw new Error(`foes: no numbers for ${id}`);
  return id as FoeVariant;
}
