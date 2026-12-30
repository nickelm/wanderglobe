/**
 * A path as feet wear it into the ground (WP-2.124a; `docs/visual-style.md`, Part I, Paths): what the
 * terrain shader paints along a footpath and a goat path, in place of the road profile's edge.
 *
 * Nobody builds a path, so nothing of it is straight or even. Its line wanders within the segments
 * it is drawn from and its width comes and goes. On a slope feet cut a **tread** into the hill, level
 * across, which takes the light as level ground does and so shows from afar whatever its color; above
 * it stands the small, steeper **bank** they cut, and below lies the **spill** of what they loosened,
 * in patches. On level ground the bank and the spill are gone and only the worn line is left. A goat
 * path grows faint for a few steps where it crosses solid ground.
 *
 * All of it is shading: the one height function is untouched. Each part fades out where a pixel
 * outgrows it, down to the tread's share of the pixel.
 */
import type { Node } from 'three/webgpu';
import {
  If,
  abs,
  clamp,
  dot,
  float,
  floor,
  fract,
  max,
  min,
  mix,
  select,
  sin,
  smoothstep,
  sqrt,
  step,
  vec3,
} from 'three/tsl';
import { FORMATION_HALF_WIDTH } from '../../../world/networks/pieces';
import { periodicValueNoise } from '../terrain/landShading';
import { GAUGE, TRACK_PROFILE } from './roadProfile';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** The tread's figures: lengths in m, on the ground. Tuning values. */
export const TREAD = {
  /** How far the worn line strays from its segment, over cells of 16 m and of 4 m. */
  stray: [0.3, 0.12],
  /** The width, as a share of the path's own, from its narrowest to its widest. */
  width: [0.7, 1.35],
  /** Over what share of its half-width it thins out to either side, and how much its patches do. */
  side: 0.35,
  patches: 0.7,
  /** How much its stones and prints lighten and darken it, near the eye. */
  grain: 0.3,
  /** The slope across (sine) from which feet cut a tread: none, to a full one. */
  cut: [0.08, 0.4],
  /** How much of the slope across is gone on a full tread. */
  level: 0.8,
  /** The bank over it: its width and how much steeper it stands than the slope (rise over run). */
  bank: 0.35,
  bankRise: 0.4,
  /** How far below it the loosened ground lies, and how much of that is covered. */
  spill: 1.5,
  spillShare: 0.5,
  /** A goat path is faint where the noise of 8 m cells lies under this, down to this share. */
  broken: [-0.75, -0.35],
  brokenShare: 0.6,
} as const;

/** How far beyond its edge a path's marks reach (m). */
export const TREAD_REACH = TREAD.spill + TREAD.stray[0] + TREAD.stray[1] + 0.3;

export interface TreadInput {
  /** Across the path from its segment (m), the path's half-width (m), and its unit vector. */
  x: F;
  halfWidth: F;
  across: V3;
  /** The way from the path's line to the place (m, horizontal). */
  from: V3;
  /** 1 on a goat path, 0 on a footpath. */
  goat: F;
  up: V3;
  /** The ground's normal, without the paint's bumps. */
  normal: V3;
  wrapped: V3;
  /** The pixel's size on the ground (m). */
  footprint: F;
}

export interface TreadOutput {
  /** The shares of the pixel (0..1) that are tread, bank and spill. */
  tread: F;
  bank: F;
  spill: F;
  /** The factor of its stones and prints on the worn color. */
  shade: F;
  /** The normal of what is drawn: the tread cut level, the bank standing. */
  normal: V3;
  /** The share of a track that is grass whatever grows beside it: its middle and its edges. */
  grass: F;
  /** How much of the tread is paving that still shows, in the stone's color and not the soil's. */
  paving: F;
}

/**
 * A cart track's figures (WP-2.191a, D-1220): two ruts at a cart's gauge (`GAUGE`) as wide as
 * `TRACK_PROFILE` has them, with grass between. Lengths in m. Tuning values.
 */
export const RUTS = {
  /** How far both ruts stray together from the track's line, over cells of 16 m. */
  stray: 0.22,
  /** A rut's width along the way, as shares of its own, over cells of 16 m. */
  width: [0.8, 1.25],
  /** How far a rut's edge takes to fade into the grass beside it. */
  soft: 0.2,
  /** The least and the most a rut is worn, coming and going over cells of 32 m. */
  worn: [0.78, 1],
  /** How much the middle is trodden, by the beast that draws the cart. */
  middle: 0.12,
  /** How much its floor's grain lightens and darkens a rut, near the eye. */
  grain: 0.12,
  /** How far beyond the ruts the track's grass reaches, and what it takes to end. */
  edge: [0.1, 0.8],
  /**
   * Under the crowns of a forest: what is left of its grass, for there the forest's floor lies
   * between the ruts, and the factor of the damp soil in them.
   */
  shaded: 0.15,
  damp: 0.78,
  /** What a rut narrower than a pixel keeps of its strength beyond its own share of it. */
  far: 0.3,
} as const;

