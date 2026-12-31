/**
 * Who the checks look at: every people's plain member, and each shape on those who may take it
 * (D-1029). A beast is as tall as its bearer, so it is looked at from the smallest kobold to the
 * largest troll; a row of a report says which, as `bear.troll`.
 */
import { defaultAppearance } from '../../src/game/character/appearance';
import type { Appearance } from '../../src/game/character/appearance';
import { peopleById, PEOPLES } from '../../src/game/character/peoples';
import type { People } from '../../src/game/character/peoples';
import { inShape, shapeBody, shapeById, SHAPES } from '../../src/game/character/shapes';
import type { FigureShape } from '../../src/game/character/shapes';

export interface CheckedBody {
  id: string;
  /** The body itself, a people's or a shape's, and its looks. */
  people: People;
  looks: Appearance;
  /** Whose hands hold what it holds, and whose pace it goes at: itself, or who is in the shape. */
  bearer: { people: People; looks: Appearance };
  shape: FigureShape | null;
}

/** A people's plain member, of the parts there are. */
export function plainBody(people: People, parts?: Parameters<typeof defaultAppearance>[1]) {
  const looks = defaultAppearance(people, parts);
  return { id: people.id, people, looks, bearer: { people, looks }, shape: null };
}

/** Someone in a shape, `height` m tall or as tall as is usual for its people. */
export function shapedBody(shape: string, people: string, height?: number): CheckedBody {
  const s = shapeById(shape)!;
  const p = peopleById(people)!;
  const looks = { ...defaultAppearance(p), ...(height === undefined ? {} : { height }) };
  return {
    id: `${shape}.${people}`,
    people: shapeBody(s),
    looks: inShape(s, undefined, looks),
    bearer: { people: p, looks },
    shape: { id: shape },
  };
}

/** The smallest kobold's, a människa's, a dvärg's, a frostalv's and the largest troll's. */
export const shapedBodies = (shape: string): CheckedBody[] => [
  shapedBody(shape, 'vatte', peopleById('vatte')!.height.min),
  shapedBody(shape, 'dvarg'),
  shapedBody(shape, 'human'),
  shapedBody(shape, 'alv'),
  shapedBody(shape, 'troll', peopleById('troll')!.height.max),
];

export const BODIES: readonly CheckedBody[] = [
  ...PEOPLES.map((p) => plainBody(p)),
  ...SHAPES.flatMap((s) => shapedBodies(s.id)),
];

/** What a report's row is of, by its id. */
export const bodyNamed = (id: string): CheckedBody => BODIES.find((b) => b.id === id)!;
