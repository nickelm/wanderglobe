/**
 * `@nickelm/wanderglobe/weather`: the weather (WP-2.136, P-049 Section 1): the presets a game's
 * record keeps (`WeatherPreset`, D-805) with their names and table, the model's grid and its
 * frames (the report at a place, the wind), the standalone model that runs without a world's
 * scene, the climate the model reads and the world's mean ground, and the weather's sound. The
 * feed that runs the model beside the world view is a render module, on `/render`.
 */
export {
  applyPreset,
  GALE,
  presetDescription,
  presetFrame,
  PRESET_LABELS,
  PRESET_TABLE,
  presetName,
  WEATHER_PRESETS,
} from '../world/weather/presets';
export type { PresetSpec, WeatherPreset } from '../world/weather/presets';
export { faceDirection, WEATHER_RESOLUTION, WeatherGrid } from '../world/weather/grid';
export {
  Channel,
  dustVisibility,
  newFrameData,
  WeatherView,
  WIND_LEVELS,
} from '../world/weather/frame';
export type { WeatherFrame, WeatherReport, Wind } from '../world/weather/frame';
export { StandaloneWeather } from '../world/weather/standalone';
export { buildWeatherClimate, meanGround } from '../world/weather/climate';
export type { ClimateSource, WeatherClimate } from '../world/weather/climate';
export { WeatherAudio } from '../audio/weatherAudio';
export type { WeatherAudioOptions } from '../audio/weatherAudio';
