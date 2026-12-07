/**
 * Trees in the paint (WP-2.54a, D-331, D-340 to D-343): procedural material textures on the
 * near trees, in the painted ground's manner (WP-2.43, WP-2.44: tone and grain round a mean of
 * 1 that multiplies the tree's own color, faded to that mean by the pixel's footprint), and the
 * forest's painted light.
 *
 * - **Bark** (`barkTone`) on trunks and limbs, in the tree's own frame (meters from its foot,
 *   turned with it), so it does not swim: furrowed broadleaf bark (vertical ridges between dark
 *   furrows that wander and join), plated conifer bark (plates parted by dark cracks, each plate
 *   its own warm shade), birch-like bark (pale, with dark horizontal lenticels and dark patches
 *   low on the trunk). Large patches of a lighter and a darker brown over all three. The grain
 *   fades out as a pixel grows past a furrow, the patches as it grows past a patch, so a far
 *   trunk keeps the tree's mean color and the per-tree tint (the instance's shade multiplies it).
 * - **Leaves** (`leafTone`) on crowns: leaf clusters from cellular noise in the tree's frame,
 *   each a small dome with its own value, lighter toward its top and dark in the gaps between,
 *   and a normal leaning out from its center, so the crown's light breaks into clusters. Three
 *   octaves, `LEAF_CELL` × 2ⁿ (2, 4 and 8 m, the last the shell's finest clump,
 *   `CLUMP_CELL`), the octave chosen per pixel so a cluster spans at least `LEAF_PIXELS`
 *   pixels, so the near crowns, their impostors (which read the same function at the point
 *   their depth gives) and the shell's clumps make one chain of scales.
 * - **The switches** (`FOREST_PAINT`): uniforms, 1 on, 0 today's look exactly: `bark`, `leaves`
 *   and `light` (the crowns' and trunks' ramp rows with the shadow tint, D-335 (h), and the
 *   transmitted rim against a low sun). The forest floor's switch is the ground's
 *   (`LandShading.forestFloor`). `setForestPaint` sets them together for the app's
 *   `?vegetation=`, the panel, the benchmarks' `OFF=vegetation` and the render preview.
 */
import type { Node } from 'three/webgpu';
import {
  abs,
  atan,
  cameraProjectionMatrix,
  clamp,
  cos,
  dot,
  float,
  floor,
  fract,
  int,
  log,
  max,
  min,
  mix,
  mx_noise_float,
  normalize,
  pow,
  screenSize,
  select,
  sin,
  smoothstep,
  uint,
  uniform,
  vec3,
} from 'three/tsl';
import { hashBitsNode } from '../../common/canopyNode';
// canopyPaint.ts imports this module too: only functions from it, called at shading time.
import { clumpsAt } from './canopyPaint';

type F = Node<'float'>;
type U = Node<'uint'>;
type V3 = Node<'vec3'>;

/** The forest's paint switches (WP-2.54a): 1 on (the default), 0 today's look. */
export const FOREST_PAINT = {
  /** Bark on the near trees' trunks and limbs. */
  bark: uniform(1),
  /** Leaf clusters on the near crowns and the impostors. */
  leaves: uniform(1),
  /** The crowns' and trunks' painted ramp and shadow tint (D-335 (h)) and the transmitted rim. */
  light: uniform(1),
};

/** The parts `setForestPaint` names: the three of `FOREST_PAINT` and the ground's floor. */
export const FOREST_PAINT_PARTS = ['bark', 'leaves', 'light', 'floor'] as const;
export type ForestPaintPart = (typeof FOREST_PAINT_PARTS)[number];

/**
 * Sets the forest's paint: every part on (`on` true) or off, or the listed parts on and the rest
 * off. `floor` is the ground's uniform (`LandShading.forestFloor`), passed in.
 */
export function setForestPaint(
  floorUniform: { value: number },
  on: boolean | readonly ForestPaintPart[],
): void {
  const has = (p: ForestPaintPart) => (typeof on === 'boolean' ? on : on.includes(p));
  FOREST_PAINT.bark.value = has('bark') ? 1 : 0;
  FOREST_PAINT.leaves.value = has('leaves') ? 1 : 0;
  FOREST_PAINT.light.value = has('light') ? 1 : 0;
  floorUniform.value = has('floor') ? 1 : 0;
}

