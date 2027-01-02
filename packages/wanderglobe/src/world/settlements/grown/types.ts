/**
 * The grown settlement's data model (P-065): what the layout generator hands to the building
 * grammar, the renderer, the colliders and a game. Plain data in the settlement's local frame
 * (`frame.ts`: x east, y north, meters; z is the height over the sphere, meters), so a plan
 * crosses a worker boundary as it is.
 *
 * A grown plan is a `SettlementPlan` whose base fields (streets, blocks, buildings, wall) keep
 * their meaning, with `GrownDetail` beside them. Nothing here names a game's rules (Rule 14).
 */
import type { Poly } from '../geom';
import type { RockKind } from '../../geology/rocks';
import type { TownBridge } from './bridges';
import type { Dressing } from './dressing';
import type { RoofMaterial, WallKind } from './stylePack';
import type { PileWork } from '../../structures/piles';
import type { SettlementPlan } from '../types';

// ---- The past (stage 7): what a historian gives, or the engine's own stub ----------------------

/** Why a settlement was founded: the site's own reason, which its first paths start from. */
export type FoundingKind =
  | 'ford'
  | 'harbor'
  | 'cove'
  | 'river bank'
  | 'hilltop'
  | 'open ground'
  | 'crossroads'
  | 'mine'
  | 'shrine'
  | 'mill'
  | 'spring';

export type PastEventKind =
  | 'fire'
  | 'siege'
  | 'sack'
  | 'boom'
  | 'decline'
  | 'abandoned'
  | 'refounded'
  | 'plague'
  | 'flood'
  | 'monument'
  | 'seat'
  | 'road';

export interface PastEvent {
  year: number;
  kind: PastEventKind;
  /** 0..1. */
  weight: number;
  text: string;
}

/** One settlement's past. Years count from any epoch; only differences matter. */
export interface SettlementPast {
  founded: number;
  presentYear: number;
  founding: FoundingKind;
  /** The founding reason in a sentence, true of the site. */
  because: string;
  /** Culture keys: who built it and who lives there today. */
  builders: string;
  people: string;
  /** The building stone (world/geology/rocks.ts); None where the ground gives none. */
  stone: RockKind;
  /** 0..1. */
  wealth: number;
  /** Goods and crafts, by weight, largest first. */
  trades: { good: string; weight: number }[];
  state: 'thriving' | 'declining' | 'ruined';
  /** Step samples, ascending in year; the last is today's. They drive the eras. */
  population: { year: number; people: number }[];
  /** Ascending in year. */
  events: PastEvent[];
}

// ---- The ground a plan reads -------------------------------------------------------------------

/**
 * The drawn ground round a settlement before any settlement's own edits: a regular grid of
 * heights and water, row-major from the south-west corner.
 */
export interface GroundPatch {
  x0: number;
  y0: number;
  /** Grid spacing (m). */
  cell: number;
  nx: number;
  ny: number;
  height: Float32Array;
  /** 1 on the sea, a lake or a river's channel. */
  water: Uint8Array;
  /** The highest water there (m over the mean sea), where a settlement stands in it or is a port. */
  highWater?: number;
  /** The level of the largest lake there (m): any for a port, a broad one for another place. */
  lakeLevel?: number;
}

// ---- Layout ------------------------------------------------------------------------------------

/** What a street is, widest first; the style pack gives widths, grades and surfaces. */
export type StreetRole = 'main' | 'street' | 'lane' | 'alley' | 'path' | 'steps';
export type Surface = 'cobble' | 'dirt' | 'flags' | 'steps' | 'grass' | 'planks';

/** One street, parallel to `SettlementPlan.streets`. */
export interface GrownStreet {
  /** Stable: `<settlement>/street/<n>` in the order of its laying. */
  id: string;
  role: StreetRole;
  name: string;
  /** Why it bears the name, true of the plan. */
  reason: string;
  halfWidth: number;
  surface: Surface;
  /** The era it was laid in. */
  era: number;
  /** Design height at each point of the street (m), after the edits. */
  z: number[];
  /** It runs over a bridge (WP-2.234): its heights are the deck's, and no ground is laid under it. */
  bridge?: true;
}

