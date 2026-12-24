/**
 * How the water's surface looks (docs/water/water-surface.md): a painted sheet over the terrain's
 * own painted water. From the bottom up a fragment is the bed, seen through the refracting surface
 * and lost with depth; the silt or rock flour in the water; brushstrokes along the flow; the sky
 * and the sun mirrored by its ripples; and foam where the water breaks or meets a shore.
 *
 * Every pattern moves with the water: two copies of it, half a cycle apart, run along the flow
 * and fade out before they are drawn out of shape. Strokes are the brush texture smeared along the
 * flow, so they bend with a river without a seam.
 */
import { DoubleSide, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu';
import type { DataTexture, Node } from 'three/webgpu';
import {
  abs,
  attribute,
  clamp,
  cos,
  Discard,
  dot,
  exp,
  float,
  Fn,
  fract,
  fwidth,
  length,
  max,
  min,
  mix,
  modelWorldMatrix,
  normalize,
  positionWorld,
  pow,
  screenSize,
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
import { brushTexture } from './brushTexture';
import { SHEET } from './sheetMesh';
import { SHEET_LOD } from './sheetTiles';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const SURFACE_LOOK = {
  /** The sheet stands this far over the terrain's water (m), and this many pixels more. */
  lift: [0.03, 1.1] as const,
  /** And it is drawn this share of its distance nearer the eye. */
  pull: 2e-4,
  /** On steep faces also this many cells nearer it. */
  before: 2.5,
  /** Light lost per meter of water: rivers and lakes are greener than the sea. */
  absorption: { fresh: [0.75, 0.2, 0.2] as const, sea: [0.35, 0.05, 0.035] as const },
  /** The share of the deep color that even shallow water has, so that it reads as water. */
  veil: 0.3,
  /** Depth added to fresh water's own for its color (m): running, standing. */
  deeper: [0.35, 1.3] as const,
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
  /** How far the waves across the current lean, over the ripples. */
  bands: 2.4,
  /** The brightest the sun's glint gets, over the sunlight on a white surface. */
  glint: 0.22,
};

/** A long, low wave: its heading (whole waves per period along s and t) and its height (m). */
export interface Swell {
  n: readonly [number, number];
  height: number;
  phase: number;
}

/** The swells that lift the sheet at sea: 0.2 m to each side of the mean at most. */
export const SWELLS: readonly Swell[] = [
  { n: [29, 11], height: 0.065, phase: 0.4 },
  { n: [37, 25], height: 0.05, phase: 2.1 },
  { n: [58, 6], height: 0.04, phase: 4.4 },
  { n: [61, 43], height: 0.027, phase: 1.3 },
  { n: [92, 29], height: 0.018, phase: 5.2 },
];
export const SWELL_HEIGHT = SWELLS.reduce((a, w) => a + w.height, 0);
/** Depth (m) from which the swell lifts the sheet, and where it does so in full. */
const SWELL_DEPTH = [1.2, 9] as const;
/** Distances (m) over which the swell's displacement gives way to its shading alone. */
const SWELL_NEAR = [700, 1600] as const;
const GRAVITY = 9.81;

const swellWave = (w: Swell) => {
  const k = (2 * Math.PI) / SHEET.period;
  const ks = w.n[0] * k;
  const kt = w.n[1] * k;
  return { ks, kt, omega: Math.sqrt(GRAVITY * Math.hypot(ks, kt)) };
};

/** The swell's height (m) over its trough at texture coordinates (s, t) and time `clock`. */
export function swellAt(s: number, t: number, clock: number): number {
  let h = SWELL_HEIGHT;
  for (const w of SWELLS) {
    const { ks, kt, omega } = swellWave(w);
    h += w.height * Math.sin(ks * s + kt * t - omega * clock + w.phase);
  }
  return h;
}

export interface SheetUniforms {
  /** The tide as a share of half its range (`tidePhase`), −1 to 1. */
  tide: { value: number };
  /** Seconds the water has moved for. */
  clock: { value: number };
  /** The view's height over its distance: with the screen's rows, the angle a pixel spans. */
  viewAngle: { value: number };
}

export interface SheetMaterial {
  material: MeshBasicNodeMaterial;
  uniforms: SheetUniforms;
  brush: DataTexture;
  dispose(): void;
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
  const tide = uniform(0);
  const clock = uniform(0);
  const viewAngle = uniform(0.83);
  const brush = brushTexture();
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
  const tideAt = attribute('tide', 'vec3') as V3;

  const m = new MeshBasicNodeMaterial({ side: DoubleSide, transparent: true, depthWrite: true });
  m.name = 'water surface';
  const apIn = varyingProperty('vec3', 'vWaterInscatter');
  const apTr = varyingProperty('vec3', 'vWaterTransmittance');
  const temperature = varyingProperty('float', 'vWaterTemperature');

  const swellPhase = (w: Swell, st: V2) => {
    const { ks, kt, omega } = swellWave(w);
    return st.x.mul(ks).add(st.y.mul(kt)).sub(clock.mul(omega)).add(w.phase);
  };

  m.positionNode = Fn(() => {
    const at = attribute('position', 'vec3') as V3;
    const rel = modelWorldMatrix.mul(vec4(at, 1)).xyz.toVar();
    const planet = rel.add(L.eye).toVar();
    const up = normalize(planet).toVar() as unknown as V3;
    const far = length(rel).toVar();
    // Over the terrain's own water. At low tide the terrain still draws the sea at 0, so the
    // sheet stays there too and its shading bares the flat.
    const swell = float(SWELL_HEIGHT).toVar();
    for (const w of SWELLS) swell.addAssign(sin(swellPhase(w, placeAt.xy as V2)).mul(w.height));
    const open = flowAt.z
      .mul(smoothstep(SWELL_DEPTH[0], SWELL_DEPTH[1], waterAt.x))
      .mul(float(1).sub(smoothstep(SWELL_NEAR[0], SWELL_NEAR[1], far)));
    const rise = max(tide.mul(tideAt.x), 0)
      .add(swell.mul(open))
      .add(far.mul(viewAngle).div(screenSize.y).mul(look.lift[1]))
      .add(look.lift[0]);
    // On a fall's face the terrain's coarser triangles stand out by up to a cell or two: the sheet
    // is moved before them along the line of sight, which leaves its place in the picture alone.
    const upright = max(dot(normalize(attribute('normal', 'vec3') as V3), up), 0);
    const face = smoothstep(0.97, 0.75, upright).mul(cell).mul(look.before);
    const p = rel
      .add(up.mul(rise))
      .mul(float(1 - look.pull).sub(min(face.div(max(far, 1)), 0.3)))
      .toVar();
    const ap = L.atmosphere.aerialPerspective(p as unknown as V3, 10, true);
    apIn.assign(ap.inscatter);
    apTr.assign(ap.transmittance);
    temperature.assign(
      land.surfaceTemperature(climate.sample(up), length(planet).sub(L.radius) as F, up),
    );
    return at.add(p.sub(rel));
  })();

  /**
   * The brush at `st` (m), its texture `scale` m wide, smeared over `taps` steps of `step` m along
   * `along` and carried by `velocity` (m/s) in cycles of `cycle` s.
   */
  const strokes = (
    st: V2,
    velocity: V2,
    along: V2,
    scale: number,
    step: number,
    taps: number,
    cycle: number,
    salt: number,
  ): V4 => {
    const turn = clock.div(cycle).add(salt);
    const one = fract(turn).toVar();
    const two = fract(turn.add(0.5)).toVar();
    const smear = (phase: F, shift: number): V4 => {
      const from = st.sub(velocity.mul(phase.sub(0.5).mul(cycle))).add(shift);
      let sum: V4 = vec4(0) as V4;
      for (let k = 0; k < taps; k++)
        sum = sum.add(
          texture(brush, from.add(along.mul((k - (taps - 1) / 2) * step)).div(scale) as V2),
        ) as V4;
      return sum.div(taps) as V4;
    };
    const share = float(1).sub(abs(one.mul(2).sub(1)));
    return mix(smear(two as F, scale * 0.37), smear(one as F, 0), share).toVar() as V4;
  };
  /** Smeared noise lies close to its mean: this draws it out again. */
  const firm = (x: F, by: number): F => clamp(x.sub(0.5).mul(by).add(0.5), 0, 1) as F;

  m.colorNode = Fn(() => {
    const st = placeAt.xy as V2;
    const tile = placeAt.zw;
    const relative = positionWorld as unknown as V3;
    const at = L.at(relative);
    const up = at.up;
    const v = normalize(relative.negate()).toVar() as unknown as V3;
    const footprint = max(length(fwidth(st)), 1e-3).toVar();
    const sea = clamp(flowAt.z, 0, 1).toVar();
    const still = clamp(flowAt.w, 0, 1).toVar();
    const running = clamp(float(1).sub(sea).sub(still), 0, 1).toVar();
    const flow = flowAt.xy.toVar() as unknown as V2;
    const speed = length(flow).toVar();
    const turbulence = clamp(waterAt.z, 0, 1).toVar();
    const turbidity = clamp(waterAt.w, 0, 1).toVar();
    const moved = tide.mul(tideAt.x).toVar();
    const depth = waterAt.x.add(moved).toVar();
    const edge = max(fwidth(depth), 0.07);
    const covered = smoothstep(edge.mul(-0.6), edge.mul(0.6), depth).toVar();
    // Ground the tide has bared, where the terrain draws the sea at its mean level.
    const bared = smoothstep(-0.05, 0, waterAt.x)
      .mul(float(1).sub(covered))
      .mul(clamp(moved.mul(-12), 0, 1))
      .toVar();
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
    const drift = vec2(0.34, 0.14).mul(sea.mul(1.6).add(still.mul(0.5)));
    const velocity = flow
      .mul(min(float(4).div(max(speed, 0.01)), 1))
      .mul(falling.mul(1.5).add(1))
      .add(drift)
      .toVar() as unknown as V2;
    const along = normalize(
      flow.add(vec2(-0.38, 0.92).mul(standing.mul(0.12))).add(vec2(1e-4, 0)),
    ).toVar() as unknown as V2;
    const fine = strokes(st, velocity, along, 16, 0.9, 4, 2.2, 0.13);
    const broad = strokes(st, velocity, along, 104, 5.5, 4, 9, 0.61);
    // Close to the eye a third, smaller brush breaks the fine strokes up.
    const small = strokes(st, velocity, along, 4.3, 0.16, 4, 1.1, 0.37);
    const near = float(1)
      .sub(smoothstep(0.03, 0.16, footprint))
      .toVar();
    const fineTone = mix(
      firm(fine.x as F, 2.1),
      firm(fine.x.mul(0.5).add(small.x.mul(0.5)) as F, 2.9),
      near,
    ).toVar();
    const broadTone = firm(broad.x as F, 2.3).toVar();
    // Low waves that lie across the current and take the sky in bands.
    const across = vec2(along.y.negate(), along.x) as unknown as V2;
    const bands = strokes(st, velocity.mul(0.5) as V2, across, 52, 3.4, 4, 7, 0.83);
    const band = firm(bands.x as F, 2.4).toVar();

    // Ripples: the slopes of the brushwork and, at sea, of the swell.
    const ripple = float(0.07)
      .add(clamp(speed.mul(0.05), 0, 0.12))
      .add(turbulence.mul(0.3))
      .add(sea.mul(0.05))
      .toVar();
    const slopes = fine.yz
      .sub(0.5)
      .mul(2)
      .mul(ripple.mul(1.6))
      .add(broad.yz.sub(0.5).mul(2).mul(ripple.mul(0.5)))
      .add(along.mul(band.sub(0.5).mul(ripple).mul(look.bands)))
      .add(small.yz.sub(0.5).mul(2).mul(ripple.mul(near).mul(1.1)))
      .toVar();
    const swelling = sea.mul(smoothstep(SWELL_DEPTH[0], SWELL_DEPTH[1], waterAt.x)).toVar();
    for (const w of SWELLS) {
      const { ks, kt } = swellWave(w);
      const seen = float(1).sub(
        smoothstep(0.12, 0.3, footprint.mul(Math.hypot(ks, kt) / (2 * Math.PI))),
      );
      slopes.addAssign(
        vec2(ks, kt).mul(cos(swellPhase(w, st)).mul(w.height).mul(swelling).mul(seen)),
      );
    }
    const normal = normalize(
      geometry.sub(dualS.mul(slopes.x)).sub(dualT.mul(slopes.y)),
    ).toVar() as unknown as V3;

    // The bed, where the refracted ray meets it.
    const level = dot(v, up).toVar();
    const flatView = v.sub(up.mul(level));
    const bend = float(1)
      .div(sqrt(max(float(1.77).sub(dot(flatView, flatView)), 0.6)))
      .mul(clamp(depth, 0, 6))
      .toVar();
    const bedAt = st
      .sub(vec2(dot(flatView, dualS), dot(flatView, dualT)).mul(bend))
      .add(slopes.mul(clamp(depth, 0, 2)).mul(0.6))
      .toVar() as unknown as V2;
    const dabs = texture(brush, bedAt.div(21) as V2).toVar() as unknown as V4;
    const stones = texture(brush, bedAt.div(6.5).add(0.31) as V2).toVar() as unknown as V4;
    const coarse = clamp(
      max(smoothstep(0.5, 1.5, speed), turbulence.mul(1.6)).mul(running),
      0,
      1,
    ).toVar();
    const muddy = smoothstep(0.22, 0.55, turbidity).mul(float(1).sub(coarse)).toVar();
    const sand = vec3(...SEDIMENT.sand).mul(mix(float(0.58), float(0.86), dabs.x));
    const gravel = vec3(...SEDIMENT.gravel).mul(
      mix(float(0.5), float(1.05), stones.w.mul(0.65).add(dabs.x.mul(0.35))),
    );
    const mud = vec3(...look.mud).mul(mix(float(0.75), float(1.05), dabs.x));
    const bed = mix(mix(sand, gravel, coarse), mud, muddy)
      .mul(look.wet)
      .toVar() as unknown as V3;

    // The water over it: light lost on the way down and up, and what the water carries.
    // Fresh water counts a little deeper than it is, a lake or a pond more so: they are to read as
    // water from afar, not as wet ground.
    const optical = max(depth, 0).add(
      smoothstep(0.02, 0.3, depth)
        .mul(mix(look.deeper[0], look.deeper[1], still))
        .mul(float(1).sub(sea)),
    );
    const path = max(shallowDepth(optical as F, water.reliefScale as unknown as F), 0)
      .mul(float(1).add(float(0.75).div(max(level, 0.35))))
      .toVar();
    const lost = mix(vec3(...look.absorption.fresh), vec3(...look.absorption.sea), sea);
    const deepSea = mix(
      water.coastalColor as unknown as V3,
      water.deepColor as unknown as V3,
      smoothstep(4, 40, depth),
    );
    const deepLake = mix(vec3(...look.fresh), vec3(...look.lake), smoothstep(3, 22, depth));
    const deep = mix(deepLake, deepSea, sea);
    const clear = mix(
      deep,
      bed,
      exp(path.mul(lost).negate()).mul(smoothstep(0.05, 0.5, depth).mul(-look.veil).add(1)),
    );
    const load = mix(
      vec3(...look.flour),
      water.siltColor as unknown as V3,
      smoothstep(1, 9, temperature),
    );
    const clouded = float(1)
      .sub(exp(path.mul(pow(turbidity, 3)).mul(-7)))
      .mul(mix(float(0.22), float(1), smoothstep(0.55, 0.95, turbidity)))
      .mul(water.siltStrength);
    // Strokes of a lighter and a darker mix of the water's own color.
    const strokeTone = fineTone
      .sub(0.5)
      .mul(0.3)
      .add(broadTone.sub(0.5).mul(0.55))
      .mul(mix(float(1), float(0.45), smoothstep(1, 5, footprint)))
      .toVar();
    const painted = mix(clear, load, clouded).toVar() as unknown as V3;
    const body = mix(
      painted,
      painted.mul(strokeTone.add(1)).add(vec3(...look.tint).mul(max(strokeTone, 0))),
      smoothstep(0.1, 0.9, depth),
    ).toVar() as unknown as V3;

    // White water: streaks along the flow, closing over a fall's face.
    const churn = max(pow(turbulence, 0.9), falling).toVar();
    const grain = fineTone.mul(0.62).add(broadTone.mul(0.23)).add(fine.w.mul(0.15));
    // Rapids keep dark water between their crests; a fall's face closes nearly white.
    const from = mix(mix(float(1.04), float(0.44), churn), float(0.12), falling).toVar();
    const white = smoothstep(from, from.add(0.26), grain)
      .mul(smoothstep(0.03, 0.16, churn))
      .toVar();
    // Where the sea or a lake meets its shore: a line that comes and goes with the waves, and a
    // fainter one it has left behind. A river's mouth has none.
    const shore = waterAt.y.add(moved.mul(tideAt.y)).toVar();
    const breath = sin(clock.mul(0.6).add(broad.x.mul(14)))
      .mul(0.5)
      .add(0.5)
      .toVar();
    const wide = mix(float(1.1), float(3.6), sea).mul(breath.mul(0.6).add(0.6)).toVar();
    const lace = smoothstep(0.34, 0.72, fineTone);
    const line = float(1)
      .sub(smoothstep(wide.mul(0.4), wide, shore))
      .mul(mix(lace, float(1), 0.3));
    const left = float(1)
      .sub(smoothstep(0, 2.2, abs(shore.sub(breath.mul(3).add(7)))))
      .mul(lace)
      .mul(0.45);
    const surf = max(line, left)
      .mul(sea.add(still.mul(0.3)))
      .mul(float(1).sub(smoothstep(0.05, 0.3, speed)))
      .mul(clamp(wide.div(footprint), 0, 1));
    const foam = clamp(max(white, surf), 0, 1).toVar();
    const foamColor = mix(
      vec3(...look.foamShade),
      vec3(...look.foam),
      smoothstep(0.15, 0.75, fineTone.mul(0.7).add(broadTone.mul(0.3))),
    );

    // Light: the body and the foam as matt paint, the sky and the sun mirrored over them.
    const nDotV = max(dot(normal, v), 1e-3).toVar();
    const facing = max(dot(geometry, v), 0.02);
    const fresnel = float(0.02)
      .add(float(0.98).mul(pow(float(1).sub(mix(facing, nDotV, 0.6)), look.sheen)))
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
      .mul(fineTone.mul(0.3).add(broadTone.mul(0.5)).add(0.6));
    const sun = L.sunDirection;
    const half = normalize(v.add(sun));
    const nDotL = max(dot(normal, sun), 0);
    const nDotH = max(dot(normal, half), 0);
    const glancing = float(0.02).add(float(0.98).mul(pow(float(1).sub(max(dot(v, half), 0)), 5)));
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
    const wet = matt.mul(float(1).sub(fresnel)).add(
      sky
        .add(glint)
        .mul(float(1).sub(foam))
        .mul(float(1).sub(churn.mul(0.75))),
    );

    // The bared flat: wet sand or mud, darker in its hollows, with the sky in its film of water.
    const ooze = mix(sand, mud, smoothstep(0.2, 0.45, turbidity)).mul(0.72) as unknown as V3;
    const pools = smoothstep(0.55, 0.75, broad.x).mul(0.6).add(0.12);
    const flat = L.shadeDiffuse(ooze, up, relative, at, RAMP.ground)
      .mul(float(1).sub(pools.mul(0.35)))
      .add(
        water
          .mirroredSky(up, v, up, at)
          .mul(float(0.02).add(float(0.98).mul(pow(float(1).sub(max(level, 0)), 5))))
          .mul(pools),
      );

    const frozen = smoothstep(-1.5, -4, temperature).mul(still);
    // Toward the end of its range the sheet gives way to the painted water.
    const given = float(1).sub(
      smoothstep(0.6 * SHEET_LOD.range, 0.95 * SHEET_LOD.range, length(relative)),
    );
    const alpha = covered
      .add(bared)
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
    const radiance = mix(flat, wet, covered) as unknown as V3;
    return vec4(L.applyAerial(radiance, apIn as V3, apTr as V3), alpha);
  })();

  return {
    material: m,
    uniforms: { tide, clock, viewAngle },
    brush,
    dispose() {
      m.dispose();
      brush.dispose();
    },
  };
}
