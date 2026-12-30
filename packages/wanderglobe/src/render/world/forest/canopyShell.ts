/**
 * The canopy shell: the terrain's tile meshes
 * drawn a second time over forest, each vertex lifted by the canopy height
 * field H (worldgen/canopy.ts), so a forest has mass, a skyline and cover at
 * every range for about the cost of the terrain.
 *
 * - **Height.** The stand's lumpy top times a lift that rises from the ground
 *   on the canopy threshold's contour to full height EDGE_RISE of density
 *   inside it, below the edge trees' crowns. Trees are not
 *   exaggerated: the height adds to the exaggerated ground.
 * - **Edges.** The shell slopes to the ground across the mesh triangles that
 *   straddle the density contour (the contour the terrain's canopy shading
 *   follows) and ends where it meets the ground. Lanes open
 *   along roads, and over towns and industry; the mesh counts
 *   their vertices as open ground, so the shell slopes down before them.
 * - **Near the camera** the shell sinks to `understory` of H within
 *   `nearRadius`, where instanced crowns stand on it, and darkens: it fills the
 *   gaps between crowns. Beyond `range` − `fade` it flattens back onto the
 *   ground, where the terrain's canopy shading takes over; it is cut wherever it
 *   comes within SHELL_MIN_LIFT of the ground, so it never lies on it.
 * - **Shading** (WP-2.42c, D-230). The shell is lit by the ground's smooth normal
 *   tilted by the canopy's lumps, everywhere, so a forested hill shades as a
 *   rolling hill and the walls between stands of different heights and the slope
 *   down to the ground at a forest's edge do not show as facets: a forest's mass
 *   and its edge read by their silhouette and the light on the hill.
 * - **Color.** The stand at the pixel: conifer, broadleaf or rainforest canopy from
 *   Part I's palette times the stand's shade, with autumn, bare winter crowns and
 *   snow as the trees have. Snow on the canopy is the ground's smooth snow cover,
 *   less on conifers and on slopes, scattered over crowns a few meters across near
 *   the camera and an even frost beyond, so a snowy forest reads as snow on trees
 *   (`CANOPY_SNOW`). Seen from below, the sheet is the dark underside of the crowns.
 */
import { DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  clamp,
  Discard,
  float,
  Fn,
  frontFacing,
  fwidth,
  If,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  select,
  smoothstep,
  uniform,
  varyingProperty,
  vec3,
  vec4,
} from 'three/tsl';
import { CANOPY_THRESHOLD, EDGE_RISE, LUMP, LUMP_CELL } from '../../../world/canopy';
import { FALL, foliage, leafless } from './foliage';
import { canopyLight, FEATHER, paintCanopy, rampColor, SILHOUETTE } from './canopyPaint';
import { FOREST_TIERS } from './impostorMaterial';
import { hexToLinear, MODEL_COLORS } from '../../common/models/palettes';
import { LAPSE_RATE } from '../../../world/climate';
import {
  crownNoiseNode,
  lumpGradientNode,
  sharesNode,
  forestCoverNode,
  slopeOfNormal,
  standNode,
  standPairNode,
  standTopNode,
} from '../../common/canopyNode';
import type { ClimateTexture } from '../../common/climateTexture';
import { earthElevationNode } from '../../common/seasons';
import type { CityGround } from '../city/cityGround';
import type { LightShading, RoadShading } from '../infra/roadShading';
import { ruralSpeckle } from '../infra/roadShading';
import { RAMP } from '../lighting/planetLighting';
import type { PlanetLighting } from '../lighting/planetLighting';
import type { TerrainInputs } from '../terrain/terrainInputs';
import { bumpNormal, exaggeratedNormal } from '../terrain/facets';
import type { LandShading } from '../terrain/landShading';
import { GROUND_PROFILE } from '../../../profiles/ground';

/**
 * The shell is cut where it would lie on the ground: under this height (m), or this share of
 * the distance from the camera (0.6 m at 12 km), whichever is more.
 */
export const SHELL_MIN_LIFT = 0.25;
export const SHELL_LIFT_PER_M = 5e-5;
/**
 * Snow on the canopy (WP-2.42c, D-233): the share of the ground's snow cover it holds on
 * broadleaf stands in leaf and on conifers, low enough that a snowy forest stays darker than the
 * open snow around it; the crowns it lies on (m across, about a tree's crown), and the softness
 * of their edges (of the pattern's range). Where the crowns shrink under a few pixels the snow
 * is their mean, an even frost.
 */
