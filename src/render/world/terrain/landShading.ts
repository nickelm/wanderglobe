/**
 * Land albedo in the terrain shader: the biome color from the
 * vertex, modified per fragment by
 *
 * - moisture (from the climate texture): drier ground lighter and yellower,
 *   wetter ground darker and greener;
 * - slope: rock on steep ground. Steepness is the physical slope, since
 *   landforms keep Earth's slopes, so cliffs read as cliffs
 *   whatever the exaggeration;
 * - season: the surface temperature is the sea-level mean, lapse-corrected
 *   to the reference height, plus the seasonal half-range times a cosine
 *   peaking about 30 days after the summer solstice (sign by hemisphere).
 *   Snow covers ground from 0 °C (full by −5 °C), except on cliffs and in deserts.
 *   Vegetation (detected by a green albedo) browns as it cools;
 * - detail noise: periodic value noise on the wrapped coordinates of decision
 *   38. It varies albedo at 16–256 m and fades with pixel footprint, standing
 *   in for triplanar textures: 3D noise needs no projection, so it cannot
 *   stretch on cliffs.
 *
 * `surfaceTemperature` is shared with the water shader (frozen lakes) and the
 * forest layer.
 *
 * Two things ride on top of the facets:
 *
 * - wet ground: rain (`wetness`, from the weather at the camera) darkens and
 *   saturates everything but snow (`wet`), and flat or paved surfaces reflect
 *   a little sky at grazing angles (`wetSheen`);
 * - snow sparkle (`snowSparkle`): sunlit snow near the camera glints in small
 *   points that switch on and off as the camera moves.
 *
 * Snow on soft ground (WP-2.42b) reads as a surface rather than a cutout: its
 * edge steps through a ring of thin snow, ragged by fine noise; its albedo
 * varies with the detail noise and grays on steeper ground; and the terrain
 * tilts its normal over drifts (`driftGradient`).
 */
import { Color } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  ceil,
  clamp,
  cos,
  dot,
  exp2,
  float,
  floor,
  fract,
  fwidth,
  If,
  length,
  log2,
  max,
  min,
  mix,
  normalize,
  select,
  smoothstep,
  sin,
  step,
  uint,
  uniform,
  vec3,
} from 'three/tsl';
import { LAPSE_RATE } from '../../../world/climate';
import { CONIFER_T, FIELD_CELL, SEED_CROP } from '../../../world/canopy';
import {
  cellHashNode,
  fieldCellNode,
  hashBitsNode,
  valueNoiseGradient,
} from '../../common/canopyNode';
import { earthElevationNode } from '../../common/seasons';
import { WAVE_PERIOD } from '../water/waterShading';
import { WARMEST_PHASE } from '../../common/seasons';

type F = Node<'float'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

/** Season phase of the warmest day after the northern vernal equinox (solstice + ~30 days). */

export interface LandInputs {
  /** Biome albedo (linear), from the vertex. */
  albedo: V3;
  /** Physical surface gradient (tangent vector, m/m). */
  slope: V3;
  /** Raw surface height (m). */
  height: F;
  /** Unit radial direction. */
  up: V3;
  /** Climate texture sample at `up`. */
  climate: V4;
  /** Fragment position modulo the wave period. */
  wrapped: V3;
  /** Forest density 0..1, interpolated from the vertices. */
  forest?: F;
  /**
   * Per-face shading: the other inputs (except `forest`) are
   * then sampled at the face's center, and the ground takes one of a few
   * shades per face instead of continuous detail noise.
   */
  face?: {
    /** Facet size (m): sets the noise's finest visible octave. */
    spacing: F;
    /** Per-face random value in [0, 1): dithers the shade thresholds. */
    jitter: F;
    /**
     * How far the colors go per face, 0..1, by fragment (WP-2.42: per face on crags, per pixel
     * on soft ground; default `facets`). The other inputs should then be the face's values
     * mixed with the fragment's by the same weight.
     */
    faceted?: F;
  };
  /** Landform masks: aridity and glaciation, 0..1, and farmable biome, 0..1. */
  landform?: V3;
  /** The world graph's habitability, 0..1: farmland lies on settled land. */
  settled?: F;
  /**
   * The face's center on the sea-level sphere (m), for the field it lies in. Default
   * `up` times the radius; with per-face shading pass a point found from the
   * camera-relative position: `up` extrapolated to the face's
   * center carries float32 noise of meters per pixel at the planet's radius, which
   * scattered single pixels of the neighboring field's crop near field boundaries.
   */
  fieldPoint?: V3;
}

/** What `cragginess` reads, at a face's center. */
export interface CragInputs {
  /** Tan of the face's physical slope. */
  steep: F;
  /** The landform masks' second word: warm coast, layered rock, crest age, hardness. */
  rock: V4;
  /** Aridity, glaciation, farmable biome. */
  landform: V3;
  /** Forest density 0..1. */
  forest: F;
  climate: V4;
  height: F;
  up: V3;
  /** Habitability 0..1. */
  settled: F;
}

/**
 * Cragginess tuning (WP-2.42, D-227): slopes as tan of the angle, temperatures in °C. The
 * steepness ramp shifts by `hardShift` per unit of hardness from 0.5 (granite 0.12 sooner,
 * loess 0.08 later).
 */