/** One level of a settlement on a slope: ground made flat for one plot row (an edit, `bench`). */
export interface Bench {
  /** Counterclockwise. */
  ring: Poly;
  /** The height at the mean of the ring's corners (groundOps.ts's `benchHeight` gives it anywhere). */
  z: number;
  /** Slope kept, m per m east and north. */
  tilt: [number, number];
  /** It lies over every other bench, whatever its height: under a house a higher one ran into. */
  over?: true;
}

/** A dry-stone retaining wall: its face line, with the uphill ground on the left. */
export interface RetainingRun {
  points: number[];
  /** Ground above and below at each point (m). */
  top: number[];
  foot: number[];
  /** What crowns it. */
  crown: 'coping' | 'fence' | 'hedge' | 'none';
}

/** A flight of steps: from its foot to its head. */
export interface StairFlight {
  street: number;
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  halfWidth: number;
  risers: number;
}

/** The quarter a building stands in. */
export type QuarterKind =
  'heart' | 'market' | 'craft' | 'harbor' | 'mill' | 'homes' | 'farms' | 'high' | 'suburb';

export interface Quarter {
  kind: QuarterKind;
  name: string;
  outline: Poly;
  era: number;
}

/** The building types the grammar knows; a style pack may leave some out. */
export type HouseType =
  | 'cottage'
  | 'farmhouse'
  | 'barn'
  | 'shed'
  | 'townhouse'
  | 'workshop'
  | 'shop'
  | 'inn'
  | 'smithy'
  | 'mill'
  | 'shrine'
  | 'hall'
  | 'guildhall'
  | 'temple'
  | 'storehouse'
  | 'gatehouse';

/** What a faith looks to, and how its people stand to it: they worship it, ward it off, or shun it
 * (P-077). Plain words: who believes what is the history's to say. */
export const ASPECTS = ['fire', 'ice', 'deep', 'storm', 'stone', 'bloom', 'sand'] as const;
export const STANCES = ['worship', 'ward', 'shun'] as const;
export interface TempleSign {
  aspect: (typeof ASPECTS)[number];
  stance: (typeof STANCES)[number];
}

/** What the past left on a building. */
export type HouseState =
  'sound' | 'new' | 'patched' | 'scorched' | 'burnt' | 'abandoned' | 'ruined';

/**
 * One building, parallel to `SettlementPlan.buildings`. House frame: origin at (x, y) on the
 * ground floor's level; +u along the ridge at `angle` (counterclockwise from east); +v to the
 * left of it; the front, with the main door, is the −v side.
 */
export interface House {
  /** Nobody can walk to its back: it is shut in by its neighbors (`backs.ts`, WP-2.210). */
  shutBack?: true;
  /** Its style pack's id where it is not the settlement's: a neighbor's house by a border (WP-2.211). */
  pack?: string;
  /** What it is made of in place of what its rule would draw, where no wood grows (`stuff.ts`). */
  stuff?: { wall?: WallKind; roof?: RoofMaterial; plaster?: string };
  /** Stable: `<settlement>/building/<n>` in the order of its building. */
  id: string;
  type: HouseType;
  x: number;
  y: number;
  angle: number;
  halfLength: number;
  halfWidth: number;
  /**
   * The gable faces the street: the ridge runs along v, over the front door, instead of along u.
   * The front is still −v, `halfLength` still lies along u (here the frontage, often the shorter
   * of the two) and `halfWidth` along v (here the depth). Absent or false: the ridge along u. The
   * layout sets it where a rule's `ridge` is 'across', whose `length` is then the depth; the
   * grammar reads it.
   */
  gableFront?: boolean;
  /** The ground floor's level (m). */
  floorZ: number;
  /** Room before the front wall, to the street's edge (m); absent, as much as a porch needs. */
  forecourt?: number;
  /** The lowest finished ground against its walls (m): the exposed lower story is floorZ − lowZ. */
  lowZ: number;
  /** Finished ground before the main door (m), set by the layout; absent, the pack's plinth height under the floor. */
  frontZ?: number;
  /** A bell tower stands on it: the guild hall of a large town (WP-2.251). */
  tower?: true;
  /** What its people hold to, in a temple (P-077): a game says it (`CityLayer.setFaith`); absent, a
   * hearth stands in its middle. */
  sign?: TempleSign;
  /** How far the ground beside a house on posts lies over its doorstep, where it matters (m). */
  rise?: number;
  /**
   * How deep its foot goes on under `lowZ` (m): the deck a house on piles stands on is no thicker.
   * Absent, as deep into the ground as every slope needs.
   */
  footing?: number;
  /** The level of the water (m) behind a mill, in which its wheel stands. */
  water?: number;
  /**
   * How fast that water runs along the house toward its +x (m/s), which turns the wheel; absent
   * where it stands still.
   */
  flow?: number;
  /** The side whose ground lies lowest, where an exposed lower story has its door; absent, the back. */
  lowSide?: 'front' | 'back' | 'left' | 'right';
  /** Stories above the ground floor's level, the attic not counted. */
  stories: number;
  /**
   * A wing at right angles, or null: its center in the house frame and half sizes, `halfLength`
   * along its own ridge, which stands at right angles to the main one. It touches the main mass.
   */
  wing: { u: number; v: number; halfLength: number; halfWidth: number } | null;
  /** A seed for the grammar (uint32), so a house is a function of its record. */
  seed: number;
  era: number;
  /** Year built, or rebuilt. */
  built: number;
  state: HouseState;
  /** 0..1. */
  wealth: number;
  /** What is made or sold there ("bread", "iron"), or null. */
  trade: string | null;
  /** Shown to a player ("the Lame Heron"), or null, with the reason. */
  name: string | null;
  reason: string | null;
  quarter: number;
  plot: number;
  /** Party walls: the house touches a neighbor at its −u or +u end. */
  partyLeft: boolean;
  partyRight: boolean;
}

