/**
 * The history record: what a run of the historian leaves behind. Plain data, so it survives
 * structured cloning, and the same for the same snapshot and seed, byte for byte.
 *
 * Years count from the sundering of the god (year 0). Entities are numbered per kind and refer to
 * each other by those numbers; a reference that may be of any kind is an `EntityRef`. Sentences
 * hold references in braces, "{realm/3} took {settlement/12}", which `chronicle/prose.ts` turns
 * into the names of the time and the viewer into links.
 *
 * What someone did is an **event**. Every event says who, where and when; it lists its causes,
 * each an earlier event or a fact of the land; and it lists what it changed. Nothing else in the
 * record changes without one.
 */
import type { Language, Lexicon, Name, NameId } from '../../naming/types';
import type { PlaceKind } from '../snapshot/format';

export const RECORD_FORMAT = 'nornir-history';
export const RECORD_VERSION = 8;

export type EntityKind =
  | 'region'
  | 'settlement'
  | 'culture'
  | 'faith'
  | 'shard'
  | 'realm'
  | 'dynasty'
  | 'person'
  | 'war'
  | 'treaty'
  | 'event'
  | 'trace'
  | 'faction'
  | 'tribe'
  | 'deed'
  | 'feature'
  | 'cave'
  | 'work'
  | 'treasure';
export type EntityRef = `${EntityKind}/${number}`;

export type EventKind =
  // the world and the land
  | 'sundering'
  | 'shard-fall'
  | 'eruption'
  | 'cold-years'
  | 'drought'
  | 'famine'
  | 'plague'
  | 'corruption'
  // peoples and places
  | 'people-arises'
  | 'migration'
  | 'people-divides'
  | 'culture-fades'
  | 'settlement-founded'
  | 'settlement-grows'
  | 'settlement-declines'
  | 'settlement-abandoned'
  | 'settlement-sacked'
  | 'settlement-refounded'
  // what else happens in a town (`sim/tales.ts`)
  | 'town-raises' // it builds, is granted or takes up something
  | 'town-struck'
  | 'town-mends'
  | 'town-quarrel'
  | 'town-tale'
  | 'town-fails' // the ground or the times begin to give it up
  // things with a history of their own
  | 'treasure-made'
  | 'treasure-moved'
  | 'treasure-tale'
  | 'treasure-lost'
  | 'treasure-found'
  | 'riddle-clue'
  | 'riddle-solved'
  | 'estate-built'
  | 'estate-left'
  | 'aqueduct-built'
  | 'aqueduct-lost'
  | 'aqueduct-mended'
  | 'hall-deepened'
  // halls in trouble, and what became of them
  | 'hall-warned' // water, cracks, a thin vein: a level lost, or the first sign of a fall
  | 'hall-mended'
  | 'hall-besieged' // how it ended is a 'siege'
  | 'hall-holds' // the fields were lost, and the hall under them kept its lord
  | 'hall-falls'
  | 'hall-sealed'
  | 'hall-held' // something moved into a fallen hall
  | 'hall-wastes' // and came out of it
  | 'hall-retaken'
  | 'deep-road'
  | 'deep-road-closed'
  // rule below
  | 'tenancy-begins'
  | 'tenancy-ends'
  | 'cave-used'
  | 'cave-left'
  // realms
  | 'realm-founded'
  | 'realm-joins'
  | 'realm-secedes'
  | 'realm-falls'
  | 'crown-taken'
  | 'empire-proclaimed'
  | 'capital-moved'
  | 'accession'
  | 'death'
  | 'dynasty-ends'
  | 'usurpation'
  | 'marriage'
  | 'alliance'
  | 'alliance-ends'
  | 'trade'
  | 'trade-ends' // not emitted: a war ends a trade, and its `war-begins` says so
  | 'submission'
  // war
  | 'war-begins'
  | 'battle'
  | 'siege'
  | 'conquest'
  | 'war-ends'
  | 'revolt'
  // faith and culture
  | 'faith-founded'
  | 'conversion'
  | 'schism'
  | 'cult'
  | 'school-founded'
  | 'craft'
  | 'monument'
  | 'road-built'
  // great works
  | 'fleet-lost'
  | 'work-begun'
  | 'work-finished'
  | 'work-given-up'
  | 'work-fails'
  // unnamed adventurers
  | 'deed'
  | 'faction-formed'
  | 'tribe-named';

/** A cause: an earlier event, or a fact that no one did. `how` completes "because …". */
export type Cause = { event: number; how: string } | { fact: string };

