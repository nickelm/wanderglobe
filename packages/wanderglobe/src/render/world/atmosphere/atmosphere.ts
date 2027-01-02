/**
 * The atmosphere in TSL: single scattering along rays,
 * plus Hillaire's multiple-scattering term.
 *
 * - The transmittance LUT (model.ts) is computed on the CPU and uploaded as
 *   a half-float texture. Every sunlight and view-path transmittance lookup
 *   goes through it.
 * - The multiple-scattering LUT (model.ts, also from the CPU) holds Ψ, the
 *   light of every scattering order above the first at a point, per unit sun
 *   illuminance. The source term of a march is single scattering plus Ψ times
 *   the scattering coefficient.
 * - `march` integrates along a ray segment. It serves aerial perspective on
 *   surfaces (per vertex) and the sky seen from above the atmosphere's lower
 *   part (the debug free camera on its way to orbit). It reads Ψ once per
 *   segment of the ray, not per step: Ψ changes slowly along a ray.
 * - The sky inside the world view's envelope is not marched per pixel:
 *   skyView.ts bakes it into a small sky-view LUT, and `skyRadiance` and
 *   `skyNode` read that.
 * - Sky light on surfaces comes from a 1D irradiance LUT over the sun's
 *   elevation (model.ts, also computed on the CPU).
 * - Aerial perspective: `aerialPerspective` marches from the camera to a
 *   surface point. Materials call it per vertex and pass the result to the
 *   fragment stage as varyings, because scattering varies slowly.
 *
 * Units. The scene's display units count a sunlit white surface as its
 * illuminance E (`shadeDiffuse` multiplies albedo by light, without the
 * Lambertian 1/π), so they are π times photometric radiance. In-scattered
 * light is ∫ σ·p·E, a true radiance, and takes the same factor π
 * (`IN_SCATTER_SCALE`) wherever it enters the scene: the sky, its LUT and
 * aerial perspective, through the uniform `inScatter` (π; 1 gives the look
 * from before, with a sky and a haze π times too dark for the
 * ground under them). `march` itself returns the integral per unit sun
 * illuminance, without the factor.
 *
 * Two departures from the consistent amount, both on purpose:
 *
 * - Clear-air haze (`haze`). With the full factor π the thin veil of air in
 *   front of nearby ground is as bright as from an airliner's window: forest
 *   10 km away turns teal and the ground loses its palette, where the style
 *   wants hard, saturated ground under a soft sky. Aerial perspective
 *   therefore shows only `haze` (about a third) of the in-scattered light
 *   while the air between the camera and the surface is thin, and the full
 *   amount once that air is nearly opaque (`aerialGain`, from the path's own
 *   transmittance): ground keeps its hue for some 20 km, ranges beyond 40 km
 *   go blue, and terrain at the horizon still meets the sky at the sky's own
 *   brightness. Weather raises `haze` for humid or dusty air.
 * - Vibrance (`vibrance`). The sky's light is graded toward the guide's
 *   painterly tones before it enters the scene: a saturation about its
 *   luminance, 1 by day and night and higher at golden hour and through
 *   twilight (the lighting sets it from the sun's elevation), because the
 *   display's tone curve pales the oranges of a low sun. It is linear in the
 *   light, so it is applied once per LUT texel and once per vertex of aerial
 *   perspective, never per pixel.
 *
 * The scattering integral uses Hillaire's energy-conserving step:
 * S·(1 − e^(−σt·dt))/σt per step.
 */