/**
 * Parses a switch's value (`?vegetation=`, `VEGETATION=`): `on` or empty all on, `off` all off, or
 * a comma list of the parts on. Throws on a part it does not know.
 */
export function parseForestPaint(value: string | null | undefined): boolean | ForestPaintPart[] {
  const v = (value ?? '').trim();
  if (v === '' || v === 'on') return true;
  if (v === 'off') return false;
  const parts = v.split(',').map((x) => x.trim());
  for (const p of parts)
    if (!(FOREST_PAINT_PARTS as readonly string[]).includes(p))
      throw new Error(`vegetation: unknown part "${p}"; known: on, off, ${FOREST_PAINT_PARTS}`);
  return parts as ForestPaintPart[];
}

/**
 * Meters per pixel at `dist` m from the eye, from the projection and the screen's height: a
 * pixel's footprint without screen derivatives (the trees discard before they shade).
 */
export function pixelFootprint(dist: F): F {
  const p11 = (cameraProjectionMatrix as unknown as { element(i: Node): Node<'vec4'> }).element(
    int(1),
  ).y;
  return dist.mul(2).div(max(p11.mul(screenSize.y), 1e-3)) as F;
}

/** The bark's kinds (the near trees' per-mesh `bark`). */
export const BARK = { furrowed: 0, plated: 1, birch: 2 } as const;

/**
 * The bark's look: the furrows' and the lenticels' sizes (m), how dark they are, the patches'
 * size and spread, and the footprints (m per pixel) over which the grain and the patches fade
 * (full below the first, gone above the second).
 */
export const BARK_LOOK = {
  /**
   * Furrowed: `count` ridges round the trunk, wandering by up to `wander` of their spacing over
   * `length` m up it; furrows `dark` darker.
   */
  furrowed: { count: 16, length: 2.2, wander: 0.9, dark: 0.58 },
  /** Plated: plates `width` m across and `length` m tall; cracks `dark` darker; a warm plate. */
  plated: { width: 0.16, length: 0.3, dark: 0.6, warm: [1.12, 1.0, 0.88] as const },
  /** Birch: lenticels `width` m long and `length` m tall, `dark`; dark patches near the foot. */
  birch: { width: 0.07, length: 0.012, dark: 0.7, foot: 1.6 },
  /** Patches of lighter and darker bark (m) and their spread (±). */
  patch: 0.7,
  patchSpread: 0.22,
  grainFade: [0.025, 0.08] as const,
  patchFade: [0.12, 0.4] as const,
} as const;

/**
 * The bark's tone at point `p` (m, the tree's frame: x and z across, y up from its foot) for
 * bark kind `kind` (`BARK`), at a footprint of `footprint` m per pixel: an RGB multiplier round
 * a mean of about 1. Inlined: call it inside a `Fn`.
 */
