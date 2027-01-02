/**
 * The weather feed: the weather model runs here on the main thread
 * (world/weather/standalone.ts), a few milliseconds per frame, and is shown as
 * the preset the player chose.
 *
 * `update` works toward the frames around a world time and feeds the scene's
 * weather texture; it returns the view the scene reads the weather at the camera
 * from, or null while there is none. `finish` completes the work at once (a
 * walk starts now). `prepare` does the work ahead of time without showing it,
 * and `hide` clears the texture: the map shows no weather.
 *
 * A preset holds the air's temperature within its range (a snowfall below
 * −3 °C), while snow on the ground follows the climate and the season. So
 * that snow lies where it snows, `temperatureShift` gives how far the preset
 * moved the temperature at a place: the app adds it to the land's.
 */
import type { WorldTime } from '../../core/units';
import type { Vec3d } from '../../core/vec3d';
import type { WeatherTexture } from '../world/clouds/weatherTexture';
import type { WeatherView } from '../../world/weather/frame';
import type { WeatherConfig } from '../../world/weather/model';
import type { WeatherPreset } from '../../world/weather/presets';
import { StandaloneWeather } from '../../world/weather/standalone';

/** Real time a frame may spend on the weather model (ms). */
export const WEATHER_BUDGET_MS = 3;

export class WeatherFeed {
  private alone: StandaloneWeather | null = null;
  private current: WeatherView | null = null;
  /** The model's version the texture holds. */
  private uploaded = -1;
  private chosen: WeatherPreset;

  constructor(
    /** The scene's weather texture (`WorldScene.weather`). */
    private readonly texture: WeatherTexture,
    preset: WeatherPreset = 'fair',
  ) {
    this.chosen = preset;
  }

  /** The world's weather model, or null while there is no world. */
  setWorld(config: WeatherConfig | null): void {
    this.alone = config ? new StandaloneWeather(config, this.chosen) : null;
    this.current = null;
    this.uploaded = -1;
  }

  get preset(): WeatherPreset {
    return this.chosen;
  }

  /** The weather shown; `live` is the model's own. Applies with the next `update`. */
  set preset(preset: WeatherPreset) {
    this.chosen = preset;
    if (this.alone) this.alone.preset = preset;
  }

  /** The view last shown, or null before the first frames exist. */
  get view(): WeatherView | null {
    return this.current;
  }

  /** True if the frames around world time t exist. */
  ready(t: WorldTime): boolean {
    return this.alone?.ready(t) ?? false;
  }

  /**
   * Works toward the weather at world time t for about `budgetMs` without
   * showing it (ahead of a walk); true once it exists.
   */
  prepare(t: WorldTime, budgetMs = WEATHER_BUDGET_MS): boolean {
    return this.alone?.prepare(t, budgetMs) ?? false;
  }

  /** Shows no weather: clears the texture and forgets the view (back on the start screen). */
  hide(): void {
    if (this.current || this.uploaded !== -1) this.texture.fill(0);
    this.current = null;
    this.uploaded = -1;
  }

  /**
   * Works toward the weather at world time t for about `budgetMs`, shows it
   * once it exists and sets the texture's blend. Call once per frame.
   */
  update(t: WorldTime, budgetMs = WEATHER_BUDGET_MS): WeatherView | null {
    const alone = this.alone;
    if (!alone) return null;
    if (alone.prepare(t, budgetMs)) this.show(alone, t);
    if (this.current) this.texture.update(this.current, t);
    return this.current;
  }

  /** Completes the weather at world time t now, whatever it takes, and shows it. */
  finish(t: WorldTime): WeatherView | null {
    const alone = this.alone;
    if (!alone) return null;
    this.show(alone, t);
    this.texture.update(this.current!, t);
    return this.current;
  }

  /**
   * How far the preset moved the air temperature near the ground (°C) at a
   * direction from the planet center and a world time; 0 for the live weather.
   * Computes the frames around t if they do not exist yet.
   */
  temperatureShift(dir: Readonly<Vec3d>, t: WorldTime): number {
    const alone = this.alone;
    if (!alone || this.chosen === 'live') return 0;
    const shown = alone.view(t).report(dir, t).temperature;
    // The model's own temperature, from the same hours' live frames. The preset stays as it
    // is: switching it to live and back made the shown frames, the texture and the clouds'
    // shadows anew at every call.
    const live = alone.liveView(t).report(dir, t).temperature;
    this.show(alone, t);
    return shown - live;
  }

  private show(alone: StandaloneWeather, t: WorldTime): void {
    const view = alone.view(t);
    if (alone.version !== this.uploaded) {
      this.texture.setFrames(view);
      this.uploaded = alone.version;
    }
    this.current = view;
  }
}