export interface Effect {
  /** What happened to it: 'founded', 'ended', 'died', 'lost', 'gained', 'ruined', 'changed'. */
  what: 'founded' | 'ended' | 'died' | 'lost' | 'gained' | 'ruined' | 'changed';
  ref: EntityRef;
  /** People, regions or a level, as the text says. */
  amount?: number;
  text?: string;
  /** The year it came about, where that is later than the event: a plague on its way. */
  year?: number;
}

/**
 * Who took part, and as what: 'attacker', 'victor', 'ruler', 'founder', 'slain' by arms, 'dead' of a
 * sickness, 'place'.
 */
export interface Participant {
  role: string;
  ref: EntityRef;
}

export interface HistoryEvent {
  id: number;
  year: number;
  kind: EventKind;
  /** Where: a region, −1 for the whole world. */
  region: number;
  settlement?: number;
  who: Participant[];
  because: Cause[];
  effects: Effect[];
  /** Later events that name this one among their causes. */
  led: number[];
  /** How much it matters to the world, 0..1: a sort key for summaries. */
  weight: number;
  war?: number;
  /** A name of its own: a battle, a plague. */
  name?: NameId;
  /** One sentence, with references in braces, no final period. */
  text: string;
}

export const ASPECTS = ['fire', 'ice', 'deep', 'storm', 'stone', 'bloom', 'sand'] as const;
export type Aspect = (typeof ASPECTS)[number];

export interface Shard {
  id: number;
  name: NameId;
  aspect: Aspect;
  region: number;
  dir: [number, number, number];
  /** Why it lies here: the terrain that drew it. */
  because: string;
  fell: number;
  /** Realm that keeps it over time, −1 for none. */
  keepers: { year: number; realm: number; event: number }[];
  events: number[];
}

import type { Base, PeopleKind } from './kinds';
export type { Base, PeopleKind, Way } from './kinds';
export { BASES, HUMANS, KINDS, kindsOf, PEOPLES, raceName, wayOf } from './kinds';

/** Trait axes, −1..1: zealous, insular, martial, trading, pious, open to new things. */
export interface Traits {
  zeal: number;
  insularity: number;
  martial: number;
  trade: number;
  piety: number;
  openness: number;
}

/** The crafts a people may learn, the simplest first. */
export const CRAFTS = [
  'watermills',
  'masonry arches',
  'deep mining',
  'ocean ships',
  'black powder',
] as const;
export type Craft = (typeof CRAFTS)[number];

/** What a people is known for raising, wherever it lives. */
export type Raises =
  | 'towers'
  | 'bridges'
  | 'walls'
  | 'standing stones'
  | 'gardens'
  | 'baths'
  | 'halls'
  | 'wells'
  | 'roads'
  | 'lamps';

/** What a people is known by for as long as it lasts, and how it came to be so (`sim/customs.ts`). */
export interface Customs {
  raises: Raises;
  raisesBecause: string;
  /** What they fear, and what they do about it, after "they". */
  fears: string;
  against: string;
  fearsBecause: string;
  /** The feast they keep, with its article. */
  feast: string;
  feastBecause: string;
}

export interface Culture {
  id: number;
  name: NameId;
  people: PeopleKind;
  /** The realm its cradle belonged to (P-073), null for a people of neutral lands. */
  base: Base | null;
  language: number;
  /** The culture it divided from, −1 for a founding people. */
  parent: number;
  born: number;
  /** The year it was gone, −1 while it lives. */
  died: number;
  homeland: number;
  /** Ring of strangeness of its homeland (D-981). */
  ring: number;
  traits: Traits;
  /** Traits when it was born, to see the drift. */
  traitsAtBirth: Traits;
  /** What they hold highest, in words. */
  values: string[];
  /** The stone they build in, by `ROCKS`' name, and why. */
  stone: string;
  stoneBecause: string;
  motifs: string[];
  /** How they bury their dead and raise their halls: one phrase each. */
  burial: string;
  building: string;
  customs: Customs;
  school: { shard: number; because: string } | null;
  /** What it has learned to make (D-209), each with its year and event; a daughter keeps her parent's. */
  crafts: { craft: Craft; year: number; event: number }[];
  bornEvent: number;
}

export type Stance = 'worship' | 'ward' | 'shun';

export interface Faith {
  id: number;
  name: NameId;
  /** The shard it is about, −1 for a faith of the land. */
  shard: number;
  stance: Stance;
  founder: number;
  holySite: number;
  parent: number;
  born: number;
  died: number;
  tenets: string[];
  bornEvent: number;
}

export type SettlementState = 'thriving' | 'declining' | 'ruined';
export type SettlementSize = 'hamlet' | 'village' | 'town' | 'city';

