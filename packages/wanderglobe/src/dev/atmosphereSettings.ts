/**
 * The atmosphere's settings between the debug panel and the scene:
 * post-processing, volumetric quality, particles, lightning, shadows, snow
 * sparkle, the painted light, haze and the weather's sound.
 *
 * `readAtmosphere` takes the panel's starting values from the scene, so the
 * tuned defaults live in the code that uses them and nowhere else.
 * `applyAtmosphere` writes the panel's values back, together with the
 * performance governor's level (render/common/qualityGovernor.ts): while the
 * automatic quality is on, each of the governor's steps down takes one thing
 * away, soft things first (`governed`):
 *
 *   1. the volumetric quality one level under the panel's choice,
 *   2. half the particles.
 *
 * The objects' shadow map stays on at every tier (D-672, superseding D-361's step).
 *
 * A change of volumetric quality, bloom or grading makes the pipeline build
 * new shader variants, so `applyAtmosphere` then asks the particles and the
 * lightning to draw once empty (`warm`): the compile lands on that frame and
 * not on the first drop or bolt.
 */
import type { WorldScene } from '../render/world/worldScene';
import type { VolumetricQuality } from '../render/world/clouds/volumetrics';
import type { WeatherPreset } from '../world/weather/presets';
import { GROUND_PROFILE } from '../profiles/ground';

/**
 * Atmosphere folder: post-processing, volumetric clouds and air, the weather shown,
 * particles, lightning, shadows, snow sparkle, haze and sound. The starting values come
 * from the scene (`readAtmosphere`).
 */
export interface AtmosphereGuiParams {
  /** Draw through the post-processing pipeline; off draws directly, without volumetrics or particles. */
  post: boolean;
  bloom: boolean;
  /** Occlusion near the eye (WP-2.258), at the profile's range; a phone's profile has none. */
  occlusion: boolean;
  /** Time-of-day color grade. */
  grade: boolean;
  grain: boolean;
  /**
   * Hold the frame rate by lowering the volumetric quality, then the particles
   * (render/common/qualityGovernor.ts). Choosing a quality or a density by hand turns it off.
   */
  autoQuality: boolean;
  /** Volumetric quality: march steps, light samples and resolution. */
  quality: 'low' | 'medium' | 'high';
  /** Raymarched clouds; fog, dust, haze and rain veils. */
  volumetricClouds: boolean;
  volumetricAir: boolean;
  /** High cirrus amount 0..1. */
  cirrus: number;
  /** The weather shown: `live` is the model's own, the others presets of it. */
  weather: WeatherPreset;
  /** Rain, snow and dust particles near the camera, and how many (1 = as tuned). */
  particles: boolean;
  particleDensity: number;
  lightning: boolean;
  /** Mountain shadows, and their penumbra relative to the sun's disk. */
  shadows: boolean;
  shadowSoftness: number;
  /** The objects' shadow map within about 120 m (WP-2.78). */
  objectShadows: boolean;
  /** Glints on sunlit snow (0 = none). */
  sparkle: number;
  /** The painted light (WP-2.51): the soft ramp and the shadow tint; off is pure Lambert. */
  paintedLight: boolean;
  /** Clear-air haze in front of nearby ground (1 = all of the in-scattered light). */
  haze: number;
  /** Master volume 0..1 of rain, wind and thunder; mute. */
  volume: number;
  mute: boolean;
  /** What the automatic quality has set (read-only). */
  status: string;
}

/** The weather audio's volume and mute, as the panel shows them. */
export interface SoundSettings {
  volume: number;
  muted: boolean;
}

/** The volumetric quality levels, cheapest first. */
export const QUALITY_ORDER: readonly VolumetricQuality[] = ['low', 'medium', 'high'];
/** Steps the governor can take down (see the file comment): the ground profile's order (WP-2.138). */
export const GOVERNOR_STEPS = GROUND_PROFILE.budgets.governor.length;
/** Share of the particles left by the governor's second step. */
export const GOVERNED_DENSITY = 0.5;

