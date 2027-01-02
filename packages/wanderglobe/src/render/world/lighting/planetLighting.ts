/**
 * Planet lighting: the uniforms every lit planet material shares
 * (sun direction, camera eye) and the TSL shading function that turns an
 * albedo and a normal into radiance. Materials compute their own lighting
 * instead of using three's scene lights, because sunlight and sky light depend
 * on where the point sits relative to the terminator and, with the
 * atmosphere, on the air between it and the sun.
 *
 * Twilight and night. The display's exposure is fixed, but an
 * eye or a camera opens up as the light goes: `update` raises the sun's
 * illuminance by `twilightGain` as the sun sinks (up to about 4.6 stops at
 * −18°), which carries the sky, the sky light and aerial perspective through
 * a long dusk without touching lamps or the night's own light. By night the
 * moon lights the ground: a dim, cool directional term through the air's
 * transmittance, scaled by the moon's phase, with its own sky light; a floor
 * of starlight keeps a moonless night from going black. The night's light
 * falls on a surface's albedo with most of its color taken out
 * (`NIGHT_DESATURATION`), as an eye sees by night: moonlit sand reads
 * blue-gray, not brown.
 *
 * Sky light and the sun's height. By day the sky's light on
 * surfaces is below the consistent amount (`skyLight`), which keeps shadows
 * deep under a high sun. A low sun lights little of the ground directly, and
 * a fill that small would leave most of the picture near black under a
 * bright sky, so `update` raises it by `lowSunFill` as the sun sinks
 * (`skyFillGain`), to the consistent amount: shadows stay cool and deep, and
 * readable. It ends with the twilight; the night has its own light.
 * The sky's own colors are graded up at the same hours
 * (`skyVibrance`, atmosphere.ts `vibrance`).
 *
 * The ground under a low sun. A low sun lights level ground
 * weakly, and what a mountain shades has the sky's light alone: exposed for
 * the sky, fields fall near display black and forest onto it. A photographer
 * holds the sky back with a graduated filter; `update` does the same and
 * exposes the light on surfaces (sun and sky alike, so shadows keep their
 * depth) up to three quarters of a stop above the sky's (`surfaceExposure`). The air in front
 * of a surface is not raised, so far terrain still fades into the sky drawn.
 *
 * The painted ramp (WP-2.51, P-037, D-286). The sun's light on a surface
 * is not max(N·L, 0) but a wrapped Lambert with an eased terminator,
 * R = ease((N·L + w) / (1 + w), s) (`paintedRamp`): the light reaches w past the
 * terminator, and the turn from lit to unlit is softened over a band s of N·L
 * round it. A face toward the sun still takes all of it. On the shadow side,
 * by 1 − R times the terrain's shadow, the sky's light leans toward a cool
 * shadow tint (`shadowTint`) by the material class's share (`shadow`), its
 * luminance kept. Each lit material names its class (`RAMP`, P-037's table);
 * the ground's is the default. `painted` 0 restores today's light exactly
 * (pure Lambert, no tint), for comparison (`?light=lambert`, `LIGHT=lambert`,
 * `TRY=lambert` or `OFF=ramp` in the benchmarks).
 *
 * Positions: meshes are drawn camera-relative, so a fragment's
 * `positionWorld` is relative to the camera. The planet-centered position is
 * `positionWorld + eye`, in float32. Its error is about 0.1 m at R = 1,000 km,
 * which is plenty for lighting.
 */
