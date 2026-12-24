/**
 * The foes' numbers (WP-2.161, P-054), in one table as `COMBAT` and `WOLVES` are, so they are
 * tuned in one place. SI throughout (Rule 1): meters, seconds, radians; health is points. Every
 * figure is a tuning value, proposed by this package and Niklas's to confirm in play.
 *
 * A row (`FoeNumbers`) is one variant: a kind, or a kind on one of its peoples' bodies. The
 * varg's and the jättevarg's numbers are the wolves' (`../wolves/numbers.ts`).
 *
 * | Variant          | Health | Blow     | Every | Wind-up | Reach | Chase   |
 * | ---------------- | ------ | -------- | ----- | ------- | ----- | ------- |
 * | rövare, människa | 110    | 14 to 18 | 2.2 s | 0.5 s   | 1.8 m | 7.5 m/s |
 * | rövare, dvärg    | 180    | 20 to 24 | 2.8 s | 0.7 s   | 1.7 m | 6.0 m/s |
 * | rövare, alv      | 95     | 10 to 13 | 1.6 s | 0.4 s   | 2.2 m | 8.6 m/s |
 * | rövare, vätte    | 40     | 5 to 7   | 1.8 s | 0.45 s  | 1.4 m | 7.1 m/s |
 * | rövare, troll    | 280    | 30 to 38 | 3.0 s | 0.8 s   | 2.6 m | 6.0 m/s |
 * | bärsärk, människa | 215   | 15 to 19 | 2.2 s | 0.5 s   | 1.8 m | 7.5 m/s |
 * | bärsärk, dvärg   | 350    | 21 to 25 | 2.8 s | 0.7 s   | 1.7 m | 6.0 m/s |
 * | bärsärk, alv     | 185    | 11 to 14 | 1.6 s | 0.4 s   | 2.2 m | 8.6 m/s |
 * | bärsärk, vätte   | 80     | 6 to 8   | 1.8 s | 0.45 s  | 1.4 m | 7.1 m/s |
 * | bärsärk, troll   | 380    | 32 to 41 | 3.0 s | 0.8 s   | 2.6 m | 6.0 m/s |
 * | ulvhedin         | the bärsärk's of its people, with 1.05 times the health: 225, 370, 195, 85, 400 |
 * | draug            | 260    | 34 to 42 | 3.4 s | 1.0 s   | 2.4 m | 3.2 m/s |
 * | bjära            | 18     | 3 to 5   | 1.5 s | 0.4 s   | 0.6 m | 7.5 m/s |
 *
 * Against the player's 200 health, 9 m/s run and about 19 damage a second (`COMBAT`): a människa
 * rövare falls in about 6 s, a dvärg in 10, an alv in 5, a vätte in 2 and a troll in 15; a player
 * who runs gets away from all of them, and one who stands in a troll's or a draug's blows does
 * not last.
 */
import { SHAPE_RULE } from '../combat';
import type { ArmorWeight, OffHandClass, WeaponClass } from '../items';
import type { FoeKindId } from './kinds';

const DEG = Math.PI / 180;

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
   * The blow: the combat rules' auto-attack, every `interval` s for `damage`, after a
   * telegraphed wind-up a step can leave (D-716), on a target in the front `arc` within `reach`
   * m between the bodies.
   */
  swing: {
    interval: number;
    damage: readonly [number, number];
    windup: number;
    arc: number;
    reach: number;
  };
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
   * Closing in: within `near` m a foe leaves the straight line for its slot, `inside` m short of
   * its reach between the bodies' surfaces, the group's slots `spacing` rad apart round the
   * target from the side it came from; it holds within `hold` m of the slot. With `keeps`, one
   * that fights alone has its slot wherever it stands: it turns to a target that goes round it
   * (at `turnRate`), and does not run round it back to the side it came from.
   */
  slot: { near: number; inside: number; spacing: number; hold: number; keeps?: boolean };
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
}

