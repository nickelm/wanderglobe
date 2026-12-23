/**
 * Where a hand holds the packs' weapons and tools (P-051): for each prop, how its own axes lie
 * in the grip frame, which of its connected pieces make which part, and how fine each stays.
 * `specs/README.md` tells the frame. Everything here was read off the meshes and checked in the
 * hand on renders.
 */
import type { DyeChannel } from '../../src/game/items';

type Vec3 = [number, number, number];

export interface PropPart {
  id: string;
  slot: string;
  types: string[];
  /** The part's origin in the prop's grip frame: where it is attached (m). */
  origin: Vec3;
  joints?: Record<string, Vec3>;
  shape?: string;
  /** The item's channel for a channel of the texture, where they differ (`RigidMesh.dyes`). */
  dyes?: Partial<Record<DyeChannel, DyeChannel>>;
  /** Triangles to aim for at each level. */
  triangles: readonly [number, number];
}

export interface PropGrip {
  /** The glTF's name in the pack. */
  file: string;
  /** Which of the prop's axes is the grip frame's x, y and z, with its sign: '-z'. */
  axes: readonly [Axis, Axis, Axis];
  scale: number;
  /** Added after turning and scaling, so that the hand's middle is at the origin. */
  move: Vec3;
  parts: PropPart[];
  /**
   * The part a connected piece belongs to, by its triangles and its box in the prop's own axes;
   * null drops it.
   */
  sort?(piece: { triangles: number; min: Vec3; max: Vec3; material: string }): string | null;
}
export type Axis = 'x' | 'y' | 'z' | '-x' | '-y' | '-z';

export const PROP_GRIPS: readonly PropGrip[] = [
  {
    file: 'Sword_Bronze',
    axes: ['-z', 'y', 'x'],
    scale: 1,
    move: [0, 0.016, 0],
    parts: [
      {
        id: 'sword.grip.bronze',
        slot: 'grip',
        types: ['sword', 'dagger'],
        origin: [0, 0, 0],
        joints: { guard: [0, 0.094, 0], pommel: [0, -0.084, 0] },
        triangles: [210, 50],
      },
      {
        id: 'sword.guard.bronze',
        slot: 'guard',
        types: ['sword'],
        origin: [0, 0.094, 0],
        joints: { blade: [0, 0.04, 0] },
        triangles: [190, 60],
      },
      {
        id: 'sword.blade.bronze',
        dyes: { metal: 'primary' },
        slot: 'blade',
        types: ['sword'],
        origin: [0, 0.134, 0],
        triangles: [150, 40],
      },
      {
        id: 'sword.pommel.bronze',
        slot: 'pommel',
        types: ['sword', 'dagger'],
        origin: [0, -0.084, 0],
        triangles: [120, 30],
      },
    ],
    sort: ({ min, max }) => {
      if (max[1] > 0.5) return 'sword.blade.bronze';
      if (max[0] > 0.1) return 'sword.guard.bronze';
      return min[1] < -0.15 ? 'sword.pommel.bronze' : 'sword.grip.bronze';
    },
  },
  {
    file: 'Axe_Bronze',
    axes: ['z', 'y', '-x'],
    scale: 0.8,
    move: [0, 0.155, 0.0],
    parts: [
      {
        id: 'axe.haft.bronze',
        dyes: { primary: 'secondary' },
        slot: 'haft',
        types: ['axe', 'mace'],
        origin: [0, 0, 0],
        joints: { head: [0, 0.45, 0], charm: [0, 0.36, -0.018] },
        triangles: [200, 56],
      },
      {
        id: 'axe.head.bronze',
        dyes: { metal: 'primary' },
        slot: 'head',
        types: ['axe'],
        origin: [0, 0.45, 0],
        triangles: [220, 70],
      },
    ],
    // The haft is the longer of the two along the node's own y.
    sort: ({ min, max }) => (max[1] - min[1] > 0.5 ? 'axe.haft.bronze' : 'axe.head.bronze'),
  },
  {
    file: 'Pickaxe_Bronze',
    axes: ['-z', 'y', 'x'],
    scale: 0.75,
    move: [0, 0.17, 0],
    parts: [
      { id: 'tool.pickaxe', slot: 'whole', types: [], origin: [0, 0, 0], triangles: [400, 140] },
    ],
  },
  {
    file: 'Shield_Wooden',
    axes: ['x', 'y', 'z'],
    scale: 1,
    move: [0, 0, -0.018],
    parts: [
      {
        id: 'shield.face.oaken',
        slot: 'face',
        types: ['shield'],
        origin: [0, 0, 0],
        joints: { boss: [0, 0, 0.112], rim: [0, 0, 0.022] },
        shape: 'round',
        triangles: [360, 100],
      },
      {
        id: 'shield.boss.cross',
        slot: 'boss',
        types: ['shield'],
        origin: [0, 0, 0.112],
        triangles: [220, 60],
      },
      {
        id: 'shield.rim.notched',
        slot: 'rim',
        types: ['shield'],
        origin: [0, 0, 0.022],
        shape: 'round',
        triangles: [220, 90],
      },
    ],
    sort: ({ max, min }) => {
      if (max[0] > 0.3) return 'shield.rim.notched';
      return min[2] > 0.1 ? 'shield.boss.cross' : 'shield.face.oaken';
    },
  },
  {
    file: 'Table_Knife',
    axes: ['y', '-z', '-x'],
    scale: 1,
    move: [0, 0.03, 0],
    parts: [{ id: 'tool.knife', slot: 'whole', types: [], origin: [0, 0, 0], triangles: [60, 30] }],
  },
  {
    file: 'Torch_Metal',
    axes: ['x', 'y', 'z'],
    scale: 0.9,
    move: [0, 0.1, -0.2225],
    parts: [
      { id: 'tool.torch', slot: 'whole', types: [], origin: [0, 0, 0], triangles: [400, 150] },
    ],
    // The wall plate, its knob, its arm and the ring that clasps the torch stay on the wall.
    sort: ({ min, max }) =>
      min[2] < 0.1 || (max[1] < 0.03 && min[1] > -0.03) ? null : 'tool.torch',
  },
  {
    file: 'Bag',
    axes: ['x', 'y', 'z'],
    scale: 0.52,
    move: [0, -0.21, 0.122],
    parts: [
      {
        id: 'pack.base.sack',
        slot: 'base',
        types: ['pack'],
        origin: [0, 0, 0],
        // Strapped under it: there is a knot on top.
        joints: { bedroll: [0, -0.3, 0.085] },
        triangles: [340, 130],
      },
    ],
  },
  {
    file: 'Pouch_Large',
    axes: ['x', 'y', 'z'],
    scale: 0.8,
    move: [0, -0.115, 0.038],
    parts: [
      {
        id: 'pouch.satchel',
        slot: 'pouch',
        types: ['belt'],
        origin: [0, 0, 0],
        triangles: [360, 120],
      },
    ],
  },
  {
    file: 'Book_5',
    axes: ['y', 'z', 'x'],
    scale: 0.95,
    move: [0, 0, 0.105],
    parts: [
      {
        id: 'tome.cover.embossed',
        slot: 'cover',
        types: ['tome'],
        origin: [0, 0, 0],
        joints: { clasp: [0, 0, 0.192] },
        triangles: [96, 40],
      },
    ],
  },
];
