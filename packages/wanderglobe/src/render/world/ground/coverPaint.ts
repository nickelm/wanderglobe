/**
 * Ground cover, bushes and rocks in the paint (WP-2.54b, D-347, D-351 to D-355): the ground
 * cover's procedural material textures, in the manner of WP-2.54a's bark
 * and leaf clusters (`forestPaint.ts`) and the painted ground's kit: computed in the shader in
 * the object's own frame (meters from its foot, turned with it), so nothing swims and no image
 * is stored, as a tone round a mean of 1 that multiplies the object's own color, faded to that
 * mean as a pixel outgrows the grain.
 *
 * - **Roots** (`roots`): the cover's blades (tufts, tussocks, flowers' leaves, reeds, ferns, the
 *   foot of a bush) take the ground's shaded albedo at their root, computed by the terrain's own
 *   function as the grass carpet's roots are (`groundRoots.ts`), and blend to their own color
 *   toward the tip.
 * - **Up** (`up`): grass-like cover, flowers, reeds and ferns are lit through the ground's normal
 *   under the ground's ramp row, so they light like the ground they grow from.
 * - **Bushes** (`bushes`): bushes and the forest's shrubs and hedges are lit as soft clumps: a
 *   normal round the bush's own center, leaf clusters at the bush's scale (`BUSH_CELL`), the
 *   forest's crown row and its transmitted rim (`canopyLight`).
 * - **More** (`more`): denser bushes in meadows, scrub and at forest edges, and an understory
 *   (ferns, logs, stumps, mushrooms, stones) at the forest's edge and in its clearings
 *   (`CoverSite.understory`, `groundCover.ts`). A placement switch: the layer re-places its
 *   chunks when it changes.
 * - **Rocks** (`rocks`): stones, boulders, slabs and pebbles as rock: grain, speckle, facets of
 *   their own tone, darker cracks, mottling, lichen and moss in patches by climate and facing
 *   (`rockTone`).
 * - **Wood** (`wood`): logs and stumps in WP-2.54a's furrowed bark with end grain (rings and
 *   checks) on their cut and broken faces (`woodTone`); mushrooms a cap and stem tone
 *   (`mushroomTone`).
 *
 * Every part is a uniform (1 on, 0 the look before the package, chosen by `select`), but for
 * `more`, which changes what is placed.
 */
import type { Node } from 'three/webgpu';
import {
  clamp,
  dot,
  float,
  floor,
  fract,
  If,
  max,
  mix,
  mx_cell_noise_float,
  mx_noise_float,
  sin,
  smoothstep,
  vec3,
} from 'three/tsl';
import { kitEndGrain, kitRock, MATERIAL_KIT_READY } from '../../common/models/materialPaint';
import { barkTone, BARK, leafTone } from '../forest/forestPaint';
import { CARPET_WATER, setCarpetWater } from './groundRoots';
import type { LeafTone } from '../forest/forestPaint';
import { sceneUniform } from '../../common/sceneUniforms';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** The cover's paint switches (uniforms, 1 on): every part but `more`. */
export const PAINT_COVER = {
  roots: sceneUniform(1),
  up: sceneUniform(1),
  bushes: sceneUniform(1),
  rocks: sceneUniform(1),
  wood: sceneUniform(1),
};

/**
 * The placement switch (`more`): 1 places the added bushes and the understory. `version` counts
 * its changes, so the cover layer knows to place its chunks again.
 */
export const COVER_PLACEMENT = { more: 1, version: 0 };

/** The parts `setCoverPaint` names. */
export const PAINT_COVER_PARTS = [
  'roots',
  'up',
  'bushes',
  'more',
  'rocks',
  'wood',
  'water',
] as const;
export type CoverPaintPart = (typeof PAINT_COVER_PARTS)[number];

/** Every part on (`on` true) or off, or the listed parts on and the rest off. */
export function setCoverPaint(on: boolean | readonly CoverPaintPart[]): void {
  const has = (p: CoverPaintPart) => (typeof on === 'boolean' ? on : on.includes(p));
  PAINT_COVER.roots.value = has('roots') ? 1 : 0;
  PAINT_COVER.up.value = has('up') ? 1 : 0;
  PAINT_COVER.bushes.value = has('bushes') ? 1 : 0;
  PAINT_COVER.rocks.value = has('rocks') ? 1 : 0;
  PAINT_COVER.wood.value = has('wood') ? 1 : 0;
  const more = has('more') ? 1 : 0;
  if (more !== COVER_PLACEMENT.more) {
    COVER_PLACEMENT.more = more;
    COVER_PLACEMENT.version++;
  }
  // `water`: the carpet and the cover kept out of rivers and off beach sand (D-357, D-358).
  setCarpetWater(has('water'));
}

