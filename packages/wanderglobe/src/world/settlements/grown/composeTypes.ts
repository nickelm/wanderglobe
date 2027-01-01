/**
 * A composed house (P-065, stage 4): what the building grammar makes of a `House` record. The
 * renderer, the colliders, the doors and the tools all read this one record.
 *
 * The build frame is right-handed, in meters: x along the house frame's +u, y up from the ground
 * floor, z toward the front (the house frame's −v). A front wall seen from outside therefore runs
 * left to right along +x, as in the kit's part frame. In the plan, with (a) the house's angle:
 * px = x + cos a · X + sin a · Z, py = y + sin a · X − cos a · Z, height = floorZ + Y.
 *
 * Shell parts and faces stand straight here; `composeMesh.ts` bends them by `warp`. Anchors and
 * doors are given bent already.
 */
import type { House, HouseState, HouseType } from './types';
import type { PartClass } from './kitManifest';
import type { RoofSlab } from './roofs';
import type { RoofMaterial, Slot } from './stylePack';
import type { Quat, V3, WarpParams } from './warp';

export type { Quat, V3 } from './warp';

/** The slots by number, as `HouseMesh.slot` and a kit's meshes count them. */
export const SLOTS = [
  'post',
  'board',
  'plaster',
  'stone',
  'thatch',
  'ridge',
  'shingle',
  'turf',
  'paint',
  'iron',
  'pane',
  'cloth',
  'canvas',
  'leaf',
  'earth',
] as const satisfies readonly Slot[];

export type Tints = Partial<Record<Slot, string>>;

/** How far a house's hidden stone foot goes on into the ground under its lowest corner (m). */
export const SKIRT = 1.6;
/** The same for one house: on a deck its foot ends within the planks (`House.footing`). */
export const skirtOf = (house: Pick<House, 'footing'>): number => house.footing ?? SKIRT;

/** Which levels of detail a piece is drawn at: bit n for LOD n. */
export const NEAR = 1;
export const BOTH = 3;
/** The plain far shell (LOD 2), which code writes instead of parts. */
export const FAR = 4;

/** One kit part in the straight house. */
export interface PartPlacement {
  /** The kit's part id, or the id asked for when the kit does not hold it (then a box). */
  part: string;
  cls: PartClass;
  at: V3;
  turn: Quat;
  /** Sizes relative to the part's own, along its axes; x may be negative on a shell part (mirrored). */
  scale: V3;
  /** A hash for tints and wear (uint32). */
  seed: number;
  /** Colors that replace the house's own on this part. */
  tint?: Tints;
  lods: number;
  /** Indices into `HouseBuild.clips`: the part is cut by each. */
  clip?: number[];
  /** A massive wall under a row of roof poles: the width of the bay they are laid out in (m). */
  poles?: number;
  /** In a room: its panes are flames and embers. */
  glow?: true;
  /** The point of a rigid part that stays on the bent wall or roof, in its own scaled frame. */
  about?: V3;
  /** It turns about its own z (rad/s, counterclockwise seen from its front): a mill's wheel. */
  spin?: number;
}

/** A half space that is kept: n · p ≤ d in the straight build frame. */
export interface Clip {
  n: V3;
  d: number;
}

/** One slope of a roof as it was laid, straight: its wall line, and how the covering lies on it. */
export interface RoofPlane {
  /** A point on the wall line, the direction along it and the level one out of the house. */
  o: V3;
  along: V3;
  out: V3;
  /** (rad) */
  pitch: number;
  /** The covering's extent along `along`, below the wall line and up the slope from it (m). */
  from: number;
  to: number;
  drop: number;
  length: number;
  /** How far the covering's top stands out of the plane (m). */
  top: number;
  /** The cuts it is laid with: indices into `HouseBuild.clips`. */
  clip: number[];
}

