/**
 * The style pack (P-065): everything that makes a settlement look and lie as it does, as data.
 * One generator and one grammar read it; neither may ask for a pack by name. Packs are JSON
 * files in `src/data/settlements/`, checked by `validatePack`.
 */
import type { HouseType, QuarterKind, StreetRole, Surface } from './types';

export type Range = [number, number];

/** A material slot of the kit: what a part's faces are made of, tinted per house. */
export type Slot =
  | 'post'
  | 'board'
  | 'plaster'
  | 'stone'
  | 'thatch'
  | 'ridge'
  | 'shingle'
  | 'turf'
  | 'paint'
  | 'iron'
  | 'pane'
  | 'cloth'
  | 'canvas'
  | 'leaf'
  | 'earth';

/** The room (m) a porch of each kind takes before the front wall, its steps not counted. */
export const PORCH_ROOM = { none: 0, small: 1.45, wide: 2.3 } as const;

/** The room (m) a house of this rule takes before its front wall. */
export const roomBefore = (rule: Pick<HouseRule, 'porch' | 'whole'>): number =>
  rule.whole ? rule.whole.before + 0.6 : PORCH_ROOM[rule.porch];

/** Whether a house of this rule has a room that a body can enter and that is lit from within. */
export const hasRoom = (rule?: Pick<HouseRule, 'interior' | 'whole'>): boolean =>
  rule?.interior !== undefined || rule?.whole !== undefined;

export interface StreetRule {
  halfWidth: number;
  /** Steepest grade (rise over run); steeper stretches become steps. */
  maxGrade: number;
  surface: Surface;
  /** Share of its length cobbled, from the heart outward, at wealth 0 and 1. */
  cobbled: Range;
}

export interface PlotRule {
  /** Along the street, back from it, and from the street's edge to the front wall (m). */
  frontage: Range;
  depth: Range;
  setback: Range;
  /** Between neighbors (m); 0 shares a party wall. */
  gap: Range;
}

/**
 * What a story's walls are made of; mud and mud brick are walls of a `massive` pack, and mats,
 * split bamboo, planks and panels of a `raised` house.
 */
export type WallKind =
  | 'board'
  | 'plaster'
  | 'wattle'
  | 'log'
  | 'stone'
  | 'mud'
  | 'brick'
  | 'mat'
  | 'split'
  | 'plank'
  | 'panel';

/**
 * A house on posts (P-069, WP-2.212): the record's rectangle is its floor, `plinth` m over the
 * ground, with verandas along its edge and one room inside them; the ground under it is open.
 */
export interface RaisedRule {
  /** Depth (m) of the front veranda and of one along a side or the back, and those two's chances. */
  front: Range;
  side: Range;
  sides: number;
  back: number;
  /** Chance that the tall roof is hipped at both ends; else it ends in two gables. */
  hip: number;
  /** A low skirt of roof goes round the whole house and not over its verandas alone. */
  round?: true;
  /** The way up: a steep ladder of poles, or a broad stair with hand rails. */
  way: 'ladder' | 'stair';
  /** The parts of its veranda's rail and posts; no rail, and one looks in from every side. */
  rail?: string;
  post: string;
  /** No walls: a roof over an open floor. */
  open?: true;
  /** Parts kept on the ground under it, how many (by its size), and those on its floor. */
  under: string[];
  many: Range;
  on: string[];
  /** What may stand on the ground before it, beside the way up. */
  yard: string[];
  /** Chance that a part of the ground under it is fenced for beasts. */
  pen: number;
}

/**
 * Rooms round an open court (P-069): the record's rectangle keeps a row of rooms behind, may have
 * rooms along its sides, and is closed by a wall with a gate on the street.
 */
export interface CourtRule {
  /** Chance of a court where the rectangle has room for one. */
  chance: number;
  /** Depth of the rooms behind it and width of those along its sides (m). */
  back: Range;
  side: Range;
  /** How many of its two sides have rooms. */
  sides: Range;
  /** Chance that the side rooms are houses of their own, apart from the one behind. */
  apart: number;
  /** The gate's part, and the props that may stand in the court. */
  gate: string;
  gear: string[];
  /** Chance of a shade before the house's door. */
  shade: number;
  /** Share of the bays on the court that are open rooms between piers. */
  arcade?: number;
  /**
   * Chance, at middling wealth, that one walks in without a door: through an arch or a plain gap;
   * and that a gap is in a low wall. The poor have more of both.
   */
  open?: number;
  low?: number;
}