/**
 * The marks of a cart track at a fragment, as `pathTread` gives a path's: no bank and no spill, for
 * nothing of it is cut (D-1220). Each rut is a band with a soft edge which a pixel wider than it
 * takes its share of, so that far off the two run together into one faint line without a step.
 * Declares variables; call it inside the shader function.
 */
export function cartTrack(i: Omit<TreadInput, 'goat'> & { canopy: F }): TreadOutput {
  const rise = (v: V3) =>
    dot(i.normal, v)
      .div(max(dot(i.normal, i.up), 0.2))
      .negate();
  // Read where the track's line is, as a path's wandering is (`pathTread`).
  const line = i.wrapped
    .sub(i.from)
    .sub(i.up.mul(rise(i.from)))
    .toVar();
  const slow = periodicValueNoise(line, 16).toVar();
  const long = periodicValueNoise(line, 32).toVar();
  const x = i.x.add(slow.mul(RUTS.stray)).toVar();
  const aside = abs(x).toVar();
  // The ruts fade out where the segment narrows (`TRACK_FADE`).
  const strength = smoothstep(0.1, 0.95, i.halfWidth.div(FORMATION_HALF_WIDTH.track)).toVar();
  const half = float(TRACK_PROFILE.rutHalf)
    .mul(mix(float(RUTS.width[0]), float(RUTS.width[1]), long.mul(0.5).add(0.5)))
    .toVar();
  const pixel = max(i.footprint, 0.02).mul(0.5).toVar();
  // A band as wide as the rut or the pixel, whichever is wider, and as strong as its share of it.
  const reach = max(half, pixel).toVar();
  const soft = max(float(RUTS.soft), pixel).toVar();
  const share = mix(half.div(reach), float(1), RUTS.far);
  const band = (off: F) =>
    float(1).sub(smoothstep(reach.sub(soft.mul(0.5)), reach.add(soft.mul(0.5)), abs(off)));
  const ruts = clamp(band(x.sub(GAUGE / 2)).add(band(x.add(GAUGE / 2))), 0, 1)
    .mul(share)
    .toVar();
  const outer = float(FORMATION_HALF_WIDTH.track);
  const across = float(1).sub(smoothstep(outer.sub(0.4), outer.add(max(float(0.2), pixel)), aside));
  const worn = mix(float(RUTS.worn[0]), float(RUTS.worn[1]), slow.mul(-0.5).add(0.5));
  const tread = max(ruts.mul(worn), across.mul(RUTS.middle)).mul(strength).toVar();
  const grass = float(1)
    .sub(smoothstep(outer.add(RUTS.edge[0]), outer.add(RUTS.edge[1]), aside))
    .mul(strength)
    .mul(mix(float(1), float(RUTS.shaded), i.canopy));

  // Near the eye the rut's floor lies under its edges and is a little darker, with a fine even grain.
  const close = float(1)
    .sub(smoothstep(0.08, 0.3, i.footprint))
    .toVar();
  const shade = float(1).toVar();
  const normal = vec3(i.normal).toVar();
  If(close.greaterThan(0), () => {
    const off = aside
      .sub(GAUGE / 2)
      .div(half.add(RUTS.soft * 0.5))
      .toVar();
    const bowl = clamp(float(1).sub(off.mul(off)), 0, 1).toVar();
    const wall = off
      .mul(bowl)
      .mul(2.6 * TRACK_PROFILE.rutWall)
      .mul(select(x.lessThan(0), float(-1), float(1)));
    normal.assign(i.normal.sub(i.across.mul(wall.mul(close).mul(strength))).normalize());
    shade.assign(
      mix(float(1), float(TRACK_PROFILE.rutShade), bowl.mul(close)).add(
        periodicValueNoise(i.wrapped, 0.5).mul(RUTS.grain).mul(close),
      ),
    );
  });
  shade.mulAssign(mix(float(1), float(RUTS.damp), i.canopy));
  const none = float(0);
  return {
    tread,
    bank: none,
    spill: none,
    shade,
    normal,
    grass,
    paving: none,
  } as unknown as TreadOutput;
}

/**
 * What the years have left of a paved road (WP-3.8b): a strip as wide as its bed, grown over with
 * short grass, in which the paving still shows in patches. Lengths in m. Tuning values.
 */