export const CRAG = {
  /** Steep ground: from about 17° to 32°. */
  steep: [0.3, 0.62],
  hardShift: 0.24,
  /** Young ranges (crest age 0) keep facets from about 12° to 24°, at this weight. */
  young: [0.22, 0.45],
  youngWeight: 0.85,
  /** Layered dry rock: its cliffs and benches from about 11° to 24°. */
  strata: [0.2, 0.45],
  /** Glacial ground: cirques, knobs, horns, from about 14° to 27°, at this weight. */
  ice: [0.25, 0.5],
  iceWeight: 0.6,
  /** Snow lies from 1 °C (full by −3 °C) and holds to about 30–45°. */
  snowT: [1, -3],
  snowHolds: [0.55, 1.0],
  snowSoftens: 0.85,
  /** Grass on warm, wet ground holds to about 24–38°. */
  grassHolds: [0.45, 0.8],
  grassSoftens: 0.6,
  /** Fields hold to about 11–22°. */
  fieldsHold: [0.2, 0.4],
  /** The forest floor holds to about 31–45°. */
  forestHolds: [0.6, 1.0],
  forestSoftens: 1,
  /** The band edges' dither by the face's jitter (in thirds). */
  dither: 0.5,
} as const;

/** What `snowSparkle` needs at a fragment. */
export interface SparkleInputs {
  /** Snow cover 0..1 (`surface().snow`). */
  snow: F;
  /** Fragment position modulo the wave period. */
  wrapped: V3;
  /**
   * The pixel's smaller extent on the surface (m): the lesser of the position's
   * two screen derivatives, taken outside any branch. At grazing angles a pixel
   * is long and narrow on the ground; cells of its length would be streaks.
   */
  footprint: F;
  /** Distance from the camera (m). */
  distance: F;
  /** The facet's unit normal. */
  normal: V3;
  /** Unit vector from the fragment to the camera. */
  view: V3;
  /** Unit radial direction. */
  up: V3;
  /** Unit vector toward the sun. */
  sun: V3;
  /** Direct sunlight at the fragment, after the air, the clouds and the terrain's shadow. */
  sunlight: V3;
  /**
   * The terrain's shadow alone, 1 in full sun. A glint takes the sunlight times a large
   * gain, so in a shadow's soft edge a tenth of the sun still made full points: snow the sun
   * had left behind a ridge flashed at sunset (Niklas, 2026-11-30). Glints need full sun.
   */
  fullSun?: F;
}

/** Snow glints fade out between 40% of this distance and this distance (m). */
export const SPARKLE_RANGE = 2500;
/** A glint's cell, in pixels across (two to four, by the power of two): one crystal each. */
const SPARKLE_CELL_PIXELS = 2;
/** The smallest cell (m): closer than about 7 m, glints grow on screen instead of multiplying. */
const SPARKLE_MIN_CELL = 0.01;
/** How far a crystal's normal strays from the facet's (tangent of the half-angle, per axis). */
const SPARKLE_SPREAD = 0.55;
/** A crystal lights between these cosines of the angle from its normal to the mirror direction (6° to 3°). */
const SPARKLE_COS = [0.9945, 0.9986] as const;
/** A glint's width on screen (pixels). */
const SPARKLE_POINT_PIXELS = 1.3;
/** Radiance of a glint per unit of sunlight: several times a white surface, so the bloom takes it. */
const SPARKLE_GAIN = 10;

/** Spread of the per-face snow decision around its threshold (0.2 before). */
export const SNOW_DITHER = 0.35;
/** Weight of the low-frequency noise in the snow decision: patches of snow near the line. */
export const SNOW_PATCH = 0.5;

/**
 * Snow, ice and rock on soft ground (WP-2.42b): the edge's ring of thin snow or scree, its width
 * on the ground (m; at most `maxRing` of the decision) and its cover; the fine noise that rags
 * the edge, its cell and reach (m; at most `maxRag` of the decision); snow's albedo variation
 * with the detail noise, its and the ice's darkening in the drifts' hollows, and their graying
 * on steeper ground (tan of the slope over which they gray, and by how much); the ice sheet's
 * bed, told by its color (linear blue over `iceBlue`, bluer than red by `iceTint`).
 */
export const SOFT_EDGE = {
  ringMeters: 5,
  maxRing: 0.25,
  thin: 0.45,
  thinRock: 0.5,
  ragCell: 8,
  ragMeters: 2.5,
  maxRag: 0.08,
  tone: 0.1,
  hollows: 0.12,
  steep: [0.08, 0.5],
  steepGray: 0.14,
  iceBlue: [0.45, 0.6],
  iceTint: [0.02, 0.1],
} as const;

/**
 * Drifts on soft snow (WP-2.42b): octaves of periodic value noise as a height field the
 * terrain's normal follows, cell (m) and height (m, half the range), each faded where its
 * cells shrink under a few pixels. Slopes of about 10 to 15%: sunlit sides of a snowfield
 * differ, as the facets made them differ before.
 */
export const SNOW_DRIFTS = [
  { cell: 64, height: 3 },
  { cell: 16, height: 0.6 },
  { cell: 4, height: 0.12 },
] as const;

/** Strata on dry ground: layer thickness (m), as tileSynth's strataThickness. */
export const STRATA_THICKNESS = 75;

/** sRGB hex to a linear color. */
function linearHex(h: number): Color {
  return new Color().setHex(h);
}

/** Hash of an integer lattice point in [0, 1) (inputs are small integers, so sin is precise). */
function hash3(p: V3): F {
  return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))).mul(43758.5453)) as F;
}

/**
 * Value noise in [-1, 1], periodic with `period` lattice cells along each axis,
 * so it tiles with WAVE_PERIOD when `period · cell = WAVE_PERIOD`.
 */
export function periodicValueNoise(p: V3, cell: number): F {
  const period = WAVE_PERIOD / cell;
  const q = p.div(cell);
  const i = floor(q);
  const f = fract(q);
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const at = (dx: number, dy: number, dz: number) => {
    const c = i.add(vec3(dx, dy, dz));
    // Wrap the lattice so the noise repeats every `period` cells.
    return hash3(c.sub(floor(c.div(period)).mul(period)) as V3);
  };
  const x00 = mix(at(0, 0, 0), at(1, 0, 0), u.x);
  const x10 = mix(at(0, 1, 0), at(1, 1, 0), u.x);
  const x01 = mix(at(0, 0, 1), at(1, 0, 1), u.x);
  const x11 = mix(at(0, 1, 1), at(1, 1, 1), u.x);
  const y0 = mix(x00, x10, u.y);
  const y1 = mix(x01, x11, u.y);
  return mix(y0, y1, u.z).mul(2).sub(1) as F;
}

