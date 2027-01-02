/**
 * The hour, the date and the weather where the hero stands, in a few words (P-084, WP-2.291c): the
 * engine's own facts (its calendar, its weather's report and its wind) and nothing of ours but the names
 * for how strong they are.
 */
import {
  daysPerYear,
  DEG,
  formatLocalDate,
  HOUR,
  localDayOfYear,
  localSolarTime,
  sunDirection,
} from '@nickelm/wanderglobe/core';
import type { OrbitParams, Vec3d, WorldCalendar, WorldTime } from '@nickelm/wanderglobe/core';
import type { WeatherReport, Wind } from '@nickelm/wanderglobe/weather';
import type { SkyView } from '../interface/view';
import { DUST_NAMED, DUST_STORM_NAMED, STORM_NAMED } from '../weatherLine';

/** From how much on it rains, and rains hard (mm/h), and how near one must see for fog (m). */
const RAIN = { least: 0.1, some: 1, hard: 6 };
const FOG = 1_000;
/** The names of the wind, each up to a speed (m/s). */
const WINDS: readonly (readonly [below: number, name: string])[] = [
  [1, 'calm'],
  [5, 'light wind'],
  [10, 'wind'],
  [17, 'strong wind'],
  [25, 'gale'],
  [Infinity, 'storm'],
];
const POINTS = [
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
];
/** Nearer to the equator than this there is no summer and no winter to name. */
const TROPICS = 15 * DEG;
const SEASONS = ['winter', 'spring', 'summer', 'autumn'] as const;

/** `Aug 16 06:00`, of the engine's `16 Aug 06:00` (D-1643). */
export const dateWords = (...at: Parameters<typeof formatLocalDate>): string =>
  formatLocalDate(...at).replace(/^(\d+) (\w+)/, '$2 $1');

/** The season at a latitude (rad), by months: the north's winter begins 31 days before the year does. */
export function seasonAt(
  lat: number,
  t: WorldTime,
  lon: number,
  orbit: OrbitParams,
  cal: WorldCalendar,
): (typeof SEASONS)[number] | null {
  if (Math.abs(lat) < TROPICS) return null;
  const share = localDayOfYear(t, lon, orbit, cal) / daysPerYear(orbit) + 31 / 365;
  return SEASONS[(Math.floor(4 * (share % 1)) + (lat < 0 ? 2 : 0)) % 4];
}

/** What is in the air, and its words. */
export function airOf(r: Readonly<WeatherReport>): Pick<SkyView, 'air' | 'words'> {
  const mm = r.precipitation * HOUR * 1000;
  if (r.storm >= STORM_NAMED) return { air: 'storm', words: 'Thunderstorm' };
  if (mm >= RAIN.least) {
    const [air, name] = r.snow > 0.5 ? (['snow', 'snow'] as const) : (['rain', 'rain'] as const);
    const how = mm >= RAIN.hard ? 'Heavy ' : mm >= RAIN.some ? '' : 'Light ';
    return { air, words: how ? how + name : name[0].toUpperCase() + name.slice(1) };
  }
  if (r.dust >= DUST_STORM_NAMED) return { air: 'dust', words: 'Dust storm' };
  if (r.dust >= DUST_NAMED) return { air: 'dust', words: 'Dust' };
  if (r.visibility < FOG) return { air: 'fog', words: 'Fog' };
  if (r.cloudCover >= 0.85) return { air: 'overcast', words: 'Overcast' };
  if (r.cloudCover >= 0.5) return { air: 'clouds', words: 'Cloudy' };
  if (r.cloudCover >= 0.15) return { air: 'clouds', words: 'Some clouds' };
  return { air: 'clear', words: 'Clear' };
}

export function windOf({ east, north }: Readonly<Wind>): SkyView['wind'] {
  const speed = Math.hypot(east, north);
  const words = WINDS.find(([below]) => speed < below)![1];
  if (words === 'calm') return { to: null, words, told: 'No wind to speak of' };
  const from = Math.round(Math.atan2(-east, -north) / (Math.PI / 4));
  const told = `${Math.round(speed)} m/s from the ${POINTS[(from + 8) % 8]}`;
  return { to: Math.atan2(east, north), words, told };
}

/** All of it at a direction from the planet's center. */
export function skyAt(
  dir: Readonly<Vec3d>,
  report: Readonly<WeatherReport>,
  wind: Readonly<Wind>,
  t: WorldTime,
  orbit: OrbitParams,
  cal: WorldCalendar,
): SkyView {
  const lat = Math.asin(Math.max(-1, Math.min(1, dir.y)));
  const lon = Math.atan2(dir.x, dir.z);
  const season = seasonAt(lat, t, lon, orbit, cal);
  const date = dateWords(t, lon, orbit, cal).replace(/ \d\d:\d\d$/, '');
  return {
    hour: (24 * localSolarTime(t, lon, orbit, cal)) / orbit.solarDay,
    date: season ? `${date}, ${season}` : date,
    night: sunDirection(t, orbit, cal).dot(dir) < 0,
    ...airOf(report),
    warmth: report.temperature,
    wind: windOf(wind),
  };
}