export interface Settlement {
  id: number;
  /** Its names over time; the last is today's. */
  names: { year: number; name: NameId }[];
  /** The place it stands on: an index into the snapshot's `places`, and what is good about it. */
  place: number;
  kind: PlaceKind;
  region: number;
  dir: [number, number, number];
  founded: number;
  culture: number;
  /** Changes of state, each with its event. */
  states: { year: number; state: SettlementState; event: number }[];
  /** People over time, sampled where they change. */
  people: { year: number; people: number }[];
  peak: number;
  events: number[];
  /** Whether people live inside the ground there: in halls in a mountain, under a bank, in a cave. */
  under: boolean;
  /** The snapshot's cave it began in, −1 for none. */
  cave: number;
  /** Its levels under the ground, as they are today or were left, and how deep the lowest lies (m); 0 above ground. */
  levels: number;
  depth: number;
  /** When each level was reached, the first with its founding; empty above ground. */
  digs: { year: number; levels: number }[];
  /**
   * People who live over it today, of the settlement's people: the gate village of a hall, the yard of
   * a dwelling; 0 for a settlement above ground, which has no other, and for a ruin.
   */
  above: number;
}

/** What people, or something else, had a cave for. */
export type CaveUse = 'home' | 'shrine' | 'refuge' | 'burial' | 'lair';

/** A cave that someone has used, by the snapshot's number, with its names and all its uses in order. */
export interface CaveHistory {
  /** Index into the snapshot's caves. */
  cave: number;
  region: number;
  dir: [number, number, number];
  names: { year: number; name: NameId }[];
  uses: {
    use: CaveUse;
    from: number;
    /** −1 while it lasts. */
    to: number;
    /** The event that began it, and the one that ended it, −1 while it lasts. */
    event: number;
    end: number;
    /** Whose it is: a settlement, a faith, a people; none for a beast's. */
    by?: EntityRef;
    /** What lives there, for a lair. */
    being?: string;
  }[];
}

// ---- Halls that had troubles (D-1144) ----

/** A floor of a hall: as it was cut; under water; filled with rock; without lights since fewer live there. */
export type FloorState = 'open' | 'drowned' | 'collapsed' | 'dark';
export type GateKind = 'gate' | 'second mouth' | 'deep road';
export type GateState = 'open' | 'broken' | 'sealed';
/** Water rose, the rock came down, it was dug for more than it bore, or by arms, sickness, an empty vein. */
export const FALL_CAUSES = ['water', 'collapse', 'greed', 'siege', 'plague', 'vein'] as const;
export type FallCause = (typeof FALL_CAUSES)[number];
/** What lives in fallen halls (P-054). A gruvrå keeps a mine and harms nobody who greets her. */
export const HALL_BEINGS = ['draugar', 'lindorm', 'drake', 'jättar', 'rövare', 'gruvrå'] as const;
export type HallBeing = (typeof HALL_BEINGS)[number];
/** The gate was broken, bread ran out, a way round it was found, or the army went home. */
export const SIEGE_ENDS = ['gate', 'hunger', 'second mouth', 'lifted'] as const;
export type SiegeEnd = (typeof SIEGE_ENDS)[number];

export interface HallSiege {
  /** The war it was part of, and who lay before the gate and who held it. */
  war: number;
  attacker: number;
  defender: number;
  from: number;
  event: number;
  /** −1 while it lasts. */
  to: number;
  end: number;
  outcome: '' | SiegeEnd;
}

export interface HallHolder {
  being: HallBeing;
  /** In words: "a lindorm", "some forty draugar". */
  words: string;
  /** The floors it keeps to, the first and the last, counted from the gate. */
  levels: [from: number, to: number];
  from: number;
  event: number;
  /** −1 while it is there. */
  to: number;
  end: number;
  /** Who ended it: a realm, or a deed of nobody's; none while it is there or where it went by itself. */
  by?: EntityRef;
  /** Those who went in after it and failed, by event. */
  tries: number[];
}

export interface HallFall {
  cause: FallCause;
  year: number;
  event: number;
  /** Events that had foretold it, the first sign first. */
  signs: number[];
  /** How deep the hall was, those who died and those who got away. */
  levels: number;
  dead: number;
  fled: number;
  /** What was left behind, and on which floor. */
  left: { what: string; level: number }[];
  /** What has lived there since, in order; empty where nothing has. */
  holders: HallHolder[];
  /** When dvärgar lived there again, −1 while they do not. */
  again: number;
}

/**
 * The troubles of a hall, for those that had any: which of its floors were lost and when, what became
 * of its ways in, who besieged it, how it fell, and what has lived there since.
 */
