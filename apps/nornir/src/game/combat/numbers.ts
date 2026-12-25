/**
 * The slice's combat numbers (P-048, section 5; D-707, D-708, D-716), in one table so they are
 * tuned in one place. SI throughout (Rule 1): seconds, meters, radians; health and vigor are
 * points. Every figure is a tuning value, chosen for feel and checked in play (WP-2.132).
 *
 * The player's damage a second at full tilt is about 19 (D-707): a sword's blow of 32 every 3.5 s
 * (9.2 a second, as the 22 every 2.4 s of before WP-2.172) and a _Strike_ of 35 every 3.5 s, as
 * fast as 10 vigor a second pays its 35 (10 a second). Against a wolf's 70 health that is 3.7 s a
 * wolf.
 */
import { SPREAD } from '../rules';
import type { WeaponTypeId } from '../rules';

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
  /**
   * The player's weapon, whichever it is: how fast it is, how hard and by which attribute it strikes
   * are the rules' (`../rules`; `playerSwing` makes the swing of it).
   */
  weapon: {
    /**
     * Its damage a second (points), as the rules' formula takes it. A människa with a sword does
     * 9.17 a second with it, W = 22 every 2.4 s as D-707 has it, in blows of 32 every 3.53 s: the
     * formula's part for speed (1.048) and her quickness (0.98) make up the rest.
     */
    perSecond: 8.57,
    /** A blow lies within this share either side of its mean, uniformly: a sixth, the original's. */
    spread: SPREAD,
    /** What is in the hands of one whose weapon nobody has named, and what empty hands count as. */
    plain: 'sword' as WeaponTypeId,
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
      /**
       * Its damage in seconds of the weapon's damage (`weaponSeconds`): 35 points with a plain
       * person's weapon, as D-707's 1.6 W, and no more with a slow one, whose blow is the heavier.
       */
      seconds: 4.1,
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