/**
 * The gradient of `periodicValueNoise` (per meter): analytic, so it may run in any branch.
 */
export function periodicValueNoiseGradient(p: V3, cell: number): V3 {
  const period = WAVE_PERIOD / cell;
  const q = p.div(cell);
  const i = floor(q);
  const at = (dx: number, dy: number, dz: number) => {
    const c = i.add(vec3(dx, dy, dz));
    return hash3(c.sub(floor(c.div(period)).mul(period)) as V3);
  };
  return valueNoiseGradient(at, fract(q) as V3).mul(2 / cell) as V3;
}

/** Field lattice (m), from worldgen/canopy.ts since hedgerows follow the fields. */
export { FIELD_CELL };

export class LandShading {
  /** 1 applies rock, snow, seasons and detail; 0 in debug color modes. */
  readonly enabled = uniform(1);
  /** World relief scale. */
  readonly reliefScale = uniform(0.157);
  /** Fraction of the year since the northern vernal equinox (calendar.seasonPhase). */
  readonly seasonPhase = uniform(0.4);
  /** Shifts every surface temperature (°C), e.g. to preview a harsher winter. */
  readonly temperatureOffset = uniform(0);
  /** Albedo detail-noise strength (0 = flat colors). */
  readonly detail = uniform(1);
  /** 1 shades each terrain triangle flat with its own normal, 0 smooth. */
  readonly facets = uniform(1);
  /** Ground shades per biome when faceted (guide asks for three to five). */
  readonly shades = uniform(4);
  /** Albedo multipliers of the darkest (lush) and palest (dry, high, steep) shade. */
  readonly shadeDark = uniform(new Color(0.84, 0.89, 0.84));
  readonly shadePale = uniform(new Color(1.14, 1.09, 0.97));
  readonly rockColor = uniform(new Color(0.13, 0.12, 0.105));
  /** Dry rock: the cliff-forming sandstones and the slope-forming shales between them. */
  readonly cliffRock = [0xb06a3a, 0xc4925c, 0x965532, 0xd6bc8e, 0xa0603a].map((h) =>
    uniform(linearHex(h)),
  );
  readonly slopeRock = uniform(linearHex(0xa06a48));
  readonly snowColor = uniform(new Color(0.82, 0.85, 0.9));
  /** Drifts on soft snow (WP-2.42b): 1 as `SNOW_DRIFTS`, 0 none. */
  readonly drifts = uniform(1);
  /**
   * Soft ground's covers (WP-2.42b): rock, snow and ice edges through a ring, ragged, and snow
   * and ice toned; 0 crisp, plain cutouts as WP-2.42 drew them.
   */
  readonly softCover = uniform(1);
  readonly autumnColor = uniform(new Color(0.24, 0.13, 0.04));
  /** Canopy shades from docs/visual-style.md: conifer, temperate broadleaf, rainforest. */
  readonly coniferCanopy = uniform(linearHex(0x2c4434));
  readonly broadleafCanopy = uniform(linearHex(0x3b5a33));
  readonly rainforestCanopy = uniform(linearHex(0x2e5a2e));
  /** Forest density at which the canopy closes; the edge is sharp around it. */
  readonly forestThreshold = uniform(0.42);
  /** Farmland on (1) or off (0), and the crop colors of Part I's palette. */
  readonly farmland = uniform(1);
  readonly wheat = uniform(linearHex(0xc8a85a));
  readonly greenCrop = uniform(linearHex(0x6e8b3d));
  readonly fallow = uniform(linearHex(0x8a6a45));
  readonly pasture = uniform(linearHex(0x7f944f));
  /** Planet radius (m) and the world's canopy seed: fields on the sea-level sphere. */
  readonly radius = uniform(1e6);
  readonly fieldSeed = uniform(0, 'uint');
  /** Ground wetness 0..1 (WeatherState.wetness; the scene copies it each frame). */
  readonly wetness = uniform(0);
  /** Snow sparkle strength (0 = off, 1 = default). */
  readonly sparkle = uniform(1);

  /**
   * An albedo on wet ground: darker (water fills the pores, to about 60%) and
   * more saturated. Snow and water are not passed through it.
   */
  wet(albedo: V3): V3 {
    const dark = albedo.mul(mix(float(1), float(0.6), this.wetness));
    const luma = dot(dark, vec3(0.2126, 0.7152, 0.0722));
    return max(mix(vec3(luma), dark, this.wetness.mul(0.35).add(1)), 0) as V3;
  }

  /**
   * Sky reflected by a wet surface: `sky` (the sky light at the point) by a
   * Fresnel term, 4% head-on and rising toward grazing angles. `smoothness`
   * is 1 on pavement and for level ground, 0 for slopes and rough ground.
   */
  wetSheen(normal: V3, view: V3, sky: V3, smoothness: F): V3 {
    const out = vec3(0).toVar();
    // A uniform branch: dry ground pays nothing.
    If(this.wetness.greaterThan(0), () => {
      const x = float(1).sub(max(dot(normal, view), 0));
      const fresnel = x.mul(x).mul(x.mul(x)).mul(0.6).add(0.04);
      out.assign(sky.mul(fresnel.mul(this.wetness).mul(smoothness)));
    });
    return out as unknown as V3;
  }