/** A plot: the land of one house, from its frontage back. */
export interface Plot {
  polygon: Poly;
  /** The street-facing edge: [ax, ay, bx, by], street on the right going from a to b. */
  frontage: [number, number, number, number];
  street: number;
  era: number;
  quarter: number;
  use: 'house' | 'garden' | 'orchard' | 'yard' | 'burnt' | 'green' | 'market' | 'quay';
}

/** A freestanding part of the kit, a tree or a hedge: instanced by the renderer. */
export interface Prop {
  /** A kit part's id, or `tree:<species>`, `plant:<kind>`. */
  part: string;
  x: number;
  y: number;
  z: number;
  /** Direction of the part's +x (rad, counterclockwise from east). */
  angle: number;
  /** Length along +x relative to the part's own, and its other sizes. */
  stretch: number;
  scale: number;
  /** Rise over run along +x, for fences and walls on a slope. */
  grade: number;
  /** A hash for tints and wear (uint32). */
  seed: number;
  /** Whether a body collides with it. */
  solid: boolean;
}

// ---- Game data (stage 8) -----------------------------------------------------------------------

export interface Door {
  id: string;
  house: number;
  /** On the threshold's middle, on the ground a body stands on outside. */
  x: number;
  y: number;
  z: number;
  /** Unit direction out of the house. */
  outX: number;
  outY: number;
  /** Clear opening (m). */
  width: number;
  height: number;
  main: boolean;
  /** An interior's id, or null: the door is drawn only. */
  enters: string | null;
}

export interface Shop {
  id: string;
  house: number;
  door: string;
  /** What it is ("baker", "smith", "inn") and what it deals in. */
  type: string;
  goods: string[];
  name: string;
}

export interface Spawn {
  id: string;
  kind: 'arrival' | 'square' | 'inn' | 'gate' | 'market' | 'person';
  x: number;
  y: number;
  z: number;
  /** Facing (rad, counterclockwise from east). */
  facing: number;
}

/** Where someone stands, and which way they look (rad, counterclockwise from east). */
export interface Stand {
  x: number;
  y: number;
  z: number;
  facing: number;
}

/** A settlement's guardian at rest (P-090): the part that stands at its post, looking out along the
 * way in. `gate` is the name of the wall's gate it stands before; null where there is no wall. */
export interface Guardian extends Stand {
  id: string;
  part: string;
  gate: string | null;
}

export type PlaceKind =
  | 'notice board'
  | 'forge'
  | 'stall'
  | 'practice yard'
  | 'gate'
  | 'shrine'
  | 'bar'
  | 'high seat'
  | 'sparring floor'
  | 'racks'
  | 'practice post'
  | 'kitchen'
  /** Who tends the sick in a temple. */
  | 'healer'
  /** The fire in the middle of a village, where people gather in the evening. */
  | 'great fire';

