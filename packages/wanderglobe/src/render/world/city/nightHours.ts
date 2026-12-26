/**
 * What the hour does to a settlement's light: people go to bed. Windows are lit by the
 * settlement's level times `windowsAwake`, so homes go dark one after another through the evening
 * and a few stay lit through the small hours; a house whose rule is `late` (the inn, the gate)
 * keeps more of its own. Lanterns burn from dusk to dawn whatever the hour.
 */
import type { Vec3d } from '../../../core/vec3d';

/** The share of the lit windows that burn at the darkest hours, and when it falls and rises (h). */
export const NIGHT_HOURS = { least: 0.08, bed: [20.5, 24.5], rise: [4.5, 7] } as const;

interface Direction {
  readonly x: number;
  readonly z: number;
}

/** 0 by day to 1 at night at `place`: `nightFactor` (roadShading.ts) on the processor. */
export function nightShare(
  place: Readonly<Vec3d>,
  sun: Direction & { readonly y: number },
): number {
  const up = (place.x * sun.x + place.y * sun.y + place.z * sun.z) / Math.max(1, place.length());
  return Math.min(1, Math.max(0, (0.03 - up) / 0.15));
}

/** The local solar hour, 0..24 with noon at 12, at `place` under `sun`, both from the center. */
export function solarHour(place: Direction, sun: Direction): number {
  const east = Math.atan2(place.x, place.z) - Math.atan2(sun.x, sun.z);
  const h = 12 + (east * 12) / Math.PI;
  return ((h % 24) + 24) % 24;
}

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The share of the windows lit after dark that still burn at solar hour `hour`. */
export function windowsAwake(hour: number): number {
  const { least, bed, rise } = NIGHT_HOURS;
  // The night runs from noon to noon, so that midnight is no edge.
  const h = hour < 12 ? hour + 24 : hour;
  const asleep = smooth(bed[0], bed[1], h) * (1 - smooth(rise[0] + 24, rise[1] + 24, h));
  return 1 - (1 - least) * asleep;
}