/** The panel's starting values, as the scene and the audio have them. */
export function readAtmosphere(
  scene: WorldScene,
  audio: Readonly<SoundSettings>,
  weather: WeatherPreset,
): AtmosphereGuiParams {
  const pipeline = scene.pipeline;
  return {
    post: scene.postEnabled && pipeline !== null,
    bloom: pipeline?.bloom ?? false,
    occlusion: pipeline?.occlusion.on ?? false,
    grade: pipeline?.grading ?? false,
    grain: pipeline?.grain ?? false,
    autoQuality: true,
    quality: scene.volumetrics.quality,
    volumetricClouds: scene.volumetrics.cloudsEnabled,
    volumetricAir: scene.volumetrics.airEnabled,
    cirrus: scene.volumetrics.cirrus.value,
    weather,
    particles: scene.precipitation?.enabled ?? false,
    particleDensity: scene.precipitation?.density ?? 1,
    lightning: scene.lightning.enabled,
    shadows: scene.shadows.enabled,
    shadowSoftness: scene.shadows.softness.value,
    objectShadows: scene.objectShadows.enabled,
    sparkle: scene.terrain.land.sparkle.value,
    paintedLight: scene.lighting.painted.value > 0.5,
    haze: scene.lighting.atmosphere.haze.value,
    volume: audio.volume,
    mute: audio.muted,
    status: '—',
  };
}

/**
 * The volumetric quality and the particle density in effect: the panel's
 * choices, lowered by the governor's level while the automatic quality is on.
 */
export function governed(
  p: Pick<AtmosphereGuiParams, 'autoQuality' | 'quality' | 'particleDensity'>,
  level: number,
): { quality: VolumetricQuality; density: number } {
  if (!p.autoQuality || level <= 0) return { quality: p.quality, density: p.particleDensity };
  // The steps taken, in the profile's order: the volumetrics one level down, the particles halved.
  const taken = GROUND_PROFILE.budgets.governor.slice(0, level);
  const index = Math.max(
    0,
    QUALITY_ORDER.indexOf(p.quality) - (taken.includes('volumetrics') ? 1 : 0),
  );
  return {
    quality: QUALITY_ORDER[index]!,
    density: taken.includes('particles') ? p.particleDensity * GOVERNED_DENSITY : p.particleDensity,
  };
}

/** One line on what the automatic quality has set. */
export function governorStatus(
  p: Pick<AtmosphereGuiParams, 'autoQuality' | 'quality' | 'particleDensity'>,
  level: number,
): string {
  if (!p.autoQuality) return 'manual';
  const g = governed(p, level);
  if (level <= 0) return `full (${g.quality})`;
  const particles = GROUND_PROFILE.budgets.governor.slice(0, level).includes('particles');
  return `step ${level}: volumetrics ${g.quality}${particles ? `, particles ×${GOVERNED_DENSITY}` : ''}`;
}

/**
 * Writes the panel's values into the scene and the audio, with the governor's
 * level. Returns true if the pipeline has new shader variants to compile (the
 * particles and the lightning were asked to warm up).
 */
export function applyAtmosphere(
  p: Readonly<AtmosphereGuiParams>,
  scene: WorldScene,
  audio: SoundSettings,
  level: number,
): boolean {
  const pipeline = scene.pipeline;
  const variant = () =>
    `${scene.postEnabled}/${pipeline?.bloom}/${pipeline?.occlusion.on}/${pipeline?.grading}/${scene.volumetrics.quality}`;
  const before = variant();
  scene.postEnabled = p.post;
  if (pipeline) {
    pipeline.bloom = p.bloom;
    // Switched on where the profile has none, it reaches as far as on the ground.
    if (p.occlusion !== pipeline.occlusion.on)
      pipeline.occlusion.range = p.occlusion
        ? scene.profile.budgets.occlusionRange || GROUND_PROFILE.budgets.occlusionRange
        : 0;
    pipeline.grading = p.grade;
    pipeline.grain = p.grain;
  }
  const g = governed(p, level);
  scene.volumetrics.quality = g.quality;
  scene.volumetrics.cloudsEnabled = p.volumetricClouds;
  scene.volumetrics.airEnabled = p.volumetricAir;
  scene.volumetrics.cirrus.value = p.cirrus;
  if (scene.precipitation) {
    scene.precipitation.enabled = p.particles;
    scene.precipitation.density = g.density;
  }
  scene.lightning.enabled = p.lightning;
  scene.shadows.enabled = p.shadows;
  scene.shadows.softness.value = p.shadowSoftness;
  // The objects' shadows at every tier of the governor (D-672, superseding D-361): about
  // 1 ms on the G14, less than the volumetrics' step.
  scene.objectShadows.enabled = p.objectShadows;
  scene.terrain.land.sparkle.value = p.sparkle;
  scene.lighting.painted.value = p.paintedLight ? 1 : 0;
  scene.lighting.atmosphere.haze.value = p.haze;
  audio.volume = p.volume;
  audio.muted = p.mute;
  const changed = variant() !== before;
  if (changed) {
    scene.precipitation?.warm();
    scene.lightning.warm();
  }
  return changed;
}