import { Vector3 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import { clamp, dot, float, max, mix, normalize, select, smoothstep, vec3 } from 'three/tsl';
import { moonlightFraction } from '../../../core/moon';
import { DEG, KM, PLANET_RADIUS, PLANET_SCALE } from '../../../core/units';
import type { Vec3d } from '../../../core/vec3d';
import { AtmosphereNodes } from '../atmosphere/atmosphere';
import { earthLikeAtmosphere, LUMA } from '../atmosphere/model';
import { MOON_TINT } from '../atmosphere/skyView';
import { srgbToLinear } from '../../common/palette';
import type { CarriedLight } from './carriedLight';
import { sceneUniform } from '../../common/sceneUniforms';

export type Vec3Node = Node<'vec3'>;

/** Light at one point, shared by the layers a material shades there (see `PlanetLighting.at`). */
export interface LightAt {
  /** Planet-centered position. */
  p: Vec3Node;
  /** Unit radial direction. */
  up: Vec3Node;
  /** Sunlight after the atmosphere, the clouds and the terrain's shadow, at the surfaces' exposure. */
  sunlight: Vec3Node;
  /** Sky irradiance on a surface facing straight up, at the surfaces' exposure. */
  sky: Vec3Node;
  /** The share of `sky` that lamps, fires and flashes give, which no shadow tints. */
  local?: Vec3Node;
  /** Moonlight after the atmosphere (zero by day). */
  moonlight: Vec3Node;
  /** The moonlit sky's irradiance on a surface facing straight up (zero by day). */
  moonSky: Vec3Node;
  /**
   * The terrain's shadow times the objects' (WP-2.78), 1 in full sun: the painted ramp's shadow
   * side reads it.
   */
  terrainLit: Node<'float'>;
  /**
   * What the shadow side's tint reads in place of `terrainLit` where it is given: the terrain's
   * shadow times only half of the objects' (`OBJECT_TINT`), so an object's shadow leans the sky's
   * light a little toward the tint, and a pale surface in it (a birch's bark) does not turn blue.
   */
  tintLit?: Node<'float'>;
  /** The carried light at the point (`CarriedLight.reach`), where the scene has one. */
  carried?: Node<'vec4'>;
}

/** The share of the objects' shadow that leans the sky's light toward the shadow tint (D-360). */
export const OBJECT_TINT = 0.5;

/**
 * The painted ramp's parameters for one material class (P-037's table): `wrap` (w), how far
 * the sun's light reaches past the terminator, as a share of N·L; `soft` (s), the band of N·L
 * over which the terminator is eased; `shadow`, the share of the shadow tint in the sky's
 * light on the shadow side. Numbers are baked into the shader; nodes vary per pixel.
 */
export interface RampClass {
  wrap: number | Node<'float'>;
  soft: number | Node<'float'>;
  shadow: number | Node<'float'>;
  /**
   * The class's own shadow tint, linear RGB at a luminance of 1 (`tintOfLuminanceOne`); the
   * ground's `SHADOW_TINT` where it is not set. The terrain blends a class's tint in by the
   * same share that blends the ramp's numbers.
   */
  tint?: readonly number[] | Node<'vec3'>;
  /**
   * The class's own tint on the sun's direct light, linear RGB at a luminance of 1, taken by
   * the ramp's value: the lit side's lean, where a class wants one. Not set keeps the sun's
   * own color.
   */
  sunTint?: readonly number[] | Node<'vec3'>;
  /**
   * How much more of the sun's direct light the class's lit faces take, 1 keeping the light
   * as it is. The snow's lit faces run brighter than level ground's share of it (T-003).
   */
  sunGain?: number | Node<'float'>;
}

/**
 * The material classes of P-037's table that WP-2.51 lights (D-335). `ground` is the default:
 * meadow, farmland, dirt and roads, grass, and the built kit (buildings, walls, bridges,
 * portals) share it. `lambert` is today's light, for surfaces that keep their own (the forest's
 * crowns, shell and impostors until WP-2.54, the water's body).
 */
export const RAMP = {
  ground: { wrap: 0.1, soft: 0.15, shadow: 0.5 },
  rock: { wrap: 0.05, soft: 0.1, shadow: 0.6 },
  // The snow and ice class carries the two-tone its concepts paint (T-003): the shadow side
  // leans blue-violet, and the faces that lean toward the sun take a rose-gold tint on a
  // stronger share of the sun's light, both blended in by the snow's share over the ground's.
  snow: {
    wrap: 0.2,
    soft: 0.25,
    shadow: 0.9,
    tint: tintOfLuminanceOne('#615FD9'),
    sunTint: tintOfLuminanceOne('#D9A886'),
    sunGain: 2.0,
  },
  boulder: { wrap: 0.05, soft: 0.12, shadow: 0.6 },
  bush: { wrap: 0.5, soft: 0.4, shadow: 0.6 },
  figure: { wrap: 0, soft: 0.08, shadow: 0.4 },
  smoke: { wrap: 0.5, soft: 0.4, shadow: 0.5 },
  lambert: { wrap: 0, soft: 0, shadow: 0 },
} as const satisfies Record<string, RampClass>;

/**
 * The shadow side's tint until the color script (WP-2.57) sets one per zone: a muted cool
 * green (sRGB), the hue the concept paint-overs give the shadow side (T-001, the art loop,
 * 2026-12-16; was P-037's example script's muted blue, D-336).
 */
export const SHADOW_TINT = '#4E7A62';

const asFloat = (x: number | Node<'float'>): Node<'float'> =>
  (typeof x === 'number' ? float(x) : x) as Node<'float'>;

const asVec3 = (x: readonly number[] | Node<'vec3'>): Node<'vec3'> =>
  (Array.isArray(x) ? vec3(x[0]!, x[1]!, x[2]!) : x) as Node<'vec3'>;

/**
 * The painted ramp on N·L: R = ease((N·L + w) / (1 + w), s), where the ease is the identity
 * above s/2, zero below −s/2, and the parabola that joins them smoothly in between
 * ((t + s/2)² / 2s, continuous with its slope at both ends). With w = s = 0 it is max(N·L, 0).
 */
export function paintedRamp(
  nDotL: Node<'float'>,
  wrap: Node<'float'>,
  soft: Node<'float'>,
): Node<'float'> {
  const t = nDotL.add(wrap).div(wrap.add(1));
  const half = soft.mul(0.5);
  const u = clamp(t.add(half), float(0), soft);
  return select(t.greaterThanEqual(half), t, u.mul(u).div(max(soft.mul(2), 1e-6))) as Node<'float'>;
}

/** The CPU twin of `paintedRamp`. */
export function paintedRampCpu(nDotL: number, wrap: number, soft: number): number {
  const t = (nDotL + wrap) / (1 + wrap);
  if (t >= soft / 2) return t;
  const u = Math.min(soft, Math.max(0, t + soft / 2));
  return (u * u) / Math.max(2 * soft, 1e-6);
}

/** An sRGB hex color as linear RGB scaled to a luminance of 1, the shadow tint's form. */
export function tintOfLuminanceOne(hex: string): [number, number, number] {
  const v = parseInt(hex.replace('#', ''), 16);
  const c = [(v >> 16) & 255, (v >> 8) & 255, v & 255].map((x) => srgbToLinear(x / 255));
  const y = c[0]! * LUMA[0] + c[1]! * LUMA[1] + c[2]! * LUMA[2];
  return [c[0]! / y, c[1]! / y, c[2]! / y];
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Stops by which the light is raised at the end of twilight. */
export const TWILIGHT_STOPS = 4.6;

/** Altitudes (m) over which the exposure hands over to the view from orbit; they follow the planet. */
const ORBIT_LIGHT: [number, number] = [60 * KM * PLANET_SCALE, 200 * KM * PLANET_SCALE];

/**
 * The factor on the sun's illuminance at a sun elevation (rad) at the camera:
 * 1 from 8° up, about 2 at the horizon, 6 at −6°, 16 at −12° and 24 from −18°
 * down, as an eye or a camera opens up through dusk. Above the atmosphere
 * (`altitude`, m) it returns to 1: from orbit the day side sets the exposure.
 */
export function twilightGain(sunElevation: number, altitude = 0): number {
  const stops = TWILIGHT_STOPS * smooth(8 * DEG, -18 * DEG, sunElevation);
  return 2 ** (stops * (1 - smooth(ORBIT_LIGHT[0], ORBIT_LIGHT[1], altitude)));
}

/** How far the night's own light (moon, stars) has taken over, 0..1, at a sun elevation (rad). */
export function nightness(sunElevation: number): number {
  return smooth(-2 * DEG, -18 * DEG, sunElevation);
}

/**
 * The factor on the sky's light on surfaces at a sun elevation (rad): 1 with
 * the sun 30° up or higher, `lowSunFill` from 6° down through twilight, and
 * 0 from 18° down, where the sun's light has left the sky and the night's
 * own light stands alone.
 */
export function skyFillGain(sunElevation: number, lowSunFill = LOW_SUN_FILL): number {
  return (
    (1 + (lowSunFill - 1) * smooth(30 * DEG, 6 * DEG, sunElevation)) *
    (1 - smooth(-14 * DEG, -18 * DEG, sunElevation))
  );
}

/**
 * Saturation of the sky's light at a sun elevation (rad), for the
 * atmosphere's `vibrance`: 1 by day (from 12° up), `peak` from 3° up to 8°
 * down (golden hour, sunset and the blue hour), and 1 again by night (from
 * 16° down).
 */
export function skyVibrance(sunElevation: number, peak = SUNSET_VIBRANCE): number {
  return (
    1 +
    (peak - 1) *
      smooth(12 * DEG, 3 * DEG, sunElevation) *
      (1 - smooth(-8 * DEG, -16 * DEG, sunElevation))
  );
}

/**
 * The factor on the light that falls on surfaces, over the sky's exposure, at
 * a sun elevation (rad): 1 with the sun 16° up or higher, `peak` from 4° down
 * to 4° under the horizon, and 1 again from 12° under it, where the twilight
 * gain has taken over. Above the atmosphere (`altitude`, m) it returns to 1.
 */
export function surfaceExposure(
  sunElevation: number,
  peak = LOW_SUN_EXPOSURE,
  altitude = 0,
): number {
  return (
    1 +
    (peak - 1) *
      smooth(16 * DEG, 4 * DEG, sunElevation) *
      (1 - smooth(-4 * DEG, -12 * DEG, sunElevation)) *
      (1 - smooth(ORBIT_LIGHT[0], ORBIT_LIGHT[1], altitude))
  );
}

/**
 * The sky's light on surfaces under a low sun, as a multiple of `skyLight`:
 * with the default `skyLight` of 2 it comes to π, the amount consistent with
 * the sky drawn.
 */
export const LOW_SUN_FILL = Math.PI / 2;
/**
 * The exposure of lit surfaces over the sky's under a low sun (`surfaceExposure`): three
 * quarters of a stop.
 */
export const LOW_SUN_EXPOSURE = 1.7;
/** Saturation of the sky's light around sunset (`skyVibrance`). */
export const SUNSET_VIBRANCE = 1.9;
/**
 * The sky's saturation at every elevation, times the sunset curve (`skyVibrance`): 1
 * leaves the computed sky. The art loop's first tuning iteration (T-001) softened the
 * painted grassland's morning sky to 0.7.
 */
export const SKY_VIBRANCE = 0.7;
/** How far a surface's color fades to its luminance under the night's light, 0..1. */
export const NIGHT_DESATURATION = 0.75;

/** The tint of the light under a closed cloud deck: a slightly cool gray. */
export const OVERCAST_TINT = [0.96, 0.99, 1.05] as const;
/**
 * The light under cloud over the clear sky's, by luminance: under a thin
 * closed deck (overcast 0.4 and less) and under the deepest storm (overcast 1).
 * A deck scatters the sun's light down as well as the sky's, so thin overcast
 * is brighter than a clear sky's shade; under a storm little arrives.
 */
export const OVERCAST_GAIN: readonly [number, number] = [2.3, 0.35];

/**
 * The sky's light on a surface under cloud. `overcast` is how closed and deep
 * the cloud above is, 0..1 (CloudLayer.overcast): the light loses its blue
 * (fully from 0.3 up, a closed deck of any depth) and is scaled by
 * `OVERCAST_GAIN`. No texture read.
 */
export function overcastSky(sky: Vec3Node, overcast: Node<'float'>): Vec3Node {
  const gray = vec3(...OVERCAST_TINT).mul(dot(sky, vec3(...LUMA)));
  const gain = mix(OVERCAST_GAIN[0], OVERCAST_GAIN[1], clamp(overcast.sub(0.4).div(0.6), 0, 1));
  return mix(sky, gray.mul(gain), clamp(overcast.div(0.3), 0, 1)) as Vec3Node;
}

export class PlanetLighting {
  /** Unit vector toward the sun, world frame. */
  readonly sunDirection = sceneUniform(new Vector3(1, 0, 0));
  /** Camera eye, planet-centered world frame (float32). */
  readonly eye = sceneUniform(new Vector3());
  /**
   * Sunlight on a surface facing the sun, in display units (before exposure):
   * `daylight` times the twilight gain, set by `update`.
   */
  readonly sunIlluminance = sceneUniform(1.4);
  /** Sunlight on a surface facing the sun by day, in display units. */
  daylight = 1.4;
  /** Raise the light through twilight (`twilightGain`); off keeps `daylight` at every hour. */
  twilightAdaptation = true;
  /**
   * Multiplies the atmosphere's sky light on surfaces. 1 is the sky's
   * irradiance with multiple scattering, taken as the surface's radiance
   * without the factor π of the display units (atmosphere.ts), so π is the
   * amount consistent with the sky drawn. 2 kept shadows deeper than that
   * (ground a mountain or a cloud shades is about 4 stops under ground facing
   * a low sun, and blue) without crushing them: at 1, shaded fields and
   * forest at sunset fell to display black under a bright sky. The art loop's
   * tuning of T-001 lifted the fill to 2.5, then 2.6, toward the painted
   * grassland's lighter shadows.
   */
  readonly skyLight = sceneUniform(2.6);
  /**
   * The sky's light under a low sun, as a multiple of `skyLight` (`skyFillGain`):
   * with `skyLight` 2 it reaches the consistent amount, π.
   */
  lowSunFill = LOW_SUN_FILL;
  /** `skyLight` times `skyFillGain` at the camera: what surfaces are shaded with. Set by `update`. */
  readonly skyFill = sceneUniform(2);
  /**
   * The exposure of the light on surfaces over the sky's under a low sun (`surfaceExposure`);
   * 1 exposes the ground as the sky.
   */
  lowSunExposure = LOW_SUN_EXPOSURE;
  /** `surfaceExposure` at the camera: multiplies the sun's and the sky's light in `at`. Set by `update`. */
  readonly surfaceGain = sceneUniform(1);
  /** Saturation of the sky's light around sunset (`skyVibrance`); 1 leaves the sky as computed. */
  sunsetVibrance = SUNSET_VIBRANCE;
  /**
   * How much brighter the sky is toward the sun, as it lights surfaces: its light on a surface
   * is scaled by 1 + skyLean × (the normal's horizontal part along the sun's azimuth, times
   * the cosine of the sun's elevation), so by 1 ± skyLean at most (a wall under a setting
   * sun). 0 lights every slope by the sky it sees alone.
   */
  readonly skyLean = sceneUniform(0.5);
  /**
   * Starlight and airglow on the night side: under it snow is faintly visible and
   * other ground stays a silhouette, darker than the sky above the horizon. Dark enough
   * that a moonless night needs a night vision system (it was 0.02).
   */
  readonly nightLight = sceneUniform(0.008);
  /** Unit vector toward the moon, world frame. */
  readonly moonDirection = sceneUniform(new Vector3(0, -1, 0));
  /**
   * Moonlight on a surface facing the moon, in display units: `fullMoon` by
   * the moon's phase, faded in through dusk and out with the moon far below
   * the horizon. 0 by day, which skips the moon's terms in every shader.
   */
  readonly moonIlluminance = sceneUniform(0);
  /**
   * The full moon's light on a surface facing it at night, in display units: a 23rd of
   * daylight, as for an eye adapted to the night. Under the tone curve ground lit by less
   * than about 0.05 is display black, so a full moon shows the land dimly and a part moon
   * hardly at all: a night vision system is needed (it was 0.12).
   */
  fullMoon = 0.06;
  /**
   * Lightning (weather/lightning.ts): the light of the discharge under way on a surface under
   * it, in display units, and where it is, planet-centered (m). Zero between flashes.
   */
  readonly flashLight = sceneUniform(new Vector3());
  readonly flashPosition = sceneUniform(new Vector3());
  /** Distance at which the flash's light has fallen to half (m). */
  readonly flashReach = sceneUniform(8 * KM);
  /** The sun's elevation at the camera (rad) and how far night has fallen there (0..1), as of `update`. */
  sunElevation = Math.PI / 2;
  night = 0;
  /**
   * The painted ramp on (1, the default) or today's light (0: pure Lambert, no shadow tint),
   * for comparison (WP-2.51). A uniform: switching it needs no new shaders.
   */
  readonly painted = sceneUniform(1);
  /** The shadow side's tint, linear RGB at a luminance of 1 (`setShadowTint`). */
  readonly shadowTint = sceneUniform(new Vector3(...tintOfLuminanceOne(SHADOW_TINT)));
  /**
   * The color script's scale on every class's shadow share (P-037's `shadowDepth`); 1 until the
   * script (WP-2.57) sets it per zone (D-336).
   */
  readonly shadowDepth = sceneUniform(1);
  /** The air: transmittance LUT, sky and scattering. */
  readonly atmosphere: AtmosphereNodes;
  /**
   * Optional fraction of sunlight that reaches a planet-centered point past
   * the clouds (1 = clear). Set by the cloud layer before materials are built.
   */
  sunVisibility: ((p: Vec3Node) => Node<'float'>) | null = null;
  /**
   * Optional fraction of sunlight that reaches a planet-centered point past
   * the terrain (lighting/terrainShadow.ts). Set before materials are built.
   */
  terrainShadow: ((p: Vec3Node) => Node<'float'>) | null = null;
  /**
   * Optional fraction of sunlight that reaches a camera-relative point past the objects near
   * the camera: trees, buildings, props, the cover and the walker (lighting/objectShadow.ts,
   * WP-2.78). It multiplies the terrain's shadow in `at`, so the painted ramp's shadow side and
   * tint follow it. Set before materials are built.
   */
  objectShadow:
    | ((
        relative: Vec3Node,
        normal?: Vec3Node,
        receive?: Node<'float'>,
        own?: Node<'float'>,
        steady?: Node<'float'>,
      ) => Node<'float'>)
    | null = null;
  /**
   * Optional measure of how closed and deep the cloud over a planet-centered
   * point is, 0..1 (CloudLayer.overcast): the sky's light on surfaces turns
   * gray and dim by it (`overcastSky`). Set before materials are built.
   */
  overcast: ((p: Vec3Node) => Node<'float'>) | null = null;
  /**
   * Optional light from local sources at a camera-relative point, taken like sky light:
   * the explosions' flash lights (effects/flashLights.ts). Set before
   * materials are built.
   */
  localLight: ((relative: Vec3Node) => Vec3Node) | null = null;
  /** Optional light a game carries (carriedLight.ts), by each face's normal. Set likewise. */
  carried: CarriedLight | null = null;

  constructor(readonly radius = PLANET_RADIUS) {
    this.atmosphere = new AtmosphereNodes(
      earthLikeAtmosphere(radius),
      { sunDirection: this.sunDirection, sunIlluminance: this.sunIlluminance, eye: this.eye },
      { moonDirection: this.moonDirection, moonIlluminance: this.moonIlluminance },
    );
  }

  /**
   * Sets the camera and the lights for a frame. `moon` is the unit vector
   * toward the moon (core/moon.ts); without it the moon stays where it was.
   */
  update(eye: Readonly<Vec3d>, sun: Readonly<Vec3d>, moon?: Readonly<Vec3d>): void {
    this.eye.value.set(eye.x, eye.y, eye.z);
    this.sunDirection.value.set(sun.x, sun.y, sun.z).normalize();
    if (moon) this.moonDirection.value.set(moon.x, moon.y, moon.z).normalize();
    const distance = Math.hypot(eye.x, eye.y, eye.z) || 1;
    const up = this.eye.value;
    const sunElevation = Math.asin(
      Math.min(1, Math.max(-1, this.sunDirection.value.dot(up) / distance)),
    );
    const moonElevation = Math.asin(
      Math.min(1, Math.max(-1, this.moonDirection.value.dot(up) / distance)),
    );
    // A camera that is not at the planet (a model viewer at the origin) gets plain daylight.
    const atPlanet = distance > 0.5 * this.radius;
    this.sunElevation = atPlanet ? sunElevation : Math.PI / 2;
    this.night = nightness(this.sunElevation);
    this.sunIlluminance.value =
      this.daylight *
      (this.twilightAdaptation ? twilightGain(this.sunElevation, distance - this.radius) : 1);
    this.skyFill.value = this.skyLight.value * skyFillGain(this.sunElevation, this.lowSunFill);
    this.surfaceGain.value = surfaceExposure(
      this.sunElevation,
      this.lowSunExposure,
      distance - this.radius,
    );
    this.atmosphere.vibrance.value =
      SKY_VIBRANCE * skyVibrance(this.sunElevation, this.sunsetVibrance);
    // The ground in view reaches some 11° around the planet from 20 km up: the moon lights
    // parts of it while it is still below the camera's horizon.
    this.moonIlluminance.value =
      this.fullMoon *
      moonlightFraction(this.sunDirection.value, this.moonDirection.value) *
      this.night *
      smooth(-14 * DEG, -10 * DEG, moonElevation);
  }

  /** Sets the shadow side's tint from an sRGB hex color (its hue; the luminance is the sky's). */
  setShadowTint(hex: string): void {
    this.shadowTint.value.set(...tintOfLuminanceOne(hex));
  }

  /**
   * Sunlight at a planet-centered point: illuminance × atmosphere transmittance × clouds ×
   * terrain shadow. `terrainLit` is the terrain's shadow there if the caller has it already.
   */
  sunlightAt(p: Vec3Node, terrainLit?: Node<'float'>): Vec3Node {
    let t = this.atmosphere.sunTransmittance(p, true).mul(this.sunIlluminance);
    if (this.sunVisibility) t = t.mul(this.sunVisibility(p));
    if (terrainLit) t = t.mul(terrainLit);
    else if (this.terrainShadow) t = t.mul(this.terrainShadow(p));
    return t as Vec3Node;
  }

  /** The painted ramp on N·L for a material class (`paintedRamp`), with `painted` applied. */
  ramp(nDotL: Node<'float'>, ramp: RampClass = RAMP.ground): Node<'float'> {
    return paintedRamp(
      nDotL,
      asFloat(ramp.wrap).mul(this.painted),
      asFloat(ramp.soft).mul(this.painted),
    );
  }

  /**
   * The sky's light on the shadow side: `sky` leaned toward the shadow tint, its luminance
   * kept, by the class's share × `shadowDepth` × (1 − the ramp × the terrain's shadow).
   * `lit` is the ramp's value at the surface (`ramp`). The light of lamps and fires in it keeps its
   * own color: the tint is the blue sky's, and by night it turned lamplit snow violet.
   */
  shadowSky(
    sky: Vec3Node,
    lit: Node<'float'>,
    at: LightAt,
    ramp: RampClass = RAMP.ground,
  ): Vec3Node {
    const share = asFloat(ramp.shadow)
      .mul(this.painted)
      .mul(this.shadowDepth)
      .mul(float(1).sub(clamp(lit, 0, 1).mul(at.tintLit ?? at.terrainLit)));
    // A class with a tint of its own leans there (the snow's blue-violet, T-003); the rest
    // take the shadow tint above.
    const tint = ramp.tint === undefined ? this.shadowTint : asVec3(ramp.tint);
    const own = at.local;
    const blue = tint.mul(dot(own ? sky.sub(own) : sky, vec3(...LUMA)));
    const tinted = own ? blue.add(own) : blue;
    return mix(sky, tinted, clamp(share, 0, 1)) as Vec3Node;
  }

  /**
   * Moonlight at a planet-centered point: illuminance × atmosphere transmittance,
   * zero where the moon is below the horizon. Costs a transmittance read by night
   * and nothing by day (a branch on `moonIlluminance`). Clouds do not shade it.
   */
  moonlightAt(p: Vec3Node): Vec3Node {
    return select(
      this.moonIlluminance.greaterThan(0),
      this.atmosphere
        .lightTransmittance(p, this.moonDirection as unknown as Vec3Node)
        .mul(vec3(...MOON_TINT).mul(this.moonIlluminance)),
      vec3(0),
    ) as Vec3Node;
  }

  /**
   * The moonlit sky's irradiance on level ground where the radial direction is `up` (zero by
   * day), as the sky gives it: without `skyLight`, which is the surfaces' share of it. For
   * clouds and fog, which take the sky's light by their own measure.
   */
  moonSkyIrradiance(up: Vec3Node): Vec3Node {
    return select(
      this.moonIlluminance.greaterThan(0),
      this.atmosphere
        .skyIrradiance(dot(up, this.moonDirection))
        .mul(vec3(...MOON_TINT).mul(this.moonIlluminance)),
      vec3(0),
    ) as Vec3Node;
  }

  /** The moonlit sky's light on a surface on level ground where the radial direction is `up` (zero by day). */
  moonSkyAt(up: Vec3Node): Vec3Node {
    return this.moonSkyIrradiance(up).mul(this.skyLight) as Vec3Node;
  }

  /**
   * The night's light on a surface that faces mostly upward and does its own
   * shading (cloud tops): the floor of starlight, the moonlit sky, and the
   * moon by how high it stands.
   */
  nightLightAt(p: Vec3Node, up: Vec3Node): Vec3Node {
    const moonUp = max(dot(up, this.moonDirection), 0);
    return vec3(0.55, 0.65, 1.0)
      .mul(this.nightLight)
      .add(this.moonlightAt(p).mul(moonUp))
      .add(this.moonSkyAt(up)) as Vec3Node;
  }

  /**
   * A lightning flash's light at a planet-centered point: `flashLight`, falling off with the
   * distance from the discharge. It comes from above and from all around the channel, so
   * surfaces take it like sky light. No texture read.
   */
  flashAt(p: Vec3Node): Vec3Node {
    const d = p.sub(this.flashPosition);
    const reach = this.flashReach.mul(this.flashReach);
    return this.flashLight.mul(reach.div(reach.add(dot(d, d)))) as Vec3Node;
  }

  /** Planet-centered position of a camera-relative world position. */
  planetPosition(relative: Vec3Node): Vec3Node {
    return relative.add(this.eye) as Vec3Node;
  }

  /**
   * Radiance of a diffuse surface: sunlight by the painted ramp on N·L (`ramp`; with `painted`
   * 0, by N·L), filtered by the air
   * between the point and the sun (red at sunset, zero in the planet's
   * shadow); sky light from the atmosphere's irradiance LUT by the sun's
   * elevation at the point, weighted by how much sky the normal sees and by
   * how far it leans toward the sun's side of the sky (`skyLean`); by
   * night the moon's light and its sky light the same way; and a faint night
   * floor. On the shadow side the sky's light leans toward the shadow tint (`shadowSky`).
   * Aerial perspective is applied separately (`applyAerial`).
   * `normal` is a unit world-space normal; `relative` the camera-relative position; `ramp`
   * the material's class (`RAMP`, the ground's by default).
   */
  shadeDiffuse(
    albedo: Vec3Node,
    normal: Vec3Node,
    relative: Vec3Node,
    at: LightAt = this.at(relative, normal),
    ramp: RampClass = RAMP.ground,
  ): Vec3Node {
    const sunFacing = dot(normal, this.sunDirection);
    const upFacing = dot(normal, at.up);
    const lit = this.ramp(sunFacing, ramp).toVar();
    // The lean toward the sun beyond level ground: under a low sun this, not the ramp's value
    // alone, tells a drift's lit face from flat snow beside it (the snow's rose-gold keys here).
    const sunward = sunFacing.sub(upFacing.mul(dot(at.up, this.sunDirection)));
    // A class with a sun tint of its own leans its lit faces on the sun's color by that lean
    // (the snow's rose-gold, T-003), and a class with a sun gain takes more of the sun's
    // light on its lit faces; `painted` 0 draws the light as before, untinted and ungained.
    const gain = mix(float(1), asFloat(ramp.sunGain ?? 1), this.painted);
    const direct = at.sunlight
      .mul(lit)
      .mul(gain)
      .mul(
        ramp.sunTint === undefined
          ? vec3(1)
          : mix(vec3(1), asVec3(ramp.sunTint), smoothstep(0.08, 0.35, sunward).mul(this.painted)),
      );
    const skyFacing = upFacing.mul(0.5).add(0.5);
    // The sky is brighter toward the sun: a surface that leans toward the sun's azimuth takes
    // more of its light, one that leans away less, and level ground the same. In shadow and
    // through dusk this is what tells the terrain's facets apart.
    const sky = this.shadowSky(at.sky, lit, at, ramp).mul(
      skyFacing.mul(sunward.mul(this.skyLean).add(1)),
    );
    const night = vec3(0.55, 0.65, 1.0).mul(this.nightLight);
    const moon = at.moonlight
      .mul(max(dot(normal, this.moonDirection), 0))
      .add(at.moonSky.mul(skyFacing));
    // By night an eye sees little color: the night's light falls on a grayer surface.
    const nightAlbedo = mix(albedo, vec3(dot(albedo, vec3(...LUMA))), NIGHT_DESATURATION);
    const shaded = albedo.mul(direct.add(sky)).add(nightAlbedo.mul(night.add(moon))) as Vec3Node;
    const carried = this.carriedDiffuse(albedo, normal, at);
    return carried ? (shaded.add(carried) as Vec3Node) : shaded;
  }

  /**
   * The carried light's share of `shadeDiffuse`, or null without one: for a material that holds
   * the outdoors' light back, under a roof or the rock, and still takes this.
   */
  carriedDiffuse(
    albedo: Vec3Node,
    normal: Vec3Node,
    at: Pick<LightAt, 'carried'>,
  ): Vec3Node | null {
    if (!this.carried || !at.carried) return null;
    return albedo.mul(this.carried.on(normal, at.carried)) as Vec3Node;
  }

  /** The carried light alone at a camera-relative point, for `carriedDiffuse`. */
  carriedAt(relative: Vec3Node): Pick<LightAt, 'carried'> {
    return this.carried ? { carried: this.carried.reach(relative).toVar() as Node<'vec4'> } : {};
  }

  /**
   * The light arriving at a camera-relative position, independent of the
   * surface's normal and albedo. A material that shades several layers at one
   * point (land, water, roads) builds this once and passes it to each
   * `shadeDiffuse` call, so the sun's transmittance, the cloud shadow and the
   * sky light are evaluated once per fragment. `normal`, the shading normal where the
   * material has one, tells the objects' shadow map which faces are turned from the sun;
   * where `own` is given and 0, the face's own normal tells it. `steady` 1 is for small leaves
   * (`ObjectShadow.visibility`).
   */
  at(
    relative: Vec3Node,
    normal?: Vec3Node,
    receive?: Node<'float'>,
    own?: Node<'float'>,
    steady?: Node<'float'>,
  ): LightAt {
    return this.lightAt(relative, normal, receive, true, own, steady);
  }

  /**
   * `at` for a vertex stage: the same light without the objects' shadow map, whose depth
   * comparison three r187 cannot emit in a vertex shader — a pipeline that reads it there is
   * invalid and draws nothing (the tunnels' bores work out their mouths' light per vertex,
   * WP-2.82). The terrain's shadow stays: it reads the depth map without a comparison.
   */
  atVertex(relative: Vec3Node): LightAt {
    return this.lightAt(relative, undefined, undefined, false);
  }

  private lightAt(
    relative: Vec3Node,
    normal: Vec3Node | undefined,
    receive: Node<'float'> | undefined,
    objects: boolean,
    own?: Node<'float'>,
    steady?: Node<'float'>,
  ): LightAt {
    const p = this.planetPosition(relative);
    const up = normalize(p) as Vec3Node;
    let sky = this.atmosphere
      .skyIrradiance(dot(up, this.sunDirection))
      .mul(this.sunIlluminance.mul(this.skyFill).mul(this.surfaceGain)) as Vec3Node;
    // Under cloud the sky's light is the cloud base's: gray, and dimmer the deeper the cloud.
    if (this.overcast) sky = overcastSky(sky, this.overcast(p));
    // The objects' shadow (WP-2.78) joins the terrain's: exactly 1 where the map is off.
    const terrain = (
      this.terrainShadow ? this.terrainShadow(p).toVar() : null
    ) as Node<'float'> | null;
    let shade = terrain;
    let tint: Node<'float'> | undefined;
    if (objects && this.objectShadow) {
      const objects = this.objectShadow(relative, normal, receive, own, steady).toVar();
      shade = terrain ? (terrain.mul(objects) as Node<'float'>) : objects;
      const half = mix(float(1), objects, OBJECT_TINT);
      tint = (terrain ? terrain.mul(half) : half).toVar() as Node<'float'>;
    }
    const terrainLit = (shade ? shade.toVar() : float(1)) as Node<'float'>;
    const local = this.localLight?.(relative).toVar() as Vec3Node | undefined;
    return {
      p,
      up,
      terrainLit,
      ...(tint ? { tintLit: tint } : {}),
      // Surfaces are exposed above the sky under a low sun (`surfaceExposure`).
      sunlight: this.sunlightAt(p, terrainLit).mul(this.surfaceGain).toVar() as Vec3Node,
      // A lightning flash lights surfaces as a brief, bright sky; so do the explosions' flashes.
      sky: (local
        ? sky.add(this.flashAt(p)).add(local)
        : sky.add(this.flashAt(p))
      ).toVar() as Vec3Node,
      ...(local ? { local } : {}),
      moonlight: this.moonlightAt(p).toVar() as Vec3Node,
      moonSky: this.moonSkyAt(up).toVar() as Vec3Node,
      // Not in a vertex stage: what is lit there (smoke, spray, a tunnel's mouth) is lit whole.
      ...(objects ? this.carriedAt(relative) : {}),
    };
  }

  /** Surface radiance seen through the air: L·T + in-scatter (per-vertex values from aerialPerspective). */
  applyAerial(radiance: Vec3Node, inscatter: Vec3Node, transmittance: Vec3Node): Vec3Node {
    return radiance.mul(transmittance).add(inscatter.mul(this.sunIlluminance)) as Vec3Node;
  }
}