export const CANOPY_SNOW = {
  broadleaf: 0.45,
  conifer: 0.2,
  crownCell: 6,
  softness: 0.25,
} as const;

type F = Node<'float'>;
type U = Node<'uint'>;
type V3 = Node<'vec3'>;

/**
 * The leaf ramps' dark and light ends against their middle, per channel in linear light, from the
 * kit's palette (D-253): the shell's clumps run over the same values as the near crowns, about
 * the land's canopy colors (which the GUI may change).
 */
function rampRatio(dark: string, mid: string, light: string): [number[], number[]] {
  const [d, m, l] = [dark, mid, light].map((k) => hexToLinear(MODEL_COLORS[k]!));
  return [d!.map((v, i) => v / m![i]!), l!.map((v, i) => v / m![i]!)];
}
const CONIFER_RAMP = rampRatio('leaf-conifer-dark', 'leaf-conifer', 'leaf-conifer-light');
const BROADLEAF_RAMP = rampRatio('leaf-dark', 'leaf', 'leaf-light');

/** Settings shared by the shell's materials, so GUI changes survive world changes. */
export class CanopyStyle {
  /** 0 hides the shell. */
  readonly enabled = uniform(1);
  /** Shell drawn within this distance of the camera (m), flattening over the last `fade`. */
  readonly range = uniform(GROUND_PROFILE.layers.canopy.range[1]);
  readonly fade = uniform(3_000);
  /**
   * The old understory (before WP-2.50, `tiers` 0): within this distance the shell sinks to
   * `understory` of H under the instanced crowns (0: none).
   */
  readonly nearRadius = uniform(0);
  readonly understory = uniform(0.6);
  /**
   * The forest's tiers (WP-2.50, D-277; 0: the understory as before). The trees stand ready
   * within `treeReach` m (0: no trees drawn); the shell is absent within `near` or the trees'
   * reach, whichever is less, rises over `rise` to `sink` of H, so the impostors' crowns stand
   * out of it as they dither away, and to full height from `fullFrom` to `fullTo`.
   */
  readonly tiers = uniform(1);
  readonly treeReach = uniform(0);
  readonly near = uniform(FOREST_TIERS.shellNear);
  readonly rise = uniform(FOREST_TIERS.shellRise);
  readonly sink = uniform(FOREST_TIERS.shellSink);
  readonly fullFrom = uniform(FOREST_TIERS.shellFull[0]);
  readonly fullTo = uniform(FOREST_TIERS.shellFull[1]);
  /** Lanes along roads: this far beyond the pavement's edge (m). */
  readonly roadMargin = uniform(6);
  /** The world's canopy seed (`canopySeed`). */
  readonly seed = uniform(0, 'uint');
  /** The canopy's lumps as a bump on the smooth normal: 1 as their height says, 0 none. */
  readonly lumpShade = uniform(1);
  /**
   * 1 shades the shell as WP-2.42c does (the stand per pixel, the lumps, snow on crowns);
   * 0 lights it with the ground's smooth normal and the stand's mean color alone, for the
   * benchmark (`OFF=canopyShading`).
   */
  readonly shading = uniform(1);
  /** 1 paints the shell as clumps of crowns (WP-2.50), 0 shades it as WP-2.42c did. */
  readonly paint = uniform(1);
}

export interface CanopyShellDeps {
  style: CanopyStyle;
  exaggeration: F;
  radius: number;
  reliefScale: F;
  lighting: PlanetLighting;
  climate: ClimateTexture;
  land: LandShading;
  roads: RoadShading;
  lights: LightShading;
  /** Planned towns' built masks: the shell stays over their woods and parks. */
  city?: CityGround | null;
  /** What it reads of a tile: a mesh's attributes or the shared grid (terrainInputs.ts). */
  inputs: TerrainInputs;
}

