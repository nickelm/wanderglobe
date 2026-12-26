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
  /**
   * At low tide a channel keeps at least this share of its depth: the river still runs in it. The
   * drawn water holds the same one (`SURFACE_LOOK.kept`).
   */
  kept: 0.35,
};
/** The highest tide anywhere (m): half the widest range `Coast` gives. */
export const HIGHEST_TIDE = 4.5;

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

/**
 * The tide of one moment, for a reader that asks at many places: the two waves' sum about the
 * axis, `phase` at `d` being `tidePhase` without a sine per place.
 */
export class TideWave {
  private t = NaN;
  private a = 0;
  private b = 0;

  constructor(
    private readonly orbit: OrbitParams = EARTH_ORBIT,
    private readonly cal: WorldCalendar = PLAIN_CALENDAR,
  ) {}

  /** `tidePhase(d, t)`, to rounding. */
  phase(d: Readonly<{ x: number; y: number; z: number }>, t: WorldTime): number {
    const s = TIDE_TUNING;
    if (t !== this.t) {
      this.t = t;
      moonDirection(t, this.orbit, this.cal, moon);
      const lag = 2 * TAU * s.lag;
      const byMoon = 2 * exact.atan2(moon.x, moon.z) + lag;
      const bySun =
        2 * subsolarLongitude(t, this.orbit, this.cal) +
        lag +
        (2 * TAU * s.age) / SYNODIC_MONTH_DAYS;
      this.a = s.moon * exact.cos(byMoon) + (1 - s.moon) * exact.cos(bySun);
      this.b = s.moon * exact.sin(byMoon) + (1 - s.moon) * exact.sin(bySun);
    }
    const h2 = d.x * d.x + d.z * d.z;
    if (h2 < 1e-24) return 0;
    // The cosine and the sine of twice the longitude.
    const level = (this.a * (d.z * d.z - d.x * d.x) + this.b * 2 * d.x * d.z) / h2;
    return level * Math.min(1, Math.sqrt(h2) / s.pole);
  }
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

/**
 * How far the tide (`phase`, a share of half the range) moves water that stands at `level` m over
 * the mean sea, `depth` m deep (m). `open` is how much of the shore is the sea's own (0 to 1): along
 * a channel, 0, the ebb leaves `TIDE_TUNING.kept` of the depth. The drawn water moves by the same
 * rule (`sheetMaterial.ts`).
 */
export function tideMove(
  level: number,
  depth: number,
  range: number,
  phase: number,
  open: number,
): number {
  const moved = 0.5 * range * tideShare(level, range) * phase;
  if (moved >= 0) return moved;
  const running = Math.max(moved, Math.max(0, depth) * (TIDE_TUNING.kept - 1));
  return running + (moved - running) * open;
}
