/**
 * The bågskytt's shots (WP-2.214; P-066, part E), which are cast as spells are: standing still, over
 * a time that dexterity shortens, and lost to a blow. There is one of each, which grows with the bow
 * line's rank. Times, reaches, vigor and points are the maker's Hunter page's
 * (`tests/shots.test.ts`); every other shot there does its share of the plain one's points.
 *
 * - **Shot.** The plain one, for no vigor.
 * - **Long shot.** A fifth farther, for three fifths of the points.
 * - **Power shot.** Half as much again, over a longer draw that no dexterity shortens. It breaks a
 *   ward and goes through it.
 * - **Close shot.** The quickest, a fifth harder, at half the reach.
 *
 * A shot is a blow of the bow with these points on top, as a style is of a sword (ours): so armor
 * lightens it, a shield stops it and a curse on dexterity weakens it.
 */
import { attributeFactor, trainedRange } from '../rules';
import type { WeaponTypeId } from '../rules';
import { build } from './build';
import type { Build } from './build';
import { ranksAt, trainingWith } from './guard';
import type { ClassId } from './sheets';
import { CASTING, dexterityFactor } from './spells';
import type { ShotId, Spell } from './spells';

interface ShotRule {
  name: string;
  /** From which rank of the bow line it is there. */
  from: number;
  cast: number;
  /** Its share of the plain shot's points. */
  share: number;
  /** How many times as far as `CASTING.range` it goes. */
  farther: number;
  vigor: number;
  /** Its draw is as long for everyone. */
  steady?: true;
  breaksWard?: true;
}

/** The plain shot's points: so much, and so much more a rank. */
export const SHOT_POINTS = [3, 3.2] as const;

export const SHOTS: Readonly<Record<ShotId, ShotRule>> = {
  shot: { name: 'Shot', from: 1, cast: 5, share: 1, farther: 1.4, vigor: 0 },
  closeShot: { name: 'Close shot', from: 4, cast: 4, share: 1.2, farther: 2 / 3, vigor: 8 },
  powerShot: {
    name: 'Power shot',
    from: 3,
    cast: 6,
    share: 1.5,
    farther: 1.4,
    vigor: 8,
    steady: true,
    breaksWard: true,
  },
  longShot: { name: 'Long shot', from: 2, cast: 5, share: 0.6, farther: 5 / 3, vigor: 8 },
};
/** Whether a spell's id is a shot's. */
export const isShot = (id: string): id is ShotId => Object.hasOwn(SHOTS, id);
export const SHOT_IDS = Object.keys(SHOTS) as ShotId[];

const ARCHERS: readonly ClassId[] = ['archer'];

/** The shots one of a class has by its bow line's rank, with a bow in its hands and not without. */
export function shotsOf(of: Build, weapons: readonly WeaponTypeId[]): Spell[] {
  if (!ARCHERS.includes(of.class) || weapons[0] !== 'bow') return [];
  const rank = ranksAt(of).bow ?? 0;
  const { dexterity } = build(of).attributes;
  const [least, most] = trainedRange(trainingWith(of, weapons));
  return SHOT_IDS.filter((id) => SHOTS[id].from <= rank).map((id) => {
    const { name, cast, share, farther, vigor, steady, breaksWard } = SHOTS[id];
    const points = share * (SHOT_POINTS[0] + SHOT_POINTS[1] * rank) * attributeFactor(dexterity);
    return {
      id,
      name,
      cast: steady ? cast : cast * dexterityFactor(dexterity),
      range: CASTING.range * farther,
      damage: [points * least, points * most],
      mana: 0,
      vigor,
      shot: { points, ...(breaksWard ? { breaksWard } : {}) },
    };
  });
}
