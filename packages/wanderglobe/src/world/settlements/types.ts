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
  /** Workshops and their yards: smithies, kilns, tanneries, mills (D-043). */
  Crafts: 3,
  /** Quays and warehouses on the water. */
  Waterfront: 4,
  Civic: 5,
} as const;
export type District = (typeof District)[keyof typeof District];
export const DISTRICT_NAMES = [
  'old core',
  'residential, detached',
  'residential, terraced',
  'crafts',
  'waterfront',
  'civic and greens',
] as const;

/** What covers a block's ground between buildings (the urban ground's classes). */
export const Ground = {
  Courtyard: 0,
  Garden: 1,
  Park: 2,
  Square: 3,
  /** A craft or farm yard of beaten earth. */
  Yard: 4,
  /** Stone flags: quays and paved yards. */
  Paving: 5,
  Gravel: 6,
  /** A common green: an arena's field, a fair ground. */
  Green: 7,
  Cemetery: 8,
  /** The crofts and commons of a settlement that grew (P-065): grass, without the parcels' checker. */
  Croft: 9,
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
  /** A workshop: a smithy, a kiln house, a mill house. */
  Workshop: 3,
  Warehouse: 4,
  Civic: 5,
  Landmark: 6,
  Farm: 7,
  Barn: 8,
} as const;
export type BuildingKind = (typeof BuildingKind)[keyof typeof BuildingKind];

/** Extras, as bits. */
/** Extras, as bits: a cistern stands on a flat roof. */
export const Extra = { Chimney: 1, Dormer: 2, Balcony: 4, Cistern: 8, Courtyard: 16 } as const;

/**
 * Landmarks (D-043, WP-2.4d): what stands out in a settlement. Temples and halls stand
 * for a building of the plan; the rest stand alone, drawn from the model kit.
 */
export const LandmarkKind = {
  Temple: 0,
  /** A city's great temple, with a taller tower. */
  GreatTemple: 1,
  /** The hall where a town's council or guilds meet. */
  Hall: 2,
  /** A city's or town's keep on its high ground inside the ring. */
  Keep: 3,
  /** A watchtower on high ground. */
  Tower: 4,
  /** A city's arena: an oval of stands round a green. */
  Arena: 5,
  Monument: 6,
  Well: 7,
  /** Market stalls on a square. */
  Market: 8,
  Windmill: 9,
  /** A bottle kiln in a crafts quarter (its plume is smoke). */
  Kiln: 10,
  /** A treadwheel crane on a quay. */
  Crane: 11,
} as const;
export type LandmarkKind = (typeof LandmarkKind)[keyof typeof LandmarkKind];
export const LANDMARK_NAMES = [
  'temple',
  'great temple',
  'hall',
  'keep',
  'tower',
  'arena',
  'monument',
  'well',
  'market',
  'windmill',
  'kiln',
  'crane',
] as const;

