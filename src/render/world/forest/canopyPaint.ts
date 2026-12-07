/**
 * The painted canopy (WP-2.50): how the canopy shell is shaded so that a distant forest reads as
 * soft, painted clumps of crowns rather than a smooth sheet, and the light every tier of the
 * forest shares (the near trees, their impostors and the shell), so the tiers meet without a
 * seam.
 *
 * - **Clumps.** Cellular noise on the sea-level sphere: each cell of a jittered 3D lattice is a
 *   clump, a dab of crowns. Its radial position `s` (0 at the clump's site, 1 on its border with
 *   the next) shapes it as a small dome: the normal leans out from the site by `DOME`, more
 *   sharply on conifers, so each clump is lit as a rounded mass of its own. The lattice is a few
 *   octaves of `CLUMP_CELL` m times `CLUMP_OCTAVE`ⁿ, the octave chosen per pixel so a clump spans
 *   about `CLUMP_PIXELS` pixels and blended between the two nearest: near the trees a clump is a
 *   crown, far off a crowd of crowns, a broader stroke.
 * - **Gaps.** Between clumps the canopy darkens (`GAP_DARK`) and takes soft occlusion
 *   (`GAP_AO`), as the shadowed hollows between crowns do.
 * - **Color.** From the kit's leaf ramps (dark, mid, light) of the stand's kind, as the near
 *   trees' crowns run from a dark core to a light rim (D-253): each clump draws its own value
 *   and a slight shift of hue, lighter toward its top.
 * - **Edges.** At a forest's edge and in its clearings the clumps shrink and drop out one by one
 *   with the forest density, each at its own threshold (`FEATHER`), so the shell never ends in
 *   a line; where the shell meets the sky at a grazing angle only the clumps' cores stay
 *   (`SILHOUETTE`), so its skyline is a row of rounded crowns.
 * - **Light** (`canopyLight`). The planet's diffuse light on the clump's normal; sunlight
 *   wrapping past the terminator (`CROWN_WRAP`, as on the near crowns, D-255); and when the sun
 *   is low, a warm rim on the clumps' edges toward the sun and light through the leaves seen
 *   against it (`LOW_SUN`). All of it reads the sun's direction, its color through the air, the
 *   planet's shadow and the clouds' from `PlanetLighting`, so day, night and weather act on the
 *   three tiers alike.
 */
import type { Node } from 'three/webgpu';
import {
  clamp,
  dot,
  float,
  floor,
  ivec3,
  log,
  max,
  min,
  mix,
  normalize,
  pow,
  select,
  smoothstep,
  sqrt,
  uint,
  vec3,
} from 'three/tsl';
import { cellHashNode, hashBitsNode } from '../../common/canopyNode';
import { FOREST_PAINT, FOREST_RAMP, transmittedRim } from './forestPaint';
import type { LightAt, PlanetLighting } from '../lighting/planetLighting';

type F = Node<'float'>;
type U = Node<'uint'>;
type V3 = Node<'vec3'>;
type I3 = Node<'ivec3'>;

/** The finest clump (m across, about a crown) and the factor between octaves. */
export const CLUMP_CELL = 8;
export const CLUMP_OCTAVE = 3;
/** The coarsest octave (0: CLUMP_CELL; 3: CLUMP_CELL × 27 = 216 m). */
export const CLUMP_OCTAVES = 3;
/** The pixels a clump should span: the octave is chosen so it is at least this wide. */
export const CLUMP_PIXELS = 4;
/** How far a clump's normal leans out from its site at its border: broadleaf, conifer. */
export const DOME = { broadleaf: 0.7, conifer: 0.85 } as const;
/** The gaps between clumps: where they begin (`s`), how dark, how much occlusion. */
export const GAP = { from: 0.72, dark: 0.35, ao: 0.4 } as const;
/** Value spread between clumps (of the dark-to-light ramp) and the lift toward a clump's top. */
export const CLUMP_VALUE = { spread: 0.55, top: 0.3 } as const;
/**
 * The edges' feathering: the forest density over the canopy threshold across which clumps drop
 * out, and the spread of the clumps' own thresholds (of density).
 */
export const FEATHER = { width: 0.1, jitter: 0.08 } as const;
/**
 * The skyline: under this grazing angle (|N·V|) the clumps' borders are cut away, down to the
 * cores at `core` of a clump's radius where the view is parallel to the canopy.
 */