/** A house the kit holds whole (`composeWhole.ts`): its shell and its room, each one part. */
export interface WholeRule {
  part: string;
  inside: string;
  /** How far its stoop stands out before the front wall (m). */
  before: number;
  /** Whether its own stair goes on down into the ground, so that no steps are laid before it. */
  stair?: boolean;
  /**
   * The room from its middle (half sizes, and its height over the floor, m); where its plan is no
   * rectangle, also |x| · a + |z| · b < c.
   */
  room: { x: number; z: number; top: number; cut?: [number, number, number] };
  /** The opening in the roof over its middle (half sizes, m). */
  open: { x: number; z: number };
  /** It has no walls: the day comes in on every side, and its fire lights the eaves and the stair. */
  airy?: boolean;
}

/** One building type's grammar: masses, roof and the parts that dress it. */
export interface HouseRule {
  /** Footprint (m), ridge along the length. */
  length: Range;
  /** What stands in its place where a lot leaves it no room for its least length. */
  short?: HouseType;
  width: Range;
  stories: Range;
  /** Wall height (m) of the ground floor and of each upper one. */
  ground: number;
  upper: number;
  /** Plinth height above the finished ground on the floor's side (m). */
  plinth: number;
  /** Whether the ridge runs along the street or the gable faces it. */
  ridge: 'along' | 'across' | 'either';
  /** Roof material by wealth: [material, up to this wealth], ascending. */
  roof: [RoofMaterial, number][];
  /** Wall treatments with weights. */
  walls: { part: WallKind; weight: number }[];
  /** Overhang (m) of upper stories over the street. */
  jetty: number;
  /** Chance or count of each feature. */
  wing: number;
  dormers: Range;
  porch: 'none' | 'small' | 'wide';
  leanTo: number;
  /** Length (m) of an open work bay on the street under a lean-to roof; absent, none. */
  workBay?: number;
  chimneys: Range;
  /** Openings in the ridge for the smoke of a hearth without a chimney: how many. */
  vents?: Range;
  /**
   * The part that stands round the main door and breaks low eaves for it; with one, the walls may
   * be lower than a door.
   */
  entry?: string;
  /** Part ids. */
  door: string;
  window: string;
  /** Further parts of this type (a forge's hood, a mill's wheel, a shop's counter). */
  extras: string[];
  /** Wall treatments of the upper stories; absent, the ground floor's own. */
  upperWalls?: { part: WallKind; weight: number }[];
  /** Chance that a free gable end is half-hipped, and that a gable end bows out as a round bay. */
  hip?: number;
  roundBay?: number;
  /** The share of houses of one story whose gables are half-round ends under the same roof. */
  oval?: number;
  /** Share of the free wall bays that have a window, and of the panes that are lit after dark. */
  windows?: number;
  lit?: number;
  /**
   * How long its lit panes burn as the settlement goes to bed: what their least lighting level
   * is multiplied by, 1 (absent) with everyone else to 0 all night.
   */
  late?: number;
  /** The dormer's part; absent, a small gabled one. */
  dormer?: string;
  /** The window of the upper stories; absent, the ground floor's. */
  upperWindow?: string;
  /** An exposed lower story's door: a wall bay that has one, or a door set on a plain bay. */
  lowerDoor?: string;
  /** What a body finds inside; absent, nobody enters. */
  interior?: 'common room' | 'guild hall';
  /** One part of the kit and its room, in place of walls and roofs by the bay. */
  whole?: WholeRule;
  /** It carries a bell tower in a settlement of so many people or more (`composeTower.ts`). */
  tower?: number;
  /** How deep the kitchen behind its bar or its racks is (m); absent, none (`interiorKitchen.ts`). */
  kitchen?: number;
  /**
   * Its room is a longhouse's: boards for lime, open windows, and in place of the fireplace a
   * hearth in the middle of the floor, so many meters long (a guild hall's the least of them).
   */
  longFire?: Range;
  /** Rooms round a court; absent, one block. */
  court?: CourtRule;
  /** Chance that upper stories cover only a part of the ground floor, and the share left open. */
  setback?: { chance: number; share: Range };
  /** Chance that a stair outside leads up to the terrace on the lowest roof. */
  stair?: number;
  /** Chance of a ladder up to each terrace that no stair leads to. */
  ladder?: number;
  /** Domes over rooms one story high: their chance and their widths (m). */
  domes?: { chance: number; size: Range };
  /** Chance that the ends of a roof's poles stand out of its walls. */
  beams?: number;
  /** It stands on posts; every house of such a pack does. */
  raised?: RaisedRule;
}

export type RoofMaterial = 'thatch' | 'shingle' | 'turf' | 'slate' | 'earth' | 'horned';

