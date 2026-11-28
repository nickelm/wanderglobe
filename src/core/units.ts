/**
 * Units. Wanderglobe uses SI throughout: meters, seconds, radians, kilograms.
 *
 * Convert at the boundary (UI input, data tables) using the constants below,
 * e.g. `shipSpeed = 8 * KNOT`, `range = 3 * KM`, `lat = 52 * DEG`.
 * Never store values in non-SI units.
 *
 * The aliases are documentation only; they do not brand the number type.
 */

export type Meters = number;
export type Seconds = number;
export type Radians = number;
export type Kilograms = number;
export type MetersPerSecond = number;

/**
 * World time: float64 seconds since the world's epoch. Float64 keeps sub-millisecond
 * resolution for roughly 280 years of game time, so it never needs rebasing.
 */
export type WorldTime = Seconds;

// Length
export const METER = 1;
export const KM = 1000;
export const NAUTICAL_MILE = 1852;
export const FOOT = 0.3048;

// Time
export const SECOND = 1;
export const MINUTE = 60;
export const HOUR = 3600;
export const DAY = 86_400;
/** A 365-day year (Earth-like default; the planet's own year is a planet parameter). */
export const YEAR = 365 * DAY;

// Angle
export const DEG = Math.PI / 180;

// Energy
export const JOULE = 1;
export const MJ = 1e6;

// Speed
export const KNOT = NAUTICAL_MILE / HOUR;
export const KMH = KM / HOUR;

/**
 * Default planet radius: a diameter of 1,000 km (decision log D-042). Worldgen takes the radius
 * as a parameter.
 */
export const PLANET_RADIUS: Meters = 500_000;

/**
 * The radius the landform tuning was made at (R₀). What the generator sets per unit sphere and
 * means as a landform's size (noise frequencies on directions, angles) is scaled by
 * R / R₀ (`landformScale`), so landforms keep their size on any radius (D-042, D-086).
 */
export const LANDFORM_RADIUS: Meters = 1_000_000;

/**
 * R / R₀ for the default planet: what is sized for continents, oceans and the climate in
 * meters is the 1,000 km planet's figure times this (lengths) or its square (areas), so it
 * shrinks with the planet (WP-1.6b). Constants set this way hold for the default radius.
 */
export const PLANET_SCALE = PLANET_RADIUS / LANDFORM_RADIUS;
/** PLANET_SCALE², for areas. */
export const PLANET_AREA_SCALE = PLANET_SCALE * PLANET_SCALE;

/** R / R₀: multiply a landform's unit-sphere frequency by it, divide an angle by it. */
export function landformScale(radius: Meters): number {
  return radius / LANDFORM_RADIUS;
}

/** Earth's mean radius. Reference for scaling Earth-like relief to the planet. */
export const EARTH_RADIUS: Meters = 6_371_000;
