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
 * Every input is the pixel's own and every cover is chosen per pixel (WP-2.42c, D-230): the
 * ground is shaded smoothly everywhere, and rock, snow, the ice sheet's bare ice and fields
 * blend in through soft edges, so a change of level of detail moves an edge only as far as the
 * surface under it moves, and never reshuffles whole triangles.
 *
 * Two things ride on top:
 *
 * - wet ground: rain (`wetness`, from the weather at the camera) darkens and
 *   saturates everything but snow (`wet`), and flat or paved surfaces reflect
 *   a little sky at grazing angles (`wetSheen`);
 * - snow sparkle (`snowSparkle`): sunlit snow near the camera glints in small
 *   points that switch on and off as the camera moves.
 *
 * Snow (WP-2.42b) reads as a surface rather than a cutout: its edge steps through a
 * ring of thin snow, softened over a meter or a pixel and ragged by fine noise near the
 * camera; its albedo varies with the detail noise and grays on steeper ground; and the
 * terrain tilts its normal over drifts (`driftField`). Rock's edge steps through a ring of
 * scree the same way.
 */
import { Color, Vector2, Vector4 } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  asin,
  ceil,
  clamp,
  cos,
  cross,
  dFdx,
  dFdy,
  dot,
  exp2,
  float,
  floor,
  fract,
  fwidth,
  If,
  int,
  length,
  log2,
  max,
  min,
  mix,
  normalize,
  select,
  smoothstep,
  sin,
  sqrt,
  uint,
  vec2,
  vec3,
} from 'three/tsl';
import { LAPSE_RATE } from '../../../world/climate';
import {
  EXPOSURE,
  ROCK_BARE,
  ROCK_BARE_TABLE,
  ROCK_FACE_TABLE,
} from '../../../world/edits/exposure';
import { CONIFER_T, FIELD_CELL, SEED_CROP } from '../../../world/canopy';
import {
  cellHashNode,
  fieldCellNode,
  hashBitsNode,
  valueNoiseGradient,
  forestCoverNode,
} from '../../common/canopyNode';
import { latticeHashNode } from '../../common/latticeHash';
import { earthElevationNode } from '../../common/seasons';
import { WAVE_PERIOD } from '../water/waterShading';
import { WARMEST_PHASE } from '../../common/seasons';
import { snowLineShiftNode } from '../../common/snowLineNode';
import { SNOW_LINE } from '../../../world/snowLine';
import { RockPaint, smoothNoise } from './rockPaint';
import {
  bloomCoverNode,
  BLOOM_FAR,
  BLOOM_NEAR,
  bloomAt,
  bloomColorNode,
  bloomFlecksNode,
  BloomField,
  bloomNoiseNode,
  CLUSTER_CELL,
  DRIFT_CELL,
  growingSeason,
  localHalfNode,
  localYearNode,
  MEADOW_CELL,
  meadowShare,
  NODE_OPS,
  packSorts,
  BLOOM_PATTERN,
} from '../ground/bloom';
import { LOOK_SAND } from '../../../world/forms/formShape';
import { sceneArray, sceneUniform } from '../../common/sceneUniforms';

/** The most the snow line's shape can warm a place (°C): the vertex's early skip allows for it. */
export const SNOW_LINE_REACH = SNOW_LINE.noiseC + SNOW_LINE.exposureC + 0.01;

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
  /** Landform masks: aridity and glaciation, 0..1, and farmable biome, 0..1. */
  landform?: V3;
  /** How far the ground lies in a hollow, −1 (a rib) to 1 (WP-2.15a, `SNOW_HOLLOW`); 0 without. */
  hollow?: F;
  /** The talus fans' share of the ground, 0 to 1 (WP-2.15a, `FAN_RUBBLE`); 0 without. Its tone is `albedo`. */
  fan?: F;
  /** The world graph's habitability, 0..1: farmland lies on settled land. */
  settled?: F;
  /** How much of a settlement's ground lies here, 0..1: its banks are turfed (`TURFED`, P-065). */
  turfed?: F;
  /** The point on the sea-level sphere (m) for the field it lies in; default `up` times the radius. */
  fieldPoint?: V3;
  /** Distance from the camera (m): snow's finer patches fade with it (WP-2.45). */
  distance?: F;
  /**
   * The rock at the drawn surface (WP-2.74): the stratigraphic coordinate (m) and the rock code
   * (`TerrainInputs.strata`); without it rock is the plain gray.
   */
  strata?: Node<'vec2'>;
  /** Where rock codes meet (`TerrainInputs.contact`; WP-2.88): the other code, the code interpolated. */
  contact?: Node<'vec2'>;
  /**
   * The banks' exposure beside a road (`RoadShading.exposure`, WP-2.95b): the bank's own slope
   * (tan), how surely the pixel is on a cut, on a fill and on a cut's rock face, whether a fill
   * is broken rock, and the road's age. Absent off the terrain (the grass carpet's roots).
   */
  exposure?: { steep: F; cut: F; fill: F; rock: F; rubble: F; age: F };
}

/** What `LandShading.snowDepth` reads at a point of the drawn surface (WP-2.45). */
export interface SnowDepthInputs {
  /** The ground point relative to the camera (m). */
  at: V3;
  /** Unit radial direction. */
  dir: V3;
  /** The displayed height (m, true scale). */
  height: F;
  /** The drawn surface's unit normal (true scale). */
  normal: V3;
  /** The biome albedo (linear): the ice sheet's bed, told by its color. */
  albedo: V3;
  /** The point modulo the wave period (the fragment stage's `wrapped`). */
  wrapped: V3;
  /** The climate texture's sample at `dir`. */
  climate: V4;
  /** How far the ground lies in a hollow, −1 to 1 (WP-2.15a); 0 without. */
  hollow?: F;
  /** The world graph's habitability at `dir`, 0..1: no depth on settled land. */
  settled: F;
  /** Meters from the point to the nearest road's edge (`RoadShading.gap`), if roads are drawn. */
  roadGap?: () => F;
}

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

/** Weight of the detail noise in the farmland's decision: its edge wanders (WP-2.44, D-245). */
export const FARM_EDGE_NOISE = 0.12;

/** How far the ice sheet lifts rock's threshold of steepness (WP-2.44): rock from about 40°. */
export const ICE_ROCK_LIFT = 0.32;
/** Per unit of snow's darkening, how much each channel drops more: shade goes blue-gray. */
const SNOW_SHADE_TINT = [0.6, 0.25, -0.15] as const;

/** Weight of the low-frequency noise in the snow decision: patches of snow near the line. */
export const SNOW_PATCH = 0.5;

/**
 * Snow, ice and rock edges (WP-2.42b, smoothed in WP-2.42c): the edge's ring of thin snow or
 * scree, its width on the ground (m; at most `maxRing` of the decision) and its cover; the
 * softening of each step, over `blurMeters` on the ground or `blurPixels` of a pixel, whichever
 * is wider (at most `maxBlur` of the decision); the fine noise that rags the edge, its cell and
 * reach (m; at most `maxRag` of the decision); snow's albedo variation with the detail noise,
 * its and the ice's darkening in the drifts' hollows, and their graying on steeper ground (tan
 * of the slope over which they gray, and by how much); the ice sheet's bed, told by its color
 * (linear blue over `iceBlue`, bluer than red by `iceTint`).
 */
export const SOFT_EDGE = {
  ringMeters: 5,
  maxRing: 0.25,
  thin: 0.45,
  thinRock: 0.5,
  blurMeters: 0.8,
  blurPixels: 0.75,
  maxBlur: 0.5,
  ragCell: 8,
  ragMeters: 2.5,
  maxRag: 0.08,
  tone: 0.04,
  hollows: 0.06,
  steep: [0.08, 0.5],
  steepGray: 0.05,
  iceBlue: [0.45, 0.6],
  iceTint: [0.02, 0.1],
} as const;

/**
 * Drifts on snow and bare ice (WP-2.42b): octaves of periodic value noise as a height field the
 * terrain's normal follows, cell (m) and height (m, half the range), each faded where its
 * cells shrink under a few pixels and skipped below that. Slopes of about 10 to 15%: sunlit
 * sides of a snowfield differ.
 */
export const SNOW_DRIFTS = [
  { cell: 64, height: 3 },
  { cell: 16, height: 0.6 },
  { cell: 4, height: 0.12 },
] as const;

/**
 * How much harder the drifts shade than they stand: the shading normal tilts by the drifts'
 * gradient times this, while the drawn depth keeps the field's own heights (the drifts' slopes
 * of about 10–15% read too flat under the tone curve at a vista's distance, T-003's arc).
 */
export const DRIFT_SHADE_GAIN = 2;

/**
 * Snow's finer patches near the camera (WP-2.45, D-248). Within `range` (m: full inside the
 * first, none beyond the second, so the far snowlines keep WP-2.44's coarse cover) the snow's
 * decision takes what holds snow at the scale of meters to tens of meters, all fixed on the
 * ground in world space (the wrapped coordinate or the height), so a change of level of detail
 * does not reshuffle it:
 *
 * - `drawn`: within these distances (m) the steepness that sheds snow and bares rock is the drawn
 *   surface's own (the smooth normal, with the render detail's ribs and ledges) rather than the
 *   data's; at the finest levels near the camera it no longer changes with the level;
 * - `coarseCut`: the share of the coarse noise's weight (256 to 16 m, `SNOW_PATCH`) dropped near
 *   the camera, which made blotches hundreds of meters across;
 * - `noise`: fine noise (cells of 32, 16 and 8 m) at `patch` of the decision, where it is cold;
 * - knobs: small bare rocks poking through the snow, where the noise of cells `knobCells` (m)
 *   passes a threshold falling from `knob[0]` on gentle ground to `knob[1]` on steep ground,
 *   raised or lowered by `knobCluster` (cells of 64 m) so they gather; each bares rock;
 * - ledges: snow-dusted ledges on steep rock (steepness from `ledgeSteep[0]` to
 *   `ledgeSteep[1]`), bands along the contours every `ledgeSpacing` m of height (three sets), wandering by
 *   noise of `ledgeWarp` m and broken along their length by noise of `ledgeBreak` m;
 * - the lee: slopes facing downwind of the climate's prevailing wind (`prevailingWind` in
 *   world/climate.ts: trades, westerlies, polar easterlies) hold up to `lee` more of the decision
 *   and windward slopes as much less, on slopes steeper than `leeSteep`.
 *
 * Every cell divides the wave period (`WAVE_PERIOD`), so the noise tiles with the wrapped
 * coordinate.
 */