export interface RoofRule {
  /** Pitch (rad) and the eaves' and gables' overhang (m). */
  pitch: number;
  eaves: number;
  gable: number;
  /** Kit parts: the eave strip, the field, the ridge and the verge; null draws plain planes. */
  parts: { eave: string; field: string; ridge: string; verge: string } | null;
  /** Boards up a free gable's edges, and the ends by which they cross over the ridge. */
  barge?: { board: string; horn: string };
  /** The slot its faces are made of, and its colors where they differ from the slot's palette. */
  slot?: Slot;
  tints?: string[];
  /** Thickness seen at its edges (m). */
  thickness?: number;
  /** Pitch (rad) of the low skirt round a raised house, over its verandas. */
  skirt?: number;
  /** A flat roof to stand on: the parapet's bay and corner parts, and its height (m). */
  terrace?: { parapet: string; corner: string; height: number };
}

/** How the assembled house is bent (`warp.ts`): hand-made, never seamed. */
export interface WarpRule {
  /** Ridge sag as a share of the length, and at most (m). */
  sag: Range;
  sagMax: number;
  /** Lean of the whole house (rad). */
  lean: Range;
  bulge: number;
  wobble: number;
  /**
   * The long walls' bow of a house that nobody enters and that stands free: how far each draws in
   * at the house's ends, as a share of its length, and at most (m).
   */
  bow?: Range;
  /** How much higher the ridge is in its middle, as a share of its length, and at most (m). */
  rise?: Range;
}

/** How lanes run where houses stand wall to wall (WP-2.210); without it, as in the north. */
export interface WebRule {
  /** Ground a row wants on each side of a lane (m). */
  room: number;
  /** Largest turn of a lane (rad per m), and how strongly it sways of itself. */
  bend: number;
  sway: number;
  /** The shortest lane worth opening (m), and what meeting another street is worth against a dead end. */
  least: number;
  join: number;
  /** Short cuts opened, as a share of the north's. */
  links: number;
  /** How far main roads wander within the town (m). */
  wander: number;
  /** How much farther people walk along the streets there are before a lane opens (m). */
  wait: number;
  /** How far out the town is close built (m), by the root of its homes' number. */
  crowd: number;
  /** The walk (m) at which a lane is worth half of one by the market. */
  near: number;
  /** What a meter of a main road weighs as walking: the lower, the more a town strings out. */
  road: number;
}

/**
 * How the villages and hamlets of loose farmsteads lie (WP-2.250): each house stands on ground of
 * its own beside a track, with its small houses round it, and the hall has the highest ground.
 */
export interface FarmsteadRule {
  /** People on a farmstead. */
  household: number;
  /** Open ground between one lot and the next along a track (m). */
  apart: Range;
  /** How far a house may stand turned from the track's line (rad). */
  turn: number;
  /** How much farther people walk along the tracks there are before another opens (m). */
  wait: number;
  /** Small houses round a farmhouse; about half as many round a cottage. */
  sheds: Range;
  /** The lots where the ground has no room for farmsteads: under a cliff, on a spit. */
  close: PlotRule;
}

/** The things of a village's green (WP-2.266), by the kit's parts. */
export interface GreensRule {
  /** The open meeting hall, the small pavilions where who teaches stands, and the slender tower. */
  long: string;
  round: string;
  tower: string;
  /** One each side of the ways in. */
  post: string;
  /** Hung in the crown of the great tree. */
  hung: string;
  /** Plain stones, the greatest first, and the share of greens that have a ring of them for a tree. */
  stones: string[];
  ring: number;
}

/** How a people lights its ways (P-098): lamps close together, or fires. */
export interface NightRule {
  /** The most meters between the lamps of a main street, and of the others. */
  lamps?: { main: number; other: number };
  /** The great fire's ring and its seats, and the basket on a post at each way in. */
  fires?: { ring: string; seat: string; basket: string };
}

/** What guards its villages and towns (P-090): the part that stands for it while it rests. */
export interface GuardianRule {
  part: string;
  /** Half the ground it takes, and its reach over it, a crown's (m). */
  foot: number;
  crown: number;
  /** The most the ground may fall under it (m): about a third of that lies open on the low side. */
  tilt: number;
}