export const OLD_ROAD = {
  /** How far its line strays, over cells of 16 m, and how far its edge comes and goes, over 4 m. */
  stray: 0.3,
  edge: 0.35,
  /** Its edge fades into the ground over this. */
  soft: 0.7,
  /** The paving shows where the noise of 8 m cells lies over the first, whole from the second. */
  patches: [-0.1, 0.45],
  /** A paving stone's size along the way and across it, the grass at its side, and how crooked it lies. */
  stone: [0.55, 0.7],
  joint: 0.075,
  sway: 0.6,
  /** Of the stones of a whole patch so many still lie there, and a pixel of many shows so much stone. */
  most: 0.8,
  mean: 0.52,
  /** How much lighter and darker one stone is than the next. */
  grain: 0.3,
  /** Rain has washed it off a slope: whole up to the first (cosine, 37°), gone from the second (44°). */
  steep: [0.8, 0.72],
  /** Under the crowns of a forest: what is left of the grass. */
  shaded: 0.35,
} as const;

/** A number from 0 to 1 for a stone, by its place in the paving. */
const hash2 = (a: F, b: F): F => fract(sin(a.mul(12.9898).add(b.mul(78.233))).mul(43758.5453)) as F;

/**
 * The marks of an old road at a fragment, as `cartTrack` gives a track's. The segment's width says how
 * much is left of it there, from none to all; the bed is as wide as it was. Declares variables; call
 * it inside the shader function.
 */
export function oldRoad(i: Omit<TreadInput, 'goat'> & { along: F; canopy: F }): TreadOutput {
  const rise = (v: V3) =>
    dot(i.normal, v)
      .div(max(dot(i.normal, i.up), 0.2))
      .negate();
  const line = i.wrapped
    .sub(i.from)
    .sub(i.up.mul(rise(i.from)))
    .toVar();
  const full = float(FORMATION_HALF_WIDTH.old);
  const left = clamp(i.halfWidth.div(full), 0, 1).toVar();
  const stray = periodicValueNoise(line, 16).mul(OLD_ROAD.stray);
  const ragged = periodicValueNoise(i.wrapped, 4).mul(OLD_ROAD.edge);
  const aside = abs(i.x.add(stray)).add(ragged).toVar();
  const pixel = max(i.footprint, 0.02).mul(0.5).toVar();
  const soft = max(float(OLD_ROAD.soft), pixel).toVar();
  const bed = float(1)
    .sub(smoothstep(full.sub(soft), full.add(soft.mul(0.4)), aside))
    .mul(smoothstep(0.05, 0.3, left))
    .mul(smoothstep(OLD_ROAD.steep[1], OLD_ROAD.steep[0], dot(i.normal, i.up)))
    .toVar();
  // The paving went patch by patch: the more of the road is gone, the fewer of them are left.
  const patch = periodicValueNoise(i.wrapped, 8)
    .mul(0.7)
    .add(periodicValueNoise(i.wrapped, 2).mul(0.3));
  const held = smoothstep(
    OLD_ROAD.patches[0],
    OLD_ROAD.patches[1],
    patch.add(left.sub(0.6)),
  ).toVar();
  const close = float(1)
    .sub(smoothstep(0.08, 0.35, i.footprint))
    .toVar();
  // Its stones lie in courses across the way, each course set off from the last. A stone is there or
  // gone as a whole.
  const [long, wide] = OLD_ROAD.stone;
  const sway = periodicValueNoise(i.wrapped, 2).toVar();
  const rows = i.along.div(long).add(sway.mul(OLD_ROAD.sway)).toVar();
  const row = floor(rows).toVar();
  const cols = i.x
    .div(wide)
    .add(hash2(row, float(7)))
    .add(sway.mul(OLD_ROAD.sway))
    .toVar();
  const col = floor(cols).toVar();
  const [fr, fc] = [fract(rows), fract(cols)];
  const toSide = min(
    min(fr, float(1).sub(fr)).mul(long),
    min(fc, float(1).sub(fc)).mul(wide),
  ).toVar();
  const joint = smoothstep(OLD_ROAD.joint * 0.4, OLD_ROAD.joint, toSide);
  const stands = step(hash2(col, row), held.mul(OLD_ROAD.most)).toVar();
  const tread = bed.mul(mix(held.mul(OLD_ROAD.mean), stands.mul(joint), close)).toVar();
  const shade = float(1).add(
    hash2(row, col.add(3))
      .sub(0.5)
      .mul(2 * OLD_ROAD.grain)
      .mul(close),
  );
  const grass = bed.mul(mix(float(1), float(OLD_ROAD.shaded), i.canopy));
  const none = float(0);
  return {
    tread,
    bank: none,
    spill: none,
    shade,
    normal: vec3(i.normal),
    grass,
    paving: float(1),
  } as unknown as TreadOutput;
}