  /**
   * Glints on sunlit snow (radiance to add to the shaded surface). The
   * surface, seen along the axis its facet faces most, is cut into cells a
   * few pixels wide, a power of two of the pixel footprint, so the points
   * stay small at any distance; each cell holds one crystal whose normal
   * strays from the facet's by a hash of the cell. The crystal
   * lights when it mirrors the sun to the camera within about 5°, so points
   * switch on and off as the camera moves and stand still when it does not,
   * and they crowd where the view meets the sun's reflection: looking toward
   * a low sun. A glint is a point about a pixel across on screen, whatever
   * the angle the snow is seen at. They take the sunlight's color and
   * strength, so there are none in shadow or under cloud, and fade out with
   * distance. One hash per snow fragment in range, behind a branch.
   */
  snowSparkle(i: SparkleInputs): V3 {
    const out = vec3(0).toVar();
    const sunlit = max(i.sunlight.x, i.sunlight.y);
    If(
      i.snow
        .greaterThan(0.5)
        .and(this.sparkle.greaterThan(0))
        .and(i.distance.lessThan(SPARKLE_RANGE))
        .and(sunlit.greaterThan(1e-3)),
      () => {
        const size = exp2(ceil(log2(max(i.footprint.mul(SPARKLE_CELL_PIXELS), SPARKLE_MIN_CELL))));
        // Cells on the plane across the normal's largest axis: a lattice in space would
        // band the glints where a facet cuts through its layers.
        const a = abs(i.normal);
        const major = a.x.greaterThan(max(a.y, a.z));
        const second = a.y.greaterThan(a.z);
        const onPlane = (v: V3) => select(major, v.yz, select(second, v.xz, v.xy));
        const q = onPlane(i.wrapped.div(size) as V3);
        const plane = select(major, float(1), select(second, float(2), float(3)));
        const cell = floor(q);
        // The hash wants small integers: the pattern repeats every 256 cells.
        const h = hash3(vec3(cell.sub(floor(cell.div(256)).mul(256)), plane) as V3);
        const stray = vec3(h, fract(h.mul(57.31)), fract(h.mul(113.7)))
          .sub(0.5)
          .mul(2 * SPARKLE_SPREAD);
        const crystal = normalize(i.normal.add(stray));
        const mirror = dot(crystal, normalize(i.view.add(i.sun)));
        const glint = smoothstep(SPARKLE_COS[0], SPARKLE_COS[1], mirror);
        // A point about a pixel across on screen. Seen at a grazing angle a cell is wide and
        // flat, and a round point on the ground would be a dash: the point is narrow across
        // the view (a little over a pixel) and as long along it as that takes.
        const toward = onPlane(i.view);
        const along = toward.div(max(length(toward), 1e-4));
        const offset = fract(q).sub(0.5);
        const across = abs(offset.x.mul(along.y).sub(offset.y.mul(along.x)));
        const depth = abs(dot(offset, along));
        const half = clamp(i.footprint.div(size).mul(SPARKLE_POINT_PIXELS / 2), 0.15, 0.35);
        const reach = min(half.div(max(dot(i.normal, i.view), 0.05)), 0.5);
        const point = float(1)
          .sub(smoothstep(half.mul(0.5), half, across))
          .mul(float(1).sub(smoothstep(reach.mul(0.5), reach, depth)));
        const near = smoothstep(SPARKLE_RANGE, SPARKLE_RANGE * 0.4, i.distance);
        // Stronger at low sun, and none on facets that face away from it.
        const low = float(1).sub(max(dot(i.up, i.sun), 0).mul(0.6));
        const facing = smoothstep(0, 0.12, dot(i.normal, i.sun));
        out.assign(
          i.sunlight.mul(
            glint
              .mul(i.fullSun ?? float(1))
              .mul(point)
              .mul(near)
              .mul(low)
              .mul(facing)
              .mul(i.snow)
              .mul(this.sparkle)
              .mul(SPARKLE_GAIN),
          ),
        );
      },
    );
    return out as unknown as V3;
  }

  /**
   * How much of a point is farmland, 0..1: settled land (the
   * world graph's habitability from 0.25 to 0.45, as the map's farmland)
   * in farmable biomes, on flat (under about 5–9°) lowland
   * (Earth-like elevation under about 1.2–1.8 km). Faceted, whole faces are
   * fields or not, dithered by the jitter.
   */
  farmCover(settled: F, farmable: F, steep: F, elevation: F, jitter: F, faceted: F): F {
    const m = smoothstep(0.25, 0.45, settled)
      .mul(farmable)
      .mul(smoothstep(0.16, 0.08, steep))
      .mul(smoothstep(1800, 1200, elevation))
      .mul(this.farmland);
    const smooth = smoothstep(0.35, 0.65, m);
    const face = step(0.5, m.add(jitter.sub(0.5).mul(0.3)));
    return mix(smooth, face, faceted) as F;
  }

  /**
   * The crop color of the field at wrapped position `p`: wheat, fallow, green
   * crop or pasture, with more wheat on drier land, and ±6% per field. Where
   * the footprint (facet size or pixel) outgrows the fields, the colors draw
   * toward their mean, so distant faces do not speckle.
   */
  fieldColor(p: V3, moisture: F, footprint: F): V3 {
    return this.field(p, moisture, footprint).color;
  }