/** Which parts are on now. */
export function coverPaintParts(): CoverPaintPart[] {
  return PAINT_COVER_PARTS.filter((p) =>
    p === 'more'
      ? COVER_PLACEMENT.more > 0
      : p === 'water'
        ? CARPET_WATER.rivers
        : PAINT_COVER[p].value > 0.5,
  );
}

/**
 * Parses a switch's value (`?paintCover=`, `PAINT_COVER=`): `on` or empty all on, `off` all off,
 * or a comma list of the parts on. Throws on a part it does not know.
 */
export function parseCoverPaint(value: string | null | undefined): boolean | CoverPaintPart[] {
  const v = (value ?? '').trim();
  if (v === '' || v === 'on') return true;
  if (v === 'off') return false;
  const parts = v.split(',').map((x) => x.trim());
  for (const p of parts)
    if (!(PAINT_COVER_PARTS as readonly string[]).includes(p))
      throw new Error(`paintCover: unknown part "${p}"; known: on, off, ${PAINT_COVER_PARTS}`);
  return parts as CoverPaintPart[];
}

/** What a vertex of the kit is, for the paint (`coverGeometry`'s `part` attribute). */
export const COVER_PART = {
  /** A plant's green: takes the ground's color, its roots and its normal. */
  plant: 0,
  /** Rock. */
  rock: 1,
  /** Bark. */
  bark: 2,
  /** Cut or broken wood: end grain. */
  wood: 3,
  /** A mushroom's cap and stem. */
  cap: 4,
  stem: 5,
  /** A plant's own color (petals, reed heads): no roots. */
  bloom: 6,
  /** A cushion of moss (WP-2.231a). */
  moss: 7,
  /** A fallen tree's roots and the earth they hold (WP-2.231a). */
  earth: 8,
} as const;

/** The part of a group of the kit, by its name (`rock` for every group of a rock kind). */
export function coverPartOf(group: string, rock: boolean): number {
  if (rock) return COVER_PART.rock;
  switch (group) {
    case 'dark':
    case 'mid':
    case 'light':
      return COVER_PART.plant;
    case 'bark':
      return COVER_PART.bark;
    case 'root':
    case 'earth':
      return COVER_PART.earth;
    case 'wood':
      return COVER_PART.wood;
    case 'rock':
    case 'stone':
      return COVER_PART.rock;
    case 'cap':
      return COVER_PART.cap;
    case 'stem':
      return COVER_PART.stem;
    case 'moss':
      return COVER_PART.moss;
    default:
      return COVER_PART.bloom;
  }
}

/**
 * The roots (D-351): how far up a blade (of its height) its color runs from the ground's to its
 * own, and the ground's shade at the very root (the carpet's darker root, D-332).
 */
export const ROOTS = { reach: 0.35, bushReach: 0.2, shade: 0.9 } as const;
/** Up (D-352): how far the plants' lighting normal leans to the ground's, and the ramp with it. */
export const UPRIGHT = 0.35;

/**
 * A bush's leaf clusters (m, D-353): the finest; WP-2.54a's octaves of two above it, so 0.35,
 * 0.7 and 1.4 m on a cover bush (about 1.2 m across); `SHRUB_CELL` on the forest's shrubs and
 * hedges (3 m across).
 */
export const BUSH_CELL = 0.35;
export const SHRUB_CELL = 0.6;
/** How far a bush's normal turns to the one round its center (the rest its own face's). */
export const BUSH_ROUND = 0.75;
/**
 * A bush's light: the fill its shaded side keeps (the forest's broadleaf crowns take none; a
 * bush in the open sees the sky round it) and the lift of its leaves over its kit color, so a
 * clump reads green at walking height, not as a dark lump; `lean` how far its clusters turn the
 * normal (WP-2.54a's crowns all the way), so they read as soft lobes, not as scales; `green` how
 * much of the kit's own green the leaves keep over the ground's hue.
 */
export const BUSH_LIGHT = { fill: 0.35, lift: 1.25, lean: 0.5, contrast: 0.7, green: 0.6 } as const;

/**
 * The WP-2.78 review's look (WP-2.79), each a uniform, 1 on and 0 the look before it: `bushes`,
 * the cover's bushes larger and a darker green (`BUSH_LOOK`, D-366); `sway`, the tufts' calmer
 * sway in the wind (`TUFT_SWAY`, D-367). The benches switch them off as `bushLook` and
 * `tuftSway` (`OFF=`), the render preview as well.
 */