export const SNOW_FINE = {
  range: [3000, 5500],
  coarseCut: 0.4,
  noise: [
    { cell: 32, weight: 0.5 },
    { cell: 16, weight: 0.33 },
    { cell: 8, weight: 0.17 },
  ],
  patch: 0.6,
  knobCells: [4, 2],
  knob: [0.8, 0.15],
  knobCluster: 64,
  knobSteep: [0.35, 0.9],
  ledgeSpacing: [17, 45],
  ledgeWarp: 64,
  ledgeBreak: 16,
  ledge: 0.45,
  ledgeSteep: [0.75, 1.1],
  lee: 0.15,
  leeSteep: [0.1, 0.45],
} as const;

/**
 * The snow's lip and blue shadow (WP-2.45, D-250): the snow's surface rises over `width` m inside
 * its edge to `height` m (`[steep, gentle]`: thin on steep ground and ledges, thicker on gentle
 * ground), rounded at the top, and the normal follows it, so an edge shows its thickness in the
 * light; the lip's face takes a blue shade (`face`), and the ground within `shadow` m outside the
 * edge a blue shadow (`shadowColor`, by `shadowStrength`). Drawn where `width` spans more than a
 * few pixels.
 */
export const SNOW_LIP = {
  width: 0.9,
  height: [0.2, 0.55],
  face: 0.5,
  faceColor: [0.7, 0.82, 1.0],
  shadow: 2,
  shadowColor: [0.5, 0.62, 0.9],
  shadowStrength: 0.7,
} as const;

/**
 * The snow and the ground's hollows (WP-2.15a, D-248; `GROUND_HOLLOW`, world/groundHollow.ts): in
 * a whole hollow the snow's decision reads the air `cold` °C colder, so gullies hold snow below
 * the snow line, and the ground `hold` (a share) less steep; on a rib it reads it warmer by as
 * much, and the wind takes up to `scour` of the decision on slopes from `steep[0]` to `steep[1]`.
 * A gully's walls shade its bed, so a whole hollow keeps only 1 − `shade` of its slope's exposure
 * (WP-2.80): the snow fills the gully rather than the one flank turned from the sun.
 * The value is the place's at every level of detail, so nothing moves as the levels change.
 */
export const SNOW_HOLLOW = {
  cold: 5,
  hold: 0.5,
  shade: 0.8,
  scour: 0.95,
  steep: [0.1, 0.4],
} as const;

/**
 * A talus fan's ground (WP-2.15a; `FAN_PAINT`, world/fineStamps.ts): the rubble of the wall it
 * lies under in one tone, its wall's own bed's (`RockPaint.rubble`), lighter by the first `lift`
 * where that is dark and by the second where it is light (between the luminances `light`), with
 * `mottle` of the detail noise and nothing of the rock and soil that show or not by the slope
 * round it. Along its edge the vertices' ground color goes over to the tone while the fan's share
 * is in `tone` (`cutInputs`), and the rock is covered over `cover`, after it: so the soil fades
 * into the rubble, and none of it shows between rubble and wall.
 */
export const FAN_RUBBLE = {
  lift: [1.6, 1.15],
  light: [0.04, 0.3],
  mottle: 0.06,
  tone: [0, 0.35],
  cover: [0.35, 0.9],
} as const;

/**
 * Banks inside a settlement (P-065): earth and turf up to a slope (tan) of `cliff[0]`, read by the
 * covers as no steeper than `steep`; from `cliff[1]` on the rock shows as elsewhere.
 */
export const TURFED = { steep: 0.4, cliff: [1.4, 2.2] as [number, number] };

/** What a hollow keeps of its slope's exposure to the sun. */
const openToSun = (hollow: F): F => float(1).sub(max(hollow, 0).mul(SNOW_HOLLOW.shade)) as F;

/**
 * Snow's depth near the camera (WP-2.45, D-249): the drawn surface rises where snow lies, in the
 * vertex stage (`LandShading.snowDepth`), by `ledge` m on steep ground to `deep` m on gentle
 * ground, plus `drift` m times the drifts' height (`SNOW_DRIFTS`' two coarser octaves) on gentle
 * ground; `seasonal` m at most where the snow does not last the year (the annual mean over
 * `lasting` °C: lowland winters, where towns, roads and props stand); none on settled land
 * (habitability from `settled[0]` to `settled[1]`) or within `road` m of a road's edge (full
 * from `road[1]`), nor within a town, village or hamlet near the eye (`town`: the shares of its
 * built-up radius, each with so many meters more, between which the depth comes in), whose own ground
 * is drawn over the snow. It tapers in over the vertex's snow decision `taper` (the edge's rounded lip)
 * and fades with distance over `range` (m). The ground itself never moves (Rule 12). The CPU twin
 * `snowDepthAt` (snowDepth.ts) reads the same constants (WP-2.47).
 */
export const SNOW_DEPTH = {
  range: [400, 1200],
  ledge: 0.25,
  deep: 0.6,
  drift: 0.5,
  gentle: [0.9, 0.25],
  seasonal: 0.12,
  lasting: [2, -3],
  settled: [0.2, 0.35],
  road: [2, 10],
  town: [1.05, 15, 1.5, 60],
  /** So many towns near the eye are known at once. */
  towns: 8,
  taper: [0.45, 0.68],
} as const;

/**
 * The ground round bare rock in the rock's hue (WP-2.74): from the first steepness (tan) to the
 * second, this share, less on vegetated ground; dry ground this share more on slopes over
 * `dryGround`; brightened by
 * `lift` over the ground's own brightness.
 */
export const ROCK_TALUS = {
  /** Slopes (rise over run) over which the ground below the faces takes the rock's hue. */
  steep: [0.55, 1.0] as [number, number],
  /** Dry ground takes `dry` more of it on slopes over these, so a grassy hillside stays grass. */
  dryGround: [0.3, 0.6] as [number, number],
  share: 0.5,
  vegetated: 0.6,
  dry: 0.35,
  lift: 1.0,
};

/**
 * A big form's ground (WP-2.155) is painted by where it lies on the form, not by its slope: the
 * ledges and benches of a wall are rock however flat they lie. The mesh carries the form's look
 * below zero in the forest density (`formsLook`: to `sand` a form is here, from there to 1 its
 * rock). Its beds stay flat but vary across the country by a smooth noise of `cell` m along the
 * ground and `up` m over it: they lie up to `shift` m higher or lower, so some are thicker and
 * others thinner, and are up to `tone` lighter or darker.
 */
export const FORM_PAINT = {
  sand: LOOK_SAND,
  /** From this look on, the slope and a road's cut no longer decide what is rock. */
  edge: 0.01,
  /** A pixel spans at most this much of a wall's height, per meter of its distance. */
  span: 0.002,
  /** A road's banks fade on a form between these footprints (m per pixel). */
  banks: [0.5, 1.5] as [number, number],
  /** The rock's edge, moved by the detail noise times this. */
  wander: 0.16,
  cell: 2200,
  up: 110,
  shift: 25,
  tone: 0.2,
};

/**
 * Where bare rock shows its bands (the WP-2.74 follow-up, D-447): a face from the first steepness
 * (tan; about 31°) to the second (about 50°), moved by the detail noise × `noise` and on dry land
 * by up to `arid` (thin regolith: faces from about 6°, whole from about 35°); off the faces
 * the rock reads as regolith and scree, its unit's color without bands (rockPaint.ts). Where
 * plants can grow (`grow`: moisture and the annual mean temperature, °C), soil holds `soilLift`
 * steeper and patches of the ground's own cover break the moderate rock up to `patches`, by the
 * detail noise over `patchNoise`. The bands fade where the snow's decision passes `snow`.
 */
export const ROCK_FACE = {
  steep: [0.6, 1.2] as [number, number],
  noise: 0.25,
  arid: 0.5,
  grow: { moisture: [0.12, 0.4] as [number, number], mean: [-4, 4] as [number, number] },
  soilLift: 0.12,
  patches: 0.6,
  patchNoise: [0.0, 0.5] as [number, number],
  snow: [0.3, 0.5] as [number, number],
};

/**
 * Where two rock codes meet (WP-2.88, D-450): the line between them is moved off the triangles'
 * middle by the detail noise × `wander` (in shares of the triangle, kept `edge` from its edges),
 * and both sides blend to the two columns' mean over `width` m either side, at least `pixels` px.
 */
export const ROCK_CONTACT = { wander: 0.4, edge: 0.1, width: 12, pixels: 1.5 };

/** sRGB hex to a linear color. */
function linearHex(h: number): Color {
  return new Color().setHex(h);
}

/** Hash of an integer lattice point in [0, 1), the same on every GPU and on the CPU (D-258). */
const hash3 = latticeHashNode;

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

/**
 * `periodicValueNoise` and its gradient (per meter) from one set of lattice hashes: the drifts
 * need both (WP-2.42c).
 */
export function periodicValueNoiseField(p: V3, cell: number): { value: F; gradient: V3 } {
  const period = WAVE_PERIOD / cell;
  const q = p.div(cell);
  const i = floor(q);
  const f = fract(q).toVar();
  const corners = new Map<string, F>();
  const at = (dx: number, dy: number, dz: number) => {
    const key = `${dx}${dy}${dz}`;
    let h = corners.get(key);
    if (!h) {
      const c = i.add(vec3(dx, dy, dz));
      h = hash3(c.sub(floor(c.div(period)).mul(period)) as V3).toVar() as unknown as F;
      corners.set(key, h);
    }
    return h;
  };
  const u = f.mul(f).mul(f.mul(-2).add(3));
  const x00 = mix(at(0, 0, 0), at(1, 0, 0), u.x);
  const x10 = mix(at(0, 1, 0), at(1, 1, 0), u.x);
  const x01 = mix(at(0, 0, 1), at(1, 0, 1), u.x);
  const x11 = mix(at(0, 1, 1), at(1, 1, 1), u.x);
  const value = mix(mix(x00, x10, u.y), mix(x01, x11, u.y), u.z)
    .mul(2)
    .sub(1) as F;
  return { value, gradient: valueNoiseGradient(at, f as V3).mul(2 / cell) as V3 };
}

/**
 * A cover's edge in units of its decision (WP-2.42c): the ring of thin cover below the
 * threshold, the softening of each step and the ragged noise added to the decision.
 */
export interface CoverEdge {
  ring: F;
  blur: F;
  rag: F;
}

/** An edge without ring or rag, softened a little: for covers drawn without derivatives. */
const PLAIN_EDGE: CoverEdge = { ring: float(0) as F, blur: float(0.05) as F, rag: float(0) as F };

/** Field lattice (m), from worldgen/canopy.ts since hedgerows follow the fields. */
export { FIELD_CELL };

/**
 * The forest floor near the camera (WP-2.54a, D-343). Under the closed canopy the ground took
 * the canopy's own green, the color a forest has from afar; near the camera it is the floor:
 * leaf or needle litter in patches of moss, more moss where the climate is wet, in the canopy's
 * shade with flecks of sun, and in the fringe outside the canopy's line the meadow darkens and
 * browns toward it, so the forest's edge is not a line on the ground. The grass carpet's roots
 * take the same color (D-304).
 */