import {
  ClampToEdgeWrapping,
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RGBAFormat,
  Vector3 as Vector3Value,
} from 'three/webgpu';
import type { Node, UniformNode, Vector3, WebGPURenderer } from 'three/webgpu';
import {
  abs,
  clamp,
  dot,
  exp,
  float,
  If,
  int,
  length,
  Loop,
  max,
  pow,
  min,
  mix,
  select,
  smoothstep,
  sqrt,
  texture,
  vec2,
  vec3,
} from 'three/tsl';
import {
  CLEAR_AIR_HAZE,
  computeAtmosphereLuts,
  computeSkyIrradianceLut,
  HAZE_OPACITY_FROM,
  HAZE_OPACITY_FULL,
  IRRADIANCE_MU_MIN,
  IRRADIANCE_SIZE,
  LUMA,
  MULTI_SCATTERING_SIZE,
  TRANSMITTANCE_HEIGHT,
  TRANSMITTANCE_WIDTH,
} from './model';
import { EARTH_RADIUS } from '../../../core/units';
import { sagaStudy } from '../sagaStudy';
import type { AtmosphereLuts, AtmosphereParams } from './model';
import { SKY_PENUMBRA, SUN_PENUMBRA } from './model';
import { MOON_TINT, SkyView } from './skyView';
import type { SkyUniforms } from './skyView';
import { sceneUniform } from '../../common/sceneUniforms';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

export interface AtmosphereUniforms {
  sunDirection: UniformNode<'vec3', Vector3>;
  sunIlluminance: UniformNode<'float', number>;
  eye: UniformNode<'vec3', Vector3>;
}

export interface ScatterResult {
  /** In-scattered radiance per unit sun illuminance. */
  inscatter: V3;
  /** Transmittance along the segment. */
  transmittance: V3;
}

/** The air's coefficients at one altitude, per meter, with the density factor applied. */
export interface Medium {
  /** Rayleigh scattering. */
  scatterR: V3;
  /** Mie scattering. */
  scatterM: F;
  /** Extinction: both scatterings, Mie absorption and ozone. */
  extinction: V3;
}

/**
 * In-scattered light per unit sun illuminance times this is in the scene's
 * display units, which are π times photometric radiance (see the file comment).
 * π is the amount consistent with the sky drawn; the art loop's tuning of
 * T-001, the painted grassland's brighter morning, raised it to 1.6 π, then
 * 2 π.
 */
export const IN_SCATTER_SCALE = 2 * Math.PI;

/** A linearly filtered, clamped half-float RGBA texture for a LUT. */
function lutTexture(width: number, height: number): DataTexture {
  const t = new DataTexture(
    new Uint16Array(width * height * 4),
    width,
    height,
    RGBAFormat,
    HalfFloatType,
  );
  t.magFilter = LinearFilter;
  t.minFilter = LinearFilter;
  t.wrapS = ClampToEdgeWrapping;
  t.wrapT = ClampToEdgeWrapping;
  t.generateMipmaps = false;
  return t;
}

function upload(t: DataTexture, data: Float32Array): void {
  const half = t.image.data as Uint16Array;
  for (let i = 0; i < data.length; i++) half[i] = DataUtils.toHalfFloat(data[i]!);
  t.needsUpdate = true;
}

/**
 * The painted saga's deep air (WP-2.49's prototype; tuning values): the play field's and the
 * middle ground's ends and the far planes' (m), how far the far planes turn toward `far` and
 * lose their light to it, the height fog's density at its base (1/m), its scale height (m), how
 * many scale heights below the base it keeps growing, its albedo and the sky's share of its
 * light, and the colors (linear): the far planes' blue-gray and the fog's warm and cool tints.
 */
export const DEEP_AIR = {
  play: 1500,
  middle: 10_000,
  farEnd: 40_000,
  aerial: 1,
  farTint: 0.7,
  farShift: 0.4,
  density: 4e-5,
  height: 180,
  pool: 1.5,
  albedo: 0.85,
  skyGain: 2.5,
  far: [0.42, 0.52, 0.68] as [number, number, number],
  warm: [1.0, 0.8, 0.58] as [number, number, number],
  cool: [0.66, 0.76, 0.92] as [number, number, number],
};

/** The default share of Earth's air path for light near the horizon (`AtmosphereNodes.earthPath`). */
export const EARTH_PATH = 0.5;

