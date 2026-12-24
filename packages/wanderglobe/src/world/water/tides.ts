/**
 * The tide's level: a stateless function of the world's time and the place, as the moon and the
 * calendar are. The moon raises two high waters a day, about 50 minutes later each day, and the
 * sun two of its own. They add up a day and a half after new and full moon (**spring tides**) and
 * work against each other a week later (**neap tides**).
 *
 * `tidalRange` (coast.ts) is the springs' range, so the level never leaves half of it either side
 * of 0, the mean level every height in the world is measured from.
 */
import * as exact from '../../core/exact';
import { subsolarLongitude, EARTH_ORBIT } from '../../core/calendar';
import type { OrbitParams, WorldCalendar } from '../../core/calendar';
import { moonDirection, SYNODIC_MONTH_DAYS } from '../../core/moon';
import type { WorldTime } from '../../core/units';
import { Vec3d } from '../../core/vec3d';

export const TIDE_TUNING = {
  /** The moon's share of the springs' range; the sun has the rest. */
  moon: 0.73,
  /** High water follows the moon's passage by this much (solar days). */
  lag: 0.055,
  /** Springs follow new and full moon by this much (solar days). */
  age: 1.5,
  /** The semidiurnal tide dies out at the poles, from this sine of the distance to them. */
  pole: 0.12,
};

/** The calendar of a world whose time starts at midnight on New Year's Day at longitude 0. */
const PLAIN_CALENDAR: WorldCalendar = { startDay: 0, startTimeOfDay: 0 };
const TAU = 2 * Math.PI;
const moon = new Vec3d();

/**
 * The tide at unit direction `d` as a share of half the range, −1 at the lowest spring low water
 * to 1 at the highest high water. One value serves a whole view: over 10 km it moves by 0.04 at most.
 */
export function tidePhase(
  d: Readonly<{ x: number; y: number; z: number }>,
  t: WorldTime,
  orbit: OrbitParams = EARTH_ORBIT,
  cal: WorldCalendar = PLAIN_CALENDAR,
): number {
  const s = TIDE_TUNING;
  const lon = exact.atan2(d.x, d.z);
  moonDirection(t, orbit, cal, moon);
  // Hour angles: how far each has passed the place's meridian (it turns east under them).
  const byMoon = lon - exact.atan2(moon.x, moon.z);
  const bySun = lon - subsolarLongitude(t, orbit, cal);
  const lag = 2 * TAU * s.lag;
  const age = (2 * TAU * s.age) / SYNODIC_MONTH_DAYS;
  const level =
    s.moon * exact.cos(2 * byMoon - lag) + (1 - s.moon) * exact.cos(2 * bySun - lag - age);
  return level * Math.min(1, exact.hypot(d.x, d.z) / s.pole);
}

/** The tide's level (m) over the mean sea at `d` and time `t`, within half the coast's range. */
export function tideLevel(
  coast: { tidalRange(d: Readonly<Vec3d>): number },
  d: Readonly<Vec3d>,
  t: WorldTime,
  orbit?: OrbitParams,
  cal?: WorldCalendar,
): number {
  return 0.5 * coast.tidalRange(d) * tidePhase(d, t, orbit, cal);
}

/**
 * The share of the tide that water standing at `level` m over the mean sea takes: all of it at the
 * sea's level, none of it above the springs' high water. It carries the tide up an estuary.
 */
export function tideShare(level: number, range: number): number {
  const high = Math.max(0.05, 0.5 * range);
  return level <= 0 ? 1 : Math.max(0, 1 - level / high);
}