/** What every two-legged foe shares unless its row says otherwise: a människa's body. */
const TWO_LEGGED: FoeNumbers = {
  health: 110,
  regen: 0.02,
  swing: { interval: 2.2, damage: [14, 18], windup: 0.5, arc: 120 * DEG, reach: 1.8 },
  group: { min: 1, max: 3, usual: 2, home: 8, assist: 20 },
  aggro: { day: 16, night: 20, every: 0.2 },
  shout: 0.8,
  // The chase is 1.5 m/s short of the player's 9 m/s run (D-090): who runs gets away.
  speed: { chase: 7.5, walk: 2.5, back: 2.5, flee: 7.5, circle: 3 },
  accel: 10,
  turnRate: 8,
  // The player's own body (`CHARACTER_TUNING`): a 40° climb, a 0.35 m step; it does not jump.
  body: { climb: 40 * DEG, step: 0.35, stepDown: 0.3, probe: 0.6, footprint: 0.5, wade: 0.9 },
  slot: { near: 6, inside: 0.4, spacing: 75 * DEG, hold: 0.35 },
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
  | 'draug'
  | 'bjara';

/** The bärsärkar, a row a people. */
const BARSARKAR = {
  /**
   * A raging människa with a weapon in each hand; its roar, rage and spent are `rage` below. Its
   * health leaves it some rage to show: a player who keeps striking fells it 4.2 s into it.
   */
  barsark: {
    ...TWO_LEGGED,
    health: 215,
    swing: { interval: 2.2, damage: [15, 19], windup: 0.5, arc: 120 * DEG, reach: 1.8 },
    group: { min: 1, max: 2, usual: 1, home: 8, assist: 20 },
    gear: { weapon: 'oneHanded', offHand: 'oneHanded', weight: 'leather', wear: 0.3 },
  },
  /**
   * The bärsärkar of the other peoples (D-1029): each is to its people's rövare what the
   * människa is to hers, with 1.95 times the health and a point or two more to a blow, in
   * leather with a weapon in each hand. How it moves, reaches and turns is its people's. The
   * troll alone has less health than that: see its row.
   */
  'barsark.dvarg': {
    ...TWO_LEGGED,
    health: 350,
    swing: { interval: 2.8, damage: [21, 25], windup: 0.7, arc: 120 * DEG, reach: 1.7 },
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
    swing: { interval: 1.6, damage: [11, 14], windup: 0.4, arc: 120 * DEG, reach: 2.2 },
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
    swing: { interval: 1.8, damage: [6, 8], windup: 0.45, arc: 120 * DEG, reach: 1.4 },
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
   * time: its critical hits are 48 to 62, one every 2 s. With 380 one who stands wins about half
   * of the fights and is all but dead after them, and one who steps out of its blows, which
   * show for 0.8 s in the rage too, is not touched.
   */
  'barsark.troll': {
    ...TWO_LEGGED,
    health: 380,
    swing: { interval: 3, damage: [32, 41], windup: 0.8, arc: 120 * DEG, reach: 2.6 },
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
 * An ulvhedin's health against a bärsärk's of its people. At the same health a player who stands
 * and strikes beats a troll of the wolf in four fights of five, and one of the bear in about half;
 * with a twentieth more, all five are about as hard as their bärsärkar (D-1036).
 */
const ULVHEDIN_HEALTH = 1.05;

/**
 * The ulvhednar (WP-2.169), by one rule from the bärsärkar: each is its people's bärsärk, blow,
 * pace, reach and all, with `ULVHEDIN_HEALTH` times the health, to the nearest 5. What else sets
 * them apart is their shapes' gifts (`SHAPE_GIFTS`).
 */
const ulvhedin = (barsark: FoeNumbers): FoeNumbers => ({
  ...barsark,
  health: 5 * Math.round((barsark.health * ULVHEDIN_HEALTH) / 5),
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
     * människa, and its heavy blow shows early.
     */
    'rovare.dvarg': {
      ...TWO_LEGGED,
      health: 180,
      swing: { interval: 2.8, damage: [20, 24], windup: 0.7, arc: 120 * DEG, reach: 1.7 },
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
     * sees farther than the others and reaches farther than a människa, strikes often and lightly,
     * and gives ground at 40% of its health, to come back soon.
     */
    'rovare.alv': {
      ...TWO_LEGGED,
      health: 95,
      swing: { interval: 1.6, damage: [10, 13], windup: 0.4, arc: 120 * DEG, reach: 2.2 },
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
      swing: { interval: 1.8, damage: [5, 7], windup: 0.45, arc: 120 * DEG, reach: 1.4 },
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
     * goes round it (2 rad/s at 4.5 m, 3 at 3 m), and alone it turns where it stands: its back is
     * the place to be, for one who keeps running to stay there.
     */
    'rovare.troll': {
      ...TWO_LEGGED,
      health: 280,
      swing: { interval: 3, damage: [30, 38], windup: 0.8, arc: 120 * DEG, reach: 2.6 },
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
    /** The dead who will not lie still: strong and slow; its day and night are `draug` below. */
    draug: {
      ...TWO_LEGGED,
      health: 260,
      regen: 0.05,
      swing: { interval: 3.4, damage: [34, 42], windup: 1, arc: 150 * DEG, reach: 2.4 },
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
      swing: { interval: 1.5, damage: [3, 5], windup: 0.4, arc: 120 * DEG, reach: 0.6 },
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
   * with that shape's gift (`SHAPE_GIFTS`), and rages in it (faster, striking more often, hurt more
   * easily, never fleeing). Then it is a person again, and spent for `spent.for` s.
   */
  rage: {
    below: 0.6,
    after: 10,
    rouse: 1.6,
    turn: 0.7,
    guard: 0.5,
    shape: SHAPE_RULE,
    speed: 1.25,
    haste: 1.5,
    taken: 1.5,
    spent: { for: 6, speed: 0.6, haste: 0.75, taken: 1.5 },
  },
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
