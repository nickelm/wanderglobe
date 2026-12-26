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
import type { Node } from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  clamp,
  cos,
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
import { lowShare } from '../seaLevel';
import { brushTexture, STROKES, strokeTexture } from './brushTexture';
import { SHEET } from './sheetMesh';
import { SHEET_LOD } from './sheetTiles';

type F = Node<'float'>;
type V2 = Node<'vec2'>;
type V3 = Node<'vec3'>;
type V4 = Node<'vec4'>;

export const SURFACE_LOOK = {
  /** The sheet stands this far over the terrain's water (m). */
  lift: 0.03,
  /**
   * And it is moved this share of its distance toward the eye. Along the line of sight, since a
   * lift of a pixel uncovers the painted water at every near shore.
   */
  pull: 4e-3,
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
  /** The strokes' strength: their tone, their slopes along s and t, the waves across them. */
  strokes: [0.6, 0.42, 0.42, 0.6] as const,
  /** How far the waves across the current lean, over the ripples. */
  bands: 2.4,
  /** The tone from which a fall's strokes are white: at its lip, at its foot. */
  gaps: [0.27, 0.02] as const,
  /** The brightest the sun's glint gets, over the sunlight on a white surface. */
  glint: 0.22,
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

/** A pixel (m) from which none of the swells shows. */
const SWELL_SEEN = Math.max(...SWELLS.map((w) => (0.3 * SHEET.period) / Math.hypot(...w.n)));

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
}

export interface SheetMaterial {
  material: MeshBasicNodeMaterial;
  uniforms: SheetUniforms;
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

  const m = new MeshBasicNodeMaterial({ side: DoubleSide, transparent: true, depthWrite: true });
  m.name = 'water surface';
  const apIn = varyingProperty('vec3', 'vWaterInscatter');
  const apTr = varyingProperty('vec3', 'vWaterTransmittance');
  const temperature = varyingProperty('float', 'vWaterTemperature');
  /** How far the tide has moved the water's level (m). */
  const moved = varyingProperty('float', 'vWaterMoved') as F;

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
    // At low tide the sheet sinks with the tide, and the terrain's own water farther (`LowSea`):
    // where the bed comes out, it is the terrain's ground that shows. Far from the eye neither
    // sinks. A river's channel keeps some of its water.
    const ebb = min(tide.mul(tideAt.x), 0)
      .mul(lowShare(far as F))
      .toVar();
    const running = max(ebb, max(waterAt.x, 0).mul(look.kept - 1));
    ebb.assign(mix(running, ebb, clamp(tideAt.w, 0, 1)));
    moved.assign(max(tide.mul(tideAt.x), 0).add(ebb));
    const swell = float(SWELL_HEIGHT).toVar();
    for (const w of SWELLS) swell.addAssign(sin(swellPhase(w, placeAt.xy as V2)).mul(w.height));
    const open = flowAt.z
      .mul(smoothstep(SWELL_DEPTH[0], SWELL_DEPTH[1], waterAt.x.add(ebb)))
      .mul(float(1).sub(smoothstep(SWELL_NEAR[0], SWELL_NEAR[1], far)));
    const rise = moved.add(swell.mul(open)).add(look.lift);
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
    const depth = waterAt.x.add(moved).toVar();
    // The water's edge fades over 7 cm of depth, but on a flat beach over no more than 2 m. It
    // fades on the land's side: on the water's the painted water would show as a rim.
    const edge = max(fwidth(depth), min(float(1.6).div(tideAt.y), 0.07));
    const covered = smoothstep(edge.mul(-1.1), edge.mul(0.1), depth).toVar();
    // Where the tide has moved the shore, the distance to it is the depth over the bed's slope,
    // which is 0 at the water's edge at every tide; the cells know the mean tide's shore, and only
    // a few cells off.
    const shore = mix(
      waterAt.y,
      depth.mul(tideAt.y),
      smoothstep(0.5, 3, abs(moved.mul(tideAt.y))),
    ).toVar();
    const shorePixel = max(fwidth(shore), 1e-3).toVar();

    const frozen = smoothstep(-1.5, -4, temperature).mul(still);
    // Toward the end of its range the sheet gives way to the painted water.
    const given = float(1).sub(
      smoothstep(0.6 * SHEET_LOD.range, 0.95 * SHEET_LOD.range, length(relative)),
    );
    const alpha = covered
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
    const drift = vec2(0.34, 0.14).mul(sea.mul(1.6).add(still.mul(0.5)));
    const velocity = flow
      .mul(min(float(4).div(max(speed, 0.01)), 1))
      .mul(falling.mul(1.5).add(1))
      .add(drift)
      .toVar() as unknown as V2;
    const along = normalize(
      flow.add(vec2(-0.38, 0.92).mul(standing.mul(0.12))).add(vec2(1e-4, 0)),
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
    const ripple = float(0.07)
      .add(clamp(speed.mul(0.05), 0, 0.12))
      .add(turbulence.mul(0.3))
      .add(sea.mul(0.05))
      .toVar();
    const slopes = fine.yz
      .mul(ripple.mul(3.2))
      .add(broad.yz.mul(ripple))
      .add(along.mul(band.sub(0.5).mul(ripple).mul(look.bands)))
      .add(small.yz.mul(ripple.mul(2.2)))
      .toVar();
    const swelling = sea
      .mul(smoothstep(SWELL_DEPTH[0], SWELL_DEPTH[1], waterAt.x.add(min(moved, 0))))
      .toVar();
    If(swelling.greaterThan(0).and(footprint.lessThan(SWELL_SEEN)), () => {
      for (const w of SWELLS) {
        const { ks, kt } = swellWave(w);
        const seen = float(1).sub(
          smoothstep(0.12, 0.3, footprint.mul(Math.hypot(ks, kt) / (2 * Math.PI))),
        );
        slopes.addAssign(
          vec2(ks, kt).mul(cos(swellPhase(w, st)).mul(w.height).mul(swelling).mul(seen)),
        );
      }
    });
    const normal = normalize(
      geometry.sub(dualS.mul(slopes.x)).sub(dualT.mul(slopes.y)),
    ).toVar() as unknown as V3;

    // The water: light lost on the way down and up, and what the water carries.
    const level = dot(v, up).toVar();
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
    // How much of the bed shows through.
    const through = exp(path.mul(lost).negate())
      .mul(smoothstep(0.05, 0.5, depth).mul(-look.veil).add(1))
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

    // Strokes of a lighter and a darker mix of the water's own color.
    const strokeTone = fineTone
      .sub(0.5)
      .mul(0.3)
      .add(broadTone.sub(0.5).mul(0.55))
      .mul(mix(float(1), float(0.45), smoothstep(1, 5, footprint)))
      .toVar();
    const painted = mix(mix(deep, bed, through), load, clouded).toVar() as unknown as V3;
    const body = mix(
      painted,
      painted.mul(strokeTone.add(1)).add(vec3(...look.tint).mul(max(strokeTone, 0))),
      smoothstep(0.1, 0.9, depth),
    ).toVar() as unknown as V3;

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
      .add(float(0.98).mul(pow(under1(mix(facing, nDotV, 0.6) as F), look.sheen)))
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

    return vec4(L.applyAerial(wet as unknown as V3, apIn as V3, apTr as V3), alpha);
  })();

  return {
    material: m,
    uniforms: { tide, clock },
    dispose() {
      m.dispose();
      brush.dispose();
      strokeLayers.dispose();
    },
  };
}
