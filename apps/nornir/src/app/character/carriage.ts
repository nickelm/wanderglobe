/**
 * From a character's record to what its animator takes (P-051): the body's proportions and the
 * people's carriage. Headless.
 */
import { createProportions } from '../../game/animation';
import type { Carriage, Proportions, Rig } from '../../game/animation';
import { defaultAppearance, statureOf, toBoneProportions } from '../../game/character/appearance';
import type { Appearance, BodyMeasures } from '../../game/character/appearance';
import { rigProportions } from '../../game/character/assembly';
import { BONE_ROLES } from '../../game/character/peoples';
import type { BoneScale, People } from '../../game/character/peoples';
import { addPosture, layPosture } from '../../game/character/posture';

/** The size of a character's body against the base body's, as a whole. */
export const sizeOf = (a: Pick<Appearance, 'height'>, measures: BodyMeasures): number => {
  const plain = Object.fromEntries(BONE_ROLES.map((r) => [r, PLAIN])) as Parameters<
    typeof statureOf
  >[0];
  return a.height / statureOf(plain, measures);
};
const PLAIN: BoneScale = { length: 1, thickness: 1 };

/**
 * An appearance's proportions on a rig. The size as a whole goes apart from the bones' own, so
 * that what the feet's solver takes for near grows with the body.
 */
export function bodyProportions(
  rig: Rig,
  a: Appearance,
  people: People,
  measures: BodyMeasures,
): Proportions {
  const scale = sizeOf(a, measures);
  const own = toBoneProportions(a, people, measures);
  for (const r of BONE_ROLES) {
    own[r].length /= scale;
    own[r].thickness /= scale;
  }
  return createProportions(rig, { scale, bones: rigProportions(own) });
}

/** The body of a people's plain member: what clips of its own are made on. */
export const bodyFor = (rig: Rig, people: People, measures: BodyMeasures): Proportions =>
  bodyProportions(rig, defaultAppearance(people), people, measures);

const ARMS = new Set(['clavicle', 'upperArm', 'lowerArm', 'hand']);

/** A people's posture for the animator, or null for one that stands as the clips do. */
export function carriageOf(rig: Rig, people: People): Carriage | null {
  const roles = Object.entries(people.posture);
  if (roles.length === 0) return null;
  const part = (arms: boolean) =>
    layPosture(rig, Object.fromEntries(roles.filter(([r]) => ARMS.has(r) === arms)));
  const [trunk, limbs] = [part(false), part(true)];
  return {
    lay(pose, body, arms) {
      addPosture(rig, trunk, pose, body);
      addPosture(rig, limbs, pose, arms);
    },
  };
}