export const SILHOUETTE = { graze: 0.05, core: 0.7 } as const;
/**
 * Light from a low sun (D-280): it starts as the sun sinks under `from` (sin of the elevation)
 * and is full under `to`; the rim's strength and power, its warm color, and the light through
 * the leaves seen against the sun (strength, power and tint, a yellow green of the albedo).
 */
export const LOW_SUN = {
  from: 0.42,
  to: 0.1,
  rim: 0.45,
  rimPower: 3,
  rimColor: [1.0, 0.72, 0.42] as const,
  translucency: 0.6,
  translucencyPower: 5,
  translucencyTint: [1.5, 1.7, 0.7] as const,
} as const;
/** How far sunlight wraps past a crown's terminator, as a share of N·L (D-255). */
export const CROWN_WRAP = 0.5;

/** One octave of clumps at a point: radial position, lean direction and the clump's hash. */
export interface Clumps {
  /** 0 at the clump's site, 1 on its border. */
  s: F;
  /** Unit vector from the site toward the point (not yet in the tangent plane). */
  out: V3;
  hash: U;
}

/**
 * Cellular noise of `cell` m at sea-level point `p` (m): the nearest and second-nearest sites
 * among the eight lattice cells round the point, sites jittered over the middle half of their
 * cells. Inlined: call it inside a `Fn`.
 */
export function clumpsAt(p: V3, cell: F, seed: U): Clumps {
  const q = p.div(cell);
  const base = ivec3(floor(q.sub(0.5))).toVar();
  const f1 = float(1e9).toVar();
  const f2 = float(1e9).toVar();
  const out = vec3(0, 0, 1).toVar();
  const hash = uint(0).toVar();
  for (let dz = 0; dz <= 1; dz++)
    for (let dy = 0; dy <= 1; dy++)
      for (let dx = 0; dx <= 1; dx++) {
        const c = base.add(ivec3(dx, dy, dz));
        const h = cellHashNode(c as I3, seed);
        const site = vec3(c).add(
          vec3(hashBitsNode(h, 0), hashBitsNode(h, 10), hashBitsNode(h, 20)).mul(0.5).add(0.25),
        );
        const r = q.sub(site);
        const d = dot(r, r);
        const nearer = d.lessThan(f1);
        f2.assign(select(nearer, f1, min(f2, d)));
        out.assign(select(nearer, r, out));
        hash.assign(select(nearer, h, hash));
        f1.assign(min(f1, d));
      }
  const d1 = sqrt(f1);
  const d2 = sqrt(f2);
  // The distance to the bisector with the second site, (d2 − d1) / 2, against the first's.
  const s = clamp(d1.mul(2).div(max(d1.add(d2), 1e-5)), 0, 1) as F;
  return { s, out: normalize(out.add(vec3(1e-6, 0, 0))) as V3, hash: hash as unknown as U };
}

/** What the painted canopy gives a pixel. */
export interface PaintedCanopy {
  /** The clump's normal (unit). */
  normal: V3;
  /** Radial position in its clump, 0 at the site, 1 on the border. */
  s: F;
  /** Value on the leaf ramp, 0 dark, 0.5 mid, 1 light. */
  value: F;
  /** A shift of the clump's hue, −1..1. */
  hue: F;
  /** Occlusion, 0..1 (1 none). */
  ao: F;
  /** The clump's own threshold draw, 0..1, for feathering. */
  draw: F;
  /** The clump's kind, 1 conifer, 0 broadleaf (blended across the octaves' hand-over). */
  conifer: F;
  /** 1 where the clump belongs to the stand across the border, 0 its own (blended likewise). */
  other: F;
}

/** A clump's kind and stand from its two draws (0..1): the stand's pick, then the kind's (D-295). */
export type ClumpKindOf = (standPick: F, kindPick: F) => { conifer: F; other: F };

/** A fresh draw (0..1) from a clump's hash, decorrelated from its other uses by `k`. */
function clumpPick(h: U, k: number): F {
  const m = h.bitXor(uint((0x27d4eb2d * (k + 1)) >>> 0)).mul(uint(0x9e3779b1)) as U;
  return hashBitsNode(m.bitXor(m.shiftRight(uint(15))) as U, 16);
}

