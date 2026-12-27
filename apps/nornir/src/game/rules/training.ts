/**
 * What training makes of a blow, a spell or a style's effect (WP-2.215; D-1282): the range it is drawn
 * from. Pure functions.
 */
import { RULES } from './numbers';

/** A straight line from point to point of a table, and level beyond its ends. */
export function along(
  points: readonly (readonly [at: number, value: number])[],
  x: number,
): number {
  const next = points.findIndex(([at]) => x < at);
  if (next === 0) return points[0][1];
  if (next < 0) return points[points.length - 1][1];
  const [[a, from], [b, to]] = [points[next - 1], points[next]];
  return from + ((x - a) / (b - a)) * (to - from);
}

const rows = RULES.training;
/** The mean of one trained as far as its level: the blow that the weapons' figures are for. */
const FULL = (rows[rows.length - 1].least + rows[rows.length - 1].most) / 2;

/**
 * The least and the most of a blow, against the mean of one who is fully trained, at a training that
 * is `share` of the level: 0.8 to 1.2 at 1, and 0.2 to 0.8 at 0.
 */
export const trainedRange = (share: number): readonly [least: number, most: number] => [
  along(
    rows.map((r) => [r.share, r.least] as const),
    share,
  ) / FULL,
  along(
    rows.map((r) => [r.share, r.most] as const),
    share,
  ) / FULL,
];

/** The spread of one who is fully trained, as a share of the blow either side of its mean: a fifth. */
export const SPREAD = trainedRange(1)[1] - 1;