  /**
   * The field at wrapped position `p`: its crop color (`fieldColor`), its crop
   * as an index (0 wheat, 1 fallow, 2 green crop, 3 pasture) and a second hash
   * in [0, 1] for the heading of its rows.
   */
  field(p: V3, moisture: F, footprint: F): { color: V3; crop: F; heading: F } {
    // The field at sea-level point p, with the integer hash the CPU's hedgerows share
    // fields are cells of a Voronoi diagram on the sea-level sphere.
    const seed = this.fieldSeed as unknown as Node<'uint'>;
    const cell = fieldCellNode(p, seed);
    const h = cellHashNode(cell, seed.bitXor(uint(SEED_CROP)) as Node<'uint'>).toVar();
    const r = hashBitsNode(h as unknown as Node<'uint'>, 0);
    const heading = hashBitsNode(h as unknown as Node<'uint'>, 10);
    const wheatShare = mix(float(0.45), float(0.2), clamp(moisture.mul(1.5), 0, 1));
    const fallowEnd = wheatShare.add(0.15);
    const greenEnd = fallowEnd.add(0.25);
    const crop = select(
      r.lessThan(wheatShare),
      this.wheat,
      select(
        r.lessThan(fallowEnd),
        this.fallow,
        select(r.lessThan(greenEnd), this.greenCrop, this.pasture),
      ),
    );
    const varied = crop.mul(fract(r.mul(53.7)).sub(0.5).mul(0.12).add(1));
    const crops = [this.wheat, this.fallow, this.greenCrop, this.pasture] as unknown as V3[];
    const mean = crops[0]!.add(crops[1]!).add(crops[2]!).add(crops[3]!).mul(0.25);
    const blur = smoothstep(FIELD_CELL * 0.5, FIELD_CELL * 3, footprint).mul(0.6);
    const index = select(
      r.lessThan(wheatShare),
      float(0),
      select(r.lessThan(fallowEnd), float(1), select(r.lessThan(greenEnd), float(2), float(3))),
    );
    return { color: mix(varied, mean, blur) as V3, crop: index as F, heading: heading as F };
  }

  /** Surface temperature (°C) today at a height (m) and direction, from the climate sample. */
  surfaceTemperature(climate: V4, height: F, up: V3): F {
    // Earth-like elevation over the valley floor in the texel's w.
    const hRef = earthElevationNode(height, climate.w, this.reliefScale);
    const mean = climate.x.sub(hRef.mul(LAPSE_RATE));
    // Northern summer peaks at WARMEST_PHASE; the south half a year later.
    const hemisphere = clamp(up.y.mul(20), -1, 1);
    const seasonal = cos(this.seasonPhase.sub(WARMEST_PHASE).mul(2 * Math.PI)).mul(hemisphere);
    return mean.add(climate.y.mul(seasonal)).add(this.temperatureOffset) as F;
  }

  /**
   * Detail noise in [-1, 1], faded where its cells are smaller than a few
   * footprints: meters per pixel by default (fwidth of the wrapped position),
   * or the facet size, so that noise sampled at face centers stays coarser
   * than the faces.
   */
  detailNoise(wrapped: V3, footprint: F = length(fwidth(wrapped)) as F): F {
    let n: F = float(0);
    let total = 0;
    for (const [cell, weight] of [
      [256, 0.5],
      [64, 0.3],
      [16, 0.2],
    ] as const) {
      const visible = smoothstep(2, 6, float(cell).div(max(footprint, 1e-3)));
      n = n.add(periodicValueNoise(wrapped, cell).mul(weight).mul(visible)) as F;
      total += weight;
    }
    return n.div(total) as F;
  }

  /**
   * Which of `shades` ground shades a face takes, as an albedo
   * multiplier. Steep, high and dry faces lean pale; wet ones dark; the
   * low-frequency noise makes patches several faces wide, and the per-face
   * jitter breaks their edges along facets.
   */
  faceShade(noise: F, steep: F, height: F, climate: V4, jitter: F): V3 {
    const elevation = earthElevationNode(height, climate.w, this.reliefScale);
    const score = float(0.5)
      .add(noise.mul(0.9))
      .add(clamp(steep.mul(0.5), 0, 0.25))
      .add(clamp(elevation.div(8000), -0.05, 0.2))
      .sub(climate.z.sub(0.4).mul(0.3))
      .add(jitter.sub(0.5).mul(0.35));
    const n = max(this.shades, 2);
    const k = clamp(floor(score.mul(n)), 0, n.sub(1));
    return mix(this.shadeDark, this.shadePale, k.div(n.sub(1))) as V3;
  }

  /**
   * Rock cover 0..1 on steep ground (about 19° to 35°): physical slope, since
   * landforms keep Earth's slopes. Faceted, a face is all rock
   * or none, switching at about 27° with the noise and jitter dithering the
   * line along facets; smooth, it blends.
   */
  rockCover(
    steep: F,
    noise: F,
    jitter: F,
    faceted: F,
    vegetated: F = float(0) as F,
    soft: F = float(0) as F,
    edge: { ring: F; rag: F } = { ring: float(0) as F, rag: float(0) as F },
  ): F {
    // Warm, wet slopes hold soil and woods to about 44°.
    const lift = vegetated.mul(0.45);
    const smooth = smoothstep(lift.add(0.35), lift.add(0.7), steep.add(noise.mul(0.15)));
    const face = step(lift.add(0.52), steep.add(noise.mul(0.15)).add(jitter.sub(0.5).mul(0.12)));
    // On soft ground (WP-2.42b) the edge is ragged by `edge.rag` and steps through a ring of
    // scree `edge.ring` wide (both in units of the decision).
    const x = steep.add(noise.mul(0.15)).add(edge.rag);
    const ringed = max(
      step(lift.add(0.52).sub(edge.ring), x).mul(SOFT_EDGE.thinRock),
      step(lift.add(0.52), x),
    );
    return mix(smooth, mix(face, ringed, soft), faceted) as F;
  }

  /** The decision `rockCover` thresholds, for its edge's width in meters (WP-2.42b). */
  rockDecision(steep: F, noise: F): F {
    return steep.add(noise.mul(0.15)) as F;
  }