export interface HallHistory {
  settlement: number;
  /** Changes of its floors, the first counted from the gate as 1; a floor nobody names is open. */
  floors: { year: number; event: number; level: number; state: FloorState }[];
  gates: {
    kind: GateKind;
    /** The snapshot's cave a second mouth comes out in, and the deep road an end of which this is. */
    cave?: number;
    road?: number;
    states: { year: number; event: number; state: GateState; by?: EntityRef }[];
  }[];
  sieges: HallSiege[];
  falls: HallFall[];
}

/** A road under a pass between two halls of one realm. */
export interface DeepRoad {
  id: number;
  realm: number;
  culture: number;
  /** The two halls, and their districts. */
  ends: [number, number];
  regions: [number, number];
  /** Meters under the mountain. */
  length: number;
  /** When the digging began, and when the two crews met. */
  begun: number;
  made: number;
  event: number;
  /** When it was closed for good, and by which event; −1 while it is walked. */
  closed: number;
  closedEvent: number;
}

export type TenancyEnd = 'doors shut' | 'driven out' | 'gone over' | 'land lost' | 'left';

/** What a people that lives beneath the fields of a realm of others agreed with it (D-1145). */
export interface Tenancy {
  id: number;
  realm: number;
  culture: number;
  dwelling: 'hall' | 'bank';
  /** What it gave: "kept the drains under the fields open". */
  pays: string;
  /**
   * The districts it held for, each from the year it came under it until it was lost to it or the terms
   * ended, and by which event (−1 while it holds there). One that came back is listed again.
   */
  regions: { region: number; from: number; to: number; end: number }[];
  from: number;
  event: number;
  /** −1 while it holds. */
  to: number;
  end: number;
  how: '' | TenancyEnd;
}

export type Government = 'chiefdom' | 'kingdom' | 'league' | 'theocracy' | 'empire';

export interface Realm {
  id: number;
  names: { year: number; name: NameId }[];
  culture: number;
  faith: number;
  government: Government;
  born: number;
  /** The year it ended, −1 while it stands. */
  died: number;
  bornEvent: number;
  endEvent: number;
  capitals: { year: number; settlement: number }[];
  rulers: { person: number; from: number; to: number }[];
  dynasties: number[];
  /** Realm it pays homage to, over time; −1 for none. */
  overlords: { year: number; realm: number }[];
  /** Every `SAMPLE_YEARS`: what it held and how it stood. */
  samples: { year: number; regions: number; people: number; stress: number; cohesion: number }[];
  peakRegions: number;
  color: number;
}

export interface Dynasty {
  id: number;
  name: NameId;
  founder: number;
  realms: number[];
  born: number;
  /** When the last of it died (`dynasty-ends`), or when it last ruled if its realms are gone. */
  died: number;
}

export interface Person {
  id: number;
  name: NameId;
  sex: 'f' | 'm';
  culture: number;
  born: number;
  /** −1 while they live. */
  died: number;
  deathEvent: number;
  /** What they died of: 'of age', 'of a fever', 'slain in battle'; empty where nobody wrote it down. */
  death: string;
  dynasty: number;
  parents: number[];
  spouse: number;
  roles: { role: string; ref: EntityRef; from: number; to: number }[];
  /** An earned epithet and the event that earned it. */
  epithet?: { text: string; event: number };
}

export type WarKind = 'conquest' | 'border' | 'wealth' | 'succession' | 'holy' | 'shard' | 'revolt';

export interface War {
  id: number;
  name: NameId;
  kind: WarKind;
  start: number;
  /** −1 while it is fought. */
  end: number;
  attackers: number[];
  defenders: number[];
  /** What it was fought over. */
  goal: number;
  events: number[];
  outcome: string;
  dead: number;
  /** Set where it was fought for what a hall lives on: the valley that feeds it, or a vein. */
  over?: 'valley' | 'vein';
}

export type TreatyKind = 'alliance' | 'trade' | 'homage' | 'peace';

export interface Treaty {
  id: number;
  kind: TreatyKind;
  parties: [number, number];
  start: number;
  end: number;
  startEvent: number;
  endEvent: number;
  goods?: [string, string];
}

export type TraceKind =
  | 'ruin'
  | 'battlefield'
  | 'tomb'
  | 'road'
  | 'monument'
  | 'scar'
  // under the ground (D-115)
  | 'mine'
  | 'crypt'
  | 'hall'
  | 'dwelling'
  | 'cave'
  | 'cistern'
  // a house in the country, with its court, hall and bath (WP-3.13)
  | 'villa'
  // water brought to a town from the hills (WP-3.14)
  | 'aqueduct'
  // great works
  | 'canal'
  | 'dam'
  | 'wall'
  | 'causeway'
  | 'terraces'
  | 'drain';
