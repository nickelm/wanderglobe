/**
 * The slice's combat numbers (P-048, section 5; D-707, D-708, D-716), in one table so they are
 * tuned in one place. SI throughout (Rule 1): seconds, meters, radians; health and vigor are
 * points. Every figure is a tuning value, chosen for feel and checked in play (WP-2.132).
 *
 * The player's damage per second at full tilt is about 0.87 W (W = `weapon.damage`, D-707): an
 * auto-attack of W every 2.4 s (0.42 W/s) and a _Strike_ of 1.6 W every 3.5 s, as fast as 10
 * vigor a second pays its 35 (0.46 W/s). Against a wolf's 70 health that is 3.7 s a wolf.
 */

const DEG = Math.PI / 180;

export const COMBAT = {
  /** Tab targeting: hostiles in a cone ahead, nearest first; a target out of sight is dropped. */
  targeting: {
    /** The cone's full width (rad), centered on the facing. */
    cone: 90 * DEG,
    /** The farthest Tab reaches, between the bodies' surfaces (m). */
    range: 40,
    /** A target out of sight this long is dropped (s). */
    lostAfter: 5,
  },
  /** Melee: the target in the front half and within reach. */
  melee: {
    /** The arc an attack needs the target in (rad), centered on the facing: the front 180°. */
    arc: 180 * DEG,
    /** Reach between the bodies' surfaces (m). */
    reach: 3.5,
    /**
     * At the impact, after the wind-up, a target that has moved more than this beyond reach
     * has stepped out of the blow and the attack misses (m): the hook for D-716's telegraphs.
     */
    slack: 1,
  },
  /** The player's weapon (D-707: W = 22). */
  weapon: {
    /** Weapon damage W, the mean of a roll. */
    damage: 22,
    /** A roll lies within this share either side of the mean, uniformly. */
    spread: 0.1,
    /** The auto-attack's interval (s). */
    swing: 2.4,
    /** The auto-attack's wind-up before the blow lands (s), D-716. */
    windup: 0.35,
  },
  /** The global cooldown every ability starts (s). */
  globalCooldown: 1.5,
  /** Vigor, the slice's one resource (D-707): never lost by keeping out of a fight. */
  vigor: { max: 100, regen: 10 },
  /** The player's body. */
  player: {
    health: 200,
    /** Health back each second out of combat, as a share of the most (2%). */
    regen: 0.02,
    /** The capsule's radius and height (m), for reach and the cone. */
    radius: 0.35,
    height: 1.8,
  },
  /** Seconds without damage dealt or taken before a fighter is out of combat and regenerates. */
  combatWindow: 6,
  /** The three abilities (D-707). Each starts the global cooldown. */
  abilities: {
    strike: {
      name: 'Strike',
      /** Vigor spent. */
      vigor: 35,
      /** Its own cooldown (s): none beyond the global one. */
      cooldown: 0,
      /** Damage as a multiple of a weapon roll: weapon damage plus 60%. */
      damage: 1.6,
      windup: 0.3,
    },
    hamstring: {
      name: 'Hamstring cut',
      vigor: 25,
      cooldown: 0,
      /** No damage: the cut slows the target to this share of its speed... */
      damage: 0,
      slow: 0.5,
      /** ...for this long (s). */
      duration: 8,
      windup: 0.25,
    },
    secondWind: {
      name: 'Second wind',
      vigor: 0,
      cooldown: 45,
      /** Health back as a share of the most, over `duration` s in ticks of `tick` s. */
      heal: 0.3,
      duration: 6,
      tick: 1,
    },
  },
  /**
   * The training dummy (WP-2.126, D-813): a wolf's 70 health (D-708), so a kill measures
   * D-707's time-to-kill; it falls and rises again. A dummy marked `strikesBack` in the layout
   * hits back with a wolf's bite, so death, regeneration and _Second wind_ can be tried.
   */
  dummy: {
    health: 70,
    regen: 0.02,
    radius: 0.35,
    height: 1.8,
    /** Seconds from its fall until it stands again at full health. */
    rise: 5,
    /** The bite of D-708: every 1.8 s for 9 to 13, after a telegraphed wind-up (D-716). */
    swing: { interval: 1.8, damage: [9, 13] as const, windup: 0.5, arc: 360 * DEG },
  },
};

export type CombatNumbers = typeof COMBAT;
export type AbilityId = keyof CombatNumbers['abilities'];
/** What lands a blow: the auto-attack or an ability that needs a target. */
export type AttackId = 'auto' | 'strike' | 'hamstring';

export const ABILITY_IDS: readonly AbilityId[] = ['strike', 'hamstring', 'secondWind'];