/** The marks of a path at a fragment. Declares variables; call it inside the shader function. */
export function pathTread(i: TreadInput): TreadOutput {
  const aa = max(i.footprint, 0.02).mul(0.5);
  // The rise of the ground for a meter along a horizontal way `v`.
  const rise = (v: V3) =>
    dot(i.normal, v)
      .div(max(dot(i.normal, i.up), 0.2))
      .negate();
  // What the path's line and its edges do is read where the path's line is, below or above the
  // place on the same slope: a function of the way along it. Read at the place itself it would
  // move the edge again and again on the way across it, and leave teeth down a steep slope.
  const line = i.wrapped
    .sub(i.from)
    .sub(i.up.mul(rise(i.from)))
    .toVar();
  const slow = periodicValueNoise(line, 16);
  const quick = periodicValueNoise(line, 4);
  const edging = periodicValueNoise(line, 2);
  const rag = periodicValueNoise(i.wrapped, 1).toVar();
  // Measured from above, a steep slope draws a path out: half of that is taken back.
  const climb = rise(i.across);
  const wide = sqrt(sqrt(climb.mul(climb).add(1)));
  const x = i.x.mul(wide).add(slow.mul(TREAD.stray[0])).add(quick.mul(TREAD.stray[1])).toVar();
  const half = i.halfWidth
    .mul(
      mix(
        float(TREAD.width[0]),
        float(TREAD.width[1]),
        quick.mul(0.35).add(slow.mul(-0.15)).add(0.5),
      ),
    )
    .toVar();

  // The slope across the path: `down` 1 where it falls toward +x, and how deep the feet have cut.
  const fall = dot(i.normal, i.across).toVar();
  const down = select(fall.lessThan(0), float(-1), float(1));
  const cut = smoothstep(TREAD.cut[0], TREAD.cut[1], abs(fall)).toVar();
  const below = x.mul(down).toVar();

  // Near the eye the wear is uneven: trodden to the full in the middle, thinner to its sides, with
  // the ground showing through in patches, and stones and prints in it.
  const close = float(1)
    .sub(smoothstep(0.08, 0.3, i.footprint))
    .toVar();
  const grain = float(0).toVar();
  If(close.greaterThan(0), () => {
    grain.assign(
      periodicValueNoise(i.wrapped, 0.5)
        .mul(0.6)
        .add(periodicValueNoise(i.wrapped, 0.125).mul(0.4))
        .mul(close),
    );
  });
  const soft = aa.add(half.mul(TREAD.side)).toVar();
  const edge = half.add(edging.mul(0.1)).toVar();
  const on = float(1).sub(smoothstep(edge.sub(soft), edge.add(soft), abs(x)));
  // On a slope the patches would run down it as streaks: there the tread is whole.
  const patches = smoothstep(0.15, 0.75, grain.add(rag.mul(0.5).mul(close)).negate())
    .mul(TREAD.patches)
    .mul(float(1).sub(cut));
  const mended = mix(
    float(1),
    mix(
      float(TREAD.brokenShare),
      float(1),
      smoothstep(TREAD.broken[0], TREAD.broken[1], periodicValueNoise(line, 8)),
    ),
    i.goat,
  ).toVar();
  const tread = on.mul(mended).mul(float(1).sub(patches)).toVar();

  // Narrower than a pixel the bank's shadow and the tread's light would only cancel.
  const fine = float(1).sub(smoothstep(TREAD.bank * 0.5, TREAD.bank * 1.5, i.footprint));
  const above = below.negate().sub(edge);
  // It begins under the tread's edge, so that no strip of bare ground shows between the two.
  const bank = smoothstep(soft.mul(-1.6), soft.mul(0.2), above)
    .mul(float(1).sub(smoothstep(float(TREAD.bank).sub(soft), soft.add(TREAD.bank), above)))
    .mul(cut)
    .mul(mended)
    .mul(fine)
    .toVar();

  const past = below.sub(edge);
  const patch = periodicValueNoise(i.wrapped, 2).mul(0.6).add(rag.mul(0.4));
  const thin = clamp(float(1).sub(past.div(TREAD.spill)), 0, 1);
  const spill = step(0, past)
    .mul(smoothstep(float(0.35).sub(thin.mul(0.9)), float(0.75).sub(thin.mul(0.6)), patch))
    .mul(thin)
    .mul(TREAD.spillShare)
    .mul(cut)
    .mul(mended)
    .mul(float(1).sub(tread))
    .toVar();

  const tilt = fall
    .mul(TREAD.level)
    .mul(cut)
    .mul(tread)
    .sub(down.mul(TREAD.bankRise).mul(bank))
    .div(max(tread.add(bank).add(spill), 1e-4));
  const normal = i.normal.sub(i.across.mul(tilt)).normalize();
  const shade = grain.mul(TREAD.grain).add(1);
  return {
    tread,
    bank,
    spill,
    shade,
    normal,
    grass: float(0),
    paving: float(0),
  } as unknown as TreadOutput;
}