export class AtmosphereNodes {
  readonly lut = lutTexture(TRANSMITTANCE_WIDTH, TRANSMITTANCE_HEIGHT);
  readonly multiScatteringLut = lutTexture(MULTI_SCATTERING_SIZE, MULTI_SCATTERING_SIZE);
  readonly irradiance = lutTexture(IRRADIANCE_SIZE, 1);
  /** Multiplies every coefficient in the shaders (the LUTs are rebuilt to match). */
  readonly density = sceneUniform(1);
  /** Atmosphere on (1) or off (0): off leaves sunlight unfiltered and the sky black. */
  readonly enabled = sceneUniform(1);
  /**
   * How much of Earth's air path sunlight near the horizon crosses, 0..1 (P-018, WP-2.9b). A
   * grazing path through the air is √(R / R_Earth) as long on a small planet, so a low sun
   * loses little of its blue and clouds and ground stay white-yellow at sunset. At 1 the
   * light's optical depth is scaled by the ratio of Earth's air mass to this planet's at the
   * light's elevation: 1 overhead, √(R_Earth / R) at the horizon (3.6 at 500 km). The ozone's
   * absorption carries the same correction in the coefficients (`earthLikeAtmosphere`).
   */
  readonly earthPath = sceneUniform(EARTH_PATH);
  /**
   * Half-width (in the cosine of the light's angle) of the planet's shadow edge as the sky's
   * own scattering sees it. About the sun's size is physical; wider softens the band of the
   * Earth's shadow opposite a set sun, which is a hard stripe on a small planet (WP-2.9b).
   * Light on surfaces and clouds keeps the sun's size.
   */
  readonly skyPenumbra = sceneUniform(SKY_PENUMBRA);
  /**
   * Display units per unit of in-scattered radiance (`IN_SCATTER_SCALE`): the
   * brightness of the sky and of the haze over distant ground against the
   * sunlit ground itself. A tuning knob; only π is physically consistent.
   */
  readonly inScatter = sceneUniform(IN_SCATTER_SCALE);
  /**
   * Haze of the air in front of surfaces: the share of the in-scattered light
   * that aerial perspective shows while the air between the camera and the
   * surface is thin (`aerialGain`). `CLEAR_AIR_HAZE` on a clear day; 1 is the
   * consistent amount everywhere; weather raises it for humid or dusty air.
   * The sky itself does not change with it.
   */
  readonly haze = sceneUniform(CLEAR_AIR_HAZE);
  /**
   * The ground's own share of the thin path's haze in `aerialPerspective` (T-002, the art
   * loop's alpine-meadow arc): the veil the air lays over ground near and middling is
   * half the share of the sky's light paths, so the ground keeps its palette nearer
   * than about 20 km whatever the sun's elevation — a low sun thickens the consistent
   * in-scatter enough that the third alone grayed distant meadows (docs/visual-style.md,
   * *Aerial perspective*). The far end keeps the full amount (`groundAerialGain`); the
   * sky view, the clouds and the volumetrics scale their own air and do not take this.
   */
  readonly groundInScatter = sceneUniform(0.5);
  /**
   * Saturation of the sky's light about its luminance (`graded`): 1 leaves it
   * as computed. The lighting sets it from the sun's elevation each frame.
   */
  readonly vibrance = sceneUniform(1);
  /**
   * The painted saga's deep air (WP-2.49's prototype of WP-2.52, `TRY=sagaAir`): 1 draws it
   * where the study's shader code is built (`sagaStudy.compiled`); 0 by default. Its knobs are
   * `deep` (DEEP_AIR's defaults); `deep.base` (m over the radius) is where the fog pools, the
   * mean ground round the camera, which the terrain sets each frame.
   */
  readonly deepAir = sceneUniform(0);
  readonly deep = {
    base: sceneUniform(0),
    density: sceneUniform(DEEP_AIR.density),
    height: sceneUniform(DEEP_AIR.height),
    aerial: sceneUniform(DEEP_AIR.aerial),
    far: sceneUniform(new Vector3Value(...DEEP_AIR.far)),
    warm: sceneUniform(new Vector3Value(...DEEP_AIR.warm)),
    cool: sceneUniform(new Vector3Value(...DEEP_AIR.cool)),
  };
  /** The sky: its LUT, the sun, the moon and the stars (skyView.ts). */
  readonly sky: SkyView;
  /** The CPU's copies of the transmittance and multiple-scattering tables. */
  tables!: AtmosphereLuts;
  /** Counts `rebuild` calls, so the sky knows its LUT is stale. */
  version = 0;