  /**
   * Snow cover 0..1 from the surface temperature (°C), slope and moisture:
   * below about 0 °C, not on faces steeper than about 30–45°,
   * thin in deserts. Faceted, a face is
   * snow-covered or bare, switching where the smooth cover would be half
   * (about −2.5 °C on gentle, wet ground), dithered by the jitter.
   */
  snowCover(
    t: F,
    steep: F,
    moisture: F,
    jitter: F,
    faceted: F,
    patch: F = float(0) as F,
    soft: F = float(0) as F,
    edge: { ring: F; rag: F } = { ring: float(0) as F, rag: float(0) as F },
  ): F {
    const smooth = this.snowSmooth(t, steep, moisture);
    // Near the snow line, `patch` (low-frequency noise) leaves patches of
    // snow and bare ground several faces wide, and the jitter roughens their edges along
    // facets, so the line is a patchy band hundreds of meters wide rather than a contour.
    const face = step(0.5, smooth.add(patch).add(jitter.sub(0.5).mul(SNOW_DITHER)));
    // On soft ground (WP-2.42b) the edge follows the noise, ragged by `edge.rag`, through a
    // ring of thin snow `edge.ring` wide (both in units of the decision) before the full cover.
    const x = smooth.add(patch).add(edge.rag);
    const ringed = max(step(float(0.5).sub(edge.ring), x).mul(SOFT_EDGE.thin), step(0.5, x));
    return mix(smooth, mix(face, ringed, soft), faceted) as F;
  }

  /** Snow's smooth cover 0..1 (`snowCover` without its per-face or soft edge). */
  snowSmooth(t: F, steep: F, moisture: F): F {
    const cold = smoothstep(0, -5, t);
    // Snow slides off faces steeper than about 30–45°: high ranges show rock.
    const sticks = float(1).sub(smoothstep(0.55, 1.0, steep));
    const wetEnough = smoothstep(0.03, 0.2, moisture);
    return cold.mul(sticks).mul(wetEnough) as F;
  }

  /**
   * The drifts' height on soft snow at wrapped position `wrapped`, −1..1 (`SNOW_DRIFTS`, as
   * `driftGradient` tilts the normal), faded with its octaves.
   */
  drift(wrapped: V3, footprint: F): F {
    let h: F = float(0) as F;
    let total = 0;
    SNOW_DRIFTS.forEach((o, k) => {
      const shift = vec3(0.37, 0.71, 0.13).mul(o.cell * (k + 1));
      const visible = smoothstep(2, 6, float(o.cell).div(max(footprint, 1e-3)));
      h = h.add(
        periodicValueNoise(wrapped.add(shift) as V3, o.cell).mul(visible.mul(o.height)),
      ) as F;
      total += o.height;
    });
    return h.div(total).mul(this.drifts) as F;
  }

  /**
   * The gradient (m per m) of the drifts on soft snow at wrapped position `wrapped`
   * (`SNOW_DRIFTS`), each octave faded where its cells shrink under a few pixels of
   * `footprint` (m). Analytic: it may run in a branch.
   */
  driftGradient(wrapped: V3, footprint: F): V3 {
    let g: V3 = vec3(0) as V3;
    SNOW_DRIFTS.forEach((o, k) => {
      // Shifted off the detail noise's lattice of the same cell.
      const shift = vec3(0.37, 0.71, 0.13).mul(o.cell * (k + 1));
      const visible = smoothstep(2, 6, float(o.cell).div(max(footprint, 1e-3)));
      g = g.add(
        periodicValueNoiseGradient(wrapped.add(shift) as V3, o.cell).mul(visible.mul(o.height)),
      ) as V3;
    });
    return g.mul(this.drifts) as V3;
  }

  /**
   * Cragginess 0..1 (WP-2.42, P-029, D-227): how far the ground keeps its carved facets, from
   * the face's steepness (tan of its physical slope), the rock's hardness, the youth of its
   * range, layered dry rock and glacial ground, softened by the cover that rounds it where
   * it can hold the slope: snow, grass on warm, wet ground, fields and the forest floor.
   * Read at the face's center, so it is one value per face.
   */
  cragginess(i: CragInputs): F {
    const c = CRAG;
    const steep = i.steep;
    const hard = i.rock.w;
    const young = float(1).sub(i.rock.z);
    // Steep ground is crag, sooner on hard rock and later on soft.
    const shift = hard.sub(0.5).mul(-c.hardShift);
    const slope = smoothstep(shift.add(c.steep[0]), shift.add(c.steep[1]), steep);
    // Young ranges, layered dry rock and glacial ground stay carved on moderate slopes.
    const youth = young.mul(smoothstep(c.young[0], c.young[1], steep)).mul(c.youngWeight);
    const strata = i.rock.y
      .mul(smoothstep(0.3, 0.75, i.landform.x))
      .mul(smoothstep(c.strata[0], c.strata[1], steep));
    const ice = i.landform.y.mul(smoothstep(c.ice[0], c.ice[1], steep)).mul(c.iceWeight);
    const carved = max(max(slope, youth), max(strata, ice));
    // Soft cover, each up to the slope it holds.
    const t = this.surfaceTemperature(i.climate, i.height, i.up);
    const snow = smoothstep(c.snowT[0], c.snowT[1], t).mul(
      float(1).sub(smoothstep(c.snowHolds[0], c.snowHolds[1], steep)),
    );
    const annualMean = i.climate.x.sub(
      earthElevationNode(i.height, i.climate.w, this.reliefScale).mul(LAPSE_RATE),
    );
    const grass = smoothstep(0.3, 0.55, i.climate.z)
      .mul(smoothstep(3, 10, annualMean))
      .mul(float(1).sub(smoothstep(c.grassHolds[0], c.grassHolds[1], steep)));
    const fields = i.landform.z
      .mul(smoothstep(0.25, 0.45, i.settled))
      .mul(float(1).sub(smoothstep(c.fieldsHold[0], c.fieldsHold[1], steep)));
    const understory = i.forest.mul(
      float(1).sub(smoothstep(c.forestHolds[0], c.forestHolds[1], steep)),
    );
    const soft = float(1)
      .sub(snow.mul(c.snowSoftens))
      .mul(float(1).sub(grass.mul(c.grassSoftens)))
      .mul(float(1).sub(fields))
      .mul(float(1).sub(understory.mul(c.forestSoftens)));
    return clamp(carved.mul(soft), 0, 1) as F;
  }