/** The shell's material: draws a terrain tile's geometry (tileMesh.ts attributes) as canopy. */
export function canopyShellMaterial(d: CanopyShellDeps): MeshBasicNodeMaterial {
  const { style, exaggeration, radius, lighting: L, land } = d;
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  m.name = 'canopy shell';
  const inputs = d.inputs;
  const up = inputs.up;
  const surface = inputs.surface;
  const rawHeight = surface.x;
  const seed = style.seed as unknown as U;

  // Rise, lift and height in one varying: a pipeline has 16 locations between stages.
  const shell = varyingProperty('vec3', 'vShell');
  const rise = shell.x;
  const lifted = shell.y;
  const raised = shell.z;
  const apInscatter = varyingProperty('vec3', 'vShellInscatter');
  const apTransmittance = varyingProperty('vec3', 'vShellTransmittance');

  /** Annual mean temperature (°C) at a height and direction, lapse-corrected as the terrain's. */
  const meanTemperature = (climate: Node<'vec4'>, height: F) =>
    climate.x.sub(earthElevationNode(height, climate.w, d.reliefScale).mul(LAPSE_RATE)) as F;

  m.positionNode = Fn(() => {
    const ground = inputs.position(exaggeration);
    const radial = normalize(up);
    const sea = radial.mul(radius) as V3;
    const climate = d.climate.sample(radial as V3);
    const shares = sharesNode(meanTemperature(climate, rawHeight));
    const stand = standNode(sea, shares.conifer, shares.tropical, seed);
    const top = standTopNode(stand, sea, seed);
    // The shell rises from the ground to the canopy inside the forest:
    // on the least density around the vertex, so a vertex next to open ground stays on the
    // ground and the slope lies a cell inside the edge, behind the edge trees.
    // Through the clearings and the steep ground (D-296, D-297), as the trees read it.
    const inner = forestCoverNode(
      sea,
      inputs.canopyEdge,
      slopeOfNormal(inputs.normal, radial as V3),
      seed,
    );
    const lift = smoothstep(CANOPY_THRESHOLD, CANOPY_THRESHOLD + EDGE_RISE, inner);
    const dist = length(modelWorldMatrix.mul(vec4(ground, 1)).xyz);
    // 0 within the understory's reach, 1 beyond it.
    const near = max(style.nearRadius, 1);
    const outer = select(
      style.nearRadius.greaterThan(0),
      smoothstep(near.mul(0.7), near, dist),
      float(1),
    );
    const far = smoothstep(style.range, style.range.sub(style.fade), dist);
    const understory = mix(style.understory, float(1), outer);
    // The tiers (D-277): nothing within the trees' reach, then under the impostors' crowns,
    // then full height past the crests' trees.
    const start = min(style.near, style.treeReach);
    const tiered = smoothstep(start, start.add(style.rise), dist).mul(
      mix(style.sink, float(1), smoothstep(style.fullFrom, style.fullTo, dist)),
    );
    const share = select(
      style.tiers.greaterThan(0.5),
      select(style.treeReach.greaterThan(0), tiered, float(1)),
      understory,
    );
    const h = top.mul(lift).mul(share).mul(far).mul(style.enabled);
    shell.assign(vec3(select(style.tiers.greaterThan(0.5), float(1), outer), lift, h));
    const p = ground.add(radial.mul(h));
    const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(p, 1)).xyz as V3, 10, true);
    apInscatter.assign(ap.inscatter);
    apTransmittance.assign(ap.transmittance);
    return p;
  })();

  const { roadStart, roadCount, lightStart, lightCount } = inputs;

  m.colorNode = Fn(() => {
    // Derivatives first, in uniform control flow.
    const footprint = length(fwidth(positionWorld)).toVar();
    const radial = normalize(up).toVar();
    const planet = L.planetPosition(positionWorld);

    // The edge: the shell slopes down to the ground on the triangles that straddle the
    // forest's contour and ends where it meets it. Cutting on the density
    // instead left it hanging at half height where the density falls steeply, which is
    // most edges. Lanes along roads and through towns.
    // Nor does it lie on the ground: where its height falls under SHELL_MIN_LIFT, or
    // SHELL_LIFT_PER_M of the distance (the fade band toward `range`, stands with a low top),
    // the terrain's own triangles show, so the two never fight for the same depth (P-017).
    const minLift = max(float(SHELL_MIN_LIFT), length(positionWorld).mul(SHELL_LIFT_PER_M));
    If(lifted.lessThan(0.04).or(style.enabled.lessThan(0.5)).or(raised.lessThan(minLift)), () => {
      Discard();
    });
    const lane = d.roads.clearance(planet, roadStart, roadCount, style.roadMargin);
    const built = d.lights.sample(
      planet,
      lightStart,
      lightCount,
      footprint,
      ruralSpeckle(planet, 2000),
    );
    // A planned town cuts the shell only where it builds (its mask); an unplanned one over
    // its whole built-up patch.
    const planned = d.city
      ? d.lights.plannedBuilt(planet, lightStart, lightCount, d.city)
      : float(-1);
    const cut = select(
      planned.lessThan(-0.5),
      built.x.add(built.y).greaterThan(0.3),
      planned.greaterThan(0.5),
    );
    If(lane.greaterThan(0.5).or(cut), () => {
      Discard();
    });

    // The stand at the pixel.
    const climate = d.climate.sample(radial as V3);
    const meanT = meanTemperature(climate, rawHeight);
    const shares = sharesNode(meanT);
    const sea = radial.mul(radius) as V3;
    // The two stands round the nearest border; each clump takes one, and its kind by the
    // stand's share of conifers (D-294, D-295).
    const pair = standPairNode(sea, shares.conifer, shares.tropical, seed);
    // Smooth everywhere (WP-2.42c, D-230): the ground's smooth normal tilted by the canopy's
    // lumps (as tall as the shell is lifted, faded where they shrink under a few pixels).
    const lumps = lumpGradientNode(sea, seed)
      .mul(raised.mul(LUMP))
      .mul(smoothstep(2, 6, float(LUMP_CELL).div(max(footprint, 1e-3))))
      .mul(style.lumpShade.mul(style.shading));
    const smooth = exaggeratedNormal(inputs.normal, radial as V3, exaggeration);
    const lumped = bumpNormal(smooth, lumps).toVar();
    // The painted canopy (WP-2.50): clumps of crowns, each a small dome with its own normal,
    // dark gaps between them, their color from the kit's leaf ramps.
    const kindOf = (standPick: F, kindPick: F) => {
      const other = select(standPick.lessThan(pair.share), float(1), float(0));
      const frac = mix(pair.own.y, pair.other.y, other);
      return {
        conifer: select(kindPick.lessThan(frac), float(1), float(0)) as F,
        other: other as F,
      };
    };
    const paint = paintCanopy(sea, lumped as V3, radial as V3, footprint as F, kindOf, seed);
    // Unpainted, the stand's majority, as before.
    const majority = select(pair.own.y.greaterThanEqual(0.5), float(1), float(0));
    const conifer = mix(majority, paint.conifer, style.paint).toVar();
    const stand = mix(pair.own, pair.other, paint.other.mul(style.paint)).toVar();
    const painted = style.paint.mul(style.shading);
    const normal = normalize(mix(lumped, paint.normal, painted)).toVar();
    const view = normalize(positionWorld.negate()).toVar();
    // The edges feather (WP-2.50): clumps drop out one by one as the density falls to the
    // threshold, each at its own draw; at a grazing view only their cores stay, so the skyline is
    // a row of crowns.
    const density = forestCoverNode(
      sea,
      inputs.surface.w,
      slopeOfNormal(inputs.normal, radial as V3),
      seed,
    );
    const coverage = smoothstep(
      float(CANOPY_THRESHOLD - 0.02),
      float(CANOPY_THRESHOLD + FEATHER.width),
      density.add(paint.draw.sub(0.5).mul(2 * FEATHER.jitter)),
    );
    const graze = abs(normalize(smooth).dot(view));
    const keep = mix(float(SILHOUETTE.core), float(1.05), smoothstep(0, SILHOUETTE.graze, graze));
    If(
      painted
        .greaterThan(0.5)
        .and(paint.s.greaterThan(coverage.mul(1.06).sub(0.03)).or(paint.s.greaterThan(keep))),
      () => {
        Discard();
      },
    );
    const ramp = (midIn: unknown, r: [number[], number[]]) =>
      rampColor(
        (midIn as V3).mul(vec3(...(r[0] as [number, number, number]))) as V3,
        midIn as V3,
        (midIn as V3).mul(vec3(...(r[1] as [number, number, number]))) as V3,
        paint.value,
        paint.hue,
      );
    const clumpColor = mix(
      mix(
        ramp(land.broadleafCanopy, BROADLEAF_RAMP),
        ramp(land.coniferCanopy, CONIFER_RAMP),
        conifer,
      ),
      ramp(land.rainforestCanopy, BROADLEAF_RAMP),
      shares.tropical,
    ).mul(paint.ao);
    const plain = mix(
      mix(land.broadleafCanopy, land.coniferCanopy, conifer),
      land.rainforestCanopy,
      shares.tropical,
    );
    const canopy = mix(plain, clumpColor, painted).mul(mix(float(1), stand.z, style.shading));
    // Deeper in the understory, darker; seen from below (the tiles' triangles face out), the
    // crowns' shaded undersides.
    const below = frontFacing.not();
    let albedo: V3 = canopy.mul(mix(float(0.7), float(1), rise)) as V3;
    albedo = select(below, albedo.mul(0.45), albedo) as V3;
    // Seasons as on the trees: broadleaf stands turn yellow, orange or
    // red by stand, then brown, then leafless twigs with the ground's snow showing through.
    const t = land.surfaceTemperature(climate, rawHeight, radial as V3);
    const deciduous = float(1).sub(conifer).mul(float(1).sub(shares.tropical));
    const turned = foliage(albedo, t as F, stand.w as F);
    albedo = mix(albedo, turned, deciduous) as V3;
    const bare = leafless(t as F).mul(deciduous);
    // The ground's snow cover, smooth (its patches and rings are the open ground's).
    // The snow line's shape as on the ground (WP-2.80): exposure and noise.
    const tSnow = t.add(
      land.snowLineShift({ up: radial as V3, slope: inputs.slope as V3, fieldPoint: sea }),
    );
    const groundSnow = smoothstep(
      0.3,
      0.7,
      land.snowSmooth(tSnow as F, float(0) as F, climate.z as F),
    );
    const twigs = mix(FALL.twigs.mul(stand.z), land.snowColor, groundSnow.mul(0.5));
    albedo = mix(albedo, select(below, twigs.mul(0.6), twigs), bare) as V3;
    // Snow on the crowns (WP-2.42c): a share of the ground's, less on conifers and on slopes,
    // none on bare twigs (they show the ground's), lying on crowns a few meters across near
    // the camera and an even frost where they shrink under a few pixels.
    const cover = groundSnow
      .mul(mix(float(CANOPY_SNOW.broadleaf), float(CANOPY_SNOW.conifer), conifer))
      .mul(clamp(normal.dot(radial).mul(2.5).sub(1.5), 0, 1))
      .mul(float(1).sub(bare))
      .toVar();
    const snow = cover.toVar();
    const crisp = smoothstep(2, 6, float(CANOPY_SNOW.crownCell).div(max(footprint, 1e-3)))
      .mul(style.shading)
      .toVar();
    If(cover.greaterThan(0).and(crisp.greaterThan(0)), () => {
      // Value noise gathers near its middle: spread it, so the white share is about the cover's.
      const crowns = clamp(
        crownNoiseNode(sea, CANOPY_SNOW.crownCell, seed).mul(1.2).mul(0.5).add(0.5),
        0,
        1,
      );
      const s = CANOPY_SNOW.softness;
      const onCrowns = smoothstep(
        float(1 + s).sub(cover.mul(1 + 2 * s)),
        float(1 + s)
          .sub(cover.mul(1 + 2 * s))
          .add(s),
        crowns,
      );
      snow.assign(mix(cover, onCrowns, crisp));
    });
    albedo = land.wet(albedo);
    albedo = mix(albedo, land.snowColor, snow) as V3;
    // The forest's light, shared with the trees and their impostors (WP-2.50): wrapped sunlight,
    // the conifers' fill (as their far models'), a warm rim and light through the leaves under a
    // low sun.
    const at = L.at(positionWorld as V3);
    const lit = select(
      painted.greaterThan(0.5),
      canopyLight(
        L,
        albedo,
        normal as unknown as V3,
        positionWorld as V3,
        at,
        view as unknown as V3,
        conifer.mul(0.45) as F,
        paint.s,
      ),
      L.shadeDiffuse(albedo, normal as unknown as V3, positionWorld as V3, at, RAMP.lambert),
    );
    return L.applyAerial(lit as V3, apInscatter as V3, apTransmittance as V3);
  })();
  return m;
}
