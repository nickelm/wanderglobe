/**
 * Calendar and sun ephemeris.
 *
 * The planet's orbit is circular, and the clock is mean solar time, with no
 * equation of time. That matches the climate stage's insolation model
 * (worldgen/climate.ts). Everything here is a stateless function of
 * `WorldTime`, so the world, the renderer and tests agree on where the sun is.
 *
 * Planet time counts seconds since midnight at longitude 0 on day 0 of a
 * year. A world calendar maps WorldTime 0 onto it.
 */
import * as exact from './exact';
import { latLonToDirection } from './coords';
import { DAY, DEG, HOUR, YEAR } from './units';
import type { WorldTime, Radians, Seconds } from './units';
import type { Vec3d } from './vec3d';

/** The planet parameters the calendar needs (a structural subset of PlanetParams). */
export interface OrbitParams {
  axialTilt: Radians;
  /** Mean solar day, noon to noon. */
  solarDay: Seconds;
  /** Orbital period. */
  year: Seconds;
}

/** Maps WorldTime 0 onto the calendar. An epoch, not a planet parameter. */
export interface WorldCalendar {
  /** Day of the year (0-based) at the epoch. */
  startDay: number;
  /** Time of day at longitude 0 at the epoch. */
  startTimeOfDay: Seconds;
}

/** Day of the year (0-based) of the northern vernal equinox, as on Earth (20 March). */
export const VERNAL_EQUINOX_DAY = 79;

const MONTHS = [
  ['Jan', 31],
  ['Feb', 28],
  ['Mar', 31],
  ['Apr', 30],
  ['May', 31],
  ['Jun', 30],
  ['Jul', 31],
  ['Aug', 31],
  ['Sep', 30],
  ['Oct', 31],
  ['Nov', 30],
  ['Dec', 31],
] as const;

const mod = (a: number, b: number) => ((a % b) + b) % b;

export function daysPerYear(orbit: OrbitParams): number {
  return orbit.year / orbit.solarDay;
}

/** Seconds since midnight at longitude 0 on day 0 of the epoch's year. */
export function planetTime(t: WorldTime, orbit: OrbitParams, cal: WorldCalendar): Seconds {
  return cal.startDay * orbit.solarDay + cal.startTimeOfDay + t;
}

/** Fractional day of the year (0 ≤ d < days per year), at longitude 0. */
export function dayOfYear(t: WorldTime, orbit: OrbitParams, cal: WorldCalendar): number {
  return mod(planetTime(t, orbit, cal), orbit.year) / orbit.solarDay;
}

/** Whole day of the year (0-based) in local solar time at a longitude. */
export function localDayOfYear(
  t: WorldTime,
  lon: Radians,
  orbit: OrbitParams,
  cal: WorldCalendar,
): number {
  const local = planetTime(t, orbit, cal) + (lon / (2 * Math.PI)) * orbit.solarDay;
  return Math.floor(mod(local, orbit.year) / orbit.solarDay);
}

/** Fraction of the year since the northern vernal equinox, in [0, 1). */
export function seasonPhase(t: WorldTime, orbit: OrbitParams, cal: WorldCalendar): number {
  return (
    mod(dayOfYear(t, orbit, cal) - VERNAL_EQUINOX_DAY, daysPerYear(orbit)) / daysPerYear(orbit)
  );
}

/** Local mean solar time at a longitude, seconds after midnight. */
export function localSolarTime(
  t: WorldTime,
  lon: Radians,
  orbit: OrbitParams,
  cal: WorldCalendar,
): Seconds {
  return mod(planetTime(t, orbit, cal) + (lon / (2 * Math.PI)) * orbit.solarDay, orbit.solarDay);
}

/** Solar declination: the latitude of the subsolar point. */
export function solarDeclination(t: WorldTime, orbit: OrbitParams, cal: WorldCalendar): Radians {
  return exact.asin(
    exact.sin(orbit.axialTilt) * exact.sin(2 * Math.PI * seasonPhase(t, orbit, cal)),
  );
}

