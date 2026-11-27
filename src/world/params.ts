/** Planet parameters (docs/world-design.md, "Planet Parameters"). */
import type { WorldSeed } from '../core/rng';
import type { Meters, Radians, Seconds } from '../core/units';
import { DAY, DEG, EARTH_RADIUS, HOUR, LANDFORM_RADIUS, PLANET_RADIUS } from '../core/units';

/** Planet parameters (design doc, "Planet Parameters"). SI units. */
export interface PlanetParams {
  seed: WorldSeed;
  radius: Meters;
  plateCount: number;
  /** Sea level is set at this height percentile. */
  oceanFraction: number;
  erosionStrength: number;
  /** Kelvin offset applied to the temperature model (equal to °C offset). */
  temperatureOffset: number;
  moistureScale: number;
  /**
   * Multiplier from Earth-like reference elevations and depths to this planet's.
   * Default R₀ / R_Earth (0.157), the relief of a 1,000 km planet, kept when the radius
   * shrank to 500 km so that ranges and plateaus keep their height (D-042).
   * Does not affect the atmosphere.
   */
  reliefScale: number;
  /** Obliquity of the rotation axis; drives seasons. */
  axialTilt: Radians;
  /** Mean solar day (noon to noon). */
  solarDay: Seconds;
  /** Orbital period. */
  year: Seconds;
}

/**
 * Defaults. docs/world-design.md calls for a random seed by default. The app picks
 * one at the UI level (or reads ?seed=); this fixed value keeps tests and dev reloads stable.
 */
export const DEFAULT_PLANET_PARAMS: Readonly<PlanetParams> = {
  seed: 1983,
  radius: PLANET_RADIUS,
  plateCount: 14,
  oceanFraction: 0.7,
  erosionStrength: 1.0,
  temperatureOffset: 0,
  moistureScale: 1.0,
  reliefScale: LANDFORM_RADIUS / EARTH_RADIUS,
  axialTilt: 23.44 * DEG,
  solarDay: 24 * HOUR,
  year: 365 * DAY,
};

/**
 * The global grid's default cells per face edge: about 1.5 km cells on the default radius
 * (D-086). The app offers half and double.
 */
export const DEFAULT_GLOBAL_RESOLUTION = 512;