export const COVER_LOOK = {
  bushes: sceneUniform(1),
  sway: sceneUniform(1),
};

/**
 * The cover's bushes (D-366, Niklas's review of WP-2.78: "cabbages"): `scale` multiplies each
 * bush's placed scale (the same bushes, the same places, half as large again), so its leaf
 * clusters (`BUSH_CELL`, m) are more and smaller against it; `green` is how much of the kit's
 * green the leaves keep over the ground's hue (`BUSH_LIGHT.green` before), `lift` their lift
 * over it (`BUSH_LIGHT.lift` before) and `shade` a multiplier toward the forest crowns' value
 * (linear RGB), so a bush reads as a dark shrub in a pale meadow, as the forest's edge does.
 */
export const BUSH_LOOK = { scale: 1.5, green: 0.85, lift: 1.05, shade: [0.74, 0.8, 0.7] } as const;

/**
 * The tufts' sway in the wind (D-367, the review's "too fast and erratic"): tuning values the
 * weather's wind drives. Gusts roll along the wind as a wave of `wave` m and a swell three times
 * as long, their phases advanced on the CPU at `waveSpeed[0]` × the wind's speed across the
 * ground + `waveSpeed[1]` (m/s), so a change of wind changes their speed and never jumps them;
 * they swing the lean by `swing` and `swellSwing` round `mean`, along one direction for the
 * whole ring (the wind's at the eye, smoothed over `turn` s), measured from a world point, so
 * neighbors sway together and the pattern stays put as the ring is filled again. The lean is
 * `leanPerSpeed` of a plant's height per m/s, at most `maxLean`. Each plant stirs at its own
 * phase at `stirRate` rad/s, by `stir[0]` + `stir[1]` per m/s of its height.
 */
export const TUFT_SWAY = {
  wave: 14,
  waveSpeed: [0.22, 0.45] as const,
  mean: 0.75,
  swing: 0.15,
  swellSwing: 0.1,
  leanPerSpeed: 0.04,
  maxLean: 0.7,
  turn: 3,
  stirRate: 1.4,
  stir: [0.01, 0.004] as const,
} as const;

/**
 * Leaf clusters at a bush's scale: WP-2.54a's `leafTone` with its point and footprint scaled
 * so its finest cell is `cell` m. Inlined: call it inside a `Fn`.
 */
export function bushTone(p: V3, footprint: F, cell: number, angle: F = float(0) as F): LeafTone {
  const k = 2 / cell;
  return leafTone(p.mul(k) as V3, footprint.mul(k) as F, angle);
}

/**
 * The rock's look (D-354): the sizes (m) of the grain, the speckle and the cracks' cells, the
 * footprints (m per pixel) over which each fades (full below the first, gone above the second),
 * and the overlays' colors (linear): lichens pale gray-green, yellow and orange, moss green.
 */
export const ROCK_LOOK = {
  grain: [0.07, 0.025] as const,
  grainFade: [0.012, 0.05] as const,
  grainSpread: [0.16, 0.1] as const,
  speck: 0.011,
  speckFade: [0.005, 0.02] as const,
  facet: 0.22,
  crack: 0.42,
  crackFade: [0.015, 0.08] as const,
  crackDark: 0.6,
  mottle: 0.6,
  mottleFade: [0.1, 0.4] as const,
  mottleSpread: 0.22,
  lichen: 0.16,
  lichenFade: [0.02, 0.06] as const,
  lichenColors: [
    [0.43, 0.45, 0.33],
    [0.55, 0.5, 0.16],
    [0.55, 0.27, 0.09],
  ] as const,
  moss: [0.12, 0.2, 0.05] as const,
} as const;

/** The rock's tone and its overlay (lichen, moss) at a point. */
export interface RockTone {
  /** RGB multiplier round about 1. */
  tone: V3;
  /** The overlay's color and its share (0 none). */
  over: V3;
  share: F;
}

/** A float hash of a vector (for a facet's normal): 0..1. */
function hash3(v: V3): F {
  return fract(sin(dot(v, vec3(12.9898, 78.233, 37.719))).mul(43758.5453)) as F;
}

/**
 * Rock at point `p` (m, the object's frame) with the face's own normal `n` (object frame, a facet
 * is one value; with the soft forms the smooth normal), at `footprint` m per pixel. `wet` 0..1 is the climate's moisture, `warm` the
 * surface temperature (°C), `upness` the face's facing up (world N·up), `facets` how much each
 * face takes its own tone (1; 0 with the soft forms, WP-2.55b, where the faces shade as one
 * surface and a tone per face would draw them again), `mossy` how far moss closes over it under a
 * forest (`mossOver`; 0 in the open). Inlined: call it in a `Fn`.
 */
