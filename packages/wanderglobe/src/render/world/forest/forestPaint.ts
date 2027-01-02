/**
 * Trees in the paint (WP-2.54a, D-331, D-340 to D-343): material textures on the near trees, in
 * the painted ground's manner (WP-2.43, WP-2.44: tone and grain round a mean of 1 that
 * multiplies the tree's own color), and the forest's painted light. Bark and leaf clusters are
 * baked once into the forest kit (`src/workers/forestKit.ts`, the cost follow-up: about 2.8 ms
 * of per-pixel noise on the owner's laptop at 2880 × 1800) and read here in a few fetches.
 *
 * - **Bark** (`barkTone`) on trunks and limbs, in the tree's own frame (meters from its foot,
 *   turned with it), so it does not swim: furrowed broadleaf bark (vertical ridges between dark
 *   furrows that wander and join), plated conifer bark (plates parted by dark cracks, each plate
 *   its own warm shade), birch-like bark (pale, with dark horizontal lenticels and dark patches
 *   low on the trunk). Large patches of a lighter and a darker brown over all three. One read of
 *   the kit's bark array, round the trunk by the angle about the tree's axis and up it by the
 *   height, offset per tree; the mipmaps fade the grain and then the patches as a pixel grows,
 *   and the tone is lifted to a mean of 1 as they go, so a far trunk keeps the tree's mean color
 *   and the per-tree tint (the instance's shade multiplies it).
 * - **Leaves** (`leafTone`) on crowns: leaf clusters, cells of a 3D tile in the tree's frame,
 *   each a small dome with its own value, lighter toward its top and dark in the gaps between,
 *   and a normal leaning out from its center, so the crown's light breaks into clusters. Three
 *   octaves, `LEAF_CELL` × 2ⁿ (2, 4 and 8 m, the last the shell's finest clump,
 *   `CLUMP_CELL`), the octave chosen per pixel so a cluster spans at least `LEAF_PIXELS`
 *   pixels, so the near crowns, their impostors (which read the same tile at the point their
 *   depth gives) and the shell's clumps make one chain of scales.
 * - **The switches** (`FOREST_PAINT`): uniforms, 1 on, 0 today's look exactly: `bark`, `leaves`
 *   and `light` (the crowns' and trunks' ramp rows with the shadow tint, D-335 (h), and the
 *   transmitted rim against a low sun). The forest floor's switch is the ground's
 *   (`LandShading.forestFloor`). `setForestPaint` sets them together for the app's
 *   `?vegetation=`, the panel, the benchmarks' `OFF=vegetation` and the render preview.
 */
import {
  Data3DTexture,
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RedFormat,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs,
  atan,
  cameraProjectionMatrix,
  clamp,
  dot,
  float,
  floor,
  fract,
  int,
  length,
  log,
  log2,
  max,
  min,
  mix,
  normalize,
  pow,
  screenSize,
  select,
  smoothstep,
  sqrt,
  texture,
  texture3D,
  vec2,
  vec3,
} from 'three/tsl';
import {
  BARK,
  BARK_KIT,
  BARK_LOOK as KIT_BARK_LOOK,
  BARK_MEANS,
  BARK_TONE_MAX,
  forestKit,
  LEAF_KIT,
  LEAF_LOOK,
  LEAF_TONE_MAX,
} from '../../../workers/forestKit';
import type { ForestKit } from '../../../workers/forestKit';
import { workerFromBase } from '../../../core/assets';
import { sceneUniform } from '../../common/sceneUniforms';

type F = Node<'float'>;
type V3 = Node<'vec3'>;

