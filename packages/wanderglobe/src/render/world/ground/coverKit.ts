/**
 * What a `GroundCoverLayer` draws, as data (WP-2.231a): the kinds and their models, how far and how
 * each is drawn, and the rules that place them. The open land's cover and the forest's floor are
 * two kits of one layer; another (a river's banks) needs its kinds, its rules and a kit here.
 */
import type { WorldSeed } from '../../../core/rng';
import type { Vec3d } from '../../../core/vec3d';
import {
  FLOOR_HEIGHT,
  FLOOR_KINDS,
  FLOOR_ROCKS,
  FLOOR_SOLIDS,
  floorSeed,
} from '../../../world/forestFloor';
import type { FloorKind } from '../../../world/forestFloor';
import {
  COVER_HEIGHT,
  COVER_KINDS,
  coverSeed,
  ROCK_KINDS,
  SOLID_KINDS,
} from '../../../world/groundCover';
import type { CoverItem, CoverKind } from '../../../world/groundCover';
import { coverPlanter } from '../../../world/placement/cover';
import type {
  CoverCell,
  CoverContext,
  CoverPart,
  PlacedCover,
} from '../../../world/placement/cover';
import { floorPlanter } from '../../../world/placement/floor';
import type { CoverGround } from '../../../world/placement/ground';
import { TrunkSites } from '../../../world/placement/trunkSites';
import { BUSH_LOOK, UPRIGHT } from './coverPaint';

/** Every kind a kit may draw. */
export type ItemKind = CoverKind | FloorKind;

/** Takes an item of any kit (`CoverPut`). */
export type ItemPut = (
  it: CoverItem<ItemKind>,
  p: Readonly<Vec3d>,
  h: number,
  cell: CoverCell,
) => void;

export interface CoverKit {
  /** Its name to the build budget: the lease its placing runs under. */
  lease: string;
  kinds: readonly ItemKind[];
  /** Each kind's height at scale 1 (m). */
  height: Readonly<Partial<Record<ItemKind, number>>>;
  /** Each kind's range (m): full size to 70% of it, gone at it. */
  range: Readonly<Partial<Record<ItemKind, number>>>;
  /** How far each plant bends in the wind (1: a grass tuft). */
  stiffness: Readonly<Partial<Record<ItemKind, number>>>;
  rocks: ReadonlySet<string>;
  /** Neither rock nor plant: wood and mushrooms. */
  solids: ReadonlySet<string>;
  /** Bushes and saplings, lit as clumps of leaves, and how much larger than placed they draw. */
  bushes: ReadonlySet<string>;
  bushScale: number;
  /** Logs, whose axis runs along the model's x. */
  logs: ReadonlySet<string>;
  /** A simpler model past a distance (m), standing for the kind's items from there on. */
  far: Readonly<Partial<Record<ItemKind, { model: string; from: number }>>>;
  /** How far moss covers its rock and wood where it is wet (0..1; 0 the open land's few patches). */
  moss: number;
  /** Kinds whose moss lies on top alone. */
  mossTop?: ReadonlySet<string>;
  /** How far its plants' lighting normal leans to the ground's (D-352). */
  upright: number;
  /** How far beyond its chunk a thing may lie (m), for what a new line or plan drops; none: a crown. */
  reach?: number;
  /** Whether the layer looks for what is near by runs of items: for thousands of small ones a chunk. */
  runs: boolean;
  /** The most rooted items drawn with their ground's color at once. */
  rootCap: number;
  seed(worldSeed: WorldSeed): number;
  /** Places a chunk's items: its rules' planter with what they need of the world. */
  planter(
    seed: WorldSeed,
    radius: number,
  ): (
    at: CoverGround,
    part: CoverPart,
    seed: number,
    ctx: CoverContext,
    put: ItemPut,
  ) => Generator<void, PlacedCover, void>;
}