  constructor(
    readonly params: AtmosphereParams,
    readonly u: AtmosphereUniforms,
    /** The moon, shared with the lighting: the night's air is lit by it. */
    readonly moon: SkyUniforms,
  ) {
    this.rebuild();
    this.sky = new SkyView(this, moon);
  }

  /** Recomputes the LUTs after a parameter change (e.g. density). */
  rebuild(): void {
    this.tables = computeAtmosphereLuts(this.params);
    upload(this.lut, this.tables.transmittance);
    upload(this.multiScatteringLut, this.tables.multiScattering);
    upload(this.irradiance, computeSkyIrradianceLut(this.params, this.tables));
    this.density.value = this.params.density;
    this.version++;
  }

  /**
   * Sky light on a surface per unit sun illuminance (already divided by π),
   * for the sun-elevation cosine at the point. Horizontal-surface irradiance;
   * the caller weights it by how much sky the normal sees.
   */
  skyIrradiance(muS: F): V3 {
    const x = clamp(muS.sub(IRRADIANCE_MU_MIN).div(1 - IRRADIANCE_MU_MIN), 0, 1);
    const u = x.mul(1 - 1 / IRRADIANCE_SIZE).add(0.5 / IRRADIANCE_SIZE);
    return texture(this.irradiance, vec2(u, 0.5)).level(int(0)).rgb.mul(this.enabled) as V3;
  }

  /**
   * Aerial perspective between the camera and a surface point given
   * camera-relative (`relative`). The in-scattered light is per unit sun
   * illuminance in display units (`inScatter` applied): radiance·T +
   * inscatter·E is the surface seen through the air. `ground` takes the
   * ground's own in-scatter share (`groundInScatter`) — the surfaces of the
   * world (terrain, forest, towns) pass it; the sky, the clouds and effects
   * keep the whole. Emits a loop, so call it inside an Fn (e.g. a position
   * node).
   */
  aerialPerspective(relative: V3, steps = 10, ground = false): ScatterResult {
    const ro = this.u.eye as unknown as V3;
    const dist = length(relative);
    const rd = relative.div(max(dist, 1e-3)) as V3;
    const top = AtmosphereNodes.raySphere(ro, rd, this.params.topRadius);
    const t0 = max(top.x, 0);
    const t1 = max(min(dist, top.y), t0);
    const s = this.march(ro, rd, t0 as F, t1 as F, steps, 2, true);
    if (sagaStudy.compiled) return this.deepAerial(s, ro, rd, dist as F);
    const gain = this.enabled
      .mul(this.inScatter)
      .mul(ground ? this.groundAerialGain(s.transmittance) : this.aerialGain(s.transmittance));
    return {
      inscatter: max(this.graded(s.inscatter), 0).mul(gain) as V3,
      transmittance: mix(vec3(1), s.transmittance, this.enabled) as V3,
    };
  }