/**
 * The painted canopy at sea-level point `sea` (m), over the surface normal `base` with the
 * planet's up `up`, at a footprint of `footprint` m per pixel; `kindOf` gives each clump its
 * stand and kind from its own draws, so stands mix at their borders and mixed stands mix clump
 * by clump (D-294, D-295). Inlined: call it inside a `Fn` (no derivatives here: pass the
 * footprint in).
 */
export function paintCanopy(
  sea: V3,
  base: V3,
  up: V3,
  footprint: F,
  kindOf: ClumpKindOf,
  seed: U,
): PaintedCanopy {
  // The octave: a clump about CLUMP_PIXELS wide, the two nearest blended.
  const level = clamp(
    log(max(footprint.mul(CLUMP_PIXELS / CLUMP_CELL), 1e-4)).div(Math.log(CLUMP_OCTAVE)),
    0,
    CLUMP_OCTAVES - 1e-3,
  ).toVar();
  const k0 = floor(level).toVar();
  const t = smoothstep(0.15, 0.85, level.sub(k0)).toVar();
  const cell0 = pow(float(CLUMP_OCTAVE), k0).mul(CLUMP_CELL);
  const seed0 = seed.bitXor(uint(k0).mul(uint(0x9e3779b1))) as U;
  const seed1 = seed.bitXor(uint(k0.add(1)).mul(uint(0x9e3779b1))) as U;
  const a = clumpsAt(sea, cell0 as F, seed0);
  const b = clumpsAt(sea, cell0.mul(CLUMP_OCTAVE) as F, seed1);
  const ka = kindOf(clumpPick(a.hash, 0), clumpPick(a.hash, 1));
  const kb = kindOf(clumpPick(b.hash, 0), clumpPick(b.hash, 1));
  const lean = (c: Clumps, conifer: F) => {
    // In the tangent plane, out from the site; a cone's lean on conifers, a dome's on broadleaf.
    const dome = mix(float(DOME.broadleaf), float(DOME.conifer), conifer);
    const tangent = normalize(c.out.sub(up.mul(dot(c.out, up))).add(vec3(0, 1e-6, 0)));
    const sl = mix(c.s, pow(c.s, float(0.6)), conifer).mul(dome);
    return tangent.mul(sl) as V3;
  };
  const tilt = mix(lean(a, ka.conifer), lean(b, kb.conifer), t);
  const tl = min(dot(tilt, tilt), 0.95);
  const normal = normalize(base.mul(sqrt(float(1).sub(tl))).add(tilt)) as V3;
  const s = mix(a.s, b.s, t) as F;
  const value01 = (c: Clumps) =>
    hashBitsNode(c.hash, 2)
      .sub(0.5)
      .mul(CLUMP_VALUE.spread)
      .add(0.5)
      .add(float(0.5).sub(c.s).mul(CLUMP_VALUE.top));
  const value = clamp(mix(value01(a), value01(b), t), 0, 1) as F;
  const hue = mix(hashBitsNode(a.hash, 12), hashBitsNode(b.hash, 12), t).mul(2).sub(1) as F;
  const gap = smoothstep(GAP.from, 1, s);
  const ao = float(1).sub(gap.mul(GAP.ao)).sub(s.mul(s).mul(0.12)) as F;
  const draw = mix(hashBitsNode(a.hash, 22), hashBitsNode(b.hash, 22), t) as F;
  return {
    normal,
    s,
    value: value.mul(float(1).sub(gap.mul(GAP.dark))) as F,
    hue,
    ao,
    draw,
    conifer: mix(ka.conifer, kb.conifer, t) as F,
    other: mix(ka.other, kb.other, t) as F,
  };
}

/**
 * A color from a ramp of three (dark, mid, light) at value `v` (0..1), with a hue shift `hue`
 * (−1..1) toward yellow or blue-green by `amount`.
 */
export function rampColor(dark: V3, mid: V3, light: V3, v: F, hue: F, amount = 0.06): V3 {
  const c = mix(mix(dark, mid, clamp(v.mul(2), 0, 1)), light, clamp(v.mul(2).sub(1), 0, 1));
  const shift = vec3(hue.mul(amount), hue.mul(amount * 0.3), hue.mul(-amount));
  return max(c.mul(vec3(1).add(shift)), vec3(0)) as V3;
}

/**
 * The forest's light (all three tiers): the planet's diffuse light on `normal`, sunlight wrapped
 * past the terminator (`CROWN_WRAP`) down to `fill` of it on the side turned from the sun, and
 * under a low sun a warm rim and light through the leaves. `thin` (0..1) is how thin the leaves
 * are at the point (a clump's border, a crown's rim): more light passes there. `view` is the
 * unit vector from the point to the eye. `wrapShare` scales the wrap (the near trees wrap only
 * their crowns, not their trunks).
 */