export type TraceState = 'standing' | 'weathered' | 'broken' | 'overgrown' | 'buried';

/**
 * A change to the ground the record asks for: arguments of the edit writer P-047 plans
 * (`addRuin`, `addRoad`, `addMonument`, and a mound and a scar in the same manner). A proposal
 * only: nothing applies it.
 */
export type ProposedEdit =
  | {
      call: 'addRuin';
      radius: number;
      walls: number;
      /** How tall its temple and its guild hall were (m), 0 where it had none. */
      temple: number;
      guild: number;
      state: TraceState;
    }
  | {
      call: 'addRoad';
      class: 'road' | 'track';
      /** The two settlements it joins. */
      ends: [number, number];
      /**
       * Waypoints from town to town for the engine's aligner, xyz interleaved: the stretches to
       * lay, and those where a road runs already, which an earlier trace asks for and which
       * ask nothing of the ground.
       */
      legs: number[][];
      kept: number[][];
      width: number;
      state: TraceState;
    }
  /** A house in the country: its yard, and how far that reaches from its middle (m). */
  | { call: 'addVilla'; width: number; depth: number; radius: number; state: TraceState }
  /**
   * A channel from a spring in the hills to settlement `to`, on arches over low ground. The trace's
   * place is the town; the spring and the way between are the ground's to say.
   */
  | { call: 'addAqueduct'; to: number; state: TraceState }
  | { call: 'addMonument'; form: string; height: number; radius: number; state: TraceState }
  /**
   * `kerb`: a ring of stones round its foot, for a mound with a chamber in it. `steps`: the terraces
   * a great mound rises in, 0 or left out for a round one.
   */
  | {
      call: 'addMound';
      height: number;
      radius: number;
      state: TraceState;
      kerb: boolean;
      steps?: number;
    }
  // The great works (D-1142): each bounded, `built` the share of it that was ever made, 0..1.
  /** A cut through a neck of land for ships; `neck` is the snapshot's. Lengths in meters. */
  | {
      call: 'addCanal';
      neck: number;
      /** From shore to shore, xyz interleaved unit directions; dug from the first toward the second. */
      line: number[];
      length: number;
      width: number;
      depth: number;
      built: number;
      state: TraceState;
    }
  /** A dam at a site of the snapshot, at most as high as its slopes bear; a burst one holds nothing. */
  | {
      call: 'addDam';
      dam: number;
      height: number;
      built: number;
      holds: boolean;
      state: TraceState;
    }
  /** A wall and the ditch before it, along `line`; `out` points to the side it was built against. */
  | {
      call: 'addWall';
      line: number[];
      out: [number, number, number];
      length: number;
      height: number;
      ditch: number;
      built: number;
      state: TraceState;
    }
  | {
      call: 'addCauseway';
      line: number[];
      length: number;
      width: number;
      built: number;
      state: TraceState;
    }
  /** Steps in a slope within `radius` of the place, each so high. */
  | { call: 'addTerraces'; radius: number; step: number; built: number; state: TraceState }
  /** Ditches through wet ground within `radius` of the place, so far apart. */
  | {
      call: 'addDrains';
      radius: number;
      spacing: number;
      depth: number;
      built: number;
      state: TraceState;
    }
  | { call: 'addScar'; aspect: Aspect; radius: number; depth: number }
  | { call: 'addMine'; depth: number; radius: number }
  | {
      call: 'addUnderground';
      form: 'crypt' | 'hall' | 'dwelling' | 'cistern' | 'cave';
      depth: number;
      radius: number;
      /** Floors one over the other, for halls and dwellings. */
      levels?: number;
      /** The snapshot's cave it opens into. */
      cave?: number;
      /** What became of floors that are not open, the first counted from the gate as 1; left out where all are. */
      floors?: { level: number; state: FloorState }[];
      /** Its ways in, and whether they are open; left out for a hall that never had trouble. */
      gates?: { kind: GateKind; state: GateState; cave?: number; to?: number }[];
      /** What lives in it today, on which floors, for a hall that has fallen; and why it fell. */
      holder?: { being: HallBeing; name: string; levels: [from: number, to: number] };
      fell?: FallCause;
    };

