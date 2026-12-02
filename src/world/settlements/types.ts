/**
 * The settlement generator's data model. Everything is
 * plain data in a settlement's local frame (meters east and north of its center, the
 * gnomonic frame of `frame.ts`), so a plan crosses a worker boundary as it is.
 *
 * The generator is part of the world, not the game: it knows cultural regions and
 * terrain, never anything a game adds (the lint rule in eslint.config.js enforces
 * the imports).
 */
import type { Poly } from './geom';

export const Tier = { City: 0, Town: 1, Village: 2, Hamlet: 3, Farmstead: 4 } as const;
export type Tier = (typeof Tier)[keyof typeof Tier];
export const TIER_NAMES = ['city', 'town', 'village', 'hamlet', 'farmstead'] as const;

/**
 * Interim building styles until the history simulation owns cultures (D-046, D-171): no
 * style plans a grid, a downtown of towers or microdistricts (D-068).
 */
export const Style = {
  Western: 0,
  Mediterranean: 1,
  Nordic: 2,
  Arid: 3,
  /** Pastel walls under low hipped roofs, in the tropics. */
  Tropical: 4,
} as const;
export type Style = (typeof Style)[keyof typeof Style];
export const STYLE_NAMES = ['western', 'mediterranean', 'nordic', 'arid', 'tropical'] as const;

/** Street classes, widest first. Paths and stairs carry no vehicles. */
export const StreetKind = {
  Arterial: 0,
  Major: 1,
  Minor: 2,
  Lane: 3,
  Path: 4,
  Stairs: 5,
} as const;
export type StreetKind = (typeof StreetKind)[keyof typeof StreetKind];
export const STREET_NAMES = ['arterial', 'major', 'minor', 'lane', 'path', 'stairs'] as const;
/** Paved half-width (m) by street class. */
export const STREET_HALF_WIDTH: readonly number[] = [7, 6, 4, 3, 1.5, 1.5];

/** Districts: what a block is used for, from its ward (oldCore.ts). */
export const District = {
  /** The wards inside the ring: rows of tall houses round courtyards. */
  OldCore: 0,
  Detached: 1,
  Terraced: 2,
  Industrial: 3,
  Port: 4,
  Civic: 5,
  Utilities: 6,
} as const;
export type District = (typeof District)[keyof typeof District];
export const DISTRICT_NAMES = [
  'old core',
  'residential, detached',
  'residential, terraced',
  'industrial',
  'port',
  'civic and parks',
  'power and utilities',
] as const;

/** What covers a block's ground between buildings (the urban ground's classes). */
export const Ground = {
  Courtyard: 0,
  Garden: 1,
  Park: 2,
  Square: 3,
  Parking: 4,
  Concrete: 5,
  Gravel: 6,
  Sports: 7,
  Cemetery: 8,
} as const;
export type Ground = (typeof Ground)[keyof typeof Ground];

export const Roof = { Gable: 0, Hip: 1, Flat: 2, Shed: 3 } as const;
export type Roof = (typeof Roof)[keyof typeof Roof];

/** Building kinds: what the renderer builds and its ruin states count. */
export const BuildingKind = {
  House: 0,
  Terrace: 1,
  /** Tall houses in rows round a courtyard, in the old core. */
  Perimeter: 2,
  Shed: 3,
  Warehouse: 4,
  Civic: 5,
  Landmark: 6,
  Farm: 7,
  Barn: 8,
} as const;
export type BuildingKind = (typeof BuildingKind)[keyof typeof BuildingKind];

/** Extras, as bits. */
export const Extra = { Chimney: 1, Dormer: 2, Balcony: 4, WaterTank: 8, Courtyard: 16 } as const;

export const LandmarkKind = {
  Church: 0,
  Cathedral: 1,
  TownHall: 2,
  TvTower: 3,
  WaterTower: 4,
  Stadium: 5,
  Monument: 6,
  Smokestack: 7,
  CoolingTower: 8,
  Crane: 9,
  Market: 10,
  Tank: 11,
} as const;
export type LandmarkKind = (typeof LandmarkKind)[keyof typeof LandmarkKind];
export const LANDMARK_NAMES = [
  'church',
  'cathedral',
  'town hall',
  'tv tower',
  'water tower',
  'stadium',
  'monument',
  'smokestack',
  'cooling tower',
  'crane',
  'market',
  'tank',
] as const;

/** Notable places a game layer may read: the works and yards a plan lays out. */
export const PlaceKind = {
  PowerStation: 0,
  Factory: 1,
  Depot: 2,
  Port: 3,
  Bridge: 4,
  Refinery: 5,
  FuelDepot: 6,
} as const;
export type PlaceKind = (typeof PlaceKind)[keyof typeof PlaceKind];
export const PLACE_NAMES = [
  'power station',
  'factory',
  'depot',
  'port',
  'bridge',
  'refinery',
  'fuel depot',
] as const;

/** A polyline in the local frame. */
export interface Polyline {
  points: number[];
}

/** What the generator needs to know about the ground, in the local frame. */
export interface SettlementGround {
  /** Height (m) at local (x, y). */
  height(x: number, y: number): number;
  /** True on the sea, lakes and rivers' channels at local (x, y). */
  water(x: number, y: number): boolean;
}

