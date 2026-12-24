/**
 * What the body of the player's people changes in the walk (P-051): the controller's numbers and
 * the chase camera's. Headless.
 *
 * The controls and the speeds are those of a man, and stay so for every people that goes at a
 * man's pace and fits where he fits. A people of its own size gets its own capsule, height and
 * water depth; one with a gait of its own (`People.gait.speed`) its own speeds.
 */
import type { ChaseRig } from '@nickelm/wanderglobe/render';
import { CHARACTER_TUNING } from '../../game/character/controller';
import type { CharacterTuning } from '../../game/character/controller';
import { bodyCapsule } from '../../game/character/appearance';
import type { Appearance } from '../../game/character/appearance';
import { capsuleInShape, eyesInShape, shapeById } from '../../game/character/shapes';
import type { FigureShape } from '../../game/character/shapes';
import { peopleById } from '../../game/character/peoples';

/** The stature that has the camera as it was made (m): a plain man's. */
export const STATURE = 1.75;
/** The camera's reference point over a man's feet (m): the head's center. */
const EYE = 1.62;

/** Men come in these statures (m); within them a body moves as a man's. */
const MEN = { from: 1.5, to: 2 };

export interface PlayerBody {
  /** Stature (m), and against a man's. */
  height: number;
  size: number;
  /** The head's center over the feet (m): what the chase camera turns about. */
  eye: number;
  tuning: CharacterTuning;
}

/** The capsule round the body that is drawn (m): a people's own girth, or the beast's in a shape. */
export function drawnCapsule(
  a: Appearance,
  shape: FigureShape | null = null,
): { radius: number; height: number } {
  const beast = shape && shapeById(shape.id);
  if (beast) return capsuleInShape(beast, a.height);
  const people = peopleById(a.people);
  return people ? bodyCapsule(a, people) : { radius: CHARACTER_TUNING.radius, height: a.height };
}

/**
 * Of a character, or of one in a shape: a beast is as tall as its bearer, goes at its pace, climbs
 * and wades as it does, and has eyes and a girth of its own (D-1029).
 */
export function playerBody(a: Appearance, shape: FigureShape | null = null): PlayerBody {
  const beast = shape && shapeById(shape.id);
  if (beast) {
    const person = playerBody(a);
    const { radius } = capsuleInShape(beast, a.height);
    const tuning = radius > person.tuning.radius ? { ...person.tuning, radius } : person.tuning;
    return { ...person, eye: eyesInShape(beast, a.height), tuning };
  }
  const people = peopleById(a.people);
  const { height } = a;
  const size = height / STATURE;
  const body = { height, size, eye: EYE * size };
  const pace = people?.gait.speed ?? 1;
  if (!people || (pace === 1 && height >= MEN.from && height <= MEN.to))
    return { ...body, tuning: CHARACTER_TUNING };
  const T = CHARACTER_TUNING;
  const capsule = bodyCapsule(a, people);
  // Who is slower for being heavy also gets going, stops and leaps like it.
  const heavy = size > 1.3 ? size : 1;
  return {
    ...body,
    tuning: {
      ...T,
      walk: T.walk * pace,
      run: T.run * pace,
      swim: T.swim * pace,
      accel: T.accel / heavy,
      jumpHeight: T.jumpHeight / Math.sqrt(heavy),
      stepHeight: T.stepHeight * Math.max(1, Math.min(1.6, size)),
      swimDepth: T.swimDepth * size,
      bodyHeight: capsule.height,
      // Nobody is put through a gap a man has to walk round.
      radius: Math.max(T.radius, capsule.radius),
    },
  };
}

/** How much lower than the rig the camera looks (m over a man): the feet come into the frame. */
const AIM_DOWN = 0.3;

/** A chase rig for a body: as far off and as high over it as the rig is over a man. */
export function rigFor(rig: Readonly<ChaseRig>, body: Readonly<PlayerBody>): ChaseRig {
  const k = body.size;
  return {
    ...rig,
    distance: rig.distance * k,
    height: rig.height * k,
    groundDistance: rig.groundDistance * k,
    groundHeight: rig.groundHeight * k,
    aimUp: (rig.aimUp - AIM_DOWN) * k,
    ...(rig.minDistance === undefined ? {} : { minDistance: rig.minDistance * Math.max(0.6, k) }),
  };
}