/** A flat convex face the kit cannot give, counterclockwise seen from its front. */
export interface Face {
  /** xyz per corner. */
  points: number[];
  slot: Slot;
  tint?: string;
  /** Longest edge between cuts, so that it bends with the house (m); 0 leaves it whole. */
  cut: number;
  lods: number;
  clip?: number[];
  /** Drawn from its back as well. */
  both?: boolean;
  /** Light on it relative to open air (baked). */
  shade?: number;
  /** A normal per corner, where neighbors are to look like one round surface. */
  normals?: number[];
}

/** A plain box built in code: beams, furniture, shafts. */
export interface BoxPiece {
  what: string;
  /** Its center and half sizes. */
  at: V3;
  half: V3;
  turn: Quat;
  slot: Slot;
  tint?: string;
  lods: number;
  shade?: number;
  /** Rounded edges are drawn as a chamfer of this size (m). */
  chamfer?: number;
}

/** A door's opening in the bent house. */
export interface DoorAnchor {
  /** The middle of the threshold on the outer wall face, at the floor inside it. */
  at: V3;
  /** Unit direction out of the house (level). */
  out: V3;
  width: number;
  height: number;
  main: boolean;
  /** Finished ground before it, relative to the ground floor (m). */
  ground: number;
  /** A body can go through. */
  open: boolean;
  /** Its placement in `HouseBuild.parts`. */
  part: number;
}

export interface SignAnchor {
  at: V3;
  out: V3;
}

/** A box of the house's masses, straight: walls between `y0` and `y1`, its roof over it. */
export interface MassBox {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  y0: number;
  y1: number;
  /** The ridge's direction and height; equal to y1 under a flat roof or none. */
  ridge: 'x' | 'z';
  top: number;
  /** What most of its walls are made of. */
  wall: Slot;
  /** Its walls are mud brick, plastered once if ever. */
  brick?: true;
}

/** What a body finds inside an enterable house. */
export interface Interior {
  /** Faces and furniture, drawn only near the door or inside. */
  faces: Face[];
  boxes: BoxPiece[];
  /** Kit parts that stand in it: racks, a great chair, practice posts. */
  parts: PartPlacement[];
  /** Warm lights: hearth, candles, lanterns (bent). */
  lights: { at: V3; kind: 'hearth' | 'lamp'; strength: number }[];
  /**
   * Fires in the open floor (bent), where the hearth is no fireplace at an end wall: the middle of
   * the bed, the unit direction it is long in, how many burn on it and how far apart (m).
   */
  fire?: { at: V3; along: V3; count: number; apart: number };
  /** Its windows are hide stretched over bars, with no leading. */
  unglazed?: true;
  /** The rooms' boxes, for indoor light and dry air: min, max in the straight frame. */
  rooms: { min: V3; max: V3 }[];
  /** The kit built it whole: what is inside is marked in the part itself. */
  whole?: true;
  /** An opening in the roof over the room's middle (half sizes, m): sky and rain come in by it. */
  open?: { x: number; z: number };
  /** It has no walls. */
  airy?: true;
  /** The room's walls where its box has none: |x| · a + |z| · b < c. */
  cut?: [number, number, number];
  /** The color of its light (linear), where it is not a flame's. */
  tint?: V3;
  /** What a body meets inside, in the straight frame (y is up). */
  solids: HouseSolid[];
  /** Places to stand or sit, for a game: before the bar, at a table, by the hearth, upstairs. */
  spots: InteriorSpot[];
}

/** A place to stand or sit in a room, named by what is there. */
export interface InteriorSpot {
  what:
    | 'bar'
    | 'keeper'
    | 'seat'
    | 'hearth'
    | 'landing'
    | 'entry'
    /** The great chair on the dais, and the floor before the dais. */
    | 'high seat'
    | 'dais'
    /** The middle of the sparring floor, and the place beside the racks that looks on to it. */
    | 'sparring floor'
    | 'racks'
    | 'practice post'
    | 'notice board'
    /** Beside the beds of a temple. */
    | 'healer'
    /** In the kitchen, between the table and the fire: the cook's place. */
    | 'cook';
  at: V3;
  facing: V3;
}