export function barkTone(p: V3, kind: F, footprint: F): V3 {
  const grain = smoothstep(BARK_LOOK.grainFade[1], BARK_LOOK.grainFade[0], footprint).toVar();
  const patchK = smoothstep(BARK_LOOK.patchFade[1], BARK_LOOK.patchFade[0], footprint);
  // Furrowed: ridges running up the trunk, `count` round it (so they close in as it thins), each
  // wandering sideways with the height and broken now and then, so furrows end and join.
  const F_ = BARK_LOOK.furrowed;
  const around = atan(p.z, p.x)
    .div(Math.PI * 2)
    .toVar();
  const ring = vec3(cos(around.mul(Math.PI * 2)), 0, sin(around.mul(Math.PI * 2))).toVar();
  const wander = mx_noise_float(
    vec3(ring.x.mul(1.6), p.y.div(F_.length), ring.z.mul(1.6)) as V3,
  ) as F;
  const u = around.mul(F_.count).add(wander.mul(F_.wander));
  const across = abs(fract(u).sub(0.5)).mul(2);
  const broken = smoothstep(
    -0.35,
    0.05,
    mx_noise_float(vec3(ring.x.mul(5), p.y.div(F_.length * 0.35), ring.z.mul(5)) as V3),
  );
  const furrow = smoothstep(0.62, 0.86, across).mul(broken);
  const furrowed = float(1.1).sub(furrow.mul(F_.dark)).sub(across.mul(0.08));
  // Plated: cells stretched across the trunk, parted by dark cracks.
  const P = BARK_LOOK.plated;
  const plates = clumpsAt(
    vec3(p.x.div(P.width), p.y.div(P.length), p.z.div(P.width)) as V3,
    float(1) as F,
    uint(0x5a3c17) as U,
  );
  const crack = smoothstep(0.62, 0.92, plates.s);
  const plateValue = hashBitsNode(plates.hash, 4).sub(0.5).mul(0.3).add(1.1);
  const plated = mix(
    vec3(P.warm[0], P.warm[1], P.warm[2]).mul(plateValue),
    vec3(1 - P.dark),
    crack,
  );
  // Birch: horizontal dashes (gradient noise much finer up the trunk than across it) and dark
  // patches, more of them near the foot.
  const B = BARK_LOOK.birch;
  const n2 = mx_noise_float(vec3(p.x.div(B.width), p.y.div(B.length), p.z.div(B.width)) as V3);
  const dash = smoothstep(0.22, 0.4, n2).mul(B.dark);
  const low = smoothstep(B.foot, 0.2, p.y);
  const blot = smoothstep(0.15, 0.4, mx_noise_float(p.mul(2.2) as V3).add(low.mul(0.35))).mul(0.75);
  const birch = float(1.08).sub(max(dash, blot));
  const isPlated = clamp(float(1).sub(abs(kind.sub(BARK.plated))), 0, 1);
  const isBirch = clamp(kind.sub(BARK.plated), 0, 1);
  const fine = mix(mix(vec3(furrowed), plated, isPlated), vec3(birch), isBirch) as V3;
  // Patches of lighter and darker bark, a little warmer where lighter.
  const n3 = mx_noise_float(p.div(BARK_LOOK.patch) as V3) as F;
  const patch = vec3(1)
    .add(vec3(1.0, 0.9, 0.75).mul(n3.mul(BARK_LOOK.patchSpread)))
    .mul(patchK)
    .add(float(1).sub(patchK));
  return mix(vec3(1), fine, grain).mul(patch) as V3;
}

/**
 * The finest leaf cluster (m) and the factor between octaves: 2, 4 and 8 m, the last the
 * shell's finest clump (`CLUMP_CELL`, tests/forestPaint.test.ts).
 */
export const LEAF_CELL = 2;
export const LEAF_OCTAVE = 2;
/** The pixels a cluster should span: the octave is chosen so it is at least this wide. */
export const LEAF_PIXELS = 5;
/** Past this footprint (m per pixel) the clusters have faded out: the shaders skip them. */
export const LEAF_FOOTPRINT_MAX = (LEAF_CELL / LEAF_PIXELS) * Math.pow(LEAF_OCTAVE, 2.6);
/**
 * The clusters' look: the value spread between clusters, the lift toward a cluster's top
 * (of its radius) and the darkening of the gaps between them (from `gapFrom` of the radius), and
 * how far a cluster's normal leans out at its border.
 */
export const LEAF_LOOK = { spread: 0.45, top: 0.3, gapFrom: 0.8, gap: 0.2, lean: 0.55 } as const;

/** What the leaf clusters give a crown's pixel. */
export interface LeafTone {
  /** The albedo's multiplier (1 where faded). */
  tone: F;
  /** The lean of the normal in the tree's frame (0 where faded). */
  lean: V3;
  /** The cluster's radial position, 0 at its center, 1 on its border (0.5 where faded). */
  s: F;
}

/**
 * The leaf clusters at point `p` (m, the tree's frame) at a footprint of `footprint` m per pixel.
 * Inlined: call it inside a `Fn`.
 */