/** Something one comes to (WP-2.207): stood before at (x, y), looking at it. */
export interface Place extends Stand {
  id: string;
  kind: PlaceKind;
  /** Where who keeps it stands, facing those who come; null where nobody does. */
  keeper: Stand | null;
  /** The house it belongs to, or null in the open. */
  house: number | null;
  /** Within the house, behind its open door. */
  inside: boolean;
  /** Its node of the walking net. */
  node: number;
}

/** The walkable network: nodes on streets, squares, stairs and doorsteps, with their links. */
export interface WalkNet {
  /** x, y, z per node. */
  nodes: Float32Array;
  /** node a, node b per link. */
  links: Uint32Array;
  /** Open areas a body may cross freely. */
  areas: { kind: 'square' | 'green' | 'yard' | 'quay'; outline: Poly; z: number }[];
}

/** What a siege left of a stretch of the standing wall: a gap between broken ends, or one
 * closed since, with timber and later with stone. */
export interface WallMark {
  kind: 'breached' | 'patched';
  x: number;
  y: number;
  /** Along the wall (m). */
  length: number;
  year: number;
}

/** Everything a grown settlement has beyond `SettlementPlan`. */
export interface GrownDetail {
  /** The style pack's id. */
  pack: string;
  /** The pack its people names for its own (`SettlementInput.people`); absent for a people of no realm. */
  people?: string;
  past: SettlementPast;
  /** What a city is known for among its neighbors (`specialties.ts`), a good; null elsewhere. */
  specialty: string | null;
  /** The eras it grew in: the year each ended and the people it then had. */
  eras: { year: number; people: number; event: string | null }[];
  /** Where it was founded (local m): the first paths' meeting point. */
  founded: { x: number; y: number };
  streets: GrownStreet[];
  plots: Plot[];
  quarters: Quarter[];
  benches: Bench[];
  walls: RetainingRun[];
  stairs: StairFlight[];
  houses: House[];
  props: Prop[];
  doors: Door[];
  shops: Shop[];
  spawns: Spawn[];
  places: Place[];
  walk: WalkNet;
  /** The ways feet have worn from front doors to their street: x, y per point. */
  trodden?: number[][];
  /** Floors no grass grows through: a line's two ends and the reach about it (m). */
  floors?: [number, number, number, number, number][];
  /** Hearths that smoke: x, y, z of each chimney's mouth. */
  hearths: number[];
  /** Lit lanterns after dark: x, y, z each. */
  lanterns: number[];
  /** What its pasture runs whole up to: boxes x0, y0, x1, y1 (m) each (`commons.ts`). */
  ends?: number[];
  /** The standing wall (`SettlementPlan.wall`) is of timber: a palisade on a bank. */
  palisade?: boolean;
  wallMarks?: WallMark[];
  /** The lines of older walls, taken down since. */
  oldWalls?: { ring: Poly; year: number }[];
  /** The decks a settlement on piles stands on (P-068); none on land. */
  piles?: PileVillage;
  /** Dust, tufts and stones round an earthen settlement's walls (WP-2.210); none in another's. */
  dressing?: Dressing;
  /** A port's harbor (WP-2.201): its wharf, jetties and boats; none where no shore is in reach. */
  harbor?: Harbor;
  /** Its guardians, each a prop of the plan too (P-090); none where the pack names none. */
  guardians?: Guardian[];
  /** The bridges its streets cross water on (WP-2.234); none in a settlement on one bank. */
  bridges?: TownBridge[];
}

/** Decks over the water, with boats that ride its tide. */
export interface PileVillage extends PileWork {
  /** The highest and the lowest water there (m over the mean sea). */
  highWater: number;
  lowWater: number;
  /** The water at which its boats touch the bed (m), where a flat shore falls dry at low tide. */
  rest?: number;
  /** Boats afloat at their landings: they ride the tide (`z` is their height over its level). */
  boats: Prop[];
}

/** A jetty's middle line from the wharf to its end, and half its width (m). */
export interface Jetty {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  halfWidth: number;
}

/** A port's harbor over a sea or a lake. */
export interface Harbor extends PileVillage {
  /** The water at rest (m over the mean sea): 0, or a lake's level. */
  level: number;
  /** The top of the wharf, and of the quay's street behind it (m). */
  top: number;
  /** The middle line of the quay's street. */
  quay: number[];
  /** Where one walks along the wharf, two points to each of its straight pieces. */
  wharf: number[];
  jetties: Jetty[];
}

/** A plan made by the grown generator. */
export interface GrownPlan extends SettlementPlan {
  grown: GrownDetail;
}