export interface Trace {
  id: number;
  kind: TraceKind;
  name: NameId;
  region: number;
  /** Where, a unit direction. */
  dir: [number, number, number];
  /** When it was made and when it was left; −1 where it is still kept. */
  made: number;
  left: number;
  /** Years since it was left, or made if it is kept. */
  age: number;
  culture: number;
  realm: number;
  person: number;
  settlement: number;
  /** The event that left it, and the one that made it if that is another. */
  cause: number;
  origin: number;
  stone: string;
  state: TraceState;
  edit: ProposedEdit;
  text: string;
}

export const WORK_KINDS = [
  'canal',
  'dam',
  'wall',
  'mound',
  'causeway',
  'terraces',
  'drain',
] as const;
export type WorkKind = (typeof WORK_KINDS)[number];
/**
 * Why a work was begun: ships of two shores with a long way round, or none, between them; a fleet
 * lost on that way; hunger that came back; an enemy who did; a dead ruler to be buried, or one who
 * would not leave that to others; a holy place, a court or a neighbor across the water; a full land
 * beside a marsh.
 */
export type WorkMotive =
  | 'way round'
  | 'lost fleet'
  | 'hunger'
  | 'raids'
  | 'burial'
  | 'own tomb'
  | 'holy place'
  | 'court'
  | 'crossing'
  | 'crowding';
/** 'building' at the present year; 'given up' before it was done; 'standing'; 'failed' after it stood. */
export type WorkFate = 'building' | 'given up' | 'standing' | 'failed';

/**
 * A great work: what a ruler had many people do for many years (D-1140, D-1142). It is a candidate
 * until the engine has looked at the ground: `neck` and `dam` say which site of the snapshot it
 * needs, so that a world that refuses the site can say so.
 */
export interface GreatWork {
  id: number;
  kind: WorkKind;
  name: NameId;
  motive: WorkMotive;
  /** Who began it, and those who went on with it, each from a year. */
  realm: number;
  culture: number;
  builders: { person: number; from: number }[];
  /** Whom a mound is for, −1 for any other work. */
  person: number;
  /** The snapshot's neck or dam site, −1 for none. */
  neck: number;
  dam: number;
  /** The region it is told from, all it stands in, and those it changes. */
  region: number;
  regions: number[];
  reach: number[];
  /** Its middle, and its course where it has one, xyz interleaved unit directions; empty otherwise. */
  dir: [number, number, number];
  line: number[];
  /**
   * Meters: the length of a canal, wall or causeway, the radius of what is round; the height of a dam,
   * wall or mound over the ground, or the depth of a canal or drain under it.
   */
  length: number;
  height: number;
  /** Years of one person's work it needed as begun, and was given. */
  need: number;
  done: number;
  /** Most people at work on it in a year, and those who died at it. */
  hands: number;
  dead: number;
  fate: WorkFate;
  begun: number;
  finished: number;
  /** When it was given up or failed. */
  ended: number;
  /** The events of the three, −1 for none. */
  begunEvent: number;
  finishedEvent: number;
  endedEvent: number;
  /** An older work on the same ground that this one went on with, −1 for none. */
  after: number;
  /** What it left on the ground, −1 where a later work took its place. */
  trace: number;
}

/**
 * A change a work made to what the land allows, or took back: the only way capacity, ways and ports
 * ever change. Replayed from the first, they give the land of any year.
 */
export type LandChange = {
  year: number;
  event: number;
  /** The work that made it, −1 for a deep road's. */
  work: number;
  road?: number;
} & (
  | {
      what: 'capacity';
      region: number;
      /** People more (or fewer, below 0) the region carries for this work from now on; 0 takes it back. */
      people: number;
    }
  | {
      what: 'way';
      open: boolean;
      a: number;
      b: number;
      /** Kilometers of easy walking it is worth. */
      cost: number;
      bySea: boolean;
    }
  | {
      what: 'port';
      open: boolean;
      region: number;
      harbor: number;
      /** The snapshot's place where ships land now, −1 for none. */
      place: number;
    }
);

/** A deed by adventurers nobody named, for heroes to claim (P-027, Section 2). */
export interface Deed {
  id: number;
  event: number;
  year: number;
  region: number;
  /** The realm that remembers it and today's faction there; −1 for none. */
  realm: number;
  faction: number;
  /** Levels the deed was fit for, and how many it took. */
  levels: [number, number];
  company: number;
  /** How many of them did not come back; 0 for a deed that went well. */
  fallen: number;
  /** Empty until heroes claim it. */
  claimants: string[];
  what: string;
}