export interface StylePack {
  id: string;
  title: string;
  /** The kit's id (`assets/kits/<id>.kit`), or null: every part is a gray box. */
  kit: string | null;
  /** The kit's files the pack needs beside its first (`assets/kits/<kit>.<name>.kit`). */
  kitFiles?: string[];
  /** The living traditions its kit draws on, what it takes and what it leaves out (P-069). */
  sources?: { drawsOn: string[]; takes: string[]; leavesOut: string[] };
  layout: {
    /** 'organic' streets follow paths and contours; 'grid' lays straight blocks. */
    plan: 'organic' | 'grid';
    streets: Record<StreetRole, StreetRule>;
    /** Cost of climbing against going round, and pull toward the contour (streets.ts). */
    climb: number;
    contour: number;
    /** Spacing between parallel streets at the heart and at the edge (m). */
    spacing: Range;
    /** People per house. */
    household: number;
    /** Plot rules by quarter. */
    plots: Record<QuarterKind, PlotRule>;
    /** What stands on a quarter's plots, with weights. */
    mix: Record<QuarterKind, Partial<Record<HouseType, number>>>;
    /** The plots and what stands on them in a village or a hamlet, where they differ (WP-2.210). */
    loose?: {
      plots?: Partial<Record<QuarterKind, PlotRule>>;
      mix?: Partial<Record<QuarterKind, Partial<Record<HouseType, number>>>>;
    };
    /** Its villages and hamlets are loose farmsteads; absent, they stand close as in the north. */
    farmsteads?: FarmsteadRule;
    web?: WebRule;
    /**
     * Its villages and hamlets lie along the water where there is any: how far a lane follows the
     * shore each way, by the root of the people (m).
     */
    shore?: number;
    /**
     * How far a mill stands from the town's wall (m), and then its lane never runs through the wall;
     * absent, wherever its lot is free.
     */
    millRoom?: number;
    /** The steepest ground its houses stand on, where that is not the usual (rise over run). */
    steep?: number;
    /** In a town the houses round courts fill their lots, and lots keep no gardens behind. */
    solid?: true;
    /** One of each per so many people; the first from the least size named. */
    /** A building per so many people, from a population on and, with `to`, below another. */
    services: {
      type: HouseType;
      trade: string | null;
      per: number;
      from: number;
      to?: number;
    }[];
  };
  levels: {
    /** Highest step between neighboring benches before a second wall (m). */
    step: number;
    /** Least footprint relief that a bench is cut for (m). */
    from: number;
    /** Riser and tread of steps (m). */
    riser: number;
    tread: number;
    /**
     * Its houses stand on posts, which take the slope: no bench is cut, and no ground moved until
     * it lies more than `up` over a house's doorstep or `down` under it (m).
     */
    posts?: { up: number; down: number };
  };
  defenses: {
    /** Least population for a palisade and for a stone wall. */
    palisade: number;
    wall: number;
    /** Of the smaller towns with close lanes (WP-2.210), the share that has a wall all the same. */
    some?: number;
    height: number;
    thickness: number;
    towerSpacing: number;
  };
  houses: Partial<Record<HouseType, HouseRule>>;
  roofs: Partial<Record<RoofMaterial, RoofRule>>;
  warp: WarpRule;
  /**
   * Walls that are one thick mass (P-069): their openings are whole bays with a deep hole, and
   * their outer corners are rounded by this radius (m), which the corner parts fill.
   */
  massive?: { corner: number };
  /**
   * Built for a wet land (WP-2.212): its houses are drawn as rain, moss and mud leave them
   * (`render/world/city/dampMaterial.ts`).
   */
  damp?: true;
  /** Colors (sRGB hex) to draw from per slot; 'stone' is the settlement's own rock. */
  palette: Partial<Record<Slot, string[]>>;
  /**
   * Sets of three strong dyes, the strongest first; a settlement draws one for its painted doors
   * and its cloth, and hangs color in its lanes (`accents.ts`). Absent, the palette is all.
   */
  dyes?: string[][];
  /** A massive pack's: the settlement's own walls and banks take one of these for `plaster`. */
  mud?: string[];
  life: {
    /** Chance per plot or count per 100 m, by what it is; a missing one is never placed. */
    [prop: string]: number;
  };
  /** The trees (`tree:<species>`) of greens, streets and orchards, the first the greatest. */
  plants?: {
    green: string[];
    street: string[];
    orchard: string[];
    /** A dry land's: trees in the courts and by the water alone, and what grows wild. */
    dry?: { court: string[]; water: string[]; wild: [string, string] };
    /** A wet land's (WP-2.229): trees behind the houses and between them, off the roads, so that
     * the roofs show from the way in. */
    wet?: string[];
  };
  /** The light of its lamps (linear rgb) where it is not the warm one. */
  lamp?: [number, number, number];
  /** Lamps in several colors (linear rgb): all that hang in the green's tree and a share of the
   * posts'; and small lights in the crowns of a share of the trees, so many on a full-grown one. */
  festoon?: { colors: [number, number, number][]; posts: number; trees: number; lights: number };
  /** The kit's own parts for things the settlement keeps, by the names `life.ts` uses. */
  props?: Record<string, string>;
  /** What stands on and about its greens (`greens.ts`); absent, a great tree and its benches. */
  greens?: GreensRule;
  guardian?: GuardianRule;
  /** What lights its ways at night beside the lanterns that `life` sets (`night.ts`). */
  night?: NightRule;
  names: {
    /** Inn signs: "the {adjective} {thing}". */
    signs: { adjectives: string[]; things: string[] };
    /** Street words by role. */
    streets: Record<StreetRole, string[]>;
  };
}