/** A collision box in the build frame: `solid.ts`'s terms, before it stands on the planet. */
export interface HouseSolid {
  what: string;
  cls: 'step' | 'block' | 'floor';
  /** Its middle in x and z, half sizes there, base and top over the floor (m). */
  x: number;
  z: number;
  halfX: number;
  halfZ: number;
  base: number;
  top: number;
  /** Turned about its own middle, as a part's `ry` turns it (rad); absent, square to the house. */
  turn?: number;
}

/** A place at a house's front: the smith's by the anvil, and the customer's before it. */
export interface HouseStand {
  what: 'forge' | 'forge front';
  at: V3;
  facing: V3;
}

/** An open room in a block's wall (build frame, m): what its solid must leave free. */
export interface HouseNiche {
  /** The block, by `masses`; the side it opens to; from where to where along it (x or z). */
  mass: number;
  side: 'front' | 'back' | 'left' | 'right';
  from: number;
  to: number;
  deep: number;
  /** The height of its head over the floor. */
  head: number;
}

/** Where a body steps on to an outside stair, its landing, and a place on the terrace beside it. */
export interface HouseStair {
  foot: V3;
  landing: V3;
  terrace: V3;
}

/** A bell tower that rises out of a hall's roof (build frame, m): its middle, its half width, and
 * where its foot, its eaves and its top lie over the ground floor. */
export interface HouseTower {
  x: number;
  z: number;
  half: number;
  foot: number;
  eaves: number;
  top: number;
}

export interface HouseBuild {
  type: HouseType;
  state: HouseState;
  seed: number;
  /** The roof's material, or null where none is left. */
  roof: RoofMaterial | null;
  parts: PartPlacement[];
  faces: Face[];
  boxes: BoxPiece[];
  clips: Clip[];
  /** The slopes of its roofs, for `roofs.ts`. */
  roofs: RoofPlane[];
  /** Those of a house the kit holds whole, as the kit gives them. */
  slabs?: RoofSlab[];
  warp: WarpParams;
  /** The house's color per slot (sRGB hex). */
  colors: Record<Slot, string>;
  doors: DoorAnchor[];
  /** Chimney mouths that smoke, lanterns, and a sign's bracket (bent). */
  smokes: V3[];
  lamps: V3[];
  signs: SignAnchor[];
  /** The walls' outlines at the ground floor, counterclockwise, in the house frame (u, v). */
  footprint: number[][];
  masses: MassBox[];
  /** What stands before or beside the walls as a body meets it: porches, steps, posts, lean-tos. */
  outside: HouseSolid[];
  /** What masonry stands under: the record's rectangle less a lean-to (build frame). */
  base: { x0: number; x1: number; z0: number; z1: number; top?: number };
  /** The open ground of a house with a court, its side rooms not taken off (build frame, m). */
  court?: { x0: number; x1: number; z0: number; z1: number; floor: number };
  /** The stair outside up to the terrace on a roof. */
  stair?: HouseStair;
  /** The ladders to its terraces, from the ground or from a lower one. */
  ladders?: HouseStair[];
  /** Fallen: its walls are what `outside` holds, and its blocks stop nobody. */
  fallen?: true;
  /** Open rooms in the blocks' walls. */
  niches?: HouseNiche[];
  /** On posts: the underside of its floor (m, under 0), and whether it has no walls. */
  raised?: { under: number; open: boolean };
  /** Its bell tower (`composeTower.ts`). */
  tower?: HouseTower;
  /** Whether its front is open under a lean-to, for the street to look into. */
  bay: boolean;
  /** Places outside where someone stands at work, in the straight frame. */
  stands: HouseStand[];
  /** Soot on it: none at `from`, full at `to` (build-frame x), and a share over all of it. */
  soot: { from: number; to: number; amount: number; all: number } | null;
  /** Under the ground floor to the lowest ground (m, ≥ 0). */
  drop: number;
  /** Share of its panes lit after dark. */
  lit: number;
  /** The rule's `late`, 1 where it has none. */
  late: number;
  interior: Interior | null;
}
