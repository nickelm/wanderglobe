/**
 * The kit's manifest (P-065): what the generator, the grammar and the colliders know of a kit's
 * parts without opening its files. `tools/settlementKit/build.py` writes it to
 * `src/data/settlements/<kit>.kit.json` with them, and a test holds the two together.
 *
 * The part frame, in meters: +x along the wall (left to right seen from outside), +y up, +z
 * outward. A wall-like part has its origin at the bottom center of its outer face; a roof strip
 * at the middle of its lower edge, lying flat in x and −z (v runs up the slope, toward −z) with
 * +y out of the roof; a door or window at the bottom center of its opening on the wall's face; a
 * chimney where it meets the ridge; a freestanding part at the middle of its foot. GLB nodes are
 * named `<id>_lod0` to `_lod2`; materials `mn_<slot>` name the slots of `stylePack.ts`.
 */
import type { Slot } from './stylePack';

export type PartClass =
  /** Bent and merged with its house: walls, plinths, roofs, dormers, porches. */
  | 'shell'
  /** Rigid, placed on a bent house: doors, windows, chimneys, signs, lanterns. */
  | 'detail'
  /** Freestanding: fences, wells, stalls, carts, town walls, steps. */
  | 'prop';

/** A collision box in the part frame: center, half sizes, and how a body meets it. */
export interface PartSolid {
  at: [number, number, number];
  half: [number, number, number];
  kind: 'block' | 'step' | 'floor';
  /** Turned about +y at its middle (rad). */
  turn?: number;
}

/** A slab of a part's roof in its own frame, as `RoofSlab` of `roofs.ts`. */
export interface PartRoof {
  at: [number, number, number];
  down: [number, number];
  half: [number, number];
  fall: number;
  thick: number;
}

export interface KitPartInfo {
  class: PartClass;
  /** The file it is in, where that is not the kit's first. */
  file?: string;
  /** Nominal size (m): what the grammar lays it out by, joints flush. */
  size: [number, number, number];
  /** True bounds of LOD 0 (m), trim and overhang included. */
  min: [number, number, number];
  max: [number, number, number];
  /** Triangles by LOD; 0 where the part is dropped. */
  triangles: [number, number, number];
  slots: Slot[];
  /** Named points: `lamp`, `smoke`, `sign`, `door`. */
  anchors: Record<string, [number, number, number]>;
  /** Clear opening of a door or window: width, height (m). */
  opening?: [number, number];
  solids?: PartSolid[];
  /** Of a house held whole: its roofs as what meets them. */
  roofs?: PartRoof[];
  /** The leaves it bears, which the forest's renderer draws: x, y, z, radius and half height each (m). */
  masses?: [number, number, number, number, number][];
}

export interface KitManifest {
  kit: string;
  /** Blender's version, and the files the kit is in with their SHA-256, so a stale pair is caught. */
  blender: string;
  files: Record<string, string>;
  /** The wall grid (m). */
  bay: number;
  parts: Record<string, KitPartInfo>;
}