  /**
   * The facet band of a cragginess (WP-2.42): 0 soft (the smooth normal), 0.5 rounded (half
   * way to the face's) or 1 faceted, dithered across the bands' edges by the face's jitter.
   */
  facetBand(crag: F, jitter: F): F {
    return clamp(floor(crag.mul(3).add(jitter.sub(0.5).mul(CRAG.dither))), 0, 2).mul(0.5) as F;
  }

  /** The land albedo for a fragment. */
  albedo(i: LandInputs): V3 {
    return this.surface(i).albedo;
  }

  /**
   * The land albedo for a fragment, its snow cover 0..1 (for the sparkle), its
   * canopy cover 0..1 (a forest's crowns take no sheen from the rain), and its
   * rock cover and dryness 0..1 (for the micro-facets).
   */
  surface(i: LandInputs): {
    albedo: V3;
    snow: F;
    /** Snow, or the ice sheet's bare ice on soft ground: what the drifts tilt (WP-2.42b). */
    snowy: F;
    canopy: F;
    rock: F;
    dry: F;
    farm: F;
    crop: F;
    heading: F;
  } {
    // face, noise finer than a few facets would only speckle.
    const facets = (i.face?.faceted ?? this.facets) as F;
    const footprint = i.face
      ? (mix(length(fwidth(i.wrapped)), i.face.spacing, facets) as F)
      : undefined;
    const noise = this.detailNoise(i.wrapped, footprint).mul(this.detail);
    const moisture = i.climate.z;

    // Moisture: drier lighter and yellower, wetter darker and greener.
    let a: V3 = i.albedo.mul(
      mix(vec3(1.12, 1.06, 0.9), vec3(0.88, 0.97, 0.9), clamp(moisture.mul(1.6).sub(0.2), 0, 1)),
    ) as V3;
    // Detail: ±12% brightness, or one of a few shades per face.
    const continuous = vec3(noise.mul(0.12).add(1));
    const shadeMul = (
      i.face
        ? mix(
            continuous,
            this.faceShade(noise, length(i.slope), i.height, i.climate, i.face.jitter),
            facets,
          )
        : continuous
    ) as V3;
    a = a.mul(shadeMul) as V3;
    // Per face, or per pixel on soft ground (WP-2.42): rock, snow and fields still switch
    // crisply wherever the terrain is faceted at all, their edges following the noise rather
    // than the facets, undithered; only with the facets off (FACETS=0) do they blend.
    const faceted = (i.face ? facets : float(0)) as F;
    const crisp = (i.face ? this.facets : float(0)) as F;
    const jitter = (i.face ? mix(float(0.5), i.face.jitter, facets) : float(0.5)) as F;
    const steep = length(i.slope);

    // The field's crop and the heading of its rows, for the micro-facets' furrows.
    let farmed: F = float(0);
    const crop = float(3).toVar();
    const heading = float(0).toVar();
    // Farmland: a patchwork of crop colors on settled, flat lowland,
    // a field per Voronoi cell, faintly shaded per face. Only farmed points pay for
    // the cell search.
    if (i.settled && i.landform) {
      const elevation = earthElevationNode(i.height, i.climate.w, this.reliefScale);
      const farm = this.farmCover(i.settled, i.landform.z, steep, elevation, jitter, crisp);
      // Derivatives stay outside the branch.
      const fieldFootprint = (footprint ?? length(fwidth(i.wrapped))) as F;
      const field = vec3(0).toVar();
      If(farm.greaterThan(0), () => {
        const f = this.field(
          (i.fieldPoint ?? i.up.mul(this.radius)) as V3,
          moisture,
          fieldFootprint,
        );
        field.assign(f.color);
        crop.assign(f.crop);
        heading.assign(f.heading);
      });
      a = mix(a, field.mul(mix(vec3(1), shadeMul, 0.35)), farm) as V3;
      farmed = farm;
    }

    // Forest as dark canopy masses with a crisp edge: the density
    // is thresholded per fragment, so the edge follows its contour, not the mesh.
    // Shade by the annual mean temperature: conifers in the cold, rainforest in
    // the heat; a value shift (not a hue shift) breaks up large masses.
    let evergreen: F = float(0);
    let cover: F = float(0);
    if (i.forest) {
      const meanT = i.climate.x.sub(
        earthElevationNode(i.height, i.climate.w, this.reliefScale).mul(LAPSE_RATE),
      );
      const conifer = smoothstep(CONIFER_T[0], CONIFER_T[1], meanT);
      const tropical = smoothstep(18, 24, meanT);
      const shade = mix(
        mix(this.broadleafCanopy, this.coniferCanopy, conifer),
        this.rainforestCanopy,
        tropical,
      ).mul(noise.mul(0.18).add(1));
      const canopy = smoothstep(
        this.forestThreshold.sub(0.03),
        this.forestThreshold.add(0.03),
        i.forest.add(noise.mul(0.08)),
      ) as F;
      evergreen = max(conifer, tropical).mul(canopy) as F;
      cover = canopy;
      a = mix(a, shade, canopy) as V3;
    }

    // Vegetation browns as it cools (deciduous autumn and winter).
    const t = this.surfaceTemperature(i.climate, i.height, i.up).add(noise.mul(1.5));
    const green = clamp(a.y.sub(max(a.x, a.z)).mul(12), 0, 1);
    // Grass and the forest floor brown with the trees' turning.
    const autumn = smoothstep(12, 4, t).mul(green).mul(0.8).mul(float(1).sub(evergreen));
    a = mix(a, this.autumnColor.mul(noise.mul(0.2).add(1)), autumn) as V3;

    // Rock and snow switch per face when faceted, and blend otherwise.
    // Vegetation holds steeper slopes where it is warm and wet.
    const annualMean = i.climate.x.sub(
      earthElevationNode(i.height, i.climate.w, this.reliefScale).mul(LAPSE_RATE),
    );
    const vegetated = smoothstep(0.3, 0.55, moisture).mul(smoothstep(3, 10, annualMean)) as F;
    // Soft ground's edges (WP-2.42b): rock, snow and the ice sheet's bed step through a ring of
    // scree or thin snow, sized in meters from each decision's change per meter (derivatives
    // here, in uniform control flow), ragged by fine noise near the camera; snow and ice
    // darken in the drifts' hollows. The noises only where they show, faded under a few pixels.
    const soft = float(1).sub(faceted).mul(crisp).mul(this.softCover).toVar();
    const meters = max(footprint ?? length(fwidth(i.wrapped)), 1e-3);
    const ringOf = (decision: F) => {
      const perMeter = fwidth(decision).div(meters);
      return {
        ring: min(perMeter.mul(SOFT_EDGE.ringMeters), SOFT_EDGE.maxRing).mul(soft) as F,
        rag: min(perMeter.mul(SOFT_EDGE.ragMeters), SOFT_EDGE.maxRag) as F,
      };
    };
    const rockEdge = ringOf(this.rockDecision(steep, noise));
    const snowEdge = ringOf(this.snowSmooth(t, steep, moisture).add(noise.mul(SNOW_PATCH)) as F);
    const icy = smoothstep(SOFT_EDGE.iceBlue[0], SOFT_EDGE.iceBlue[1], i.albedo.z)
      .mul(smoothstep(SOFT_EDGE.iceTint[0], SOFT_EDGE.iceTint[1], i.albedo.z.sub(i.albedo.x)))
      .toVar();
    const rag = float(0).toVar();
    const hollow = float(0).toVar();
    If(soft.greaterThan(0).and(meters.lessThan(SOFT_EDGE.ragCell / 2)), () => {
      const fine = smoothstep(2, 6, float(SOFT_EDGE.ragCell).div(meters));
      rag.assign(periodicValueNoise(i.wrapped, SOFT_EDGE.ragCell).mul(fine));
    });
    If(soft.greaterThan(0).and(t.lessThan(0.5).or(icy.greaterThan(0))), () => {
      hollow.assign(this.drift(i.wrapped, meters as F));
    });
    const rock = this.rockCover(steep, noise, jitter, crisp, vegetated, soft, {
      ring: rockEdge.ring,
      rag: rag.mul(rockEdge.rag) as F,
    });
    // The ice sheet's bare ice, and its tone: darker in the hollows, grayer when steeper.
    const ice = icy.mul(float(1).sub(rock)).mul(soft).toVar();
    const softGray = float(1).sub(
      smoothstep(SOFT_EDGE.steep[0], SOFT_EDGE.steep[1], steep).mul(SOFT_EDGE.steepGray),
    );
    const softHollow = hollow.mul(SOFT_EDGE.hollows).add(1);
    // Three rock shades per face, or continuous noise.
    const rockShade = clamp(floor(noise.mul(0.8).add(jitter).mul(3)), 0, 2)
      .mul(0.18)
      .add(0.82);
    const rockTone = mix(noise.mul(0.25).add(1), rockShade, faceted);
    // Dry rock is layered and red: each stratum's cliff in one of the
    // sandstone shades, its foot in the shale; moist rock stays gray.
    const dryRock = i.landform
      ? smoothstep(0.3, 0.75, i.landform.x)
      : smoothstep(0.32, 0.14, moisture);
    const layer = i.height.div(STRATA_THICKNESS);
    const k = floor(layer);
    const inLayer = fract(layer);
    const pick = hash3(vec3(k, k.mul(0.37), 7));
    let cliff: V3 = this.cliffRock[0]! as unknown as V3;
    for (let c = 1; c < this.cliffRock.length; c++) {
      cliff = mix(cliff, this.cliffRock[c]!, step(c / this.cliffRock.length, pick)) as V3;
    }
    const banded = mix(this.slopeRock, cliff, smoothstep(0.08, 0.2, inLayer));
    // Dry ground below the cliffs takes the rock's tint too: talus and red sand.
    a = mix(a, a.mul(mix(vec3(1), vec3(1.08, 0.9, 0.74), dryRock.mul(0.6))), dryRock) as V3;
    a = mix(a, mix(this.rockColor, banded, dryRock).mul(rockTone), rock) as V3;
    a = mix(a, a.mul(softHollow.mul(softGray)), ice) as V3;
    // Rain darkens the ground, the rock and the canopy; snow stays as it is.
    a = this.wet(a);

    // Snow lies under evergreen canopy more than on it: forests stay dark in winter.
    const snow = this.snowCover(
      t,
      steep,
      moisture,
      jitter,
      crisp,
      noise.mul(SNOW_PATCH) as F,
      soft,
      { ring: snowEdge.ring, rag: rag.mul(snowEdge.rag) as F },
    ).mul(float(1).sub(evergreen.mul(0.6)));
    // Two snow shades per face: sunlit faces still differ, as in the reference board. Soft
    // snow varies with the detail noise, darkens in the drifts' hollows and grays a little on
    // steeper ground, so a snowfield reads as a surface under an overcast sky too.
    const softTone = noise.mul(SOFT_EDGE.tone).add(1).mul(softHollow).mul(softGray);
    const snowTone = mix(
      mix(float(1), softTone, soft),
      step(0.5, jitter).mul(0.06).add(0.94),
      faceted,
    );
    a = mix(a, this.snowColor.mul(snowTone), snow) as V3;

    return {
      albedo: mix(i.albedo, a, this.enabled) as V3,
      snow: snow.mul(this.enabled) as F,
      snowy: max(snow, ice.mul(float(1).sub(snow))).mul(this.enabled) as F,
      canopy: cover.mul(this.enabled) as F,
      rock: rock.mul(this.enabled) as F,
      dry: dryRock.mul(this.enabled) as F,
      farm: farmed.mul(this.enabled) as F,
      crop: crop as unknown as F,
      heading: heading as unknown as F,
    };
  }
}
