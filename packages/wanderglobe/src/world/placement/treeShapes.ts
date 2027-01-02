/**
 * Which shape a tree has (P-078, WP-2.248c): the grown trees come in several shapes a kind, `young`,
 * `grown`, `broad` and `old`, and every tree of the placement takes one of those the kit holds,
 * from a hash of its place and the lie of the wood. Headless and deterministic, so the picture
 * (`src/render/world/forest/`) and the obstacle records read one choice.
 *
 * The placement keeps its trees as they are: where each stands, its kind and its top. The shape is
 * a byte beside the instance, and `shapeScale` the size at which the shape's own top stands where
 * the older model's stood.
 *
 * - **Inside a stand** most trees are grown, a good part young, in patches of some 40 m, and few
 *   broad; **at its edge and in the open** low, wide crowns stand among them; **old** ones are rare.
 * - A shape is taken the more readily the nearer its own height is to the tree's, so none is blown
 *   up or shrunk far while another would do, and inside a stand the less, the wider its crown grows
 *   over its neighbors'.
 * - **A landmark** is an old or a broad tree.
 */
import * as exact from '../../core/exact';
import { canopyLumpAt, cellHash, hashBits } from '../canopy';
import { TREE_HEIGHT, TREE_KINDS } from './trees';
import type { TreeKind } from './trees';

export const TREE_SHAPES = ['young', 'grown', 'broad', 'old'] as const;
export type TreeShape = (typeof TREE_SHAPES)[number];

/** A shape of a kind, as the kit describes it (m): its top, its widest reach, the trunk's radius. */
export interface GrownShape {
  id: string;
  shape: TreeShape;
  height: number;
  spread: number;
  girth: number;
}

/** The shapes of each kind that has any, in `TREE_SHAPES`' order; the bytes count into the list. */
export type GrownShapes = Partial<Record<TreeKind, readonly GrownShape[]>>;

/** How trees come by their shapes. */
export const SHAPING = {
  /** The shares before fit and room: inside a closed stand, and at its edge or in the open. */
  inside: { young: 0.32, grown: 0.55, broad: 0.08, old: 0.05 },
  open: { young: 0.24, grown: 0.22, broad: 0.47, old: 0.07 },
  /** A landmark's. */
  lone: { young: 0, grown: 0.1, broad: 0.4, old: 0.5 },
  /** Patches of young trees: their size (m) and how many times more or fewer stand there. */
  patch: 40,
  patchGain: 2.2,
  /** The factor between a shape's height and the tree's at which it is taken e^-½ as often. */
  fit: 1.35,
  /** The crown's reach (m) at which a shape inside a stand is taken half as often. */
  room: 8,
} as const;

const SEED_SHAPE = 0x71c9d3;
const SEED_PATCH = 0x2ab5e1;

/** The kit's trees as the placement reads them; an id is `<kind>-<shape>`, others are left out. */
export function grownShapes(
  trees: Iterable<{ id: string; about: { height: number; spread: number; girth: number } }>,
): GrownShapes {
  const out: Partial<Record<TreeKind, GrownShape[]>> = {};
  for (const { id, about } of trees) {
    const cut = id.lastIndexOf('-');
    const kind = `tree-${id.slice(0, cut)}` as TreeKind;
    const shape = id.slice(cut + 1) as TreeShape;
    if (!TREE_KINDS.includes(kind) || !TREE_SHAPES.includes(shape)) continue;
    (out[kind] ??= []).push({
      id,
      shape,
      height: about.height,
      spread: about.spread,
      girth: about.girth,
    });
  }
  for (const list of Object.values(out))
    list.sort((a, b) => TREE_SHAPES.indexOf(a.shape) - TREE_SHAPES.indexOf(b.shape));
  return out;
}

/** The size of a tree in its shape: `scale` is the placement's, of the kind's older model. */
export const shapeScale = (kind: TreeKind, shape: GrownShape, scale: number): number =>
  (scale * TREE_HEIGHT[kind]) / shape.height;

/** Where a tree stands, for its shape. */
export interface ShapeSite {
  /** The sea-level sphere point (m). */
  x: number;
  y: number;
  z: number;
  /** Its scale of the kind's older model. */
  scale: number;
  /** 0 deep in a closed stand, 1 at its edge and in the open. */
  open: number;
  /** A landmark tree. */
  lone?: boolean;
}

/** The choice for a world, for `TreeContext.shape`; `seed` is its `canopySeed`. */
export const treeShaper =
  (shapes: GrownShapes, seed: number) =>
  (kind: TreeKind, at: Readonly<ShapeSite>): number =>
    shapeAt(shapes, kind, at, seed);

/** How far a grown tree's foot and its roots reach from its middle, in radii of its trunk at a chest's height. */
const FOOT = 1.4;

/** How wide a tree of a shape stands on the ground (m from its middle), for `TreeContext.foot`. */
export const treeFoot =
  (shapes: GrownShapes) =>
  (kind: TreeKind, shape: number, scale: number): number => {
    const own = shapes[kind]?.[shape];
    return own ? FOOT * own.girth * shapeScale(kind, own, scale) : 0;
  };

/** The index into `shapes[kind]` of the shape a tree takes; 0 where the kind has none. */
export function shapeAt(
  shapes: GrownShapes,
  kind: TreeKind,
  s: Readonly<ShapeSite>,
  seed: number,
): number {
  const list = shapes[kind];
  if (!list || list.length < 2) return 0;
  const top = s.scale * TREE_HEIGHT[kind];
  const patch = s.lone ? 0 : canopyLumpAt(s.x, s.y, s.z, SHAPING.patch, seed ^ SEED_PATCH);
  let sum = 0;
  const weights = list.map(({ shape, height, spread }) => {
    let w: number = s.lone
      ? SHAPING.lone[shape]
      : SHAPING.inside[shape] + (SHAPING.open[shape] - SHAPING.inside[shape]) * s.open;
    if (shape === 'young') w *= exact.pow(SHAPING.patchGain, 2 * patch);
    const off = exact.log(top / height) / exact.log(SHAPING.fit);
    w *= exact.exp(-0.5 * off * off);
    // Inside a stand, a crown has the room its neighbors leave it.
    const reach = (spread * top) / height / SHAPING.room;
    w *= 1 - (1 - s.open) * (1 - 1 / (1 + reach * reach * reach));
    sum += w;
    return w;
  });
  const h = cellHash(
    Math.round(s.x * 8),
    Math.round(s.y * 8),
    Math.round(s.z * 8),
    seed ^ SEED_SHAPE,
  );
  let left = hashBits(h, 0) * sum;
  for (let i = 0; i < weights.length; i++) {
    left -= weights[i]!;
    if (left < 0) return i;
  }
  return weights.length - 1;
}