export function canopyLight(
  L: PlanetLighting,
  albedo: V3,
  normal: V3,
  relative: V3,
  at: LightAt,
  view: V3,
  fillIn: F | number = 0,
  thinIn: F | number = 0.5,
  wrapShareIn: F | number = 1,
): V3 {
  const wrapShare = (typeof wrapShareIn === 'number' ? float(wrapShareIn) : wrapShareIn) as F;
  const fill = (typeof fillIn === 'number' ? float(fillIn) : fillIn) as F;
  const thin = (typeof thinIn === 'number' ? float(thinIn) : thinIn) as F;
  const sunFacing = dot(normal, L.sunDirection);
  const fillTerm = fill.mul(dot(normal, at.up).mul(0.225).add(0.775));
  const legacyWrap = max(clamp(sunFacing.add(CROWN_WRAP).div(1 + CROWN_WRAP), 0, 1), fillTerm)
    .sub(max(sunFacing, 0))
    .mul(wrapShare);
  // The painted ramp (WP-2.54a, D-341): crowns take P-037's row and trunks theirs, by the crown
  // share, and the shadow tint; the conifers' fill stays as a floor under it. With the forest's
  // light off (or the painted light), the forest's own wrap under Lambert, as before.
  const on = FOREST_PAINT.light.mul(L.painted);
  const ramp = {
    wrap: mix(float(FOREST_RAMP.trunk.wrap), float(FOREST_RAMP.crown.wrap), wrapShare).mul(
      FOREST_PAINT.light,
    ) as F,
    soft: mix(float(FOREST_RAMP.trunk.soft), float(FOREST_RAMP.crown.soft), wrapShare).mul(
      FOREST_PAINT.light,
    ) as F,
    shadow: mix(float(FOREST_RAMP.trunk.shadow), float(FOREST_RAMP.crown.shadow), wrapShare).mul(
      FOREST_PAINT.light,
    ) as F,
  };
  // Trunks take a fill of their own (`FOREST_RAMP.trunkFill`), so a trunk against the light is
  // dark brown rather than black and its bark still reads.
  const paintedFill = mix(float(FOREST_RAMP.trunkFill), fill, wrapShare).mul(
    dot(normal, at.up).mul(0.225).add(0.775),
  );
  const paintedWrap = max(paintedFill.sub(L.ramp(sunFacing as F, ramp)), 0);
  const wrap = mix(legacyWrap, paintedWrap, on);
  const sunEl = dot(at.up, L.sunDirection);
  const low = smoothstep(LOW_SUN.from, LOW_SUN.to, sunEl).mul(smoothstep(-0.04, 0.03, sunEl));
  const rim = pow(float(1).sub(clamp(dot(normal, view), 0, 1)), float(LOW_SUN.rimPower)).mul(
    clamp(sunFacing.mul(0.6).add(0.4), 0, 1),
  );
  const against = pow(
    clamp(dot(view, L.sunDirection).negate(), 0, 1),
    float(LOW_SUN.translucencyPower),
  );
  const through = against.mul(thin.mul(0.6).add(0.4));
  const lowLight = vec3(...LOW_SUN.rimColor)
    .mul(rim.mul(LOW_SUN.rim))
    .mul(
      dot(albedo, vec3(0.3, 0.6, 0.1))
        .mul(2)
        .add(0.15),
    )
    .add(albedo.mul(vec3(...LOW_SUN.translucencyTint)).mul(through.mul(LOW_SUN.translucency)))
    .mul(low);
  // The transmitted rim against a low sun (WP-2.54a, D-342), on the crowns: strongest where the
  // leaves are thin (a cluster's or a clump's border), so a far canopy glows clump by clump.
  const rim2 = transmittedRim(normal, view, L.sunDirection as unknown as V3, low as F, albedo).mul(
    on.mul(wrapShare).mul(thin.mul(0.75).add(0.25)),
  );
  return L.shadeDiffuse(albedo, normal, relative, at, ramp)
    .add(albedo.mul(at.sunlight).mul(wrap))
    .add(at.sunlight.mul(lowLight))
    .add(at.sunlight.mul(rim2)) as V3;
}