  /**
   * Aerial perspective with the painted saga's deep air (WP-2.49's prototype, P-037 principle 4,
   * D-293), while `deepAir` is 1; else as `aerialPerspective`:
   *
   * - **Planes.** The share of the in-scatter shown rises from `haze` within the play field
   *   (DEEP_AIR.play) to all of it by DEEP_AIR.middle, scaled by `deep.aerial`; beyond, the far
   *   planes' in-scatter turns toward `deep.far` at its own luminance and the surface behind
   *   loses a share of its light to it (DEEP_AIR.farShift), lighter and bluer with distance.
   * - **Height fog.** An exponential fog of `deep.density` at `deep.base`, falling off with
   *   `deep.height` above it and growing below it (pooling in valleys, capped at
   *   DEEP_AIR.pool scale heights down), integrated in closed form along the straight path; its
   *   light is the sun's through the air at the eye and the sky's, tinted from `deep.cool`
   *   away from the sun to `deep.warm` toward it by a forward-scattering phase.
   */
  private deepAerial(s: ScatterResult, ro: V3, rd: V3, dist: F): ScatterResult {
    const a = this.params;
    const on = this.deepAir;
    const d = this.deep;
    const haze = this.aerialGain(s.transmittance);
    const planes = mix(this.haze, float(1), smoothstep(DEEP_AIR.play, DEEP_AIR.middle, dist)).mul(
      d.aerial,
    );
    const gain = mix(haze, max(haze, min(planes, 1)), on);
    let inscatter = max(this.graded(s.inscatter), 0).mul(gain) as V3;
    let transmittance = s.transmittance;
    // The far planes: toward the far color at the same luminance, the surface paler.
    const far = smoothstep(DEEP_AIR.middle, DEEP_AIR.farEnd, dist)
      .mul(d.aerial)
      .mul(on)
      .clamp(0, 1);
    const farLuma = dot(d.far, vec3(...LUMA));
    const inLuma = dot(inscatter, vec3(...LUMA));
    inscatter = mix(
      inscatter,
      d.far.mul(inLuma.div(max(farLuma, 1e-4))).mul(1 + DEEP_AIR.farShift),
      far.mul(DEEP_AIR.farTint),
    ) as V3;
    transmittance = transmittance.mul(float(1).sub(far.mul(DEEP_AIR.farShift))) as V3;
    // The light the far surface loses comes back as the far color at the sky's luminance.
    const upEye = ro.div(length(ro)) as V3;
    const skyLuma = dot(
      this.skyIrradiance(dot(upEye, this.u.sunDirection as unknown as V3)),
      vec3(...LUMA),
    );
    inscatter = inscatter.add(
      d.far.mul(skyLuma.div(max(farLuma, 1e-4))).mul(far.mul(DEEP_AIR.farShift)),
    ) as V3;
    // The height fog: optical depth along the path, in closed form for altitudes linear in t.
    const he = length(ro).sub(a.groundRadius);
    const hp = length(ro.add(rd.mul(dist))).sub(a.groundRadius);
    const floorH = d.base.sub(d.height.mul(DEEP_AIR.pool));
    const za = max(he, floorH).sub(d.base).div(d.height);
    const zb = max(hp, floorH).sub(d.base).div(d.height);
    const ea = exp(za.negate().min(DEEP_AIR.pool));
    const eb = exp(zb.negate().min(DEEP_AIR.pool));
    const dz = zb.sub(za);
    const mean = select(abs(dz).lessThan(1e-3), ea, ea.sub(eb).div(dz));
    const tau = d.density.mul(dist).mul(mean).mul(on);
    const fogT = exp(tau.negate());
    // Its light per unit sun illuminance: the sun through the air at the eye, and the sky.
    const cosSun = dot(rd, this.u.sunDirection as unknown as V3);
    const forward = smoothstep(-0.3, 1, cosSun).pow(2);
    const tint = mix(d.cool, d.warm, forward);
    const up = ro.div(length(ro)) as V3;
    const muS = dot(up, this.u.sunDirection as unknown as V3);
    const sun = this.sunTransmittance(ro, true).mul(
      max(muS, 0).mul(0.5).add(0.15).add(forward.mul(0.6)),
    );
    const sky = this.skyIrradiance(muS).mul(DEEP_AIR.skyGain);
    const fogLight = tint.mul(sun.add(sky)).mul(DEEP_AIR.albedo).mul(this.enabled);
    inscatter = inscatter.mul(fogT).add(fogLight.mul(float(1).sub(fogT))) as V3;
    transmittance = transmittance.mul(fogT) as V3;
    return {
      inscatter,
      transmittance: mix(vec3(1), transmittance, this.enabled) as V3,
    };
  }

  /**
   * The share of a path's in-scattered light that aerial perspective shows,
   * from the path's transmittance: `haze` through thin air, 1 once the air is
   * nearly opaque (see the file comment; model.ts's `aerialHazeGain` is its
   * CPU twin). Anything drawn in the air in front of the sky (clouds, fog)
   * should scale its own aerial perspective by it.
   */
  aerialGain(transmittance: V3): F {
    const opacity = float(1).sub(transmittance.z);
    return mix(this.haze, float(1), smoothstep(HAZE_OPACITY_FROM, HAZE_OPACITY_FULL, opacity)) as F;
  }

