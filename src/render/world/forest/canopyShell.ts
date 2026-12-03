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
 * - **Shading** (WP-2.42b, P-029). The shell takes the ground's cragginess, read
 *   per vertex and taken at each face's center, in the ground's three bands: on
 *   soft ground (nearly all forest) it is lit by the ground's smooth normal tilted
 *   by the canopy's lumps, so a forested hill shades as a rolling hill and the
 *   walls between stands of different heights do not show as facets; on crags it
 *   keeps the face's own normal. The slope down to the ground at a forest's edge
 *   leans `edgeFacets` of the way to the face's normal at least, so the edge keeps
 *   a lit and a shaded side.
 * - **Color.** Soft faces take the stand at the pixel, so the border between two
 *   stands is the stands' own, not the facets'; rounded and faceted faces take it
 *   at their center: conifer, broadleaf or rainforest canopy from Part I's palette
 *   times the stand's shade, with autumn, bare winter crowns and snow as the trees
 *   have. Seen from below, the sheet is the dark underside of the crowns.
 */
import { DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  clamp,
  Discard,
  dot,
  float,
  Fn,
  fwidth,
  If,
  length,
  max,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  select,
  smoothstep,
  step,
  uniform,
  varyingProperty,
  vec4,
} from 'three/tsl';
import { CANOPY_THRESHOLD, EDGE_RISE, LUMP, LUMP_CELL } from '../../../world/canopy';
import { FALL, foliage, leafless } from './foliage';
import { LAPSE_RATE } from '../../../world/climate';
import {
  crownNoiseNode,
  lumpGradientNode,
  lumpNode,
  sharesNode,
  standNode,
  standTopNode,
} from '../../common/canopyNode';
import type { ClimateTexture } from '../../common/climateTexture';
import { earthElevationNode } from '../../common/seasons';
import type { CityGround } from '../city/cityGround';
import type { LightShading, RoadShading } from '../infra/roadShading';
import { ruralSpeckle } from '../infra/roadShading';
import type { PlanetLighting } from '../lighting/planetLighting';
import { FaceSampler } from '../terrain/faceShading';
import type { TerrainInputs } from '../terrain/terrainInputs';
import { bumpNormal, exaggeratedNormal, facetNormal, orientedFace } from '../terrain/facets';
import type { LandShading } from '../terrain/landShading';

/**
 * The shell is cut where it would lie on the ground: under this height (m), or this share of
 * the distance from the camera (0.6 m at 12 km), whichever is more.
 */
export const SHELL_MIN_LIFT = 0.25;
export const SHELL_LIFT_PER_M = 5e-5;
/** The crowns that hold snow on soft faces: a pattern this many meters across (WP-2.42b). */
export const CROWN_SNOW_CELL = 40;

type F = Node<'float'>;
type U = Node<'uint'>;
type V3 = Node<'vec3'>;

/** Settings shared by the shell's materials, so GUI changes survive world changes. */
export class CanopyStyle {
  /** 0 hides the shell. */
  readonly enabled = uniform(1);
  /** Shell drawn within this distance of the camera (m), flattening over the last `fade`. */
  readonly range = uniform(12_000);
  readonly fade = uniform(3_000);
  /** Within this distance the shell is the understory under instanced crowns (0: none). */
  readonly nearRadius = uniform(0);
  /** The understory's height as a share of H. */
  readonly understory = uniform(0.6);
  /** Lanes along roads: this far beyond the pavement's edge (m). */
  readonly roadMargin = uniform(6);
  /** The world's canopy seed (`canopySeed`). */
  readonly seed = uniform(0, 'uint');
  /** How far the slope at a forest's edge leans to its face's normal at least (WP-2.42b). */
  readonly edgeFacets = uniform(0.5);
  /** The canopy's lumps as a bump on soft faces' smooth normal: 1 as their height says, 0 none. */
  readonly lumpShade = uniform(1);
}