export function leafTone(p: V3, footprint: F): LeafTone {
  const level = clamp(
    log(max(footprint.mul(LEAF_PIXELS / LEAF_CELL), 1e-4)).div(Math.log(LEAF_OCTAVE)),
    0,
    2,
  ).toVar();
  const k0 = min(floor(level), float(1)).toVar();
  // Between the two nearest octaves; past the coarsest's footprint, faded to the mean.
  const t = smoothstep(0.2, 0.8, level.sub(k0)).toVar();
  const fade = smoothstep(
    2.6,
    2.0,
    log(max(footprint.mul(LEAF_PIXELS / LEAF_CELL), 1e-4)).div(Math.log(LEAF_OCTAVE)),
  );
  const cell0 = pow(float(LEAF_OCTAVE), k0).mul(LEAF_CELL);
  const at = (cell: F, salt: number) => {
    const c = clumpsAt(p, cell, uint(salt).bitXor(uint(k0).mul(uint(0x9e3779b1))) as U);
    // Its own value, lighter toward its top, eased to the mean toward its border, so two
    // clusters meet in a soft dark gap rather than along a cell's straight edge.
    const value = hashBitsNode(c.hash, 3)
      .sub(0.5)
      .mul(LEAF_LOOK.spread)
      .add(c.out.y.mul(c.s).mul(LEAF_LOOK.top))
      .mul(smoothstep(1, LEAF_LOOK.gapFrom - 0.25, c.s));
    const gap = smoothstep(LEAF_LOOK.gapFrom, 1, c.s).mul(LEAF_LOOK.gap);
    // The cluster's lean, out from its center (the tree's frame), as a cushion's: none at its
    // center and none on its border, so the light has no seam between clusters.
    const cushion = c.s.mul(float(1).sub(c.s)).mul(4);
    return {
      tone: float(1).add(value).sub(gap),
      lean: c.out.mul(cushion.mul(LEAF_LOOK.lean)),
      s: c.s,
    };
  };
  const a = at(cell0 as F, 0x6b2f11);
  const b = at(cell0.mul(LEAF_OCTAVE) as F, 0x31c4a9);
  // The gaps darken the mean a little: the mean of `tone` is about 0.98, lifted back to 1.
  const tone = mix(a.tone, b.tone, t).div(0.98);
  return {
    tone: mix(float(1), tone, fade) as F,
    lean: mix(a.lean, b.lean, t).mul(fade) as V3,
    s: mix(float(0.5), mix(a.s, b.s, t), fade) as F,
  };
}

/**
 * The painted ramp's rows for the forest (P-037's table, D-341): crowns (0.50, 0.40, 0.6) on
 * all three tiers, trunks and limbs (0.20, 0.25, 0.5).
 */
export const FOREST_RAMP = {
  crown: { wrap: 0.5, soft: 0.4, shadow: 0.6 },
  trunk: { wrap: 0.2, soft: 0.25, shadow: 0.5 },
  /** The trunks' fill: the least share of sunlight on their side turned from the sun (D-341). */
  trunkFill: 0.3,
} as const;

/**
 * The transmitted rim (D-342): under a low sun, a crown's edges seen against it glow with the
 * light through their leaves. Strength, how tight the rim is (a power of 1 − |N·V|), how near
 * the sun the eye must look (a power of the view's alignment against it), and its tint (warm,
 * times the leaves' color).
 */
export const TRANSMITTED_RIM = {
  strength: 1.8,
  edge: 2,
  against: 2.5,
  warm: [1.0, 0.78, 0.45] as const,
  leaf: [1.6, 1.7, 0.75] as const,
} as const;

/**
 * The transmitted rim's radiance factor (times the sunlight): `normal` and `view` unit vectors,
 * `sun` the sun's direction, `low` how low the sun is (0..1), `albedo` the leaves' color.
 */
export function transmittedRim(normal: V3, view: V3, sun: V3, low: F, albedo: V3): V3 {
  const edge = pow(float(1).sub(clamp(abs(dot(normal, view)), 0, 1)), float(TRANSMITTED_RIM.edge));
  const against = pow(clamp(dot(view, sun).negate(), 0, 1), float(TRANSMITTED_RIM.against));
  const tint = vec3(...TRANSMITTED_RIM.warm)
    .mul(0.18)
    .add(albedo.mul(vec3(...TRANSMITTED_RIM.leaf)));
  return tint.mul(edge.mul(against).mul(low).mul(TRANSMITTED_RIM.strength)) as V3;
}

/** A crown's normal leaned by its leaf cluster, back in the world: `lean` in the tree's frame. */
export function leanedNormal(normal: V3, lean: V3, ax: V3, up: V3, az: V3): V3 {
  const w = ax.mul(lean.x).add(up.mul(lean.y)).add(az.mul(lean.z));
  return normalize(normal.add(w.sub(normal.mul(dot(w, normal))))) as V3;
}

/** `select` on a switch's uniform (exact either way, as WP-2.51's byte test asks). */
export function switched<T extends Node>(on: Node<'float'>, a: T, b: T): T {
  return select(on.greaterThan(0.5), a, b) as unknown as T;
}