  /**
   * `aerialGain` over ground (T-002): the thin path's haze takes the ground's thinner
   * share (`groundInScatter`), while the far end — the nearly opaque path — keeps the
   * full amount, so distant ranges still step down into layered silhouettes
   * (docs/visual-style.md, *Aerial perspective*).
   */
  groundAerialGain(transmittance: V3): F {
    const opacity = float(1).sub(transmittance.z);
    return mix(
      this.haze.mul(this.groundInScatter),
      float(1),
      smoothstep(HAZE_OPACITY_FROM, HAZE_OPACITY_FULL, opacity),
    ) as F;
  }

  /**
   * In-scattered light graded by `vibrance`: saturated about its luminance.
   * Linear in the light, so parts of a sum can be graded one by one; a
   * channel of the result can be negative, so take `max(…, 0)` of the sum.
   */
  graded(light: V3): V3 {
    return mix(vec3(dot(light, vec3(...LUMA))), light, this.vibrance) as V3;
  }

  /**
   * The sky's radiance toward a world-space unit direction, in display units:
   * the air's light without the sun's disk, the moon or the stars, with the
   * moonlit air by night. One read of each of the sky-view LUT's two textures
   * inside the world view's envelope; usable in any shader stage.
   * Volumetrics use it for aerial perspective on clouds and for fog color.
   * Above the envelope (the debug camera on its way to orbit) it is a march
   * of `marchSteps` per call: pass `SKY_MARCH_STEPS_COARSE` (skyView.ts)
   * from materials that cover much of the screen.
   */
  skyRadiance(rd: V3, marchSteps?: number): V3 {
    return this.sky.radiance(rd, marchSteps);
  }

  /** The sky behind everything, for `scene.backgroundNode`: the air, the sun, the moon and the stars. */
  skyNode(): V3 {
    return this.sky.background();
  }

  /** Re-bakes the sky-view LUT if the camera, the lights or the air have changed (once per frame). */
  bakeSky(renderer: WebGPURenderer): boolean {
    return this.sky.update(renderer);
  }

  setDensity(d: number): void {
    this.params.density = d;
    this.rebuild();
  }

  /** The air's scattering and extinction coefficients at an altitude above sea level. */
  medium(h: F): Medium {
    const a = this.params;
    const rhoR = exp(h.div(-a.rayleighScaleHeight));
    const rhoM = exp(h.div(-a.mieScaleHeight));
    const rhoO = max(float(1).sub(abs(h.sub(a.ozoneCenter)).div(a.ozoneHalfWidth)), 0);
    const scatterR = vec3(...a.rayleighScattering)
      .mul(rhoR)
      .mul(this.density);
    const scatterM = float(a.mieScattering).mul(rhoM).mul(this.density);
    const extinction = scatterR.add(float(a.mieExtinction).mul(rhoM).mul(this.density)).add(
      vec3(...a.ozoneAbsorption)
        .mul(rhoO)
        .mul(this.density),
    );
    return { scatterR: scatterR as V3, scatterM: scatterM as F, extinction: extinction as V3 };
  }

  /** Transmittance from radius r along direction cosine μ to the top of the atmosphere. */
  transmittanceToTop(r: F, mu: F): V3 {
    const a = this.params;
    const R = a.groundRadius;
    const top = a.topRadius;
    const H = Math.sqrt(top * top - R * R);
    const rho = sqrt(max(r.mul(r).sub(R * R), 0));
    const disc = r
      .mul(r)
      .mul(mu.mul(mu).sub(1))
      .add(top * top);
    const d = max(
      r
        .negate()
        .mul(mu)
        .add(sqrt(max(disc, 0))),
      0,
    );
    const dMin = float(top).sub(r);
    const dMax = rho.add(H);
    const xMu = d.sub(dMin).div(max(dMax.sub(dMin), 1e-3));
    const u = xMu.mul(1 - 1 / TRANSMITTANCE_WIDTH).add(0.5 / TRANSMITTANCE_WIDTH);
    const v = rho
      .div(H)
      .mul(1 - 1 / TRANSMITTANCE_HEIGHT)
      .add(0.5 / TRANSMITTANCE_HEIGHT);
    return texture(this.lut, vec2(u, v)).level(int(0)).rgb as V3;
  }

