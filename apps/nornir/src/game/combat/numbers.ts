/**
 * The slice's combat numbers (P-048, section 5; D-707, D-708, D-716), in one table so they are
 * tuned in one place. SI throughout (Rule 1): seconds, meters, radians; health and vigor are
 * points. Every figure is a tuning value, chosen for feel and checked in play (WP-2.132).
 *
 * Points are the original's at level 30 (WP-2.203, D-1239): three times D-707's, health
 * and damage alike. The player's damage a second at full tilt is about 57: a sword's blow of 97 every
 * 3.5 s and a _Strike_ of 105 every 3.5 s, as fast as 10 vigor a second pays its 35. Against a wolf's
 * 195 health that is 3.4 s a wolf.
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
  },
  /**
   * The player's weapon, whichever it is: how fast it is, how hard and by which attribute it strikes
   * are the rules' (`../rules`; `playerSwing` makes the swing of it).
   */
  weapon: {
    /**
     * Its damage a second (points), as the rules' formula takes it. A människa with a sword does
     * 27.5 a second with it, three times D-707's 22 every 2.4 s, in blows of 97 every 3.53 s: the
     * formula's part for speed (1.048) and her quickness (0.98) make up the rest.
     */
    perSecond: 25.7,
    /** A blow lies within this share either side of its mean, uniformly: a fifth, the original's for one
     * fully trained. */
    spread: SPREAD,
    /** What is in the hands of one whose weapon nobody has named, and what empty hands count as. */
    plain: 'sword' as WeaponTypeId,
    /** The auto-attack's wind-up before the blow lands (s). */
    windup: 0.35,
  },
  /** The global cooldown every ability starts (s). */
  globalCooldown: 1.5,
  /** Vigor, the slice's one resource (D-707): never lost by keeping out of a fight. */
  vigor: { max: 100, regen: 10 },
  /**
   * The sprint (D-1580, D-1582), OpenDAoC's figures: so many times as fast on top of whatever else
   * hastens or hampers one. While one moves, no endurance comes back and `costs` a second go, so that a
   * full measure lasts 19 s. It needs `least` to begin, ends at `ends`, and after `rests` s of standing.
   */
  sprint: { speed: 1.3, costs: 5, least: 10, ends: 5, rests: 6 },
  /** A foe that has neither struck nor been struck for so long gives up its chase (s; D-1580). */
  chase: { quits: 25 },
  /** The player's body. */
  player: {
    health: 600,
    /** Health back each second out of combat, as a share of the most (2%). */
    regen: 0.02,
    /** The capsule's radius and height (m), for reach and the cone. */
    radius: 0.35,
    height: 1.8,
  },
  /** Seconds without damage dealt or taken before a fighter is out of combat and regenerates. */
  combatWindow: 6,
  /**
   * The three abilities (D-707). Each starts the global cooldown, but for a style that goes with the
   * swing (`Combat.styles`, WP-2.173): that one takes the swing's wind-up, and adds `base` for each
   * second of the swing (`styleDamage`, `../rules`) in place of a damage of its own. It costs
   * `vigorPerSecond` for each second of the swing too (`styleVigor`), so that no weapon and no haste
   * lacks the vigor for it that another has (D-1068).
   */
  abilities: {
    strike: {
      name: 'Strike',
      /** Vigor spent, at once. */
      vigor: 35,
      /**
       * With the swing: vigor for each second of the swing, as much as comes back in one, so that a
       * Strike on every swing is paid for with every weapon. 35 points for a människa's sword.
       */
      vigorPerSecond: 10,
      /** Its own cooldown (s): none beyond the global one. */
      cooldown: 0,
      /**
       * Its damage in seconds of the weapon's damage (`weaponSeconds`): 105 points with a plain
       * person's weapon, as D-707's 1.6 W, and no more with a slow one, whose blow is the heavier.
       */
      seconds: 4.1,
      windup: 0.3,
      /** With the swing: 138 points on a sword's 3.53 s, and 39 a second with every weapon (D-1069). */
      base: 39,
    },
    hamstring: {
      name: 'Hamstring cut',
      vigor: 25,
      /** With the swing: 25 points for a människa's sword. */
      vigorPerSecond: 7.1,
      cooldown: 0,
      /** No damage: the cut slows the target to this share of its speed... */
      damage: 0,
      slow: 0.5,
      /** ...for this long (s). */
      duration: 8,
      windup: 0.25,
      /** With the swing: the plain blow lands, and the cut adds nothing to it. */
      base: 0,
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
   * Whom a foe attacks: the one it is angriest at (WP-2.198). A point of damage is one of anger, and
   * a taunt that lands adds the original's 75. A heal angers whoever is angry at the one it heals
   * by this share of what it gives (OpenDAoC's figure).
   */
  anger: { taunt: 75, curse: 5, heal: 0.5 },
  /**
   * What one does for a friend (WP-2.198). The original gives no figure that we found for any of
   * these: they are ours. Reaches are between the two bodies (m).
   */
  care: {
    /** Its shield blocks for the friend by its own chance and this much more a rank. */
    guard: { reach: 3, rank: 0.05 },
    /** This share of the anger the friend draws is the protector's, by its rank. */
    protect: { reach: 20, shares: [0.05, 0.1, 0.15] },
    /** It takes one blow, and may do so again after so long (s). */
    intercept: { reach: 3, wait: 60 },
  },
  /** The styles of the lines, and what they do to a foe (WP-2.197). */
  styles: {
    /** From the front, and from behind: this far off a foe's facing at the most, and at the least (rad). */
    front: 45 * DEG,
    behind: 135 * DEG,
    /** A wound costs its points this often (s): ours, no source says it. */
    bleedEvery: 4,
    /** After a stun nothing stuns for this many times as long as it lasted: the original's. */
    stunAgain: 5,
  },
  /**
   * The charge, the boar's gift (WP-2.170, D-1070): a rush at one target, over in about a second.
   * Niklas named World of Warcraft's as the model: the range is that one's 8 to 25 yards. Its speed
   * is in none of the sources as a number, and ours, like all the rest here, is a tuning value.
   */
  charge: {
    /** Its speed (m/s): whoever runs goes 9. */
    speed: 25,
    /** The nearest and the farthest it may begin from its target, between the bodies (m). */
    range: [7, 23] as const,
    /** The arc its target has to be in as it begins (rad), centered on the facing. */
    arc: 90 * DEG,
    /**
     * It ends after this long (s) if it has not arrived, a guard and no more: 23 m behind one who
     * runs from it take 1.4.
     */
    most: 3,
    /** The body goes no farther than this between two looks at the ground and what stands on it (m). */
    stride: 0.2,
  },
  /**
   * The bärsärk's _Charge_ (WP-2.205, D-1207): a run that nothing holds or slows. Its length and
   * its waits by rank are the original's (patch 1.108), which calls its speed the third; ours is the
   * third of a skald's songs there (D-1274).
   */
  surge: {
    /** How long it lasts (s), and how many times as fast one runs. */
    lasts: 15,
    speed: 1.74,
    /** From one to the next, by rank (s). */
    waits: [900, 600, 300, 180, 90],
  },
  /**
   * Casting (WP-2.206; `casting.ts`). The 3 s, the half and that the chance goes by levels alone are
   * the original's; the 15 s are Niklas's; the other figures are ours (D-1275 to D-1278).
   */
  casting: {
    /** One stands still if it has not moved for so long (s); under `speed` m/s is no movement. */
    still: 0.1,
    speed: 0.5,
    interrupted: {
      /** The chance of a blow from one of the caster's level, and what a level more adds. */
      chance: 0.65,
      level: 0.05,
      /** No cast begins for so long (s), and one done to more than this share still ends. */
      waits: 3,
      half: 0.5,
    },
    /** How long a quick cast takes, from one to the next, and how long it stays ready for its spell (s). */
    quick: { lasts: 2, waits: 15, ready: 5 },
    /** Mana back each second, as a share of the most: in a fight, and out of one. */
    mana: { fighting: 0.005, resting: 0.02 },
    /** How far a chant goes to a friend, and a ward laid on one (m). */
    friends: 15,
  },
  /**
   * Sleep, root and stun (WP-2.222; `holds.ts`), by the original's rules: a person is immune for a
   * minute (s), a monster under so much of its health does not fall asleep, and a hold of less than
   * `least` s does not take, nor one more on a monster after so many `times` (D-1389).
   */
  holds: { immune: 60, awake: 0.75, least: 1, times: 3 },
  /** Breaking free: from one to the next (s), the original's first rank (D-1385). */
  free: { waits: 900 },
  /**
   * The training dummy (WP-2.126, D-813): three times the 70 health D-708 gave a wolf, so a kill measures
   * D-707's time-to-kill; it falls and rises again. A dummy marked `strikesBack` in the layout
   * hits back with a wolf's bite, so death, regeneration and _Second wind_ can be tried.
   */
  dummy: {
    health: 210,
    regen: 0.02,
    radius: 0.35,
    height: 1.8,
    /** Seconds from its fall until it stands again at full health. */
    rise: 5,
    /** The bite of D-708: every 1.8 s for 9 to 13, after a wind-up of 0.5 s. */
    swing: { interval: 1.8, damage: [27, 39] as const, windup: 0.5, arc: 360 * DEG },
  },
};

export type CombatNumbers = typeof COMBAT;
export type AbilityId = keyof CombatNumbers['abilities'];
/** What lands a blow: the auto-attack or an ability that needs a target. */
export type AttackId = 'auto' | 'strike' | 'hamstring' | 'spell';

/** An ability of melee that a weapon strikes with (D-1030), and that may go with the swing. */
export type StyleId = Exclude<AttackId, 'auto' | 'spell'>;

export const isStyle = (a: AbilityId): a is StyleId => a !== 'secondWind';

/**
 * When a style strikes: at once, beside the swing and on the global cooldown (D-054), or with the
 * next swing, chosen ahead (WP-2.173, D-1038). With `lines` the two stand aside for the styles of
 * the class's lines, which go with the swing (WP-2.197).
 */
export type StyleMode = 'atOnce' | 'swing' | 'lines';

export const ABILITY_IDS: readonly AbilityId[] = ['strike', 'hamstring', 'secondWind'];