/** Notable places a game layer may read: the works and yards a plan lays out (D-043). */
export const PlaceKind = {
  Mill: 0,
  Forge: 1,
  Kiln: 2,
  Quarry: 3,
  Market: 4,
  Warehouse: 5,
  Port: 6,
  Bridge: 7,
} as const;
export type PlaceKind = (typeof PlaceKind)[keyof typeof PlaceKind];
export const PLACE_NAMES = [
  'mill',
  'forge',
  'kiln',
  'quarry',
  'market',
  'warehouse',
  'port',
  'bridge',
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
  /**
   * The same roads as they are laid and drawn, unsimplified, with half their paving (m), in the
   * same order. A grown plan's street has this line and this width (WP-2.230).
   */
  laid?: { points: number[]; half: number }[];
  /** The id of the pack it is grown with, in place of its style's: its region's or its people's. */
  pack?: string;
  /**
   * The pack its people names for its own (`GivenCulture.pack`), whatever it is built with here:
   * the sign of a realm, for its flags and its guardian (D-1530). Absent for a people of none.
   */
  people?: string;
  /** It stands in a desert, warm or cold: bare ground about its houses, whoever builds them. */
  desert?: 'warm' | 'cold';
  /**
   * Houses of another pack among its own: its id, their share of its houses, and, for a neighboring
   * region's (WP-2.211), the unit direction (east, north) those neighbors live in. Without one they
   * are its own people's, built of what is at hand (WP-2.306).
   */
  guests?: { pack: string; share: number; toward?: [number, number] };
  /**
   * Hardly any wood grows within a day's haul (`treeless.ts`): the share of its ordinary houses that
   * do without (1 none, 0.5 little), and whether the land is warm and dry.
   */
  treeless?: { share: number; warm: boolean };
  /** It stands on piles over the water (P-068). */
  piles?: boolean;
  /** Where the road to a village on piles ends on the shore (m), if it has one. */
  landing?: [number, number];
  /** Bearings (rad, counterclockwise from east) of the tracks that leave it (D-140). */
  ways?: number[];
  /** Rivers with their half-widths (m) and their water's level (m) where it is known, and coasts as polylines. */
  rivers: {
    points: number[];
    halfWidth: number;
    level?: number;
    /** The same at each end (m). */
    levels?: [number, number];
  }[];
  /**
   * Small streams, with their water's level at each end (m) where they have water: streets and
   * plots run over them, but no building stands in one.
   */
  brooks?: { points: number[]; halfWidth: number; levels?: [number, number] }[];
  coasts: Polyline[];
  port: boolean;
  /** What a city is known for, a good no neighboring city shares (`specialties.ts`). */
  specialty?: string;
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
  /** The building that stands for it, or −1 (towers, wells, mills, kilns and cranes stand alone). */
  building: number;
  /** An arena's long axis (rad) and half width (m); its `size` is the half length. */
  angle?: number;
  width?: number;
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
 * A site a caller asks the plan to realize: a mill, forge, kiln, quarry, market or
 * warehouse that some other layer already knows of (a game's quest location, say). The
 * generator only places it; the id is the caller's.
 */
export interface SiteAnchor {
  id: number;
  kind: 'mill' | 'forge' | 'kiln' | 'quarry' | 'market' | 'warehouse';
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

/** A wall tower's shape: round under a conical roof, or square under a pyramid (WP-2.39). */
export const TowerShape = { Round: 0, Square: 1 } as const;
export type TowerShape = (typeof TowerShape)[keyof typeof TowerShape];

/** A stretch of curtain wall from one tower or gate to the next: its center line (local, m). */
export interface WallSection {
  points: number[];
}

export interface WallTower {
  x: number;
  y: number;
  /** The wall's direction there (rad, counterclockwise from east). */
  angle: number;
  /** Radius or half side (m). */
  size: number;
  /** Where a run of wall ends at water or steep ground. */
  end: boolean;
}

export interface WallGate {
  x: number;
  y: number;
  /** The gatehouse's front, across the street through it (rad); the passage runs at right angles. */
  angle: number;
  /** Half its length along the front and half its depth along the street (m). */
  halfLength: number;
  halfDepth: number;
  /** On a road of the graph, or on a radial street. */
  road: boolean;
  /** Its name by its direction from the center ("North Gate", "North Gate II"). */
  name: string;
}

/**
 * A town's wall (WP-2.39, D-173): curtain sections along the ring, just outside the ring
 * street, with towers at its corners and at intervals, a gatehouse where each radial street
 * or road crosses it, and an end tower where it stops at water or steep ground (D-187).
 * Sections, towers and gates keep their order, so a later ruin state can name each.
 */
export interface TownWall {
  sections: WallSection[];
  towers: WallTower[];
  gates: WallGate[];
  /** Curtain height to the wall walk (m) and thickness (m). */
  height: number;
  thickness: number;
  shape: TowerShape;
  /** Curtain length (m), and the ring's length the wall leaves open at water or steep ground. */
  length: number;
  open: number;
  /** Lanes and minor streets the wall cuts (they end at it; D-188). */
  cutLanes: number;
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
  /** Buildings the wall turned away (WP-2.39): they would have stood on it or against it. */
  wallDropped: number;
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
  /** The wall on the ring of a city or a larger town, else null (WP-2.39). */
  wall: TownWall | null;
  /** Kilns that carry plumes of smoke: index into `landmarks`. */
  plumes: number[];
  /**
   * Pads for large structures on sloping ground: level platforms in the
   * edit framework's terms, not yet applied (they wait for the clock's height service).
   */
  pads: Pad[];
  metrics: PlanMetrics;
}