export function rockTone(
  p: V3,
  n: V3,
  footprint: F,
  wet: F,
  warm: F,
  upness: F,
  facets: F = float(1) as F,
  mossy: F = float(0) as F,
): RockTone {
  const L = ROCK_LOOK;
  const mottleK = smoothstep(L.mottleFade[1], L.mottleFade[0], footprint);
  // Far (lean: one noise): each face its own tone, so a boulder's planes read, and the mottle.
  const facet = hash3(floor(n.mul(9.5)) as V3)
    .sub(0.5)
    .mul(L.facet)
    .mul(facets);
  const m = float(0).toVar();
  const value = float(1).add(facet).toVar();
  // The overlays' amounts: lichen where it is not too dry, most in cool, wet air; moss on faces
  // turned up where it is wet and not frozen. Far, their patches' mean share.
  const lichenAmount = smoothstep(0.1, 0.45, wet)
    .mul(smoothstep(24, 8, warm).mul(0.5).add(0.5))
    .mul(0.75);
  const mossAmount = smoothstep(0.3, 0.75, upness)
    .mul(smoothstep(0.4, 0.7, wet))
    .mul(smoothstep(-2, 5, warm))
    .mul(0.85);
  const lichen = float(0.18).mul(lichenAmount).toVar();
  const moss = float(0.45).mul(mossAmount).toVar();
  const [l0, l1, l2] = L.lichenColors;
  const lichenColor = vec3(...l0).toVar();
  // The objects' painted kit (WP-2.55a, D-347, D-376): grain, speckle, cracks, vein, mottle and
  // the lichen's and moss's patches baked, three reads on the object's planes; the mipmaps fade
  // them with the footprint. Until the kit lands (D-377) the rock keeps its facets' tone alone.
  If(MATERIAL_KIT_READY.greaterThan(0.5), () => {
    const k = kitRock(p, n, footprint, float(1) as F);
    m.assign(k.mottle.mul(mottleK));
    value.mulAssign(k.value);
    const lichenK = smoothstep(L.lichenFade[1], L.lichenFade[0], footprint);
    lichen.assign(mix(float(0.18), k.lichen, lichenK).mul(lichenAmount));
    moss.assign(mix(float(0.45), k.moss, lichenK).mul(mossAmount));
    lichenColor.assign(
      mix(
        mix(vec3(...l0), vec3(...l1), smoothstep(-0.05, 0.05, k.mottle)),
        vec3(...l2),
        smoothstep(0.1, 0.2, k.mottle).mul(smoothstep(0.5, 0.2, wet)),
      ),
    );
  });
  const dark = float(1);
  const tone = vec3(1)
    .add(vec3(1.0, 0.85, 0.7).mul(m))
    .mul(value.mul(dark)) as V3;
  const share = max(lichen, moss).toVar();
  const over = mix(
    lichenColor,
    vec3(...L.moss),
    clamp(moss.div(max(lichen.add(moss), 1e-4)), 0, 1),
  ).toVar();
  If(mossy.greaterThan(0), () => {
    const grown = mossOver(p, n, footprint, wet, warm, upness);
    const s = grown.share.mul(mossy).toVar();
    over.assign(mix(over, grown.color, s));
    share.assign(max(share, s));
  });
  return { tone, over: over as V3, share: share as F };
}

/** Moss under a forest (WP-2.231a): its darkest and lightest green (linear RGB). */
export const MOSS_LOOK = { dark: [0.045, 0.085, 0.018], light: [0.16, 0.25, 0.05] } as const;

/**
 * Moss at point `p` (m, the object's frame): its green, in soft cushions of about 0.4 and 0.1 m
 * with the painted kit's grain over them near the eye, and the broad wave they ride on (−1..1).
 */
function mossAt(p: V3, n: V3, footprint: F): { color: V3; wave: F } {
  const near = smoothstep(0.04, 0.012, footprint);
  const wave = mx_noise_float(p.mul(2.6)) as F;
  const v = wave
    .mul(0.55)
    .add((mx_noise_float(p.mul(10)) as F).mul(near).mul(0.4))
    .add(0.45)
    .toVar();
  If(MATERIAL_KIT_READY.greaterThan(0.5), () => {
    const k = kitRock(p, n, footprint, float(1) as F);
    v.addAssign(k.mottle.mul(0.35).add(k.value.sub(1).mul(0.9)));
  });
  return {
    color: mix(vec3(...MOSS_LOOK.dark), vec3(...MOSS_LOOK.light), clamp(v, 0, 1)) as V3,
    wave,
  };
}