export const FOREST_FLOOR = {
  /** The floor full within the first distance from the camera, the canopy's green past the second (m). */
  range: [1500, 4000] as const,
  /** The fringe outside the canopy's line, in forest density below its threshold. */
  fringe: 0.14,
  /** The share of the floor's color the meadow takes at the canopy's line. */
  fringeShare: 0.7,
  /** The canopy's shade on the floor, as a share of its albedo (the light draws no shadow of the crowns). */
  shade: 0.52,
  /** The floor's albedo share within the objects' shadow map, which draws the crowns' shade (D-363). */
  lifted: 1,
  /** Moss: its patches' cells (m), and its share in a dry and in a wet climate. */
  mossCells: [8, 2] as const,
  moss: [0.4, 0.9] as const,
  /** Sun flecks: from and to on the noise (−1..1) of 4 m cells, and their lift of the albedo. */
  fleck: { cell: 4, from: 0.35, to: 0.6, lift: 0.9 },
} as const;

/** The least warmth of a planted tree's summer (°C; `LandShading.plantedTemperature`). */
export const PLANTED_SUMMER = 14;

export class LandShading {
  /** 1 applies rock, snow, seasons and detail; 0 in debug color modes. */
  readonly enabled = sceneUniform(1);
  /** World relief scale. */
  readonly reliefScale = sceneUniform(0.157);
  /** Fraction of the year since the northern vernal equinox (calendar.seasonPhase). */
  readonly seasonPhase = sceneUniform(0.4);
  /** Shifts every surface temperature (°C), e.g. to preview a harsher winter. */
  readonly temperatureOffset = sceneUniform(0);
  /** Albedo detail-noise strength (0 = flat colors). */
  readonly detail = sceneUniform(1);
  /** Rock without a record (the sea floor's domains, no geology): one gray. */
  readonly rockColor = sceneUniform(new Color(0.13, 0.12, 0.105));
  /** Rock by the geological record, banded along the beds (WP-2.74). */
  readonly rockPaint = new RockPaint();
  /** The flowering meadows (WP-2.160b, bloom.ts): their switch and the places that add to them. */
  readonly bloom = new BloomField();
  /**
   * Per `RockKind` (WP-2.95b, D-591): the bare rock threshold (tan, 0.52 · √talus) and the slope
   * by which its face is whole (0.9 · tan faceDeg, at most 1.2); world/edits/exposure.ts.
   */
  private readonly rockKinds = sceneArray(
    ROCK_BARE_TABLE.map((b, k) => new Vector4(b, ROCK_FACE_TABLE[k]!, 0, 0)),
    'vec4',
  );
  /** 0 keeps the plain thresholds (0.52 and ROCK_FACE.steep) for every rock (`OFF=rockKinds`). */
  readonly byRock = sceneUniform(1);
  readonly snowColor = sceneUniform(new Color(0.82, 0.85, 0.9));
  /** Bare glacier ice (WP-2.44, D-247): blue, plainly not snow. */
  readonly iceColor = sceneUniform(new Color(0.36, 0.55, 0.68));
  /** Drifts on snow and bare ice (WP-2.42b): 1 as `SNOW_DRIFTS`, 0 none (`OFF=drifts`). */
  readonly drifts = sceneUniform(1);
  /**
   * The covers' edges (WP-2.42b): rock and snow edges through a ring, ragged near the camera,
   * and snow and ice toned; 0 plain soft edges without ring, rag or tone (`OFF=edges`).
   */
  readonly softCover = sceneUniform(1);
  readonly autumnColor = sceneUniform(new Color(0.24, 0.13, 0.04));
  /** Canopy shades from docs/visual-style.md: conifer, temperate broadleaf, rainforest. */
  readonly coniferCanopy = sceneUniform(linearHex(0x2c4434));
  readonly broadleafCanopy = sceneUniform(linearHex(0x3b5a33));
  readonly rainforestCanopy = sceneUniform(linearHex(0x2e5a2e));
  /** The forest floor (WP-2.54a, `FOREST_FLOOR`): 1 on, 0 the canopy's green as before (`OFF=floor`). */
  readonly forestFloor = sceneUniform(1);
  /**
   * 1 while the objects' shadow map draws the trees' shadows (WP-2.78, D-363): within its reach
   * the floor's painted shade eases off (from `shade` to `lifted`) and its painted flecks out, so
   * the crowns' own shadows and the real gaps between them carry the shade; past it, the paint.
   */
  readonly objectFloor = sceneUniform(0);
  /** The distances from the camera (m) over which the map's shadows fade out (`objectFloor`). */
  readonly objectFloorRange = sceneUniform(new Vector2(84, 114));
  /** The floor's leaf litter, needle litter and moss (sRGB in the palette's hex). */
  readonly leafLitter = sceneUniform(linearHex(0x5c4a34));
  readonly needleLitter = sceneUniform(linearHex(0x54452f));
  readonly floorMoss = sceneUniform(linearHex(0x4f5e2c));
  /** Forest density at which the canopy closes; the edge is sharp around it. */
  readonly forestThreshold = sceneUniform(0.42);
  /** Farmland on (1) or off (0), and the crop colors of Part I's palette. */
  readonly farmland = sceneUniform(1);
  readonly wheat = sceneUniform(linearHex(0xc8a85a));
  readonly greenCrop = sceneUniform(linearHex(0x6e8b3d));
  readonly fallow = sceneUniform(linearHex(0x8a6a45));
  readonly pasture = sceneUniform(linearHex(0x7f944f));
  /** Planet radius (m) and the world's canopy seed: fields on the sea-level sphere. */
  readonly radius = sceneUniform(1e6);
  readonly fieldSeed = sceneUniform(0, 'uint');
  /** Ground wetness 0..1 (WeatherState.wetness; the scene copies it each frame). */
  readonly wetness = sceneUniform(0);
  /** Snow sparkle strength (0 = off, 1 = default). */
  readonly sparkle = sceneUniform(1);
  /** Snow's finer patches near the camera (WP-2.45, `SNOW_FINE`): 1 on, 0 off (`OFF=snowPatches`). */
  readonly fineSnow = sceneUniform(1);
  /**
   * Snow's depth (WP-2.45, `SNOW_DEPTH`, `SNOW_LIP`): the drawn surface raised where snow lies
   * and the lip's light and blue shadow; 1 on, 0 off (`OFF=snowDepth`).
   */
  readonly snowDepthScale = sceneUniform(1);
  /** The settlements near the eye (unit direction, built-up radius in m; 0 none), for the depth. */
  readonly snowTowns = Array.from({ length: SNOW_DEPTH.towns }, () => new Vector4());
  private readonly snowTownsNode = sceneArray(this.snowTowns, 'vec4');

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
        const h = hash3(vec3(cell, plane) as V3);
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
   * (Earth-like elevation under about 1.2–1.8 km), blended in over a soft edge that `wander`
   * (the detail noise times `FARM_EDGE_NOISE`) moves.
   */
  farmCover(settled: F, farmable: F, steep: F, elevation: F, wander: F = float(0) as F): F {
    const m = smoothstep(0.25, 0.45, settled)
      .mul(farmable)
      .mul(smoothstep(0.16, 0.08, steep))
      .mul(smoothstep(1800, 1200, elevation))
      .mul(this.farmland);
    return smoothstep(0.35, 0.65, m.add(wander)) as F;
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
   * The temperature (°C) a planted tree's leaves follow: the surface's, raised where the local
   * summer stays under `PLANTED_SUMMER`, so that an orchard in cold land is green at midsummer
   * and turns with its own fall.
   */
  plantedTemperature(climate: V4, height: F, up: V3): F {
    const hRef = earthElevationNode(height, climate.w, this.reliefScale);
    const warmest = climate.x.sub(hRef.mul(LAPSE_RATE)).add(climate.y);
    return this.surfaceTemperature(climate, height, up).add(
      max(float(PLANTED_SUMMER).sub(warmest), 0),
    ) as F;
  }

  /**
   * Detail noise in [-1, 1], faded where its cells are smaller than a few
   * footprints: meters per pixel by default (fwidth of the wrapped position).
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
   * A cover's soft edge (WP-2.42c): 0 below `threshold` of the decision `x`, 1 above it, through
   * a ring of `thin` cover `edge.ring` wide below it; each step softened over `edge.blur` (all
   * in units of the decision).
   */
  softEdge(x: F, threshold: F | number, thin: number, edge: CoverEdge): F {
    const th = (typeof threshold === 'number' ? float(threshold) : threshold) as F;
    const blur = edge.blur.max(1e-4);
    const ringStart = th.sub(edge.ring);
    return max(
      smoothstep(ringStart.sub(blur), ringStart.add(blur), x).mul(thin),
      smoothstep(th.sub(blur), th.add(blur), x),
    ) as F;
  }

  /**
   * Rock cover 0..1 on steep ground, past about 27° (warm, wet slopes hold soil and woods to
   * about 44°): physical slope, since landforms keep Earth's slopes, its edge following the
   * detail noise through a ring of scree (`softEdge`).
   */
  rockCover(
    steep: F,
    noise: F,
    vegetated: F,
    edge: CoverEdge = PLAIN_EDGE,
    icy: F = float(0) as F,
    soil: F = float(0) as F,
    bare: F | number = ROCK_BARE,
  ): F {
    // The ice sheet buries all but its cliffs (WP-2.44, D-247): rock from about 40°. Where plants
    // can grow, soil holds a little steeper (`ROCK_FACE.soilLift`, D-447). The bare threshold is
    // the rock's own (WP-2.95b, D-591: 0.52 · √talus, 0.52 where no rock is known).
    const lift = max(vegetated.mul(0.45), icy.mul(ICE_ROCK_LIFT)).add(soil.mul(ROCK_FACE.soilLift));
    const x = this.rockDecision(steep, noise).add(edge.rag) as F;
    return this.softEdge(x, lift.add(bare) as F, SOFT_EDGE.thinRock, edge);
  }

  /**
   * The rock code a pixel takes where two meet in a triangle (WP-2.88, D-450). `contact` is the
   * other code round the triangle (flat) and the code interpolated over it: u, the share of the
   * higher code, crosses a threshold moved by the detail noise, so the line runs through the
   * triangles rather than along their edges and is the same on both triangles of an edge. Near the
   * line both sides go to the two columns' mean over `ROCK_CONTACT.width` m (and at least
   * `pixels` px), within the triangles that hold both codes, so no edge shows where the code
   * flips.
   */
  rockContact(
    strata: Node<'vec2'>,
    contact: Node<'vec2'>,
    noise: F,
    meters: F,
  ): { code: F; other: F; share: F } {
    const own = floor(strata.y.add(0.5));
    const other = floor(contact.x.add(0.5));
    const lo = min(own, other).toVar();
    const hi = max(own, other).toVar();
    const two = hi.greaterThan(lo.add(0.5)).toVar();
    const u = clamp(contact.y.sub(lo).div(max(hi.sub(lo), 1)), 0, 1).toVar();
    // u's change per pixel, here in uniform control flow.
    const du = fwidth(u).toVar();
    const K = ROCK_CONTACT;
    const th = clamp(noise.mul(K.wander).add(0.5), K.edge, 1 - K.edge).toVar();
    // The blend's half width in u: meters over meters per unit of u, at least a few pixels,
    // and inside the triangle (u stays from the threshold by at least `edge` at its edges).
    const half = min(
      max(du.mul(K.width).div(max(meters, 1e-3)), du.mul(K.pixels)),
      min(th, float(1).sub(th)).mul(0.9),
    );
    const d = abs(u.sub(th));
    const share = select(two, float(1).sub(smoothstep(0, max(half, 1e-5), d)), float(0));
    const code = select(two.and(u.greaterThan(th)), hi, lo);
    return {
      code: select(two, code, own) as F,
      other: select(code.equal(hi), lo, hi) as F,
      share: share as F,
    };
  }

  /** The decision `rockCover` thresholds, for its edge's width in meters (WP-2.42b). */
  rockDecision(steep: F, noise: F): F {
    return steep.add(noise.mul(0.15)) as F;
  }

  /**
   * Snow cover 0..1 from the surface temperature (°C), slope and moisture: below about 0 °C,
   * not on ground steeper than about 30–45°, thin in deserts. Near the snow line `patch`
   * (low-frequency noise) leaves patches of snow and bare ground, so the line is a patchy band
   * rather than a contour; the edge steps through a ring of thin snow (`softEdge`).
   */
  snowCover(
    t: F,
    steep: F,
    moisture: F,
    patch: F = float(0) as F,
    edge: CoverEdge = PLAIN_EDGE,
    icy: F = float(0) as F,
    hollow?: F,
  ): F {
    const x = this.snowSmooth(t, steep, moisture, icy, hollow).add(patch).add(edge.rag) as F;
    return this.softEdge(x, 0.5, SOFT_EDGE.thin, edge);
  }

  /**
   * The snow line's shift of the temperature (°C) at a point of the ground (WP-2.80, D-370,
   * `snowLineShift` in world/snowLine.ts): the slope's exposure and the low-frequency noise;
   * without a slope (a tree's crown), the noise alone.
   */
  snowLineShift(i: { up: V3; slope?: V3 | null; fieldPoint?: V3; hollow?: F }): F {
    const open = i.hollow ? openToSun(i.hollow) : float(1);
    return snowLineShiftNode(
      (i.fieldPoint ?? i.up.mul(this.radius)) as V3,
      i.up,
      i.slope ? (i.slope.mul(open) as V3) : null,
      this.fieldSeed as unknown as Node<'uint'>,
    );
  }

  /** Snow's smooth cover 0..1 (`snowCover`'s decision without its patches or edge). */
  snowSmooth(t0: F, steep0: F, moisture: F, icy: F = float(0) as F, hollow?: F): F {
    // Hollows hold snow and ribs lose it (`SNOW_HOLLOW`); the ice sheet's firn lies over both.
    const H = hollow ? hollow.mul(float(1).sub(icy)) : null;
    const t = H ? t0.sub(H.mul(SNOW_HOLLOW.cold)) : t0;
    const steep = H ? steep0.mul(float(1).sub(max(H, 0).mul(SNOW_HOLLOW.hold))) : steep0;
    const cold = smoothstep(0, -5, t);
    // Snow slides off faces steeper than about 30–45°: high ranges show rock.
    const sticks = float(1).sub(smoothstep(0.55, 1.0, steep));
    // A desert's ground stays bare, but the ice sheet is snow however dry its air: firn over
    // the ice, which never melts (WP-2.44, D-247).
    const wetEnough = max(smoothstep(0.03, 0.2, moisture), icy);
    const x = cold.mul(sticks).mul(wetEnough);
    if (!H) return x as F;
    const wind = smoothstep(SNOW_HOLLOW.steep[0], SNOW_HOLLOW.steep[1], steep0);
    return x.sub(min(H, 0).negate().mul(SNOW_HOLLOW.scour).mul(wind)) as F;
  }

  /**
   * The drifts on snow and bare ice at wrapped position `wrapped` (`SNOW_DRIFTS`): their height,
   * −1..1, and their gradient (m per m), each octave faded where its cells shrink under a few
   * pixels of `footprint` (m) and not computed below that. Analytic: it may run in a branch.
   */
  driftField(wrapped: V3, footprint: F): { height: F; gradient: V3 } {
    const h = float(0).toVar();
    const g = vec3(0).toVar();
    let total = 0;
    SNOW_DRIFTS.forEach((o, k) => {
      // Shifted off the detail noise's lattice of the same cell.
      const shift = vec3(0.37, 0.71, 0.13).mul(o.cell * (k + 1));
      const visible = smoothstep(2, 6, float(o.cell).div(max(footprint, 1e-3))).toVar();
      If(visible.greaterThan(0), () => {
        const n = periodicValueNoiseField(wrapped.add(shift) as V3, o.cell);
        h.addAssign(n.value.mul(visible.mul(o.height)));
        g.addAssign(n.gradient.mul(visible.mul(o.height)));
      });
      total += o.height;
    });
    return {
      height: h.div(total).mul(this.drifts) as unknown as F,
      gradient: g.mul(this.drifts) as unknown as V3,
    };
  }

  /**
   * How much a slope lies in the lee of the prevailing wind, −1 (windward) to 1 (lee), 0 on level
   * ground (WP-2.45): the downhill direction of `slope` (the surface's gradient, m per m) against
   * the climate's prevailing surface wind at `up`'s latitude, as `prevailingWind`
   * (world/climate.ts) has it.
   */
  leeOf(slope: V3, up: V3): F {
    const lat = asin(clamp(up.y, -1, 1)).mul(180 / Math.PI);
    const a = abs(lat);
    const s = select(lat.lessThan(0), float(-1), float(1));
    const trades = vec3(
      cos(a.div(30).mul(Math.PI / 2)).mul(-0.8),
      s.mul(-0.4).mul(sin(a.div(30).mul(Math.PI))),
      0,
    );
    const tw = a.sub(30).div(30);
    const westerlies = vec3(sin(tw.mul(Math.PI)), s.mul(0.3).mul(sin(tw.mul(Math.PI))), 0);
    const tp = a.sub(60).div(30);
    const polar = vec3(sin(tp.mul(Math.PI)).mul(-0.5), s.mul(-0.2).mul(sin(tp.mul(Math.PI))), 0);
    const w = select(a.lessThan(30), trades, select(a.lessThan(60), westerlies, polar));
    const east = normalize(cross(vec3(0, 1, 0), up).add(vec3(1e-6, 0, 0)));
    const north = cross(up, east);
    const wind = east.mul(w.x).add(north.mul(w.y));
    const downhill = slope.negate().sub(up.mul(dot(slope.negate(), up)));
    return dot(downhill.div(max(length(downhill), 1e-6)), wind) as F;
  }

  /**
   * Snow's finer patches (WP-2.45, `SNOW_FINE`): what the snow's decision gains or loses near the
   * camera (`snow`: the fine noise and the snow-dusted ledges on steep rock where it is cold,
   * `coldWet` 0..1) and the knobs' bare rock (`knob`, 0..1, which the caller draws over the snow), each faded where its
   * cells shrink under a few pixels of `footprint` (m), all times `near` (0..1). Everything is a
   * function of the place (`wrapped`, the height), so it holds across levels of detail. No
   * derivatives: it runs in a branch.
   */
  snowFineTerms(
    wrapped: V3,
    footprint: F,
    steep: F,
    height: F,
    coldWet: F,
    near: F,
  ): { snow: F; knob: F } {
    const snow = float(0).toVar();
    const knob = float(0).toVar();
    If(near.greaterThan(0), () => {
      const m = max(footprint, 1e-3);
      const visible = (cell: number) => smoothstep(2, 6, float(cell).div(m));
      // Each layer off the others' lattices (and the detail noise's) by its own shift.
      const at = (cell: number, k: number) =>
        wrapped.add(vec3(0.61, 0.17, 0.89).mul(cell * (k + 3))) as V3;
      let n: F = float(0);
      let total = 0;
      SNOW_FINE.noise.forEach((o, k) => {
        n = n.add(
          periodicValueNoise(at(o.cell, k), o.cell).mul(visible(o.cell).mul(o.weight)),
        ) as F;
        total += o.weight;
      });
      // Knobs: small rocks through the snow, more on steeper ground, gathered by a coarser noise.
      const [k0, k1] = SNOW_FINE.knobCells;
      const knobNoise = periodicValueNoise(at(k0, 4), k0)
        .mul(0.65)
        .add(periodicValueNoise(at(k1, 5), k1).mul(visible(k1).mul(0.35)));
      const cluster = periodicValueNoise(at(SNOW_FINE.knobCluster, 6), SNOW_FINE.knobCluster);
      const threshold = mix(
        float(SNOW_FINE.knob[0]),
        float(SNOW_FINE.knob[1]),
        smoothstep(SNOW_FINE.knobSteep[0], SNOW_FINE.knobSteep[1], steep),
      ).sub(cluster.mul(0.25));
      // A firm edge, softened over a few pixels (crisper ones aliased into dashes at a grazing view).
      const blur = max(m.mul(0.25), 0.08);
      const knobs = smoothstep(threshold.sub(blur), threshold.add(blur), knobNoise).mul(
        visible(k0),
      );
      // Ledges: bands along the contours on steep rock, wandering and broken along their length,
      // at three spacings, each faded where its bands shrink under a few pixels.
      let ledges: F = float(0);
      SNOW_FINE.ledgeSpacing.forEach((spacing, k) => {
        const band = fract(
          height
            .div(spacing)
            .add(periodicValueNoise(at(SNOW_FINE.ledgeWarp, 7 + k), SNOW_FINE.ledgeWarp).mul(0.45)),
        );
        // Treads of varying width, broken along their length.
        const width = clamp(
          periodicValueNoise(at(SNOW_FINE.ledgeBreak, 11 + k), SNOW_FINE.ledgeBreak)
            .mul(0.3)
            .add(0.24),
          0.08,
          0.45,
        );
        const tread = smoothstep(0, 0.05, band).mul(smoothstep(width, width.mul(0.6), band));
        const unbroken = smoothstep(
          -0.05,
          0.25,
          periodicValueNoise(
            at(SNOW_FINE.ledgeBreak * 4 ** k, 9 + k),
            SNOW_FINE.ledgeBreak * 4 ** k,
          ),
        );
        ledges = max(
          ledges,
          tread.mul(unbroken).mul(smoothstep(8, 20, float(spacing).div(m))),
        ) as F;
      });
      // Some faces hold many, others few: gathered by a coarser noise.
      ledges = ledges
        .mul(smoothstep(SNOW_FINE.ledgeSteep[0], SNOW_FINE.ledgeSteep[1], steep))
        .mul(smoothstep(-0.2, 0.35, periodicValueNoise(at(64, 12), 64))) as F;
      snow.assign(
        n.div(total).mul(SNOW_FINE.patch).add(ledges.mul(SNOW_FINE.ledge)).mul(coldWet).mul(near),
      );
      knob.assign(knobs.mul(near));
    });
    return { snow: snow as unknown as F, knob: knob as unknown as F };
  }

  /**
   * The ice sheet's bed, 0..1, told by the biome albedo (linear blue over `SOFT_EDGE.iceBlue`,
   * bluer than red by `SOFT_EDGE.iceTint`).
   */
  icyOf(albedo: V3): F {
    return smoothstep(SOFT_EDGE.iceBlue[0], SOFT_EDGE.iceBlue[1], albedo.z).mul(
      smoothstep(SOFT_EDGE.iceTint[0], SOFT_EDGE.iceTint[1], albedo.z.sub(albedo.x)),
    ) as F;
  }

  /**
   * Snow's depth (m) at a point of the drawn surface, for the vertex stage (WP-2.45, D-249,
   * `SNOW_DEPTH`): the vertex's own estimate of the snow's coarse cover (the fragment's decision
   * without its finer terms, from the same climate, height and detail noise, the steepness from
   * the drawn normal), tapered in at its edge, deeper on gentle ground and over the drifts,
   * shallow where the snow does not last the year, none on settled land or by roads, faded with
   * distance. A function of the inputs alone, so tiles that share a vertex (and the parent
   * surface a vertex morphs toward) agree on it. Its CPU twin, which the cameras keep their
   * clearance from (WP-2.47), is `snowDepthAt` in snowDepth.ts: change both together
   * (tests/gpu/snowDepth.test.ts compares them).
   */
  snowDepth(i: SnowDepthInputs): F {
    const depth = float(0).toVar();
    const distance = length(i.at);
    const fade = smoothstep(SNOW_DEPTH.range[1], SNOW_DEPTH.range[0], distance)
      .mul(this.snowDepthScale)
      .mul(this.enabled)
      .toVar();
    If(fade.greaterThan(0).and(i.height.greaterThan(0.5)), () => {
      const up = normalize(i.dir);
      const cosUp = max(dot(i.normal, up), 0.05);
      const steep = sqrt(max(float(1).sub(cosUp.mul(cosUp)), 0)).div(cosUp);
      const t0 = this.surfaceTemperature(i.climate, i.height, up).toVar();
      // Snow needs the temperature under 0 °C after the noise's ±1.5 °C: skip the rest where it
      // cannot be (most of the world, and three evaluations a vertex).
      const reach = SNOW_LINE_REACH + (i.hollow ? SNOW_HOLLOW.cold : 0);
      If(t0.lessThan(this.detail.mul(1.5).add(reach)), () => {
        // The detail noise unfaded: within the depth's range its cells span many pixels.
        const noise = this.detailNoise(i.wrapped, float(1) as F).mul(this.detail);
        // The snow line's shape (WP-2.80), from the drawn normal as the fragment's from its slope.
        const gradient = up.sub(i.normal.div(cosUp)).mul(i.hollow ? openToSun(i.hollow) : 1);
        const shift = snowLineShiftNode(
          up.mul(this.radius) as V3,
          up as V3,
          gradient as V3,
          this.fieldSeed as unknown as Node<'uint'>,
        );
        const t = t0.add(noise.mul(1.5)).add(shift);
        const near = this.fineSnow.mul(
          smoothstep(SNOW_FINE.range[1], SNOW_FINE.range[0], distance),
        );
        const x = this.snowSmooth(
          t as F,
          steep as F,
          i.climate.z as F,
          this.icyOf(i.albedo),
          i.hollow,
        ).add(noise.mul(SNOW_PATCH).mul(float(1).sub(near.mul(SNOW_FINE.coarseCut))));
        const cover = smoothstep(SNOW_DEPTH.taper[0], SNOW_DEPTH.taper[1], x);
        If(cover.greaterThan(0), () => {
          const gentle = smoothstep(SNOW_DEPTH.gentle[0], SNOW_DEPTH.gentle[1], steep);
          // The drifts' two coarser octaves, as the fragment stage tilts the normal by them.
          let drift: F = float(0);
          let total = 0;
          SNOW_DRIFTS.slice(0, 2).forEach((o, k) => {
            const shift = vec3(0.37, 0.71, 0.13).mul(o.cell * (k + 1));
            drift = drift.add(
              periodicValueNoise(i.wrapped.add(shift) as V3, o.cell).mul(o.height),
            ) as F;
            total += o.height;
          });
          const amount = mix(float(SNOW_DEPTH.ledge), float(SNOW_DEPTH.deep), gentle).add(
            drift.div(total).mul(SNOW_DEPTH.drift).mul(gentle).mul(this.drifts),
          );
          // Snow that lasts the year lies deep; a lowland winter's stays shallow.
          const annual = i.climate.x.sub(
            earthElevationNode(i.height, i.climate.w, this.reliefScale).mul(LAPSE_RATE),
          );
          const lasting = smoothstep(SNOW_DEPTH.lasting[0], SNOW_DEPTH.lasting[1], annual);
          const settled = smoothstep(SNOW_DEPTH.settled[1], SNOW_DEPTH.settled[0], i.settled);
          const d = min(amount, mix(float(SNOW_DEPTH.seasonal), float(1e3), lasting))
            .max(0)
            .mul(cover)
            .mul(settled)
            .mul(fade)
            .toVar();
          If(d.greaterThan(0), () => {
            const [a, b, c, e] = SNOW_DEPTH.town;
            for (let k = 0; k < SNOW_DEPTH.towns; k++) {
              const town = this.snowTownsNode.element(int(k)) as unknown as Node<'vec4'>;
              const away = length(up.sub(town.xyz)).mul(this.radius);
              const r = town.w;
              d.mulAssign(
                select(r.greaterThan(0), smoothstep(r.mul(a).add(b), r.mul(c).add(e), away), 1),
              );
            }
          });
          if (i.roadGap) {
            const gap = i.roadGap;
            If(d.greaterThan(0), () => {
              d.mulAssign(smoothstep(SNOW_DEPTH.road[0], SNOW_DEPTH.road[1], gap()));
            });
          }
          depth.assign(d);
        });
      });
    });
    return depth as unknown as F;
  }

  /**
   * The snow's lip and blue shadow (WP-2.45, D-250, `SNOW_LIP`) from the snow's `decision` at a
   * fragment: meters from its edge (where the decision crosses one half) by the decision's
   * gradient on the surface, from the screen derivatives of it and of `wrapped` (so it must be
   * called in uniform control flow). Returns the lip's gradient (m per m, for `bumpNormal`: the
   * snow's surface rises inward over `SNOW_LIP.width`, rounded at the top), how much a point is
   * the lip's face (0..1) and the blue shadow on the ground outside (0..1), each drawn where it
   * spans a few pixels of `meters`.
   */
  snowLip(
    decision: F,
    wrapped: V3,
    up: V3,
    meters: F,
    steep: F,
  ): { gradient: V3; face: F; shadow: F } {
    // The decision's gradient on the surface (the surface gradient of bump mapping).
    const dpdx = dFdx(wrapped);
    const dpdy = dFdy(wrapped);
    const r1 = cross(dpdy, up);
    const r2 = cross(up, dpdx);
    const det = dot(dpdx, r1);
    const safe = select(det.greaterThanEqual(0), max(det, 1e-10), min(det, -1e-10));
    const grad = r1
      .mul(dFdx(decision))
      .add(r2.mul(dFdy(decision)))
      .div(safe)
      .toVar();
    const perMeter = max(length(grad), 1e-5).toVar();
    const inward = grad.div(perMeter);
    // Meters outside the edge (negative inside).
    const outside = clamp(float(0.5).sub(decision).div(perMeter), -50, 50).toVar();
    // Only where the decision runs near its threshold: across a step of the decision (a ledge's
    // tread) the linear estimate would draw a lip where no snow lies.
    // And only where the edge is soft enough to span a few pixels: a step within one pixel (a
    // knob's or a ledge's crisp edge) would alias into dashes.
    const near = smoothstep(0.15, 0.05, abs(decision.sub(0.5)))
      .mul(smoothstep(0.4, 0.1, perMeter.mul(meters)))
      .toVar();
    const w = SNOW_LIP.width;
    const lipHeight = mix(
      float(SNOW_LIP.height[0]),
      float(SNOW_LIP.height[1]),
      smoothstep(0.9, 0.3, steep),
    );
    const on = this.snowDepthScale.mul(this.enabled);
    // The rise's steepness: 2 (1 − q) / w of the height, q from 0 just outside the edge to 1 at
    // the lip's top; its foot softened.
    const q = clamp(outside.negate().add(0.1).div(w), 0, 1);
    const face = float(1)
      .sub(q)
      .mul(smoothstep(-0.3, 0, outside.negate()))
      .mul(smoothstep(1.5, 4, float(w).div(meters)))
      .mul(on)
      .mul(near)
      .toVar();
    const gradient = inward.mul(face.mul(lipHeight).mul(2 / w));
    const shadow = smoothstep(SNOW_LIP.shadow, 0, outside)
      .mul(smoothstep(-0.3, 0.05, outside))
      .mul(smoothstep(1, 3, float(SNOW_LIP.shadow).div(meters)))
      .mul(on)
      .mul(near);
    return {
      gradient: gradient as unknown as V3,
      face: face as unknown as F,
      shadow: shadow as F,
    };
  }

  /** The land albedo for a fragment. */
  albedo(i: LandInputs): V3 {
    return this.surface(i).albedo;
  }

  /**
   * The land albedo for a fragment, its snow cover 0..1 (for the sparkle), its
   * canopy cover 0..1 (a forest's crowns take no sheen from the rain), its
   * rock cover and dryness 0..1 (for the micro-facets), and the drifts' gradient
   * on snow and bare ice (the terrain tilts its normal by it).
   */
  surface(
    i: LandInputs,
    /**
     * Off the terrain's fragments (the grass carpet's roots in a compute pass, WP-2.49): no
     * screen derivatives; the footprint (m) given, the covers' edges ringed from `change`, the
     * steepness's change per meter round the point (the decisions' own change near the camera,
     * where the grass is), and no snow lip.
     */
    rooted?: { footprint: F; change: F },
  ): {
    albedo: V3;
    snow: F;
    /** Snow, or the ice sheet's bare ice: what the drifts tilt (WP-2.42b). */
    snowy: F;
    /** The drifts' gradient (m per m) where `snowy` (WP-2.42b), 0 elsewhere. */
    drift: V3;
    /** The snow's lip's gradient (m per m, WP-2.45), 0 away from its edges. */
    lip: V3;
    canopy: F;
    rock: F;
    dry: F;
    /** Rock the paint draws layered (WP-2.74): bedded rock and flows by the record, else dry rock. */
    layered: F;
    farm: F;
    crop: F;
    heading: F;
    /** The detail noise −1..1 (16 to 256 m, faded under a few pixels): organic edges. */
    detail: F;
    /** How full the ground is of flowers, 0..1, and which (`packSorts`): off the fragments alone. */
    flowers: F;
    sorts: F;
  } {
    // Meters per pixel on the ground: noise finer than a few pixels would only shimmer.
    const footprint = (rooted ? rooted.footprint : length(fwidth(i.wrapped))).toVar();
    const meters = max(footprint, 1e-3).toVar();
    const noise = this.detailNoise(i.wrapped, footprint as unknown as F)
      .mul(this.detail)
      .toVar();
    const moisture = i.climate.z;

    // Moisture: drier lighter and yellower, wetter darker and greener.
    let a: V3 = i.albedo.mul(
      mix(vec3(1.12, 1.06, 0.9), vec3(0.88, 0.97, 0.9), clamp(moisture.mul(1.6).sub(0.2), 0, 1)),
    ) as V3;
    // Detail: ±12% brightness from smooth noise in space.
    const shadeMul = vec3(noise.mul(0.12).add(1)) as V3;
    a = a.mul(shadeMul) as V3;
    // The steepness the covers read: the drawn surface's, or a road's bank where the bank is
    // steeper than its triangles draw it (WP-2.95b, D-589 (c)).
    const ex = i.exposure;
    const steep = (ex ? max(length(i.slope), ex.steep) : length(i.slope)).toVar();
    // A settlement's people turf the banks they cut; only cliffs stay bare.
    const turfed = (
      i.turfed ? i.turfed.mul(smoothstep(TURFED.cliff[1], TURFED.cliff[0], steep)) : float(0)
    ).toVar();
    steep.assign(mix(steep, min(steep, TURFED.steep), turfed));
    // Fresh banks (WP-2.95b): how much of a cut or a fill shows its own ground.
    const bank = (ex ? max(ex.cut, ex.fill) : float(0)).toVar();

    // The field's crop and the heading of its rows, for the micro-facets' furrows.
    let farmed: F = float(0);
    const crop = float(3).toVar();
    const heading = float(0).toVar();
    // Farmland: a patchwork of crop colors on settled, flat lowland, a field per Voronoi cell.
    // Only farmed points pay for the cell search.
    if (i.settled && i.landform) {
      const elevation = earthElevationNode(i.height, i.climate.w, this.reliefScale);
      // The detail noise wanders the farmland's edge (WP-2.44, D-245), as it does rock's.
      const farm = this.farmCover(
        i.settled,
        i.landform.z,
        steep as unknown as F,
        elevation,
        noise.mul(FARM_EDGE_NOISE) as unknown as F,
      );
      const field = vec3(0).toVar();
      If(farm.greaterThan(0), () => {
        const f = this.field(
          (i.fieldPoint ?? i.up.mul(this.radius)) as V3,
          moisture,
          footprint as unknown as F,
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
    const annualMean = i.climate.x
      .sub(earthElevationNode(i.height, i.climate.w, this.reliefScale).mul(LAPSE_RATE))
      .toVar();
    let evergreen: F = float(0);
    let cover: F = float(0);
    if (i.forest) {
      const conifer = smoothstep(CONIFER_T[0], CONIFER_T[1], annualMean);
      const tropical = smoothstep(18, 24, annualMean);
      const shade = mix(
        mix(this.broadleafCanopy, this.coniferCanopy, conifer),
        this.rainforestCanopy,
        tropical,
      ).mul(noise.mul(0.18).add(1));
      // The forest's cover as the trees and the shell read it: clearings and steep ground
      // open it (WP-2.50, D-296, D-297). The floor's own cover drops the steep cut (WP-2.108,
      // D-559, from Niklas's review: the wind-protected woods stood on bright alpine ground):
      // the litter follows the trees on the mountains' flanks too, where the shell's drape
      // still opens; the map's density thins past the kernel's forest slope on its own.
      const cover0 = forestCoverNode(
        (i.fieldPoint ?? i.up.mul(this.radius)) as V3,
        // No forest floor on a road's banks (the trees keep off them, WP-2.95b).
        i.forest.mul(float(1).sub(bank)) as F,
        steep as unknown as F,
        this.fieldSeed as unknown as Node<'uint'>,
        false,
      );
      const canopy = smoothstep(
        this.forestThreshold.sub(0.03),
        this.forestThreshold.add(0.03),
        cover0.add(noise.mul(0.08)),
      ) as F;
      evergreen = max(conifer, tropical).mul(canopy) as F;
      cover = canopy;
      // The forest floor near the camera (WP-2.54a, D-343), the canopy's green far off.
      const near = this.forestFloor
        .mul(smoothstep(FOREST_FLOOR.range[1], FOREST_FLOOR.range[0], i.distance ?? float(1e9)))
        .toVar();
      const floorColor = vec3(0).toVar();
      const fringe = float(0).toVar();
      If(near.greaterThan(0), () => {
        const [coarse, fine] = FOREST_FLOOR.mossCells;
        const patches = periodicValueNoise(i.wrapped, coarse)
          .mul(0.65)
          .add(
            periodicValueNoise(i.wrapped, fine)
              .mul(0.35)
              .mul(smoothstep(2, 6, float(fine).div(meters))),
          );
        const wet = smoothstep(0.3, 0.7, moisture);
        const mossShare = smoothstep(-0.15, 0.35, patches).mul(
          mix(float(FOREST_FLOOR.moss[0]), float(FOREST_FLOOR.moss[1]), wet),
        );
        const fleckK = FOREST_FLOOR.fleck;
        const fleck = smoothstep(
          fleckK.from,
          fleckK.to,
          periodicValueNoise(i.wrapped, fleckK.cell),
        ).mul(smoothstep(2, 6, float(fleckK.cell).div(meters)));
        const litter = mix(this.leafLitter, this.needleLitter, max(conifer, tropical.mul(0.5)));
        floorColor.assign(
          mix(litter, this.floorMoss, mossShare)
            .mul(FOREST_FLOOR.shade)
            .mul(fleck.mul(fleckK.lift).add(1))
            .mul(noise.mul(0.12).add(1)),
        );
        // Within the objects' shadow map the crowns' shadows shade the floor (D-363): the
        // painted shade and flecks ease out toward the camera.
        If(this.objectFloor.greaterThan(0.5), () => {
          const lift = smoothstep(
            this.objectFloorRange.y,
            this.objectFloorRange.x,
            i.distance ?? float(1e9),
          );
          floorColor.assign(
            mix(litter, this.floorMoss, mossShare)
              .mul(mix(float(FOREST_FLOOR.shade), float(FOREST_FLOOR.lifted), lift))
              .mul(fleck.mul(fleckK.lift).mul(float(1).sub(lift)).add(1))
              .mul(noise.mul(0.12).add(1)),
          );
        });
        // Outside the canopy's line, the meadow takes the floor's color as the forest nears.
        fringe.assign(
          smoothstep(
            this.forestThreshold.sub(FOREST_FLOOR.fringe),
            this.forestThreshold,
            cover0.add(noise.mul(0.08)),
          )
            .pow(1.5)
            .mul(float(1).sub(canopy))
            .mul(FOREST_FLOOR.fringeShare)
            .mul(near),
        );
      });
      a = mix(a, mix(shade, floorColor, near), canopy) as V3;
      a = mix(a, floorColor, fringe) as V3;
    }

    // Vegetation browns as it cools (deciduous autumn and winter).
    const t = this.surfaceTemperature(i.climate, i.height, i.up).add(noise.mul(1.5)).toVar();
    const green = clamp(a.y.sub(max(a.x, a.z)).mul(12), 0, 1);
    // Grass and the forest floor brown with the trees' turning.
    const autumn = smoothstep(12, 4, t).mul(green).mul(0.8).mul(float(1).sub(evergreen));
    a = mix(a, this.autumnColor.mul(noise.mul(0.2).add(1)), autumn) as V3;
    // The snow line's shape (WP-2.80, D-370): the slope's exposure and a low-frequency noise
    // move it, the same function at every distance, so the far line is no contour.
    const tSnow = t.add(this.snowLineShift(i)).toVar();

    // Vegetation holds steeper slopes where it is warm and wet.
    const vegetated = smoothstep(0.3, 0.55, moisture).mul(smoothstep(3, 10, annualMean)) as F;
    // The covers' edges (WP-2.42b, c): rock, snow and the ice sheet's bed step through a ring of
    // scree or thin snow, sized in meters from each decision's change per meter (derivatives
    // here, in uniform control flow), softened over a meter or most of a pixel, and ragged by
    // fine noise near the camera. The decisions' inputs must be smooth at the pixel's scale:
    // a staircase in one (a texture filtered with 8-bit weights) would draw a ring along each
    // step (the faint lines of WP-2.42c), so the climate comes from `ClimateTexture.sampleFine`.
    const soft = this.softCover;
    const icy = this.icyOf(i.albedo).toVar();
    // Snow's finer patches near the camera (WP-2.45, D-248): less
    // of the coarse noise, fine noise, knobs of rock and snow-dusted ledges, all faded out by
    // SNOW_FINE.range, so the far snowlines keep the coarse cover.
    const distance = (i.distance ?? float(1e9)) as F;
    const near = this.fineSnow
      .mul(smoothstep(SNOW_FINE.range[1], SNOW_FINE.range[0], distance))
      .mul(this.enabled)
      .toVar();
    // Colder in a hollow for the fine terms and the drifts too (`snowSmooth` shifts its own).
    const tHere = i.hollow
      ? (tSnow.sub(i.hollow.mul(SNOW_HOLLOW.cold).mul(float(1).sub(icy))) as unknown as F)
      : (tSnow as unknown as F);
    const coldWet = smoothstep(1, -3, tHere)
      .mul(max(smoothstep(0.03, 0.2, moisture), icy))
      .toVar();
    const fine = this.snowFineTerms(
      i.wrapped,
      meters as unknown as F,
      steep as unknown as F,
      i.height,
      coldWet as unknown as F,
      near as unknown as F,
    );
    // The lee holds snow and the wind scours the windward side, near the camera.
    const lee = this.leeOf(i.slope, i.up)
      .mul(smoothstep(SNOW_FINE.leeSteep[0], SNOW_FINE.leeSteep[1], steep))
      .mul(coldWet)
      .mul(near.mul(SNOW_FINE.lee));
    const smooth = this.snowSmooth(tSnow, steep as unknown as F, moisture, icy as F, i.hollow);
    const patch = noise
      .mul(SNOW_PATCH)
      .mul(float(1).sub(near.mul(SNOW_FINE.coarseCut)))
      .add(fine.snow)
      .add(lee)
      .toVar();
    const snowDecision = smooth.add(patch) as F;
    const edgeOf = (decision: F, rag: F): CoverEdge => {
      if (rooted)
        return {
          ring: min(rooted.change.mul(SOFT_EDGE.ringMeters), SOFT_EDGE.maxRing).mul(soft) as F,
          blur: max(
            min(rooted.change.mul(SOFT_EDGE.blurMeters), SOFT_EDGE.maxBlur),
            PLAIN_EDGE.blur,
          ) as F,
          rag: float(0) as F,
        };
      const change = fwidth(decision);
      const perMeter = change.div(meters);
      return {
        ring: min(perMeter.mul(SOFT_EDGE.ringMeters), SOFT_EDGE.maxRing).mul(soft) as F,
        blur: min(
          max(perMeter.mul(SOFT_EDGE.blurMeters), change.mul(SOFT_EDGE.blurPixels)),
          SOFT_EDGE.maxBlur,
        ) as F,
        rag: min(perMeter.mul(SOFT_EDGE.ragMeters), SOFT_EDGE.maxRag).mul(rag) as F,
      };
    };
    // The rag and the drifts only where they show, faded under a few pixels.
    const rag = float(0).toVar();
    If(soft.greaterThan(0).and(meters.lessThan(SOFT_EDGE.ragCell / 2)), () => {
      const fine = smoothstep(2, 6, float(SOFT_EDGE.ragCell).div(meters));
      rag.assign(periodicValueNoise(i.wrapped, SOFT_EDGE.ragCell).mul(fine));
    });
    const hollow = float(0).toVar();
    const drift = vec3(0).toVar();
    If(tHere.lessThan(0.5).or(icy.greaterThan(0)), () => {
      const d = this.driftField(i.wrapped, meters as unknown as F);
      hollow.assign(d.height.mul(soft));
      drift.assign(d.gradient);
    });
    // A talus fan's share (WP-2.15a): its rubble lies over the rock and the soil.
    const fan = (
      i.fan
        ? smoothstep(FAN_RUBBLE.cover[0], FAN_RUBBLE.cover[1], i.fan).mul(float(1).sub(cover))
        : float(0)
    ).toVar();
    // The knobs bare rock inside the snow (WP-2.45), drawn over it rather than cut from its
    // decision, so they add no edge, ring or lip of the snow's own (a cut drew thin slivers).
    const knobRock = fine.knob.mul(smoothstep(0.5, 0.7, snowDecision)).toVar();
    // Where plants can grow, soil holds steeper and patches of cover break the moderate rock
    // (D-447); a face is rock steep enough to stand bare, where the bands show.
    const grow = smoothstep(ROCK_FACE.grow.moisture[0], ROCK_FACE.grow.moisture[1], moisture)
      .mul(smoothstep(ROCK_FACE.grow.mean[0], ROCK_FACE.grow.mean[1], annualMean))
      .toVar();
    // The rock threshold by rock (WP-2.95b, D-591): the pixel's rock kind (its unit in the
    // column, as the paint finds it) gives its bare threshold and the slope by which its face is
    // whole; only where the ground is steep enough for any rock to show.
    const bare = float(ROCK_BARE).toVar();
    const faceFull = float(ROCK_FACE.steep[1]).toVar();
    if (i.strata) {
      const strata = i.strata;
      const least = Math.min(...ROCK_BARE_TABLE) - 0.25;
      If(this.byRock.greaterThan(0.5).and(steep.greaterThan(least)), () => {
        const k = this.rockPaint.kindAt(strata, noise as unknown as F).toVar();
        If(k.greaterThan(-0.5), () => {
          const r = this.rockKinds.element(int(k.add(0.5))) as unknown as V4;
          bare.assign(r.x);
          faceFull.assign(r.y);
        });
      });
    }
    // Dry land keeps little regolith: its faces begin on gentler slopes.
    const arid = i.landform ? i.landform.x : smoothstep(0.32, 0.14, moisture);
    const face = smoothstep(
      min(float(ROCK_FACE.steep[0]), faceFull.mul(0.5)),
      faceFull,
      steep.add(noise.mul(ROCK_FACE.noise)).add(smoothstep(0.3, 0.8, arid).mul(ROCK_FACE.arid)),
    ).toVar();
    // A big form's ground: how much of it the form's look decides, and how much of that is rock.
    const look = i.forest ? clamp(i.forest.negate(), 0, 1) : float(0);
    const formed = smoothstep(0, FORM_PAINT.sand, look).toVar();
    // Whole from a form's very edge: the slope and the road's cut stop deciding there.
    const onForm = smoothstep(0, FORM_PAINT.edge, look).toVar();
    const formRock = look
      .sub(FORM_PAINT.sand)
      .div(1 - FORM_PAINT.sand)
      .toVar();
    const formStone = smoothstep(0.25, 0.8, formRock.add(noise.mul(FORM_PAINT.wander)))
      .mul(formed)
      .toVar();
    face.assign(mix(face, float(1), formStone));
    const patches = grow
      .mul(float(1).sub(face))
      .mul(smoothstep(ROCK_FACE.patchNoise[0], ROCK_FACE.patchNoise[1], noise))
      .mul(ROCK_FACE.patches);
    const stone = max(
      this.rockCover(
        steep as unknown as F,
        noise as unknown as F,
        vegetated,
        edgeOf(
          this.rockDecision(steep as unknown as F, noise as unknown as F),
          rag as unknown as F,
        ),
        icy as unknown as F,
        grow as unknown as F,
        bare as unknown as F,
      )
        .mul(float(1).sub(patches))
        // A fill of the cover's soil is made ground, never rock (P-042).
        .mul(ex ? float(1).sub(ex.fill.mul(float(1).sub(ex.rubble))) : float(1)),
      // A cut's face under its rockhead is bare rock, whatever the climate (WP-2.95b).
      max(knobRock, ex ? ex.rock.mul(float(1).sub(turfed)) : float(0)),
    ).toVar();
    // On a big form its look decides, not the slope; a road's cut stays rock, but far off, where
    // it is thinner than a few pixels and would only draw a row of dashes.
    const banks = mix(
      float(1),
      smoothstep(FORM_PAINT.banks[1], FORM_PAINT.banks[0], meters),
      onForm,
    );
    stone.assign(mix(stone, max(formStone, ex ? ex.rock.mul(banks) : float(0)), onForm));
    // Of it, what no rubble covers: the color takes the rubble over the whole of it, or the soil
    // would show in a strip along the fan's edge.
    const rock = stone.mul(float(1).sub(fan)).toVar();
    // The ice sheet's bare ice, and its tone: darker in the hollows, grayer when steeper.
    const ice = icy.mul(float(1).sub(rock)).toVar();
    const softGray = float(1).sub(
      smoothstep(SOFT_EDGE.steep[0], SOFT_EDGE.steep[1], steep).mul(SOFT_EDGE.steepGray).mul(soft),
    );
    const softHollow = hollow.mul(SOFT_EDGE.hollows).add(1);
    // Rock varies with smooth noise in space, not by face.
    const rockTone = noise.mul(0.25).add(1);
    // Dry land (the micro-facets, the roads' red soil; the paint's layered rock without a record).
    const dryRock = i.landform
      ? smoothstep(0.3, 0.75, i.landform.x)
      : smoothstep(0.32, 0.14, moisture);
    // Rock in the paint (WP-2.74, rockPaint.ts): bare rock in its unit's colors, banded along the
    // beds; the ground below steep rock and dry bare ground take the rock's hue (talus, sand).
    const rockAlbedo = (this.rockColor as unknown as V3).mul(1).toVar();
    const layeredRock = dryRock.toVar();
    const aridity = i.landform ? i.landform.x : smoothstep(0.32, 0.14, moisture);
    const talus = smoothstep(ROCK_TALUS.steep[0], ROCK_TALUS.steep[1], steep)
      .mul(float(1).sub(vegetated.mul(ROCK_TALUS.vegetated)))
      .mul(ROCK_TALUS.share)
      .add(
        smoothstep(0.35, 0.8, aridity)
          .mul(smoothstep(ROCK_TALUS.dryGround[0], ROCK_TALUS.dryGround[1], steep))
          .mul(ROCK_TALUS.dry),
      )
      .mul(float(1).sub(cover))
      .mul(float(1).sub(farmed))
      .min(1)
      .toVar();
    // Down a big form's skirt the rock's hue thins out in the sand ahead of the rock.
    talus.assign(mix(talus, smoothstep(0, 0.7, formRock).mul(ROCK_TALUS.share), formed));
    if (i.strata) {
      const strata = i.strata;
      // The pixel's change in s, in uniform control flow (before the branch).
      // On a big form's wall no more than a pixel at that distance can span: where a pixel holds
      // two triangles of it, the difference would gray the rock along their edge.
      const sWidth = (
        rooted
          ? rooted.footprint
          : mix(fwidth(strata.x), min(fwidth(strata.x), distance.mul(FORM_PAINT.span)), formed)
      ) as F;
      // Where two rock codes meet in a triangle (WP-2.88, D-450), the line between them follows
      // the codes interpolated over it, moved by the detail noise, not the triangles' edges.
      const c =
        i.contact && !rooted ? this.rockContact(strata, i.contact, noise as F, meters as F) : null;
      If(stone.add(talus).greaterThan(0.002), () => {
        const point = (i.fieldPoint ?? i.up.mul(this.radius)) as V3;
        const bedShift = float(0).toVar();
        const bedTone = float(1).toVar();
        If(formed.greaterThan(0), () => {
          const F = FORM_PAINT;
          const at = point.div(F.cell).add(i.up.mul(strata.x.div(F.up))) as V3;
          bedShift.assign(smoothNoise(at).mul(F.shift));
          bedTone.assign(
            smoothNoise(at.mul(1.37).add(41.7) as V3)
              .mul(F.tone)
              .mul(formed)
              .add(1),
          );
        });
        const s = strata.x.add(bedShift);
        const r = this.rockPaint.sample({
          strata: vec2(s, c ? c.code : strata.y) as unknown as Node<'vec2'>,
          contact: c ? { other: c.other, share: c.share } : undefined,
          sWidth: sWidth.toVar() as unknown as F,
          moisture,
          aridity: aridity as F,
          noise: noise as unknown as F,
          face: face
            .mul(float(1).sub(smoothstep(ROCK_FACE.snow[0], ROCK_FACE.snow[1], snowDecision)))
            .mul(this.enabled) as unknown as F,
          point,
        });
        If(r.known.greaterThan(0.5), () => {
          rockAlbedo.assign(r.color.mul(bedTone));
          layeredRock.assign(r.layered);
        });
      });
    }
    // The talus and dry ground take the rock's hue at the ground's own brightness.
    const rockLum = max(dot(rockAlbedo, vec3(0.2126, 0.7152, 0.0722)), 0.02);
    const groundLum = dot(a, vec3(0.2126, 0.7152, 0.0722));
    a = mix(a, rockAlbedo.mul(groundLum.div(rockLum)).mul(ROCK_TALUS.lift), talus) as V3;
    if (ex) {
      // Made ground (WP-2.95b, P-042): a fill of broken rock takes the rock's hue at the
      // ground's brightness, as scree does; a fill of the cover's soil keeps the ground's own.
      a = mix(
        a,
        rockAlbedo.mul(groundLum.div(rockLum)),
        ex.fill.mul(ex.rubble).mul(EXPOSURE.rubble).mul(float(1).sub(rock)),
      ) as V3;
    }
    a = mix(a, rockAlbedo.mul(rockTone), stone) as V3;
    a = mix(a, i.albedo.mul(noise.mul(FAN_RUBBLE.mottle).add(1)), fan) as V3;
    if (ex) {
      // The banks' tone (docs/visual-style.md): fill a little lighter, cut a little darker than
      // the ground beside them, fading as the road ages.
      const fresh = float(1)
        .sub(ex.age.mul(1 - EXPOSURE.toneAge))
        .mul(banks);
      a = a.mul(
        float(1).add(ex.fill.mul(EXPOSURE.fillTone).sub(ex.cut.mul(EXPOSURE.cutTone)).mul(fresh)),
      ) as V3;
    }
    // Bare ice is its own material, glacier blue (WP-2.44): it shows where the firn will not
    // lie, on the ice sheet's steeper slopes, and never as a grayed snow.
    a = mix(a, this.iceColor.mul(softHollow.mul(softGray)), ice) as V3;
    // The flowering meadows' color (WP-2.160b), as the heads near the camera give way to it.
    const bloom = this.flowering(i, {
      rooted: rooted !== undefined,
      meters: meters as unknown as F,
      noise: noise as unknown as F,
      steep: steep as unknown as F,
      mean: annualMean as unknown as F,
      bare: max(max(stone, talus), max(ice, max(fan, bank))) as F,
      canopy: cover,
      farmed,
      crop: crop as unknown as F,
    });
    a = mix(a, bloom.color.mul(shadeMul), bloom.cover) as V3;
    // Rain darkens the ground, the rock and the canopy; snow stays as it is.
    a = this.wet(a);

    // Snow lies under evergreen canopy more than on it: forests stay dark in winter.
    const snowEdge = edgeOf(snowDecision, rag as unknown as F);
    const snow = this.snowCover(
      tSnow as unknown as F,
      steep as unknown as F,
      moisture,
      patch as unknown as F,
      snowEdge,
      icy as unknown as F,
      i.hollow,
    )
      .mul(float(1).sub(evergreen.mul(0.6)))
      .mul(float(1).sub(knobRock))
      .toVar();
    // The snow's lip (WP-2.45, D-250): meters from the snow's edge, from its decision's gradient
    // on the surface (screen derivatives here, in uniform control flow).
    const lip = rooted
      ? { gradient: vec3(0) as unknown as V3, face: float(0) as F, shadow: float(0) as F }
      : this.snowLip(
          snowDecision.add(snowEdge.rag) as F,
          i.wrapped,
          i.up,
          meters as unknown as F,
          steep as unknown as F,
        );
    // Snow varies with the detail noise, darkens in the drifts' hollows and grays a little on
    // steeper ground, so a snowfield reads as a surface under an overcast sky too.
    // Its shade goes blue-gray, never toward a neutral or warm gray (WP-2.44, D-247).
    const snowTone = noise.mul(SOFT_EDGE.tone).mul(soft).add(1).mul(softHollow).mul(softGray);
    const shade = float(1).sub(snowTone).max(0);
    const snowAlbedo = this.snowColor
      .mul(snowTone)
      .mul(vec3(1).sub(vec3(...SNOW_SHADE_TINT).mul(shade)))
      // The lip's face in a blue shade.
      .mul(mix(vec3(1), vec3(...SNOW_LIP.faceColor), lip.face.mul(SNOW_LIP.face)));
    a = mix(a, snowAlbedo, snow) as V3;
    // The blue shadow along the snow's edge, on the ground outside it.
    a = a.mul(
      mix(vec3(1), vec3(...SNOW_LIP.shadowColor), lip.shadow.mul(SNOW_LIP.shadowStrength)),
    ) as V3;
    const snowy = max(snow, ice.mul(float(1).sub(snow)));

    return {
      albedo: mix(i.albedo, a, this.enabled) as V3,
      snow: snow.mul(this.enabled) as F,
      snowy: snowy.mul(this.enabled) as F,
      drift: drift.mul(DRIFT_SHADE_GAIN).mul(snowy.mul(this.enabled)) as unknown as V3,
      lip: lip.gradient.mul(this.enabled) as unknown as V3,
      canopy: cover.mul(this.enabled) as F,
      rock: rock.mul(this.enabled) as F,
      dry: dryRock.mul(this.enabled) as F,
      layered: layeredRock.mul(this.enabled) as F,
      farm: farmed.mul(this.enabled) as F,
      crop: crop as unknown as F,
      heading: heading as unknown as F,
      detail: noise as unknown as F,
      flowers: bloom.density,
      sorts: bloom.sorts,
    };
  }

  /**
   * What flowers at a point of the ground (WP-2.160b): `bloomAt` on the covers found here. A
   * fragment of the terrain asks for the color alone, and only where open ground or a leafy wood
   * in season lies near enough: then it pays for the meadows' noise (eight hashes), and inside a
   * meadow for the drifts' (eight more) and the sorts. The carpet's roots ask for all of it, with
   * the clusters' noise.
   */
  private flowering(
    i: LandInputs,
    on: {
      rooted: boolean;
      meters: F;
      noise: F;
      steep: F;
      mean: F;
      /** Rock, scree, ice, rubble and fresh banks, 0..1. */
      bare: F;
      canopy: F;
      farmed: F;
      crop: F;
    },
  ): { color: V3; cover: F; density: F; sorts: F } {
    const color = vec3(0).toVar();
    const cover = float(0).toVar();
    const density = float(0).toVar();
    const sorts = float(0).toVar();
    const out = { color, cover, density, sorts } as unknown as {
      color: V3;
      cover: F;
      density: F;
      sorts: F;
    };
    if (!i.distance || !i.landform) return out;
    const o = NODE_OPS;
    const one = float(1);
    const { landform, distance } = i;
    // Meters to a pixel in its two directions, for the flecks.
    const across = on.rooted ? null : length(dFdx(i.wrapped)).toVar();
    const along = on.rooted ? null : length(dFdy(i.wrapped)).toVar();
    const moisture = i.climate.z as F;
    // By the distance: the color comes as the heads go, and ends far off.
    const far = smoothstep(BLOOM_NEAR[0], BLOOM_NEAR[1], distance)
      .mul(smoothstep(BLOOM_FAR[0], BLOOM_FAR[1], distance))
      .toVar();
    // Open ground where plants grow: what the paint calls grass, and in part the soil of a steppe,
    // a tundra or a moor; no dune and no beach.
    const green = i.albedo.y.sub(max(i.albedo.x, i.albedo.z)).mul(14).clamp(0, 1);
    const soil = smoothstep(0.85, 0.6, landform.x)
      .mul(smoothstep(4, 10, i.height))
      .mul(0.75);
    const free = one
      .sub(on.bare)
      .max(0)
      .mul(smoothstep(0.85, 0.4, on.steep));
    const pasture = smoothstep(2.5, 3, on.crop).mul(0.6);
    const open = max(green, soil)
      .mul(free)
      .mul(one.sub(on.canopy))
      .mul(mix(one, pasture, on.farmed))
      .toVar();
    const leafy = one
      .sub(smoothstep(CONIFER_T[0], CONIFER_T[1], on.mean))
      .mul(smoothstep(20, 16, on.mean));
    const woods = on.canopy.mul(free).mul(leafy).toVar();
    const climate = {
      mean: on.mean.add(this.temperatureOffset).toVar() as unknown as F,
      half: localHalfNode(i.climate.y as F, i.up.y as F),
      moisture,
      year: localYearNode(this.seasonPhase as unknown as F, i.up.y as F),
    };
    const warm = growingSeason(o, climate).on;
    const near = this.bloom.strength.mul(on.rooted ? 1 : far);
    If(near.mul(warm).mul(max(open, woods)).greaterThan(0.01), () => {
      const point = (i.fieldPoint ?? i.up.mul(this.radius)) as V3;
      const spot = this.bloom.spotNode(point, on.noise);
      // An old court's own soil will do for a spot, a field or the rock will not.
      spot.amount.mulAssign(
        free.mul(one.sub(on.farmed)).mul(one.sub(on.canopy.mul(0.6))) as unknown as F,
      );
      const meadow = bloomNoiseNode(i.wrapped, MEADOW_CELL);
      const p = BLOOM_PATTERN;
      const shown = max(
        max(meadowShare(o, meadow.x as F, on.noise).mul(open), spot.amount),
        smoothstep(p.woods[0], p.woods[1], meadow.x.add(on.noise.mul(p.wander))).mul(woods),
      );
      If(shown.greaterThan(0.01), () => {
        // A drift smaller than a few pixels takes its mean.
        const drift = mix(
          vec2(0.5),
          bloomNoiseNode(i.wrapped, DRIFT_CELL),
          smoothstep(2, 6, float(DRIFT_CELL).div(on.meters)),
        ).toVar();
        const hollow = i.hollow ?? float(0);
        const wet = smoothstep(0.5, 0.72, moisture)
          .mul(smoothstep(0.02, 0.35, hollow))
          .mul(smoothstep(0.35, 0.12, on.steep));
        const b = bloomAt(o, {
          climate,
          open: open as unknown as F,
          wet: open.mul(wet).toVar() as unknown as F,
          woods: woods as unknown as F,
          meadow: [meadow.x as F, meadow.y as F],
          drift: [drift.x as unknown as F, drift.y as unknown as F],
          cluster: on.rooted ? (bloomNoiseNode(i.wrapped, CLUSTER_CELL).x as F) : undefined,
          detail: on.noise,
          spot,
        });
        density.assign(b.density.mul(this.bloom.strength));
        if (across && along) {
          const seen = bloomFlecksNode(
            i.wrapped,
            across as unknown as F,
            along as unknown as F,
            density as unknown as F,
            b.shares,
          );
          color.assign(seen.color);
          cover.assign(seen.cover.mul(far));
        } else {
          color.assign(bloomColorNode(b.shares));
          // The blades hold the flowers' tint under the heads, and for a while where those end.
          cover.assign(bloomCoverNode(density as unknown as F, float(0.65) as F).mul(far));
          sorts.assign(packSorts(b.sorts));
        }
      });
    });
    return out;
  }
}