/** The forest's paint switches (WP-2.54a): 1 on (the default), 0 today's look. */
export const FOREST_PAINT = {
  /** Bark on the near trees' trunks and limbs. */
  bark: sceneUniform(1),
  /** Leaf clusters on the near crowns and the impostors. */
  leaves: sceneUniform(1),
  /** The crowns' and trunks' painted ramp and shadow tint (D-335 (h)) and the transmitted rim. */
  light: sceneUniform(1),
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

export { BARK, LEAF_LOOK };

/**
 * The bark's look (`forestKit.ts`'s `BARK_LOOK`: furrows, plates, lenticels, patches) and the
 * footprints (m per pixel) over which a pixel's tone is lifted from the bark's own mean to 1, as
 * the grain and then the patches give way to the mipmaps' average (from the first, done by the
 * second): a far trunk keeps the tree's mean color and the per-tree tint.
 */
export const BARK_LOOK = {
  ...KIT_BARK_LOOK,
  grainFade: [0.025, 0.08] as const,
  patchFade: [0.12, 0.4] as const,
} as const;

/** The baked kit's textures, shared by every material of the process (`forestTextures`). */
interface ForestTextures {
  bark: DataArrayTexture;
  cluster: Data3DTexture;
  radial: Data3DTexture;
}

/** 1 once the kit is on the GPU: until then bark and leaves keep the tree's own color. */
export const FOREST_KIT_READY = sceneUniform(0);
/** The kit's baking time (ms) on the CPU, once baked. */
export let forestKitMs = 0;

let textures: ForestTextures | null = null;
/** The kit baked in process (Node: tests and previews), shared by every renderer. */
let inProcess: ForestKit | null = null;

function arrayTexture(width: number, height: number, layers: number): DataArrayTexture {
  const t = new DataArrayTexture(
    new Uint8Array(width * height * layers * 4),
    width,
    height,
    layers,
  );
  t.name = 'forest bark';
  t.format = RGBAFormat;
  t.type = UnsignedByteType;
  t.magFilter = LinearFilter;
  t.minFilter = LinearMipmapLinearFilter;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

function volume(size: number, rgba: boolean, name: string): Data3DTexture {
  const t = new Data3DTexture(new Uint8Array(size ** 3 * (rgba ? 4 : 1)), size, size, size);
  t.name = name;
  t.format = rgba ? RGBAFormat : RedFormat;
  t.type = UnsignedByteType;
  t.minFilter = LinearFilter;
  t.magFilter = LinearFilter;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.wrapR = RepeatWrapping;
  t.generateMipmaps = false;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

function accept(t: ForestTextures, kit: ForestKit): void {
  const b = kit.bark;
  t.bark.image = { data: b.data, width: b.width, height: b.height, depth: b.layers };
  t.bark.needsUpdate = true;
  const s = kit.leaves.size;
  t.cluster.image = { data: kit.leaves.cluster, width: s, height: s, depth: s };
  t.cluster.needsUpdate = true;
  t.radial.image = { data: kit.leaves.radial, width: s, height: s, depth: s };
  t.radial.needsUpdate = true;
  forestKitMs = kit.ms;
  FOREST_KIT_READY.value = 1;
}

/**
 * The baked kit's textures (`src/workers/forestKit.ts`), made on the first call: baked in a
 * worker in the browser (bark and leaves keep the tree's own color the second or so until it
 * lands), in process in Node.
 */
export function forestTextures(): ForestTextures {
  if (textures) return textures;
  const size = LEAF_KIT.cells * LEAF_KIT.texels;
  const t: ForestTextures = {
    bark: arrayTexture(BARK_KIT.width, BARK_KIT.height, BARK_KIT.layers.length),
    cluster: volume(size, true, 'forest leaf clusters'),
    radial: volume(size, false, 'forest leaf radial'),
  };
  textures = t;
  if (typeof Worker !== 'undefined' && typeof window !== 'undefined') {
    try {
      const worker =
        workerFromBase('forestKit') ??
        new Worker(new URL('../../../workers/forestKit.worker.ts', import.meta.url), {
          type: 'module',
        });
      worker.onmessage = (e: MessageEvent<ForestKit>) => {
        accept(t, e.data);
        worker.terminate();
      };
      worker.postMessage({});
      return t;
    } catch {
      // Baked in process below.
    }
  }
  inProcess ??= forestKit();
  accept(t, inProcess);
  return t;
}

/**
 * A tree's own offset into the kit's tiles (0..1 on each axis), from its instance angle, so
 * neighbors of one kind do not wear the same bark and clusters at the same place.
 */
export function treeOffset(angle: F): V3 {
  return fract(vec3(angle.mul(2.39), angle.mul(4.87), angle.mul(6.13))) as V3;
}

/**
 * The bark's tone at point `p` (m, the tree's frame: x and z across, y up from its foot) for
 * bark kind `kind` (`BARK`) of the tree turned by `angle` (its instance angle), at a footprint of
 * `footprint` m per pixel: an RGB multiplier round a mean of about 1. One read of the baked kit
 * (`forestKit.ts`): u the angle round the tree's axis, v the height over the kind's period, at
 * the mip level the footprint gives. Inlined: call it inside a `Fn`.
 */
export function barkTone(p: V3, kind: F, footprint: F, angle: F): V3 {
  const radius = max(length(vec2(p.x, p.z)), 0.05) as F;
  const around = atan(p.z, p.x).div(Math.PI * 2) as F;
  return barkToneOn({ around, along: p.y as F, radius, over: p.y as F }, kind, footprint, angle);
}

/** A point on a trunk or a limb: turns round it, meters along it, its radius, height over the foot. */
export interface BarkPoint {
  around: F;
  along: F;
  radius: F;
  over: F;
}

/** `barkTone` at a point given on its own limb, for wood that runs any way (the grown trees). */
export function barkToneOn(p: BarkPoint, kind: F, footprint: F, angle: F): V3 {
  const tex = forestTextures();
  const off = treeOffset(angle);
  const layer = int(clamp(floor(kind.add(0.5)), 0, BARK_KIT.layers.length - 1)).toVar();
  const byKind = (f: (k: number) => number) =>
    select(
      layer.equal(int(0)),
      float(f(0)),
      select(layer.equal(int(1)), float(f(1)), float(f(2))),
    ) as F;
  const period = byKind((k) => BARK_KIT.layers[k]!.period);
  // The texel's size on the trunk (m), round it and up it: the level where one covers a pixel.
  const texelU = p.radius.mul((Math.PI * 2) / BARK_KIT.width);
  const texelV = period.div(BARK_KIT.height);
  const lod = max(log2(footprint.div(sqrt(texelU.mul(texelV)))), 0);
  const uv = vec2(p.around.add(off.x), p.along.div(period).add(off.y));
  const t = texture(tex.bark, uv).depth(layer).level(lod);
  // As the pixel grows, the tone is lifted from the kind's mean to 1.
  const lift = smoothstep(BARK_LOOK.grainFade[0], BARK_LOOK.patchFade[1], footprint).toVar();
  const inv = vec3(
    byKind((k) => 1 / BARK_MEANS[k]![0]),
    byKind((k) => 1 / BARK_MEANS[k]![1]),
    byKind((k) => 1 / BARK_MEANS[k]![2]),
  );
  const tone = t.xyz.mul(BARK_TONE_MAX).mul(mix(vec3(1), inv, lift));
  // Birch: more dark patches near the foot, from the blotches' noise in A.
  const B = BARK_LOOK.birch;
  const n = t.w.mul(2).sub(1);
  const low = smoothstep(B.foot, 0.2, p.over).mul(0.35);
  const blot = (x: Node<'float'>) => smoothstep(0.15, 0.4, x).mul(0.75);
  const foot = clamp(
    float(1.08)
      .sub(blot(n.add(low)))
      .div(float(1.08).sub(blot(n))),
    0,
    1,
  );
  const isBirch = select(layer.equal(int(BARK.birch)), float(1), float(0));
  const toned = tone.mul(mix(float(1), foot, isBirch.mul(float(1).sub(lift))));
  return mix(vec3(1), toned, FOREST_KIT_READY) as V3;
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
 * The leaf clusters at point `p` (m, the tree's frame) of the tree turned by `angle` (its
 * instance angle), at a footprint of `footprint` m per pixel: the baked kit's 3D tile
 * (`forestKit.ts`) read at the two nearest octaves, two reads each. Each octave's scale keeps its
 * own offset into the tile, so a cluster does not change as the octaves hand over. Inlined: call
 * it inside a `Fn`.
 */
export function leafTone(p: V3, footprint: F, angle: F): LeafTone {
  const tex = forestTextures();
  const off = treeOffset(angle);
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
  ).mul(FOREST_KIT_READY);
  const at = (k: Node<'float'>) => {
    const cell = pow(float(LEAF_OCTAVE), k).mul(LEAF_CELL);
    const uvw = p
      .div(cell.mul(LEAF_KIT.cells))
      .add(off)
      .add(vec3(0.37, 0.61, 0.23).mul(k));
    const c = texture3D(tex.cluster, uvw).level(int(0));
    const s = texture3D(tex.radial, uvw).level(int(0)).x;
    return {
      tone: c.w.mul(LEAF_TONE_MAX) as F,
      lean: c.xyz.mul(2).sub(1).mul(LEAF_LOOK.lean) as V3,
      s: s as F,
    };
  };
  const a = at(k0);
  const b = at(k0.add(1));
  return {
    tone: mix(float(1), mix(a.tone, b.tone, t), fade) as F,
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