/** A cushion's green. */
export function mossTone(p: V3, n: V3, footprint: F): V3 {
  return mossAt(p, n, footprint).color;
}

/**
 * Moss closing over rock and wood where a forest keeps them wet: whole on what faces up, in
 * tongues down the sides, none underneath, in the dry or in the frost. `top` 1 keeps it to what
 * faces up (a tree that fell not long ago). Arguments as `rockTone`'s.
 */
export function mossOver(
  p: V3,
  n: V3,
  footprint: F,
  wet: F,
  warm: F,
  upness: F,
  top: F = float(0) as F,
): { color: V3; share: F } {
  const { color, wave } = mossAt(p, n, footprint);
  const damp = wet.sub(0.75).mul(0.5);
  // In tongues where it hangs over the side, and worn through in places on top.
  const facing = upness.sub(top.mul(0.42)).add(wave.mul(mix(float(0.75), float(0.4), top)));
  const lies = smoothstep(0.1, 0.55, facing.add(damp)).mul(smoothstep(-0.5, -0.2, wave.add(damp)));
  return {
    color,
    share: lies
      .mul(smoothstep(0.35, 0.65, wet))
      .mul(smoothstep(-2, 5, warm))
      .mul(0.94) as F,
  };
}

/**
 * The earth a fallen tree's roots hold, and those roots (WP-2.231a): soft clods of about 0.5, 0.15
 * and, near the eye, 0.04 m, dark where they lie deep and paler where they dry; a multiplier as
 * the other tones.
 */
export function earthTone(p: V3, footprint: F): V3 {
  const near = smoothstep(0.05, 0.015, footprint);
  const fine = smoothstep(0.014, 0.004, footprint);
  const v = (mx_noise_float(p.mul(1.9)) as F)
    .mul(0.45)
    .add((mx_noise_float(p.mul(6.5)) as F).mul(near).mul(0.4))
    .add((mx_noise_float(p.mul(25)) as F).mul(fine).mul(0.25));
  return mix(vec3(0.55, 0.54, 0.54), vec3(1.45, 1.38, 1.26), clamp(v.add(0.5), 0, 1)) as V3;
}

/**
 * Wood (D-355): logs and stumps in WP-2.54a's furrowed bark, their cut and broken faces in end
 * grain: rings round the trunk's axis, a pale heart and dark checks out from it, faded by the
 * footprint. `p` the point (m) in the trunk's frame (y along the trunk, its axis through x = z =
 * 0), `end` 1 on end grain. Inlined: call it inside a `Fn`.
 */
export const WOOD_LOOK = {
  ring: 0.022,
  ringFade: [0.004, 0.015] as const,
  checks: 5,
} as const;

export function woodTone(p: V3, end: F, footprint: F, angle: F = float(0) as F): V3 {
  const bark = barkTone(p, float(BARK.furrowed) as F, footprint, angle);
  const ringK = smoothstep(WOOD_LOOK.ringFade[1], WOOD_LOOK.ringFade[0], footprint);
  const grain = float(1.06).toVar();
  // The objects' painted kit (WP-2.55a, D-376): the disk's rings, checks and heart in one read;
  // until it lands (D-377) the cut face keeps its mean tone.
  If(MATERIAL_KIT_READY.greaterThan(0.5), () => {
    const g = kitEndGrain(p, footprint);
    grain.assign(g.x.sub(g.y.mul(0.28).mul(ringK)).sub(g.z.mul(0.45).mul(ringK)));
  });
  return mix(bark, vec3(1.0, 0.97, 0.9).mul(grain), end) as V3;
}

/**
 * A mushroom's tone: the cap lighter on top and darker at its rim, with a few pale flecks; the
 * stem pale, darker at its foot. `p` the point (m, the cluster's frame), `cap` 1 on the cap.
 */
export function mushroomTone(p: V3, cap: F, footprint: F): V3 {
  const k = smoothstep(0.02, 0.005, footprint);
  const fleck = smoothstep(0.88, 0.96, mx_cell_noise_float(floor(p.div(0.012)) as V3) as F).mul(k);
  const top = smoothstep(0.03, 0.15, p.y);
  const capTone = vec3(0.8)
    .add(top.mul(0.35))
    .add(vec3(1.0, 0.95, 0.85).mul(fleck.mul(0.8)));
  const stemTone = vec3(1.12).sub(smoothstep(0.03, 0.0, p.y).mul(0.4));
  return mix(stemTone, capTone, cap) as V3;
}