  /**
   * Transmittance of light from a distant source along unit `direction` at a
   * planet-centered point: through the air, and zero in the planet's shadow
   * (with a penumbra about the sun's size).
   */
  lightTransmittance(p: V3, direction: V3, earthPath = false): V3 {
    const R = this.params.groundRadius;
    const r = length(p);
    const mu = dot(p, direction).div(r);
    const muHorizon = sqrt(max(float(1).sub(float(R * R).div(r.mul(r))), 0)).negate();
    const half = earthPath ? float(SUN_PENUMBRA) : this.skyPenumbra;
    const lit = smoothstep(muHorizon.sub(half), muHorizon.add(half), mu);
    let toTop = this.transmittanceToTop(r, mu) as V3;
    if (earthPath) {
      // Light on surfaces and clouds (not the sky's own scattering, whose twilight colors are
      // tuned through the ozone): Earth's air mass over this planet's at the light's elevation
      // (a homogeneous shell of the Rayleigh scale height: X = √((b·μ)² + 2b + 1) − b·μ with
      // b = R / H), as a power of the transmittance.
      const H = this.params.rayleighScaleHeight;
      const m = max(mu, 0);
      const airMass = (b: number) =>
        sqrt(
          m
            .mul(b)
            .mul(m.mul(b))
            .add(2 * b + 1),
        ).sub(m.mul(b));
      const ratio = airMass(EARTH_RADIUS / H).div(airMass(R / H));
      toTop = pow(toTop, vec3(float(1).add(this.earthPath.mul(ratio.sub(1))))) as V3;
    }
    const t = toTop.mul(lit) as V3;
    return select(this.enabled.greaterThan(0.5), t, vec3(lit)) as V3;
  }

  /** Sunlight transmittance at a planet-centered point (`lightTransmittance` toward the sun). */
  sunTransmittance(p: V3, earthPath = false): V3 {
    return this.lightTransmittance(p, this.u.sunDirection as unknown as V3, earthPath);
  }

  /**
   * Ψ at a planet-centered point for a light along unit `direction`: the light
   * of every scattering order above the first, per unit illuminance
   * (multiply by the scattering coefficient for a source term).
   */
  multiScattering(p: V3, direction: V3): V3 {
    const a = this.params;
    const n = MULTI_SCATTERING_SIZE;
    const r = length(p);
    const mu = dot(p, direction).div(r);
    const h = clamp(r.sub(a.groundRadius).div(a.topRadius - a.groundRadius), 0, 1);
    const u = clamp(mu.mul(0.5).add(0.5), 0, 1)
      .mul(1 - 1 / n)
      .add(0.5 / n);
    const v = h.mul(1 - 1 / n).add(0.5 / n);
    return texture(this.multiScatteringLut, vec2(u, v)).level(int(0)).rgb as V3;
  }

  /** Rayleigh phase function of the cosine of the scattering angle. */
  static rayleighPhase(cosTheta: F): F {
    return cosTheta
      .mul(cosTheta)
      .add(1)
      .mul(3 / (16 * Math.PI)) as F;
  }

  /** Henyey–Greenstein phase function of the cosine of the scattering angle. */
  static hgPhase(cosTheta: F, g: number): F {
    return float((1 - g * g) / (4 * Math.PI)).div(
      float(1 + g * g)
        .sub(cosTheta.mul(2 * g))
        .pow(1.5),
    ) as F;
  }

