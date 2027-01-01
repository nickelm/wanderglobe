/**
 * The wolves' numbers (WP-2.127; P-048 section 6, D-708 as decided), in one table as `COMBAT`
 * is, so they are tuned in one place. SI throughout (Rule 1): meters, seconds, radians; health
 * is points. Every figure is a tuning value, chosen for feel and checked in play (WP-2.132).
 *
 * D-708's decision: packs of two to four, 70 health (65 since D-1065), a bite every 1.8 s for 9
 * to 13; aggro at 18 m by day and 26 m after sunset with line of sight; a howl brings the pack
 * within 25 m; a chase at 11 m/s within a leash of 150 m from the chase's start; flee under 20%
 * and back after 20 s if the pack still fights; a climb to 35°, a step of 0.25 m, no jump, no
 * swimming.
 * WP-2.203 has health and bites times three, the original's points, for a wolf of level 30; one of
 * another level has its share of them (`shareAt`, `../classes`).
 * The rest (the bite's reach and wind-up, the speeds off the chase, the slots, the held wolf's
 * standoff and the give-up) are this package's own, listed as open questions in its handover.
 */

const DEG = Math.PI / 180;

export const WOLVES = {
  /** The body against a varg's own: 1.9 m from nose to tail's tip, 0.96 m to the ears. */
  size: 1,
  /** A wolf's health (D-708, D-1065), and its health back each second out of combat (the player's 2%). */
  health: 195,
  regen: 0.02,
  /** The capsule the combat rules measure (m): a wolf's body, lower than a person's. */
  radius: 0.4,
  height: 0.9,
  /**
   * The bite (D-708: every 1.8 s, thrice 9 to 13), begun at a target in the front 120° within 1 m
   * between the bodies; it lands its wind-up later, wherever the target is by then (D-1066).
   */
  bite: {
    interval: 1.8,
    damage: [27, 39] as readonly [number, number],
    windup: 0.5,
    arc: 120 * DEG,
    reach: 1,
  },
  /** A pack: two to four wolves resting within `home` m of its den; a howl reaches `assist` m. */
  pack: { min: 2, max: 4, home: 30, assist: 25 },
  /** Aggro: a player within this far (m) in sight, by day and after sunset; read every `every` s. */
  aggro: { day: 18, night: 26, every: 0.2 },
  /** The first wolf to see the player stands and howls this long (s) before it runs. */
  howl: 1,
  /** Speeds (m/s). The chase (D-708) is faster than the player's run of 9 m/s and slower than its sprint (D-1584). */
  speed: {
    chase: 11,
    /** Sniffing about the den, and a roamer's walk. */
    sniff: 1.2,
    roam: 2.2,
    /** Home after a leash or a give-up, ignoring the player. */
    back: 6,
    flee: 9,
    /** Circling below a refuge. */
    circle: 3,
  },
  /** How fast the speed eases toward the wanted one (1/s), and the fastest turn (rad/s). */
  accel: 12,
  turnRate: 9,
  /** The body (D-708): a 35° climb, a 0.25 m step, no jump; no water deeper than `wade` m. */
  body: {
    climb: 35 * DEG,
    step: 0.25,
    stepDown: 0.3,
    probe: 0.6,
    footprint: 0.4,
    wade: 0.4,
  },
  /**
   * Spreading round the target: within `near` m the wolves leave the straight line for their
   * slots, evenly round the target, `gap` m beyond the bodies' surfaces, and hold within `hold`
   * m of the slot.
   */
  spread: { near: 6, gap: 0.45, hold: 0.35 },
  /** Fleeing: under this share of health, toward the den; back after `for` s if the pack fights. */
  flee: { below: 0.2, for: 20 },
  /** The leash (D-708): a wolf this far (m) from where its pack's chase began takes it home. */
  leash: 150,
  /**
   * Held below a refuge (no routing until WP-2.123): a chasing wolf that has not closed by
   * `progress` m for `after` s is held; it backs off to `standoff` m from its target and circles,
   * tries again every `retry` s or when its target moves `moved` m, and once the pack has been
   * held for `giveUp` s in all it goes home.
   */
  held: { after: 1.5, progress: 0.5, standoff: 5, retry: 4, moved: 2, giveUp: 20 },
  /**
   * Resting: a sniffer keeps within `sniffRadius` m of the den; pauses last `pause` s; a wolf
   * back home from a leash, a give-up or a flight looks for the player again after `calm` s.
   */
  rest: { sniffRadius: 6, pause: [2, 6] as readonly [number, number], arrive: 0.6, calm: 10 },
  /** From a death until the wolf leaves the fight and the scene (s): it topples and fades. */
  gone: 3,
  /** The rules' fixed step (s). */
  step: 1 / 60,
};

export type WolfNumbers = typeof WOLVES;

/**
 * The jättevarg's numbers (WP-2.161, P-054): the wolf made larger, one above a pack. A wolf's
 * table with its own body, bite and pace; what it does not name is the varg's. 660 health; a
 * bite every 2.4 s for 54 to 72 after a wind-up of 0.7 s, within 1.6 m between the bodies; a
 * chase at 10 m/s, 1 m/s slower than a varg and 1 m/s faster than the player's run; a body 1.8
 * times a varg's (3.4 m long, about 1.7 m to the ears) in a capsule of 0.7 by 1.5 m, with the
 * step, the footprint and the wade of its longer legs. It stands farther from its target than a
 * varg (`spread.gap`), so its head, not its chest, is at the target. Tuning values, to be
 * checked in play.
 */
export const JATTEVARG: WolfNumbers = {
  ...WOLVES,
  size: 1.8,
  health: 660,
  radius: 0.7,
  height: 1.5,
  bite: {
    interval: 2.4,
    damage: [54, 72],
    windup: 0.7,
    arc: 120 * DEG,
    reach: 1.6,
  },
  /** It howls for its pack, longer than a varg does. */
  howl: 1.6,
  speed: { ...WOLVES.speed, chase: 10 },
  body: {
    climb: 35 * DEG,
    step: 0.45,
    stepDown: 0.54,
    probe: 1.08,
    footprint: 0.7,
    wade: 0.7,
  },
  spread: { ...WOLVES.spread, gap: 1 },
};

/**
 * The leader's rules (WP-2.161): a pack's jättevarg holds back after its howl, circling
 * `standoff` m from the pack's target (it walks there at `pace` m/s from farther than `near` m
 * beyond), until a wolf of its pack falls, it is struck itself or `for` s have passed; when it
 * falls, the pack's living wolves run from their target for `rout` s and then go home.
 */
export const LEADER = {
  hold: { standoff: 7, for: 6, pace: 4, near: 3 },
  rout: 6,
};

export type LeaderNumbers = typeof LEADER;