/** What the shell's vertex stage gives the ground's cragginess (WP-2.42b). */
export interface ShellCragInputs {
  /** Unit radial direction. */
  up: V3;
  /** Raw height (m). */
  height: F;
  climate: Node<'vec4'>;
  slope: V3;
  landform: V3;
  /** Forest density 0..1. */
  forest: F;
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
  /**
   * The ground's cragginess at a vertex (`LandShading.cragginess` with the terrain's rock and
   * settlement textures); without it every face is faceted, as before WP-2.42b.
   */
  cragginess?: (v: ShellCragInputs) => F;
  /** 1 shades by cragginess, 0 facets every face (the terrain's `crags`). */
  crags?: F;
}

/** The shell's material: draws a terrain tile's geometry (tileMesh.ts attributes) as canopy. */
export function canopyShellMaterial(d: CanopyShellDeps): MeshBasicNodeMaterial {
  const { style, exaggeration, radius, lighting: L, land } = d;
  const m = new MeshBasicNodeMaterial({ side: DoubleSide });
  const inputs = d.inputs;
  const morph = inputs.morph;
  const tile = inputs.tile;
  const up = inputs.up;
  const surface = inputs.surface;
  const rawHeight = surface.x;
  const seed = style.seed as unknown as U;

  const grid = inputs.grid;
  // Rise, lift, height and cragginess in one varying: a pipeline has 16 locations between stages.
  const shell = varyingProperty('vec4', 'vShell');
  const rise = shell.x;
  const lifted = shell.y;
  const raised = shell.z;
  const crag = shell.w;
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
    const inner = inputs.canopyEdge;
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
    const share = mix(style.understory, float(1), outer);
    const h = top.mul(lift).mul(share).mul(far).mul(style.enabled);
    // The ground's cragginess under the vertex (WP-2.42b); 1 (faceted) without it.
    const cragginess = d.cragginess
      ? d.cragginess({
          up: radial as V3,
          height: rawHeight,
          climate,
          slope: inputs.slope,
          landform: inputs.landform,
          forest: surface.w,
        })
      : float(1);
    shell.assign(vec4(outer, lift, h, cragginess));
    const p = ground.add(radial.mul(h));
    const ap = L.atmosphere.aerialPerspective(modelWorldMatrix.mul(vec4(p, 1)).xyz as V3);
    apInscatter.assign(ap.inscatter);
    apTransmittance.assign(ap.transmittance);
    return p;
  })();

  const { roadStart, roadCount, lightStart, lightCount } = inputs;

  m.colorNode = Fn(() => {
    // Derivatives first, in uniform control flow.
    const footprint = length(fwidth(positionWorld)).toVar();
    const radial = normalize(up).toVar();
    const faceNormal = orientedFace(positionWorld, radial as V3);
    // The face's own normal, the skirts' radial (`facetNormal`): which side of the sheet shows.
    const faceted = facetNormal(positionWorld, radial as V3, radial as V3, land.facets).toVar();
    const face = new FaceSampler(grid, tile, morph, radius, land.facets);
    const faceUp = normalize(face.at(up)).toVar();
    const faceHeight = face.at(rawHeight).toVar();
    // Soft, rounded or faceted as the ground under the face (WP-2.42b, D-228): the band of the
    // vertices' cragginess at the face's center, dithered by the face's jitter.
    const crags = d.crags ?? float(1);
    const band = land
      .facetBand(face.at(crag as F), face.jitter)
      .mul(crags)
      .add(float(1).sub(crags))
      .toVar();
    // The slope at the forest's edge (a face whose lift falls under 1) keeps a lit and a
    // shaded side.
    const edge = float(1).sub(smoothstep(0.9, 0.99, face.at(lifted as F)));
    const lean = max(band, edge.mul(style.edgeFacets)).mul(land.facets).toVar();
    const perFace = step(0.25, band).mul(land.facets).toVar();
    const soft = float(1).sub(perFace);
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

    // The stand at the pixel on soft faces, at the face's center on rounded and faceted ones.
    const standUp = normalize(mix(radial, faceUp, perFace)).toVar();
    const standHeight = mix(rawHeight, faceHeight, perFace);
    const climate = d.climate.sample(standUp as V3);
    const meanT = meanTemperature(climate, standHeight as F);
    const shares = sharesNode(meanT);
    const sea = standUp.mul(radius) as V3;
    const stand = standNode(sea, shares.conifer, shares.tropical, seed);
    // The shading normal: the ground's smooth normal tilted by the canopy's lumps (as tall as the
    // shell is lifted, faded where they shrink under a few pixels) on soft faces, half way to
    // the face's own on rounded ones and the edge's slope, the face's on faceted ones.
    const lumps = lumpGradientNode(sea, seed)
      .mul(raised.mul(LUMP))
      .mul(smoothstep(2, 6, float(LUMP_CELL).div(max(footprint, 1e-3))))
      .mul(style.lumpShade);
    const smooth = bumpNormal(exaggeratedNormal(inputs.normal, radial as V3, exaggeration), lumps);
    const normal = normalize(mix(smooth, faceNormal.normal, lean.mul(faceNormal.usable))).toVar();
    const conifer = stand.y;
    const canopy = mix(
      mix(land.broadleafCanopy, land.coniferCanopy, conifer),
      land.rainforestCanopy,
      shares.tropical,
    ).mul(stand.z);
    // Deeper in the understory, darker; seen from below, the crowns' shaded undersides.
    const view = normalize(positionWorld).negate();
    const below = dot(faceted, view).lessThan(0);
    let albedo: V3 = canopy.mul(mix(float(0.7), float(1), rise)) as V3;
    albedo = select(below, albedo.mul(0.45), albedo) as V3;
    // Seasons as on the trees: broadleaf stands turn yellow, orange or
    // red by stand, then brown, then leafless twigs with the ground's snow showing through.
    const t = land.surfaceTemperature(climate, standHeight as F, standUp as V3);
    const jitter = mix(float(0.5), face.jitter, perFace) as F;
    const deciduous = float(1).sub(conifer).mul(float(1).sub(shares.tropical));
    const turned = foliage(albedo, t as F, stand.w as F);
    albedo = mix(albedo, turned, deciduous) as V3;
    const bare = leafless(t as F).mul(deciduous);
    const groundSnow = land.snowCover(t, float(0) as F, climate.z as F, jitter, float(1) as F);
    const twigs = mix(FALL.twigs.mul(stand.z), land.snowColor, groundSnow.mul(0.5));
    albedo = mix(albedo, select(below, twigs.mul(0.6), twigs), bare) as V3;
    // Snow where the ground has it (cold and wet enough, decided per face as on the
    // ground, per pixel on soft faces), on upward faces, less on conifers.
    const cover = land
      .snowCover(t, float(0) as F, climate.z as F, jitter, float(1) as F)
      .mul(clamp(dot(normal, radial).mul(1.5).sub(0.3), 0, 1))
      // A smooth normal faces up nearly everywhere: soft faces hold a little less.
      .mul(mix(mix(float(0.8), float(0.45), conifer), mix(float(0.7), float(0.35), conifer), soft))
      .mul(float(1).sub(bare));
    // On soft faces the crowns hold it (WP-2.42b): white where a pattern of crowns and the
    // canopy's lumps rises over the cover's share, dark between, so a snowy forest stays a
    // forest without the facets' speckle; its mean where the crowns shrink under a few pixels.
    const fine = smoothstep(2, 6, float(CROWN_SNOW_CELL / 4).div(max(footprint, 1e-3)));
    const crowns = crownNoiseNode(sea, CROWN_SNOW_CELL, seed)
      .mul(0.5)
      .add(crownNoiseNode(sea, CROWN_SNOW_CELL / 4, seed).mul(fine.mul(0.35)))
      .add(lumpNode(sea, seed).mul(0.2))
      .mul(0.5)
      .add(0.5);
    // Value noise gathers near its middle: spread it, so the white share is about the cover's.
    const dappled = step(float(1).sub(cover), clamp(crowns.sub(0.5).mul(2.4).add(0.5), 0, 1));
    const crisp = smoothstep(2, 6, float(CROWN_SNOW_CELL).div(max(footprint, 1e-3)))
      .mul(soft)
      .mul(step(1e-3, cover));
    const snow = mix(cover, dappled, crisp);
    albedo = land.wet(albedo);
    albedo = mix(albedo, land.snowColor, snow) as V3;
    const lit = L.shadeDiffuse(albedo, normal as V3, positionWorld as V3);
    return L.applyAerial(lit, apInscatter as V3, apTransmittance as V3);
  })();
  return m;
}