/** Longitude of the subsolar point, where it is local noon, in (−π, π]. */
export function subsolarLongitude(t: WorldTime, orbit: OrbitParams, cal: WorldCalendar): Radians {
  const tod = mod(planetTime(t, orbit, cal), orbit.solarDay) / orbit.solarDay;
  const lon = 2 * Math.PI * (0.5 - tod);
  return lon <= -Math.PI ? lon + 2 * Math.PI : lon;
}

/** Unit vector from the planet center toward the sun, in the planet-fixed world frame. */
export function sunDirection(
  t: WorldTime,
  orbit: OrbitParams,
  cal: WorldCalendar,
  out?: Vec3d,
): Vec3d {
  return latLonToDirection(solarDeclination(t, orbit, cal), subsolarLongitude(t, orbit, cal), out);
}

/** What the time controls step by (WP-1.12). */
export type TimeStep = 'hour' | 'day' | 'month';

/** Days in a month for stepping: a twelfth of the year in whole days (30 on Earth's orbit). */
export function monthDays(orbit: OrbitParams): number {
  return Math.max(1, Math.round(daysPerYear(orbit) / 12));
}

/**
 * World time moved by `n` hours, days or months. An hour is a twenty-fourth of the solar
 * day; days and months are whole solar days, so the local time of day stays where it was.
 */
export function stepTime(t: WorldTime, step: TimeStep, n: number, orbit: OrbitParams): WorldTime {
  const span =
    step === 'hour'
      ? orbit.solarDay / 24
      : step === 'day'
        ? orbit.solarDay
        : monthDays(orbit) * orbit.solarDay;
  return t + n * span;
}

/**
 * The WorldTime at which the local solar time at `lon` is `timeOfDay` on the
 * same day as `t` (used by time-of-day controls).
 */
export function withLocalTime(
  t: WorldTime,
  lon: Radians,
  timeOfDay: Seconds,
  orbit: OrbitParams,
  cal: WorldCalendar,
): WorldTime {
  return (
    t +
    mod(timeOfDay - localSolarTime(t, lon, orbit, cal) + orbit.solarDay / 2, orbit.solarDay) -
    orbit.solarDay / 2
  );
}

/**
 * Default epoch: mid-August in the main continent's hemisphere (half a year later
 * if it lies south of the equator), at 06:00 local time there.
 */
export function defaultEpoch(
  mainContinent: Readonly<{ x: number; y: number; z: number }>,
  orbit: OrbitParams,
): WorldCalendar {
  const days = daysPerYear(orbit);
  const midAugust = (226 / 365) * days;
  const startDay = Math.floor(mainContinent.y >= 0 ? midAugust : mod(midAugust + days / 2, days));
  const lon = exact.atan2(mainContinent.x, mainContinent.z);
  const startTimeOfDay = mod(6 * HOUR - (lon / (2 * Math.PI)) * orbit.solarDay, orbit.solarDay);
  return { startDay, startTimeOfDay };
}

/**
 * "15 Aug 06:00" for a local time at `lon`, with Earth month names scaled to
 * the year's length. The date is the local date at that longitude.
 */
export function formatLocalDate(
  t: WorldTime,
  lon: Radians,
  orbit: OrbitParams,
  cal: WorldCalendar,
): string {
  const days = daysPerYear(orbit);
  const day = localDayOfYear(t, lon, orbit, cal);
  const tod = localSolarTime(t, lon, orbit, cal);
  let d = (day / days) * 365;
  let month: string = MONTHS[0][0];
  for (const [name, len] of MONTHS) {
    month = name;
    if (d < len) break;
    d -= len;
  }
  const hh = Math.floor(tod / HOUR);
  const mm = Math.floor((tod % HOUR) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${Math.floor(d) + 1} ${month} ${pad(hh)}:${pad(mm)}`;
}

/** Earth-like default orbit, for code without planet parameters (tests, tools). */
export const EARTH_ORBIT: OrbitParams = {
  axialTilt: 23.44 * DEG,
  solarDay: DAY,
  year: YEAR,
};