/** A weapon or a piece of gear a people tells of (P-053): what the finest gear is named from. */
export interface Heirloom {
  id: number;
  /** In the tongue of its bearer's people, as it was in the year of the event. */
  name: NameId;
  /** Who bore it, and in what event of the record. */
  bearer: number;
  culture: number;
  event: number;
  /** What it is told for, after its name: "carried at {event/817}". */
  because: string;
}

export type TreasureKind =
  'crown' | 'bell' | 'book' | 'sword' | 'cup' | 'horn' | 'cloak' | 'harp' | 'lamp' | 'chair';

/** A thing the world tells of: who made it and for what, and every place it has been (WP-3.17). */
export interface Treasure {
  id: number;
  kind: TreasureKind;
  /** In the tongue of whoever made it. */
  name: NameId;
  culture: number;
  maker: number;
  made: number;
  event: number;
  /**
   * Where it has been, from each year on. `kept`: in a settlement, where it could be seen. `hidden`:
   * someone put it where it is. `lost`: nobody ever knew. `gone`: there is no such thing any more.
   */
  places: {
    year: number;
    event: number;
    state: 'kept' | 'hidden' | 'lost' | 'gone';
    /** Where it is kept, or the settlement it lies in or near. */
    settlement: number;
    region: number;
    /** Whom the place answered to. */
    realm: number;
    /** Where exactly something hidden or lost lies: "down the well of {settlement/3}". */
    where?: string;
  }[];
}

export type RiddleKind = 'treasure' | 'heir' | 'empty town' | 'death' | 'copy';

/**
 * Something the world wonders about (WP-3.17). The record knows the answer; the people of the world
 * have only what the clues say, unless somebody has put them together.
 */
export interface Riddle {
  id: number;
  kind: RiddleKind;
  question: string;
  answer: string;
  /** What raised the question. */
  opened: number;
  /** Events that say something of the answer, each to be asked about where it happened. */
  clues: number[];
  /** The event that settled it, −1 while nobody knows. */
  solved: number;
  /** What it is about. */
  about: EntityRef[];
}

/** What grows where the schools of two aspects meet (D-203), by the aspects' properties. */
export type HybridKind =
  | 'steam'
  | 'magma'
  | 'blizzard'
  | 'mire'
  | 'lightning'
  | 'glass'
  | 'thaw'
  | 'ember'
  | 'rime'
  | 'glacier'
  | 'frostflower'
  | 'salt'
  | 'tide'
  | 'clay'
  | 'silt'
  | 'thunder'
  | 'pollen'
  | 'dust storm'
  | 'root'
  | 'dune'
  | 'thorn';

/** The school of magic of a shard, and how strong it is over the land (P-030, section 2). */
export interface School {
  shard: number;
  /** Regions nearer to its shard than to any other of the same landmass: there it is at least 0.8. */
  home: number[];
  /** By region, 0..255 for 0..1. */
  strength: Uint8Array;
  /** Who lives today where it is over a half. */
  people: number;
}
/** A school that exists only where two others are both over a half. */
export interface Hybrid {
  id: number;
  /** In the tongue of the people most of those who live there belong to; their word for the craft. */
  name: NameId;
  kind: HybridKind;
  parents: [shard: number, shard: number];
  regions: number[];
  people: number;
}

/** The town where nobody of any side fights (D-153): a faction's capital and the ground round it. */
export interface Sanctuary {
  settlement: number;
  /** From the middle of the town, its walls and a margin (m). */
  radius: number;
  /** What makes it holy to them. */
  because: string;
}

/**
 * A village where a faction's adventurers could set out from, as the history sees it (P-031, package
 * 1). The director chooses (D-033, phase 4). Each part is 0..1, and `score` is what they make together.
 */
export interface StartCandidate {
  settlement: number;
  region: number;
  score: number;
  parts: {
    /** Mild weather, gentle slopes, water near. */
    climate: number;
    gentle: number;
    water: number;
    /** Land of their own round it, clean and peopled, for the first levels. */
    room: number;
    /** Something great on the horizon. */
    landmark: number;
    /** Far from any enemy, and from a shard's corruption. */
    peace: number;
    clean: number;
  };
  /** The snapshot's feature on the horizon, −1 where it is a height without a name or nothing. */
  landmark: number;
  /** Travel to the nearest land of an enemy (km), −1 where there is no way. */
  enemy: number;
}

