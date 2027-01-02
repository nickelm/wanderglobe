/**
 * How the water's surface looks (docs/water/water-surface.md): a painted sheet over the terrain's
 * own painted water. From the bottom up a fragment is the bed, seen through the refracting surface
 * and lost with depth; the silt or rock flour in the water; brushstrokes along the flow; the sky
 * and the sun mirrored by its ripples; and foam where the water breaks or meets a shore.
 *
 * Every pattern moves with the water: two copies of it, half a cycle apart, run along the flow
 * and fade out before they are drawn out of shape. Each comes back as another part of the texture:
 * the same one would repeat at its place, cycle after cycle, and seem to stand still. Strokes come from a texture that holds them at
 * several headings; the two nearest the flow's are blended, so they bend with a river without a
 * seam. The texture coordinates start over at some tiles' edges, so every pattern repeats in their
 * period (`BRUSHWORK`).
 *
 * What a pixel cannot show is not worked out: the smaller strokes from afar, the bed under deep
 * water, foam lines off the shore. Reads inside those branches take the coordinates' derivatives
 * from outside, as WGSL asks.
 */
import { DoubleSide, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu';
import type { Node, Texture } from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  clamp,
  dFdx,
  dFdy,
  Discard,
  dot,
  exp,
  float,
  floor,
  Fn,
  fract,
  fwidth,
  If,
  int,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  sqrt,
  texture,
  uniform,
  varyingProperty,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { SEDIMENT } from '../../../common/water/plannedShading';
import type { ClimateTexture } from '../../../common/climateTexture';
import { RAMP } from '../../lighting/planetLighting';
import type { PlanetLighting } from '../../lighting/planetLighting';
import type { LandShading } from '../../terrain/landShading';
import { shallowDepth } from '../waterShading';
import type { WaterShading } from '../waterShading';
import { lowShare, SURFACE_PULL } from '../seaLevel';
import {
  BREAKERS,
  rowBendsNode,
  rowClimbNode,
  rowFoamNode,
  rowFrontNode,
  rowHeightNode,
  rowInNode,
  rowLengthNode,
  rowOf,
  rowPhaseNode,
  rowShapeNode,
  rowStrengthNode,
  runUpMostNode,
  runUpShapeNode,
  tongueStrengthNode,
} from './breakers';
import { brushTexture, STROKES, strokeTexture } from './brushTexture';
import { RAIN_RINGS, rainRingsNode, RIPPLES, rippleSlopeNode } from './ripples';
import { SHEET } from './sheetMesh';
import { SHEET_LOD } from './sheetTiles';
import {
  SWELL,
  SWELL_SEEN,
  swellAtNode,
  swellShareNode,
  swellSlopeNode,
  swellStrengthNode,
} from './swell';
import { sceneUniform } from '../../../common/sceneUniforms';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const SURFACE_LOOK = {
  /** The sheet stands this far over the terrain's water (m). */
  lift: 0.03,
  /** And it is moved this share of its distance toward the eye. */
  pull: SURFACE_PULL,
  /** On steep faces also this many cells nearer it. */
  before: 2.5,
  /** Light lost per meter of water: rivers and lakes are greener than the sea. */
  absorption: { fresh: [0.75, 0.2, 0.2] as const, sea: [0.35, 0.05, 0.035] as const },
  /**
   * What the sea takes besides near the eye, all of it at the first distance (m) and none past the
   * second: a wader is to stand in water and not in air, while the shoals keep their colors from
   * above and from afar.
   */
  close: { sea: [0.15, 0.19, 0.175] as const, within: [14, 55] as const },
  /** The share of the deep color that even shallow water has, so that it reads as water. */
  veil: 0.3,
  /** Depth added to fresh water's own for its color (m): running, standing. */
  deeper: [0.35, 1.3] as const,
  /**
   * Near the eye running water gives up this share of its veil and of its added depth, all of it
   * within the first distance and none past the second (m): one sees a ford's bed at one's feet.
   */
  clear: { share: 0.8, within: [12, 60] as const },
  /** A wet bed is this much darker than a dry one. */
  wet: 0.72,
  /** Deep fresh water (linear albedo): blue-green. */
  fresh: [0.01, 0.088, 0.122] as const,
  /** Water full of rock flour: milky turquoise. */
  flour: [0.17, 0.3, 0.3] as const,
  /** What the light strokes add to the water's color. */
  tint: [0.02, 0.05, 0.05] as const,
  /** The same over a deep lake's floor: dark blue. */
  lake: [0.005, 0.03, 0.068] as const,
  mud: [0.17, 0.14, 0.098] as const,
  /** Foam in the light and in its hollows (linear albedo). */
  foam: [0.8, 0.83, 0.82] as const,
  foamShade: [0.36, 0.5, 0.55] as const,
  /** The exponent of the mirror's strength over the angle: 5 in nature, less shows more sky. */
  sheen: 4,
  /** The strokes' strength: their tone, their slopes along s and t, the waves across them. */
  strokes: [0.6, 0.42, 0.42, 0.6] as const,
  /** How far the waves across the current lean, over the ripples. */
  bands: 2.4,
  /** The tone from which a fall's strokes are white: at its lip, at its foot. */
  gaps: [0.27, 0.02] as const,
  /** The brightest the sun's glint gets, over the sunlight on a white surface. */
  glint: 0.22,
  /** The light that comes through a row of waves before it breaks: added to the water's color. */
  through: [0.03, 0.2, 0.15] as const,
  /** What a tongue of water leaves on the beach: its color and its cover while it is fresh. */
  washed: [0.05, 0.045, 0.035] as const,
  washedCover: 0.34,
  /** The strokes' contrast on standing water: without wind, and in a full one. */
  contrast: [0.6, 1.3] as const,
  /** At low tide a channel keeps at least this share of its depth: the river still runs in it. */
  kept: 0.35,
};

/**
 * The brush texture's lattices on the water: whole numbers (p, q), with which it repeats every
 * `SHEET.period` / √(p² + q²) m, turned by atan(q / p). Whole numbers make each pattern repeat over
 * the texture coordinates' own period too, where they start over between two tiles. The broad ones
 * are turned against each other: in one line their repeats show as rows on open water.
 */
export const BRUSHWORK = {
  /** Strokes: 16 m to the texture; 105 m; close to the eye 4.3 m. */
  fine: [256, 0],
  broad: [33, 21],
  small: [960, 0],
  /** The bed's dabs and stones: 21 m, 6.4 m. */
  dabs: [192, 0],
  stones: [640, 0],
  /** Patches of wind and calm: 540 m and 170 m. */
  gusts: [7, 3],
  puffs: [13, -21],
} as const satisfies Record<string, readonly [number, number]>;
export type Lattice = (typeof BRUSHWORK)[keyof typeof BRUSHWORK];
/** From one cycle of a moving pattern to the next, this far on in the texture (its widths). */
const ELSEWHERE = [0.381966, 0.754878] as const;
/** What the brush texture is `m` meters wide with a lattice. */
const latticeSize = ([p, q]: Lattice) => SHEET.period / Math.hypot(p, q);

export interface SheetUniforms {
  /** The tide as a share of half its range (`tidePhase`), −1 to 1. */
  tide: { value: number };
  /** Seconds the water has moved for. */
  clock: { value: number };
  /** The wind over the water (m/s, world axes), and its speed. */
  wind: { value: Vector3 };
  windSpeed: { value: number };
  /** The wind the height of the waves follows (m/s): `windSpeed`'s, eased (`WaterSurface`). */
  swellWind: { value: number };
  /** The rain's intensity, 0 to 1. */
  rain: { value: number };
  /** How strong each part is drawn, 1 as painted, 0 not at all: waves, wind's ripples, rain's rings. */
  waves: { value: number };
  ripples: { value: number };
  rings: { value: number };
}

export interface SheetMaterial {
  material: MeshBasicNodeMaterial;
  uniforms: SheetUniforms;
  /** What another material over the same meshes needs to lie where this one does (`mirror.ts`). */
  shared: SheetShared;
  dispose(): void;
}

export interface SheetShared {
  /** Where the sheet stands at a vertex, camera-relative (m); for a vertex stage. */
  stand(): SheetStand;
  tide: V4;
  water: V4;
  flow: V4;
  place: V4;
  dualS: V3;
  dualT: V3;
  brush: Texture;
  /** The wind's work on the water, 0 to 1. */
  breeze: F;
}

/** A vertex of the sheet as it stands now. */
export interface SheetStand {
  /** Its attribute, its place before it is moved, and where it stands (m from the eye). */
  at: V3;
  rel: V3;
  p: V3;
  up: V3;
  /** The planet-centered place (m). */
  planet: V3;
  /** What the tide moves the water by (m). */
  moved: F;
  /**
   * The waves: meters off the tide's shore, the rows' height at the break (m), what they lift the
   * water by here (m), and the most their tongues climb (m).
   */
  wave: V4;
  /** The swell's strength here, its part of the depth and the shore in it. */
  swell: F;
}

/** What the material reads of the scene it is drawn in. */
export interface SheetScene {
  lighting: PlanetLighting;
  water: WaterShading;
  land: LandShading;
  climate: ClimateTexture;
}

export function sheetMaterial(scene: SheetScene): SheetMaterial {
  const { lighting: L, water, land, climate } = scene;
  const look = SURFACE_LOOK;
  const tide = sceneUniform(0);
  const clock = sceneUniform(0);
  const wind = sceneUniform(new Vector3());
  const windSpeed = sceneUniform(0);
  const swellWind = sceneUniform(0);
  const rain = sceneUniform(0);
  const [wavesOn, ripplesOn, ringsOn] = [sceneUniform(1), sceneUniform(1), sceneUniform(1)];
  const breeze = smoothstep(RIPPLES.wind[0], RIPPLES.wind[1], windSpeed) as F;
  const brush = brushTexture();
  const strokeLayers = strokeTexture();
  const dual = (name: 'dualS' | 'dualT') =>
    uniform(new Vector3(1, 0, 0)).onObjectUpdate(
      ({ object }) => (object?.userData[name] as Vector3 | undefined) ?? new Vector3(1, 0, 0),
    ) as unknown as V3;
  const dualS = dual('dualS');
  const dualT = dual('dualT');
  /** The tile's cell size (m). */
  const cell = uniform(3).onObjectUpdate(
    ({ object }) => (object?.userData.cell as number | undefined) ?? 3,
  );

  // The mesh's attributes (sheetMesh.ts).
  const waterAt = attribute('water', 'vec4') as V4;
  const flowAt = attribute('flow', 'vec4') as V4;
  const placeAt = attribute('place', 'vec4') as V4;
  const tideAt = attribute('tide', 'vec4') as V4;
  const wavesAt = attribute('waves', 'vec4') as V4;

  const m = new MeshBasicNodeMaterial({ side: DoubleSide, transparent: true, depthWrite: true });
  // Three draws a clear two-sided material twice, its backs first. The sheet reads what lies under
  // it from a copy and writes its depth, so that one draw gives the same picture.
  m.forceSinglePass = true;
  m.name = 'water surface';
  const apIn = varyingProperty('vec3', 'vWaterInscatter');
  const apTr = varyingProperty('vec3', 'vWaterTransmittance');
  const temperature = varyingProperty('float', 'vWaterTemperature');
  /** How far the tide has moved the water's level (m). */
  const moved = varyingProperty('float', 'vWaterMoved') as F;
  /** `SheetStand.wave`. */
  const wave = varyingProperty('vec4', 'vWaterWave') as V4;
  /** `SheetStand.swell`. */
  const swells = varyingProperty('float', 'vWaterSwell') as F;

  const stand = (): SheetStand => {
    const at = attribute('position', 'vec3') as V3;
    const rel = modelWorldMatrix.mul(vec4(at, 1)).xyz.toVar();
    const planet = rel.add(L.eye).toVar();
    const up = normalize(planet).toVar() as unknown as V3;
    const far = length(rel).toVar();
    // At low tide the sheet sinks with the tide, and the terrain's own water farther (`LowSea`):
    // where the bed comes out, it is the terrain's ground that shows. Far from the eye neither
    // sinks. A river's channel keeps some of its water.
    const ebb = min(tide.mul(tideAt.x), 0)
      .mul(lowShare(far as F))
      .toVar();
    const running = max(ebb, max(waterAt.x, 0).mul(look.kept - 1));
    ebb.assign(mix(running, ebb, clamp(tideAt.w, 0, 1)));
    const lifted = max(tide.mul(tideAt.x), 0).add(ebb).toVar();
    const off = mix(wavesAt.y, tide.lessThan(0).select(wavesAt.x, wavesAt.z), abs(tide)).toVar();
    // The swell, out where the water is deep enough, and off the shore.
    const strong = flowAt.z
      .mul(swellStrengthNode(wavesAt.w as F, swellWind as F))
      .mul(swellShareNode(waterAt.x.add(ebb) as F, off as F))
      .mul(wavesOn)
      .toVar();
    const swell = float(0).toVar();
    If(strong.greaterThan(1e-3), () => {
      swell.assign(swellAtNode(placeAt.xy as V2, clock as F, far as F));
    });
    // The rows of waves, where they are high enough in the picture to show their height, and the
    // tongue that runs up the beach.
    const high = rowHeightNode(wavesAt.w as F, swellWind as F)
      .mul(wavesOn)
      .toVar();
    const run = max(wavesAt.z.sub(wavesAt.x), 0).div(max(tideAt.x.mul(2), 0.1));
    const climb = runUpMostNode(high as F, max(run, 8) as F).toVar();
    const lift = float(0).toVar();
    const ground = waterAt.x.add(lifted).toVar();
    const climbs = float(0).toVar();
    If(high.greaterThan(0.005).and(off.lessThan(BREAKERS.far[0])), () => {
      const at0 = placeAt.xy as V2;
      const bends = rowBendsNode(at0).toVar() as F;
      const { row, u } = rowOf(rowPhaseNode(off as F, bends, clock as F).toVar() as F);
      const number = row.toVar() as F;
      const tongue = rowOf(rowPhaseNode(float(0) as F, bends, clock as F).toVar() as F);
      const last = tongue.row.toVar() as F;
      const strength = rowStrengthNode(number, placeAt.xy as V2).toVar() as F;
      const here = rowInNode(high.mul(strength) as F, ground as F, off as F).height.toVar() as F;
      const raised = float(1).sub(smoothstep(BREAKERS.raised[0], BREAKERS.raised[1], far));
      const near = float(1).sub(smoothstep(BREAKERS.shallows[0], BREAKERS.shallows[1], off));
      const part = u.toVar() as F;
      lift.assign(
        here
          .mul(rowShapeNode(part, rowFrontNode(here, off as F, far as F)).shape)
          .mul(raised)
          .add(
            climb
              .mul(tongueStrengthNode(rowStrengthNode(last, at0), last, at0))
              .mul(runUpShapeNode(tongue.u.toVar() as F))
              .mul(near),
          ),
      );
      // On the beach the sheet lies on the sand as far as a tongue gets, to leave it wet, and for
      // the ground's rise over a cell and a half beyond: a triangle that ended lower would run into
      // the sand and cut the film in steps.
      climbs.assign(min(ground.negate(), climb.add(0.05).add(cell.mul(1.5).div(max(tideAt.y, 1)))));
    });
    const rise = lifted.add(max(swell.mul(strong).add(lift), climbs)).add(look.lift);
    // On a fall's face the terrain's coarser triangles stand out by up to a cell or two: the sheet
    // is moved before them along the line of sight, which leaves its place in the picture alone.
    const upright = max(dot(normalize(attribute('normal', 'vec3') as V3), up), 0);
    const face = smoothstep(0.97, 0.75, upright).mul(cell).mul(look.before);
    const p = rel
      .add(up.mul(rise))
      .mul(float(1 - look.pull).sub(min(face.div(max(far, 1)), 0.3)))
      .toVar() as unknown as V3;
    return {
      at,
      rel: rel as unknown as V3,
      p,
      up,
      planet: planet as unknown as V3,
      moved: lifted as F,
      wave: vec4(off, high, lift, climb) as V4,
      swell: strong as F,
    };
  };
  m.positionNode = Fn(() => {
    const { at, rel, p, up, planet, ...now } = stand();
    moved.assign(now.moved);
    wave.assign(now.wave);
    swells.assign(now.swell);
    const ap = L.atmosphere.aerialPerspective(p as unknown as V3, 10, true);
    apIn.assign(ap.inscatter);
    apTr.assign(ap.transmittance);
    temperature.assign(
      land.surfaceTemperature(climate.sample(up), length(planet).sub(L.radius) as F, up),
    );
    return at.add(p.sub(rel));
  })();

  /** The brush texture's own coordinates at `st` (m) on a lattice. */
  const on = (st: V2, [p, q]: Lattice): V2 =>
    (q === 0
      ? st.mul(p / SHEET.period)
      : vec2(st.x.mul(p).add(st.y.mul(q)), st.y.mul(p).sub(st.x.mul(q))).div(SHEET.period)) as V2;
  /**
   * The strokes at `st` (m) on a lattice, along `heading` (in half turns from s to t) and carried
   * by `velocity` (m/s) in cycles of `cycle` s: how far the tone lies over its mean, its slopes
   * along s and t, and the tone of the low waves across the heading. `dx` and `dy` are the
   * derivatives of `st` over the picture.
   */
  const strokes = (
    st: V2,
    [dx, dy]: readonly [V2, V2],
    velocity: V2,
    heading: F,
    lattice: Lattice,
    cycle: number,
    salt: number,
  ): V4 => {
    // The two layers nearest the heading. The last one's other neighbor is the first.
    const [p, q] = lattice.map((c) => c / Math.hypot(...lattice)) as [number, number];
    const turns = fract(heading.sub(Math.atan2(q, p) / Math.PI))
      .mul(STROKES.turns)
      .toVar();
    const layer = min(floor(turns), STROKES.turns - 1).toVar();
    const next = layer.add(1).mod(STROKES.turns).toVar();
    // Most headings show one layer nearly alone, whose edges a blend would soften.
    const between = smoothstep(0.2, 0.8, turns.sub(layer)).toVar();
    const along = [on(dx, lattice).toVar(), on(dy, lattice).toVar()] as const;
    const copy = (turn: F, shift: number): V4 => {
      const from = st.sub(velocity.mul(fract(turn).sub(0.5).mul(cycle))).add(shift);
      const at = on(from as V2, lattice)
        .add(fract(floor(turn).mul(vec2(...ELSEWHERE))))
        .toVar();
      const read = (k: F) =>
        texture(strokeLayers, at)
          .depth(int(k))
          .grad(...along);
      return mix(read(layer as F), read(next as F), between) as V4;
    };
    const turn = clock.div(cycle).add(salt);
    const one = fract(turn).toVar();
    const share = float(1)
      .sub(abs(one.mul(2).sub(1)))
      .toVar();
    // Two copies at half strength each have less contrast than one: without this the strokes pale
    // twice a cycle.
    const even = share.mul(share).add(share.oneMinus().mul(share.oneMinus())).inverseSqrt();
    const read = mix(
      copy(turn.add(0.5) as F, latticeSize(lattice) * 0.37),
      copy(turn as F, 0),
      share,
    )
      .sub(0.5)
      .mul(vec4(...look.strokes))
      .mul(even)
      .toVar() as unknown as V4;
    if (q === 0) return read;
    // The slopes come along the texture's axes.
    return vec4(
      read.x,
      read.y.mul(p).sub(read.z.mul(q)),
      read.y.mul(q).add(read.z.mul(p)),
      read.w,
    ) as V4;
  };
  /**
   * 1 − x for the dot product of two unit vectors: rounding takes one past 1 now and then, and `pow`
   * of a negative number is not a number.
   */
  const under1 = (x: F): F => clamp(float(1).sub(x), 0, 1) as F;
  /** A tone (0 to 1) of what lies about 0. Drawn-out noise lies close to it, so this firms it. */
  const firm = (x: F, by: number): F => clamp(x.mul(by).add(0.5), 0, 1) as F;

  m.colorNode = Fn(() => {
    const st = placeAt.xy as V2;
    const tile = placeAt.zw;
    const relative = positionWorld as unknown as V3;
    const at = L.at(relative);
    const up = at.up;
    const v = normalize(relative.negate()).toVar() as unknown as V3;
    const across = [dFdx(st).toVar(), dFdy(st).toVar()] as unknown as [V2, V2];
    const footprint = max(length(abs(across[0]).add(abs(across[1]))), 1e-3).toVar();
    const sea = clamp(flowAt.z, 0, 1).toVar();
    const still = clamp(flowAt.w, 0, 1).toVar();
    const running = clamp(float(1).sub(sea).sub(still), 0, 1).toVar();
    const flow = flowAt.xy.toVar() as unknown as V2;
    const speed = length(flow).toVar();
    const turbulence = clamp(waterAt.z, 0, 1).toVar();
    const turbidity = clamp(waterAt.w, 0, 1).toVar();
    /** The water's depth between the waves, and with them. */
    const resting = waterAt.x.add(moved).toVar();
    const depth = resting.add(wave.z).toVar();
    // The water's edge fades over 7 cm of depth, but on a flat beach over no more than 2 m. It
    // fades on the land's side: on the water's the painted water would show as a rim.
    const edge = max(fwidth(depth), min(float(1.6).div(tideAt.y), 0.07));
    const covered = smoothstep(edge.mul(-1.1), edge.mul(0.1), depth).toVar();
    /** Whether rows of waves run in here. */
    const breaking = smoothstep(0.01, 0.06, wave.y)
      .mul(float(1).sub(smoothstep(0.94 * BREAKERS.far[0], BREAKERS.far[0], wave.x)))
      .toVar();
    // Where the tide has moved the shore, the distance to it is the depth over the bed's slope,
    // which is 0 at the water's edge at every tide; the cells know the mean tide's shore, and only
    // a few cells off.
    const shore = mix(
      waterAt.y,
      depth.mul(tideAt.y),
      max(smoothstep(0.5, 3, abs(moved.mul(tideAt.y))), breaking),
    ).toVar();
    const shorePixel = max(fwidth(shore), 1e-3).toVar();

    const frozen = smoothstep(-1.5, -4, temperature).mul(still);
    // Toward the end of its range the sheet gives way to the painted water.
    const given = float(1).sub(
      smoothstep(0.6 * SHEET_LOD.range, 0.95 * SHEET_LOD.range, length(relative)),
    );
    // The rows of waves: this place's part of one, and the sand a tongue has left wet.
    const bends = rowBendsNode(st).toVar() as F;
    const phase = rowPhaseNode(wave.x as F, bends, clock as F).toVar() as F;
    const offX = dFdx(wave.x).toVar();
    const offY = dFdy(wave.x).toVar();
    const washed = float(0).toVar();
    const { row, u: ofRow } = rowOf(phase);
    const rowNumber = row.toVar() as F;
    const u = ofRow.toVar() as F;
    const strength = rowStrengthNode(rowNumber, st).toVar() as F;
    const tongue = rowOf(rowPhaseNode(float(0) as F, bends, clock as F).toVar() as F);
    const tongueNumber = tongue.row.toVar() as F;
    const ofTongue = tongue.u.toVar() as F;
    const tongueStrong = rowStrengthNode(tongueNumber, st).toVar() as F;
    If(breaking.greaterThan(0).and(resting.lessThan(0)), () => {
      const z = resting.negate();
      const reached = (n: F, s: F) => {
        const most = wave.w.mul(tongueStrengthNode(s, n, st)).toVar();
        return float(1).sub(smoothstep(most.mul(0.75), most.add(1e-3), z)) as F;
      };
      const last = tongueNumber.sub(1).toVar() as F;
      const run = float(1).sub(ofTongue);
      washed.assign(
        max(
          reached(tongueNumber, tongueStrong)
            .mul(smoothstep(BREAKERS.up * 0.6, BREAKERS.up, ofTongue))
            .mul(run.mul(0.5).add(0.5)),
          reached(last, rowStrengthNode(last, st)).mul(run).mul(0.5),
        ).mul(breaking),
      );
    });
    const film = washed.mul(look.washedCover).toVar();
    const alpha = max(covered, film)
      .mul(clamp(tideAt.z, 0, 1))
      .mul(given)
      .mul(float(1).sub(frozen))
      .toVar();
    // A tile ends at its edge; its triangles reach half a cell farther.
    const outside = tile.x
      .lessThan(0)
      .or(tile.y.lessThan(0))
      .or(tile.x.greaterThanEqual(1))
      .or(tile.y.greaterThanEqual(1));
    Discard(outside.or(alpha.lessThan(0.01)));

    const slope = normalize(attribute('normal', 'vec3')).toVar() as unknown as V3;
    const upright = max(dot(slope, up), 0.05).toVar();
    const steep = sqrt(max(float(1).sub(upright.mul(upright)), 0)).div(upright);
    const falling = smoothstep(0.35, 1.2, steep).mul(running).toVar();
    // Only running water stands on a slope.
    const geometry = normalize(
      mix(up, slope, max(falling, smoothstep(0.02, 0.2, steep).mul(running))),
    ).toVar() as unknown as V3;

    // The brushwork. Running water draws its strokes along the flow, standing water across the
    // wind, as its small waves lie.
    const standing = sea.add(still);
    // The wind along the texture's axes; without any the strokes lie as they always did.
    const blown = vec2(dot(wind, dualS), dot(wind, dualT)).toVar();
    const windy = smoothstep(0.3, 1.5, length(blown)).toVar();
    const downwind = blown.div(max(length(blown), 1e-3)).toVar();
    const lie = vec2(downwind.y.negate(), downwind.x).toVar();
    // Strokes have no direction: the end of them nearer the calm air's.
    lie.mulAssign(dot(lie, vec2(-0.38, 0.92)).lessThan(0).select(-1, 1));
    const drift = mix(vec2(0.34, 0.14), downwind.mul(0.37), windy).mul(
      sea.mul(1.6).add(still.mul(0.5)).mul(breeze.mul(1.1).add(0.55)),
    );
    const velocity = flow
      .mul(min(float(4).div(max(speed, 0.01)), 1))
      .mul(falling.mul(1.5).add(1))
      .add(drift)
      .toVar() as unknown as V2;
    const along = normalize(
      flow.add(mix(vec2(-0.38, 0.92), lie, windy).mul(standing.mul(0.12))).add(vec2(1e-4, 0)),
    ).toVar() as unknown as V2;
    const heading = atan(along.y, along.x).div(Math.PI).toVar() as F;
    // Close to the eye a third, smaller brush breaks the fine strokes up. A layer is read only
    // where a pixel is small enough to show it, and fades out before.
    const near = float(1)
      .sub(smoothstep(0.03, 0.16, footprint))
      .toVar();
    // Seen from the side a pixel is long and narrow, and shows strokes by its narrow way as far as
    // the filter tells the two apart.
    const [wideWay, highWay] = [length(across[0]), length(across[1])];
    const narrow = max(min(wideWay, highWay), max(wideWay, highWay).div(4));
    const shown = float(1)
      .sub(smoothstep(0.75, 1.5, narrow))
      .toVar();
    const wide = float(1)
      .sub(smoothstep(10, 20, footprint))
      .toVar();
    const layer = (lattice: Lattice, cycle: number, salt: number, share: F): V4 => {
      const out = vec4(0).toVar();
      If(share.greaterThan(0), () => {
        out.assign(strokes(st, across, velocity, heading, lattice, cycle, salt).mul(share));
      });
      return out as unknown as V4;
    };
    const fine = layer(BRUSHWORK.fine, 3.3, 0.13, shown as F);
    const broad = layer(BRUSHWORK.broad, 9, 0.61, wide as F);
    const small = layer(BRUSHWORK.small, 1.7, 0.37, near as F);
    const fineTone = mix(
      firm(fine.x as F, 2.1),
      firm(fine.x.add(small.x) as F, 1.45),
      near,
    ).toVar();
    // Slow patches of wind and calm run through the broad tones. From afar, where the strokes'
    // repeats would lie side by side, they take over.
    const drifting = st.sub(vec2(0.25, 0.1).mul(clock)) as V2;
    const gusts = texture(brush, on(drifting, BRUSHWORK.gusts))
      .x.add(texture(brush, on(drifting, BRUSHWORK.puffs)).x)
      .mul(0.5)
      .sub(0.5)
      .toVar() as F;
    const afar = smoothstep(0.6, 4, footprint).toVar();
    const broadTone = firm(mix(broad.x, gusts.mul(1.3), afar.mul(0.5).add(0.35)) as F, 2.3).toVar();
    // Low waves that lie across the current and take the sky in bands.
    const band = firm(mix(broad.w, gusts, afar.mul(0.8)) as F, 2.4).toVar();

    // Ripples: the slopes of the brushwork and, at sea, of the swell.
    const pocked = rain.mul(ringsOn).toVar();
    const ripple = rippleSlopeNode(breeze, sea as F, still as F, gusts)
      .mul(ripplesOn)
      .add(pocked.mul(RAIN_RINGS.rough))
      .add(clamp(speed.mul(0.05), 0, 0.12))
      .add(turbulence.mul(0.3))
      .toVar();
    const slopes = fine.yz
      .mul(ripple.mul(3.2))
      .add(broad.yz.mul(ripple))
      .add(along.mul(band.sub(0.5).mul(ripple).mul(look.bands)))
      .add(small.yz.mul(ripple.mul(2.2)))
      .toVar();
    /** Lighter on the swell's crests, darker in its troughs. */
    const swellTone = float(0).toVar();
    /** How far a wave's side turns to the eye, and how much light comes through it by its crest. */
    const side = float(0).toVar();
    const clear = float(0).toVar();
    /** What the swell leaves of the brush's strokes, which would hide its shape. */
    const strokesLeft = float(1).toVar();
    If(swells.greaterThan(1e-3).and(footprint.lessThan(SWELL_SEEN)), () => {
      const swell = swellSlopeNode(st, clock as F, footprint as F).toVar();
      const group = smoothstep(...SWELL.group, swell.w);
      const lean = swell.xy.mul(swells).mul(group).toVar();
      strokesLeft.assign(float(1).sub(smoothstep(0.4, 2.2, swells).mul(SWELL.covers)));
      slopes.assign(slopes.mul(strokesLeft).add(lean.mul(SWELL.leans)));
      const eyeward = vec2(dot(v, dualS), dot(v, dualT)).toVar();
      side.assign(
        clamp(
          dot(lean, eyeward)
            .negate()
            .div(max(length(eyeward), 1e-3))
            .div(SWELL.side),
          0,
          1,
        ),
      );
      const crest = smoothstep(-0.1, 0.8, swell.z);
      clear.assign(side.mul(crest));
      swellTone.assign(
        swell.z
          .mul(min(swells.mul(SWELL.tone[0]), SWELL.tone[1]))
          .mul(group)
          .sub(side.mul(float(1).sub(crest)).mul(SWELL.shade)),
      );
    });
    // The rows' own slopes. The way off the shore comes from the distance's change over the picture.
    const front = float(0.3).toVar();
    const broken = float(0).toVar();
    const spilling = float(0).toVar();
    /** How much of a row's clear front shows here, and how far up it this is. */
    const wall = float(0).toVar();
    const climbed = float(0).toVar();
    const rowSeen = float(0).toVar();
    const face = float(0).toVar();
    const det = across[0].x.mul(across[1].y).sub(across[0].y.mul(across[1].x));
    const seaward = vec2(
      offX.mul(across[1].y).sub(offY.mul(across[0].y)),
      offY.mul(across[0].x).sub(offX.mul(across[1].x)),
    )
      .mul(det.lessThan(0).select(-1, 1))
      .toVar();
    If(breaking.greaterThan(0), () => {
      const long = rowLengthNode(wave.x as F).toVar();
      rowSeen.assign(
        breaking.mul(
          float(1).sub(smoothstep(BREAKERS.seen[0], BREAKERS.seen[1], footprint.div(long))),
        ),
      );
      const here = rowInNode(wave.y.mul(strength) as F, resting as F, wave.x as F);
      broken.assign(here.broken);
      spilling.assign(here.spilling);
      front.assign(rowFrontNode(here.height, wave.x as F, length(relative) as F));
      const { slope: leans } = rowShapeNode(u, front as F);
      const lean = here.height.mul(leans).div(long).toVar();
      wall.assign(smoothstep(0.05, 0.3, lean).mul(rowSeen));
      // Smooth: strokes across a front would hide its shape.
      slopes.mulAssign(float(1).sub(wall.mul(0.8)));
      slopes.addAssign(
        seaward.div(max(length(seaward), 1e-9)).mul(clamp(lean, -0.45, 0.95).mul(rowSeen)),
      );
      // The front that rises toward the shore lets the light through until it breaks.
      climbed.assign(rowClimbNode(u, front as F));
      face.assign(wall.mul(smoothstep(0.4, 0.85, climbed)).mul(float(1).sub(broken.mul(0.6))));
    });
    const ringed = float(0).toVar();
    If(pocked.greaterThan(0.005).and(footprint.lessThan(RAIN_RINGS.seen[1])), () => {
      const rings = rainRingsNode(st, clock as F, pocked as F, footprint)
        .mul(float(1).sub(smoothstep(RAIN_RINGS.seen[0], RAIN_RINGS.seen[1], footprint)))
        .toVar();
      slopes.addAssign(rings.xy);
      ringed.assign(rings.z);
    });
    const normal = normalize(
      geometry.sub(dualS.mul(slopes.x)).sub(dualT.mul(slopes.y)),
    ).toVar() as unknown as V3;

    // The water: light lost on the way down and up, and what the water carries.
    const level = dot(v, up).toVar();
    // Fresh water counts a little deeper than it is, a lake or a pond more so: they are to read as
    // water from afar, not as wet ground.
    const away = float(1).sub(
      float(1)
        .sub(smoothstep(...look.clear.within, length(relative)))
        .mul(float(1).sub(still))
        .mul(float(1).sub(sea))
        .mul(look.clear.share),
    );
    const optical = max(depth, 0).add(
      smoothstep(0.02, 0.3, depth)
        .mul(mix(look.deeper[0], look.deeper[1], still))
        .mul(away)
        .mul(float(1).sub(sea)),
    );
    const path = max(shallowDepth(optical as F, water.reliefScale as unknown as F), 0)
      .mul(float(1).add(float(0.75).div(max(level, 0.35))))
      .toVar();
    const close = float(1).sub(smoothstep(...look.close.within, length(relative)));
    const lost = mix(
      vec3(...look.absorption.fresh),
      vec3(...look.absorption.sea).add(vec3(...look.close.sea).mul(close)),
      sea,
    );
    const deepSea = mix(
      water.coastalColor as unknown as V3,
      water.deepColor as unknown as V3,
      smoothstep(4, 40, depth),
    );
    const deepLake = mix(vec3(...look.fresh), vec3(...look.lake), smoothstep(3, 22, depth));
    const deep = mix(deepLake, deepSea, sea);
    // How much of the bed shows through.
    const through = exp(path.mul(lost).negate())
      .mul(smoothstep(0.05, 0.5, depth).mul(away).mul(-look.veil).add(1))
      .toVar() as unknown as V3;
    const load = mix(
      vec3(...look.flour),
      water.siltColor as unknown as V3,
      smoothstep(1, 9, temperature),
    );
    const clouded = float(1)
      .sub(exp(path.mul(pow(turbidity, 3)).mul(-7)))
      .mul(mix(float(0.22), float(1), smoothstep(0.55, 0.95, turbidity)))
      .mul(water.siltStrength);
    // The bed, where the refracted ray meets it.
    const flatView = v.sub(up.mul(level));
    const bend = float(1)
      .div(sqrt(max(float(1.77).sub(dot(flatView, flatView)), 0.6)))
      .mul(clamp(depth, 0, 6))
      .toVar();
    const bedAt = st
      .sub(vec2(dot(flatView, dualS), dot(flatView, dualT)).mul(bend))
      .add(slopes.mul(clamp(depth, 0, 2)).mul(0.6))
      .toVar() as unknown as V2;
    const coarse = clamp(
      max(smoothstep(0.5, 1.5, speed), turbulence.mul(1.6)).mul(running),
      0,
      1,
    ).toVar();
    const dabs = float(0.5).toVar();
    const stones = float(0.42).toVar();
    If(max(through.x, max(through.y, through.z)).greaterThan(0.004), () => {
      const bedOn = (lattice: Lattice, shift: number) =>
        texture(brush, on(bedAt, lattice).add(shift) as V2).grad(
          on(across[0], lattice),
          on(across[1], lattice),
        );
      dabs.assign(bedOn(BRUSHWORK.dabs, 0).x);
      If(coarse.greaterThan(0), () => {
        stones.assign(bedOn(BRUSHWORK.stones, 0.31).w);
      });
    });
    const muddy = smoothstep(0.22, 0.55, turbidity).mul(float(1).sub(coarse)).toVar();
    const sand = vec3(...SEDIMENT.sand).mul(mix(float(0.58), float(0.86), dabs));
    const gravel = vec3(...SEDIMENT.gravel).mul(
      mix(float(0.5), float(1.05), stones.mul(0.65).add(dabs.mul(0.35))),
    );
    const mud = vec3(...look.mud).mul(mix(float(0.75), float(1.05), dabs));
    const bed = mix(mix(sand, gravel, coarse), mud, muddy)
      .mul(look.wet)
      .toVar() as unknown as V3;

    // Without wind the strokes on standing water are faint.
    const quiet = mix(float(look.contrast[0]), float(look.contrast[1]), breeze).toVar();
    // Strokes of a lighter and a darker mix of the water's own color.
    const strokeTone = fineTone
      .sub(0.5)
      .mul(0.3)
      .add(broadTone.sub(0.5).mul(0.55))
      .mul(mix(float(1), float(0.45), smoothstep(1, 5, footprint)))
      .mul(mix(float(1), quiet, standing))
      .mul(float(1).sub(wall.mul(0.75)))
      .mul(strokesLeft)
      .add(swellTone)
      // The foot of a front lies in its own shade.
      .sub(wall.mul(float(1).sub(smoothstep(0.3, 0.8, climbed))).mul(0.45))
      .toVar();
    const painted = mix(mix(deep, bed, through), load, clouded).toVar() as unknown as V3;
    const body = mix(
      painted,
      painted.mul(strokeTone.add(1)).add(vec3(...look.tint).mul(max(strokeTone, 0))),
      smoothstep(0.1, 0.9, depth),
    )
      .add(vec3(...look.through).mul(max(face, clear.mul(SWELL.through))))
      .toVar() as unknown as V3;

    // White water: streaks along the flow, closing over a fall's face.
    const churn = max(pow(turbulence, 0.9), falling).toVar();
    // Rapids break in bars across the current; a fall has its streaks alone, and darker gaps.
    const grain = fineTone
      .mul(0.62)
      .add(broadTone.mul(0.23))
      .add(mix(fine.w, fine.x, falling).mul(0.4))
      .add(0.063);
    // Rapids keep dark water between their crests; a fall has narrow gaps, fewer toward the foot.
    const fallen = smoothstep(SHEET.brink, 1, turbulence);
    const curtain = mix(float(look.gaps[0]), float(look.gaps[1]), fallen);
    const from = mix(mix(float(1.04), float(0.44), churn), curtain, falling).toVar();
    const white = smoothstep(from, from.add(0.26), grain)
      .mul(smoothstep(0.03, 0.16, churn))
      .toVar();
    // Where the sea or a lake meets its shore: a line that comes and goes with the waves, and a
    // fainter one it has left behind. A river's mouth has none.
    const surf = sea
      .add(still.mul(0.3))
      .mul(clamp(tideAt.w, 0, 1))
      .mul(float(1).sub(smoothstep(0.05, 0.3, speed)))
      // Where rows of waves break, they bring their own foam.
      .mul(float(1).sub(breaking))
      // On a steep bed the line stays where the water is shallow.
      .mul(float(1).sub(smoothstep(0.35, 0.9, depth)))
      .toVar();
    If(surf.greaterThan(0), () => {
      const breath = sin(clock.mul(0.6).add(gusts.mul(14)).add(7))
        .mul(0.5)
        .add(0.5);
      const reach = mix(float(1.1), float(6.5), sea).mul(breath.mul(0.6).add(0.6));
      const drawn = max(reach, shorePixel.mul(2));
      const lace = smoothstep(0.34, 0.72, fineTone);
      const line = float(1)
        .sub(smoothstep(drawn.mul(0.4), drawn, shore))
        .mul(mix(lace, float(1), 0.45));
      const left = float(1)
        .sub(
          smoothstep(
            0,
            max(shorePixel, 2.2),
            abs(shore.sub(breath.mul(3).add(mix(float(7), float(11), sea)))),
          ),
        )
        .mul(lace)
        .mul(0.45);
      surf.mulAssign(max(line, left).mul(clamp(reach.div(shorePixel).mul(1.5), 0, 1)));
    });
    const rows = float(0).toVar();
    If(breaking.greaterThan(0), () => {
      const tone = fineTone.mul(0.65).add(broadTone.mul(0.35)).toVar() as F;
      rows.assign(
        rowFoamNode(u, front as F, spilling as F, broken as F, strength, tone).mul(rowSeen),
      );
      // The tongue's rim: whole while it climbs, lace as it drains.
      // (Midway between two shores the bed's own slope is 0 and would pass for the water's edge.)
      const rim = float(1)
        .sub(smoothstep(0.25, 1, shore.div(max(shorePixel.mul(2), 1.1))))
        .mul(float(1).sub(smoothstep(10, 22, wave.x)));
      const drains = smoothstep(BREAKERS.up * 0.7, 1, ofTongue);
      const fresh = smoothstep(0, 0.14, ofTongue).mul(float(1).sub(smoothstep(0.7, 1, ofTongue)));
      const lace = smoothstep(drains.mul(0.4).add(0.12), drains.mul(0.4).add(0.42), tone);
      // In water a few centimeters deep the lace goes with the row that has just passed.
      const passed = smoothstep(0.12, 0.4, u)
        .mul(float(1).sub(smoothstep(0.55, 0.95, u)))
        .mul(0.55);
      // (By the way to the shore first: two tiles' depths can differ by a few centimeters.)
      const thin = float(1)
        .sub(smoothstep(1, 9, wave.x))
        .mul(float(1).sub(smoothstep(0.08, 0.5, depth)));
      const edge = rim
        .mul(clamp(float(2.2).div(shorePixel.mul(2)), 0, 1))
        .mul(lace.mul(0.7).add(0.3))
        .mul(tongueStrong.mul(0.85).add(0.15))
        .mul(fresh);
      const water = thin
        .mul(passed)
        .mul(lace)
        .mul(smoothstep(0.15, 0.5, strength));
      rows.assign(
        max(
          rows,
          max(edge, water)
            .mul(breaking)
            .mul(clamp(tideAt.w, 0, 1)),
        ),
      );
    });
    // In a strong wind crests break out at sea.
    const caps = smoothstep(RIPPLES.caps[0], RIPPLES.caps[1], windSpeed)
      .mul(ripplesOn)
      .mul(sea)
      .mul(smoothstep(1.5, 4, depth))
      .toVar();
    // Most of them on the swell's crests.
    const crested = max(swellTone, 0).mul(0.6);
    caps.mulAssign(
      smoothstep(
        0.76,
        0.92,
        band.mul(0.45).add(fineTone.mul(0.4)).add(gusts.mul(0.8)).add(0.12).add(crested),
      ),
    );
    const foam = clamp(max(max(white, caps.mul(0.8)), max(max(surf, rows), ringed)), 0, 1).toVar();
    const foamColor = mix(
      vec3(...look.foamShade),
      vec3(...look.foam),
      smoothstep(0.15, 0.75, fineTone.mul(0.7).add(broadTone.mul(0.3))),
    );

    // Light: the body and the foam as matt paint, the sky and the sun mirrored over them.
    const nDotV = max(dot(normal, v), 1e-3).toVar();
    const facing = max(dot(geometry, v), 0.02);
    const fresnel = float(0.02)
      .add(
        float(0.98).mul(pow(under1(mix(facing, nDotV, wall.mul(0.4).add(0.6)) as F), look.sheen)),
      )
      .toVar();
    const surface = mix(body, foamColor, foam) as unknown as V3;
    // Falling and broken water is lit through, from any side.
    const lean = normalize(
      mix(up, normal, float(0.6).mul(float(1).sub(max(falling, churn)))),
    ) as unknown as V3;
    const matt = L.shadeDiffuse(surface, lean, relative, at, RAMP.lambert);
    const sky = water
      .mirroredSky(normal, v, up, at)
      .mul(fresnel)
      .mul(
        mix(
          float(1),
          fineTone.mul(0.3).add(broadTone.mul(0.5)).add(0.6),
          mix(float(1), quiet, standing),
        ),
      )
      .mul(swellTone.add(1))
      .mul(float(1).sub(side.mul(SWELL.dark)));
    const sun = L.sunDirection;
    const half = normalize(v.add(sun));
    const nDotL = max(dot(normal, sun), 0);
    const nDotH = max(dot(normal, half), 0);
    const glancing = float(0.02).add(float(0.98).mul(pow(under1(dot(v, half) as F), 5)));
    // What the mipmaps have averaged out of the ripples widens the glint instead.
    const blurred = smoothstep(0.15, 2.5, footprint);
    const alpha2 = float(0.004)
      .add(ripple.mul(ripple).mul(blurred.mul(0.4).add(0.12)))
      .add(churn.mul(0.12))
      .toVar();
    const lobe = nDotH.mul(nDotH).mul(alpha2.sub(1)).add(1);
    const glare = alpha2
      .div(lobe.mul(lobe))
      .mul(glancing)
      .mul(nDotL)
      .div(max(nDotV, sqrt(alpha2).mul(0.6)).mul(4))
      .toVar();
    // The sun lies on the water in dabs, the farther the broader.
    const dabbed = mix(
      smoothstep(0.42, 0.72, fineTone.mul(0.6).add(broadTone.mul(0.4))).mul(1.7),
      smoothstep(0.35, 0.8, broadTone).mul(1.5).add(0.2),
      smoothstep(0.6, 3, footprint),
    );
    const glint = at.sunlight.mul(glare.div(glare.div(look.glint).add(1))).mul(dabbed);
    // Foam mirrors nothing, so it keeps all of its own light: seen from low over the water the
    // mirror takes nearly everything else.
    const mirror = float(1)
      .sub(foam)
      .mul(float(1).sub(churn.mul(0.75)))
      .toVar();
    const wet = matt.mul(float(1).sub(fresnel.mul(mirror))).add(sky.add(glint).mul(mirror));

    // Past the water's edge lies the film a tongue has left, nowhere on the water itself.
    const drawn = wet.toVar();
    If(film.greaterThan(0), () => {
      const sand = L.shadeDiffuse(vec3(...look.washed) as V3, up, relative, at, RAMP.lambert);
      drawn.assign(mix(sand, wet, clamp(covered.div(max(film, 1e-3)), 0, 1)));
    });
    return vec4(L.applyAerial(drawn as unknown as V3, apIn as V3, apTr as V3), alpha);
  })();

  return {
    material: m,
    uniforms: {
      tide,
      clock,
      wind,
      windSpeed,
      swellWind,
      rain,
      waves: wavesOn,
      ripples: ripplesOn,
      rings: ringsOn,
    },
    shared: {
      stand,
      tide: tideAt,
      water: waterAt,
      flow: flowAt,
      place: placeAt,
      dualS,
      dualT,
      brush,
      breeze,
    },
    dispose() {
      m.dispose();
      brush.dispose();
      strokeLayers.dispose();
    },
  };
}