/** One settlement's input: everything the generator reads (game-agnostic). */
export interface SettlementInput {
  /** Stable key for its random streams, e.g. "s-123". */
  key: string;
  name: string;
  /** Unit direction of the center. */
  center: [number, number, number];
  population: number;
  tier: Tier;
  style: Style;
  /** Naming flavor of its cultural region (worldgen/names). */
  flavor: number;
  /** Built-up radius (m) at URBAN_VERTICES bearings counterclockwise from east. */
  outline: Float32Array | number[];
  /** Regional roads through it, with their class (0 main road, 1 local road). */
  arterials: { points: number[]; roadClass: number }[];
  /** Bearings (rad, counterclockwise from east) of the tracks that leave it (D-140). */
  ways?: number[];
  /** Rivers with their half-widths (m), and coasts as polylines. */
  rivers: { points: number[]; halfWidth: number }[];
  coasts: Polyline[];
  port: boolean;
  /** Sites to realize as specific complexes; none by default. */
  anchors?: SiteAnchor[];
  ground: SettlementGround;
}

export interface Street {
  kind: StreetKind;
  points: number[];
  /** Grade (rise over run) of its steepest piece. */
  grade: number;
}

export interface Block {
  polygon: Poly;
  district: District;
  ground: Ground;
  area: number;
  /** Mean building height (m) over its buildings, for the far prism. */
  height: number;
  /** Steepest slope under it. */
  slope: number;
}

export interface Parcel {
  polygon: Poly;
  block: number;
  /** The street-facing edge: [ax, ay, bx, by]. */
  frontage: [number, number, number, number];
}

export interface Building {
  kind: BuildingKind;
  /** Center, the angle of its length axis (rad, counterclockwise from east), half sizes. */
  x: number;
  y: number;
  angle: number;
  halfLength: number;
  halfWidth: number;
  /** Wall height (m) above the highest ground under it. */
  height: number;
  floors: number;
  roof: Roof;
  /** Roof rise (m) above the walls. */
  roofHeight: number;
  /** Wall and roof colors (sRGB hex). */
  wall: number;
  roofColor: number;
  extras: number;
  parcel: number;
  block: number;
  /** The landmark it is, or −1. */
  landmark: number;
}

export interface Landmark {
  kind: LandmarkKind;
  x: number;
  y: number;
  /** Footprint radius or half-size (m) and height (m). */
  size: number;
  height: number;
  name: string;
  /** The building that stands for it, or −1 (towers, stacks and cranes stand alone). */
  building: number;
}

export interface CandidatePlace {
  kind: PlaceKind;
  x: number;
  y: number;
  /** Footprint polygon in the local frame. */
  footprint: Poly;
  name: string;
  /** The caller's site this place realizes (`SiteAnchor.id`), if any. */
  anchor?: number;
  /** The buildings that make it up (ruin states apply to these). */
  buildings?: number[];
}

/**
 * A site a caller asks the plan to realize: a works, power station, refinery,
 * depot or fuel depot that some other layer already knows of (a game's quest
 * location, say). The generator only places it; the id is the caller's.
 */
export interface SiteAnchor {
  id: number;
  kind: 'works' | 'power' | 'refinery' | 'depot' | 'fuel-depot';
  name: string;
}

/** A level platform under a large structure: an oriented box and its height (m). */
export interface Pad {
  x: number;
  y: number;
  angle: number;
  halfLength: number;
  halfWidth: number;
  height: number;
  building: number;
}

/** Counts and measures the checks read. */
export interface PlanMetrics {
  /** Street length by class (m). */
  streetLength: number[];
  /** Minor streets' and lanes' length on slopes above 10% (as laid out, before the grade check turns steep ones into paths), and the part within 30° of the contour. */
  slopedMinor: number;
  slopedMinorAlong: number;
  /** Vehicle street pieces steeper than the grade limit (should be 0). */
  steepVehicle: number;
  /** Buildings with a corner outside their parcel (should be 0). */
  outsideParcel: number;
  /** Parcels without frontage (should be 0). */
  noFrontage: number;
  /** Buildings or streets over water (should be 0). */
  inWater: number;
  /** Blocks dropped as degenerate. */
  droppedBlocks: number;
  /**
   * How much the streets (majors, minors and lanes) keep to two directions at right
   * angles: per 250 m tile the length-weighted sum of exp(4iθ) over their pieces, its
   * magnitude summed over the tiles and divided by the length; 1 for a grid, however it
   * curves across the town, lower for streets that run every way (D-068).
   */
  gridOrder: number;
  ms: number;
}

export interface SettlementPlan {
  key: string;
  name: string;
  tier: Tier;
  style: Style;
  center: [number, number, number];
  /** The ring's radius (m), 0 without a ring (villages and hamlets). */
  coreRadius: number;
  streets: Street[];
  blocks: Block[];
  parcels: Parcel[];
  buildings: Building[];
  landmarks: Landmark[];
  places: CandidatePlace[];
  /** Industrial stacks and cooling towers that carry plumes: index into `landmarks`. */
  plumes: number[];
  /**
   * Pads for large structures on sloping ground: level platforms in the
   * edit framework's terms, not yet applied (they wait for the clock's height service).
   */
  pads: Pad[];
  metrics: PlanMetrics;
}