/** One side of the present: a realm, or neutral lands (P-073). */
export interface Faction {
  id: number;
  /** Whose peoples it is of; null for neutral lands. */
  base: Base | null;
  name: NameId;
  /** Patron shard (D-218). */
  shard: number;
  /** Shards held beside the patron's. */
  shards: number[];
  realms: number[];
  regions: number[];
  capital: number;
  culture: number;
  faith: number;
  people: number;
  share: number;
  /** Weight of each shard's school over its lands, summing to 1 (D-204). */
  schools: { shard: number; weight: number }[];
  /** Null where no town of theirs stands. */
  sanctuary: Sanctuary | null;
  /** The best first, at most three, each some way from the others. */
  starts: StartCandidate[];
  attitudes: {
    faction: number;
    score: number;
    /** The realms are hostile to each other; who is neutral fights for nobody (P-073). */
    stance: 'hostile' | 'wary' | 'friendly';
    because: string;
    /** The event the reason rests on, where it is one. */
    event?: number;
  }[];
  text: string;
}

/** People no realm rules today: outside the factions, with a home and a past (D-1015). */
export interface Tribe {
  id: number;
  name: NameId;
  kind: PeopleKind;
  culture: number;
  faith: number;
  /** The region they are told from, and all they live in. */
  home: number;
  regions: number[];
  people: number;
  /** How they came to live without a lord. */
  origin: Cause[];
  event: number;
  /** How they meet each faction beside them; `event` is what they remember it for. */
  stances: {
    faction: number;
    stance: 'hostile' | 'wary' | 'friendly';
    because: string;
    event?: number;
  }[];
  text: string;
}

/** Changes of one value per region, by year: the value holds until the next change. */
export interface ChangeLog {
  year: Int16Array;
  region: Int16Array;
  value: Int16Array;
  /** The event that made each change. */
  event: Int32Array;
}

export interface RegionHistory {
  /** Realm, culture and faith per region, −1 for none; every region starts at −1. */
  owner: ChangeLog;
  culture: ChangeLog;
  faith: ChangeLog;
  /**
   * The stratum below: in districts where a people has its halls or dwellings beneath the fields of
   * another people, or of another realm, who lives beneath, who rules them, and what they believe.
   * −1 in `culture` where there is no such stratum, in `owner` for people without a lord. Where the
   * people beneath are the most of the district, `below.culture` equals `culture`.
   */
  below: { owner: ChangeLog; culture: ChangeLog; faith: ChangeLog };
  /** Years of the samples below, then regions × samples, sample by sample. */
  sampleYears: Int16Array;
  /** People. */
  people: Uint32Array;
  /** Those of them who live under the ground: in halls, in dwellings, and in the single rooms round them. */
  under: Uint32Array;
  /** The largest minority of each region today, a culture, −1 for none, and its share of the people, 0..255. */
  minority: Int16Array;
  minorityShare: Uint8Array;
  /** Corruption by the nearest shard, 0..255. */
  corruption: Uint8Array;
  /** People the land can carry in its best state without works, per region, and today with them. */
  capacity: Float32Array;
  capacityNow: Float32Array;
  /** Every change works made to capacity, ways and ports, in order. */
  changes: LandChange[];
}

export interface FeatureNames {
  /** Index into the snapshot's features. */
  feature: number;
  names: { year: number; name: NameId }[];
}

export interface Age {
  name: NameId;
  from: number;
  to: number;
  text: string;
}

export interface HistoryRecord {
  format: typeof RECORD_FORMAT;
  version: typeof RECORD_VERSION;
  seed: string;
  /** Digest of the snapshot it was run on. */
  snapshot: string;
  startYear: number;
  endYear: number;
  god: NameId;
  names: Name[];
  languages: Language[];
  /** By language: every word and how it changed. */
  lexicons: Lexicon[];
  events: HistoryEvent[];
  shards: Shard[];
  /** One for each shard, in their order. */
  schools: School[];
  hybrids: Hybrid[];
  heirlooms: Heirloom[];
  treasures: Treasure[];
  riddles: Riddle[];
  cultures: Culture[];
  faiths: Faith[];
  settlements: Settlement[];
  realms: Realm[];
  dynasties: Dynasty[];
  persons: Person[];
  wars: War[];
  treaties: Treaty[];
  factions: Faction[];
  tribes: Tribe[];
  traces: Trace[];
  deeds: Deed[];
  features: FeatureNames[];
  caves: CaveHistory[];
  works: GreatWork[];
  halls: HallHistory[];
  deepRoads: DeepRoad[];
  tenancies: Tenancy[];
  ages: Age[];
  regions: RegionHistory;
}

/** What `simulateHistory` takes beside the snapshot. */
export interface HistoryOptions {
  /** Seeds the history; the world's own seed by default. */
  seed?: string | number;
  /** The present year, 3000 by default; at least 1500 for the land to fill. */
  years?: number;
  /** Called now and then with 0..1. */
  onProgress?: (fraction: number, year: number) => void;
}
