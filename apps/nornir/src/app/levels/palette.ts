/** The colors of the levels: green for the first morning, over yellow and red, to violet at fifty. */
import { LEVELS } from '../../game/director';

export type RGB = readonly [r: number, g: number, b: number];

const RAMP: readonly RGB[] = [
  [196, 226, 178],
  [142, 196, 134],
  [228, 208, 112],
  [226, 150, 84],
  [196, 86, 84],
  [112, 62, 124],
];

/** sRGB, 0 to 255. */
export function levelColor(level: number): RGB {
  const t = ((level - 1) / (LEVELS.top - 1)) * (RAMP.length - 1);
  const i = Math.max(0, Math.min(RAMP.length - 2, Math.floor(t)));
  const [a, b] = [RAMP[i]!, RAMP[i + 1]!];
  return [0, 1, 2].map((k) => a[k]! + (b[k]! - a[k]!) * (t - i)) as unknown as RGB;
}