/** Each kind's range (m): full size to 70% of it, gone at it; nothing above it either. */
export const COVER_RANGE: Readonly<Record<CoverKind, number>> = {
  'cover-tuft': 150,
  'cover-tuft-dry': 150,
  'cover-flowers-cream': 140,
  'cover-flowers-yellow': 140,
  'cover-flowers-violet': 140,
  'cover-pebbles': 120,
  'cover-tussock': 220,
  'cover-reeds': 260,
  'cover-bush': 450,
  'cover-bush-dry': 450,
  'cover-boulder-small': 300,
  'cover-boulder': 650,
  'cover-boulder-lichen': 650,
  'cover-slab': 480,
  'cover-boulder-large': 800,
  // The understory (WP-2.54b).
  'cover-fern': 120,
  'cover-fern-tall': 160,
  'cover-stump': 250,
  'cover-log-3': 300,
  'cover-log-6': 350,
  'cover-mushrooms-brown': 45,
  'cover-mushrooms-red': 45,
  'cover-stone': 60,
};

const BUSHES: ReadonlySet<string> = new Set(['cover-bush', 'cover-bush-dry']);

/** The open land's cover, with the understory at the forest's edge (WP-2.4 to WP-2.109). */
export const GROUND_KIT: CoverKit = {
  lease: 'cover',
  kinds: COVER_KINDS,
  height: COVER_HEIGHT,
  range: COVER_RANGE,
  stiffness: {
    'cover-tuft': 1,
    'cover-tuft-dry': 1,
    'cover-flowers-cream': 0.9,
    'cover-flowers-yellow': 0.9,
    'cover-flowers-violet': 0.9,
    'cover-tussock': 0.8,
    'cover-reeds': 1.1,
    'cover-bush': 0.2,
    'cover-bush-dry': 0.2,
    'cover-fern': 0.5,
    'cover-fern-tall': 0.45,
  },
  rocks: ROCK_KINDS,
  solids: SOLID_KINDS,
  bushes: BUSHES,
  bushScale: BUSH_LOOK.scale,
  logs: new Set(['cover-log-3', 'cover-log-6']),
  far: {},
  moss: 0,
  upright: UPRIGHT,
  runs: false,
  rootCap: 32768,
  seed: coverSeed,
  planter: () => coverPlanter,
};

/**
 * Each kind's range on the forest's floor (m). What a walker would see arrive is whole at 60 m; the
 * great pieces reach further, since they are what a walker steers by.
 */
export const FLOOR_RANGE: Readonly<Record<FloorKind, number>> = {
  'floor-fern': 95,
  'floor-moss': 90,
  'floor-branch': 90,
  'floor-cones': 45,
  'floor-log': 140,
  'floor-boulder': 170,
  'floor-boulder-tall': 200,
  'floor-boulder-low': 130,
  'floor-erratic': 320,
  'floor-stump': 120,
  'floor-giant-fir': 280,
  'floor-giant-broad': 280,
  'floor-nurse': 180,
  'floor-snag': 280,
  'floor-sapling-fir': 130,
  'floor-sapling-leaf': 130,
  'floor-bush': 150,
  'cover-mushrooms-brown': 40,
  'cover-mushrooms-red': 40,
};

/** The forest's floor (WP-2.231a). */
export const FLOOR_KIT: CoverKit = {
  lease: 'floor',
  kinds: FLOOR_KINDS,
  height: FLOOR_HEIGHT,
  range: FLOOR_RANGE,
  stiffness: {
    'floor-fern': 0.35,
    'floor-sapling-fir': 0.1,
    'floor-sapling-leaf': 0.2,
    'floor-bush': 0.15,
  },
  rocks: FLOOR_ROCKS,
  solids: FLOOR_SOLIDS,
  bushes: new Set(['floor-bush', 'floor-sapling-fir', 'floor-sapling-leaf']),
  bushScale: 1,
  logs: new Set([
    'floor-log',
    'floor-branch',
    'floor-cones',
    'floor-nurse',
    'floor-giant-fir',
    'floor-giant-broad',
  ]),
  far: {
    'floor-fern': { model: 'floor-fern-far', from: 22 },
    'floor-bush': { model: 'floor-bush-far', from: 22 },
  },
  moss: 1,
  mossTop: new Set(['floor-giant-fir', 'floor-giant-broad']),
  // The light under a canopy comes from all over: a fern's shaded leaflets are not black.
  upright: 0.7,
  runs: true,
  // A fallen giant's litter lies out to 25 m from its middle, and clearings have a width.
  reach: 34,
  rootCap: 8192,
  seed: floorSeed,
  planter: (worldSeed, radius) => {
    const trunks = new TrunkSites(worldSeed, radius);
    return (at, part, seed, ctx, put) => floorPlanter(at, part, seed, { ...ctx, trunks }, put);
  },
};