  /**
   * Scattering along ro + rd·t for t in [t0, t1] (planet-centered): single
   * scattering of sunlight step by step, and multiple scattering with Ψ read
   * once at the middle of each of `segments` equal parts of the ray. `steps`
   * is the total and must be a multiple of `segments`. Emits loops, so call
   * it inside an Fn.
   *
   * `moonlit` adds the air lit by the moon, so that by night distant ground
   * fades into the moonlit sky as it fades into the sun's by day: per
   * segment, the moon's transmittance and Ψ at the segment's middle (two
   * reads, behind a branch on the moon's illuminance: none by day). Its
   * light is scaled to the result's unit, the sun's illuminance.
   */
  march(ro: V3, rd: V3, t0: F, t1: F, steps: number, segments = 2, moonlit = false): ScatterResult {
    const a = this.params;
    const sun = this.u.sunDirection as unknown as V3;
    const cosTheta = dot(rd, sun) as F;
    const phaseR = AtmosphereNodes.rayleighPhase(cosTheta);
    const phaseM = AtmosphereNodes.hgPhase(cosTheta, a.mieG);
    const per = Math.max(1, Math.round(steps / segments));

    const inscatter = vec3(0).toVar();
    const transmittance = vec3(1).toVar();
    const dt = t1
      .sub(t0)
      .div(per * segments)
      .toVar();
    const toMoon = this.moon.moonDirection as unknown as V3;
    const cosMoon = dot(rd, toMoon) as F;
    for (let s = 0; s < segments; s++) {
      // ∫ T·σs over the segment, to be multiplied by Ψ at its middle; and its Mie part.
      const diffuse = vec3(0).toVar();
      const diffuseMie = vec3(0).toVar();
      Loop(per, ({ i }) => {
        const t = t0.add(
          float(i)
            .add(s * per + 0.5)
            .mul(dt),
        );
        const p = ro.add(rd.mul(t)) as V3;
        const h = max(length(p).sub(a.groundRadius), 0) as F;
        const air = this.medium(h);
        const scattered = air.scatterR
          .mul(phaseR)
          .add(vec3(air.scatterM.mul(phaseM)))
          .mul(this.sunTransmittance(p));
        const stepT = exp(air.extinction.mul(dt).negate());
        // ∫ S·T over the step, energy-conserving (Hillaire 2020).
        const weight = transmittance
          .sub(transmittance.mul(stepT))
          .div(max(air.extinction, vec3(1e-12)));
        inscatter.addAssign(weight.mul(scattered));
        diffuse.addAssign(weight.mul(air.scatterR.add(vec3(air.scatterM))));
        if (moonlit) diffuseMie.addAssign(weight.mul(air.scatterM));
        transmittance.mulAssign(stepT);
      });
      const middle = ro.add(rd.mul(t0.add(dt.mul((s + 0.5) * per)))).toVar() as V3;
      inscatter.addAssign(diffuse.mul(this.multiScattering(middle, sun)));
      if (moonlit) {
        If(this.moon.moonIlluminance.greaterThan(0), () => {
          const single = diffuse
            .sub(diffuseMie)
            .mul(AtmosphereNodes.rayleighPhase(cosMoon))
            .add(diffuseMie.mul(AtmosphereNodes.hgPhase(cosMoon, a.mieG)));
          const light = vec3(...MOON_TINT).mul(
            this.moon.moonIlluminance.div(max(this.u.sunIlluminance, 1e-6)),
          );
          inscatter.addAssign(
            single
              .mul(this.lightTransmittance(middle, toMoon))
              .add(diffuse.mul(this.multiScattering(middle, toMoon)))
              .mul(light),
          );
        });
      }
    }
    return { inscatter, transmittance };
  }

  /** Ray–sphere intersection (t near, t far); far < 0 means a miss. */
  static raySphere(ro: V3, rd: V3, radius: number): Node<'vec2'> {
    const b = dot(ro, rd);
    const c = dot(ro, ro).sub(radius * radius);
    const disc = b.mul(b).sub(c);
    const s = sqrt(max(disc, 0));
    return select(
      disc.lessThan(0),
      vec2(-1, -1),
      vec2(b.negate().sub(s), b.negate().add(s)),
    ) as Node<'vec2'>;
  }

  dispose(): void {
    this.lut.dispose();
    this.multiScatteringLut.dispose();
    this.irradiance.dispose();
    this.sky.dispose();
  }
}
